// The HUD: plain-DOM overlay reading world state each frame. No framework.
//
// SIM ISOLATION: this reads world state only. Its buttons enqueue orders through
// the InputController (StartProduction / placement) — never a direct mutation.
//
// Panels:
//   * Top bar: credits (animated count-up), power produced/drained (red on low).
//   * Selected panel: type, hp, veterancy of the primary selected entity.
//   * Sidebar: producible items for the local player (prereqs + a matching factory
//     satisfied), each a button -> StartProduction; shows queue progress %, and a
//     "PLACE" affordance when a building is ready (enters placement mode).
//   * Event feed (bottom-left): the last few (<= FEED_LIMIT) local-relevant world.events, oldest
//     rows position-DIMMED (lower opacity toward the top). Rows persist until newer events crowd
//     them out — there is no wall-clock auto-dismiss (a v1 simplification; retail fades on a timer).

import {
  QueueKind,
  queueKindForType,
  ownedBuildingTypes,
  factoriesForQueue,
  getBuildingDef,
  getUnitDef,
  checkPlacement,
  type World,
  type ProductionItem,
  type SimEvent,
} from '@vanguard/sim';
import type { InputController } from './controls.js';
import { LOCAL_PLAYER, KEYMAP } from './controls.js';
import { shouldDrawEntity, shouldDrawEntityFootprint, type FogView } from '@vanguard/render';
import type { SoundManager } from './sound.js';
import type { AudioManifest } from './net.js';
import {
  resolveSidebarItem,
  factoryLabelFor,
  tabLabelFor,
  compareSidebarItems,
  buildProgressPct,
  countByType,
  cameoDimsForFunds,
  displayNameOf,
  DISPLAY_NAMES,
  SIDEBAR_TABS,
  type SidebarCandidate,
  type SidebarItem,
  type SidebarItemStatus,
  type QueueFront,
} from './sidebar.js';

// Re-exported from sidebar.ts (moved there so the sidebar tooltip can resolve friendly names
// too). Kept exported here for backward compatibility with existing importers/tests of hud.ts.
export { displayNameOf, DISPLAY_NAMES };

// ---------------------------------------------------------------------------
// Player-facing copy (pure — unit tested in hud.test.ts)
// ---------------------------------------------------------------------------

/**
 * The type id embedded in a player-scoped event detail (`p<N> TYPE ...`), or ''. Production and
 * unit-ready details lead with `p<N> <TYPE>`; construction/placement details lead with the raw
 * `<TYPE>@x,y`. Returns the first token that looks like an INI id. Pure string parse.
 */
export function eventTypeToken(detail: string): string {
  // `p<N> TYPE ...` — the token after the player tag.
  const scoped = /^p\d+\s+([A-Za-z][A-Za-z0-9]*)/.exec(detail);
  if (scoped) return scoped[1]!;
  // `TYPE@x,y` / `TYPE#id ...` — a leading INI id followed by @ or #.
  const lead = /^([A-Za-z][A-Za-z0-9]*)[@#]/.exec(detail);
  if (lead) return lead[1]!;
  return '';
}

/**
 * Player-facing one-line copy for a kept feed event. Maps the raw engine kind + detail into a
 * readable beat ('Construction complete — Power Plant', 'Unit ready — Rhino Tank', 'Base under
 * attack'), resolving the type token via {@link displayNameOf}. Drops the `[tick]` prefix and the
 * raw kind. Falls back to the humanized kind for events with no specific copy. Pure.
 */
export function feedEventCopy(ev: SimEvent, unitQueueReject = false): string {
  // Rejections reach the feed too (filterFeedEvents keeps reject:*); route them through the same
  // humanizer the banner uses so the raw kind ('reject:startProduction') never leaks into a row.
  if (isRejectEvent(ev)) return rejectCopy(ev.kind, ev.detail, unitQueueReject);
  const type = eventTypeToken(ev.detail);
  const name = type ? displayNameOf(type) : '';
  const withName = (label: string): string => (name ? `${label} — ${name}` : label);
  switch (ev.kind) {
    case 'ProductionComplete':
      // Fires ONCE when an item becomes ready-to-place (production finished). This is the
      // 'Construction complete' beat — retail's EVA line fires here, at READY, not at placement.
      return withName('Construction complete');
    case 'ConstructionComplete':
      // Fires at PLACEMENT (placeBuilding) / MCV deploy — a DISTINCT 'Placed' row so a building
      // lifecycle reads as two beats (ready, then placed) instead of a duplicated 'Construction
      // complete'. BuildingPlaced (same-tick sibling of this from placeBuilding) is dropped from the
      // feed keep-list entirely, so exactly ONE 'Placed' row is emitted per placement.
      return withName('Placed');
    case 'UnitReady':
      return withName('Unit ready');
    case 'ProductionPaused':
      // The sim tags the CAUSE as a detail suffix: 'factory' = the queue's factory died
      // (cycle-13 hold); anything else (legacy/'funds') = low power or insufficient funds.
      return withName(ev.detail.trimEnd().endsWith('factory')
        ? 'Production on hold — factory lost'
        : 'Production on hold — need funds');
    case 'UnitKilled':
      return 'Unit lost';
    case 'BuildingDestroyed':
      return withName('Building lost');
    case 'UnitPromoted':
      return withName('Unit promoted');
    case 'LowPower':
      return 'Low power';
    case 'PowerRestored':
      return 'Power restored';
    case 'SilosNeeded':
      return 'Silos needed';
    default:
      return ev.kind;
  }
}

/**
 * Placement-mode hint copy for a checkPlacement outcome. When the footprint is legal, prompt the
 * click; otherwise distinguish the two failure modes the sim reports: cells blocked/off-map
 * ('Blocked') vs cells fine but out of build radius ('Too far from base'). `cellsOk`/`adjacencyOk`
 * come straight from the PlacementResult. Pure.
 */
export function placementHintCopy(typeName: string, cellsOk: boolean, adjacencyOk: boolean): string {
  const name = displayNameOf(typeName);
  if (cellsOk && adjacencyOk) return `Placing ${name} — click a GREEN cell (right-click cancels)`;
  if (!cellsOk) return `Placing ${name} — Blocked (right-click cancels)`;
  return `Placing ${name} — Too far from base (right-click cancels)`;
}

/**
 * The machine-readable startProduction reject REASON embedded in a reject detail. The sim emits
 * `reject:startProduction` with detail `<TYPE>: <reason>` (see sim advance.ts / production.ts
 * StartRejectReason: no-factory | prereq | queue-full | wrong-kind | unknown-type | bad-player).
 * Returns the trailing reason token, or '' when the detail has no `: reason` suffix. Pure.
 */
export function startProductionRejectReason(detail: string): string {
  const m = /:\s*([a-z-]+)\s*$/.exec(detail);
  return m ? m[1]! : '';
}

/**
 * Whether a reject event is a full UNIT queue (Infantry/Vehicle `queue-full`), so rejectCopy can
 * word it as 'Production queue is full' instead of the structure-cap 'Finish the current building
 * first' (cycle-22 P2: a 30-deep unit queue reject wore the building copy). Resolves the rejected
 * TYPE from the detail (`p0 HTNK: queue-full`) and asks the rules for its queue kind. Pure reader.
 */
/**
 * Whether the inspected-ENEMY panel may render (cycle-23 P2 fog-intel fix): the panel must track
 * the exact draw gate the renderer uses — a fogged-out enemy is not drawn, so its live name/HP
 * must not keep streaming into the panel either (pickEntity already blocks STARTING an inspect on
 * a fogged enemy; this closes the KEEP-showing half). Mode-aware via the shared FogView (shroud:
 * explored ground counts as visible; full: current sight only; off/undefined view: always show).
 * Buildings gate on their whole foundation, exactly like shouldDrawEntityFootprint. Pure.
 */
export function inspectedPanelVisible(
  fog: FogView | undefined,
  isBuilding: boolean,
  cellX: number,
  cellY: number,
  footW = 1,
  footH = 1,
): boolean {
  if (!fog) return true;
  return isBuilding
    ? shouldDrawEntityFootprint(fog, false, cellX, cellY, footW, footH)
    : shouldDrawEntity(fog, false, cellX, cellY);
}

export function isUnitQueueFullReject(world: World, kind: string, detail: string): boolean {
  if (kind !== 'reject:startProduction') return false;
  if (startProductionRejectReason(detail) !== 'queue-full') return false;
  const type = eventTypeToken(detail);
  const k = type ? queueKindForType(world.rules, type) : undefined;
  return k === QueueKind.Infantry || k === QueueKind.Vehicle;
}

/**
 * Player-facing copy for an order rejection, keyed off the `reject:<action>` kind. Strips entity
 * ids and internal detail; returns a short imperative sentence per action. For
 * `reject:startProduction` the `detail` (when given) is inspected so the cause is named precisely:
 * a `queue-full` reject (the one-building-at-a-time cap) reads 'Finish the current building first'
 * rather than the generic 'Cannot build that yet'. Unknown reject kinds fall back to a generic
 * 'Cannot do that'. Pure — takes the full kind string (`reject:move`) and optional detail.
 */
export function rejectCopy(kind: string, detail = '', unitQueue = false): string {
  const action = kind.startsWith('reject:') ? kind.slice('reject:'.length) : kind;
  switch (action) {
    case 'move':
    case 'attackMove':
      return 'Cannot move there';
    case 'place':
      return 'Cannot place building here';
    case 'startProduction': {
      const reason = startProductionRejectReason(detail);
      // `queue-full` fires for BOTH structure lines (cap 1 — "finish the current building") and
      // a full UNIT queue (MAX_QUEUE_LEN — no building involved, so that copy read as nonsense).
      // The caller resolves which via queueKindForType (cycle-22 P2); default keeps building copy.
      if (reason === 'queue-full') {
        return unitQueue ? 'Production queue is full' : 'Finish the current building first';
      }
      if (reason === 'no-factory') return 'Build the right factory first';
      return 'Cannot build that yet';
    }
    case 'deploy':
      return 'Cannot deploy here';
    case 'attack':
      return 'Cannot attack that';
    case 'harvest':
      return 'Cannot harvest there';
    default:
      return 'Cannot do that';
  }
}

/**
 * The next displayed-credits value given the current shown value, the real balance, and whether
 * the display has been seeded yet. On the FIRST call (`seeded` false) it SNAPS to `actual` (no
 * boot count-up from $0). Thereafter it lerps ~20% of the gap toward `actual`, snapping when the
 * gap is under 1 so it settles exactly. Pure — the caller flips its seeded flag after the first
 * call. Returns the value to display AND store.
 */
export function nextShownCredits(shown: number, actual: number, seeded: boolean): number {
  if (!seeded) return actual;
  const next = shown + (actual - shown) * 0.2;
  return Math.abs(actual - next) < 1 ? actual : next;
}

/**
 * The power-bar fill fraction (0..1): drained / produced, i.e. how much of the produced supply is
 * being consumed. Clamped to [0,1] so an over-drained state pins the bar full (the low-power pulse
 * conveys the deficit). With zero production the bar reads full iff anything is drained (a base
 * with draw but no plant is maximally starved), else empty. Pure.
 */
export function powerBarFraction(produced: number, drained: number): number {
  if (produced <= 0) return drained > 0 ? 1 : 0;
  const f = drained / produced;
  return f < 0 ? 0 : f > 1 ? 1 : f;
}

/** The drain/produced ratio at/above which the power bar enters its amber WARNING zone. */
export const POWER_WARN_THRESHOLD = 0.9;

/**
 * Whether the power bar should show its amber WARNING zone: NOT already in low power (the red
 * pulse owns that state) AND drain has climbed to >= {@link POWER_WARN_THRESHOLD} of production
 * (the base is nearly maxed and one more consumer will brown it out). A pure threshold read so a
 * caller flips the `.warn` class off the same power numbers the fill uses. With zero production
 * the low-power state already fires, so this never needs to (returns false when !isLowPower here
 * only matters for produced>0). Unit tested at the threshold boundary.
 */
export function powerBarWarn(produced: number, drained: number, isLowPower: boolean): boolean {
  if (isLowPower || produced <= 0) return false;
  return drained / produced >= POWER_WARN_THRESHOLD;
}

// ---------------------------------------------------------------------------
// "New construction options" detection (pure — unit tested in hud.test.ts)
// ---------------------------------------------------------------------------

/**
 * A snapshot of producible-item statuses keyed by UPPERCASE type name, across ALL queue kinds
 * for the local player. The "new construction options" cue diffs successive snapshots (rebuilt
 * only when the owned-building set changes) to detect a PREREQ/factory unlock.
 */
export type ProducibleStatusMap = ReadonlyMap<string, SidebarItemStatus>;

/**
 * True iff the snapshot diff represents a NEW CONSTRUCTION OPTION unlock: at least one item that
 * was `greyed` in `prev` is now `available` in `next`. This captures a prerequisite (or matching-
 * factory) unlock and, by construction, EXCLUDES affordability — affordability never changes an
 * item's `status` (it is a separate visual dim), so an unaffordable-but-buildable item is already
 * `available`. Items ABSENT from `prev` (first appearance) never count, and producing/ready ->
 * available transitions never count (only greyed -> available). Pure — the core of the cue.
 */
export function hasNewConstructionOption(prev: ProducibleStatusMap, next: ProducibleStatusMap): boolean {
  for (const [type, status] of next) {
    if (status === 'available' && prev.get(type) === 'greyed') return true;
  }
  return false;
}

/** The decision + next state for one "new construction options" scan (see {@link constructionCueDecision}). */
export interface ConstructionCueDecision {
  /** Whether to VOICE the cue this scan. */
  readonly fire: boolean;
  /** The snapshot to store as `prev` for the next scan. */
  readonly nextPrev: ProducibleStatusMap;
  /** The new `seeded` flag (true after the first scan). */
  readonly seeded: boolean;
  /** The new cooldown-ready timestamp (ms). */
  readonly readyAt: number;
}

/**
 * Pure state transition for the "new construction options" cue on ONE owned-set change. Given the
 * previous snapshot + seed flag + cooldown state and the freshly-computed snapshot at wall-clock
 * `now`, decide whether to fire and return the new state. Rules (mutation-tested):
 *   * The FIRST scan (`seeded` false) only SEEDS — never fires (skips the initial base build).
 *   * Otherwise fire iff {@link hasNewConstructionOption} AND the cooldown has elapsed
 *     (`now >= readyAt`); firing pushes `readyAt` out by `cooldownMs`.
 *   * A non-unlock change (no greyed->available) advances the snapshot but never fires.
 * The caller does the manifest lookup + playEva only when `fire` is true. Pure — no world/DOM.
 */
export function constructionCueDecision(
  prev: ProducibleStatusMap,
  next: ProducibleStatusMap,
  seeded: boolean,
  now: number,
  readyAt: number,
  cooldownMs: number,
): ConstructionCueDecision {
  if (!seeded) return { fire: false, nextPrev: next, seeded: true, readyAt };
  const unlocked = hasNewConstructionOption(prev, next);
  if (!unlocked || now < readyAt) return { fire: false, nextPrev: next, seeded: true, readyAt };
  return { fire: true, nextPrev: next, seeded: true, readyAt: now + cooldownMs };
}

// ---------------------------------------------------------------------------
// Event-feed filtering (pure — unit tested in hud.test.ts)
// ---------------------------------------------------------------------------

/**
 * Non-reject event kinds the feed keeps. `CreditsChanged` is DELIBERATELY absent: per-bail
 * credit deltas flood the feed and credits already live in the HUD top bar, so they are
 * dropped entirely. Every other sim event kind is dropped too (they are not in this set and
 * do not start with `reject:`), so only meaningful, player-relevant beats reach the feed.
 */
const FEED_KEEP_KINDS: ReadonlySet<string> = new Set([
  // ConstructionComplete fires at PLACEMENT (placeBuilding / MCV deploy) — the 'Placed' row.
  // BuildingPlaced fires the SAME tick from placeBuilding and is DELIBERATELY ABSENT here: keeping
  // both printed two identical rows per placement (with ProductionComplete's own row that was three
  // total). Only ConstructionComplete surfaces the placement beat; matchOverlay reads BuildingPlaced
  // directly for its counters and is unaffected by this feed keep-list.
  'ConstructionComplete',
  // ProductionComplete fires when an item FINISHES (ready-to-place / ready-to-exit), the beat
  // ConstructionComplete (placement) misses; it is player-tagged (`p<N> TYPE`) so filterFeedEvents
  // scopes it to the local player.
  'ProductionComplete',
  // ProductionPaused fires once on the out-of-funds hold edge (also `p<N> ...`), surfacing an
  // insufficient-funds stall the same way vanilla/Chrono Divide do.
  'ProductionPaused',
  'UnitReady',
  'UnitKilled',
  'BuildingDestroyed',
  'UnitPromoted',
  'LowPower',
  'PowerRestored',
  'SilosNeeded',
]);

/**
 * The leading player index encoded in a sim event detail as `p<N> ...` or exactly `p<N>`
 * (e.g. `p0 +25`, `p1`, `p0 HARV #3@...`), or -1 if the detail is not player-scoped. Sim
 * events that concern a specific player prefix their detail this way (power / economy /
 * production events); construction, combat, and reject details do not, and are treated as
 * globally relevant (returned -1). Pure string parse — no world access.
 */
export function eventPlayerIndex(detail: string): number {
  const m = /^p(\d+)(?:\s|$)/.exec(detail);
  return m ? Number.parseInt(m[1]!, 10) : -1;
}

/** True iff this event's kind is a rejection (`reject:*`). */
export function isRejectEvent(ev: SimEvent): boolean {
  return ev.kind.startsWith('reject:');
}

/** Death event kinds whose victim ownership must be checked before feed inclusion. */
const DEATH_KINDS: ReadonlySet<string> = new Set(['UnitKilled', 'BuildingDestroyed']);

/**
 * The `entity <id>` referenced by a reject detail (move/attack/deploy/harvest/stop/setPrimary all
 * phrase failures as `entity <id> ...`), or -1 if the detail names no entity. Used to attribute a
 * reject to a player by the id's ownership, since most reject details carry no `p<N>` tag.
 */
export function rejectEntityId(detail: string): number {
  const m = /entity (\d+)/.exec(detail);
  return m ? Number.parseInt(m[1]!, 10) : -1;
}

/**
 * Parse the victim id from a death detail, or -1. Handles BOTH shapes:
 *   * UnitKilled        — `#<id> by #<killer>`
 *   * BuildingDestroyed — `<TYPE>#<id>@x,y by #<killer>`
 * Takes the FIRST `#<id>` (the victim; the killer's `#id` only follows ` by `).
 */
export function feedVictimId(detail: string): number {
  const m = /#(\d+)/.exec(detail);
  return m ? Number.parseInt(m[1]!, 10) : -1;
}

/**
 * Filter the raw world event stream down to what a SPECTATING local player should see, and
 * return the last `limit` of that filtered stream (newest last). Rules (deterministic,
 * render-side only — reads events, never the world):
 *   1. Drop all `CreditsChanged` (top-bar already shows credits; per-bail spam).
 *   2. Keep an event iff its kind is in {@link FEED_KEEP_KINDS} OR it is a `reject:*` event.
 *   3. If the kept event is player-scoped (detail begins `p<N>`), keep it only when N is the
 *      local player; player-agnostic events (construction/combat/reject details carry no
 *      player tag) are always kept — they are board-wide or, for rejects, the local player's
 *      own orders (this client only ever submits LOCAL_PLAYER orders, so its rejects are the
 *      local player's).
 *   4. DEATH events (UnitKilled/BuildingDestroyed) carry no player tag — their detail is
 *      `#id by #id` / `TYPE#id by #id` — so scoping them by `p<N>` cannot work and they would
 *      otherwise FLOOD the feed with every enemy casualty. When `localVictimIds` is supplied
 *      (the caller's snapshot of local-owned entity ids), keep a death only when its victim was
 *      local-owned; when omitted, deaths are kept (backward-compatible pure default).
 */
/**
 * The keep/drop decision for ONE event, factored out of {@link filterFeedEvents} so the
 * per-frame incremental feed scan (see {@link Hud.updateFeed}) can reuse the exact same rules
 * without re-scanning the whole stream. Pure — reads the event + the local id snapshot only.
 * Rules mirror {@link filterFeedEvents} steps 1-4 (see that doc); this is the inner predicate.
 */
export function keepFeedEvent(
  ev: SimEvent,
  localPlayer: number,
  localVictimIds?: ReadonlySet<number>,
): boolean {
  if (ev.kind === 'CreditsChanged') return false;
  if (!isRejectEvent(ev) && !FEED_KEEP_KINDS.has(ev.kind)) return false;
  if (localVictimIds !== undefined && DEATH_KINDS.has(ev.kind)) {
    // Only the local player's own losses reach the feed (vanilla surfaces YOUR casualties).
    if (!localVictimIds.has(feedVictimId(ev.detail))) return false;
  }
  if (localVictimIds !== undefined && isRejectEvent(ev)) {
    // An untagged reject naming a non-local entity is the OPPONENT bot's rejection — drop it so
    // the enemy's rejected orders don't flood the local feed (reuse everLocalIds as the id set).
    const eid = rejectEntityId(ev.detail);
    if (eid >= 0 && !localVictimIds.has(eid)) return false;
  }
  const p = eventPlayerIndex(ev.detail);
  if (p >= 0 && p !== localPlayer) return false; // another player's scoped event
  return true;
}

export function filterFeedEvents(
  events: readonly SimEvent[],
  localPlayer: number,
  limit: number,
  localVictimIds?: ReadonlySet<number>,
): SimEvent[] {
  const kept: SimEvent[] = [];
  for (const ev of events) {
    if (keepFeedEvent(ev, localPlayer, localVictimIds)) kept.push(ev);
  }
  return kept.slice(-limit);
}

// ---------------------------------------------------------------------------
// Incremental event-scan cursors (pure — unit tested in hud.test.ts)
// ---------------------------------------------------------------------------

/**
 * The cumulative number of events the sim has pruned off the FRONT of `world.events`, or 0 when
 * the running sim exposes no such field (older builds keep an unbounded log). The sim lane is
 * adding `world.eventsDropped`; this reads it defensively so an absolute-index cursor stays
 * correct whether the field is present or absent. Pure — a typed optional read, no mutation.
 */
export function eventsDroppedOf(world: World): number {
  const n = (world as { eventsDropped?: number }).eventsDropped;
  return typeof n === 'number' && n > 0 ? n : 0;
}

/**
 * Where to resume scanning `world.events` given a cursor that counts ABSOLUTE events already
 * consumed (across the whole match, including any since pruned from the front) and the current
 * `dropped` count. The absolute index of `events[i]` is `dropped + i`, so a cursor at absolute
 * `consumedAbs` resumes at local index `consumedAbs - dropped`. Clamped to `[0, eventsLen]`:
 *   * A negative result (the cursor lags so far behind that events it never saw were already
 *     pruned) clamps to 0 — we re-scan from the front, accepting that the pruned-away events are
 *     simply gone (they can never be recovered, and re-emitting the surviving front is correct).
 *   * A result past the end (a match restart shrank the log below the cursor) clamps to
 *     `eventsLen`, i.e. nothing to scan until the fresh log grows — callers additionally rewind
 *     the cursor to 0 on a detected restart (dropped resets to 0 too). Pure.
 */
export function resumeScanIndex(consumedAbs: number, eventsLen: number, dropped: number): number {
  const local = consumedAbs - dropped;
  if (local < 0) return 0;
  if (local > eventsLen) return eventsLen;
  return local;
}

/**
 * The selection panel's veterancy rank line HTML, or '' when the primary selection is a
 * BUILDING: buildings never gain veterancy (see sim world.ts — `veterancy` is a unit
 * mechanic), so a "Rookie" rank under a Power Plant is noise and is suppressed. For units
 * the rank names map 0/1/2 -> Rookie/Veteran/Elite (out-of-range clamps to Rookie). Pure.
 */
export function selectionRankLine(isBuilding: boolean, veterancy: number): string {
  if (isBuilding) return '';
  const vetName = ['Rookie', 'Veteran', 'Elite'][veterancy] ?? 'Rookie';
  return `<div class="sel-vet">${vetName}</div>`;
}

/** Inputs for {@link selectionPanelHtml} — the resolved primary's presentation fields. */
export interface SelectionPanelInput {
  /** Canonical (INI) type name of the primary, mapped to a display name for the header. */
  readonly typeName: string;
  /** Shown HP (already clamped to maxHp by the caller). */
  readonly shownHp: number;
  /** Max HP (def strength, or the entity's own hp when the def is unknown). */
  readonly maxHp: number;
  /** True when the primary is a building (suppresses the veterancy rank line). */
  readonly isBuilding: boolean;
  /** Veterancy 0/1/2 (units only). */
  readonly veterancy: number;
  /**
   * True when this panel names an INSPECTED ENEMY (read-only intel), not an own selection. An
   * inspected enemy shows NAME + HP only — no veterancy rank (own-only) and no count note.
   */
  readonly isInspected: boolean;
  /** Count of ADDITIONAL own units in the selection (for the "(+N more)" note). Ignored when inspected. */
  readonly extraCount: number;
}

/**
 * cycle-20 FIX 2: a stable content signature over EVERY field {@link selectionPanelHtml} consumes.
 * updateSelected caches this and early-returns when it is unchanged, so an idle selection does not
 * re-parse an identical innerHTML string once per rAF frame (the panel used to rebuild
 * unconditionally 60x/s while every sibling panel was already signature-guarded). Pure. Two inputs
 * that produce the same panel HTML MUST produce the same signature, and any field change MUST change
 * it — so this is derived from the identical field set selectionPanelHtml reads. The leading 's|'
 * keeps the signature-space disjoint from the '' empty/corpse sentinel so a re-show always writes.
 * '|' is a safe separator: typeName is a fixed rules id (no '|'); the rest are numbers/flags.
 */
export function selectionPanelSig(input: SelectionPanelInput): string {
  return (
    `s|${input.typeName}|${input.shownHp}|${input.maxHp}|` +
    `${input.isBuilding ? 1 : 0}|${input.veterancy}|${input.isInspected ? 1 : 0}|${input.extraCount}`
  );
}

/**
 * cycle-5 P2-6: escape a string for interpolation into innerHTML. The five HTML-special
 * characters are replaced with their entities so a type/display name that carries markup (an
 * unmapped INI id from a hostile rules/map file reaches displayNameOf verbatim) renders as TEXT
 * instead of being parsed as HTML. Latent hardening — every innerHTML interpolation of a
 * non-literal string must route through this. Pure.
 */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Whether an M keypress should toggle music mute. Pure (no DOM) so it is unit-testable.
 *
 * Modifier chords are the browser/OS's (Cmd+M minimizes the window on macOS; the
 * InputController holds the same invariant for its plain-letter hotkeys), and the '?'
 * help modal swallows ALL game hotkeys — this standalone listener included.
 */
export function muteHotkeyAccepts(
  e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; isComposing?: boolean },
  helpOpen: boolean,
): boolean {
  if (e.isComposing) return false; // IME text entry, not a game hotkey
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  if (helpOpen) return false;
  return e.key === 'm' || e.key === 'M';
}

/**
 * The selection panel's inner HTML for one primary entity. Pure (no DOM) so it is unit-testable.
 *
 * cycle-4 P2-6: an INSPECTED enemy renders NAME + HP only — the veterancy rank line and the
 * "(+N more)" count note are OWN-selection notions and are suppressed. An own selection renders the
 * name (+ count note for a multi-select), HP, and — for a unit — its veterancy rank.
 * cycle-5 P2-6: the display name is HTML-ESCAPED — it is the one non-literal string interpolated
 * into this innerHTML (hp/count are numbers, the rank line is a fixed-array literal).
 */
export function selectionPanelHtml(input: SelectionPanelInput): string {
  const countNote = !input.isInspected && input.extraCount > 0 ? ` (+${input.extraCount} more)` : '';
  const rank = input.isInspected ? '' : selectionRankLine(input.isBuilding, input.veterancy);
  return (
    `<div class="sel-type">${escapeHtml(displayNameOf(input.typeName))}${countNote}</div>` +
    `<div class="sel-hp">HP ${input.shownHp}/${input.maxHp}</div>` +
    rank
  );
}

/**
 * Per-type queued counts for a player's queue of `kind`, keyed by canonical UPPERCASE type name.
 * A World adapter over the pure {@link countByType}: reads the queue's item type ids (never
 * mutates). Used to badge a cameo when more than one of that type is queued.
 */
function queuedCountsByType(world: World, playerIndex: number, kind: QueueKind): Map<string, number> {
  const q = world.game.players[playerIndex]!.production[kind]!;
  const names: string[] = [];
  for (const it of q.items) {
    const n = world.types.nameOf(it.typeId);
    if (n !== undefined) names.push(n);
  }
  return countByType(names);
}

/**
 * Optional InputController surface for cancelling production from the sidebar (right-click). Kept
 * as a structural optional here so the HUD does not hard-depend on controls.ts exposing it; the
 * method, when present, pushes an OrderKind.CancelProduction for the given queue + type (the sim
 * refunds exactly the spent credits — see @vanguard/sim production.ts cancelProduction).
 */
interface CancelProductionBridge {
  cancelProduction?(kind: QueueKind, typeName: string): void;
}

/** Build the static HUD DOM under `root`, returning the pieces the update loop pokes. */
export class Hud {
  private readonly creditsEl: HTMLElement;
  private readonly powerEl: HTMLElement;
  private readonly powerBarEl: HTMLElement;
  private readonly powerFillEl: HTMLElement;
  private readonly selectedEl: HTMLElement;
  private readonly sidebarEl: HTMLElement;
  private readonly tabsEl: HTMLElement;
  private readonly feedEl: HTMLElement;
  private readonly placementHintEl: HTMLElement;
  private readonly muteEl: HTMLButtonElement;
  private readonly chipsEl: HTMLElement;
  private readonly helpEl: HTMLElement;
  /** Mount point for the minimap canvas (attached by main.ts). */
  readonly minimapMount: HTMLElement;

  /** The sound manager (attached by main.ts); undefined until then / when audio is off. */
  private sound: SoundManager | undefined;
  /**
   * The resolved audio manifest (attached with the sound manager); undefined when audio failed to
   * resolve. Used ONLY to look up the "New construction options" EVA stem — and degrades
   * gracefully when the running dev server predates the manifest key (the lookup is undefined, so
   * the cue simply doesn't play; no crash, no error spam). See {@link scanConstructionOptions}.
   */
  private manifest: AudioManifest | undefined;

  /** Smoothly-animated displayed credits (lerps toward the real value). */
  private shownCredits = 0;
  /**
   * False until the first {@link updateTopBar}, when {@link shownCredits} is SEEDED to the real
   * value so the boot frame shows the actual balance instead of counting up from $0 (~1.5s
   * 0->10000). Only in-match deltas animate thereafter.
   */
  private creditsSeeded = false;
  /** Cache of producible list keyed by "ownedSignature" so we only rebuild on change. */
  private lastSidebarSig = '';
  /**
   * The owned-building signature the producible-status snapshot was last taken for. The "new
   * construction options" scan recomputes statuses only when this changes (an owned-set change),
   * mirroring the sidebar's own owned-keyed rebuild. Empty until the first scan.
   */
  private lastOwnedSig = '';
  /**
   * The previous producible-status snapshot (type -> status across ALL queue kinds), diffed
   * against the fresh one on an owned-set change to detect a greyed->available prereq unlock.
   * Empty until the FIRST scan seeds it (so the initial base build never fires the cue).
   */
  private prevProducible: ProducibleStatusMap = new Map();
  /** Whether the producible snapshot has been seeded (skip the cue on the very first build). */
  private producibleSeeded = false;
  /** Wall-clock ms (render-side) the "new construction options" cue may next play (cooldown). */
  private constructionOptionsReadyAt = 0;
  /** The currently-active sidebar tab (queue kind). */
  private activeTab: QueueKind = QueueKind.Building;
  /** Cameo image URL cache keyed by uppercase type name (dev asset route). */
  private readonly cameoUrl = new Map<string, string>();

  /**
   * ABSOLUTE count of world events already scanned for local-player rejections (counts events
   * pruned from the front too, via {@link eventsDroppedOf}), so each new reject is surfaced
   * exactly once even as the sim prunes the log. Rewound to 0 on a detected match restart.
   */
  private rejectConsumedAbs = 0;
  /**
   * ABSOLUTE count of world events already folded into the feed's rolling kept buffer, so the
   * per-frame scan only visits NEW events instead of re-filtering the whole stream every rAF.
   */
  private feedConsumedAbs = 0;
  /**
   * The rolling tail of kept feed events (newest last), capped to {@link Hud.FEED_LIMIT}. Built
   * incrementally by {@link updateFeed}; only NEW events are filtered each frame, so per-frame
   * cost is O(new events) rather than O(whole event log).
   */
  private feedKept: SimEvent[] = [];
  /**
   * Ids that have EVER been a local-owned entity. A death names an id the sim already deleted, so
   * we can't look up its owner at death time; but an id is unique + monotonic per world, so "was
   * this id ever ours" correctly attributes the loss. Feeds {@link filterFeedEvents} so only the
   * local player's own casualties reach the feed (enemy deaths no longer flood it).
   */
  private everLocalIds = new Set<number>();
  /** The reject detail currently shown in the banner (red), or null when idle. */
  private rejectMessage: string | null = null;
  /** Wall-clock ms (render-side, NOT sim time) at which the reject banner should clear. */
  private rejectUntilMs = 0;

  /** Milliseconds a rejection banner stays up (~2s). */
  private static readonly REJECT_BANNER_MS = 2000;
  /** Cooldown (ms) between "new construction options" EVA cues (a few seconds; anti-spam). */
  private static readonly CONSTRUCTION_OPTIONS_COOLDOWN_MS = 4000;
  /** How many kept feed rows to show (newest last). */
  private static readonly FEED_LIMIT = 6;

  constructor(
    root: HTMLElement,
    private readonly input: InputController,
    /** Whether the enemy player is bot-controlled (shows a 'BOT' tag). */
    enemyIsBot = false,
  ) {
    const botTag = enemyIsBot ? '<span id="hud-bot" title="Enemy player is AI-controlled">BOT</span>' : '';
    root.insertAdjacentHTML(
      'beforeend',
      `
      <div id="topbar">
        <span id="hud-credits">0</span>
        <span id="hud-power">Power 0/0</span>
        <span id="hud-power-bar" title="Power: produced vs drained"><span id="hud-power-fill"></span></span>
        ${botTag}
        <button id="hud-mute" title="Mute music (M)" aria-label="Mute music">🔊</button>
        <span id="hud-hint">Ctrl+#: group · #: select · E: type · Ctrl+A: army · X: scatter · H: base · Space: event · <b>?</b>: keys</span>
      </div>
      <div id="sidebar">
        <div id="minimap-frame"><div id="minimap-mount"></div></div>
        <div id="sidebar-tabs"></div>
        <div id="sidebar-items"></div>
      </div>
      <div id="group-chips"></div>
      <div id="selected"></div>
      <div id="placement-hint"></div>
      <div id="feed"></div>
      <div id="help-overlay" style="display:none"></div>
    `,
    );
    this.creditsEl = root.querySelector('#hud-credits')!;
    this.powerEl = root.querySelector('#hud-power')!;
    this.powerBarEl = root.querySelector('#hud-power-bar')!;
    this.powerFillEl = root.querySelector('#hud-power-fill')!;
    this.selectedEl = root.querySelector('#selected')!;
    this.sidebarEl = root.querySelector('#sidebar-items')!;
    this.tabsEl = root.querySelector('#sidebar-tabs')!;
    this.feedEl = root.querySelector('#feed')!;
    this.placementHintEl = root.querySelector('#placement-hint')!;
    this.muteEl = root.querySelector('#hud-mute')!;
    this.minimapMount = root.querySelector('#minimap-mount')!;
    this.chipsEl = root.querySelector('#group-chips')!;
    this.helpEl = root.querySelector('#help-overlay')!;
    this.muteEl.addEventListener('click', () => this.toggleMute());
    this.buildTabs();
    this.buildHelpOverlay();
  }

  /** Build the static '?' keymap overlay (hidden until toggled), styled like a chrome panel. */
  private buildHelpOverlay(): void {
    const rows = KEYMAP.map(
      ([keys, desc]) => `<div class="help-row"><span class="help-key">${keys}</span><span class="help-desc">${desc}</span></div>`,
    ).join('');
    this.helpEl.innerHTML =
      `<div class="help-panel"><div class="help-title">KEYBOARD CONTROLS</div>${rows}` +
      `<div class="help-foot">Press ? or Esc to close</div></div>`;
    // Click the dimmed backdrop (not the panel) to dismiss.
    this.helpEl.addEventListener('click', (e) => {
      if (e.target === this.helpEl) this.input.helpOpen = false;
    });
  }

  /** Signature of the last-rendered chip strip (rebuild only when it changes). */
  private lastChipsSig = '';

  /**
   * Rebuild the control-group chip strip when its content changed; each chip selects on click.
   * Keyed off a content signature (n:count pairs) so pruning a dead unit — which shrinks a
   * group without an assign/select — still refreshes the strip.
   */
  private updateGroupChips(): void {
    const chips = this.input.groupChips();
    const sig = chips.map((c) => `${c.n}:${c.count}`).join(',');
    if (sig === this.lastChipsSig) return;
    this.lastChipsSig = sig;
    this.chipsEl.innerHTML = '';
    for (const { n, count } of chips) {
      const b = document.createElement('button');
      b.className = 'group-chip';
      b.innerHTML = `<span class="chip-n">${n}</span><span class="chip-count">${count}</span>`;
      b.title = `Group ${n} — ${count} unit${count === 1 ? '' : 's'} (click to select)`;
      b.addEventListener('click', () => this.input.selectGroup(n));
      this.chipsEl.appendChild(b);
    }
  }

  /** Show/hide the '?' keymap overlay to match the input controller's flag. */
  private updateHelpOverlay(): void {
    this.helpEl.style.display = this.input.helpOpen ? 'flex' : 'none';
  }

  /**
   * Attach the sound manager so the speaker button + M key can mute/unmute music.
   * Syncs the button glyph to the manager's persisted mute state. Safe to call with a
   * headless (unavailable) SoundManager — the button just toggles a preference.
   */
  attachSound(sound: SoundManager, manifest?: AudioManifest): void {
    this.sound = sound;
    this.manifest = manifest;
    // M key toggles mute (ignored while typing in an input, though the HUD has none).
    window.addEventListener('keydown', (e) => {
      if (muteHotkeyAccepts(e, this.input.helpOpen)) this.toggleMute();
    });
    this.syncMuteGlyph();
  }

  /** Toggle music mute and update the speaker glyph. No-op without a sound manager. */
  private toggleMute(): void {
    if (!this.sound) return;
    this.sound.toggleMusicMute();
    this.syncMuteGlyph();
  }

  /** Reflect the current mute state in the speaker button glyph + tooltip. */
  private syncMuteGlyph(): void {
    const muted = this.sound?.muted ?? false;
    this.muteEl.textContent = muted ? '🔇' : '🔊';
    this.muteEl.title = muted ? 'Unmute music (M)' : 'Mute music (M)';
  }

  /** Build the four static queue-kind tabs (Buildings / Defense / Infantry / Units). */
  private buildTabs(): void {
    for (const kind of SIDEBAR_TABS) {
      const btn = document.createElement('button');
      btn.className = 'sidebar-tab';
      btn.dataset['kind'] = String(kind);
      btn.textContent = tabLabelFor(kind);
      btn.addEventListener('click', () => this.focusTab(kind));
      this.tabsEl.appendChild(btn);
    }
    this.syncTabHighlight();
  }

  /**
   * Switch the sidebar to a queue-kind tab (click OR a tab hotkey). Idempotent; forces a grid
   * rebuild by clearing the cached signature so the newly-shown tab's cameos render immediately.
   * Public so the InputController's tab hotkeys (Q/W/R) can drive it. A kind not in SIDEBAR_TABS
   * is ignored.
   */
  focusTab(kind: QueueKind): void {
    if (!SIDEBAR_TABS.includes(kind)) return;
    this.activeTab = kind;
    this.lastSidebarSig = ''; // force a rebuild of the grid
    this.syncTabHighlight();
  }

  /** Highlight the active tab button. */
  private syncTabHighlight(): void {
    for (const b of Array.from(this.tabsEl.children) as HTMLElement[]) {
      b.classList.toggle('active', b.dataset['kind'] === String(this.activeTab));
    }
  }

  /** The dev-server cameo image URL for a techno (cached). */
  private cameoFor(typeName: string): string {
    const key = typeName.toUpperCase();
    let url = this.cameoUrl.get(key);
    if (url === undefined) {
      // No art param: the SERVER decides which cameo family to compose from the asset
      // MODE alone (classic = retail SHP-derived icon, free = committed-art icon), so
      // the sidebar icon always matches the building art that actually gets placed.
      url = `/assets/cameo/${encodeURIComponent(key)}?theater=temperate&format=img`;
      this.cameoUrl.set(key, url);
    }
    return url;
  }

  /** Refresh every panel from the world. Called each rAF frame (read-only). */
  /**
   * Fold newly-appended world events into the stateful event consumers (feed rows, reject
   * banner). Round-4 c1 P1: called on the SIM-TICK cadence from the loop's onTick — a
   * backgrounded tab advances the sim (worker heartbeat) while rAF is suspended, so a
   * render-driven scan misses every event that enters AND leaves the 512-ring between frames
   * (observed live: an empty feed after a whole base was built and razed off-screen). Cursors
   * are absolute, so the extra render-path calls stay O(0) no-ops.
   */
  foldEvents(world: World): void {
    this.updateFeed(world);
    this.scanRejections(world);
  }

  update(world: World): void {
    this.updateTopBar(world);
    this.updateSelected(world);
    this.updateSidebar(world);
    this.updateFeed(world);
    this.scanRejections(world);
    this.scanConstructionOptions(world);
    this.updatePlacementHint(world);
    this.updateGroupChips();
    this.updateHelpOverlay();
  }

  /** Wall-clock ms for the render-side reject-banner timer (NOT sim time). */
  private nowMs(): number {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  /**
   * Surface the newest local-player order rejection in the hint banner (red, ~2s). Scans only
   * the events appended since the last frame so each reject shows exactly once, and picks the
   * LAST such reject in the batch (the most recent). Render-side only: reads world.events,
   * never the sim. A reject this client produced is the local player's, since this client only
   * ever submits LOCAL_PLAYER orders (see controls.ts).
   */
  private scanRejections(world: World): void {
    const events = world.events;
    const dropped = eventsDroppedOf(world);
    // A match restart shrinks the log below what we consumed — rewind so we don't skip. Detect via
    // the total-events-ever count (dropped + current length) dropping below our absolute cursor.
    if (dropped + events.length < this.rejectConsumedAbs) this.rejectConsumedAbs = 0;
    const start = resumeScanIndex(this.rejectConsumedAbs, events.length, dropped);
    for (let i = start; i < events.length; i++) {
      const ev = events[i]!;
      if (!isRejectEvent(ev)) continue;
      const p = eventPlayerIndex(ev.detail);
      if (p >= 0 && p !== LOCAL_PLAYER) continue; // a scoped reject for another player (`p<N> ...`)
      // Untagged rejects (move/attack/deploy/...) carry no `p<N>` but DO name `entity <id>`. The
      // bot's own rejections reference bot-owned entities never in everLocalIds, so drop them —
      // otherwise the enemy bot's rejected orders spam the LOCAL player's red reject banner.
      const eid = rejectEntityId(ev.detail);
      if (eid >= 0 && !this.everLocalIds.has(eid)) continue;
      // Humanize per reject kind; strip entity ids / internal detail (see rejectCopy). Pass the
      // detail so a startProduction reject names its cause (queue-full -> 'Finish the current
      // building first') instead of the generic 'Cannot build that yet'.
      this.rejectMessage = rejectCopy(ev.kind, ev.detail, isUnitQueueFullReject(world, ev.kind, ev.detail));
      this.rejectUntilMs = this.nowMs() + Hud.REJECT_BANNER_MS;
    }
    this.rejectConsumedAbs = dropped + events.length;
  }

  private updateTopBar(world: World): void {
    const player = world.players[LOCAL_PLAYER]!;
    // Seed on the first frame (no boot count-up from $0); animate in-match deltas thereafter.
    this.shownCredits = nextShownCredits(this.shownCredits, player.credits, this.creditsSeeded);
    this.creditsSeeded = true;
    this.creditsEl.textContent = `$${Math.round(this.shownCredits)}`;

    const power = world.game.players[LOCAL_PLAYER]!.power;
    this.powerEl.textContent = `Power ${power.produced}/${power.drained}`;
    this.powerEl.classList.toggle('low', power.isLowPower);
    // Real power bar: fill = drained/produced, pulsing red when drain exceeds supply. When NOT in
    // low power but drain is within 10% of production, an amber WARNING zone (no pulse) flags the
    // near-brownout. `.low` (red pulse) takes precedence — powerBarWarn returns false while low.
    const frac = powerBarFraction(power.produced, power.drained);
    this.powerFillEl.style.width = `${Math.round(frac * 100)}%`;
    this.powerBarEl.classList.toggle('low', power.isLowPower);
    this.powerBarEl.classList.toggle('warn', powerBarWarn(power.produced, power.drained, power.isLowPower));
  }

  /**
   * Signature of the last-written selection panel (the exact inputs selectionPanelHtml consumes).
   * cycle-20 FIX 2: updateSelected ran every rAF frame and rebuilt selectedEl.innerHTML
   * unconditionally while a selection existed — re-parsing an identical string 60x/s. Every sibling
   * panel (sidebar, feed, chips) is already signature-guarded; this brings the selection panel in
   * line. '' is the hidden/empty state, so the first non-empty render always writes.
   */
  private lastSelectedSig = '';

  private updateSelected(world: World): void {
    const ids = [...this.input.selected];
    // cycle-4 P2-6: with NO own selection but a live enemy INSPECTED (left-click on a hostile), show
    // that enemy's name + HP in the panel — read-only intel. Own selection always takes precedence;
    // an inspected id is only surfaced when `selected` is empty (an own select clears inspect). An
    // inspected enemy shows NAME + HP only: NO rank/veterancy line, NO count note, NO own-only
    // affordances (group chips are rendered separately and untouched here).
    const inspectedId =
      ids.length === 0 && this.input.inspected !== undefined ? this.input.inspected : undefined;
    if (ids.length === 0 && inspectedId === undefined) {
      // Empty state: hide + clear once (guarded so we don't re-clear an empty panel every frame).
      if (this.lastSelectedSig !== '') {
        this.selectedEl.innerHTML = '';
        this.lastSelectedSig = '';
      }
      this.selectedEl.style.display = 'none';
      return;
    }
    this.selectedEl.style.display = 'block';
    const isInspected = inspectedId !== undefined;
    const primary = world.entities.get(isInspected ? inspectedId! : ids[0]!);
    if (!primary) {
      // Inspected corpse or emptied selection: clear the panel (and hide it when nothing remains).
      if (this.lastSelectedSig !== '') {
        this.selectedEl.innerHTML = '';
        this.lastSelectedSig = '';
      }
      if (isInspected) this.selectedEl.style.display = 'none';
      return;
    }
    const name = world.types.nameOf(primary.typeId) ?? '?';
    const buildingDef = getBuildingDef(world.rules, name);
    const def = buildingDef ?? getUnitDef(world.rules, name);
    // cycle-23 P2: an inspected ENEMY that fogs out must stop streaming live intel — mirror the
    // renderer's draw gate (mode-aware). Own selections are never fog-gated.
    if (
      isInspected &&
      !inspectedPanelVisible(
        this.fogView,
        buildingDef !== undefined,
        primary.cellX,
        primary.cellY,
        buildingDef?.foundation.w ?? 1,
        buildingDef?.foundation.h ?? 1,
      )
    ) {
      if (this.lastSelectedSig !== '') {
        this.selectedEl.innerHTML = '';
        this.lastSelectedSig = '';
      }
      this.selectedEl.style.display = 'none';
      return;
    }
    const maxHp = def?.strength ?? primary.hp;
    // Clamp the shown HP to max: a heal/veterancy overshoot (e.g. 900 on a 400-HP def) must read
    // 400/400, never 900/400.
    const shownHp = Math.min(primary.hp, maxHp);
    const panelInput: SelectionPanelInput = {
      typeName: name,
      shownHp,
      maxHp,
      isBuilding: buildingDef !== undefined,
      veterancy: primary.veterancy,
      isInspected,
      extraCount: ids.length - 1,
    };
    // Early-return when the panel inputs are unchanged so an idle selection does not re-parse an
    // identical innerHTML string once per rAF frame. selectionPanelSig covers every field the HTML
    // consumes, so any visible change (HP, veterancy, type, count, inspect flag) forces a rewrite.
    const sig = selectionPanelSig(panelInput);
    if (sig === this.lastSelectedSig) return;
    this.lastSelectedSig = sig;
    this.selectedEl.innerHTML = selectionPanelHtml(panelInput);
  }

  /** Compute the producible items for the local player given current buildings. */
  /**
   * All candidate technos for a queue kind (the FULL tech line for that tab),
   * regardless of prereqs/factory — RA2 SHOWS the whole line and greys what is
   * not yet available. The MCV is excluded (not sidebar-buildable in the slice).
   */
  private candidatesFor(world: World, kind: QueueKind): SidebarCandidate[] {
    const out: SidebarCandidate[] = [];
    // iniIndex = the item's DECLARATION position in the rules map (Map iteration preserves INI
    // insertion order). Threaded onto each candidate so compareSidebarItems can order a tab by
    // techLevel then INI order (RA2 cameo layout). Indexed across the FULL map (not just this
    // tab's members) so the index is a stable global ordinal; buildings and units are separate
    // maps, so a unit tab's iniIndex is that unit's index within the units map.
    let bi = 0;
    for (const [name, b] of world.rules.buildings) {
      const iniIndex = bi++;
      // TechLevel < 0 means UNBUILDABLE from the sidebar (vanilla `TechLevel=-1`): the Construction
      // Yard (NACNST, deploys from an MCV — never a sidebar cameo) and any other -1 techno are
      // dropped, matching retail. This is why the BUILD tab is NAPOWR.. not NACNST, NAPOWR..
      if (b.techLevel < 0) continue;
      if (queueKindForType(world.rules, name) !== kind) continue;
      out.push({
        typeName: name, cost: b.cost, kind, isBuilding: true, prerequisites: b.prerequisites,
        techLevel: b.techLevel, iniIndex,
      });
    }
    let ui = 0;
    for (const [name, u] of world.rules.units) {
      const iniIndex = ui++;
      if (u.deploysInto) continue; // MCV is not sidebar-buildable
      if (u.techLevel < 0) continue; // unbuildable (TechLevel=-1) — same retail rule as buildings
      if (queueKindForType(world.rules, name) !== kind) continue;
      out.push({
        typeName: name, cost: u.cost, kind, isBuilding: false, prerequisites: u.prerequisites,
        techLevel: u.techLevel, iniIndex,
      });
    }
    return out;
  }

  /** The front-of-queue snapshot for a kind (type/state/pct), for progress. */
  private queueFront(world: World, kind: QueueKind): QueueFront {
    const q = world.game.players[LOCAL_PLAYER]!.production[kind]!;
    const front = q.items[0] as ProductionItem | undefined;
    if (!front) return {};
    const typeName = world.types.nameOf(front.typeId);
    // Build clock from TIME progress (charged of charged+ticksRemaining), NOT credits. A
    // credits-based pct (1 - remainingCost/cost) pins at 100 ~15 ticks early when a same-kind
    // factory dies mid-build: the overpay-clamped completion charge zeroes remainingCost before
    // charged reaches the (grown) T. buildProgressPct only reaches 100 when the item is truly Ready
    // (ticksRemaining 0); resolveSidebarItem separately forces 100 for the Ready state.
    const pct = buildProgressPct(front.charged, front.ticksRemaining);
    // exactOptionalPropertyTypes: OMIT typeName when the intern lookup misses (latent-only —
    // a queued item's typeId is always interned) instead of assigning `undefined` into an
    // optional-string field. Surfaced by wiring apps/client into the typecheck gate (c8 P0).
    return typeName !== undefined ? { typeName, state: front.state, pct } : { state: front.state, pct };
  }

  /**
   * Whether a structure QUEUE is busy (occupied, so its cap-of-1 greys other cameos in it). Only
   * the two structure queues (Building, Defense) have this cap; a unit queue is never "busy" for
   * greying (units queue freely), so this returns false for Infantry/Vehicle. Read-only over the
   * sim. Per-queue so the Building and Defense lines gate independently (concurrent building).
   */
  private queueBusyFor(world: World, kind: QueueKind): boolean {
    if (kind !== QueueKind.Building && kind !== QueueKind.Defense) return false;
    return world.game.players[LOCAL_PLAYER]!.production[kind]!.items.length > 0;
  }

  /** Resolve the active tab's full item list (available + greyed + producing). */
  private resolvedItems(world: World): SidebarItem[] {
    const kind = this.activeTab;
    const owned = ownedBuildingTypes(world, LOCAL_PLAYER);
    const hasFactory = factoriesForQueue(world, LOCAL_PLAYER, kind).length > 0;
    const front = this.queueFront(world, kind);
    const label = factoryLabelFor(kind);
    // Structure-queue cap (vanilla: one item per structure line). Each structure queue (Building
    // AND the concurrent Defense queue) holds at most one item; when THAT line is non-empty, every
    // OTHER cameo in the SAME line greys ('Busy'). This is PER-QUEUE now: a NAPOWR on the Building
    // queue no longer greys NALASR on the Defense queue and vice versa. The active tab is a single
    // queue kind, so the busy flag is that queue's occupancy (only relevant for the two structure
    // queues; unit queues ignore the flag). The candidate that IS the front is handled by
    // resolveSidebarItem step 1 (producing/ready) before the busy check.
    const structureQueueBusy = this.queueBusyFor(world, kind);
    const items = this.candidatesFor(world, kind).map((c) =>
      resolveSidebarItem(c, owned, hasFactory, front, label, { structureQueueBusy }),
    );
    items.sort(compareSidebarItems);
    return items;
  }

  /**
   * The producible-status snapshot (UPPERCASE type -> status) across ALL queue kinds for the
   * local player. Mirrors {@link resolvedItems}' per-kind resolution but folds every tab into one
   * map, so a prereq unlock in a NON-active tab (e.g. a War Factory dropping while the Build tab
   * is showing) is still seen by the "new construction options" diff. Read-only over the sim.
   */
  private producibleStatusMap(world: World): Map<string, SidebarItemStatus> {
    const owned = ownedBuildingTypes(world, LOCAL_PLAYER);
    const out = new Map<string, SidebarItemStatus>();
    for (const kind of SIDEBAR_TABS) {
      const hasFactory = factoriesForQueue(world, LOCAL_PLAYER, kind).length > 0;
      const front = this.queueFront(world, kind);
      const label = factoryLabelFor(kind);
      // Per-queue busy: the Building and Defense structure lines gate independently.
      const structureQueueBusy = this.queueBusyFor(world, kind);
      for (const c of this.candidatesFor(world, kind)) {
        const item = resolveSidebarItem(c, owned, hasFactory, front, label, { structureQueueBusy });
        out.set(c.typeName.toUpperCase(), item.status);
      }
    }
    return out;
  }

  /**
   * Fire the "New construction options" EVA line ONCE when a prereq (or matching-factory) unlock
   * flips >=1 producible item from greyed to available. Driven by an OWNED-SET change (the same
   * trigger the sidebar rebuilds on): recompute the producible-status snapshot only when the owned
   * signature changes, diff prev->new via {@link hasNewConstructionOption} (which by construction
   * excludes affordability), and cue the line subject to a short cooldown. The FIRST scan only
   * seeds the snapshot (so the initial base build never fires), and the cue degrades gracefully
   * when the manifest lacks the key (playEva no-ops on an undefined stem). Local player only;
   * read-only over the sim, wall-clock timing (never sim ticks) — no determinism impact.
   */
  private scanConstructionOptions(world: World): void {
    // Owned-set signature: the SORTED set of owned building types. Only recompute statuses when
    // this changes (a build/loss) — an owned-set change is the ONLY thing that flips a prereq/
    // factory greyed<->available, so a static frame pays nothing.
    const owned = ownedBuildingTypes(world, LOCAL_PLAYER);
    const ownedSig = [...owned].sort().join(',');
    if (ownedSig === this.lastOwnedSig) return;
    this.lastOwnedSig = ownedSig;

    const next = this.producibleStatusMap(world);
    // Pure seed/diff/cooldown transition (unit-tested without a world or DOM).
    const d = constructionCueDecision(
      this.prevProducible,
      next,
      this.producibleSeeded,
      this.nowMs(),
      this.constructionOptionsReadyAt,
      Hud.CONSTRUCTION_OPTIONS_COOLDOWN_MS,
    );
    this.prevProducible = d.nextPrev;
    this.producibleSeeded = d.seeded;
    this.constructionOptionsReadyAt = d.readyAt;
    if (!d.fire) return;
    // Fire via the SoundManager EVA queue. The manifest stem is undefined when the running dev
    // server predates the manifest key — playEva('' | undefined) is a safe no-op, so the cue
    // simply stays silent until the server is restarted with the new manifest entry.
    const stem = this.manifest?.eva['NewConstructionOptions'];
    if (stem) this.sound?.playEva(stem);
  }

  private updateSidebar(world: World): void {
    const items = this.resolvedItems(world);

    // Rebuild the grid only when the SET of item types for this tab changes — NOT when a
    // status/order changes. The signature is the SORTED set of type names (order-independent),
    // so a cameo's status flip (which used to reshuffle order and change the join) can never tear
    // down and rebuild the grid. Rebuilding recreated every <img>, which re-fetched its cameo and
    // flashed the whole sidebar to empty boxes each frame a status changed; keeping the DOM and
    // only mutating per-frame fields (status classes, badge, clock) below fixes that flash.
    const sig = `${this.activeTab}|${items.map((i) => i.typeName).slice().sort().join(',')}`;
    if (sig !== this.lastSidebarSig) {
      this.lastSidebarSig = sig;
      this.sidebarEl.innerHTML = '';
      for (const item of items) {
        this.sidebarEl.appendChild(this.buildCameoButton(item));
      }
    }

    // Per-type queued counts (badge when >1) and the live credit balance (affordability dim).
    const counts = queuedCountsByType(world, LOCAL_PLAYER, this.activeTab);
    const credits = world.players[LOCAL_PLAYER]!.credits;

    // Poke per-frame state onto each button, and refresh the LIVE item map the
    // click handler reads. The handler must never act on the item captured at
    // button-build time: that snapshot's `status` goes stale the moment
    // production advances (a READY click would re-queue instead of placing).
    const byType = new Map(items.map((i) => [i.typeName, i]));
    this.liveItems = byType;
    for (const btn of Array.from(this.sidebarEl.children) as HTMLElement[]) {
      const type = btn.dataset['type']!;
      const item = byType.get(type);
      if (!item) continue;
      this.updateCameoButton(btn, item, counts.get(type) ?? 0, credits);
    }
  }

  /** Live per-frame sidebar items by type name (see updateSidebar). */
  private liveItems = new Map<string, SidebarItem>();

  /** The renderer's mode-aware fog view; gates the inspected-enemy panel (cycle-23 P2). */
  private fogView: FogView | undefined;

  /** Thread the SAME FogView the renderer draws with (main.ts, after fog construction). */
  setFogView(view: FogView): void {
    this.fogView = view;
  }

  /** Build one cameo button (image + cost + clock overlay + labels). */
  private buildCameoButton(item: SidebarItem): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.className = 'cameo';
    btn.dataset['type'] = item.typeName;
    btn.dataset['building'] = String(item.isBuilding);
    const img = document.createElement('img');
    img.className = 'cameo-img';
    img.src = this.cameoFor(item.typeName);
    img.alt = item.typeName;
    img.draggable = false;
    btn.appendChild(img);
    // Clock sweep overlay (conic-gradient driven by --pct).
    const clock = document.createElement('span');
    clock.className = 'cameo-clock';
    btn.appendChild(clock);
    // Cost badge.
    const cost = document.createElement('span');
    cost.className = 'cameo-cost';
    cost.textContent = `$${item.cost}`;
    btn.appendChild(cost);
    // Name strip (player-facing display name).
    const name = document.createElement('span');
    name.className = 'cameo-name';
    name.textContent = displayNameOf(item.typeName);
    btn.appendChild(name);
    // Queue-count badge (top-right, shown only when >1 queued).
    const badge = document.createElement('span');
    badge.className = 'cameo-badge';
    btn.appendChild(badge);
    // READY flash label.
    const ready = document.createElement('span');
    ready.className = 'cameo-ready';
    ready.textContent = 'READY';
    btn.appendChild(ready);
    // ON HOLD label (shown only while the cameo's front build is paused — .cameo.onhold in CSS).
    const onhold = document.createElement('span');
    onhold.className = 'cameo-onhold';
    onhold.textContent = 'ON HOLD';
    btn.appendChild(onhold);
    btn.addEventListener('click', () => this.onSidebarClick(item));
    // Right-click cancels a queued/building/ready item for this cameo's queue (refund via sim).
    btn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.onSidebarCancel(item);
    });
    return btn;
  }

  /** Update a cameo button's per-frame state (clock, greyed, ready, badge, affordability). */
  private updateCameoButton(btn: HTMLElement, item: SidebarItem, queuedCount: number, credits: number): void {
    btn.classList.toggle('greyed', item.status === 'greyed');
    btn.classList.toggle('producing', item.status === 'producing');
    btn.classList.toggle('onhold', item.status === 'onhold');
    btn.classList.toggle('ready', item.status === 'ready');
    (btn as HTMLButtonElement).disabled = item.status === 'greyed';
    // The clock sweep freezes at the item's progress while ON HOLD (paused build) and tracks it
    // live while producing; every other status parks it at 0. So a stalled front shows a static
    // partial clock, not a running sweep.
    const clockPct = item.status === 'producing' || item.status === 'onhold' ? item.progress : 0;
    btn.style.setProperty('--pct', `${clockPct}`);
    // Affordability: dim + red cost when unbuildable this instant (visual only; click unchanged).
    // Affordability dim applies ONLY to an 'available' (not-yet-started, buildable) cameo — a
    // producing/onhold/ready cameo has ALREADY been paid for, so dimming it "can't afford" fights
    // its own producing-sweep / ON HOLD / green READY cue (a completed building you can't currently
    // out-spend would otherwise flash READY and look greyed at once). Greyed cameos keep their own
    // reason.
    const unaffordable = cameoDimsForFunds(item.status, item.cost, credits);
    btn.classList.toggle('unaffordable', unaffordable);
    // Queue-count badge: show a small count only when more than one is queued.
    const badge = btn.querySelector('.cameo-badge') as HTMLElement | null;
    if (badge) {
      if (queuedCount > 1) {
        badge.textContent = String(queuedCount);
        badge.style.display = 'block';
      } else {
        badge.style.display = 'none';
      }
    }
    const label = displayNameOf(item.typeName);
    btn.title = item.disabledReason
      ? `${label} — ${item.disabledReason}`
      : unaffordable
        ? `${label} — $${item.cost} (not enough funds)`
        : `${label} — $${item.cost}`;
  }

  /**
   * Right-click on a cameo: cancel this type's production for its queue. When the item is a READY
   * building the player may be mid-placement — cancel the placement ghost too. The refund itself is
   * a CancelProduction order (the sim refunds exactly the spent credits); it is emitted through the
   * InputController's cancelProduction bridge when present. Cancelling a not-yet-started item is a
   * no-op (nothing queued). See sim production.ts cancelProduction.
   */
  private onSidebarCancel(item: SidebarItem): void {
    const live = this.liveItems.get(item.typeName) ?? item;
    // Only queued/building/ready items have anything to cancel.
    if (live.status === 'available' || live.status === 'greyed') return;
    // A READY building whose placement ghost is up: drop the ghost first (placement mode UI).
    if (live.isBuilding && live.status === 'ready') {
      const p = this.input.placement;
      if (p && p.typeName.toUpperCase() === live.typeName.toUpperCase()) this.input.cancelPlacement();
    }
    // Emit the refund order via the InputController's cancel bridge. Accessed through a structural
    // optional type so this file stays decoupled from controls.ts's exact surface: when the bridge
    // exists it pushes a CancelProduction order; when absent (older build) the ghost cancel above
    // still ran.
    const bridge = this.input as unknown as CancelProductionBridge;
    bridge.cancelProduction?.(live.kind, live.typeName);
  }

  private onSidebarClick(item: SidebarItem): void {
    // Resolve the CURRENT state — the `item` argument is the build-time
    // snapshot and its status may be stale (see updateSidebar).
    const live = this.liveItems.get(item.typeName) ?? item;
    if (live.status === 'greyed') return; // disabled — no order
    if (live.isBuilding && live.status === 'ready') {
      // Building already finished — enter placement mode.
      this.input.beginPlacement(live.typeName);
      return;
    }
    this.input.startProduction(live.typeName);
  }

  /**
   * Drive the shared hint banner. Placement mode (an active user action) takes priority and
   * shows the placement hint. Otherwise, if a local-player rejection is still within its ~2s
   * window, show it styled RED so a silently-no-op'd order (e.g. clicking a sidebar item
   * before its factory exists) gives visible feedback. Both reuse the one `#placement-hint`
   * element; the reject expires purely on the render-side clock.
   */
  private updatePlacementHint(world: World): void {
    const p = this.input.placement;
    if (p) {
      // Active placement overrides the reject banner (the ghost + this hint are the feedback).
      // Re-run the pure placement query so the hint can distinguish 'Blocked' (cells bad) from
      // 'Too far from base' (cells ok, out of radius) rather than a generic 'valid cell'.
      const r = checkPlacement(world, LOCAL_PLAYER, p.typeName, p.cellX, p.cellY);
      this.placementHintEl.style.display = 'block';
      this.placementHintEl.classList.remove('reject');
      this.placementHintEl.textContent = placementHintCopy(p.typeName, r.cellsOk, r.adjacencyOk);
      this.placementHintEl.classList.toggle('ok', r.ok);
      return;
    }
    if (this.rejectMessage !== null && this.nowMs() < this.rejectUntilMs) {
      this.placementHintEl.style.display = 'block';
      this.placementHintEl.classList.remove('ok');
      this.placementHintEl.classList.add('reject');
      this.placementHintEl.textContent = this.rejectMessage;
      return;
    }
    // Neither placing nor showing a fresh reject: clear the banner.
    this.rejectMessage = null;
    this.placementHintEl.classList.remove('reject', 'ok');
    this.placementHintEl.style.display = 'none';
  }

  /**
   * The most-recent RELEVANT events, newest last; older rows are POSITION-dimmed (lower opacity
   * toward the top) via the per-row inline opacity below — not a timed fade. The raw stream is
   * filtered ({@link filterFeedEvents}) to drop CreditsChanged spam and other players' scoped
   * events, keeping only the local player's meaningful beats + rejects. Rows leave only when newer
   * events push them past {@link Hud.FEED_LIMIT} (no wall-clock auto-dismiss — a v1 simplification).
   */
  private updateFeed(world: World): void {
    // Track every id that has been local-owned so a later death of that id attributes to us.
    for (const e of world.entities.valuesInOrder()) {
      if (e.owner === LOCAL_PLAYER) this.everLocalIds.add(e.id);
    }
    const events = world.events;
    const dropped = eventsDroppedOf(world);
    // Match restart: the log shrank below what we consumed — drop the stale kept tail and rescan.
    if (dropped + events.length < this.feedConsumedAbs) {
      this.feedConsumedAbs = 0;
      this.feedKept = [];
    }
    // Incrementally fold ONLY the events appended since last frame into the rolling kept tail, so
    // per-frame cost is O(new events) instead of O(whole log) — the point of this fix. The keep
    // predicate reads the live everLocalIds snapshot (grows-only), so a decision made here is
    // stable and never needs revisiting.
    const start = resumeScanIndex(this.feedConsumedAbs, events.length, dropped);
    let appended = false;
    for (let i = start; i < events.length; i++) {
      if (keepFeedEvent(events[i]!, LOCAL_PLAYER, this.everLocalIds)) {
        this.feedKept.push(events[i]!);
        appended = true;
      }
    }
    this.feedConsumedAbs = dropped + events.length;
    if (appended && this.feedKept.length > Hud.FEED_LIMIT) {
      // Keep only the newest FEED_LIMIT rows (never let the buffer grow unbounded).
      this.feedKept.splice(0, this.feedKept.length - Hud.FEED_LIMIT);
    }
    // Rebuild the DOM only when a NEW kept row was appended (the tail changed). Nothing kept this
    // frame -> the visible rows are unchanged, so skip the O(rows) DOM rebuild entirely.
    if (!appended) return;
    const recent = this.feedKept;
    this.feedEl.innerHTML = '';
    recent.forEach((ev, i) => {
      const row = document.createElement('div');
      row.className = 'feed-row';
      row.style.opacity = String(0.4 + (0.6 * (i + 1)) / recent.length);
      row.textContent = feedEventCopy(ev, isUnitQueueFullReject(world, ev.kind, ev.detail));
      this.feedEl.appendChild(row);
    });
  }
}
