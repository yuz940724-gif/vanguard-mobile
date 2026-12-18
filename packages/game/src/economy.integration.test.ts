import { describe, it, expect } from 'vitest';
import {
  createWorld,
  advance,
  hashWorld,
  Terrain,
  OrderKind,
  withOrderIndices,
  QueueKind,
  ECONOMY_EVENTS,
  PRODUCTION_EVENTS,
  CONSTRUCTION_EVENTS,
  markReadyToPlace,
  getUnitDef,
  buildingDefOfEntity,
  type World,
  type Entity,
  type SimMapData,
} from '@vanguard/sim';
import { buildFixtureRules, HARV_CAPACITY, ORE_VALUE_PER_BAIL } from './fixture.js';

// CROSS-SYSTEM CAUSAL CHAIN (offline, real-slice values via the fixture builder):
//   MCV deploy -> place NAPOWR -> place NAREFN (free harvester) -> queue HTNK in
//   NAWEAP -> harvester funds it -> HTNK spawns.
// This exercises construction + power + production + economy together on a synthetic
// map, asserting each causal step actually happened. Values mirror retail rulesmd
// (see fixture.ts; the RA2_DIR-gated tests validate the real projection).
//
// This test package imports @vanguard/sim from dist — run `npx tsc -b` before vitest.

const MAP_W = 40;
const MAP_H = 40;

function flatMap(): SimMapData {
  return { width: MAP_W, height: MAP_H, cells: new Uint8Array(MAP_W * MAP_H).fill(Terrain.Clear) };
}

/** A big ore patch near the base so the free harvester can fund a tank offline. */
function oreGrid(): Uint16Array {
  const g = new Uint16Array(MAP_W * MAP_H);
  // A block of ore-bearing cells north-west of the base; plenty of bails.
  for (let y = 3; y < 9; y++) {
    for (let x = 3; x < 9; x++) g[y * MAP_W + x] = 60;
  }
  return g;
}

function findByType(world: World, typeName: string): Entity[] {
  return [...world.entities.valuesInOrder()].filter((e) => world.types.nameOf(e.typeId) === typeName);
}

/** Advance `n` ticks with no orders. */
function idle(world: World, n: number): void {
  for (let i = 0; i < n; i++) advance(world, []);
}

/** Build the scenario world with the real-slice fixture. Fast BuildSpeed for a short test. */
function makeScenario(buildSpeedFx = 4096): World {
  // buildSpeedFx small -> HTNK builds fast so the harvester can fund it within the test
  // horizon (the exact value is not under test here; funding causality is).
  const rules = buildFixtureRules({ buildSpeedFx });
  return createWorld({
    map: flatMap(),
    seed: 20260702,
    playerCount: 1,
    startingCredits: 0,
    rules,
    oreByCell: oreGrid(),
  });
}

describe('economy cross-system integration (real-slice fixture, offline)', () => {
  it('MCV deploy -> NAPOWR -> NAREFN (free HARV) -> queue HTNK -> harvester funds it -> HTNK spawns', () => {
    const world = makeScenario();

    // 1. Spawn + deploy the MCV into a Con Yard near the ore.
    advance(world, withOrderIndices([
      { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'SMCV', cellX: 16, cellY: 16, facing: 0, hp: 1000 },
    ]));
    const mcv = findByType(world, 'SMCV')[0]!;
    advance(world, withOrderIndices([
      { kind: OrderKind.DeployEntity, playerIndex: 0, entityId: mcv.id },
    ]));
    const conYards = findByType(world, 'NACNST');
    expect(conYards).toHaveLength(1);
    const cy = conYards[0]!;

    // 2. Place a power plant (NAPOWR) adjacent so power is positive (production not
    //    throttled). Directly ready+place; anchor to the right of the 4x4 con yard.
    markReadyToPlace(world, 0, 'NAPOWR');
    const powrAnchorX = cy.cellX + 4; // touches the con yard on its right edge
    advance(world, withOrderIndices([
      { kind: OrderKind.PlaceBuilding, playerIndex: 0, typeName: 'NAPOWR', cellX: powrAnchorX, cellY: cy.cellY },
    ]));
    expect(findByType(world, 'NAPOWR')).toHaveLength(1);

    // 3. Place the War Factory (NAWEAP) so HTNK has a vehicle factory to exit from. Placed BEFORE
    //    the refinery so no free harvester is wandering yet — the footprint-unit check (a unit may
    //    not be buried under a new building) would otherwise reject placing onto the free HARV once
    //    it has driven onto this cell en route to the ore field.
    markReadyToPlace(world, 0, 'NAWEAP');
    advance(world, withOrderIndices([
      { kind: OrderKind.PlaceBuilding, playerIndex: 0, typeName: 'NAWEAP', cellX: powrAnchorX, cellY: cy.cellY + 3 },
    ]));
    expect(findByType(world, 'NAWEAP')).toHaveLength(1);

    // 4. Place the refinery (NAREFN). Placement fires the FreeUnit=HARV hook.
    markReadyToPlace(world, 0, 'NAREFN');
    const refnAnchorX = cy.cellX;
    const refnAnchorY = cy.cellY + 4; // below the con yard
    advance(world, withOrderIndices([
      { kind: OrderKind.PlaceBuilding, playerIndex: 0, typeName: 'NAREFN', cellX: refnAnchorX, cellY: refnAnchorY },
    ]));
    const refineries = findByType(world, 'NAREFN');
    expect(refineries).toHaveLength(1);
    // FREE HARVESTER: exactly one HARV spawned by the refinery placement hook, with a
    // registered harvester state so it auto-harvests.
    const harvs = findByType(world, 'HARV');
    expect(harvs).toHaveLength(1);
    const harv = harvs[0]!;
    expect(getUnitDef(world.rules, 'HARV')!.isHarvester).toBe(true);
    expect(world.game.global.harvesters.has(harv.id)).toBe(true);
    expect(buildingDefOfEntity(world, refineries[0]!)!.freeUnit).toBe('HARV');

    // 5. Queue an HTNK. Player has 0 credits, so it will PAUSE for funds until the
    //    harvester delivers ore — proving the economy funds production.
    advance(world, withOrderIndices([
      { kind: OrderKind.StartProduction, playerIndex: 0, typeName: 'HTNK' },
    ]));
    const q = world.game.players[0]!.production[QueueKind.Vehicle]!;
    expect(q.items).toHaveLength(1);
    expect(world.events.some((e) => e.kind === PRODUCTION_EVENTS.ProductionStarted)).toBe(true);

    // 6. Run the sim. The harvester auto-seeks the ore patch, harvests a load, returns,
    //    unloads -> credits rise -> the paused HTNK build charges and completes -> a
    //    HTNK unit spawns at the War Factory exit.
    let htnkSpawned = false;
    let firstCredit = -1;
    for (let t = 0; t < 6000 && !htnkSpawned; t++) {
      advance(world, []);
      if (firstCredit < 0 && world.players[0]!.credits > 0) firstCredit = t;
      htnkSpawned = findByType(world, 'HTNK').length > 0;
    }

    // ---- Assert the full causal chain ----
    // (a) The harvester delivered ore -> credits became positive at some point.
    expect(firstCredit).toBeGreaterThanOrEqual(0);
    expect(world.events.some((e) => e.kind === ECONOMY_EVENTS.CreditsChanged)).toBe(true);
    expect(world.events.some((e) => e.kind === ECONOMY_EVENTS.HarvesterFull)).toBe(true);
    // (b) The refinery emitted its construction-complete + the HTNK build ran.
    expect(world.events.some((e) => e.kind === CONSTRUCTION_EVENTS.ConstructionComplete)).toBe(true);
    // (c) The HTNK actually SPAWNED (production funded by harvested credits).
    expect(htnkSpawned).toBe(true);
    const tank = findByType(world, 'HTNK')[0]!;
    expect(tank.owner).toBe(0);
    expect(world.events.some((e) => e.kind === PRODUCTION_EVENTS.UnitReady)).toBe(true);
    // (d) The vehicle queue is empty again (the item completed and spawned).
    expect(world.game.players[0]!.production[QueueKind.Vehicle]!.items).toHaveLength(0);
  });

  it('is fully deterministic: two runs of the whole chain produce identical final hashes', () => {
    const runChain = (): number => {
      const world = makeScenario();
      // Reproduce the exact order script deterministically, then idle to completion.
      advance(world, withOrderIndices([
        { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'SMCV', cellX: 16, cellY: 16, facing: 0, hp: 1000 },
      ]));
      const mcv = findByType(world, 'SMCV')[0]!;
      advance(world, withOrderIndices([{ kind: OrderKind.DeployEntity, playerIndex: 0, entityId: mcv.id }]));
      const cy = findByType(world, 'NACNST')[0]!;
      markReadyToPlace(world, 0, 'NAPOWR');
      advance(world, withOrderIndices([{ kind: OrderKind.PlaceBuilding, playerIndex: 0, typeName: 'NAPOWR', cellX: cy.cellX + 4, cellY: cy.cellY }]));
      markReadyToPlace(world, 0, 'NAREFN');
      advance(world, withOrderIndices([{ kind: OrderKind.PlaceBuilding, playerIndex: 0, typeName: 'NAREFN', cellX: cy.cellX, cellY: cy.cellY + 4 }]));
      markReadyToPlace(world, 0, 'NAWEAP');
      advance(world, withOrderIndices([{ kind: OrderKind.PlaceBuilding, playerIndex: 0, typeName: 'NAWEAP', cellX: cy.cellX + 4, cellY: cy.cellY + 3 }]));
      advance(world, withOrderIndices([{ kind: OrderKind.StartProduction, playerIndex: 0, typeName: 'HTNK' }]));
      // Fixed horizon so both runs advance identically.
      idle(world, 1500);
      return hashWorld(world);
    };
    expect(runChain()).toBe(runChain());
  });

  it('banks exactly value*bails per harvester load (offline, no growth interference)', () => {
    // Growth disabled + a single isolated ore cell with more than one load: the first
    // unloaded load must bank exactly HARV_CAPACITY * ORE_VALUE_PER_BAIL credits.
    const rules = buildFixtureRules({ tiberiumGrows: false });
    const ore = new Uint16Array(MAP_W * MAP_H);
    ore[6 * MAP_W + 6] = 200; // one rich cell
    const world = createWorld({
      map: flatMap(), seed: 7, playerCount: 1, startingCredits: 0, rules, oreByCell: ore,
    });
    // Deploy base + place refinery to get the free harvester + storage capacity.
    advance(world, withOrderIndices([{ kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'SMCV', cellX: 16, cellY: 16, facing: 0, hp: 1000 }]));
    const mcv = findByType(world, 'SMCV')[0]!;
    advance(world, withOrderIndices([{ kind: OrderKind.DeployEntity, playerIndex: 0, entityId: mcv.id }]));
    const cy = findByType(world, 'NACNST')[0]!;
    markReadyToPlace(world, 0, 'NAPOWR');
    advance(world, withOrderIndices([{ kind: OrderKind.PlaceBuilding, playerIndex: 0, typeName: 'NAPOWR', cellX: cy.cellX + 4, cellY: cy.cellY }]));
    markReadyToPlace(world, 0, 'NAREFN');
    advance(world, withOrderIndices([{ kind: OrderKind.PlaceBuilding, playerIndex: 0, typeName: 'NAREFN', cellX: cy.cellX, cellY: cy.cellY + 4 }]));
    const harv = findByType(world, 'HARV')[0]!;
    // Direct the harvester to the rich cell (deterministic target).
    advance(world, withOrderIndices([{ kind: OrderKind.Harvest, playerIndex: 0, entityId: harv.id, cellX: 6, cellY: 6 }]));

    // Run until the first full load has been unloaded (credits stop at exactly one load
    // for a while as the harvester heads back out).
    let banked = -1;
    for (let t = 0; t < 4000; t++) {
      advance(world, []);
      const c = world.players[0]!.credits;
      if (c >= HARV_CAPACITY * ORE_VALUE_PER_BAIL) { banked = c; break; }
    }
    expect(banked).toBe(HARV_CAPACITY * ORE_VALUE_PER_BAIL);
    expect(world.events.some((e) => e.kind === ECONOMY_EVENTS.SilosNeeded)).toBe(false);
  });
});
