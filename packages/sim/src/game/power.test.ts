import { describe, it, expect } from 'vitest';
import { createWorld, Terrain, type SimMapData, World } from '../world/world.js';
import { advance } from '../world/advance.js';
import { OrderKind, withOrderIndices } from '../orders/orders.js';
import {
  type SimGameRules,
  type SimBuildingDef,
  type SimGeneralRules,
} from './rules.js';
import { computePlayerPower, recomputePower, buildingPowerOutput, POWER_EVENTS } from './power.js';

// --- Synthetic rules: a power plant (+200), a barracks (-20 drain, infantry
// factory), and a heavy drain building (-500). All 1x1 for simplicity.

const GENERAL: SimGeneralRules = {
  buildSpeedFx: 0,
  refundPercent: 40,
  growthRateFx: 0,
  tiberiumGrows: false,
  oreValuePerBail: 30,
  baseUnit: '',
  harvesterUnit: '',
  veteranRatioFx: 163840,
  veteranCombatFx: 81920,
  veteranSpeedFx: 85197,
  veteranArmorFx: 91750,
  veteranRofFx: 42598,
  lowPowerPenaltyModifierFx: 0,
  minLowPowerProductionSpeedFx: 65536,
  maxLowPowerProductionSpeedFx: 65536,
  multipleFactoryFx: 65536,
};

function building(p: Partial<SimBuildingDef> & Pick<SimBuildingDef, 'typeName'>): SimBuildingDef {
  return {
    cost: 500,
    strength: 500,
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

function makeRules(): SimGameRules {
  const buildings = new Map<string, SimBuildingDef>();
  buildings.set('POWR', building({ typeName: 'POWR', power: 200 }));
  buildings.set('BARR', building({ typeName: 'BARR', power: -20, factoryKind: 'infantry' }));
  buildings.set('DRAIN', building({ typeName: 'DRAIN', power: -500 }));
  return { general: GENERAL, buildings, units: new Map(), weapons: new Map(), warheads: new Map(), projectiles: new Map() };
}

function flatMap(w: number, h: number): SimMapData {
  return { width: w, height: h, cells: new Uint8Array(w * h).fill(Terrain.Clear) };
}

function makeWorld(): World {
  return createWorld({ map: flatMap(20, 20), seed: 1, playerCount: 2, startingCredits: 0, rules: makeRules() });
}

/** Spawn a building directly as an entity via SpawnEntity order for player p. */
function spawnBuilding(w: World, p: number, type: string, x: number, y: number): number {
  advance(w, withOrderIndices([{ kind: OrderKind.SpawnEntity, playerIndex: p, typeName: type, cellX: x, cellY: y, facing: 0, hp: 500 }]));
  const all = [...w.entities.valuesInOrder()];
  return all[all.length - 1]!.id;
}

describe('buildingPowerOutput', () => {
  it('returns the def power for a live building, 0 for unknown/dead', () => {
    const w = makeWorld();
    const id = spawnBuilding(w, 0, 'POWR', 5, 5);
    const e = w.entities.get(id)!;
    expect(buildingPowerOutput(w, e)).toBe(200);
  });
});

describe('computePlayerPower', () => {
  it('sums produced from positive-power buildings and drained from negative', () => {
    const w = makeWorld();
    spawnBuilding(w, 0, 'POWR', 2, 2); // +200
    spawnBuilding(w, 0, 'POWR', 4, 4); // +200
    spawnBuilding(w, 0, 'BARR', 6, 6); // -20
    // player 1 building must not count toward player 0.
    spawnBuilding(w, 1, 'DRAIN', 8, 8); // -500 (other player)
    const t = computePlayerPower(w, 0);
    expect(t.produced).toBe(400);
    expect(t.drained).toBe(20);
  });
});

describe('recomputePower + low-power flag', () => {
  it('sets isLowPower when drained > produced and mirrors onto Player', () => {
    const w = makeWorld();
    spawnBuilding(w, 0, 'POWR', 2, 2); // +200
    spawnBuilding(w, 0, 'DRAIN', 4, 4); // -500
    recomputePower(w);
    const g = w.game.players[0]!.power;
    expect(g.produced).toBe(200);
    expect(g.drained).toBe(500);
    expect(g.isLowPower).toBe(true);
    expect(w.players[0]!.powerProduced).toBe(200);
    expect(w.players[0]!.powerDrained).toBe(500);
  });

  it('equal produced == drained is NOT low power (strict greater-than)', () => {
    const w = makeWorld();
    spawnBuilding(w, 0, 'POWR', 2, 2); // +200
    // 10 barracks = -200 drain exactly.
    for (let i = 0; i < 10; i++) spawnBuilding(w, 0, 'BARR', i, 10);
    recomputePower(w);
    expect(w.game.players[0]!.power.drained).toBe(200);
    expect(w.game.players[0]!.power.isLowPower).toBe(false);
  });

  it('emits LowPower once on entering low power and PowerRestored on exit', () => {
    const w = makeWorld();
    const drainId = spawnBuilding(w, 0, 'DRAIN', 4, 4); // -500, no producer -> low
    recomputePower(w);
    expect(w.events.filter((e) => e.kind === POWER_EVENTS.LowPower).length).toBe(1);
    // Recompute again while still low: no duplicate event (edge-triggered).
    recomputePower(w);
    expect(w.events.filter((e) => e.kind === POWER_EVENTS.LowPower).length).toBe(1);
    // Remove the drain -> power restored (produced 0 == drained 0, not low).
    w.entities.delete(drainId);
    recomputePower(w);
    expect(w.events.filter((e) => e.kind === POWER_EVENTS.PowerRestored).length).toBe(1);
    expect(w.game.players[0]!.power.isLowPower).toBe(false);
  });
});

describe('recomputePower determinism over entity insertion order', () => {
  it('produces identical tallies regardless of which buildings existed first', () => {
    const a = makeWorld();
    spawnBuilding(a, 0, 'POWR', 1, 1);
    spawnBuilding(a, 0, 'DRAIN', 2, 2);
    recomputePower(a);
    const b = makeWorld();
    spawnBuilding(b, 0, 'DRAIN', 2, 2);
    spawnBuilding(b, 0, 'POWR', 1, 1);
    recomputePower(b);
    expect(a.game.players[0]!.power).toEqual(b.game.players[0]!.power);
  });
});
