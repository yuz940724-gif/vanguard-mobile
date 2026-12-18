import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  formatDuration,
  detailPlayer,
  victimId,
  creditDelta,
  foldEvent,
  statRows,
  MatchOverlay,
  type MatchStats,
} from './matchOverlay.js';
import type { World } from '@vanguard/sim';

// Pure-function coverage for the match-over overlay's stat derivation (the DOM class itself is
// exercised in the browser; these tests run in the node vitest env like the rest of the client's
// pure-logic tests, e.g. hud.test.ts).

describe('formatDuration', () => {
  it('formats tick counts as m:ss at 15 ticks/second', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(15)).toBe('0:01');
    expect(formatDuration(15 * 59)).toBe('0:59');
    expect(formatDuration(15 * 60)).toBe('1:00');
    expect(formatDuration(15 * 125)).toBe('2:05'); // 125s -> 2:05
    // Sub-second remainders floor down (no partial seconds shown).
    expect(formatDuration(15 * 10 + 7)).toBe('0:10');
  });
});

describe('detailPlayer', () => {
  it('parses a leading p<N> tag or returns -1 for player-agnostic details', () => {
    expect(detailPlayer('p0 +25')).toBe(0);
    expect(detailPlayer('p1')).toBe(1);
    expect(detailPlayer('winner=0')).toBe(-1);
    expect(detailPlayer('#7 by #3')).toBe(-1);
  });
});

describe('victimId', () => {
  it('parses the victim id from BOTH death detail shapes', () => {
    // UnitKilled shape: `#<id> by #<killer>` — leading #id.
    expect(victimId('#7 by #3')).toBe(7);
    // BuildingDestroyed shape: `<TYPE>#<id> by #<killer>` — id follows the type name.
    expect(victimId('NAHAND#12 by #4')).toBe(12);
    expect(victimId('NAPOWR#12 by #4')).toBe(12);
    // Killer id (after ` by `) must NOT win — the first #id is the victim.
    expect(victimId('NAPOWR#99 by #4')).toBe(99);
    // No #id at all -> -1.
    expect(victimId('no-id')).toBe(-1);
  });
});

describe('creditDelta', () => {
  it('parses the trailing signed credit delta', () => {
    expect(creditDelta('p0 +25')).toBe(25);
    expect(creditDelta('p1 -100')).toBe(-100);
    expect(creditDelta('p0 0')).toBe(0);
    expect(creditDelta('no-number')).toBe(0);
  });
});

describe('foldEvent (loss tally)', () => {
  const fresh = (): MatchStats => ({ unitsBuilt: 0, unitsLost: 0, creditsEarned: 0 });

  it('counts BOTH unit AND building losses for local-owned victims', () => {
    // Local player owns entities 5 (a unit) and 12 (a building); enemy owns 33/40.
    const localIds = new Set([5, 12]);
    const stats = fresh();
    // Real sim detail shapes (combat.ts:459/467):
    foldEvent(stats, 'UnitKilled', '#5 by #33', 0, localIds); // local unit -> counted
    foldEvent(stats, 'BuildingDestroyed', 'NAPOWR#12 by #4', 0, localIds); // local structure -> counted (the bug)
    foldEvent(stats, 'UnitKilled', '#33 by #5', 0, localIds); // enemy unit -> ignored
    foldEvent(stats, 'BuildingDestroyed', 'NAWEAP#40 by #5', 0, localIds); // enemy structure -> ignored
    expect(stats.unitsLost).toBe(2);
  });

  it('tallies unit-built (UnitReady) + credits for the local player only', () => {
    const stats = fresh();
    const noIds = new Set<number>();
    foldEvent(stats, 'UnitReady', 'p0 GI #5', 0, noIds); // local -> +1 built
    foldEvent(stats, 'UnitReady', 'p1 GI #6', 0, noIds); // enemy -> ignored
    // BuildingPlaced is NOT counted here (untagged; attributed by entity ownership instead).
    foldEvent(stats, 'BuildingPlaced', 'NAPOWR@12,13', 0, noIds);
    foldEvent(stats, 'CreditsChanged', 'p0 +25', 0, noIds); // local income
    foldEvent(stats, 'CreditsChanged', 'p0 -100', 0, noIds); // local spend -> ignored (positive only)
    foldEvent(stats, 'CreditsChanged', 'p1 +999', 0, noIds); // enemy income -> ignored
    expect(stats.unitsBuilt).toBe(1);
    expect(stats.creditsEarned).toBe(25);
  });
});

// ---------------------------------------------------------------------------
// Absolute-cursor accumulation across the sim's 512-event ring prune (P0).
//
// The overlay scans world.events incrementally. The sim caps world.events at 512 and drops from
// the FRONT (bumping world.eventsDropped). A cursor that treats its saved position as a RELATIVE
// index into the CURRENT (bounded) array freezes once the ring starts pruning — the newest events
// have local indices below the saved cursor, so they're never scanned. This drives the real
// scan() path through 2000 events on a 512-cap fake world and asserts the tally keeps accumulating.
// ---------------------------------------------------------------------------

/** A minimal DOM stub — enough for MatchOverlay's constructor (createElement/append/style/etc.). */
function installFakeDom(): void {
  const makeEl = (): Record<string, unknown> => {
    const el: Record<string, unknown> = {
      className: '',
      textContent: '',
      style: {},
      classList: { toggle() {}, add() {}, remove() {} },
      append() {},
      appendChild() {},
      addEventListener() {},
      replaceChildren() {},
    };
    return el;
  };
  (globalThis as { document?: unknown }).document = { createElement: () => makeEl() };
}

/** A fake World that mirrors the sim's 512-cap event ring + eventsDropped bookkeeping. */
class FakeWorld {
  readonly events: { kind: string; detail: string }[] = [];
  eventsDropped = 0;
  tick = 0;
  private static readonly CAP = 512;
  // The overlay only touches these beyond events/eventsDropped: entities.valuesInOrder(),
  // types.nameOf(), rules.buildings, game.global. Keep them empty so no building tally fires and
  // only UnitReady events drive unitsBuilt — isolating the cursor logic under test.
  readonly entities = { valuesInOrder: (): Iterable<never> => [] };
  readonly types = { nameOf: (): undefined => undefined };
  readonly rules = { buildings: new Map<string, unknown>() };
  readonly game = { global: { matchOver: false, winner: -1 } };

  push(kind: string, detail: string): void {
    this.events.push({ kind, detail });
    if (this.events.length > FakeWorld.CAP) {
      const overflow = this.events.length - FakeWorld.CAP;
      this.events.splice(0, overflow);
      this.eventsDropped += overflow;
    }
  }
}

describe('MatchOverlay.scan — accumulates across the 512-event ring prune', () => {
  beforeEach(() => installFakeDom());
  afterEach(() => {
    delete (globalThis as { document?: unknown }).document;
  });

  it('counts all 2000 local UnitReady events, not just the last 512 in the window', () => {
    const container = { appendChild() {} } as unknown as HTMLElement;
    const overlay = new MatchOverlay(container, 0);
    const world = new FakeWorld();

    // Push 2000 local-player UnitReady events, stepping the overlay's scan every 100 (via update()
    // — scan runs each frame; matchOver stays false so nothing renders). The ring caps at 512 and
    // prunes from the front, so a relative-index cursor would stall the moment eventsDropped > 0.
    for (let n = 1; n <= 2000; n++) {
      world.push('UnitReady', `p0 HTNK #${n}`);
      if (n % 100 === 0) overlay.update(world as unknown as World);
    }
    overlay.update(world as unknown as World); // final flush

    const stats = (overlay as unknown as { stats: MatchStats }).stats;
    expect(world.eventsDropped).toBeGreaterThan(0); // the ring actually pruned (probe precondition)
    expect(stats.unitsBuilt).toBe(2000); // every event counted exactly once, across prunes
  });

  it('does NOT double-count when the same window is re-scanned with no new events', () => {
    const container = { appendChild() {} } as unknown as HTMLElement;
    const overlay = new MatchOverlay(container, 0);
    const world = new FakeWorld();
    // 700 events pushed in one batch: 188 pruned BEFORE the first scan (unrecoverable — the overlay
    // never saw them), leaving the 512 survivors. The count is 512, and crucially a SECOND scan with
    // no new events must not re-fold the window (a relative cursor that ignored eventsDropped would
    // re-scan and double toward 1024).
    for (let n = 1; n <= 700; n++) world.push('UnitReady', `p0 HTNK #${n}`);
    overlay.update(world as unknown as World);
    overlay.update(world as unknown as World); // no new events — cursor must not re-fold
    const stats = (overlay as unknown as { stats: MatchStats }).stats;
    expect(stats.unitsBuilt).toBe(512);
  });
});

// ---------------------------------------------------------------------------
// cycle-15 P2 (copy truthfulness): the match-over "built" stat folds in BOTH
// UnitReady units AND locally-owned structures (scan() tallies buildings by
// ownership because BuildingPlaced events carry no player tag) — so its label
// must say so, mirroring the loss row that was already widened for the same
// reason. A bare "Units built" label over that value is a lie.
// ---------------------------------------------------------------------------

describe('statRows (cycle-15 P2: built-stat label matches its value composition)', () => {
  const stats: MatchStats = { unitsBuilt: 7, unitsLost: 3, creditsEarned: 1200 };

  it('labels the built tally as units AND structures (it counts both)', () => {
    const rows = statRows(stats, 0);
    const built = rows.find(([, v]) => v === '7');
    expect(built, 'a row must render the built tally').toBeDefined();
    expect(built![0]).toBe('Units & structures built');
  });

  it('keeps the built/lost labels PARALLEL (both count buildings, both must say structures)', () => {
    const labels = statRows(stats, 0).map(([l]) => l);
    const builtLabel = labels.find((l) => l.includes('built'))!;
    const lostLabel = labels.find((l) => l.includes('lost'))!;
    expect(builtLabel.includes('structures')).toBe(lostLabel.includes('structures'));
    expect(lostLabel).toBe('Units & structures lost');
  });

  it('renders duration and credits rows unchanged', () => {
    const rows = statRows(stats, 900); // 900 ticks @15/s = 60s
    expect(rows[0]).toEqual(['Duration', '1:00']);
    expect(rows[3]).toEqual(['Credits earned', '1200']);
  });
});

// ---------------------------------------------------------------------------
// cycle-18 P2: the banner-on-screen accessor that keeps the '?' help modal and
// the VICTORY!/DEFEAT banner mutually exclusive (the banner is the top-most
// surface; help is force-closed while it shows and '?' won't reopen it).
// ---------------------------------------------------------------------------

describe('MatchOverlay.visible — banner-on-screen accessor (cycle-18 P2)', () => {
  beforeEach(() => installFakeDom());
  afterEach(() => {
    delete (globalThis as { document?: unknown }).document;
  });

  it('false during the match, true once the banner raises, false after dismiss (spectate)', () => {
    const container = { appendChild() {} } as unknown as HTMLElement;
    const overlay = new MatchOverlay(container, 0);
    const world = new FakeWorld();

    overlay.update(world as unknown as World);
    expect(overlay.visible()).toBe(false); // match running — help may open freely

    world.game.global.matchOver = true;
    world.game.global.winner = 0;
    overlay.update(world as unknown as World);
    expect(overlay.visible()).toBe(true); // banner raised — help must be shut out

    // "Continue watching" dismiss -> spectate: help works normally again.
    (overlay as unknown as { dismissed: boolean }).dismissed = true;
    expect(overlay.visible()).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Round-4 c1 P1: EVENT LOSS UNDER RENDER STARVATION. The worker heartbeat keeps
// the sim at full rate while a hidden/occluded tab's rAF is suspended, so events
// enter AND leave the 512-ring between rendered frames. Stats must therefore be
// folded on the TICK cadence (fold(), wired to the loop's onTick) — a render-only
// scan permanently loses everything pruned in between (observed live: a DEFEAT
// banner reading built 0 / lost 0 after a conyard was provably built + razed).
// ---------------------------------------------------------------------------

describe('MatchOverlay.fold — tick-cadence folding survives ring prune between frames (round-4 c1)', () => {
  beforeEach(() => installFakeDom());
  afterEach(() => {
    delete (globalThis as { document?: unknown }).document;
  });

  it('a loss that enters AND leaves the ring between renders is still counted when fold() runs per tick', () => {
    const container = { appendChild() {} } as unknown as HTMLElement;
    const overlay = new MatchOverlay(container, 0);
    const world = new FakeWorld();

    // Seed: fold once so localIds snapshots the local unit (id 5 belongs to p0).
    (world as unknown as { entities: unknown }).entities = {
      valuesInOrder: () => [{ id: 5, owner: 0, typeId: 1 }],
    };
    overlay.fold(world as unknown as World);

    // The loss lands...
    world.push('UnitKilled', '#5 by #33');
    // ...then 600 CreditsChanged spam events PRUNE it out of the 512-ring — all while rAF is
    // suspended (update() never runs). fold() runs on the tick cadence and must catch it.
    overlay.fold(world as unknown as World); // tick-cadence fold sees the loss pre-prune
    for (let i = 0; i < 600; i++) world.push('CreditsChanged', 'p1 +25');
    overlay.fold(world as unknown as World);

    const stats = (overlay as unknown as { stats: MatchStats }).stats;
    expect(world.eventsDropped).toBeGreaterThan(0); // the ring really pruned
    expect(stats.unitsLost).toBe(1); // the pruned loss was folded before it vanished
  });

  it('CONTRAST (the bug shape): a render-only consumer that scans after the prune has lost the event', () => {
    const container = { appendChild() {} } as unknown as HTMLElement;
    const overlay = new MatchOverlay(container, 0);
    const world = new FakeWorld();
    (world as unknown as { entities: unknown }).entities = {
      valuesInOrder: () => [{ id: 5, owner: 0, typeId: 1 }],
    };
    overlay.fold(world as unknown as World); // snapshot localIds only
    world.push('UnitKilled', '#5 by #33');
    for (let i = 0; i < 600; i++) world.push('CreditsChanged', 'p1 +25'); // prune BEFORE any fold
    overlay.fold(world as unknown as World);
    const stats = (overlay as unknown as { stats: MatchStats }).stats;
    // The event is unrecoverable — this documents WHY the fold must run per tick: had fold()
    // run between the push and the prune (as onTick guarantees at tick granularity), it would
    // have been counted (previous test). Ring history cannot be recovered after the fact.
    expect(stats.unitsLost).toBe(0);
  });
});
