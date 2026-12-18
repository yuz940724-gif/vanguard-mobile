// Sidebar producible-state logic (pure — unit tested in sidebar.test.ts).
//
// The RA2 sidebar is a two-column grid of cameo BUTTONS, tabbed by queue kind
// (Buildings / Infantry / Vehicles). Each button can be in one of several states:
//   * available   — buildable now (prereqs met, a matching factory is live).
//   * greyed       — shown but disabled because a prerequisite building is not
//                    owned, OR no matching factory exists. RA2 SHOWS (not hides)
//                    these so the player sees the full tech tree; we name the
//                    missing prereq in a tooltip. (`reason` carries which.)
//   * producing    — this item is the FRONT of its queue and charging (pct 0..100).
//   * ready         — fully built. Buildings await placement (click -> placement
//                     mode); units have exited. Flashing READY label in the UI.
//
// This module takes PLAIN inputs (rules-ish records, owned set, queue snapshots)
// rather than the whole World, so it is testable with synthetic fixtures and has
// no sim coupling. main/hud adapts the live World into these inputs.

import {
  QueueKind,
  ProductionItemState,
  type Prerequisites,
} from '@vanguard/sim';

/**
 * Human display names for the slice's technos, keyed by canonical (UPPERCASE) INI id. The sim
 * defs carry only the INI id (rules.ts has no caption field), so the client owns this mapping.
 * Lives here (not hud.ts) so both the sidebar tooltip AND the HUD can resolve friendly names;
 * hud.ts re-exports {@link displayNameOf}/{@link DISPLAY_NAMES} for backward compatibility.
 */
export const DISPLAY_NAMES: Readonly<Record<string, string>> = {
  NACNST: 'Construction Yard',
  NAPOWR: 'Tesla Reactor',
  NANRCT: 'Nuclear Reactor',
  NAREFN: 'Ore Refinery',
  NAWEAP: 'War Factory',
  NAHAND: 'Barracks',
  NARADR: 'Radar Tower',
  NALASR: 'Sentry Gun',
  HTNK: 'Rhino Heavy Tank',
  HARV: 'War Miner',
  SMCV: 'MCV',
  MCV: 'MCV',
  // Retail RA2 infantry ids: E1 is the Allied GI, E2 the Soviet Conscript (the
  // slice's basic infantry). FLAKT is the Flak Trooper — not in the v1 slice.
  E1: 'GI',
  E2: 'Conscript',
  DOG: 'Attack Dog',
};

/**
 * Player-facing name of a techno type. Prefers {@link DISPLAY_NAMES}; otherwise title-cases the
 * raw INI id (strips a leading 2-char faction prefix like `NA`/`GA`/`YA` when it precedes >=3
 * more chars) so an unmapped id reads as words rather than a code. Pure.
 */
export function displayNameOf(typeName: string): string {
  const canon = typeName.toUpperCase();
  const mapped = DISPLAY_NAMES[canon];
  if (mapped !== undefined) return mapped;
  return humanizeType(canon);
}

/** Title-case an unmapped INI id: drop a faction prefix, lower-case the remainder capitalized. */
function humanizeType(canon: string): string {
  const body = /^(NA|GA|YA)[A-Z0-9]{3,}$/.test(canon) ? canon.slice(2) : canon;
  return body.charAt(0) + body.slice(1).toLowerCase();
}

/** A candidate producible techno as the sidebar sees it (rules-derived). */
export interface SidebarCandidate {
  readonly typeName: string;
  readonly cost: number;
  readonly kind: QueueKind;
  readonly isBuilding: boolean;
  readonly prerequisites: Prerequisites;
  /**
   * Tech-level gate (vanilla `TechLevel=`) — the PRIMARY cameo sort key (ascending), so a tab
   * lists its cheapest-tech items first the way retail RA2 orders cameos. Optional so pre-order
   * fixtures/callers can omit it (defaults to 0 in {@link compareSidebarItems}).
   */
  readonly techLevel?: number;
  /**
   * The item's declaration index in the rules INI (insertion order of the rules map). The
   * SECONDARY sort key (ascending) after tech level, so two same-tech items keep their INI order
   * rather than reshuffling by cost/name. Optional (defaults to 0).
   */
  readonly iniIndex?: number;
}

/**
 * The visible state of one sidebar cameo button.
 *   * `onhold` — this cameo IS the queue front but its build is PAUSED (state OnHold: out of
 *     funds, low power, or a lost factory). Distinct from `producing` so the cameo can show a
 *     frozen clock + an 'ON HOLD' label rather than a live sweep. Frozen progress is carried.
 */
export type SidebarItemStatus = 'available' | 'greyed' | 'producing' | 'ready' | 'onhold';

/** A minimal snapshot of the FRONT item of a player's queue, for progress. */
export interface QueueFront {
  /** Canonical (UPPERCASE) type name of the front item, or undefined if empty. */
  readonly typeName?: string;
  /** ProductionItemState of the front item. */
  readonly state?: ProductionItemState;
  /** Build progress 0..100 of the front item. */
  readonly pct?: number;
}

/** The fully-resolved render state of one sidebar cameo. */
export interface SidebarItem {
  readonly typeName: string;
  readonly cost: number;
  readonly kind: QueueKind;
  readonly isBuilding: boolean;
  readonly status: SidebarItemStatus;
  /** For producing/onhold: 0..100 (onhold carries the FROZEN progress). For others: 0. */
  readonly progress: number;
  /** Tech-level gate — primary stable sort key (see {@link compareSidebarItems}). Defaults 0. */
  readonly techLevel?: number;
  /** INI declaration index — secondary stable sort key. Defaults 0. */
  readonly iniIndex?: number;
  /**
   * Why a `greyed` item is disabled (human-readable), or undefined when enabled.
   * Either `Requires <A|B>` (missing prereq) or `Needs <factory>` (no factory).
   */
  readonly disabledReason?: string;
}

/**
 * Human-readable name of the FIRST unmet prerequisite AND-term, formatted as its
 * OR-alternatives joined by ' or '. Returns undefined when every term is
 * satisfied. Used for the greyed-button tooltip. Pure.
 *
 * Each raw INI token is mapped through {@link DISPLAY_NAMES} so the tooltip reads
 * 'Requires Power Plant' — never 'Requires GAPOWR or NAPOWR or NANRCT or YAPOWR'.
 * Alias tokens with no display name in the current slice are DROPPED (a cross-faction
 * power-plant list collapses to the one slice building the player would actually build),
 * de-duplicated so 'Power Plant or Power Plant' can't happen. If every alternative in the
 * unmet term is unknown, we fall back to the raw uppercased tokens so the tooltip is never
 * blank (better a code than nothing).
 */
export function firstUnmetPrereq(prereq: Prerequisites, owned: ReadonlySet<string>): string | undefined {
  for (const term of prereq) {
    let anyOwned = false;
    for (const alt of term) {
      if (owned.has(alt.toUpperCase())) { anyOwned = true; break; }
    }
    if (anyOwned) continue;
    // Map known tokens to display names, dropping unknown aliases; de-dup the result.
    const named: string[] = [];
    for (const alt of term) {
      const name = DISPLAY_NAMES[alt.toUpperCase()];
      if (name !== undefined && !named.includes(name)) named.push(name);
    }
    if (named.length > 0) return named.join(' or ');
    // No alternative has a display name: fall back to raw codes (never a blank tooltip).
    return term.map((a) => a.toUpperCase()).join(' or ');
  }
  return undefined;
}

/**
 * Options carrying cross-item queue context resolveSidebarItem needs beyond the single
 * candidate's own state. Kept a small optional bag so existing callers/tests that do not
 * exercise the structure-queue cap can omit it (defaults preserve prior behavior).
 */
export interface ResolveOpts {
  /**
   * True when THIS candidate's OWN structure queue already holds an item that is NOT this
   * candidate. Only meaningful for a BUILDING candidate; each structure queue (Building AND the
   * concurrent Defense queue) caps at ONE item at a time (vanilla — no build backlog): while a
   * structure is building/held-ready, every OTHER cameo IN THE SAME QUEUE is greyed because
   * StartProduction would be rejected `queue-full` (see @vanguard/sim production.ts
   * maxQueueLenFor). Crucially this is now PER-QUEUE: a NAPOWR occupying the Building queue must
   * NOT grey NALASR (which lives on the Defense queue) and vice versa — the two structure lines
   * build concurrently. The client passes the busy flag for the candidate's OWN queue kind
   * (queueKindForType), so a Defense cameo reads the Defense queue's occupancy, a Building cameo
   * the Building queue's. Defaults false.
   */
  readonly structureQueueBusy?: boolean;
}

/**
 * Resolve one candidate's full sidebar state given the owned buildings, whether a
 * matching factory is live for its queue, and the front-of-queue snapshot for its
 * kind. Precedence (RA2-faithful):
 *   1. If this candidate IS the queue front: `ready` (state Ready) else `producing`.
 *   2. Else if a prereq is unmet: `greyed` with `Requires <...>`.
 *   3. Else if no matching factory: `greyed` with `Needs <factory>`.
 *   4. Else if this is a BUILDING and the structure queue is already busy with another
 *      structure: `greyed` with `Busy` (the one-building-at-a-time cap — a StartProduction
 *      here would be rejected `queue-full`).
 *   5. Else: `available`.
 * `factoryLabel` names the missing factory for the tooltip (e.g. 'a War Factory').
 */
export function resolveSidebarItem(
  cand: SidebarCandidate,
  owned: ReadonlySet<string>,
  hasFactory: boolean,
  front: QueueFront,
  factoryLabel: string,
  opts: ResolveOpts = {},
): SidebarItem {
  const canon = cand.typeName.toUpperCase();
  // 1. Queue-front takes priority — an item can be building even if (rare) its
  //    prereq was later lost; showing its true progress is correct.
  if (front.typeName === canon) {
    if (front.state === ProductionItemState.Ready) {
      // 'ready' is the BUILDING-ONLY "completed, click to place" cue (green border + READY flash).
      // A completed UNIT also sits in Ready when its factory exit is blocked/destroyed, but a unit
      // has no placement affordance — showing it the green READY cue is wrong. Keep it 'producing'
      // at 100% (a finished cameo that exits once the door clears), no placement cue.
      if (cand.isBuilding) return { ...base(cand), status: 'ready', progress: 100 };
      return { ...base(cand), status: 'producing', progress: 100 };
    }
    // OnHold (out of funds / low power / lost factory) reads as a PAUSED build: a frozen clock at
    // the current progress + an 'ON HOLD' cameo label. Checked BEFORE producing so a stalled front
    // never shows a live sweep. The frozen progress is the item's own charged pct.
    if (front.state === ProductionItemState.OnHold) {
      return { ...base(cand), status: 'onhold', progress: clampPct(front.pct ?? 0) };
    }
    return { ...base(cand), status: 'producing', progress: clampPct(front.pct ?? 0) };
  }
  // 2. Missing prerequisite.
  const unmet = firstUnmetPrereq(cand.prerequisites, owned);
  if (unmet !== undefined) {
    return { ...base(cand), status: 'greyed', progress: 0, disabledReason: `Requires ${unmet}` };
  }
  // 3. No matching factory.
  if (!hasFactory) {
    return { ...base(cand), status: 'greyed', progress: 0, disabledReason: `Needs ${factoryLabel}` };
  }
  // 4. Structure queue busy (building cap == 1): another building is already in the queue, so
  //    this one cannot start yet. Mirrors the sim's `queue-full` reject deterministically.
  if (cand.isBuilding && opts.structureQueueBusy === true) {
    return { ...base(cand), status: 'greyed', progress: 0, disabledReason: 'Busy' };
  }
  // 5. Buildable now.
  return { ...base(cand), status: 'available', progress: 0 };
}

/** Common fields copied from a candidate onto a resolved item (incl. the stable sort keys). */
function base(cand: SidebarCandidate): Omit<SidebarItem, 'status' | 'progress' | 'disabledReason'> {
  return {
    typeName: cand.typeName,
    cost: cand.cost,
    kind: cand.kind,
    isBuilding: cand.isBuilding,
    techLevel: cand.techLevel ?? 0,
    iniIndex: cand.iniIndex ?? 0,
  };
}

/**
 * Count how many of each (canonical UPPERCASE) type name appear in a queue's item type list,
 * returned as a Map. Used to badge a cameo when >1 of that type is queued. Pure — the caller
 * supplies the queue's front-to-back type names. Empty input yields an empty map.
 */
export function countByType(typeNames: readonly string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of typeNames) {
    const key = t.toUpperCase();
    out.set(key, (out.get(key) ?? 0) + 1);
  }
  return out;
}

/**
 * Whether a cameo should render as UNAFFORDABLE (dimmed + red cost): its cost exceeds the current
 * credit balance. Visual only — click behavior is unchanged (vanilla lets you queue with no money
 * and the build pauses). Pure.
 */
export function isUnaffordable(cost: number, credits: number): boolean {
  return cost > credits;
}

/**
 * Whether a cameo should get the "can't afford" DIM. ONLY an `available` (not-yet-started,
 * buildable) cameo dims for funds — a `producing`/`onhold`/`ready` cameo has ALREADY been paid,
 * so dimming it fights its own producing-sweep / ON HOLD / green READY cue; a `greyed` cameo keeps
 * its own prereq/factory reason. Pure — the single source of truth for the dim, unit-tested.
 */
export function cameoDimsForFunds(status: SidebarItemStatus, cost: number, credits: number): boolean {
  return status === 'available' && isUnaffordable(cost, credits);
}

/** Clamp a percent to the integer 0..100 range. */
export function clampPct(pct: number): number {
  if (!Number.isFinite(pct)) return 0;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

/**
 * Build-clock percent (0..100) for a queue-front item, from its TIME progress — NOT from credits.
 *
 * The cameo clock must track how much of the build is DONE in build-ticks: charged of T total,
 * where T = charged + ticksRemaining. Deriving it from credits (1 - remainingCost/cost) is wrong
 * under the MultipleFactory feature: when a same-kind factory dies mid-build T GROWS and the
 * completion charge is overpay-clamped, so remainingCost hits 0 (credits pct pins 100) roughly
 * ~15 ticks BEFORE the item actually completes (charged >= T). Time progress stays truthful:
 * the clock only reaches 100 when the item is genuinely Ready (ticksRemaining 0).
 *
 * Inputs are the item's own hashed sim fields. `charged`/`ticksRemaining` are both reset to 0 on
 * completion, so a Ready item would read 0/0 here — callers special-case Ready to 100 BEFORE
 * calling this (see resolveSidebarItem step 1). When both are 0 for any other reason we return 0
 * (nothing charged yet), never a divide-by-zero.
 */
export function buildProgressPct(charged: number, ticksRemaining: number): number {
  const c = charged > 0 ? charged | 0 : 0;
  const rem = ticksRemaining > 0 ? ticksRemaining | 0 : 0;
  const total = c + rem;
  if (total <= 0) return 0;
  // FLOOR (not round) so the clock only reads 100 when the item is genuinely time-complete
  // (ticksRemaining 0). A near-done build like 453/454 = 99.78 must NOT round up to 100 and imply
  // Ready — retail keeps the sweep just shy of full until the item actually finishes.
  if (rem > 0) return Math.max(0, Math.min(99, Math.floor((c / total) * 100)));
  return 100;
}

/** The human-readable factory name for a queue kind (tooltip copy). */
export function factoryLabelFor(kind: QueueKind): string {
  switch (kind) {
    case QueueKind.Building: return 'a Construction Yard';
    // Static defenses are con-yard-gated too (factoryKindForQueue maps Defense -> 'building'),
    // so the missing-factory tooltip names the Construction Yard, same as the Building queue.
    case QueueKind.Defense: return 'a Construction Yard';
    case QueueKind.Infantry: return 'a Barracks';
    case QueueKind.Vehicle: return 'a War Factory';
    default: return 'a factory';
  }
}

/** The sidebar tab label for a queue kind. */
export function tabLabelFor(kind: QueueKind): string {
  switch (kind) {
    case QueueKind.Building: return 'Build';
    case QueueKind.Defense: return 'Defense';
    case QueueKind.Infantry: return 'Infantry';
    case QueueKind.Vehicle: return 'Units';
    default: return '?';
  }
}

/**
 * The four sidebar tabs in fixed retail display order: Buildings / Defense / Infantry / Units.
 * The Defense tab holds the concurrent static-defense queue (BuildCat=Combat non-factory buildings
 * like NALASR — see @vanguard/sim queueKindForType), which builds in parallel with the Building
 * queue rather than sharing its cap-of-1.
 */
export const SIDEBAR_TABS: readonly QueueKind[] = [
  QueueKind.Building,
  QueueKind.Defense,
  QueueKind.Infantry,
  QueueKind.Vehicle,
];

/**
 * Compare two resolved items for a STABLE in-tab ordering that NEVER depends on `status`.
 *
 * Order (RA2-faithful cameo layout): TechLevel ASCENDING, then INI DECLARATION order ascending
 * (iniIndex). This lists each tab's earliest-tech cameos first and, within a tech tier, keeps the
 * rules' own declaration order (e.g. BUILD => NAPOWR, NAREFN, NAWEAP, NAHAND, NARADR). typeName is
 * a final deterministic tie-break only if two items share both keys (they never do in the slice).
 *
 * Bug fix history: the sidebar previously floated buildable items above greyed ones (a status-keyed
 * rank). Because a cameo's status flips every time production advances or a prereq/factory appears,
 * that resort reshuffled the whole grid on every status change AND churned the per-type DOM
 * signature, forcing cameo images to re-fetch and flash empty. The order is now purely a function
 * of the candidate's intrinsic fields (techLevel, iniIndex), so a cameo keeps the SAME slot for the
 * whole match regardless of whether it is available, greyed, producing, onhold, or ready. Pure.
 */
export function compareSidebarItems(a: SidebarItem, b: SidebarItem): number {
  const at = a.techLevel ?? 0, bt = b.techLevel ?? 0;
  if (at !== bt) return at - bt;
  const ai = a.iniIndex ?? 0, bi = b.iniIndex ?? 0;
  if (ai !== bi) return ai - bi;
  return a.typeName < b.typeName ? -1 : a.typeName > b.typeName ? 1 : 0;
}
