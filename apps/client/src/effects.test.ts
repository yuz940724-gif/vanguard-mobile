import { describe, expect, it } from 'vitest';
import type { EffectArt, EffectArtBundle, EffectSystem } from '@vanguard/render';
import type { World } from '@vanguard/sim';
import {
  parseEventDetail,
  impactEffectFor,
  weaponDrawsTracer,
  vfxCellVisible,
  unitKilledType,
  unitDeathEffect,
  EffectsBridge,
  VFX_EVENT,
  TRACER_LIFE_MS,
  DEATH_UNIT_SCALE,
  DEATH_INFANTRY_SCALE,
  DEATH_BUILDING_SCALE,
  type VfxFogConfig,
} from './effects.js';

// --- Fakes ---------------------------------------------------------------

/** A distinguishable stand-in EffectArt (only identity matters for these tests). */
function fakeArt(tag: string): EffectArt {
  return { atlas: { name: tag } as EffectArt['atlas'], frameCount: 4, msPerFrame: 40 };
}

const BUNDLE: EffectArtBundle = {
  flash: fakeArt('flash'),
  impactSmall: fakeArt('small'),
  impactLarge: fakeArt('large'),
  explosionBig: fakeArt('big'),
};

/** Records every spawn call so a test can assert what the bridge produced. */
interface FlashCall { kind: 'flash'; art: EffectArt | undefined; x: number; y: number; f: number }
interface TracerCall { kind: 'tracer'; fx: number; fy: number; tx: number; ty: number; life: number; color: number }
interface BoomCall { kind: 'impact' | 'death'; art: EffectArt | undefined; x: number; y: number; scale: number }
type SpawnCall = FlashCall | TracerCall | BoomCall;

class FakeEffects {
  readonly calls: SpawnCall[] = [];
  cleared = 0;
  spawnFlash(art: EffectArt | undefined, x: number, y: number, f: number): void {
    this.calls.push({ kind: 'flash', art, x, y, f });
  }
  spawnTracer(fx: number, fy: number, tx: number, ty: number, _facing: number, life: number, color: number): void {
    this.calls.push({ kind: 'tracer', fx, fy, tx, ty, life, color });
  }
  spawnExplosion(kind: 'impact' | 'death', art: EffectArt | undefined, x: number, y: number, scale: number): void {
    this.calls.push({ kind, art, x, y, scale });
  }
  clear(): void { this.cleared += 1; }
}

/**
 * A minimal fake World: an events array + an entities.get lookup. `eventsDropped` mirrors the
 * sim's front-prune counter (absolute index of `events[i]` == eventsDropped + i); default 0.
 */
function fakeWorld(
  events: { kind: string; detail: string }[],
  entities: Record<number, { posX: number; posY: number }> = {},
  eventsDropped = 0,
): World {
  return {
    events: events.map((e) => ({ tick: 0, ...e })),
    eventsDropped,
    entities: { get: (id: number) => entities[id] },
    // vfxImpactCenter (tracer endpoint) reads types/rules to detect a building target; these
    // fakes carry only unit targets, so nameOf -> undefined -> the raw posX/posY is used.
    types: { nameOf: () => undefined },
    rules: {},
  } as unknown as World;
}

function bridge(fx: FakeEffects, bundle: EffectArtBundle = BUNDLE): EffectsBridge {
  return new EffectsBridge(fx as unknown as EffectSystem, bundle);
}

/**
 * A fake World whose `rules.units` is a real Map keyed by canonical (upper) type name, so
 * unitDeathEffect / getUnitDef can classify a UnitKilled victim by its def (isInfantry). Only the
 * fields these tests read are populated. E2 = infantry, HTNK/HARV = vehicles.
 */
function rulesWorld(events: { kind: string; detail: string }[]): World {
  const units = new Map<string, { isInfantry: boolean }>([
    ['E2', { isInfantry: true }],
    ['HTNK', { isInfantry: false }],
    ['HARV', { isInfantry: false }],
  ]);
  return {
    events: events.map((e) => ({ tick: 0, ...e })),
    eventsDropped: 0,
    entities: { get: () => undefined },
    types: { nameOf: () => undefined },
    rules: { units },
  } as unknown as World;
}

/** LEPTONS_PER_CELL in the sim (mirrored so tests read cell<->lepton mapping without a sim import). */
const LPC = 256;

/**
 * A fake World with a REAL packed fog `visible` grid for `player`, so isCellVisible (which the fog
 * gate calls) resolves against actual bits. `visibleCells` lists the (cx,cy) cells that are lit;
 * everything else is shrouded. `width`/`height` bound inBounds. Matches the sim fog layout:
 * player.fog.visible is a Uint32Array indexed by (y*width + x).
 */
function fogWorld(
  events: { kind: string; detail: string }[],
  player: number,
  visibleCells: readonly [number, number][],
  width = 16,
  height = 16,
  entities: Record<number, { posX: number; posY: number }> = {},
): World {
  const words = new Uint32Array(Math.ceil((width * height) / 32));
  for (const [cx, cy] of visibleCells) {
    const idx = cy * width + cx;
    words[idx >> 5]! |= 1 << (idx & 31);
  }
  const players: unknown[] = [];
  players[player] = { fog: { visible: words, explored: words } };
  return {
    events: events.map((e) => ({ tick: 0, ...e })),
    eventsDropped: 0,
    width,
    height,
    inBounds: (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height,
    game: { players },
    entities: { get: (id: number) => entities[id] },
    types: { nameOf: () => undefined },
    rules: {},
  } as unknown as World;
}

function fogBridge(fx: FakeEffects, cfg: VfxFogConfig, bundle: EffectArtBundle = BUNDLE): EffectsBridge {
  return new EffectsBridge(fx as unknown as EffectSystem, bundle, cfg);
}

// --- Pure classifiers ----------------------------------------------------

describe('parseEventDetail', () => {
  it('parses a space-separated key=value list', () => {
    expect(parseEventDetail('a=3 t=7 w=120MM x=2560 y=1280 f=128')).toEqual({
      a: '3', t: '7', w: '120MM', x: '2560', y: '1280', f: '128',
    });
  });
  it('tolerates an empty value and malformed tokens', () => {
    expect(parseEventDetail('x=5 y=6 wh=')).toEqual({ x: '5', y: '6', wh: '' });
    expect(parseEventDetail('=bad garbage x=1')).toEqual({ x: '1' });
  });
});

describe('impactEffectFor', () => {
  it('small-arms warheads pick the small piff at 1x', () => {
    const r = impactEffectFor(BUNDLE, 'SA');
    expect(r.art).toBe(BUNDLE.impactSmall);
    expect(r.scale).toBe(1);
  });
  it('other warheads pick the medium explosion, scaled down', () => {
    const r = impactEffectFor(BUNDLE, 'AP');
    expect(r.art).toBe(BUNDLE.impactLarge);
    expect(r.scale).toBeCloseTo(0.6);
  });
  it('is case-insensitive on the warhead name', () => {
    expect(impactEffectFor(BUNDLE, 'sa').art).toBe(BUNDLE.impactSmall);
  });
  it('an EMPTY/unresolvable warhead draws the small piff at 1x (sim contract, not a big boom)', () => {
    const r = impactEffectFor(BUNDLE, '');
    expect(r.art).toBe(BUNDLE.impactSmall);
    expect(r.scale).toBe(1);
    // Whitespace-only is also empty.
    expect(impactEffectFor(BUNDLE, '  ').art).toBe(BUNDLE.impactSmall);
  });
  it('returns undefined art when the chosen kind is absent from the bundle', () => {
    expect(impactEffectFor({}, 'SA').art).toBeUndefined();
    expect(impactEffectFor({}, 'AP').art).toBeUndefined();
  });
  it('HARVWH (the 20mm harvester MG, a zero-splash bullet) draws the small piff at 1x, not a boom', () => {
    // HARVWH has cellSpread==0 in the live rules (same as the SA family) — it must NOT get the
    // medium explosion. Removing HARVWH from SMALL_ARMS_WARHEADS flips this to impactLarge @0.6x.
    const r = impactEffectFor(BUNDLE, 'HARVWH');
    expect(r.art).toBe(BUNDLE.impactSmall);
    expect(r.scale).toBe(1);
  });
});

describe('unitKilledType', () => {
  it('extracts the leading TYPE token from the new UnitKilled detail shape', () => {
    expect(unitKilledType('E2#5 by #7')).toBe('E2');
    expect(unitKilledType('HTNK#12 by #-1')).toBe('HTNK');
  });
  it('returns empty for the legacy typeless shape (backward compatible)', () => {
    expect(unitKilledType('#5 by #7')).toBe('');
  });
});

describe('unitDeathEffect', () => {
  it('an INFANTRY victim (E2) gets the small piff at the small scale', () => {
    const r = unitDeathEffect(rulesWorld([]), BUNDLE, 'E2');
    expect(r.art).toBe(BUNDLE.impactSmall);
    expect(r.scale).toBe(DEATH_INFANTRY_SCALE);
  });
  it('a VEHICLE victim (HTNK) keeps the medium fireball at the unit-death scale', () => {
    const r = unitDeathEffect(rulesWorld([]), BUNDLE, 'HTNK');
    expect(r.art).toBe(BUNDLE.impactLarge);
    expect(r.scale).toBe(DEATH_UNIT_SCALE);
  });
  it('an unknown/typeless victim falls back to the vehicle fireball', () => {
    expect(unitDeathEffect(rulesWorld([]), BUNDLE, '').art).toBe(BUNDLE.impactLarge);
    expect(unitDeathEffect(rulesWorld([]), BUNDLE, 'NOPE').art).toBe(BUNDLE.impactLarge);
  });
});

describe('weaponDrawsTracer', () => {
  it('draws a tracer for every shot in v1', () => {
    expect(weaponDrawsTracer()).toBe(true);
  });
});

// --- The bridge ----------------------------------------------------------

describe('EffectsBridge.pump', () => {
  it('spawns a flash + tracer for a ShotFired to a live target', () => {
    const fx = new FakeEffects();
    const world = fakeWorld(
      [{ kind: VFX_EVENT.ShotFired, detail: 'a=1 t=2 w=RIFLE x=1000 y=2000 f=16384' }],
      { 2: { posX: 3000, posY: 2500 } },
    );
    bridge(fx).pump(world, 100);
    const flash = fx.calls.find((c) => c.kind === 'flash') as FlashCall;
    const tracer = fx.calls.find((c) => c.kind === 'tracer') as TracerCall;
    expect(flash).toMatchObject({ art: BUNDLE.flash, x: 1000, y: 2000, f: 16384 });
    expect(tracer).toMatchObject({ fx: 1000, fy: 2000, tx: 3000, ty: 2500, life: TRACER_LIFE_MS });
  });

  it('spawns a flash but NO tracer when the target entity is gone', () => {
    const fx = new FakeEffects();
    const world = fakeWorld(
      [{ kind: VFX_EVENT.ShotFired, detail: 'a=1 t=99 w=RIFLE x=1000 y=2000 f=0' }],
      {}, // target 99 absent
    );
    bridge(fx).pump(world, 0);
    expect(fx.calls.some((c) => c.kind === 'flash')).toBe(true);
    expect(fx.calls.some((c) => c.kind === 'tracer')).toBe(false);
  });

  it('spawns a small impact for a small-arms ProjectileImpact', () => {
    const fx = new FakeEffects();
    const world = fakeWorld([{ kind: VFX_EVENT.ProjectileImpact, detail: 'x=512 y=768 wh=SA' }]);
    bridge(fx).pump(world, 0);
    const boom = fx.calls.find((c) => c.kind === 'impact') as BoomCall;
    expect(boom).toMatchObject({ art: BUNDLE.impactSmall, x: 512, y: 768, scale: 1 });
  });

  it('escalates a VEHICLE UnitKilled into the medium fireball at the preceding impact point', () => {
    const fx = new FakeEffects();
    // The sim appends ProjectileImpact then UnitKilled (with the victim TYPE prefix) in one fireAt.
    const world = rulesWorld([
      { kind: VFX_EVENT.ProjectileImpact, detail: 'x=800 y=900 wh=AP' },
      { kind: VFX_EVENT.UnitKilled, detail: 'HTNK#2 by #1' },
    ]);
    (world as { entities: unknown }).entities = { get: () => undefined };
    bridge(fx).pump(world, 0);
    const death = fx.calls.find((c) => c.kind === 'death') as BoomCall;
    expect(death).toMatchObject({ art: BUNDLE.impactLarge, x: 800, y: 900, scale: DEATH_UNIT_SCALE });
  });

  it('an INFANTRY UnitKilled spawns the SMALL piff, not a tank fireball (cycle-4 P1)', () => {
    const fx = new FakeEffects();
    const world = rulesWorld([
      { kind: VFX_EVENT.ProjectileImpact, detail: 'x=800 y=900 wh=SA' },
      { kind: VFX_EVENT.UnitKilled, detail: 'E2#2 by #1' },
    ]);
    bridge(fx).pump(world, 0);
    const death = fx.calls.find((c) => c.kind === 'death') as BoomCall;
    // Removing the infantry branch in unitDeathEffect makes this impactLarge @1 and fails.
    expect(death.art).toBe(BUNDLE.impactSmall);
    expect(death.scale).toBe(DEATH_INFANTRY_SCALE);
  });

  it('uses the BIG explosion + building scale for a BuildingDestroyed', () => {
    const fx = new FakeEffects();
    const world = fakeWorld([
      { kind: VFX_EVENT.ProjectileImpact, detail: 'x=1024 y=1024 wh=AP' },
      { kind: VFX_EVENT.BuildingDestroyed, detail: 'NAPOWR#5 by #1' },
    ]);
    bridge(fx).pump(world, 0);
    const death = fx.calls.find((c) => c.kind === 'death') as BoomCall;
    expect(death).toMatchObject({ art: BUNDLE.explosionBig, scale: DEATH_BUILDING_SCALE, x: 1024, y: 1024 });
  });

  it('skips a death with no preceding impact (unattributed)', () => {
    const fx = new FakeEffects();
    const world = fakeWorld([{ kind: VFX_EVENT.UnitKilled, detail: '#2 by #-1' }]);
    bridge(fx).pump(world, 0);
    expect(fx.calls.some((c) => c.kind === 'death')).toBe(false);
  });

  it('processes each event exactly once across successive pumps (incremental cursor)', () => {
    const fx = new FakeEffects();
    const world = fakeWorld([{ kind: VFX_EVENT.ProjectileImpact, detail: 'x=1 y=1 wh=SA' }]);
    const b = bridge(fx);
    b.pump(world, 0);
    expect(fx.calls.filter((c) => c.kind === 'impact').length).toBe(1);
    // No new events: a second pump adds nothing.
    b.pump(world, 16);
    expect(fx.calls.filter((c) => c.kind === 'impact').length).toBe(1);
    // Append one more event to the LIVE events array: only it is processed next pump.
    (world.events as { tick: number; kind: string; detail: string }[]).push({
      tick: 0, kind: VFX_EVENT.ProjectileImpact, detail: 'x=2 y=2 wh=SA',
    });
    b.pump(world, 32);
    expect(fx.calls.filter((c) => c.kind === 'impact').length).toBe(2);
  });

  it('does NOT re-fire front-pruned events after the sim caps the log (eventsDropped)', () => {
    // The sim bounds world.events to MAX_EVENTS, dropping from the FRONT and bumping eventsDropped.
    // The bridge's cursor is ABSOLUTE, so a prune must not resurface an already-consumed event nor
    // skip a genuinely new one. Mutating `lastScan - dropped` -> `lastScan` (ignoring the prune)
    // would make this test double-fire the survivor and miss the new event.
    const fx = new FakeEffects();
    const b = bridge(fx);
    // Frame 1: two events, no prune yet. Absolute cursor advances to 2.
    b.pump(fakeWorld([
      { kind: VFX_EVENT.ProjectileImpact, detail: 'x=1 y=1 wh=SA' },
      { kind: VFX_EVENT.ProjectileImpact, detail: 'x=2 y=2 wh=SA' },
    ]), 0);
    expect(fx.calls.filter((c) => c.kind === 'impact').length).toBe(2);
    // Frame 2: the sim pruned the first event (dropped=1) and appended a new one. The live window
    // is [old#2 (abs 1), new (abs 2)]; only abs 2 is unconsumed. Exactly ONE new impact must fire.
    b.pump(fakeWorld([
      { kind: VFX_EVENT.ProjectileImpact, detail: 'x=2 y=2 wh=SA' }, // abs index 1 — already fired
      { kind: VFX_EVENT.ProjectileImpact, detail: 'x=3 y=3 wh=SA' }, // abs index 2 — new
    ], {}, 1), 16);
    const impacts = fx.calls.filter((c) => c.kind === 'impact') as BoomCall[];
    expect(impacts.length).toBe(3);
    expect(impacts[2]!.x).toBe(3); // the new event, not a re-fire of the survivor
  });

  it('rewinds the cursor when the event log shrinks below it (match restart)', () => {
    const fx = new FakeEffects();
    const b = bridge(fx);
    // Frame 1: a 2-event log advances the cursor to 2.
    b.pump(fakeWorld([
      { kind: VFX_EVENT.ProjectileImpact, detail: 'x=1 y=1 wh=SA' },
      { kind: VFX_EVENT.ProjectileImpact, detail: 'x=2 y=2 wh=SA' },
    ]), 0);
    expect(fx.calls.filter((c) => c.kind === 'impact').length).toBe(2);
    // A fresh SHORTER log (length 1 < cursor 2): the cursor rewinds so the new event fires.
    b.pump(fakeWorld([{ kind: VFX_EVENT.ProjectileImpact, detail: 'x=9 y=9 wh=SA' }]), 16);
    const impacts = fx.calls.filter((c) => c.kind === 'impact') as BoomCall[];
    expect(impacts.length).toBe(3);
    expect(impacts[2]!.x).toBe(9);
  });

  it('the last impact does NOT leak across pump frames (reset per pump)', () => {
    const fx = new FakeEffects();
    const b = bridge(fx);
    // Frame 1: an impact (remembered internally).
    b.pump(fakeWorld([{ kind: VFX_EVENT.ProjectileImpact, detail: 'x=5 y=5 wh=AP' }]), 0);
    // Frame 2: a UnitKilled with NO impact in THIS batch — must not reuse frame 1's impact.
    b.pump(fakeWorld([
      { kind: VFX_EVENT.ProjectileImpact, detail: 'x=5 y=5 wh=AP' }, // already consumed (cursor past it)
      { kind: VFX_EVENT.UnitKilled, detail: '#2 by #1' },
    ], {}), 16);
    // The kill event is new but its impact was consumed last frame; lastImpact reset
    // to undefined at pump start, so no death spawns.
    expect(fx.calls.some((c) => c.kind === 'death')).toBe(false);
  });

  it('ignores non-combat events', () => {
    const fx = new FakeEffects();
    bridge(fx).pump(fakeWorld([{ kind: 'CreditsChanged', detail: 'p0 +25' }]), 0);
    expect(fx.calls.length).toBe(0);
  });

  it('reset() rewinds the cursor and clears the pool', () => {
    const fx = new FakeEffects();
    const b = bridge(fx);
    b.pump(fakeWorld([{ kind: VFX_EVENT.ProjectileImpact, detail: 'x=1 y=1 wh=SA' }]), 0);
    b.reset();
    expect(fx.cleared).toBe(1);
    // After reset, the same log's event fires again.
    b.pump(fakeWorld([{ kind: VFX_EVENT.ProjectileImpact, detail: 'x=1 y=1 wh=SA' }]), 16);
    expect(fx.calls.filter((c) => c.kind === 'impact').length).toBe(2);
  });
});

// --- Fog gating ----------------------------------------------------------

describe('vfxCellVisible', () => {
  const world = fogWorld([], 0, [[3, 7]]); // only cell (3,7) is lit for player 0
  it('always visible with no config (pure-test default)', () => {
    // lepton (1000,2000) -> cell (3,7) which IS lit, but even a shrouded cell is "visible" w/o cfg.
    expect(vfxCellVisible(world, undefined, 5000, 5000)).toBe(true);
  });
  it('always visible when fog is DISABLED (?fog=0)', () => {
    const cfg: VfxFogConfig = { localPlayer: 0, fogEnabled: false };
    expect(vfxCellVisible(world, cfg, 5000, 5000)).toBe(true); // shrouded cell, but gate skipped
  });
  it('gates on the lepton point CELL visibility when fog enabled', () => {
    const cfg: VfxFogConfig = { localPlayer: 0, fogEnabled: true };
    // lepton (1000,2000) floors to cell (3,7) — lit.
    expect(vfxCellVisible(world, cfg, 1000, 2000)).toBe(true);
    // lepton (5000,5000) floors to cell (19,19) — OOB/shrouded.
    expect(vfxCellVisible(world, cfg, 5000, 5000)).toBe(false);
    // A cell adjacent to the lit one is shrouded (mutation guard: floor mapping must be exact).
    expect(vfxCellVisible(world, cfg, 4 * LPC, 7 * LPC)).toBe(false); // cell (4,7) not lit
  });
});

describe('EffectsBridge fog gate', () => {
  const cfg: VfxFogConfig = { localPlayer: 0, fogEnabled: true };
  // Cell (3,7) is the only lit cell; lepton (1000,2000) lands there, (5000,5000) is shrouded.
  const LIT_X = 1000, LIT_Y = 2000;   // -> cell (3,7)
  const FOG_X = 5000, FOG_Y = 5000;   // -> cell (19,19), OOB => shrouded

  it('spawns nothing for a ShotFired in a FOGGED attacker cell', () => {
    const fx = new FakeEffects();
    const world = fogWorld(
      [{ kind: VFX_EVENT.ShotFired, detail: `a=1 t=2 w=RIFLE x=${FOG_X} y=${FOG_Y} f=0` }],
      0, [[3, 7]], 16, 16, { 2: { posX: LIT_X, posY: LIT_Y } },
    );
    fogBridge(fx, cfg).pump(world, 0);
    expect(fx.calls.length).toBe(0); // no flash, no tracer — the shot is in the shroud
  });

  it('SPAWNS a ShotFired flash+tracer when the attacker cell is VISIBLE', () => {
    const fx = new FakeEffects();
    const world = fogWorld(
      [{ kind: VFX_EVENT.ShotFired, detail: `a=1 t=2 w=RIFLE x=${LIT_X} y=${LIT_Y} f=0` }],
      0, [[3, 7]], 16, 16, { 2: { posX: LIT_X, posY: LIT_Y } },
    );
    fogBridge(fx, cfg).pump(world, 0);
    expect(fx.calls.some((c) => c.kind === 'flash')).toBe(true);
    expect(fx.calls.some((c) => c.kind === 'tracer')).toBe(true);
  });

  it('spawns NO impact for a ProjectileImpact in a fogged cell', () => {
    const fx = new FakeEffects();
    const world = fogWorld(
      [{ kind: VFX_EVENT.ProjectileImpact, detail: `x=${FOG_X} y=${FOG_Y} wh=AP` }],
      0, [[3, 7]],
    );
    fogBridge(fx, cfg).pump(world, 0);
    expect(fx.calls.some((c) => c.kind === 'impact')).toBe(false);
  });

  it('SPAWNS an impact when the impact cell is visible', () => {
    const fx = new FakeEffects();
    const world = fogWorld(
      [{ kind: VFX_EVENT.ProjectileImpact, detail: `x=${LIT_X} y=${LIT_Y} wh=AP` }],
      0, [[3, 7]],
    );
    fogBridge(fx, cfg).pump(world, 0);
    expect(fx.calls.some((c) => c.kind === 'impact')).toBe(true);
  });

  it('spawns NO death when the killing impact landed in a fogged cell', () => {
    const fx = new FakeEffects();
    const world = fogWorld([
      { kind: VFX_EVENT.ProjectileImpact, detail: `x=${FOG_X} y=${FOG_Y} wh=AP` },
      { kind: VFX_EVENT.UnitKilled, detail: '#2 by #1' },
    ], 0, [[3, 7]]);
    fogBridge(fx, cfg).pump(world, 0);
    expect(fx.calls.some((c) => c.kind === 'death')).toBe(false);
    expect(fx.calls.some((c) => c.kind === 'impact')).toBe(false);
  });

  it('with fog DISABLED, a shrouded-cell event still spawns (?fog=0 reveal)', () => {
    const fx = new FakeEffects();
    const off: VfxFogConfig = { localPlayer: 0, fogEnabled: false };
    const world = fogWorld(
      [{ kind: VFX_EVENT.ProjectileImpact, detail: `x=${FOG_X} y=${FOG_Y} wh=AP` }],
      0, [], // nothing lit at all
    );
    fogBridge(fx, off).pump(world, 0);
    expect(fx.calls.some((c) => c.kind === 'impact')).toBe(true);
  });
});

// --- Fog MODE gate: shroud cues on explored ground; full suppresses it -------

/**
 * A fake World with SEPARATE explored + visible grids so the mode gate can be exercised on an
 * explored-not-currently-visible cell (the retail-shroud case the same-array {@link fogWorld} can't
 * express). `exploredCells` ⊇ `visibleCells` in practice; both are (cx,cy) lists.
 */
function modeFogWorld(
  exploredCells: readonly [number, number][],
  visibleCells: readonly [number, number][],
  width = 16,
  height = 16,
): World {
  const words = (cells: readonly [number, number][]): Uint32Array => {
    const w = new Uint32Array(Math.ceil((width * height) / 32));
    for (const [cx, cy] of cells) {
      const idx = cy * width + cx;
      w[idx >> 5]! |= 1 << (idx & 31);
    }
    return w;
  };
  const players: unknown[] = [];
  players[0] = { fog: { visible: words(visibleCells), explored: words(exploredCells) } };
  return {
    events: [],
    eventsDropped: 0,
    width,
    height,
    inBounds: (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height,
    game: { players },
    entities: { get: () => undefined },
    types: { nameOf: () => undefined },
    rules: {},
  } as unknown as World;
}

describe('vfxCellVisible fog mode (shroud gates on EXPLORED, full on VISIBLE)', () => {
  // Cell (3,7) is EXPLORED but NOT currently visible; cell (9,9) is neither (true shroud).
  const world = modeFogWorld([[3, 7]], []);
  const EXPLORED_X = 3 * LPC, EXPLORED_Y = 7 * LPC; // -> cell (3,7)
  const UNSEEN_X = 9 * LPC, UNSEEN_Y = 9 * LPC;     // -> cell (9,9)

  it('SHROUD: an impact on explored-not-visible ground CUES (retail: that ground is drawn)', () => {
    const cfg: VfxFogConfig = { localPlayer: 0, fogEnabled: true, mode: 'shroud' };
    expect(vfxCellVisible(world, cfg, EXPLORED_X, EXPLORED_Y)).toBe(true);
    // Never-explored ground is still suppressed even in shroud mode.
    expect(vfxCellVisible(world, cfg, UNSEEN_X, UNSEEN_Y)).toBe(false);
  });

  it('FULL: the SAME explored-not-visible impact is SUPPRESSED (gated on current visibility)', () => {
    const cfg: VfxFogConfig = { localPlayer: 0, fogEnabled: true, mode: 'full' };
    expect(vfxCellVisible(world, cfg, EXPLORED_X, EXPLORED_Y)).toBe(false);
  });

  it('absent mode defaults to full (gate on current visibility, the pre-mode behaviour)', () => {
    const cfg: VfxFogConfig = { localPlayer: 0, fogEnabled: true };
    expect(vfxCellVisible(world, cfg, EXPLORED_X, EXPLORED_Y)).toBe(false);
  });
});
