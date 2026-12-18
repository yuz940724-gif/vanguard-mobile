// MATCH-OVER OVERLAY: the full-screen VICTORY! / DEFEAT banner + end-of-match stats.
//
// SIM ISOLATION. Purely presentational: reads world state (game.global.matchOver / winner /
// per-player defeated) and the unhashed world.events side-channel, mutates DOM only. Never
// mutates the sim. The sim loop keeps running AFTER match over (spectate), so this overlay only
// appears once and offers a "continue watching" dismiss that hides it without stopping the loop.
//
// EVA HOOK. On the transition to match-over it plays the local player's victory or defeat EVA
// speech IF the audio manifest resolved one (probed names EVA_YouAreVictorious / EVA_YouHaveLost,
// wired through the same SoundManager the SoundBridge uses). Missing speech degrades to silence.
//
// STATS are DERIVED from world.events (the same incremental stream the HUD feed + SoundBridge
// read), attributed to the LOCAL player where the event is player-scoped or ownership-tagged:
//   * duration       — world.tick / TICKS_PER_SECOND, formatted m:ss.
//   * units built    — local ConstructionComplete/BuildingPlaced + UnitReady (things we made).
//   * units lost     — UnitKilled/BuildingDestroyed whose victim was a local-owned entity.
//   * credits earned — sum of positive local `CreditsChanged` deltas (harvest income).
// Death ownership uses the same last-scan local-id snapshot trick the SoundBridge uses (the sim
// deletes a victim the tick it dies, so the detail alone cannot say who owned it).

import type { World } from '@vanguard/sim';
import type { SoundManager } from './sound.js';
import type { AudioManifest } from './net.js';
import { eventsDroppedOf, resumeScanIndex } from './hud.js';

/** Sim ticks per second — mirrors the sim's fixed timestep (production.ts TICKS_PER_SECOND). */
const TICKS_PER_SECOND = 15;

/** Logical EVA events this overlay announces (mapped to manifest stems by audioManifest.ts). */
export const MATCH_EVA = {
  victory: 'Victory',
  defeat: 'Defeat',
} as const;

/** The running per-local-player tallies the overlay renders. Pure integers. */
export interface MatchStats {
  unitsBuilt: number;
  unitsLost: number;
  creditsEarned: number;
}

/** Parse the `p<N>` player index leading a scoped detail, or -1. */
export function detailPlayer(detail: string): number {
  const m = /^p(\d+)(?:\s|$)/.exec(detail);
  return m ? Number.parseInt(m[1]!, 10) : -1;
}

/**
 * Parse the victim id from a death detail, or -1. Handles BOTH death detail shapes:
 *   * UnitKilled       — `#<id> by #<killer>`              (leading `#id`)
 *   * BuildingDestroyed — `<TYPE>#<id>@x,y by #<killer>`   (type name, then `#id`)
 * We take the FIRST `#<id>` token in the string. In both shapes that is the victim;
 * the killer's `#<id>` only ever appears after ` by `, so the leading match is safe.
 */
export function victimId(detail: string): number {
  const m = /#(\d+)/.exec(detail);
  return m ? Number.parseInt(m[1]!, 10) : -1;
}

/** Parse the signed credit delta from a `CreditsChanged` detail like `p0 +25` / `p1 -100`. */
export function creditDelta(detail: string): number {
  const m = /([+-]?\d+)\s*$/.exec(detail.trim());
  return m ? Number.parseInt(m[1]!, 10) : 0;
}

/**
 * Fold ONE event into the local player's tallies (pure — no DOM, no world). Both the
 * live overlay and the unit tests drive this so the loss/built/credit accounting is
 * verifiable against real event fixtures. `localIds` is the set of local-owned entity
 * ids as of the PREVIOUS scan (a victim is deleted the tick it dies, so the detail
 * alone cannot say who owned it — we look it up in the last-seen snapshot).
 *
 * `UnitKilled` AND `BuildingDestroyed` both increment `unitsLost` when the victim is
 * local: BuildingDestroyed's `<TYPE>#<id> by #<killer>` detail is parsed by victimId
 * so structure losses are counted, not silently dropped.
 */
export function foldEvent(
  stats: MatchStats,
  kind: string,
  detail: string,
  localPlayer: number,
  localIds: ReadonlySet<number>,
): void {
  const p = detailPlayer(detail);
  switch (kind) {
    case 'UnitReady':
      if (p === localPlayer) stats.unitsBuilt++;
      break;
    // NOTE: buildings are NOT counted here. BuildingPlaced/ConstructionComplete carry no player
    // tag (detail `key@x,y`, construction.ts) and the OPPONENT bot also issues PlaceBuilding, so
    // counting the event would inflate the local built stat with enemy structures in a vs-bot
    // match. Local buildings are instead tallied by entity-ownership in MatchOverlay.scan().
    case 'CreditsChanged':
      if (p === localPlayer) {
        const d = creditDelta(detail);
        if (d > 0) stats.creditsEarned += d;
      }
      break;
    case 'UnitKilled':
    case 'BuildingDestroyed':
      if (localIds.has(victimId(detail))) stats.unitsLost++;
      break;
    default:
      break;
  }
}

/** Format a tick count as m:ss (integer math, no float). */
export function formatDuration(ticks: number): string {
  const totalSec = Math.floor(ticks / TICKS_PER_SECOND);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

/**
 * The [label, value] stat rows for the match-over panel. Pure (testable in node).
 *
 * cycle-15 P2 (copy truthfulness): `unitsBuilt` counts BOTH UnitReady units AND locally-owned
 * structures observed by scan() (ownership-attributed, since BuildingPlaced events carry no
 * player tag) — so the label must say "Units & structures built", mirroring the loss row whose
 * label was already widened for the same reason (`unitsLost` counts BuildingDestroyed too).
 */
export function statRows(stats: MatchStats, tick: number): [string, string][] {
  return [
    ['Duration', formatDuration(tick)],
    ['Units & structures built', String(stats.unitsBuilt)],
    ['Units & structures lost', String(stats.unitsLost)],
    ['Credits earned', String(stats.creditsEarned)],
  ];
}

/**
 * The match-over overlay. Construct once with the container, local player index, and (optional)
 * sound + manifest for the EVA line; call {@link update} each render frame. It scans new events
 * incrementally to keep the stat tallies + local-entity snapshot current, and raises the banner
 * on the tick the sim latches matchOver.
 */
export class MatchOverlay {
  private readonly root: HTMLElement;
  private readonly title: HTMLElement;
  private readonly statsEl: HTMLElement;
  /**
   * ABSOLUTE count of world events already folded into the stat tallies — counts events since
   * pruned off the front of `world.events` too (via {@link eventsDroppedOf}). Using an absolute
   * cursor (not a relative index into the current, bounded `world.events`) means the stats keep
   * accumulating across the sim's 512-event ring prune instead of freezing once the window rolls.
   */
  private consumedAbs = 0;
  /** Local player's entity ids as of the previous scan (for death ownership). */
  private localIds = new Set<number>();
  /**
   * Local BUILDING entity ids already counted into `unitsBuilt`. Buildings are tallied by
   * ownership (a newly-observed local building entity) rather than the player-agnostic
   * BuildingPlaced event, so the opponent bot's placements never inflate the local stat.
   */
  private countedBuildings = new Set<number>();
  /**
   * False until the first scan seeds `countedBuildings` with the local player's STARTING
   * buildings (Construction Yard etc.), so pre-existing structures are excluded from the
   * "built" tally — only buildings constructed DURING the match are counted.
   */
  private buildingsSeeded = false;
  private readonly stats: MatchStats = { unitsBuilt: 0, unitsLost: 0, creditsEarned: 0 };
  /** True once the banner has been shown (so the EVA line + reveal fire exactly once). */
  private shown = false;
  /** True once the user dismissed via "continue watching" (never re-raise this match). */
  private dismissed = false;

  constructor(
    container: HTMLElement,
    private readonly localPlayer: number,
    private readonly sound?: SoundManager,
    private readonly manifest?: AudioManifest,
  ) {
    this.root = document.createElement('div');
    this.root.className = 'match-over';
    this.root.style.display = 'none';

    this.title = document.createElement('div');
    this.title.className = 'match-over-title';

    this.statsEl = document.createElement('div');
    this.statsEl.className = 'match-over-stats';

    const dismiss = document.createElement('button');
    dismiss.className = 'match-over-dismiss';
    dismiss.textContent = 'Continue watching';
    dismiss.addEventListener('click', () => {
      this.dismissed = true;
      this.root.style.display = 'none';
    });

    const panel = document.createElement('div');
    panel.className = 'match-over-panel';
    const again=document.createElement('button');
    again.textContent='再战一局';again.onclick=()=>location.reload();
    const exit=document.createElement('button');
    exit.textContent='返回大厅';exit.onclick=()=>location.replace(location.pathname);
    panel.append(this.title, this.statsEl, again,exit);
    this.root.append(panel);
    container.appendChild(this.root);
  }

  /**
   * Fold events since the last call into the stat tallies + local-id snapshot.
   *
   * Round-4 c1 P1: this MUST be driven on the SIM-TICK cadence (loop onTick), not the render
   * cadence. The heartbeat worker keeps the sim at full rate while a hidden/occluded tab's rAF
   * is suspended, so thousands of ticks can pass between rendered frames — the sim's 512-event
   * ring prunes everything in between and a render-driven scan silently loses those events
   * FOREVER (observed live: a DEFEAT banner reading "built 0 / lost 0" after the player's
   * conyard was provably built and destroyed while the tab was backgrounded). Folding per tick
   * is O(new events) incremental — the cursor makes repeat calls in one frame free.
   */
  fold(world: World): void {
    const events = world.events;
    const dropped = eventsDroppedOf(world);
    // Match restart: the total-events-ever count (dropped + current length) fell below our absolute
    // cursor, so the log was rebuilt — reset all cursors/tallies and rescan from the fresh front.
    if (dropped + events.length < this.consumedAbs) this.reset();
    // Resume at the LOCAL index that maps to our absolute cursor; events pruned since we last read
    // are gone (accepted — they can't be recovered), so a lagging cursor just re-scans the survivors.
    const start = resumeScanIndex(this.consumedAbs, events.length, dropped);
    for (let i = start; i < events.length; i++) {
      const ev = events[i]!;
      this.tally(ev.kind, ev.detail);
    }
    this.consumedAbs = dropped + events.length;
    // Refresh the local-entity snapshot for the next frame's death attribution, and tally any
    // newly-observed LOCAL building as "built" (ownership-attributed, so enemy buildings are
    // excluded — unlike the untagged BuildingPlaced event).
    const next = new Set<number>();
    for (const e of world.entities.valuesInOrder()) {
      if (e.owner !== this.localPlayer) continue;
      next.add(e.id);
      if (!this.isBuilding(world, e.typeId)) continue;
      if (this.countedBuildings.has(e.id)) continue;
      this.countedBuildings.add(e.id);
      // On the first scan, seed (don't count) the local player's STARTING buildings so only
      // structures constructed during the match increment the tally.
      if (this.buildingsSeeded) this.stats.unitsBuilt++;
    }
    this.buildingsSeeded = true;
    this.localIds = next;
  }

  /** True if a type id names a building in the rules (read-only rules lookup). */
  private isBuilding(world: World, typeId: number): boolean {
    const name = world.types.nameOf(typeId);
    return name !== undefined && world.rules.buildings.has(name.toUpperCase());
  }

  /** Fold one event into the local player's tallies (delegates to the pure {@link foldEvent}). */
  private tally(kind: string, detail: string): void {
    foldEvent(this.stats, kind, detail, this.localPlayer, this.localIds);
  }

  /**
   * True while the VICTORY!/DEFEAT banner is on screen (raised and not yet dismissed).
   * cycle-18 P2: the input layer uses this to keep the '?' help modal and the banner mutually
   * exclusive — the terminal result is the top-most surface and help must never sit over (or
   * invisibly under) it. After "Continue watching" this returns false and help works normally.
   */
  visible(): boolean {
    return this.shown && !this.dismissed;
  }

  /** Call each render frame with the current world. Raises the banner on match-over. */
  update(world: World): void {
    this.fold(world);
    if (this.dismissed) return;
    const g = world.game.global;
    if (!g.matchOver) return;
    if (this.shown) return;
    this.shown = true;

    // Local player VICTORY iff it is the declared winner; otherwise DEFEAT (loser or a draw).
    const victory = g.winner === this.localPlayer;
    this.title.textContent = victory ? '战斗胜利' : '基地失守';
    this.title.classList.toggle('victory', victory);
    this.title.classList.toggle('defeat', !victory);
    this.statsEl.replaceChildren(...this.renderStats(world.tick));
    this.root.style.display = 'flex';

    // EVA speech (best-effort): only if the manifest resolved the stem.
    this.playEva(victory ? MATCH_EVA.victory : MATCH_EVA.defeat);
  }

  /** Build the stat rows (duration / built / lost / credits) — labels from {@link statRows}. */
  private renderStats(tick: number): HTMLElement[] {
    return statRows(this.stats, tick).map(([label, value]) => {
      const row = document.createElement('div');
      row.className = 'match-over-stat';
      const l = document.createElement('span');
      l.className = 'match-over-stat-label';
      l.textContent = ({'Duration':'战斗用时','Units & structures built':'建造与生产','Units & structures lost':'战损','Credits earned':'资金收入'} as Record<string,string>)[label]??label;
      const v = document.createElement('span');
      v.className = 'match-over-stat-value';
      v.textContent = value;
      row.append(l, v);
      return row;
    });
  }

  /**
   * Play the victory/defeat EVA line if sound + a resolved manifest stem are present.
   * Marked PRIORITY so the match-end line is never starved by the routine EVA queue cap
   * and preempts any queued/playing routine acknowledgement (CD-parity cycle-6 P0).
   */
  private playEva(event: string): void {
    if (this.sound === undefined || this.manifest === undefined) return;
    const name = this.manifest.eva[event];
    if (name) this.sound.playEva(name, { priority: true });
  }

  /** Reset all cursors/tallies (e.g. a hard match restart). */
  reset(): void {
    this.consumedAbs = 0;
    this.localIds = new Set();
    this.countedBuildings = new Set();
    this.buildingsSeeded = false;
    this.stats.unitsBuilt = 0;
    this.stats.unitsLost = 0;
    this.stats.creditsEarned = 0;
    this.shown = false;
    this.dismissed = false;
    this.root.style.display = 'none';
  }
}
