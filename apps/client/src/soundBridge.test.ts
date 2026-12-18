import { describe, expect, it, vi } from 'vitest';
import {
  SoundBridge,
  detailPlayerIndex,
  victimIdOf,
  impactSoundKey,
  productionTypeOf,
  productionPauseReason,
  BASE_ATTACK_COOLDOWN_MS,
  FUNDS_STALL_COOLDOWN_MS,
  SILOS_NEEDED_COOLDOWN_MS,
  CANNOT_DEPLOY_COOLDOWN_MS,
  ATTACK_PING_COOLDOWN_MS,
} from './soundBridge.js';
import type { AudioManifest } from './net.js';
import type { SoundManager } from './sound.js';
import type { World } from '@vanguard/sim';
import type { VfxFogConfig } from './effects.js';
import { AttackPingQueue } from './attackPing.js';

const MANIFEST: AudioManifest = {
  eva: {
    ConstructionComplete: 'csof048',
    UnitReady: 'csof062',
    LowPower: 'csof053',
    UnitLost: 'csof064',
    BaseUnderAttack: 'csof055',
    UnitPromoted: 'csof100',
    CannotDeploy: 'csof101',
    SilosNeeded: 'csof102',
  },
  units: { E2: { select: 'ConscriptSelect', move: 'ConscriptMove' } },
  // Weapon reports are keyed UPPERCASE (matching the sim's `w=<WEAPON>` shot detail + the manifest
  // builder's upper-keying). VULCAN is an armed-building weapon; 120MM a vehicle weapon.
  weapons: { M1CARBINE: 'ConscriptAttack', VULCAN: 'SentryGunAttack', '120MM': 'RhinoTankAttack' },
  effects: { impactSmall: 'Explosion01', impactLarge: 'Explosion11', explosionBig: 'Explosion15' },
  music: 'grinder',
};

/** A stub SoundManager recording each call. */
function fakeSound(): SoundManager & { eva: string[]; sfx: string[] } {
  const eva: string[] = [];
  const sfx: string[] = [];
  const stub = {
    eva,
    sfx,
    playEva: (n: string) => void eva.push(n),
    playSfx: (n: string) => void sfx.push(n),
    playMusic: vi.fn(),
    stopMusic: vi.fn(),
  };
  return stub as unknown as SoundManager & { eva: string[]; sfx: string[] };
}

/** A minimal fake World with an events log and an entity map. `rules` is optional (production tests). */
function fakeWorld(entities: { id: number; owner: number }[], rules?: unknown): World {
  const map = new Map(entities.map((e) => [e.id, e]));
  return {
    events: [] as { tick: number; kind: string; detail: string }[],
    rules,
    entities: {
      get: (id: number) => map.get(id),
      valuesInOrder: () => entities[Symbol.iterator](),
    },
  } as unknown as World;
}

/**
 * A minimal SimGameRules whose buildings/units maps let queueKindForType classify a type by name
 * (UPPERCASE-keyed, matching the sim's canonType). Units carry `isInfantry` so E-types classify
 * as Infantry (-> Training) and vehicles as Vehicle (-> silent).
 */
function fakeRules(): unknown {
  return {
    buildings: new Map<string, unknown>([
      // Ordinary structure -> Building queue.
      ['NAPOWR', { isConYard: false, buildCat: 'Power', factoryKind: 'none' }],
      // Static defense (BuildCat=Combat, no factoryKind) -> concurrent Defense queue.
      ['NALASR', { isConYard: false, buildCat: 'Combat', factoryKind: 'none' }],
    ]),
    units: new Map<string, unknown>([
      ['E2', { isInfantry: true }],
      ['HTNK', { isInfantry: false }],
    ]),
    weapons: new Map(),
    warheads: new Map(),
    projectiles: new Map(),
    general: {},
  };
}

describe('soundBridge pure helpers', () => {
  it('detailPlayerIndex reads a leading p<N> tag', () => {
    expect(detailPlayerIndex('p0 HARV #3')).toBe(0);
    expect(detailPlayerIndex('p1')).toBe(1);
    expect(detailPlayerIndex('NAPOWR@1,2')).toBe(-1);
  });

  it('victimIdOf parses the victim id from BOTH death detail shapes', () => {
    expect(victimIdOf('#7 by #3')).toBe(7); // UnitKilled form
    expect(victimIdOf('NAPOWR#12 by #4')).toBe(12); // BuildingDestroyed form (type prefix)
    expect(victimIdOf('p0 #7 -> elite')).toBe(7); // p-tagged UnitPromoted — id follows the prefix
    expect(victimIdOf('no-id')).toBe(-1);
  });

  it('impactSoundKey maps small-arms to small, else large', () => {
    expect(impactSoundKey('SA')).toBe('impactSmall');
    expect(impactSoundKey('ap')).toBe('impactLarge');
    expect(impactSoundKey('HE')).toBe('impactLarge');
  });
});

describe('SoundBridge.pump', () => {
  it('plays the "Construction complete" EVA at READY (ProductionComplete, unscoped -> local)', () => {
    // Round-4 FIX 1: the EVA line fires at READY (ProductionComplete), NOT at placement. The
    // placement events (ConstructionComplete / BuildingPlaced) stay silent — retail speaks the line
    // when the building is ready to place, and placement/MCV-deploy are silent.
    const sound = fakeSound();
    const world = fakeWorld([]);
    const bridge = new SoundBridge(sound, MANIFEST, 0);
    world.events.push({ tick: 1, kind: 'ProductionComplete', detail: 'p0 NAPOWR' });
    world.events.push({ tick: 2, kind: 'BuildingPlaced', detail: 'p0 NAPOWR@5,6' }); // placement — silent
    world.events.push({ tick: 2, kind: 'ConstructionComplete', detail: 'p0 NAPOWR@5,6' }); // placement — silent
    bridge.pump(world, 1000);
    expect(sound.eva).toEqual(['csof048']); // exactly one — at ready, none at placement
  });

  it('scopes the READY line by the p<owner> tag: own cues, enemy stays silent', () => {
    const sound = fakeSound();
    const world = fakeWorld([]);
    const bridge = new SoundBridge(sound, MANIFEST, 0);
    world.events.push({ tick: 1, kind: 'ProductionComplete', detail: 'p0 NAPOWR' }); // own
    world.events.push({ tick: 1, kind: 'ProductionComplete', detail: 'p1 NAWEAP' }); // enemy — ignored
    bridge.pump(world, 1000);
    expect(sound.eva).toEqual(['csof048']); // exactly one — the local completion only
  });

  it('scopes UnitReady / LowPower to the local player', () => {
    const sound = fakeSound();
    const world = fakeWorld([]);
    const bridge = new SoundBridge(sound, MANIFEST, 0);
    world.events.push({ tick: 1, kind: 'UnitReady', detail: 'p0 E2 #4@1,2' });
    world.events.push({ tick: 1, kind: 'UnitReady', detail: 'p1 E2 #9@3,4' }); // enemy — ignored
    world.events.push({ tick: 1, kind: 'LowPower', detail: 'p0' });
    bridge.pump(world, 1000);
    expect(sound.eva).toEqual(['csof062', 'csof053']);
  });

  it('plays UnitLost + base-under-attack only for a LOCAL-owned victim', () => {
    const sound = fakeSound();
    // Entity 5 is local; snapshot it via a first pump, then kill it.
    const world = fakeWorld([{ id: 5, owner: 0 }]);
    const bridge = new SoundBridge(sound, MANIFEST, 0);
    bridge.pump(world, 1000); // snapshot: id 5 is local
    world.events.push({ tick: 2, kind: 'UnitKilled', detail: '#5 by #9' });
    bridge.pump(world, 2000);
    expect(sound.eva).toEqual(['csof064', 'csof055']); // UnitLost then BaseUnderAttack
  });

  it('ignores a killed victim that was NOT local', () => {
    const sound = fakeSound();
    const world = fakeWorld([{ id: 5, owner: 1 }]);
    const bridge = new SoundBridge(sound, MANIFEST, 0);
    bridge.pump(world, 1000);
    world.events.push({ tick: 2, kind: 'UnitKilled', detail: '#5 by #9' });
    bridge.pump(world, 2000);
    expect(sound.eva).toEqual([]);
  });

  it('throttles the base-under-attack line by its cooldown', () => {
    const sound = fakeSound();
    const world = fakeWorld([{ id: 5, owner: 0 }, { id: 6, owner: 0 }]);
    const bridge = new SoundBridge(sound, MANIFEST, 0);
    bridge.pump(world, 1000);
    world.events.push({ tick: 2, kind: 'UnitKilled', detail: '#5 by #9' });
    bridge.pump(world, 2000);
    world.events.push({ tick: 3, kind: 'UnitKilled', detail: '#6 by #9' });
    bridge.pump(world, 2000 + BASE_ATTACK_COOLDOWN_MS - 1); // within cooldown
    const baseCount = sound.eva.filter((n) => n === 'csof055').length;
    expect(baseCount).toBe(1);
  });

  it('plays a weapon report for a LOCAL shooter and an impact SFX', () => {
    const sound = fakeSound();
    const world = fakeWorld([{ id: 4, owner: 0 }]);
    const bridge = new SoundBridge(sound, MANIFEST, 0);
    world.events.push({ tick: 1, kind: 'ShotFired', detail: 'a=4 t=9 w=M1Carbine x=1 y=2 f=0' });
    world.events.push({ tick: 1, kind: 'ProjectileImpact', detail: 'x=1 y=2 wh=SA' });
    bridge.pump(world, 1000);
    expect(sound.sfx).toEqual(['ConscriptAttack', 'Explosion01']);
  });

  it('plays an ENEMY shooter report when the fog gate is OFF (matches VFX)', () => {
    // With no fog config the gate is skipped entirely (like `?fog=0`), so an enemy shot is
    // audible just as its muzzle flash is drawn (effects.ts vfxCellVisible with fog off).
    const sound = fakeSound();
    const world = fakeWorld([{ id: 4, owner: 1 }]);
    const bridge = new SoundBridge(sound, MANIFEST, 0);
    world.events.push({ tick: 1, kind: 'ShotFired', detail: 'a=4 t=9 w=M1Carbine x=1 y=2 f=0' });
    bridge.pump(world, 1000);
    expect(sound.sfx).toEqual(['ConscriptAttack']);
  });

  it('plays a big explosion SFX on BuildingDestroyed', () => {
    const sound = fakeSound();
    const world = fakeWorld([]);
    const bridge = new SoundBridge(sound, MANIFEST, 0);
    world.events.push({ tick: 1, kind: 'BuildingDestroyed', detail: 'NAPOWR#12 by #4' });
    bridge.pump(world, 1000);
    expect(sound.sfx).toEqual(['Explosion15']);
  });

  it('raises base-under-attack when a LOCAL building is destroyed', () => {
    const sound = fakeSound();
    const world = fakeWorld([{ id: 12, owner: 0 }]); // local-owned building
    const bridge = new SoundBridge(sound, MANIFEST, 0);
    bridge.pump(world, 1000); // snapshot id 12 as local
    world.events.push({ tick: 2, kind: 'BuildingDestroyed', detail: 'NAPOWR#12 by #4' });
    bridge.pump(world, 2000);
    // Building-form victim id (12) is now parsed, so the local loss cues base-under-attack.
    expect(sound.eva).toContain('csof055');
  });

  it('cues UnitPromoted only for a LOCAL-owned unit', () => {
    const sound = fakeSound();
    const world = fakeWorld([{ id: 7, owner: 0 }]);
    const bridge = new SoundBridge(sound, MANIFEST, 0);
    bridge.pump(world, 1000); // snapshot id 7 as local
    // Sim now p-tags the detail (`p<owner> #<id> -> rank`); victimIdOf greps the first `#<id>`
    // AFTER the prefix, so the parser must still attribute via the local-id snapshot, not the tag.
    world.events.push({ tick: 2, kind: 'UnitPromoted', detail: 'p0 #7 -> elite' });
    world.events.push({ tick: 2, kind: 'UnitPromoted', detail: 'p1 #99 -> veteran' }); // not local
    bridge.pump(world, 2000);
    expect(sound.eva).toEqual(['csof100']);
  });

  it('cues CannotDeploy (unscoped, treated as local) and SilosNeeded for the local owner', () => {
    const sound = fakeSound();
    const world = fakeWorld([]);
    const bridge = new SoundBridge(sound, MANIFEST, 0);
    // Untagged CannotDeploy (pre-cycle-5 sim shape): still treated as local (backward compatible).
    world.events.push({ tick: 1, kind: 'CannotDeploy', detail: 'deploy: footprint at 5,6 blocked' });
    world.events.push({ tick: 1, kind: 'SilosNeeded', detail: 'p0 lost40' });
    world.events.push({ tick: 1, kind: 'SilosNeeded', detail: 'p1 lost40' }); // enemy — ignored
    bridge.pump(world, 1000);
    expect(sound.eva).toEqual(['csof101', 'csof102']);
  });

  it('cycle-5 P1-3: a BOT CannotDeploy (p1-tagged) stays SILENT; the local one speaks', () => {
    const sound = fakeSound();
    const world = fakeWorld([]);
    const bridge = new SoundBridge(sound, MANIFEST, 0);
    // A bot with a blocked MCV footprint re-tries EVERY tick — none of these may voice.
    for (let t = 0; t < 10; t++) {
      world.events.push({ tick: t, kind: 'CannotDeploy', detail: 'p1 deploy: footprint at 5,6 blocked' });
    }
    world.events.push({ tick: 11, kind: 'CannotDeploy', detail: 'p0 deploy: footprint at 8,9 blocked' });
    bridge.pump(world, 1000);
    expect(sound.eva).toEqual(['csof101']); // exactly one — the local player's own failure
  });

  it('cycle-5 P1-3: the LOCAL CannotDeploy is throttled — deploy-mashing speaks once per window', () => {
    const sound = fakeSound();
    const world = fakeWorld([]);
    const bridge = new SoundBridge(sound, MANIFEST, 0);
    world.events.push({ tick: 1, kind: 'CannotDeploy', detail: 'p0 deploy: footprint at 5,6 blocked' });
    world.events.push({ tick: 2, kind: 'CannotDeploy', detail: 'p0 deploy: footprint at 5,6 blocked' });
    bridge.pump(world, 1000);
    world.events.push({ tick: 3, kind: 'CannotDeploy', detail: 'p0 deploy: footprint at 5,6 blocked' });
    bridge.pump(world, 1000 + CANNOT_DEPLOY_COOLDOWN_MS - 1); // still inside the window
    expect(sound.eva.filter((n) => n === 'csof101').length).toBe(1);
    // After the window elapses it speaks again (throttle, not a mute).
    world.events.push({ tick: 4, kind: 'CannotDeploy', detail: 'p0 deploy: footprint at 5,6 blocked' });
    bridge.pump(world, 1000 + CANNOT_DEPLOY_COOLDOWN_MS + 1);
    expect(sound.eva.filter((n) => n === 'csof101').length).toBe(2);
  });

  it('cycle-5 P1-2: 40 SilosNeeded events in one burst queue exactly ONE line', () => {
    const sound = fakeSound();
    const world = fakeWorld([]);
    const bridge = new SoundBridge(sound, MANIFEST, 0);
    // One full-cargo unload into an over-capacity bank: a lost bail per tick, ~40 events.
    for (let t = 0; t < 40; t++) {
      world.events.push({ tick: t, kind: 'SilosNeeded', detail: 'p0 lost1' });
    }
    bridge.pump(world, 1000);
    expect(sound.eva.filter((n) => n === 'csof102').length).toBe(1);
    // A fresh overflow AFTER the cooldown warns again.
    world.events.push({ tick: 50, kind: 'SilosNeeded', detail: 'p0 lost1' });
    bridge.pump(world, 1000 + SILOS_NEEDED_COOLDOWN_MS + 1);
    expect(sound.eva.filter((n) => n === 'csof102').length).toBe(2);
  });

  it('does not gate anything when constructed WITHOUT a fog config (legacy wiring)', () => {
    const sound = fakeSound();
    const world = fakeWorld([]);
    const bridge = new SoundBridge(sound, MANIFEST, 0); // no fog param at all
    world.events.push({ tick: 1, kind: 'ProjectileImpact', detail: 'x=9999 y=9999 wh=AP' });
    world.events.push({ tick: 1, kind: 'BuildingDestroyed', detail: 'NAWEAP#77@30,30 by #3' });
    bridge.pump(world, 1000);
    expect(sound.sfx).toEqual(['Explosion11', 'Explosion15']);
  });

  it('rewinds the cursor when the event log shrinks below the cursor (match restart)', () => {
    const sound = fakeSound();
    const world = fakeWorld([]);
    const bridge = new SoundBridge(sound, MANIFEST, 0);
    world.events.push({ tick: 1, kind: 'ProductionComplete', detail: 'a' });
    world.events.push({ tick: 1, kind: 'ProductionComplete', detail: 'b' });
    bridge.pump(world, 1000); // cursor -> 2, 2 lines played
    world.events.length = 0; // restart: log now shorter than the cursor
    world.events.push({ tick: 1, kind: 'ProductionComplete', detail: 'c' });
    bridge.pump(world, 2000); // cursor was 2 > length 1 -> rewind, plays the new one
    expect(sound.eva.length).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// Round-4 FIX 1: EVA "Construction complete" fires EXACTLY ONCE per building — at
// READY (ProductionComplete), never at placement. Placement (ConstructionComplete)
// and MCV deploy are SILENT (faithful to retail), and an opponent's completion never
// voices on the local speakers. This pins the audible OUTCOME across a lifecycle.
// ---------------------------------------------------------------------------
describe('SoundBridge construction EVA at ready only (Round-4 FIX 1)', () => {
  it('a full lifecycle voices ONE line at ready; placement + deploy are silent; p1 silent', () => {
    const sound = fakeSound();
    const world = fakeWorld([]);
    const bridge = new SoundBridge(sound, MANIFEST, 0);
    // Local building lifecycle: ready (ProductionComplete) then placement (BuildingPlaced +
    // ConstructionComplete same tick, construction.ts). Plus an MCV deploy (ConstructionComplete
    // only) and an OPPONENT ready — none of which may add a second local EVA line.
    world.events.push({ tick: 1, kind: 'ProductionComplete', detail: 'p0 NAPOWR' }); // ready -> ONE line
    world.events.push({ tick: 2, kind: 'BuildingPlaced', detail: 'p0 NAPOWR@6,3' }); // placement -> silent
    world.events.push({ tick: 2, kind: 'ConstructionComplete', detail: 'p0 NAPOWR@6,3' }); // placement -> silent
    world.events.push({ tick: 3, kind: 'ConstructionComplete', detail: 'p0 NACNST@9,9' }); // MCV deploy -> silent
    world.events.push({ tick: 4, kind: 'ProductionComplete', detail: 'p1 NAWEAP' }); // opponent -> silent
    bridge.pump(world, 1000);
    expect(sound.eva).toEqual(['csof048']); // exactly one, at ready, from the local player only
  });
});

describe('soundBridge production/pause helpers', () => {
  it('productionTypeOf reads the TYPE past the p<N> tag', () => {
    expect(productionTypeOf('p0 E2')).toBe('E2');
    expect(productionTypeOf('p1 NAPOWR')).toBe('NAPOWR');
    expect(productionTypeOf('HTNK')).toBe('HTNK'); // untagged (pre-tag sim)
    expect(productionTypeOf('')).toBe('');
  });

  it('productionPauseReason reads the trailing reason suffix', () => {
    expect(productionPauseReason('p0 E2 funds')).toBe('funds');
    expect(productionPauseReason('p1 NAPOWR factory')).toBe('factory');
    expect(productionPauseReason('p0 E2')).toBe('E2'); // no reason -> last token is the type
  });
});

describe('SoundBridge weapon reports (uppercase normalization)', () => {
  it('resolves the report for a LOCAL shooter regardless of the w= case (VULCAN, 120mm)', () => {
    const sound = fakeSound();
    const world = fakeWorld([{ id: 4, owner: 0 }]);
    const bridge = new SoundBridge(sound, MANIFEST, 0);
    // The sim emits upper `w=VULCAN`; a mixed-case `w=120mm` must ALSO resolve (normalized upper).
    world.events.push({ tick: 1, kind: 'ShotFired', detail: 'a=4 t=9 w=VULCAN x=1 y=2 f=0' });
    world.events.push({ tick: 1, kind: 'ShotFired', detail: 'a=4 t=9 w=120mm x=1 y=2 f=0' });
    bridge.pump(world, 1000);
    expect(sound.sfx).toEqual(['SentryGunAttack', 'RhinoTankAttack']);
  });

  it('a weapon absent from the manifest plays no report (mutation guard, no crash)', () => {
    const sound = fakeSound();
    const world = fakeWorld([{ id: 4, owner: 0 }]);
    const bridge = new SoundBridge(sound, MANIFEST, 0);
    world.events.push({ tick: 1, kind: 'ShotFired', detail: 'a=4 t=9 w=NOSUCHWEAPON x=1 y=2 f=0' });
    bridge.pump(world, 1000);
    expect(sound.sfx).toEqual([]);
  });
});

describe('SoundBridge production EVA (Training / Building / silent vehicle)', () => {
  const EVA_MANIFEST: AudioManifest = {
    ...MANIFEST,
    eva: { ...MANIFEST.eva, Training: 'csofTrain', Building: 'csofBuild', InsufficientFunds: 'csofFunds' },
  };

  it('infantry ProductionStarted voices Training; building voices Building; vehicle is SILENT', () => {
    const sound = fakeSound();
    const world = fakeWorld([], fakeRules());
    const bridge = new SoundBridge(sound, EVA_MANIFEST, 0);
    world.events.push({ tick: 1, kind: 'ProductionStarted', detail: 'p0 E2' }); // infantry -> Training
    world.events.push({ tick: 1, kind: 'ProductionStarted', detail: 'p0 NAPOWR' }); // building -> Building
    world.events.push({ tick: 1, kind: 'ProductionStarted', detail: 'p0 HTNK' }); // vehicle -> silent
    bridge.pump(world, 1000);
    expect(sound.eva).toEqual(['csofTrain', 'csofBuild']); // exactly two, no vehicle line
  });

  it('a Defense-queue ProductionStarted voices Building (NALASR), same as a structure (P1-4)', () => {
    // cycle-4 P1-4: a static-defense build (Defense queue) previously fell through SILENT because
    // onProductionStarted only matched QueueKind.Building. Defenses ARE structures — retail speaks
    // "Building". Assert NALASR (buildCat Combat, factoryKind none -> Defense queue) voices it.
    const sound = fakeSound();
    const world = fakeWorld([], fakeRules());
    const bridge = new SoundBridge(sound, EVA_MANIFEST, 0);
    world.events.push({ tick: 1, kind: 'ProductionStarted', detail: 'p0 NALASR' });
    bridge.pump(world, 1000);
    expect(sound.eva).toEqual(['csofBuild']);
  });

  it('an ENEMY ProductionStarted stays silent (local-scoped)', () => {
    const sound = fakeSound();
    const world = fakeWorld([], fakeRules());
    const bridge = new SoundBridge(sound, EVA_MANIFEST, 0);
    world.events.push({ tick: 1, kind: 'ProductionStarted', detail: 'p1 E2' });
    bridge.pump(world, 1000);
    expect(sound.eva).toEqual([]);
  });

  it('a funds-stall ProductionPaused voices InsufficientFunds; a factory stall stays silent', () => {
    const sound = fakeSound();
    const world = fakeWorld([], fakeRules());
    const bridge = new SoundBridge(sound, EVA_MANIFEST, 0);
    world.events.push({ tick: 1, kind: 'ProductionPaused', detail: 'p0 E2 funds' });
    world.events.push({ tick: 1, kind: 'ProductionPaused', detail: 'p0 NAPOWR factory' }); // silent
    bridge.pump(world, 1000);
    expect(sound.eva).toEqual(['csofFunds']);
  });

  it('an ENEMY funds-stall stays silent', () => {
    const sound = fakeSound();
    const world = fakeWorld([], fakeRules());
    const bridge = new SoundBridge(sound, EVA_MANIFEST, 0);
    world.events.push({ tick: 1, kind: 'ProductionPaused', detail: 'p1 E2 funds' });
    bridge.pump(world, 1000);
    expect(sound.eva).toEqual([]);
  });

  it('THROTTLES the funds-stall line on its own cooldown (credit-edge oscillation)', () => {
    const sound = fakeSound();
    const world = fakeWorld([], fakeRules());
    const bridge = new SoundBridge(sound, EVA_MANIFEST, 0);
    world.events.push({ tick: 1, kind: 'ProductionPaused', detail: 'p0 E2 funds' });
    bridge.pump(world, 1000);
    // Within the cooldown: no second line (mutation guard vs an un-throttled nag).
    world.events.push({ tick: 2, kind: 'ProductionPaused', detail: 'p0 HTNK funds' });
    bridge.pump(world, 1000 + FUNDS_STALL_COOLDOWN_MS - 1);
    expect(sound.eva.filter((n) => n === 'csofFunds').length).toBe(1);
    // After the cooldown elapses, it speaks again.
    world.events.push({ tick: 3, kind: 'ProductionPaused', detail: 'p0 E2 funds' });
    bridge.pump(world, 1000 + FUNDS_STALL_COOLDOWN_MS + 1);
    expect(sound.eva.filter((n) => n === 'csofFunds').length).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Attack pings (Feature 2): base-under-attack enqueues a decaying radar ping
// ---------------------------------------------------------------------------
describe('SoundBridge attack pings', () => {
  it('enqueues a ping at the destroyed local BUILDING cell (from the @x,y detail)', () => {
    const sound = fakeSound();
    const world = fakeWorld([{ id: 12, owner: 0 }]);
    const pings = new AttackPingQueue();
    const bridge = new SoundBridge(sound, MANIFEST, 0, undefined, pings);
    bridge.pump(world, 1000); // snapshot id 12 as local
    world.events.push({ tick: 2, kind: 'BuildingDestroyed', detail: 'NAPOWR#12@30,20 by #4' });
    bridge.pump(world, 2000);
    const live = pings.live(2000);
    expect(live).toHaveLength(1);
    expect(live[0]!.cell).toEqual({ x: 30, y: 20 });
    // EVA still fired alongside the ping.
    expect(sound.eva).toContain('csof055');
  });

  it('does NOT enqueue a ping for a UnitKilled loss (no @x,y in the detail)', () => {
    const sound = fakeSound();
    const world = fakeWorld([{ id: 5, owner: 0 }]);
    const pings = new AttackPingQueue();
    const bridge = new SoundBridge(sound, MANIFEST, 0, undefined, pings);
    bridge.pump(world, 1000); // snapshot id 5 as local
    world.events.push({ tick: 2, kind: 'UnitKilled', detail: '#5 by #9' });
    bridge.pump(world, 2000);
    // The EVA base-under-attack line still plays, but no placeable ping.
    expect(sound.eva).toContain('csof055');
    expect(pings.live(2000)).toHaveLength(0);
  });

  it('THROTTLES pings on their OWN short cooldown (no ping-flood under a burst)', () => {
    // cycle-5 P2-10: the ping gate is ATTACK_PING_COOLDOWN_MS (was: shared with the 120s EVA line).
    const sound = fakeSound();
    const world = fakeWorld([{ id: 12, owner: 0 }, { id: 13, owner: 0 }]);
    const pings = new AttackPingQueue();
    const bridge = new SoundBridge(sound, MANIFEST, 0, undefined, pings);
    bridge.pump(world, 1000); // snapshot both local
    world.events.push({ tick: 2, kind: 'BuildingDestroyed', detail: 'NAPOWR#12@30,20 by #4' });
    bridge.pump(world, 2000); // first ping enqueued
    // A second local building loss WITHIN the ping cooldown must NOT enqueue a second ping. Check
    // shortly after (t=2500, still inside the ping TTL) so the first ping is definitely still live:
    // if the throttle failed there would be TWO live pings here.
    world.events.push({ tick: 3, kind: 'BuildingDestroyed', detail: 'NAPOWR#13@31,21 by #4' });
    bridge.pump(world, 2500);
    expect(pings.live(2500)).toHaveLength(1);
    // After the ping cooldown elapses, a fresh loss enqueues again. The first ping has long since
    // decayed by now (t past its 3s TTL), so exactly one live ping remains — the new one.
    const after = 2000 + ATTACK_PING_COOLDOWN_MS + 1;
    world.events.push({ tick: 4, kind: 'BuildingDestroyed', detail: 'NAPOWR#13@32,22 by #4' });
    bridge.pump(world, after);
    const live = pings.live(after);
    expect(live).toHaveLength(1);
    expect(live[0]!.cell).toEqual({ x: 32, y: 22 });
  });

  it('cycle-5 P2-10: a fresh loss INSIDE the 120s EVA window still pings (decoupled gates)', () => {
    const sound = fakeSound();
    const world = fakeWorld([{ id: 12, owner: 0 }, { id: 13, owner: 0 }]);
    const pings = new AttackPingQueue();
    const bridge = new SoundBridge(sound, MANIFEST, 0, undefined, pings);
    bridge.pump(world, 1000);
    world.events.push({ tick: 2, kind: 'BuildingDestroyed', detail: 'NAPOWR#12@30,20 by #4' });
    bridge.pump(world, 2000); // EVA line + ping #1
    // A NEW attack burst 10s later: well inside the 120s SpeakDelay (announcer stays quiet)
    // but past the 8s ping cooldown — the radar MUST flash again. Under the old shared gate
    // this second ping was swallowed for two whole minutes.
    const t2 = 2000 + ATTACK_PING_COOLDOWN_MS + 2000;
    world.events.push({ tick: 3, kind: 'BuildingDestroyed', detail: 'NAHAND#13@10,11 by #4' });
    bridge.pump(world, t2);
    const live = pings.live(t2);
    expect(live).toHaveLength(1); // ping #1 decayed (3s TTL); this is the NEW ping
    expect(live[0]!.cell).toEqual({ x: 10, y: 11 });
    // The spoken line did NOT repeat — the 120s EVA gate is untouched by the ping.
    expect(sound.eva.filter((n) => n === 'csof055').length).toBe(1);
    expect(t2).toBeLessThan(2000 + BASE_ATTACK_COOLDOWN_MS); // sanity: inside the speak window
  });

  it('does not enqueue a ping for an ENEMY building destruction', () => {
    const sound = fakeSound();
    const world = fakeWorld([]); // id 12 is NOT local
    const pings = new AttackPingQueue();
    const bridge = new SoundBridge(sound, MANIFEST, 0, undefined, pings);
    bridge.pump(world, 1000);
    world.events.push({ tick: 2, kind: 'BuildingDestroyed', detail: 'NAPOWR#12@30,20 by #4' });
    bridge.pump(world, 2000);
    expect(pings.live(2000)).toHaveLength(0);
  });

  it('works without a ping queue wired (legacy constructor) — no crash', () => {
    const sound = fakeSound();
    const world = fakeWorld([{ id: 12, owner: 0 }]);
    const bridge = new SoundBridge(sound, MANIFEST, 0); // no ping sink
    bridge.pump(world, 1000);
    world.events.push({ tick: 2, kind: 'BuildingDestroyed', detail: 'NAPOWR#12@30,20 by #4' });
    expect(() => bridge.pump(world, 2000)).not.toThrow();
    expect(sound.eva).toContain('csof055');
  });
});

// ---------------------------------------------------------------------------
// Fog gating (audio must not leak intel the fogged VFX already hides)
// ---------------------------------------------------------------------------

/** LEPTONS_PER_CELL mirrored (256) so tests read the cell<->lepton mapping without a sim import. */
const LPC = 256;

/**
 * A fake World with a REAL packed fog `visible` grid for player 0, so the gate's isCellVisible
 * resolves against actual bits (same layout the sim uses: player.fog.visible bit at y*width+x).
 * `visibleCells` are the lit (cx,cy) cells; everything else is shrouded.
 */
function fogWorld(
  entities: { id: number; owner: number }[],
  visibleCells: readonly [number, number][],
  width = 40,
  height = 40,
): World {
  const words = new Uint32Array(Math.ceil((width * height) / 32));
  for (const [cx, cy] of visibleCells) {
    const idx = cy * width + cx;
    words[idx >> 5]! |= 1 << (idx & 31);
  }
  const map = new Map(entities.map((e) => [e.id, e]));
  const players: unknown[] = [];
  players[0] = { fog: { visible: words, explored: words } };
  return {
    events: [] as { tick: number; kind: string; detail: string }[],
    width,
    height,
    inBounds: (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height,
    game: { players },
    entities: {
      get: (id: number) => map.get(id),
      valuesInOrder: () => entities[Symbol.iterator](),
    },
  } as unknown as World;
}

const FOG_ON: VfxFogConfig = { localPlayer: 0, fogEnabled: true };
const FOG_OFF: VfxFogConfig = { localPlayer: 0, fogEnabled: false };

describe('SoundBridge fog gating', () => {
  it('a ProjectileImpact in a FOGGED cell is silent; in a VISIBLE cell it plays', () => {
    const sound = fakeSound();
    const world = fogWorld([], [[3, 4]]); // only cell (3,4) is lit
    const bridge = new SoundBridge(sound, MANIFEST, 0, FOG_ON);
    // Impact in the shroud at cell (20,20) — an enemy fight we cannot see must stay silent.
    world.events.push({ tick: 1, kind: 'ProjectileImpact', detail: `x=${20 * LPC} y=${20 * LPC} wh=SA` });
    bridge.pump(world, 1000);
    expect(sound.sfx).toEqual([]);
    // Impact inside the lit cell (3,4) plays the (small-arms) impact SFX.
    world.events.push({ tick: 2, kind: 'ProjectileImpact', detail: `x=${3 * LPC + 10} y=${4 * LPC + 10} wh=SA` });
    bridge.pump(world, 2000);
    expect(sound.sfx).toEqual(['Explosion01']);
  });

  it('an ENEMY BuildingDestroyed in the fog is silent; a visible one explodes', () => {
    const sound = fakeSound();
    const world = fogWorld([], [[3, 4]]);
    const bridge = new SoundBridge(sound, MANIFEST, 0, FOG_ON);
    // Enemy building at fogged cell (20,20): no explosion — the old unconditional SFX was the leak.
    world.events.push({ tick: 1, kind: 'BuildingDestroyed', detail: 'NAWEAP#77@20,20 by #3' });
    bridge.pump(world, 1000);
    expect(sound.sfx).toEqual([]);
    // Enemy building at the lit cell (3,4): audible.
    world.events.push({ tick: 2, kind: 'BuildingDestroyed', detail: 'NAHAND#78@3,4 by #3' });
    bridge.pump(world, 2000);
    expect(sound.sfx).toEqual(['Explosion15']);
  });

  it('an OWN building destroyed is ALWAYS audible, even in an unseen cell', () => {
    const sound = fakeSound();
    // Entity 12 is local-owned; nothing on the map is lit (worst case for the gate).
    const world = fogWorld([{ id: 12, owner: 0 }], []);
    const bridge = new SoundBridge(sound, MANIFEST, 0, FOG_ON);
    bridge.pump(world, 1000); // snapshot id 12 as local
    world.events.push({ tick: 2, kind: 'BuildingDestroyed', detail: 'NAPOWR#12@20,20 by #4' });
    bridge.pump(world, 2000);
    expect(sound.sfx).toEqual(['Explosion15']); // explosion plays
    expect(sound.eva).toContain('csof055'); // and base-under-attack still cues
  });

  it('falls back for a detail with NO parseable cell: own -> audible, enemy -> silent', () => {
    const sound = fakeSound();
    const world = fogWorld([{ id: 12, owner: 0 }], []);
    const bridge = new SoundBridge(sound, MANIFEST, 0, FOG_ON);
    bridge.pump(world, 1000); // snapshot id 12 as local
    world.events.push({ tick: 2, kind: 'BuildingDestroyed', detail: 'NAWEAP#77 by #3' }); // enemy, legacy no-cell
    world.events.push({ tick: 2, kind: 'BuildingDestroyed', detail: 'NAPOWR#12 by #4' }); // own, legacy no-cell
    world.events.push({ tick: 2, kind: 'ProjectileImpact', detail: 'wh=SA' }); // no position at all
    bridge.pump(world, 2000);
    expect(sound.sfx).toEqual(['Explosion15']); // exactly ONE: the own-building loss
  });

  it('`?fog=0` (fogEnabled:false) skips the gate entirely', () => {
    const sound = fakeSound();
    const world = fogWorld([], []); // nothing lit anywhere
    const bridge = new SoundBridge(sound, MANIFEST, 0, FOG_OFF);
    world.events.push({ tick: 1, kind: 'ProjectileImpact', detail: `x=${20 * LPC} y=${20 * LPC} wh=AP` });
    world.events.push({ tick: 1, kind: 'BuildingDestroyed', detail: 'NAWEAP#77@20,20 by #3' });
    bridge.pump(world, 1000);
    expect(sound.sfx).toEqual(['Explosion11', 'Explosion15']);
  });

  // FIX 2 (dead-shooter fog leak): onShot's ONLY guard used to be the owner lookup, which
  // FAILS OPEN when the shooter entity was deleted the same tick (a mutual kill). A ShotFired
  // from a deleted enemy in the fog must be gated on the ATTACKER cell, not fall through to audible.
  it('a DEAD (deleted) shooter firing in a FOGGED cell is silent', () => {
    const sound = fakeSound();
    // Shooter id 4 is NOT in the world (deleted same tick); cell (20,20) is shrouded.
    const world = fogWorld([], [[3, 4]]);
    const bridge = new SoundBridge(sound, MANIFEST, 0, FOG_ON);
    world.events.push({ tick: 1, kind: 'ShotFired', detail: `a=4 t=9 w=M1Carbine x=${20 * LPC} y=${20 * LPC} f=0` });
    bridge.pump(world, 1000);
    expect(sound.sfx).toEqual([]); // MUTATION: the pre-fix owner-only guard fails open -> plays here
  });

  it('a DEAD (deleted) shooter firing in a VISIBLE cell is audible', () => {
    const sound = fakeSound();
    const world = fogWorld([], [[3, 4]]); // cell (3,4) lit
    const bridge = new SoundBridge(sound, MANIFEST, 0, FOG_ON);
    world.events.push({ tick: 1, kind: 'ShotFired', detail: `a=4 t=9 w=M1Carbine x=${3 * LPC + 10} y=${4 * LPC + 10} f=0` });
    bridge.pump(world, 1000);
    expect(sound.sfx).toEqual(['ConscriptAttack']); // a shot we CAN see stays audible
  });

  it("the local player's OWN shot is always audible even from an unseen cell", () => {
    const sound = fakeSound();
    // Live local-owned shooter id 4; nothing lit. The own-shooter fast-path bypasses the gate.
    const world = fogWorld([{ id: 4, owner: 0 }], []);
    const bridge = new SoundBridge(sound, MANIFEST, 0, FOG_ON);
    world.events.push({ tick: 1, kind: 'ShotFired', detail: `a=4 t=9 w=M1Carbine x=${20 * LPC} y=${20 * LPC} f=0` });
    bridge.pump(world, 1000);
    expect(sound.sfx).toEqual(['ConscriptAttack']);
  });

  it('a ShotFired with NO parseable position is silent (no position, no owner match)', () => {
    const sound = fakeSound();
    const world = fogWorld([], []);
    const bridge = new SoundBridge(sound, MANIFEST, 0, FOG_ON);
    world.events.push({ tick: 1, kind: 'ShotFired', detail: 'a=4 t=9 w=M1Carbine f=0' });
    bridge.pump(world, 1000);
    expect(sound.sfx).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Round-4 c10 P2: the radar attack-ping is a STATEFUL visual notification, so
// pump() must run on the TICK cadence (loop onTick) — a render-cadence pump
// lost pings permanently whenever the event entered AND left the 512-ring
// while rAF was starved (hidden/occluded tab; the c1 starvation class).
// ---------------------------------------------------------------------------

describe('SoundBridge ping under render starvation (round-4 c10)', () => {
  it('a tick-cadence pump catches a base-attack ping before the ring prunes it', () => {
    const sound = fakeSound();
    // Local player owns entity 5 (so the victim attribution registers it as ours).
    const world = fakeWorld([{ id: 5, owner: 0 }]);
    const pings = new AttackPingQueue();
    const bridge = new SoundBridge(sound, MANIFEST, 0, undefined, pings);
    bridge.pump(world, 1000); // registers ever-local ids

    // Our building dies at a known cell...
    (world.events as { tick: number; kind: string; detail: string }[]).push(
      { tick: 10, kind: 'BuildingDestroyed', detail: 'NACNST#5@12,14 by #9' },
    );
    bridge.pump(world, 1100); // tick-cadence pump sees it BEFORE the prune
    // ...then 600 spam events prune the ring while rAF stays starved.
    for (let i = 0; i < 600; i++) {
      (world.events as { tick: number; kind: string; detail: string }[]).push(
        { tick: 11, kind: 'CreditsChanged', detail: 'p1 +25' },
      );
    }
    (world as unknown as { eventsDropped: number }).eventsDropped = 89; // ring dropped the front
    (world.events as unknown[]).splice(0, 89);
    bridge.pump(world, 1200);

    const live = pings.live(1200);
    expect(live, 'the radar ping survived the prune because pump ran per tick').toHaveLength(1);
    expect(live[0]!.cell).toEqual({ x: 12, y: 14 });
  });
});
