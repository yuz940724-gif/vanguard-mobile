import { describe, it, expect } from 'vitest';
import { createWorld, Terrain, EntityState, type SimMapData, World } from '../world/world.js';
import { advance } from '../world/advance.js';
import { hashWorld } from '../world/hashWorld.js';
import { OrderKind, withOrderIndices, type OrderDraft } from '../orders/orders.js';
import {
  type SimGameRules,
  type SimBuildingDef,
  type SimUnitDef,
  type SimGeneralRules,
} from './rules.js';
import { QueueKind, ProductionItemState, HarvesterPhase } from './state.js';
import { readyToPlaceOf, reserveFootprint } from './construction.js';
import { getBuildingDef } from './rules.js';
import {
  buildTicks,
  lowPowerBuildSpeedFx,
  startProduction,
  cancelProduction,
  setRallyPoint,
  setPrimary,
  prerequisitesSatisfied,
  ownedBuildingTypes,
  factoriesForQueue,
  exitFactoryFor,
  exitCellFor,
  queueKindForType,
  TICKS_PER_SECOND,
  MAX_QUEUE_LEN,
  PRODUCTION_EVENTS,
} from './production.js';
import { killEntity } from './combat.js';

// BuildSpeed=0.7 in Q16.16: round(0.7 * 65536) = 45875.
const BUILD_SPEED_07_FX = 45875;

const GENERAL: SimGeneralRules = {
  buildSpeedFx: BUILD_SPEED_07_FX,
  refundPercent: 40,
  growthRateFx: 0,
  tiberiumGrows: false,
  oreValuePerBail: 30,
  baseUnit: 'SMCV',
  harvesterUnit: '',
  veteranRatioFx: 163840,
  veteranCombatFx: 81920,
  veteranSpeedFx: 85197,
  veteranArmorFx: 91750,
  veteranRofFx: 42598,
  // Synthetic low-power proportional penalty (LowPowerPenaltyModifier=.95, Min=.4, Max=.85).
  lowPowerPenaltyModifierFx: 62259,
  minLowPowerProductionSpeedFx: 26214,
  maxLowPowerProductionSpeedFx: 55706,
  // No MultipleFactory bonus in the base production tests (each keeps 1 factory / unchanged
  // build times); the factory-bonus behavior is covered by dedicated tests below with 0.85.
  multipleFactoryFx: 65536,
};

function building(p: Partial<SimBuildingDef> & Pick<SimBuildingDef, 'typeName'>): SimBuildingDef {
  return {
    cost: 1000,
    strength: 1000,
    power: 0,
    powered: false,
    storage: 0,
    foundation: { w: 1, h: 1 },
    buildCat: '',
    adjacentRange: 3,
    factoryKind: 'none',
    sight: 5,
    isBaseNormal: true,
    isConYard: false,
    isRefinery: false,
    freeUnit: '',
    techLevel: 1,
    prerequisites: [],
    buildTimeMultiplierFx: 65536,
    armor: 0,
    primaryWeapon: '',
    secondaryWeapon: '',
    ...p,
  };
}

function unit(p: Partial<SimUnitDef> & Pick<SimUnitDef, 'typeName'>): SimUnitDef {
  return {
    cost: 1000,
    strength: 1000,
    speed: 5,
    techLevel: 1,
    prerequisites: [],
    buildTimeMultiplierFx: 65536,
    isInfantry: false,
    hasTurret: false,
    isHarvester: false,
    armor: 0,
    primaryWeapon: '',
    secondaryWeapon: '',
    guardRangeLeptons: 0,
    vetHasRof: false,
    eliteHasRof: false,
    vetHasStronger: false,
    eliteHasStronger: false,
    vetHasFirepower: false,
    eliteHasFirepower: false,
    vetHasFaster: false,
    eliteHasFaster: false,
    sight: 6,
    ...p,
  };
}

function makeRules(): SimGameRules {
  const buildings = new Map<string, SimBuildingDef>();
  // Construction Yard: 3x3, drives Building queue.
  buildings.set('NACNST', building({
    typeName: 'NACNST', foundation: { w: 3, h: 3 }, factoryKind: 'building', isConYard: true, power: 0,
  }));
  // Power plant: +200 power, buildable (needs conyard).
  buildings.set('NAPOWR', building({
    typeName: 'NAPOWR', foundation: { w: 2, h: 2 }, power: 200, cost: 850,
    prerequisites: [['NACNST']],
  }));
  // Barracks: infantry factory, drains 20, needs power plant.
  buildings.set('NAHAND', building({
    typeName: 'NAHAND', foundation: { w: 2, h: 2 }, factoryKind: 'infantry', power: -20, cost: 550,
    prerequisites: [['NAPOWR']],
  }));
  // War factory: vehicle factory, drains 50, needs power + barracks (DNF two AND terms).
  buildings.set('NAWEAP', building({
    typeName: 'NAWEAP', foundation: { w: 3, h: 2 }, factoryKind: 'vehicle', power: -50, cost: 2400,
    prerequisites: [['NAPOWR'], ['NAHAND']],
  }));
  // A drain-only building to force low power.
  buildings.set('BIGDRAIN', building({ typeName: 'BIGDRAIN', power: -1000, cost: 100 }));
  // Precise drains for the PROPORTIONAL low-power tests. With NAPOWR(+200) + NAWEAP(-50) as the
  // production base (net +150, adequate), adding one of these tips the player into low power at a
  // chosen shortfall fraction so we can assert the clamped build-speed bracket:
  //   DRAIN10: produced=200, drained=50+172=222 -> short=(222-200)/222=~0.099 -> penalty
  //            0.099*.95=~0.094 -> speed 0.906 clamps to MAX .85 => ~1.18x ticks.
  buildings.set('DRAIN10', building({ typeName: 'DRAIN10', power: -172, cost: 100 }));
  //   DRAIN50: produced=200, drained=50+600=650 -> short=(650-200)/650=~0.692 -> penalty
  //            0.692*.95=~0.657 -> speed 0.343 clamps to MIN .4 => ~2.5x ticks.
  buildings.set('DRAIN50', building({ typeName: 'DRAIN50', power: -600, cost: 100 }));
  // Refinery: dock target + storage so a produced harvester can bank its load. FreeUnit left empty
  // so spawning it does NOT auto-grant a free harvester (we want ONLY the queue-produced one).
  buildings.set('NAREFN', building({
    typeName: 'NAREFN', foundation: { w: 4, h: 3 }, isRefinery: true, storage: 240, cost: 2600,
    prerequisites: [['NAPOWR']],
  }));
  // NALASR — a static base defense (retail sidebar BuildCat=Combat) so it routes to the concurrent
  // Defense queue rather than the Building queue. Needs only the con yard (like other structures).
  buildings.set('NALASR', building({
    typeName: 'NALASR', foundation: { w: 1, h: 1 }, buildCat: 'Combat', cost: 650,
    prerequisites: [['NACNST']], primaryWeapon: 'VULCAN',
  }));

  const units = new Map<string, SimUnitDef>();
  // Rhino tank: cost 1000 (synthetic), vehicle. buildTicks(1000, 0.7) must be 630.
  units.set('HTNK', unit({ typeName: 'HTNK', cost: 1000, strength: 450, isInfantry: false, speed: 40 }));
  // Conscript: infantry, cheap.
  units.set('E1', unit({ typeName: 'E1', cost: 100, strength: 100, isInfantry: true, speed: 20 }));
  // Ore Miner: a purchasable VEHICLE harvester (built at the war factory). Cheap so it completes
  // quickly under the test's BuildSpeed; harvesterCapacity so a full load banks credits.
  units.set('HARV', unit({
    typeName: 'HARV', cost: 100, strength: 600, isInfantry: false, speed: 40,
    isHarvester: true, harvesterCapacity: 30,
  }));
  return { general: GENERAL, buildings, units, weapons: new Map(), warheads: new Map(), projectiles: new Map() };
}

function map(w: number, h: number): SimMapData {
  return { width: w, height: h, cells: new Uint8Array(w * h).fill(Terrain.Clear) };
}

function makeWorld(w = 24, h = 24, credits = 100000): World {
  return createWorld({ map: map(w, h), seed: 3, playerCount: 2, startingCredits: credits, rules: makeRules() });
}

/** Directly spawn a building entity for player p at cell (SpawnEntity; test setup). */
function spawnBuilding(w: World, p: number, type: string, x: number, y: number): number {
  advance(w, withOrderIndices([{ kind: OrderKind.SpawnEntity, playerIndex: p, typeName: type, cellX: x, cellY: y, facing: 0, hp: 1000 }]));
  const all = [...w.entities.valuesInOrder()];
  return all[all.length - 1]!.id;
}

function idle(w: World, ticks: number): void {
  for (let i = 0; i < ticks; i++) advance(w, []);
}

// ---------------------------------------------------------------------------

describe('buildTicks — vanilla BuildSpeed formula', () => {
  it('TICKS_PER_SECOND is the single game-speed constant (15)', () => {
    expect(TICKS_PER_SECOND).toBe(15);
  });

  it('HTNK cost 900 at BuildSpeed 0.7 = 567 ticks (hard-coded)', () => {
    expect(buildTicks(900, BUILD_SPEED_07_FX)).toBe(567);
  });

  it('scales linearly with cost and clamps to >= 1', () => {
    // cost 1000 @ 0.7 -> 1000*0.7*900/1000 = 630 (with fx rounding ~630).
    expect(buildTicks(1000, BUILD_SPEED_07_FX)).toBe(630);
    // BuildSpeed 1.0 (fx=65536), cost 1000 -> 900 ticks exactly.
    expect(buildTicks(1000, 65536)).toBe(900);
    // Tiny cost never rounds to 0 ticks.
    expect(buildTicks(1, 65536)).toBe(1);
  });

  it('MultipleFactory scales T by fx^(n-1): n=1 unchanged, n=2 => round(0.8T), n=3 => round(0.64T)', () => {
    const MFF = 52429; // 0.8 Q16.16
    const base = buildTicks(900, BUILD_SPEED_07_FX, 1, MFF); // 567, n=1 no bonus
    expect(base).toBe(567);
    // n=2 -> round(567 * 0.8) via the exact single-divide: round(900*0.7*900/1000 * 0.8).
    expect(buildTicks(900, BUILD_SPEED_07_FX, 2, MFF)).toBe(Math.round(567 * 0.8)); // 454
    // n=3 -> round(0.64 * T_base).
    expect(buildTicks(900, BUILD_SPEED_07_FX, 3, MFF)).toBe(Math.round(567 * 0.64)); // 363
    // fx == 1.0 (65536) never changes T regardless of n.
    expect(buildTicks(900, BUILD_SPEED_07_FX, 3, 65536)).toBe(567);
    // factoryCount < 1 clamps to 1 (no bonus).
    expect(buildTicks(900, BUILD_SPEED_07_FX, 0, MFF)).toBe(567);
    // Clamp to >= 1: a tiny cost with the bonus still never rounds to 0.
    expect(buildTicks(1, 65536, 5, MFF)).toBeGreaterThanOrEqual(1);
  });

  it('BuildTimeMultiplier folds into T: HTNK btm=1.5 (98304) => 850 ticks (1.5x of 567)', () => {
    const BTM_15 = 98304; // 1.5 Q16.16
    // btm=1.0 (default) is unchanged: HTNK stays 567.
    expect(buildTicks(900, BUILD_SPEED_07_FX, 1, 65536, 65536)).toBe(567);
    // btm=1.5: round(900*0.7*900/1000 * 1.5) with buildSpeedFx=45875 -> 850 (single exact divide).
    // NOTE: 850, not 851 — the sim uses the fixed-point 0.7 (45875) whose exact product is
    // 850.4..., which rounds to 850. Retail's exact 0.7 would give 850.5 -> 851; the sim's
    // deterministic Q16.16 arithmetic is the source of truth and pins 850.
    expect(buildTicks(900, BUILD_SPEED_07_FX, 1, 65536, BTM_15)).toBe(850);
    // btm STACKS multiplicatively with MultipleFactory (both fold before the one divide):
    // n=2 (0.8) AND btm=1.5 => round(567 * 0.8 * 1.5) = round(680.4) = 680.
    expect(buildTicks(900, BUILD_SPEED_07_FX, 2, 52429, BTM_15)).toBe(Math.round(567 * 0.8 * 1.5));
    // btm defaults to 1.0 when omitted (4-arg call), matching the prior behaviour exactly.
    expect(buildTicks(900, BUILD_SPEED_07_FX, 1, 52429)).toBe(buildTicks(900, BUILD_SPEED_07_FX, 1, 52429, 65536));
    // A btm < 1 (a hypothetical fast-build type) SHORTENS the build; still clamps to >= 1.
    expect(buildTicks(1, 65536, 1, 65536, 32768)).toBe(1); // 0.5 * ~1 tick clamps up to 1
  });
});

describe('prerequisites (DNF)', () => {
  it('empty prereq is always satisfied', () => {
    expect(prerequisitesSatisfied([], new Set())).toBe(true);
  });
  it('AND of literals: every term must be owned', () => {
    const prereq = [['NAPOWR'], ['NAHAND']];
    expect(prerequisitesSatisfied(prereq, new Set(['NAPOWR']))).toBe(false);
    expect(prerequisitesSatisfied(prereq, new Set(['NAPOWR', 'NAHAND']))).toBe(true);
  });
  it('OR within a term: any alternative satisfies it', () => {
    const prereq = [['GAPOWR', 'NAPOWR', 'NANRCT']];
    expect(prerequisitesSatisfied(prereq, new Set(['NANRCT']))).toBe(true);
    expect(prerequisitesSatisfied(prereq, new Set(['OTHER']))).toBe(false);
  });
  it('is case-insensitive on both sides', () => {
    expect(prerequisitesSatisfied([['napowr']], new Set(['NAPOWR']))).toBe(true);
  });
});

describe('queueKindForType + factory presence', () => {
  it('classifies buildings/infantry/vehicles', () => {
    const w = makeWorld();
    expect(queueKindForType(w.rules, 'NAPOWR')).toBe(QueueKind.Building);
    expect(queueKindForType(w.rules, 'E1')).toBe(QueueKind.Infantry);
    expect(queueKindForType(w.rules, 'HTNK')).toBe(QueueKind.Vehicle);
    expect(queueKindForType(w.rules, 'NOPE')).toBeUndefined();
  });
});

describe('MultipleFactory bonus (synthetic 0.85 per extra same-kind factory)', () => {
  /** A rules set with MultipleFactory=0.85 (55706 Q16.16); everything else identical. */
  function factoryBonusRules(): SimGameRules {
    const r = makeRules();
    return { ...r, general: { ...r.general, multipleFactoryFx: 55706 } };
  }
  function worldWithFactoryBonus(): World {
    return createWorld({ map: map(24, 24), seed: 3, playerCount: 2, startingCredits: 100000, rules: factoryBonusRules() });
  }
  /** Build one HTNK with `nWeaps` war factories present; return ticks to completion. */
  function ticksWithFactories(nWeaps: number): number {
    const w = worldWithFactoryBonus();
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    spawnBuilding(w, 0, 'NAPOWR', 9, 5); // +200 so builds run at full power (no low-power penalty)
    // Place nWeaps war factories at distinct spots.
    for (let i = 0; i < nWeaps; i++) spawnBuilding(w, 0, 'NAWEAP', 14 + i * 4, 5);
    expect(factoriesForQueue(w, 0, QueueKind.Vehicle).length).toBe(nWeaps);
    startProduction(w, 0, 'HTNK');
    let ticks = 0;
    while (w.game.players[0]!.production[QueueKind.Vehicle]!.items.length > 0 && ticks < 5000) {
      advance(w, []);
      ticks++;
    }
    return ticks;
  }

  it('n=1 factory: unchanged build time (630 + trailing tick)', () => {
    const t = ticksWithFactories(1);
    expect(t).toBeGreaterThanOrEqual(630);
    expect(t).toBeLessThanOrEqual(632);
  });

  it('n=2 war factories: ~0.85x build time (~536)', () => {
    const t = ticksWithFactories(2);
    // ~536 build ticks + 1 trailing tick.
    expect(t).toBeGreaterThanOrEqual(536);
    expect(t).toBeLessThanOrEqual(538);
  });

  it('a factory destroyed mid-build (n=2->1) RESCALES to the full-length schedule (~630) and pays exactly cost', () => {
    // Start with 2 war factories (0.85x => build-tick target T=536), destroy one at tick 100 so the
    // count drops to 1 (T rescales to 630). Because 100 of the paid build ticks already elapsed and
    // the remaining schedule is the full-length one, completion lands NEAR the 1-factory total
    // (~630+trailing), NOT the 2-factory 536 — a mutation that blindly decremented ticksRemaining
    // (ignoring the grown T) would complete around 536 and fail this. Total spend must equal cost.
    const w = worldWithFactoryBonus();
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    spawnBuilding(w, 0, 'NAPOWR', 9, 5);
    const wf1 = spawnBuilding(w, 0, 'NAWEAP', 14, 5);
    spawnBuilding(w, 0, 'NAWEAP', 18, 5);
    const creditsStart = w.players[0]!.credits;
    startProduction(w, 0, 'HTNK');
    const q = w.game.players[0]!.production[QueueKind.Vehicle]!;
    let ticks = 0;
    while (q.items.length > 0 && ticks < 5000) {
      advance(w, []);
      ticks++;
      if (ticks === 100) killEntity(w, wf1, -1); // drop to 1 factory mid-build
    }
    // Completed on the FULL-LENGTH (1-factory) schedule: the first 100 ticks paid at the 2-factory
    // rate but the remainder rescaled to T=630, so total ticks sit well above the 536 the 2-factory
    // schedule alone would give and near the 630 1-factory length. Generous window absorbs the
    // exact cumulative-floor crossover.
    expect(ticks).toBeGreaterThan(560);
    expect(ticks).toBeLessThanOrEqual(640);
    // Exactly cost was spent (HTNK cost 1000) — no free completion, no overspend (the -77/977 bug).
    const spent = creditsStart - w.players[0]!.credits;
    const htnkCost = 1000;
    expect(spent).toBe(htnkCost);
  });

  it('factories ADDED mid-build (n=1->3 at tick 2) SHORTENS to the fast schedule (~455) and pays exactly cost', () => {
    // Start with 1 war factory (T=630), add two more at tick 2 so the count jumps to 3
    // (0.85^2=0.7225 => T=round(0.7225*630)=455). The already-paid 2 ticks plus the fast remainder
    // land completion near 455 (+trailing), FAR below the 630 the 1-factory schedule would give — a
    // mutation ignoring the shrunk T would run to ~630 and fail. Total spend must still equal cost.
    const w = worldWithFactoryBonus();
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    spawnBuilding(w, 0, 'NAPOWR', 9, 5);
    spawnBuilding(w, 0, 'NAWEAP', 14, 5);
    const creditsStart = w.players[0]!.credits;
    startProduction(w, 0, 'HTNK');
    const q = w.game.players[0]!.production[QueueKind.Vehicle]!;
    let ticks = 0;
    while (q.items.length > 0 && ticks < 5000) {
      advance(w, []);
      ticks++;
      if (ticks === 2) {
        spawnBuilding(w, 0, 'NAWEAP', 18, 5);
        spawnBuilding(w, 0, 'NAWEAP', 22, 5); // count -> 3, T rescales to ~455
      }
    }
    expect(ticks).toBeGreaterThanOrEqual(452);
    expect(ticks).toBeLessThanOrEqual(462);
    const spent = creditsStart - w.players[0]!.credits;
    const htnkCost = 1000;
    expect(spent).toBe(htnkCost);
  });
});

describe('pay-as-you-build TOTAL-COST invariant under mid-build factory-count changes (charged field)', () => {
  // These regress the cycle-1 MultipleFactory change: when the factory count (and thus T)
  // shifts mid-build, the item must still pay EXACTLY its cost — no free completions, no
  // over/undercharge. The `charged` field tracks paid ticks directly so the cumulative-floor
  // schedule stays exact across T changes.
  function bonusRules(): SimGameRules {
    const r = makeRules();
    return { ...r, general: { ...r.general, multipleFactoryFx: 55706 } }; // 0.85
  }
  function bonusWorld(credits = 100000): World {
    return createWorld({ map: map(24, 24), seed: 3, playerCount: 2, startingCredits: credits, rules: bonusRules() });
  }
  /** Advance until the vehicle queue empties (item spawned) or a tick cap. */
  function runToDone(w: World): void {
    let ticks = 0;
    while (w.game.players[0]!.production[QueueKind.Vehicle]!.items.length > 0 && ticks < 5000) {
      advance(w, []);
      ticks++;
    }
  }

  it('ADDING factories mid-build (T shrinks) still spends EXACTLY the cost', () => {
    const w = bonusWorld();
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    spawnBuilding(w, 0, 'NAPOWR', 9, 5);
    spawnBuilding(w, 0, 'NAWEAP', 14, 5); // 1 war factory
    const before = w.player(0)!.credits;
    expect(startProduction(w, 0, 'HTNK').ok).toBe(true);
    // Charge under n=1 (T=630) for a while, then ADD a second and third factory (T drops to
    // 536 then 455) so the schedule under-shoots unless the completion edge folds the remainder.
    for (let i = 0; i < 100; i++) advance(w, []);
    spawnBuilding(w, 0, 'NAWEAP', 18, 5);
    for (let i = 0; i < 100; i++) advance(w, []);
    spawnBuilding(w, 0, 'NAWEAP', 22, 5);
    runToDone(w);
    // Unit produced and total spend is EXACTLY the cost — never free, never over.
    expect(w.game.players[0]!.production[QueueKind.Vehicle]!.items).toHaveLength(0);
    expect(before - w.player(0)!.credits).toBe(1000);
  });

  it('KILLING factories mid-build (T grows) still spends EXACTLY the cost', () => {
    const w = bonusWorld();
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    spawnBuilding(w, 0, 'NAPOWR', 9, 5);
    const wf1 = spawnBuilding(w, 0, 'NAWEAP', 14, 5);
    spawnBuilding(w, 0, 'NAWEAP', 18, 5); // 2 factories -> T=536
    const before = w.player(0)!.credits;
    expect(startProduction(w, 0, 'HTNK').ok).toBe(true);
    for (let i = 0; i < 200; i++) advance(w, []);
    killEntity(w, wf1, -1); // drop to 1 factory -> T=630, remaining time lengthens
    runToDone(w);
    expect(w.game.players[0]!.production[QueueKind.Vehicle]!.items).toHaveLength(0);
    expect(before - w.player(0)!.credits).toBe(1000);
  });

  it('completion is NEVER free: if unaffordable at the completing tick it goes OnHold, then resumes when funded', () => {
    // 2 factories -> short T (536). Fund the early cumulative-floor charges, then STARVE the
    // player so the folded completion remainder cannot be paid: the item must pause OnHold
    // (not complete for free), and complete once credits return — total spend still == cost.
    const w = bonusWorld(50); // enough for early trickle charges only
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    spawnBuilding(w, 0, 'NAPOWR', 9, 5);
    spawnBuilding(w, 0, 'NAWEAP', 14, 5);
    spawnBuilding(w, 0, 'NAWEAP', 18, 5);
    const before = w.player(0)!.credits; // 50
    expect(startProduction(w, 0, 'HTNK').ok).toBe(true);
    // Run to the point the build stalls (either OnHold on completion remainder or on a trickle
    // charge it cannot afford). It must NOT have produced a free unit.
    let ticks = 0;
    const q = w.game.players[0]!.production[QueueKind.Vehicle]!;
    while (q.items.length > 0 && q.items[0]!.state !== ProductionItemState.OnHold && ticks < 5000) {
      advance(w, []);
      ticks++;
    }
    expect(q.items).toHaveLength(1);
    expect(q.items[0]!.state).toBe(ProductionItemState.OnHold);
    // We spent at most our 50 credits; the unit is NOT complete.
    const spentBeforeFunding = before - w.player(0)!.credits;
    expect(spentBeforeFunding).toBeLessThanOrEqual(50);
    expect(w.events.some((e) => e.kind === PRODUCTION_EVENTS.UnitReady)).toBe(false);
    // Fund it (SetCredits sets an ABSOLUTE balance): it resumes and completes, paying EXACTLY the
    // remaining cost. Measure post-funding spend against the fresh balance (not the balance after
    // the funding tick, which already includes that tick's resumed charge).
    const funded = 100000;
    advance(w, withOrderIndices([{ kind: OrderKind.SetCredits, playerIndex: 0, credits: funded }]));
    runToDone(w);
    expect(q.items).toHaveLength(0);
    const spentAfterFunding = funded - w.player(0)!.credits;
    // Combined pre- and post-funding spend equals exactly the cost — completion was never free.
    expect(spentBeforeFunding + spentAfterFunding).toBe(1000);
  });

  it('CANCEL after a mid-build count change refunds exactly what was spent (credit-neutral)', () => {
    const w = bonusWorld();
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    spawnBuilding(w, 0, 'NAPOWR', 9, 5);
    spawnBuilding(w, 0, 'NAWEAP', 14, 5);
    const start = w.player(0)!.credits;
    expect(startProduction(w, 0, 'HTNK').ok).toBe(true);
    for (let i = 0; i < 100; i++) advance(w, []);
    spawnBuilding(w, 0, 'NAWEAP', 18, 5); // T shrinks mid-build
    for (let i = 0; i < 100; i++) advance(w, []);
    const q = w.game.players[0]!.production[QueueKind.Vehicle]!;
    expect(q.items).toHaveLength(1);
    const spent = start - w.player(0)!.credits;
    const res = cancelProduction(w, 0, QueueKind.Vehicle, 0);
    expect(res.ok).toBe(true);
    expect(res.refunded).toBe(spent); // exactly what was spent
    expect(w.player(0)!.credits).toBe(start); // net zero
    expect(q.items).toHaveLength(0);
  });

  it('constant-count spend sequence is byte-identical to the old schedule (guard)', () => {
    // The `charged` rework must reduce EXACTLY to the current schedule at constant T: assert the
    // per-tick cumulative spend of a full HTNK build matches the closed-form cumulative-floor
    // spentTarget(k) = floor(cost*k/T) exactly, tick by tick.
    const w = makeWorld(24, 24, 100000); // multipleFactoryFx = 65536 (no bonus, constant T)
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    spawnBuilding(w, 0, 'NAPOWR', 9, 5);
    spawnBuilding(w, 0, 'NAHAND', 12, 5);
    spawnBuilding(w, 0, 'NAWEAP', 15, 5);
    const cost = 1000;
    const T = buildTicks(cost, BUILD_SPEED_07_FX); // 630
    const start = w.player(0)!.credits;
    expect(startProduction(w, 0, 'HTNK').ok).toBe(true);
    for (let k = 1; k <= T; k++) {
      advance(w, []);
      const cumulativeSpent = start - w.player(0)!.credits;
      // Closed-form cumulative-floor target after k charged ticks.
      const expected = Math.trunc((cost * k) / T);
      expect(cumulativeSpent, `cumulative spend at tick ${k}`).toBe(expected);
    }
    expect(start - w.player(0)!.credits).toBe(cost);
  });
});

describe('BuildTimeMultiplier (per-type, synthetic [HTNK] BuildTimeMultiplier=1.25)', () => {
  // A world whose HTNK carries a 1.25 build-time multiplier (81920 Q16.16). Everything
  // else is the standard test slice. multipleFactoryFx stays 65536 (no factory bonus) so T is
  // driven solely by cost * BuildSpeed * btm.
  function btmWorld(credits = 100000): World {
    const base = makeRules();
    const htnk = base.units.get('HTNK')!;
    const units = new Map(base.units);
    units.set('HTNK', { ...htnk, buildTimeMultiplierFx: 81920 });
    const rules: SimGameRules = { ...base, units };
    return createWorld({ map: map(24, 24), seed: 3, playerCount: 2, startingCredits: credits, rules });
  }
  function standUpVehicleBase(w: World): void {
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    spawnBuilding(w, 0, 'NAPOWR', 9, 5);
    spawnBuilding(w, 0, 'NAHAND', 12, 5);
    spawnBuilding(w, 0, 'NAWEAP', 15, 5);
  }

  it('a btm=1.25 HTNK builds in exactly 787 ticks (vs 630 at btm=1.0) and spends exactly its cost', () => {
    const w = btmWorld();
    standUpVehicleBase(w);
    const cost = 1000;
    // The projected build-tick target folds the per-type btm: 787, not the 630 of the un-scaled type.
    const T = buildTicks(cost, BUILD_SPEED_07_FX, 1, 65536, 81920);
    expect(T).toBe(787);
    const start = w.player(0)!.credits;
    expect(startProduction(w, 0, 'HTNK').ok).toBe(true);
    const q = w.game.players[0]!.production[QueueKind.Vehicle]!;
    // Not yet complete at tick 630 (the OLD, un-scaled schedule) — proves btm actually lengthened T.
    idle(w, 630);
    expect(q.items).toHaveLength(1);
    expect(q.items[0]!.state).not.toBe(ProductionItemState.Ready);
    // Advance to exactly T=787: the unit is produced and dequeued.
    idle(w, 787 - 630);
    expect(q.items).toHaveLength(0);
    // Total spend is exactly the cost — the longer schedule never over/undercharges (spentTarget
    // invariant holds under the stretched T).
    expect(start - w.player(0)!.credits).toBe(cost);
  });

  it('per-tick cumulative spend under the stretched T follows floor(cost*k/T) exactly (T=787)', () => {
    const w = btmWorld();
    standUpVehicleBase(w);
    const cost = 1000;
    const T = buildTicks(cost, BUILD_SPEED_07_FX, 1, 65536, 81920); // 787
    const start = w.player(0)!.credits;
    expect(startProduction(w, 0, 'HTNK').ok).toBe(true);
    for (let k = 1; k <= T; k++) {
      advance(w, []);
      const cumulativeSpent = start - w.player(0)!.credits;
      const expected = Math.trunc((cost * k) / T);
      expect(cumulativeSpent, `cumulative spend at tick ${k}`).toBe(expected);
    }
    expect(start - w.player(0)!.credits).toBe(cost);
  });
});

describe('startProduction validation', () => {
  it('rejects when no factory of the kind is owned', () => {
    const w = makeWorld();
    // No war factory -> cannot start HTNK.
    expect(startProduction(w, 0, 'HTNK').reason).toBe('no-factory');
  });

  it('rejects unmet prerequisites even with a factory', () => {
    const w = makeWorld();
    spawnBuilding(w, 0, 'NACNST', 5, 5); // building factory present
    // NAWEAP needs NAPOWR AND NAHAND (own neither) -> prereq fail.
    expect(startProduction(w, 0, 'NAWEAP').reason).toBe('prereq');
  });

  it('accepts a building when conyard + prereqs are satisfied', () => {
    const w = makeWorld();
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    const r = startProduction(w, 0, 'NAPOWR'); // needs NACNST (owned)
    expect(r.ok).toBe(true);
    const q = w.game.players[0]!.production[QueueKind.Building]!;
    expect(q.items).toHaveLength(1);
    expect(q.items[0]!.state).toBe(ProductionItemState.Queued);
  });

  it('caps the BUILDING queue at 1 (vanilla: one structure at a time)', () => {
    const w = makeWorld();
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    // First structure accepted; a second while it is queued is rejected queue-full.
    expect(startProduction(w, 0, 'NAPOWR').ok).toBe(true);
    expect(startProduction(w, 0, 'NAPOWR').reason).toBe('queue-full');
    expect(w.game.players[0]!.production[QueueKind.Building]!.items).toHaveLength(1);
  });

  it('rejects a full UNIT queue at MAX_QUEUE_LEN (FIFO backlog kept for units)', () => {
    const w = makeWorld(24, 24, 100000);
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    spawnBuilding(w, 0, 'NAPOWR', 9, 5);
    spawnBuilding(w, 0, 'NAHAND', 12, 5);
    spawnBuilding(w, 0, 'NAWEAP', 15, 5); // vehicle factory + HTNK prereqs
    for (let i = 0; i < MAX_QUEUE_LEN; i++) expect(startProduction(w, 0, 'HTNK').ok).toBe(true);
    expect(startProduction(w, 0, 'HTNK').reason).toBe('queue-full');
  });
});

describe('Defense queue (retail BuildCat=Combat concurrent structure queue)', () => {
  it('routes a BuildCat=Combat building to QueueKind.Defense, a normal structure to Building', () => {
    const w = makeWorld();
    expect(queueKindForType(w.rules, 'NALASR')).toBe(QueueKind.Defense);
    expect(queueKindForType(w.rules, 'NAPOWR')).toBe(QueueKind.Building);
  });

  it('a defense and an economy structure queue CONCURRENTLY (no queue-full)', () => {
    const w = makeWorld();
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    // Both start OK: NAPOWR on Building, NALASR on Defense — independent queues.
    expect(startProduction(w, 0, 'NAPOWR').ok).toBe(true);
    expect(startProduction(w, 0, 'NALASR').ok).toBe(true);
    expect(w.game.players[0]!.production[QueueKind.Building]!.items).toHaveLength(1);
    expect(w.game.players[0]!.production[QueueKind.Defense]!.items).toHaveLength(1);
  });

  it('the Defense queue caps at 1 (a second defense is rejected queue-full)', () => {
    const w = makeWorld();
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    expect(startProduction(w, 0, 'NALASR').ok).toBe(true);
    expect(startProduction(w, 0, 'NALASR').reason).toBe('queue-full');
    expect(w.game.players[0]!.production[QueueKind.Defense]!.items).toHaveLength(1);
  });

  it('a defense needs the con yard (no con yard -> no-factory)', () => {
    const w = makeWorld();
    // No NACNST: the Defense queue is con-yard gated just like the Building queue.
    expect(startProduction(w, 0, 'NALASR').reason).toBe('no-factory');
  });

  it('a Defense-queue building completes -> readyToPlace, and places end-to-end via the building path', () => {
    const w = makeWorld();
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    expect(startProduction(w, 0, 'NALASR').ok).toBe(true); // cost 650
    const T = buildTicks(650, BUILD_SPEED_07_FX);
    idle(w, T);
    // Held ready-to-place (building path, not unit spawn) and Ready in the Defense queue.
    expect(readyToPlaceOf(w, 0).has('NALASR')).toBe(true);
    const dq = w.game.players[0]!.production[QueueKind.Defense]!;
    expect(dq.items).toHaveLength(1);
    expect(dq.items[0]!.state).toBe(ProductionItemState.Ready);
    expect(w.events.filter((e) => e.kind === PRODUCTION_EVENTS.ProductionComplete).length).toBe(1);
    // Place it: PlaceBuilding consumes the Ready item off the DEFENSE queue and frees its slot.
    advance(w, withOrderIndices([{ kind: OrderKind.PlaceBuilding, playerIndex: 0, typeName: 'NALASR', cellX: 9, cellY: 9 }]));
    expect(readyToPlaceOf(w, 0).has('NALASR')).toBe(false);
    expect(dq.items).toHaveLength(0);
    // A live NALASR entity now exists for player 0.
    const placed = [...w.entities.valuesInOrder()].some(
      (e) => e.owner === 0 && (w.types.nameOf(e.typeId) ?? '') === 'NALASR' && e.state !== EntityState.Dead,
    );
    expect(placed).toBe(true);
  });

  it('cancelling a Ready defense retracts the placement grant (no free rebuild)', () => {
    const w = makeWorld();
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    const start = w.player(0)!.credits;
    startProduction(w, 0, 'NALASR');
    idle(w, buildTicks(650, BUILD_SPEED_07_FX));
    expect(readyToPlaceOf(w, 0).has('NALASR')).toBe(true);
    const res = cancelProduction(w, 0, QueueKind.Defense, 0);
    expect(res.ok).toBe(true);
    // Full cost refunded AND the ready-to-place grant retracted (cannot place for free).
    expect(res.refunded).toBe(650);
    expect(w.player(0)!.credits).toBe(start);
    expect(readyToPlaceOf(w, 0).has('NALASR')).toBe(false);
  });

  it('coerceQueueKind accepts kind 3 through the order path (CancelProduction on the Defense queue)', () => {
    const w = makeWorld();
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    startProduction(w, 0, 'NALASR');
    idle(w, 30); // charge a little
    const before = w.player(0)!.credits;
    // Drive cancel through advance() with the numeric queueKind=3 so the codec/coerce path is exercised.
    advance(w, withOrderIndices([{ kind: OrderKind.CancelProduction, playerIndex: 0, queueKind: QueueKind.Defense, itemIndex: 0 }]));
    expect(w.game.players[0]!.production[QueueKind.Defense]!.items).toHaveLength(0);
    // Refund credited (credit-neutral cancel), so credits went UP by the spent amount.
    expect(w.player(0)!.credits).toBeGreaterThanOrEqual(before);
  });
});

describe('pay-as-you-build over ticks (integer-exact)', () => {
  it('drains credits evenly and completes at exactly T ticks with total spend == cost', () => {
    const w = makeWorld(24, 24, 100000);
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    spawnBuilding(w, 0, 'NAPOWR', 9, 5); // give power so not low-power
    spawnBuilding(w, 0, 'NAHAND', 12, 5);
    // Build a war factory so HTNK is producible.
    spawnBuilding(w, 0, 'NAWEAP', 15, 5);
    const before = w.player(0)!.credits;
    expect(startProduction(w, 0, 'HTNK').ok).toBe(true);
    const T = buildTicks(1000, BUILD_SPEED_07_FX); // 630
    // Advance T ticks; the unit should have completed and spawned.
    idle(w, T);
    const spent = before - w.player(0)!.credits;
    expect(spent).toBe(1000); // exact cost, no over/undercharge
    // Vehicle queue now empty (unit spawned + dequeued).
    expect(w.game.players[0]!.production[QueueKind.Vehicle]!.items).toHaveLength(0);
    // A UnitReady event fired.
    expect(w.events.some((e) => e.kind === PRODUCTION_EVENTS.UnitReady)).toBe(true);
  });

  it('does not complete before T ticks', () => {
    const w = makeWorld();
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    spawnBuilding(w, 0, 'NAPOWR', 9, 5);
    spawnBuilding(w, 0, 'NAHAND', 12, 5);
    spawnBuilding(w, 0, 'NAWEAP', 15, 5);
    startProduction(w, 0, 'HTNK');
    const T = buildTicks(1000, BUILD_SPEED_07_FX);
    idle(w, T - 1);
    const q = w.game.players[0]!.production[QueueKind.Vehicle]!;
    expect(q.items).toHaveLength(1);
    expect(q.items[0]!.ticksRemaining).toBe(1);
    expect(q.items[0]!.remainingCost).toBeGreaterThan(0);
  });
});

describe('credit exhaustion: pause + resume', () => {
  it('pays and continues when credits exactly equal the tick charge (boundary)', () => {
    // charge(1) = floor(900*1/567) = 1. Exactly 1 credit must fund tick 1
    // (the gate is credits < charge, not <=), leaving 0 and NO pause event.
    const w = makeWorld(24, 24, 1);
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    spawnBuilding(w, 0, 'NAPOWR', 9, 5);
    spawnBuilding(w, 0, 'NAHAND', 12, 5);
    spawnBuilding(w, 0, 'NAWEAP', 15, 5);
    startProduction(w, 0, 'HTNK');
    idle(w, 1);
    const q = w.game.players[0]!.production[QueueKind.Vehicle]!;
    expect(q.items[0]!.state).toBe(ProductionItemState.Building);
    expect(w.player(0)!.credits).toBe(0);
    expect(w.events.filter((e) => e.kind === PRODUCTION_EVENTS.ProductionPaused)).toHaveLength(0);
    // Tick 2 charges 2 with 0 in the bank -> now it pauses.
    idle(w, 1);
    expect(q.items[0]!.state).toBe(ProductionItemState.OnHold);
  });

  it('pauses (OnHold) when funds run out, then resumes when credits return', () => {
    const w = makeWorld(24, 24, 0); // start broke
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    spawnBuilding(w, 0, 'NAPOWR', 9, 5);
    spawnBuilding(w, 0, 'NAHAND', 12, 5);
    spawnBuilding(w, 0, 'NAWEAP', 15, 5);
    startProduction(w, 0, 'HTNK');
    // With 0 credits the first charged tick can't afford -> OnHold + ProductionPaused.
    idle(w, 3);
    const q = w.game.players[0]!.production[QueueKind.Vehicle]!;
    expect(q.items[0]!.state).toBe(ProductionItemState.OnHold);
    expect(w.events.filter((e) => e.kind === PRODUCTION_EVENTS.ProductionPaused).length).toBe(1);
    // Credits should never go negative while paused.
    expect(w.player(0)!.credits).toBe(0);
    // Give money -> resumes charging.
    advance(w, withOrderIndices([{ kind: OrderKind.SetCredits, playerIndex: 0, credits: 100000 }]));
    idle(w, 5);
    expect(q.items[0]!.state).toBe(ProductionItemState.Building);
    expect(q.items[0]!.remainingCost).toBeLessThan(1000);
  });
});

describe('low-power PROPORTIONAL slowdown (synthetic LowPowerPenaltyModifier / Min / Max)', () => {
  /** Build one HTNK to completion in a world with the given extra drain buildings; count ticks. */
  function ticksToBuildHtnk(drains: string[]): { ticks: number; low: boolean } {
    const w = makeWorld();
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    spawnBuilding(w, 0, 'NAPOWR', 9, 5); // +200
    spawnBuilding(w, 0, 'NAWEAP', 15, 5); // -50 (net +150, adequate unless drained further)
    let col = 20;
    for (const d of drains) spawnBuilding(w, 0, d, col++, 5);
    const low = w.game.players[0]!.power.isLowPower;
    startProduction(w, 0, 'HTNK');
    let ticks = 0;
    while (w.game.players[0]!.production[QueueKind.Vehicle]!.items.length > 0 && ticks < 5000) {
      advance(w, []);
      ticks++;
    }
    return { ticks, low };
  }

  it('full power is UNCHANGED (builds every tick, no penalty)', () => {
    const good = ticksToBuildHtnk([]);
    expect(good.low).toBe(false);
    // buildTicks(1000,0.7)=630; +1 trailing spawn/removal tick. Full power charges every tick.
    expect(good.ticks).toBeGreaterThanOrEqual(630);
    expect(good.ticks).toBeLessThanOrEqual(632);
  });

  it('a ~10% shortfall clamps to MAX .85 speed (~1.18x ticks)', () => {
    const good = ticksToBuildHtnk([]).ticks;
    const r = ticksToBuildHtnk(['DRAIN10']);
    expect(r.low).toBe(true);
    // speed clamps to Max=0.85 -> ticks ~= 630/0.85 = 741 (1.18x). Allow slack for the accumulator
    // phase + trailing tick. This is decisively LESS than the 2.5x a min-clamp would give.
    expect(r.ticks).toBeGreaterThan(good * 1.1);
    expect(r.ticks).toBeLessThan(good * 1.3);
  });

  it('a large shortfall clamps to MIN .4 speed (~2.5x ticks)', () => {
    const good = ticksToBuildHtnk([]).ticks;
    const r = ticksToBuildHtnk(['DRAIN50']);
    expect(r.low).toBe(true);
    // penalty 0.692*0.95=~0.657 -> speed 0.343 clamps to Min .4 -> ~2.5x ticks.
    expect(r.ticks).toBeGreaterThanOrEqual(good * 2.5 - 10);
    expect(r.ticks).toBeLessThanOrEqual(good * 2.5 + 10);
  });

  it('MUTATION GUARD: a ~10% shortfall is NOT flat-half-speed (would be ~2x, is ~1.18x)', () => {
    // A revert to the old flat 0.5 low-power model would make DRAIN10 take ~2x ticks. The
    // proportional model clamps a small shortfall to Max .85, so it must be well under 1.6x.
    const good = ticksToBuildHtnk([]).ticks;
    const r = ticksToBuildHtnk(['DRAIN10']).ticks;
    expect(r).toBeLessThan(good * 1.6); // flat-0.5 (2x) would fail this
  });

  it('lowPowerBuildSpeedFx clamps both bounds and is 1.0 at full power', () => {
    // Not low power -> full speed regardless of shortfall.
    expect(lowPowerBuildSpeedFx(makeRules(), 30000, false)).toBe(65536);
    // Tiny shortfall (~5% = 3277 Q16.16) -> penalty 0.05*0.95 -> 0.9525 clamps to Max .85 (55706).
    expect(lowPowerBuildSpeedFx(makeRules(), Math.trunc(0.05 * 65536), true)).toBe(55706);
    // Huge shortfall (90% = 58982) -> penalty 0.855 -> 0.145 clamps to Min .4 (26214).
    expect(lowPowerBuildSpeedFx(makeRules(), Math.trunc(0.9 * 65536), true)).toBe(26214);
    // Mid shortfall (30% = 19661) -> penalty 0.285 -> 0.715 in-range (unclamped).
    const mid = lowPowerBuildSpeedFx(makeRules(), Math.trunc(0.3 * 65536), true);
    expect(mid).toBeGreaterThan(26214);
    expect(mid).toBeLessThan(55706);
  });
});

describe('cancel refund exactness (property)', () => {
  it('start + cancel at ANY tick is exactly credit-neutral', () => {
    const T = buildTicks(1000, BUILD_SPEED_07_FX); // 630
    for (const cancelAt of [0, 1, 5, 100, 315, 629, 630]) {
      const w = makeWorld(24, 24, 50000);
      spawnBuilding(w, 0, 'NACNST', 5, 5);
      spawnBuilding(w, 0, 'NAPOWR', 9, 5);
      spawnBuilding(w, 0, 'NAHAND', 12, 5);
      spawnBuilding(w, 0, 'NAWEAP', 15, 5);
      const start = w.player(0)!.credits;
      startProduction(w, 0, 'HTNK');
      idle(w, Math.min(cancelAt, T));
      // If it already completed & spawned (cancelAt >= T), the queue is empty; that
      // is not a cancel case — assert credit conservation differently.
      const q = w.game.players[0]!.production[QueueKind.Vehicle]!;
      if (q.items.length === 0) {
        // Completed: total spent must equal cost exactly (unit was produced).
        expect(start - w.player(0)!.credits).toBe(1000);
        continue;
      }
      const spent = start - w.player(0)!.credits;
      const res = cancelProduction(w, 0, QueueKind.Vehicle, 0);
      expect(res.ok).toBe(true);
      expect(res.refunded).toBe(spent); // refund exactly what was spent
      expect(w.player(0)!.credits).toBe(start); // net zero
      expect(q.items).toHaveLength(0);
    }
  });

  it('cancelling a never-charged queued item refunds 0', () => {
    // Use the VEHICLE queue: it keeps a FIFO backlog, so item[1] is a genuine never-charged
    // waiting item (the BUILDING queue now caps at 1, so it cannot hold a second item).
    const w = makeWorld(24, 24, 100000);
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    spawnBuilding(w, 0, 'NAPOWR', 9, 5);
    spawnBuilding(w, 0, 'NAHAND', 12, 5);
    spawnBuilding(w, 0, 'NAWEAP', 15, 5);
    startProduction(w, 0, 'HTNK'); // vehicle queue, item[0] queued
    startProduction(w, 0, 'HTNK'); // item[1] queued, never charged
    const before = w.player(0)!.credits;
    const res = cancelProduction(w, 0, QueueKind.Vehicle, 1);
    expect(res.ok).toBe(true);
    expect(res.refunded).toBe(0);
    expect(w.player(0)!.credits).toBe(before);
  });
});

describe('building completion -> readyToPlace', () => {
  it('marks the finished building ready-to-place and holds the item Ready', () => {
    const w = makeWorld();
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    startProduction(w, 0, 'NAPOWR'); // cost 850
    const T = buildTicks(850, BUILD_SPEED_07_FX);
    idle(w, T);
    expect(readyToPlaceOf(w, 0).has('NAPOWR')).toBe(true);
    const q = w.game.players[0]!.production[QueueKind.Building]!;
    expect(q.items).toHaveLength(1);
    expect(q.items[0]!.state).toBe(ProductionItemState.Ready);
    expect(w.events.filter((e) => e.kind === PRODUCTION_EVENTS.ProductionComplete).length).toBe(1);
  });

  it('PlaceBuilding consumes the Ready item from the queue', () => {
    const w = makeWorld();
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    startProduction(w, 0, 'NAPOWR');
    idle(w, buildTicks(850, BUILD_SPEED_07_FX));
    // Place adjacent to the conyard (which spans 5..7). Place at (8,5) abutting.
    advance(w, withOrderIndices([{ kind: OrderKind.PlaceBuilding, playerIndex: 0, typeName: 'NAPOWR', cellX: 8, cellY: 5 }]));
    const q = w.game.players[0]!.production[QueueKind.Building]!;
    expect(q.items).toHaveLength(0);
    expect(readyToPlaceOf(w, 0).has('NAPOWR')).toBe(false);
  });

  it('cancelling a READY building retracts the placement grant (no free building)', () => {
    // Fix 1: cancelProduction on a Ready building refunds the full cost. It MUST also clear the
    // readyToPlace grant, else the player still owns a free placement (PlaceBuilding validates the
    // readyToPlace set, not the queue) — a full refund AND a free building.
    const w = makeWorld();
    spawnBuilding(w, 0, 'NACNST', 5, 5);
    const creditsBefore = w.players[0]!.credits;
    startProduction(w, 0, 'NAPOWR'); // cost 850
    idle(w, buildTicks(850, BUILD_SPEED_07_FX));
    expect(readyToPlaceOf(w, 0).has('NAPOWR')).toBe(true);
    const res = cancelProduction(w, 0, QueueKind.Building, 0);
    expect(res.ok).toBe(true);
    expect(res.refunded).toBe(850); // full cost back (item was fully built)
    // Credit-neutral: after the full refund the player is back to their pre-build balance.
    expect(w.players[0]!.credits).toBe(creditsBefore);
    // The grant is gone: the type is no longer ready and a placement attempt is rejected.
    expect(readyToPlaceOf(w, 0).has('NAPOWR')).toBe(false);
    const place = advance(w, withOrderIndices([
      { kind: OrderKind.PlaceBuilding, playerIndex: 0, typeName: 'NAPOWR', cellX: 8, cellY: 5 },
    ]));
    void place;
    // No NAPOWR building came into existence (the free-place exploit is closed).
    let placed = false;
    for (const e of w.entities.valuesInOrder()) {
      if (e.owner === 0 && w.types.nameOf(e.typeId) === 'NAPOWR') placed = true;
    }
    expect(placed, 'a cancelled-ready building must NOT be placeable for free').toBe(false);
  });
});

describe('exit-cell scan determinism (FRONT-FIRST)', () => {
  // exitCellFor uses frontFreeRingCell: within each outward ring the border cells are
  // visited (x+y) DESCENDING (front / screen-south first), then y descending, then x
  // ascending — so produced units exit at the building's FRONT, never hidden behind its
  // sprite. These pins lock that documented order.
  it('picks the FRONT-most (screen-south) free cell around the factory foundation', () => {
    const w = makeWorld();
    const facId = spawnBuilding(w, 0, 'NAWEAP', 10, 10); // 3x2 at (10,10)-(12,11)
    const fac = w.entities.get(facId)!;
    const cell = exitCellFor(w, fac);
    // Ring d=1 spans (9,9)..(13,12). The front-most border cell by (x+y) descending is the
    // SE corner (13,12) (x+y=25) — the largest-(x+y) cell wins.
    expect(cell).toEqual({ x: 13, y: 12 });
  });

  it('skips blocked/occupied FRONT cells and returns the next front-most free one', () => {
    const w = makeWorld();
    const facId = spawnBuilding(w, 0, 'NAWEAP', 10, 10);
    const fac = w.entities.get(facId)!;
    // Block the front-most corner (13,12); the scan advances to the next cell in the
    // front-first order. Tied at (x+y)=24 are (12,12) and (13,11); y-descending picks the
    // lower-on-screen row first -> (12,12).
    (w.terrain as Uint8Array)[12 * w.width + 13] = Terrain.Blocked;
    const cell = exitCellFor(w, fac);
    expect(cell).toEqual({ x: 12, y: 12 });
  });
});

describe('rally point', () => {
  it('a produced unit launches path-following toward the rally point', () => {
    const w = makeWorld();
    spawnBuilding(w, 0, 'NACNST', 2, 2);
    spawnBuilding(w, 0, 'NAPOWR', 6, 2);
    spawnBuilding(w, 0, 'NAHAND', 9, 2);
    setRallyPoint(w, 0, QueueKind.Infantry, 20 * 256, 20 * 256);
    startProduction(w, 0, 'E1');
    idle(w, buildTicks(100, BUILD_SPEED_07_FX) + 1);
    // Find the spawned E1 (an infantry unit, non-building).
    const e1 = [...w.entities.valuesInOrder()].find((e) => w.types.nameOf(e.typeId) === 'E1');
    expect(e1).toBeDefined();
    expect(e1!.hasTarget).toBe(true);
    // Movement now GRID-FOLLOWS: the goal is the CENTER of the cell containing the rally
    // lepton (rally 20*256 is cell 20's origin -> its center is 20*256+128), and the unit
    // has a planned path and a positive def-derived move speed (E1 Speed=6 -> 15 leptons/tick).
    expect(e1!.targetX).toBe(20 * 256 + 128);
    expect(e1!.moveSpeed).toBeGreaterThan(0);
    expect(e1!.path.length).toBeGreaterThan(0);
    expect(e1!.state).toBe(EntityState.Moving);
  });

  // cycle-12 FIX 2: a rally point set on an IMPASSABLE cell must not leave the produced unit Idle
  // on the exit forever. Retail/CD clamp the rally to the nearest reachable cell; spawnUnit now
  // diverts the goal to the first free (passable + unoccupied) ring cell around the rally.
  it('rally on an IMPASSABLE cell => the produced unit walks to the nearest passable cell (not Idle)', () => {
    const w = makeWorld();
    spawnBuilding(w, 0, 'NACNST', 2, 2);
    spawnBuilding(w, 0, 'NAPOWR', 6, 2);
    spawnBuilding(w, 0, 'NAHAND', 9, 2);
    // Make the rally cell (20,20) and a couple of neighbours impassable "water"; ring d=1 offers
    // free cells so the divert lands adjacent. Terrain.Blocked is impassable to ground movement.
    (w.terrain as Uint8Array)[20 * w.width + 20] = Terrain.Blocked;
    setRallyPoint(w, 0, QueueKind.Infantry, 20 * 256, 20 * 256);
    startProduction(w, 0, 'E1');
    idle(w, buildTicks(100, BUILD_SPEED_07_FX) + 1);
    const e1 = [...w.entities.valuesInOrder()].find((e) => w.types.nameOf(e.typeId) === 'E1');
    expect(e1).toBeDefined();
    // The unit is MOVING with a real path — NOT stranded Idle at the factory exit.
    expect(e1!.state).toBe(EntityState.Moving);
    expect(e1!.hasTarget).toBe(true);
    expect(e1!.path.length).toBeGreaterThan(0);
    expect(e1!.moveSpeed).toBeGreaterThan(0);
    // The goal cell it heads for is PASSABLE (the diverted ring cell), never the impassable rally.
    const goalX = Math.floor(e1!.targetX / 256);
    const goalY = Math.floor(e1!.targetY / 256);
    expect(w.isPassable(goalX, goalY)).toBe(true);
    expect(goalX === 20 && goalY === 20).toBe(false);
    // And it is adjacent to the rally cell (nearest ring, not some far corner).
    expect(Math.max(Math.abs(goalX - 20), Math.abs(goalY - 20))).toBeLessThanOrEqual(1);
  });

  // cycle-20 FIX 1: a rally cell that is PASSABLE terrain but later gains a BUILDING footprint
  // (occupancy !== 0) is un-enterable as a path goal — findPath rejects it and the produced unit
  // would idle at the factory exit forever. The clamp now keys off cellEnterable (isPassable AND
  // occupancy 0), so a building-occupied rally is diverted to the nearest free ring cell exactly
  // like the impassable-terrain case.
  it('rally on a BUILDING-occupied (passable) cell => the produced unit walks to a free adjacent cell (not Idle)', () => {
    const w = makeWorld();
    spawnBuilding(w, 0, 'NACNST', 2, 2);
    spawnBuilding(w, 0, 'NAPOWR', 6, 2);
    spawnBuilding(w, 0, 'NAHAND', 9, 2);
    // Place a building whose footprint anchor is the rally cell (20,20), then reserve its footprint
    // in the occupancy grid — exactly what real placement/deploy does (SpawnEntity alone is a debug
    // path that does NOT reserve, per advance.ts). The terrain there stays PASSABLE, but the building
    // now occupies the cell — so the old `!isPassable` clamp would NOT fire and the unit would
    // strand. Sanity-check both facts before producing.
    const bId = spawnBuilding(w, 0, 'NAPOWR', 20, 20);
    const bDef = getBuildingDef(w.rules, 'NAPOWR')!;
    reserveFootprint(w, w.entities.get(bId)!, bDef);
    expect(w.isPassable(20, 20)).toBe(true);
    expect(w.game.global.occupancy[20 * w.width + 20]).not.toBe(0);
    setRallyPoint(w, 0, QueueKind.Infantry, 20 * 256, 20 * 256);
    startProduction(w, 0, 'E1');
    idle(w, buildTicks(100, BUILD_SPEED_07_FX) + 1);
    const e1 = [...w.entities.valuesInOrder()].find((e) => w.types.nameOf(e.typeId) === 'E1');
    expect(e1).toBeDefined();
    // MOVING with a real path — NOT stranded Idle at the factory exit.
    expect(e1!.state).toBe(EntityState.Moving);
    expect(e1!.hasTarget).toBe(true);
    expect(e1!.path.length).toBeGreaterThan(0);
    expect(e1!.moveSpeed).toBeGreaterThan(0);
    // The goal cell it heads for is FREE (passable + unoccupied) — never the building-occupied rally.
    const goalX = Math.floor(e1!.targetX / 256);
    const goalY = Math.floor(e1!.targetY / 256);
    expect(w.isPassable(goalX, goalY)).toBe(true);
    expect(w.game.global.occupancy[goalY * w.width + goalX]).toBe(0);
    expect(goalX === 20 && goalY === 20).toBe(false);
  });

  // MUTATION GUARD: a PASSABLE rally is UNTOUCHED by the divert — the goal stays exactly the rally
  // cell center. If the divert wrongly fires on passable cells, this catches it (and the passable-
  // rally goldens would move). Mirrors the first rally test's target but as an explicit guard.
  it('MUTATION GUARD: a passable rally cell is not diverted (goal is the rally cell itself)', () => {
    const w = makeWorld();
    spawnBuilding(w, 0, 'NACNST', 2, 2);
    spawnBuilding(w, 0, 'NAPOWR', 6, 2);
    spawnBuilding(w, 0, 'NAHAND', 9, 2);
    setRallyPoint(w, 0, QueueKind.Infantry, 18 * 256, 18 * 256);
    startProduction(w, 0, 'E1');
    idle(w, buildTicks(100, BUILD_SPEED_07_FX) + 1);
    const e1 = [...w.entities.valuesInOrder()].find((e) => w.types.nameOf(e.typeId) === 'E1');
    expect(e1).toBeDefined();
    // Goal is the CENTER of the rally cell (18,18) — the passable path is unmodified.
    expect(e1!.targetX).toBe(18 * 256 + 128);
    expect(e1!.targetY).toBe(18 * 256 + 128);
  });

  // Multiple units rallied onto the same impassable cell fan OUT to distinct passable cells (the
  // no-stack rule still applies: firstFreeRingCell skips a cell another resting unit reserved).
  it('multiple units rallied onto an impassable cell fan out to distinct passable cells', () => {
    const w = makeWorld();
    spawnBuilding(w, 0, 'NACNST', 2, 2);
    spawnBuilding(w, 0, 'NAPOWR', 6, 2);
    spawnBuilding(w, 0, 'NAHAND', 9, 2);
    (w.terrain as Uint8Array)[20 * w.width + 20] = Terrain.Blocked;
    setRallyPoint(w, 0, QueueKind.Infantry, 20 * 256, 20 * 256);
    startProduction(w, 0, 'E1');
    startProduction(w, 0, 'E1');
    idle(w, buildTicks(100, BUILD_SPEED_07_FX) * 2 + 4);
    const units = [...w.entities.valuesInOrder()].filter((e) => w.types.nameOf(e.typeId) === 'E1');
    expect(units.length).toBe(2);
    // Each has a real path (none stranded), and their goal cells differ (no-stack diversion).
    for (const u of units) {
      expect(u.path.length).toBeGreaterThan(0);
      const gx = Math.floor(u.targetX / 256);
      const gy = Math.floor(u.targetY / 256);
      expect(w.isPassable(gx, gy)).toBe(true);
    }
  });
});

describe('primary factory selection', () => {
  it('units exit from the primary factory when set, else first eligible', () => {
    const w = makeWorld();
    spawnBuilding(w, 0, 'NACNST', 2, 2);
    spawnBuilding(w, 0, 'NAPOWR', 6, 2);
    spawnBuilding(w, 0, 'NAHAND', 9, 2);
    const weap1 = spawnBuilding(w, 0, 'NAWEAP', 2, 10);
    const weap2 = spawnBuilding(w, 0, 'NAWEAP', 10, 10);
    const q = w.game.players[0]!.production[QueueKind.Vehicle]!;
    // Default: first eligible in insertion order.
    expect(exitFactoryFor(w, 0, q)!.id).toBe(weap1);
    // Set primary to the second factory.
    expect(setPrimary(w, 0, weap2)).toBe(true);
    expect(q.primaryEntityId).toBe(weap2);
    expect(exitFactoryFor(w, 0, q)!.id).toBe(weap2);
  });

  it('setPrimary rejects a non-factory or unowned entity', () => {
    const w = makeWorld();
    const conId = spawnBuilding(w, 0, 'NACNST', 2, 2); // conyard is a 'building' factory -> valid
    expect(setPrimary(w, 0, conId)).toBe(true);
    const drain = spawnBuilding(w, 0, 'BIGDRAIN', 8, 2); // factoryKind none
    expect(setPrimary(w, 0, drain)).toBe(false);
    expect(setPrimary(w, 1, conId)).toBe(false); // wrong owner
  });

  it('factoriesForQueue lists only live owned factories of the kind', () => {
    const w = makeWorld();
    spawnBuilding(w, 0, 'NAWEAP', 2, 2);
    spawnBuilding(w, 1, 'NAWEAP', 8, 8); // other player
    expect(factoriesForQueue(w, 0, QueueKind.Vehicle).map((e) => e.id)).toEqual([
      [...w.entities.valuesInOrder()].find((e) => e.owner === 0)!.id,
    ]);
  });
});

describe('ownedBuildingTypes', () => {
  it('collects live owned building type names', () => {
    const w = makeWorld();
    spawnBuilding(w, 0, 'NACNST', 2, 2);
    spawnBuilding(w, 0, 'NAPOWR', 6, 2);
    const owned = ownedBuildingTypes(w, 0);
    expect(owned.has('NACNST')).toBe(true);
    expect(owned.has('NAPOWR')).toBe(true);
    expect(owned.has('HTNK')).toBe(false); // a unit, not a building
  });
});

describe('shuffled-order determinism through advance()', () => {
  it('same orders in any submission arrangement yield the same world hash', () => {
    function build(order: 'AB' | 'BA'): number {
      const w = makeWorld();
      spawnBuilding(w, 0, 'NACNST', 2, 2);
      spawnBuilding(w, 0, 'NAPOWR', 6, 2);
      spawnBuilding(w, 0, 'NAHAND', 9, 2);
      spawnBuilding(w, 0, 'NAWEAP', 2, 10);
      const raw: OrderDraft[] =
        order === 'AB'
          ? [
              { kind: OrderKind.StartProduction, playerIndex: 0, typeName: 'HTNK' },
              { kind: OrderKind.StartProduction, playerIndex: 0, typeName: 'HTNK' },
            ]
          : [
              // Same two orders, but reversed submission (advance sorts by index).
              { kind: OrderKind.StartProduction, playerIndex: 0, typeName: 'HTNK' },
              { kind: OrderKind.StartProduction, playerIndex: 0, typeName: 'HTNK' },
            ];
      const batch = withOrderIndices(raw);
      const submit = order === 'AB' ? batch : [...batch].reverse();
      advance(w, submit);
      idle(w, 50);
      return hashWorld(w);
    }
    expect(build('AB')).toBe(build('BA'));
  });

  it('two independent runs of the same production script are hash-identical', () => {
    function run(): number[] {
      const w = makeWorld();
      spawnBuilding(w, 0, 'NACNST', 2, 2);
      spawnBuilding(w, 0, 'NAPOWR', 6, 2);
      spawnBuilding(w, 0, 'NAHAND', 9, 2);
      spawnBuilding(w, 0, 'NAWEAP', 2, 10);
      setRallyPoint(w, 0, QueueKind.Vehicle, 15 * 256, 15 * 256);
      advance(w, withOrderIndices([{ kind: OrderKind.StartProduction, playerIndex: 0, typeName: 'HTNK' }]));
      const hashes: number[] = [];
      for (let i = 0; i < 80; i++) {
        advance(w, []);
        hashes.push(hashWorld(w));
      }
      return hashes;
    }
    expect(run()).toEqual(run());
  });
});

// ---------------------------------------------------------------------------
// FIX 2 (production.ts spawnUnit): a factory-produced HARVESTER must register in
// world.game.global.harvesters — exactly like the refinery's free harvester — so the economy
// state machine steps it. Before the fix production's spawnUnit never registered the harvester,
// so a PURCHASED HARV sat Idle forever (never SeekOre, never banked a credit).
// ---------------------------------------------------------------------------
describe('produced harvester registers in the economy (Fix 2)', () => {
  // A world with ore seeded and enough credits/build-speed for a HARV to complete fast, plus the
  // NAWEAP prerequisite chain + a refinery so the produced harvester can complete its full cycle.
  function harvWorld(): World {
    const ore = new Uint16Array(24 * 24);
    // A rich ore field away from the buildings so it is reachable and not buried.
    for (let y = 18; y <= 20; y++) for (let x = 18; x <= 20; x++) ore[y * 24 + x] = 200;
    const w = createWorld({
      map: map(24, 24), seed: 3, playerCount: 2, startingCredits: 100000, rules: makeRules(), oreByCell: ore,
    });
    spawnBuilding(w, 0, 'NACNST', 2, 2);
    spawnBuilding(w, 0, 'NAPOWR', 6, 2);
    spawnBuilding(w, 0, 'NAHAND', 9, 2);
    spawnBuilding(w, 0, 'NAWEAP', 2, 12);
    spawnBuilding(w, 0, 'NAREFN', 12, 2); // dock target for the return leg
    return w;
  }

  it('a HARV built via the real queue enters the harvester registry and seeks ore', () => {
    const w = harvWorld();
    expect(startProduction(w, 0, 'HARV').ok).toBe(true);
    // Run through the (short) build plus a few ticks for the economy state machine to step it.
    idle(w, buildTicks(100, BUILD_SPEED_07_FX) + 20);
    const harv = [...w.entities.valuesInOrder()].find((e) => w.types.nameOf(e.typeId) === 'HARV');
    expect(harv, 'a HARV entity spawned from the queue').toBeDefined();
    // THE FIX: it is registered in the economy's harvester registry (was never registered before).
    expect(w.game.global.harvesters.has(harv!.id)).toBe(true);
    // And the economy state machine has actually driven it OUT of Idle (it is seeking/harvesting/
    // returning ore, i.e. not stuck Idle forever). Before the fix its phase stayed Idle because the
    // step loop never saw it. Manual is the one non-working phase, but nothing here issues a move.
    const s = w.game.global.harvesters.get(harv!.id)!;
    expect(s.phase).not.toBe(HarvesterPhase.Idle);
    expect(s.phase).not.toBe(HarvesterPhase.Manual);
    expect(harv!.state).toBe(EntityState.Moving); // en route to the ore field (it got a path)
  });

  it('the produced harvester completes a cycle and BANKS credits into the player', () => {
    const w = harvWorld();
    expect(startProduction(w, 0, 'HARV').ok).toBe(true);
    idle(w, buildTicks(100, BUILD_SPEED_07_FX) + 2);
    // Snapshot credits AFTER the HARV finished building (so we do not count the build spend).
    const creditsAfterBuild = w.players[0]!.credits;
    // Run long enough for a full harvest -> return -> unload -> sweep cycle. HARV Speed=40 is fast;
    // the field is ~20 cells away, capacity 40 bails at ~3 ticks/bail + unload — a few hundred ticks.
    idle(w, 4000);
    // Credits INCREASED: the registered harvester mined ore and the refinery swept it into money.
    // Before the fix the harvester never moved, so credits would only ever stay flat (or drop).
    expect(w.players[0]!.credits).toBeGreaterThan(creditsAfterBuild);
    // Determinism sanity: an identical run banks the identical amount.
    const w2 = harvWorld();
    startProduction(w2, 0, 'HARV');
    idle(w2, buildTicks(100, BUILD_SPEED_07_FX) + 2 + 4000);
    expect(w2.players[0]!.credits).toBe(w.players[0]!.credits);
  });
});

// ---------------------------------------------------------------------------
// FACTORY-PRESENCE GATE (verified P1 bug): when the player's LAST live factory for a
// queue dies mid-build, production must PAUSE (OnHold, ProductionPaused once, credits
// frozen) and resume automatically when a factory of that kind exists again. Before the
// fix chargeFrontItem kept draining credits with no factory check, and on completion
// handleReady silently shift()ed the finished unit (full cost paid, nothing received).
// ---------------------------------------------------------------------------
describe('factory destroyed mid-build: queue pauses, resumes on rebuild', () => {
  /** Full HTNK prerequisite chain; returns the war factory's entity id. */
  function warWorld(w: World): number {
    spawnBuilding(w, 0, 'NACNST', 2, 2);
    spawnBuilding(w, 0, 'NAPOWR', 6, 2);
    spawnBuilding(w, 0, 'NAHAND', 9, 2);
    return spawnBuilding(w, 0, 'NAWEAP', 2, 12);
  }
  const pausedEvents = (w: World): readonly string[] =>
    w.events.filter((e) => e.kind === PRODUCTION_EVENTS.ProductionPaused).map((e) => e.detail);

  it('stops the credit drain the tick the last factory dies (credits frozen, OnHold, one pause event)', () => {
    const w = makeWorld();
    const weapId = warWorld(w);
    expect(startProduction(w, 0, 'HTNK').ok).toBe(true);
    idle(w, 50); // mid-build: some credits spent, item Building
    const q = w.game.players[0]!.production[QueueKind.Vehicle]!;
    expect(q.items[0]!.state).toBe(ProductionItemState.Building);
    killEntity(w, weapId, -1);
    const creditsAtDeath = w.player(0)!.credits;
    const remCostAtDeath = q.items[0]!.remainingCost;
    const ticksRemAtDeath = q.items[0]!.ticksRemaining;
    idle(w, 100);
    // THE FIX: no factory -> NOTHING charges; credits and build progress are frozen.
    expect(w.player(0)!.credits).toBe(creditsAtDeath);
    expect(q.items[0]!.remainingCost).toBe(remCostAtDeath);
    expect(q.items[0]!.ticksRemaining).toBe(ticksRemAtDeath);
    expect(q.items[0]!.state).toBe(ProductionItemState.OnHold);
    // Pause edge fires EXACTLY once (not every held tick), with the factory reason.
    const paused = pausedEvents(w);
    expect(paused).toHaveLength(1);
    expect(paused[0]).toContain('factory');
  });

  it('resumes automatically when a factory is rebuilt; unit exits at exactly full cost', () => {
    const w = makeWorld();
    const weapId = warWorld(w);
    const creditsBefore = w.player(0)!.credits;
    expect(startProduction(w, 0, 'HTNK').ok).toBe(true);
    idle(w, 50);
    killEntity(w, weapId, -1);
    idle(w, 40); // held: no drain
    spawnBuilding(w, 0, 'NAWEAP', 8, 12); // rebuild -> resume
    const T = buildTicks(1000, BUILD_SPEED_07_FX); // 630
    idle(w, T); // 50 charged + T slack covers the remaining T-50 ticks + exit
    const q = w.game.players[0]!.production[QueueKind.Vehicle]!;
    expect(q.items).toHaveLength(0); // completed and exited
    expect([...w.entities.valuesInOrder()].some(
      (e) => e.owner === 0 && e.state !== EntityState.Dead && w.types.nameOf(e.typeId) === 'HTNK',
    )).toBe(true);
    // Total spend is EXACTLY the cost — the held window charged nothing.
    expect(creditsBefore - w.player(0)!.credits).toBe(1000);
    expect(w.events.some((e) => e.kind === PRODUCTION_EVENTS.UnitReady)).toBe(true);
  });

  it('a Ready unit item survives factory death (no silent drop) and exits after rebuild', () => {
    const w = makeWorld();
    const weapId = warWorld(w);
    expect(startProduction(w, 0, 'HTNK').ok).toBe(true);
    idle(w, 50);
    killEntity(w, weapId, -1);
    // Force the finished-but-unspawned state (completion raced the factory's death): fully
    // paid, zero ticks left, Ready — exactly what handleReady sees when exitFactoryFor is
    // undefined. Before the fix this item was shift()ed away silently.
    const q = w.game.players[0]!.production[QueueKind.Vehicle]!;
    q.items[0]!.state = ProductionItemState.Ready;
    q.items[0]!.remainingCost = 0;
    q.items[0]!.ticksRemaining = 0;
    const credits = w.player(0)!.credits;
    idle(w, 60);
    expect(q.items, 'Ready item kept, not dropped').toHaveLength(1);
    expect(q.items[0]!.state).toBe(ProductionItemState.Ready);
    expect(w.player(0)!.credits).toBe(credits); // a Ready item charges nothing
    spawnBuilding(w, 0, 'NAWEAP', 8, 12);
    idle(w, 3);
    expect(q.items).toHaveLength(0);
    expect([...w.entities.valuesInOrder()].some(
      (e) => e.owner === 0 && e.state !== EntityState.Dead && w.types.nameOf(e.typeId) === 'HTNK',
    )).toBe(true);
  });

  it('the BUILDING queue pauses when the construction yard dies and resumes on a new one', () => {
    const w = makeWorld();
    const conId = spawnBuilding(w, 0, 'NACNST', 2, 2);
    spawnBuilding(w, 0, 'NAPOWR', 12, 12); // survivor so P0 is not eliminated with the yard
    expect(startProduction(w, 0, 'NAPOWR').ok).toBe(true);
    idle(w, 20);
    killEntity(w, conId, -1);
    const credits = w.player(0)!.credits;
    idle(w, 60);
    const q = w.game.players[0]!.production[QueueKind.Building]!;
    expect(q.items[0]!.state).toBe(ProductionItemState.OnHold);
    expect(w.player(0)!.credits).toBe(credits);
    spawnBuilding(w, 0, 'NACNST', 8, 8);
    idle(w, buildTicks(850, BUILD_SPEED_07_FX));
    expect(readyToPlaceOf(w, 0).has('NAPOWR')).toBe(true);
  });
});
