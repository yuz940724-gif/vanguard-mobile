import { describe, it, expect } from 'vitest';
import { World, createWorld, Terrain, EntityState, type SimMapData, type Entity } from '../world/world.js';
import { advance } from '../world/advance.js';
import { hashWorld } from '../world/hashWorld.js';
import { OrderKind, withOrderIndices, sortOrders, type Order, type OrderDraft } from '../orders/orders.js';
import {
  type SimGameRules,
  type SimBuildingDef,
  type SimUnitDef,
  type SimGeneralRules,
} from './rules.js';
import { HarvesterPhase } from './state.js';
import {
  economySystem,
  harvesterStateOf,
  harvestOrder,
  overrideHarvesterWithMove,
  nearestOreCell,
  nearestRefinery,
  oreGrowthPeriodTicks,
  spawnFreeUnit,
  ECONOMY_EVENTS,
  HARVEST_TICKS_PER_BAIL,
} from './economy.js';
import { getBuildingDef } from './rules.js';
import { reserveFootprint, buildingDefOfEntity, markReadyToPlace } from './construction.js';
import { TICKS_PER_SECOND } from './production.js';

// ============================================================================
// SYNTHETIC FIXTURE — plain-data rules with SYNTHETIC self-consistent slice values
// (deliberately NOT the retail numbers; the real projection is verified by the
// RA2_DIR-gated packages/game toSimRules.integration.test.ts):
//   NAREFN: cost 2600, strength 1000, power -60, storage 240, 4x3, isRefinery,
//           FreeUnit=HARV.
//   HARV:   harvesterCapacity 30 (Storage=30), matching the game fixture. (A pinned
//           cap of 48 briefly papered over a strand-parking co-occupancy bug: small
//           caps drained the dock-queue scenario's ore field mid-run and strandees
//           stacked on the dock cell. parkStranded now sidesteps shared cells, so the
//           real synthetic cap is used and the scenario doubles as its regression test.)
//   ore Value=30 -> oreValuePerBail 30 (full 30-bail load = 900 credits).
//   GrowthRate=4 minutes, TiberiumGrows=yes.
// Values are inlined constants (no game install needed).
// ============================================================================

const ORE_VALUE = 30;
const HARV_CAP = 30;
const REFINERY_STORAGE = 240;
const GROWTH_RATE_MIN_FX = 4 * 65536; // GrowthRate=4 minutes in Q16.16

function general(over: Partial<SimGeneralRules> = {}): SimGeneralRules {
  return {
    buildSpeedFx: 0,
    refundPercent: 40,
    growthRateFx: GROWTH_RATE_MIN_FX,
    tiberiumGrows: true,
    oreValuePerBail: ORE_VALUE,
    baseUnit: 'SMCV',
    harvesterUnit: 'HARV',
    veteranRatioFx: 163840,
    veteranCombatFx: 81920,
    veteranSpeedFx: 85197,
    veteranArmorFx: 91750,
    veteranRofFx: 42598,
    lowPowerPenaltyModifierFx: 0,
    minLowPowerProductionSpeedFx: 65536,
    maxLowPowerProductionSpeedFx: 65536,
    multipleFactoryFx: 65536,
    ...over,
  };
}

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
    cost: 100,
    strength: 100,
    speed: 6,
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

/** Build the economy rules slice: refinery (+free harvester) and the harvester unit. */
function makeRules(over: Partial<SimGeneralRules> = {}): SimGameRules {
  const buildings = new Map<string, SimBuildingDef>();
  // A base anchor (Construction Yard) so placement-path tests satisfy adjacency.
  buildings.set('NACNST', building({
    typeName: 'NACNST',
    foundation: { w: 4, h: 4 },
    factoryKind: 'building',
    isConYard: true,
    isBaseNormal: true,
    adjacentRange: 8,
  }));
  buildings.set('NAREFN', building({
    typeName: 'NAREFN',
    cost: 2600,
    strength: 1000,
    power: -60,
    storage: REFINERY_STORAGE,
    foundation: { w: 4, h: 3 },
    buildCat: 'Resource',
    isRefinery: true,
    freeUnit: 'HARV',
    adjacentRange: 8,
  }));
  const units = new Map<string, SimUnitDef>();
  units.set('HARV', unit({ typeName: 'HARV', cost: 1750, strength: 600, speed: 6, isHarvester: true, harvesterCapacity: HARV_CAP }));
  return { general: general(over), buildings, units, weapons: new Map(), warheads: new Map(), projectiles: new Map() };
}

function flatMap(w: number, h: number): SimMapData {
  return { width: w, height: h, cells: new Uint8Array(w * h).fill(Terrain.Clear) };
}

/** A world with the economy rules, N players, given map, optional ore grid. */
function makeWorld(opts: {
  w?: number;
  h?: number;
  players?: number;
  ore?: Uint16Array;
  rules?: SimGameRules;
} = {}): World {
  const w = opts.w ?? 24;
  const h = opts.h ?? 24;
  return createWorld({
    map: flatMap(w, h),
    seed: 1234,
    playerCount: opts.players ?? 1,
    startingCredits: 0,
    rules: opts.rules ?? makeRules(),
    ...(opts.ore !== undefined ? { oreByCell: opts.ore } : {}),
  });
}

/** Directly spawn an entity (test helper) via a SpawnEntity order; returns it. */
function spawn(world: World, playerIndex: number, typeName: string, cellX: number, cellY: number, hp = 600): Entity {
  advance(world, withOrderIndices([
    { kind: OrderKind.SpawnEntity, playerIndex, typeName, cellX, cellY, facing: 0, hp },
  ]));
  const all = [...world.entities.valuesInOrder()];
  return all[all.length - 1]!;
}

/**
 * Spawn a refinery building directly at a TOP-LEFT anchor and reserve its footprint,
 * bypassing production/placement validation (adjacency is construction.ts's concern and
 * is tested there; these economy tests only need the refinery to EXIST and occupy the
 * grid). Returns the building entity. Does NOT auto-spawn the free harvester — callers
 * that want it call spawnFreeUnit explicitly, mirroring the placement hook.
 */
function placeRefinery(world: World, playerIndex: number, cellX: number, cellY: number): Entity {
  const e = spawn(world, playerIndex, 'NAREFN', cellX, cellY, 1000);
  const def = getBuildingDef(world.rules, 'NAREFN')!;
  reserveFootprint(world, e, def);
  return e;
}

/** Set a single ore cell to a bail count in a fresh ore grid. */
function oreGrid(w: number, h: number, cells: { x: number; y: number; bails: number }[]): Uint16Array {
  const g = new Uint16Array(w * h);
  for (const c of cells) g[c.y * w + c.x] = c.bails;
  return g;
}

describe('ore economy: nearest-target selection', () => {
  it('picks the nearest ore cell, tie-broken by (dist, y, x) ascending', () => {
    const w = 10, h = 10;
    // Two cells equidistant from (5,5): (5,3) [dist 4] and (3,5) [dist 4] and (7,5) [dist 4].
    // Row-major scan retains the first (lowest y, then x): (5,3).
    const ore = oreGrid(w, h, [
      { x: 5, y: 3, bails: 10 },
      { x: 3, y: 5, bails: 10 },
      { x: 7, y: 5, bails: 10 },
    ]);
    const world = makeWorld({ w, h, ore });
    const near = nearestOreCell(world, 5, 5);
    expect(near).toEqual({ x: 5, y: 3 });
  });

  it('honors a directed cell when it still bears ore', () => {
    const w = 10, h = 10;
    const ore = oreGrid(w, h, [
      { x: 1, y: 1, bails: 10 }, // globally nearest to (2,2)
      { x: 8, y: 8, bails: 10 }, // directed, far away
    ]);
    const world = makeWorld({ w, h, ore });
    expect(nearestOreCell(world, 2, 2)).toEqual({ x: 1, y: 1 });
    expect(nearestOreCell(world, 2, 2, 8, 8)).toEqual({ x: 8, y: 8 });
    // Directed cell with no ore falls back to nearest.
    expect(nearestOreCell(world, 2, 2, 9, 9)).toEqual({ x: 1, y: 1 });
  });

  it('returns undefined when no cell bears ore', () => {
    const world = makeWorld({ w: 8, h: 8 });
    expect(nearestOreCell(world, 0, 0)).toBeUndefined();
  });

  it('picks the nearest friendly refinery, tie-broken by ascending entity id', () => {
    const world = makeWorld({ w: 40, h: 40 });
    // Two refineries equidistant from a harvester; lowest-id wins.
    const r1 = placeRefinery(world, 0, 4, 4); // dock cell = bottom-left = (4, 6)
    const r2 = placeRefinery(world, 0, 4, 20);
    // Harvester sits exactly between the two dock cells vertically.
    // r1 dock (4,6), r2 dock (4,22); midpoint y = 14.
    const h = spawn(world, 0, 'HARV', 4, 14);
    const near = nearestRefinery(world, 0, h.cellX, h.cellY);
    // (4,14) is distance 8 from (4,6) and 8 from (4,22): tie -> lowest id (r1).
    expect(near!.id).toBe(r1.id);
    expect(near!.id).toBeLessThan(r2.id);
  });
});

describe('ore economy: growth period', () => {
  it('derives the regrowth period from GrowthRate minutes (4 min -> 3600 ticks)', () => {
    expect(oreGrowthPeriodTicks(GROWTH_RATE_MIN_FX)).toBe(4 * 60 * TICKS_PER_SECOND);
    expect(oreGrowthPeriodTicks(0)).toBe(1); // clamped to >= 1
  });

  it('primes the world ore-growth timer to a full period (no growth on tick 0)', () => {
    // The World constructor mirrors oreGrowthPeriodTicks to prime the timer; guard the
    // two against drift by asserting the initial timer equals the computed period.
    const world = makeWorld();
    expect(world.game.global.oreGrowthTimer).toBe(oreGrowthPeriodTicks(GROWTH_RATE_MIN_FX));
    // With growth disabled the timer stays 0 (guarded pass never mutates ore).
    const noGrow = makeWorld({ rules: makeRules({ tiberiumGrows: false }) });
    expect(noGrow.game.global.oreGrowthTimer).toBe(0);
  });
});

describe('ore economy: free harvester on refinery placement', () => {
  it('spawns a free HARV adjacent to a placed NAREFN and registers its harvester state', () => {
    const world = makeWorld({ w: 24, h: 24 });
    const before = [...world.entities.valuesInOrder()].length;
    const refinery = placeRefinery(world, 0, 6, 6);
    // The placement path (advance applyPlace) spawns the free unit; here we placed via
    // the direct helper, so call the hook explicitly to mirror the same behavior.
    const freeId = spawnFreeUnit(world, 0, refinery);
    expect(freeId).toBeGreaterThanOrEqual(0);
    const free = world.entities.get(freeId)!;
    expect(buildingDefOfEntity(world, refinery)!.freeUnit).toBe('HARV');
    expect(world.types.nameOf(free.typeId)).toBe('HARV');
    expect(world.game.global.harvesters.has(freeId)).toBe(true);
    expect([...world.entities.valuesInOrder()].length).toBe(before + 2); // refinery + harvester
  });

  it('places the free harvester automatically through the PlaceBuilding order path', () => {
    const world = makeWorld({ w: 24, h: 24 });
    // Seed a base anchor (Con Yard) so the refinery placement satisfies adjacency.
    const cy = spawn(world, 0, 'NACNST', 6, 6);
    reserveFootprint(world, cy, getBuildingDef(world.rules, 'NACNST')!);
    markReadyToPlace(world, 0, 'NAREFN');
    advance(world, withOrderIndices([
      { kind: OrderKind.PlaceBuilding, playerIndex: 0, typeName: 'NAREFN', cellX: 11, cellY: 6 },
    ]));
    const harvs = [...world.entities.valuesInOrder()].filter((e) => world.types.nameOf(e.typeId) === 'HARV');
    expect(harvs).toHaveLength(1);
    expect(world.game.global.harvesters.has(harvs[0]!.id)).toBe(true);
  });
});

describe('ore economy: full harvest -> unload cycle (exact credits, exact ticks)', () => {
  it('a harvester fills, returns, unloads, and banks exactly value*bails', () => {
    const w = 24, h = 24;
    // A single large ore patch cell next to where the harvester starts. Give it more
    // bails than the harvester can carry so a full load is drawn.
    const oreX = 10, oreY = 6;
    const ore = oreGrid(w, h, [{ x: oreX, y: oreY, bails: 200 }]);
    const world = makeWorld({ w, h, ore });

    // Refinery whose dock cell (bottom-left) is close, and a harvester ON the ore cell
    // already (so seek completes immediately) to make tick accounting exact.
    placeRefinery(world, 0, 6, 6); // dock cell (6, 8)
    const harv = spawn(world, 0, 'HARV', oreX, oreY);
    // Register + force it to start harvesting in place.
    const s = harvesterStateOf(world, harv.id);
    s.phase = HarvesterPhase.Harvesting;
    s.timer = HARVEST_TICKS_PER_BAIL;
    s.oreCellX = oreX;
    s.oreCellY = oreY;

    // Run enough ticks to fill (40 bails * (HARVEST_TICKS_PER_BAIL+? )), travel, dock,
    // and unload the whole load. We bound generously and assert on the END STATE.
    let filled = false;
    let banked = -1;
    const cap = HARV_CAP;
    for (let t = 0; t < 4000; t++) {
      advance(world, []);
      const hs = world.game.global.harvesters.get(harv.id);
      if (hs && hs.cargo >= cap) filled = true;
      // Once the harvester has unloaded everything AND is back seeking, credits settle.
      if (filled && world.players[0]!.credits > 0 && (hs === undefined || hs.cargo === 0)) {
        banked = world.players[0]!.credits;
        // Give it a few more ticks then confirm it doesn't exceed one full load's worth
        // before it starts a second load.
        break;
      }
    }
    expect(filled).toBe(true);
    // A full 40-bail load is worth 40*25 = 1000 credits; the storage cap (200 bails)
    // is far above one 40-bail load, so the whole first load banks exactly.
    expect(banked).toBe(cap * ORE_VALUE);
    // The ore cell was drawn down by at least one full load (it may have started a
    // second trip by the time credits settled, so allow >= one load consumed).
    expect(world.game.global.oreByCell[oreY * w + oreX]).toBeLessThanOrEqual(200 - cap);
  });

  it('emits HarvesterFull and OreDepleted events at the right moments', () => {
    const w = 20, h = 20;
    const oreX = 8, oreY = 8;
    // Exactly a full load available so the cell depletes exactly as the harvester fills.
    const ore = oreGrid(w, h, [{ x: oreX, y: oreY, bails: HARV_CAP }]);
    const world = makeWorld({ w, h, ore });
    placeRefinery(world, 0, 4, 4);
    const harv = spawn(world, 0, 'HARV', oreX, oreY);
    const s = harvesterStateOf(world, harv.id);
    s.phase = HarvesterPhase.Harvesting;
    s.timer = HARVEST_TICKS_PER_BAIL;
    s.oreCellX = oreX;
    s.oreCellY = oreY;

    for (let t = 0; t < 500; t++) advance(world, []);
    const kinds = world.events.map((e) => e.kind);
    expect(kinds).toContain(ECONOMY_EVENTS.HarvesterFull);
    expect(kinds).toContain(ECONOMY_EVENTS.OreDepleted);
    expect(kinds).toContain(ECONOMY_EVENTS.CreditsChanged);
    // The depleted cell is at 0.
    expect(world.game.global.oreByCell[oreY * w + oreX]).toBe(0);
  });
});

describe('ore economy: refinery PIN persists across loads (cycle-7 FIX 3)', () => {
  // A harvester PINNED to a specific refinery (right-click a refinery) must dock THERE on EVERY
  // load, not just the first. The bug: unloading completion cleared s.refineryId=-1 while leaving
  // pinnedRefinery=1, so the next beginReturn ran refineryPinAlive(-1) (false), dropped the pin,
  // and docked at the NEAREST refinery from the second cycle on.
  //
  // Geometry: ore next to a NEAR refinery, plus a FAR refinery the harvester is pinned to. With a
  // dropped pin the harvester would dock at NEAR (auto-nearest); with the pin it always docks FAR.

  /** Run the sim until the harvester is Unloading (occupies a dock), returning its refineryId. */
  function refineryOfNextUnload(world: World, harvId: number, maxTicks = 6000): number {
    for (let t = 0; t < maxTicks; t++) {
      advance(world, []);
      const hs = world.game.global.harvesters.get(harvId);
      if (hs && hs.phase === HarvesterPhase.Unloading) return hs.refineryId;
    }
    return -2; // never reached a dock (test bound too low / deadlock)
  }

  /** Run the sim until the harvester leaves Unloading (finished the load) and is seeking again. */
  function runPastUnload(world: World, harvId: number, maxTicks = 6000): void {
    for (let t = 0; t < maxTicks; t++) {
      advance(world, []);
      const hs = world.game.global.harvesters.get(harvId);
      if (hs && hs.cargo === 0 && hs.phase !== HarvesterPhase.Unloading && hs.phase !== HarvesterPhase.Docking) return;
    }
  }

  it('docks at the PINNED far refinery on the SECOND and THIRD loads (not the nearest)', () => {
    const w = 40, h = 20;
    const oreX = 8, oreY = 8;
    // Deep patch so it never depletes across three loads.
    const ore = oreGrid(w, h, [{ x: oreX, y: oreY, bails: 255 }]);
    const world = makeWorld({ w, h, ore });
    // NEAR refinery beside the ore (dock cell close to (oreX,oreY)); FAR refinery across the map.
    const near = placeRefinery(world, 0, 4, 6); // dock cell (4, 8) — nearest to the ore
    const far = placeRefinery(world, 0, 30, 6); // dock cell (30, 8) — far side
    expect(near.id).not.toBe(far.id);
    const harv = spawn(world, 0, 'HARV', oreX, oreY);
    harvesterStateOf(world, harv.id); // register

    // PIN to the FAR refinery (as a right-click-refinery HarvestOrder does).
    const res = harvestOrder(world, 0, harv.id, far.cellX, far.cellY, far.id);
    expect(res.ok).toBe(true);
    expect(world.game.global.harvesters.get(harv.id)!.pinnedRefinery).toBe(1);

    // Load 1: must dock FAR.
    expect(refineryOfNextUnload(world, harv.id)).toBe(far.id);
    runPastUnload(world, harv.id);
    // The pin must survive the unload.
    expect(world.game.global.harvesters.get(harv.id)!.pinnedRefinery).toBe(1);

    // Load 2: THE REGRESSION — must STILL dock FAR, not the nearer refinery.
    expect(refineryOfNextUnload(world, harv.id)).toBe(far.id);
    runPastUnload(world, harv.id);

    // Load 3: still pinned FAR.
    expect(refineryOfNextUnload(world, harv.id)).toBe(far.id);
  });

  it('dock FIFO is not wedged between cycles (the pinned dock slot is released each unload)', () => {
    const w = 40, h = 20;
    const oreX = 8, oreY = 8;
    const ore = oreGrid(w, h, [{ x: oreX, y: oreY, bails: 255 }]);
    const world = makeWorld({ w, h, ore });
    const far = placeRefinery(world, 0, 30, 6);
    const harv = spawn(world, 0, 'HARV', oreX, oreY);
    harvesterStateOf(world, harv.id);
    harvestOrder(world, 0, harv.id, far.cellX, far.cellY, far.id);

    // First load + unload.
    expect(refineryOfNextUnload(world, harv.id)).toBe(far.id);
    runPastUnload(world, harv.id);
    // After the load completes the dock occupant slot must be free (not wedged by the pin fix).
    const dock = world.game.global.docks.get(far.id);
    expect(dock === undefined || dock.occupantId).not.toBe(harv.id);
    // And it can dock again (proving the slot really released).
    expect(refineryOfNextUnload(world, harv.id)).toBe(far.id);
  });

  it('pin is CLEARED when the pinned refinery dies mid-second-cycle (reverts to nearest)', () => {
    const w = 40, h = 20;
    const oreX = 8, oreY = 8;
    const ore = oreGrid(w, h, [{ x: oreX, y: oreY, bails: 255 }]);
    const world = makeWorld({ w, h, ore });
    const near = placeRefinery(world, 0, 4, 6); // nearest fallback
    const far = placeRefinery(world, 0, 30, 6);
    const harv = spawn(world, 0, 'HARV', oreX, oreY);
    harvesterStateOf(world, harv.id);
    harvestOrder(world, 0, harv.id, far.cellX, far.cellY, far.id);

    // First load docks FAR.
    expect(refineryOfNextUnload(world, harv.id)).toBe(far.id);
    runPastUnload(world, harv.id);

    // Kill the FAR refinery while the harvester is out seeking its second load.
    far.state = EntityState.Dead;

    // Second load: the dead pin reverts to the nearest live refinery (NEAR), and the pin is dropped.
    expect(refineryOfNextUnload(world, harv.id)).toBe(near.id);
    expect(world.game.global.harvesters.get(harv.id)!.pinnedRefinery).toBe(0);
  });

  // cycle-10 FIX 4: re-issuing the SAME pin while the harvester is actively docking/unloading must
  // be a no-op. Before the fix, releaseDockSlot + phase-reset ran unconditionally, so spamming the
  // dock order every tick caused an infinite Docking<->ReturnToRefinery oscillation that banked
  // ZERO income. The finder's repro spammed 1000x; here we spam the pin EVERY tick and require the
  // full cargo to still bank normally.
  it('spamming the SAME dock order every tick still banks a full load (no oscillation deadlock)', () => {
    const w = 40, h = 20;
    const oreX = 8, oreY = 8;
    const ore = oreGrid(w, h, [{ x: oreX, y: oreY, bails: 255 }]);
    const world = makeWorld({ w, h, ore });
    const far = placeRefinery(world, 0, 30, 6);
    const harv = spawn(world, 0, 'HARV', oreX, oreY);
    harvesterStateOf(world, harv.id);
    harvestOrder(world, 0, harv.id, far.cellX, far.cellY, far.id);

    const creditsBefore = world.players[0]!.credits;
    let banked = false;
    // Drive the sim, RE-ISSUING the identical pin order every single tick (the spam). A no-op guard
    // lets the harvester complete return/dock/unload; without it the harvester oscillates forever.
    for (let t = 0; t < 6000 && !banked; t++) {
      harvestOrder(world, 0, harv.id, far.cellX, far.cellY, far.id); // spam the SAME pin
      advance(world, []);
      const hs = world.game.global.harvesters.get(harv.id);
      // Banked once credits have grown and the harvester is empty again (full load deposited).
      if (world.players[0]!.credits > creditsBefore && hs !== undefined && hs.cargo === 0) banked = true;
    }
    expect(banked, 'a full cargo was banked despite per-tick pin spam').toBe(true);
    expect(world.players[0]!.credits).toBeGreaterThan(creditsBefore);
    // The pin held throughout (it was never dropped by the spam).
    expect(world.game.global.harvesters.get(harv.id)!.pinnedRefinery).toBe(1);
  });

  it('re-pinning to a DIFFERENT refinery while docking still re-routes (guard is same-refinery only)', () => {
    const w = 40, h = 20;
    const oreX = 8, oreY = 8;
    const ore = oreGrid(w, h, [{ x: oreX, y: oreY, bails: 255 }]);
    const world = makeWorld({ w, h, ore });
    const near = placeRefinery(world, 0, 4, 6); // dock cell near the ore
    const far = placeRefinery(world, 0, 30, 6);
    const harv = spawn(world, 0, 'HARV', oreX, oreY);
    harvesterStateOf(world, harv.id);

    // Pin FAR and let it get to the dock (Docking/Unloading), then RE-PIN to NEAR.
    harvestOrder(world, 0, harv.id, far.cellX, far.cellY, far.id);
    // Advance until it is en route to / at the FAR dock.
    for (let t = 0; t < 6000; t++) {
      advance(world, []);
      const hs = world.game.global.harvesters.get(harv.id)!;
      if (hs.refineryId === far.id &&
        (hs.phase === HarvesterPhase.ReturnToRefinery || hs.phase === HarvesterPhase.Docking || hs.phase === HarvesterPhase.Unloading)) break;
    }
    // Re-pin to a DIFFERENT refinery: the guard must NOT short-circuit; the harvester retargets NEAR.
    const res = harvestOrder(world, 0, harv.id, near.cellX, near.cellY, near.id);
    expect(res.ok).toBe(true);
    const hs = world.game.global.harvesters.get(harv.id)!;
    expect(hs.refineryId).toBe(near.id);
    expect(hs.pinnedRefinery).toBe(1);
  });
});

describe('ore economy: unreachable-nearest refinery fallthrough (Round-4 P1)', () => {
  // A FULL harvester whose EUCLID-NEAREST refinery is UNREACHABLE (walled off — its dock approach is
  // undefined every tick) while a FARTHER refinery IS reachable must reroute to the reachable one and
  // deliver, instead of waiting in place forever (the no-deadlock invariant, economy.ts:235-236).
  // MUTATION that must go RED: revert the fallthrough so returnToRefinery locks selection to the
  // euclid-nearest unconditionally (delete the nearestReachableRefinery branch in the approach===
  // undefined stall path) — then this test's harvester never docks and credits stay 0.

  /** A world whose map has a full impassable wall at column `wallX` (splits west x<wallX / east). */
  function walledWorld(w: number, h: number, wallX: number): World {
    const cells = new Uint8Array(w * h).fill(Terrain.Clear);
    for (let y = 0; y < h; y++) cells[y * w + wallX] = Terrain.Blocked;
    return createWorld({
      map: { width: w, height: h, cells },
      seed: 1234,
      playerCount: 1,
      startingCredits: 0,
      rules: makeRules(),
    });
  }

  it('reroutes a full harvester to a REACHABLE farther refinery when the nearest is walled off, and banks credits', () => {
    const w = 40, h = 40, wallX = 19;
    const world = walledWorld(w, h, wallX);
    // refA: EAST of the wall — EUCLID-NEAREST to the harvester but fully unreachable (all its ring
    // cells are east of the wall). refB: WEST of the wall — farther but reachable (harvester's side).
    const refA = placeRefinery(world, 0, 25, 19); // dock (25, 21), east
    const refB = placeRefinery(world, 0, 2, 2);   // dock (2, 4), west
    expect(refA.id).not.toBe(refB.id);
    const harv = spawn(world, 0, 'HARV', 17, 20);  // west, close to the wall so refA is euclid-nearest
    // Confirm the geometry the finding depends on: refA is the euclid-nearest pick.
    expect(nearestRefinery(world, 0, harv.cellX, harv.cellY)!.id).toBe(refA.id);

    // Full cargo, returning, no pin, no locked target — mirrors the probe.
    const s = harvesterStateOf(world, harv.id);
    s.cargo = HARV_CAP;
    s.phase = HarvesterPhase.ReturnToRefinery;
    s.refineryId = -1;
    s.pinnedRefinery = 0;

    let everDocked = false;
    for (let t = 0; t < 4000; t++) {
      advance(world, []);
      const hs = world.game.global.harvesters.get(harv.id);
      if (hs && (hs.phase === HarvesterPhase.Docking || hs.phase === HarvesterPhase.Unloading)) everDocked = true;
      if (world.players[0]!.credits > 0 && (hs === undefined || hs.cargo === 0)) break;
    }
    // It rerouted to the REACHABLE refinery, docked, and banked the full load — no deadlock.
    expect(everDocked, 'harvester reached a dock (rerouted to the reachable refinery)').toBe(true);
    expect(world.players[0]!.credits, 'a full load was banked').toBeGreaterThan(0);
    expect(world.game.global.harvesters.get(harv.id)!.refineryId).toBe(refB.id);
  });

  it('CONTROL: when BOTH refineries are reachable the full harvester still docks at the euclid-nearest', () => {
    // Same map WITHOUT a wall: both refineries reachable → no behavior change, nearest wins.
    const w = 40, h = 40;
    const world = makeWorld({ w, h });
    const near = placeRefinery(world, 0, 12, 18); // dock (12, 20) — nearest to the harvester
    placeRefinery(world, 0, 2, 2);                 // dock (2, 4) — farther (reachable)
    const harv = spawn(world, 0, 'HARV', 14, 20);
    expect(nearestRefinery(world, 0, harv.cellX, harv.cellY)!.id).toBe(near.id);

    const s = harvesterStateOf(world, harv.id);
    s.cargo = HARV_CAP;
    s.phase = HarvesterPhase.ReturnToRefinery;
    s.refineryId = -1;
    s.pinnedRefinery = 0;

    let dockedAt = -1;
    for (let t = 0; t < 4000; t++) {
      advance(world, []);
      const hs = world.game.global.harvesters.get(harv.id);
      if (hs && (hs.phase === HarvesterPhase.Docking || hs.phase === HarvesterPhase.Unloading)) {
        dockedAt = hs.refineryId;
        break;
      }
    }
    // Happy path unchanged: docks at the euclid-nearest, never the farther one.
    expect(dockedAt).toBe(near.id);
  });
});

describe('ore economy: anti-phased corridor flicker hysteresis (Round-4 c29 regression)', () => {
  // REGRESSION LOCK for the c28 reroute. Two refineries are each reachable ONLY through a single
  // 1-wide corridor, and the two corridors are sealed on ALTERNATING ticks (anti-phased — realizable
  // with two blockers). Cycle-28's stall branch re-selected nearestReachableRefinery and re-steered
  // EVERY tick, so the target flipped refA<->refB every tick and the full harvester steered opposite
  // directions alternately: net motion zero, FROZEN forever, 0 credits. The c29 stateless-hysteresis
  // gate (evaluate the reroute only on ticks where world.tick % K === id % K, K even) gives a
  // commitment window whose eval ticks share a fixed parity, so the harvester commits to ONE
  // reachable refinery, accumulates progress on the ticks its corridor is open, and docks.
  //
  // MUTATION that must go RED here while the c28 wall-split lock above stays GREEN: remove the gate
  // (revert to evaluating nearestReachableRefinery every stalled tick) — then the anti-phase target
  // flips every tick, the harvester freezes, and both the docked and switch-bound assertions fail.

  /** 64x24 map: full walls at x=16 and x=48, each with a 1-wide gap at y=6 (toggled by the caller). */
  function corridorWorld(): { world: World; gapA: number; gapB: number; harv: Entity } {
    const w = 64, h = 24, wallAx = 16, wallBx = 48, gy = 6;
    const cells = new Uint8Array(w * h).fill(Terrain.Clear);
    for (let y = 0; y < h; y++) { cells[y * w + wallAx] = Terrain.Blocked; cells[y * w + wallBx] = Terrain.Blocked; }
    cells[gy * w + wallAx] = Terrain.Clear; cells[gy * w + wallBx] = Terrain.Clear;
    const world = createWorld({ map: { width: w, height: h, cells }, seed: 1234, playerCount: 1, startingCredits: 0, rules: makeRules() });
    // refA far-west (dock ~x=5), refB far-east (dock ~x=57): walls sit >4 cells from either dock so
    // the Fix-4 ring approach (max ring 4) cannot bypass the gap — the sole approach IS the corridor.
    placeRefinery(world, 0, 2, 4);
    placeRefinery(world, 0, 58, 4);
    const harv = spawn(world, 0, 'HARV', 32, gy); // between the two walls
    const s = harvesterStateOf(world, harv.id);
    s.cargo = HARV_CAP;
    s.phase = HarvesterPhase.ReturnToRefinery;
    s.refineryId = -1;
    s.pinnedRefinery = 0;
    return { world, gapA: gy * w + wallAx, gapB: gy * w + wallBx, harv };
  }

  /** Step the world for up to maxT ticks, sealing the gaps anti-phased with the given period. */
  function runFlicker(period: number, maxT: number): { docked: boolean; bankedTick: number; switches: number } {
    const { world, gapA, gapB, harv } = corridorWorld();
    const T = world.terrain;
    let switches = 0, last = -1;
    for (let t = 0; t < maxT; t++) {
      const openB = Math.floor(t / period) % 2 === 0; // gapA and gapB open on opposite phases
      T[gapA] = openB ? Terrain.Blocked : Terrain.Clear;
      T[gapB] = openB ? Terrain.Clear : Terrain.Blocked;
      advance(world, []);
      const hs = world.game.global.harvesters.get(harv.id);
      if (hs && hs.refineryId >= 0 && hs.refineryId !== last) { if (last >= 0) switches++; last = hs.refineryId; }
      if (world.players[0]!.credits > 0) return { docked: true, bankedTick: t, switches };
    }
    return { docked: false, bankedTick: -1, switches };
  }

  it('period-1 anti-phase: the full harvester DOCKS and banks credits (not frozen) with a bounded switch count', () => {
    const r = runFlicker(1, 1400);
    // With cycle-28's every-tick reroute this NEVER docks (frozen at x=32, credits stay 0). The gate
    // lets it commit and deliver. Budget 1400 ticks; observed dock ~815, so 1400 is comfortable.
    expect(r.docked, 'harvester rerouted, committed, and docked despite anti-phased corridors').toBe(true);
    // A committed target flips at most a handful of times — NOT hundreds (mutation: 500+ switches).
    expect(r.switches, 'reroute target does not flip every tick').toBeLessThanOrEqual(4);
  });

  it('period-2 anti-phase: docks without hundreds of needless target switches', () => {
    const r = runFlicker(2, 1400);
    expect(r.docked).toBe(true);
    expect(r.switches, 'period-2 flicker no longer causes ~500 switches').toBeLessThanOrEqual(4);
  });
});

describe('ore economy: storage cap / silos-needed overflow', () => {
  it('caps harvested ore at storageCapacity within a single tick; overflow is lost + SilosNeeded', () => {
    // Drive the unprocessed-ore buffer directly to isolate the cap behavior: a player
    // with capacity C, buffer already at C, another bail deposited -> lost.
    const world = makeWorld({ w: 8, h: 8 });
    placeRefinery(world, 0, 2, 2); // capacity 200
    // Simulate a harvester mid-unload with cargo, dock granted, buffer already full.
    const harv = spawn(world, 0, 'HARV', 2, 5);
    const s = harvesterStateOf(world, harv.id);
    // Recompute storage once so capacity is set, then fill the buffer to the cap.
    economySystem(world);
    world.game.players[0]!.economy.oreStored = REFINERY_STORAGE; // buffer full
    // But sweepBuffers runs each economySystem tick and empties the buffer to credits.
    // To exercise the CAP we must deposit into a full buffer BEFORE the sweep. Set the
    // harvester unloading into the (currently full) buffer and step once.
    s.phase = HarvesterPhase.Unloading;
    s.cargo = 5;
    s.timer = 0;
    s.refineryId = [...world.entities.valuesInOrder()].find((e) => world.types.nameOf(e.typeId) === 'NAREFN')!.id;
    // Occupy the dock so unloading proceeds (create the dock record + grant it).
    world.game.global.docks.set(s.refineryId, { refineryId: s.refineryId, occupantId: harv.id, queue: [] });

    const eventsBefore = world.events.length;
    advance(world, []); // one economy tick: deposit attempt into full buffer -> overflow
    const silo = world.events.slice(eventsBefore).some((e) => e.kind === ECONOMY_EVENTS.SilosNeeded);
    expect(silo).toBe(true);
    // The overflowed bail did not increase stored beyond capacity's credit conversion:
    // the buffer was swept, so the lost bail contributed nothing extra.
  });

  it('banks the bail that exactly fills the last unit of storage (boundary)', () => {
    // Buffer at capacity-1, one bail deposited: room == deposit must store the
    // bail (the gate is room >= deposit, not >) with NO SilosNeeded overflow.
    const world = makeWorld({ w: 8, h: 8 });
    placeRefinery(world, 0, 2, 2);
    const harv = spawn(world, 0, 'HARV', 2, 5);
    const s = harvesterStateOf(world, harv.id);
    economySystem(world);
    world.game.players[0]!.economy.oreStored = REFINERY_STORAGE - 1;
    s.phase = HarvesterPhase.Unloading;
    s.cargo = 1;
    s.timer = 0;
    s.refineryId = [...world.entities.valuesInOrder()].find((e) => world.types.nameOf(e.typeId) === 'NAREFN')!.id;
    world.game.global.docks.set(s.refineryId, { refineryId: s.refineryId, occupantId: harv.id, queue: [] });

    const eventsBefore = world.events.length;
    advance(world, []);
    expect(world.events.slice(eventsBefore).some((e) => e.kind === ECONOMY_EVENTS.SilosNeeded)).toBe(false);
    expect(s.cargo).toBe(0); // the bail was deposited, not lost
  });

  it('with adequate capacity, no SilosNeeded fires and all ore is banked', () => {
    const w = 16, h = 16;
    const ore = oreGrid(w, h, [{ x: 8, y: 6, bails: HARV_CAP }]);
    const world = makeWorld({ w, h, ore });
    placeRefinery(world, 0, 4, 4); // 200 cap >> one 40-bail load
    const harv = spawn(world, 0, 'HARV', 8, 6);
    const s = harvesterStateOf(world, harv.id);
    s.phase = HarvesterPhase.Harvesting;
    s.timer = HARVEST_TICKS_PER_BAIL;
    s.oreCellX = 8; s.oreCellY = 6;
    for (let t = 0; t < 600; t++) advance(world, []);
    expect(world.events.some((e) => e.kind === ECONOMY_EVENTS.SilosNeeded)).toBe(false);
    expect(world.players[0]!.credits).toBe(HARV_CAP * ORE_VALUE);
  });
});

describe('ore economy: dock contention FIFO determinism', () => {
  it('serves harvesters at a single-dock refinery in arrival (FIFO) order', () => {
    const w = 24, h = 24;
    // Two harvesters both heading to the same refinery. We drive them to the dock cell
    // and assert the first to enqueue unloads first (dock occupant), the second waits.
    const world = makeWorld({ w, h });
    const refinery = placeRefinery(world, 0, 6, 6);
    const dockId = refinery.id;
    const h1 = spawn(world, 0, 'HARV', 10, 10);
    const h2 = spawn(world, 0, 'HARV', 11, 11);
    // Both carry cargo and are told to dock at the refinery.
    for (const [h, order] of [[h1, 0], [h2, 1]] as const) {
      const s = harvesterStateOf(world, h.id);
      s.phase = HarvesterPhase.Docking;
      s.cargo = 5;
      s.refineryId = dockId;
      // Enqueue in explicit arrival order h1 then h2.
      const d = world.game.global.docks.get(dockId) ?? { refineryId: dockId, occupantId: -1, queue: [] };
      world.game.global.docks.set(dockId, d);
      d.queue.push(h.id);
      void order;
    }
    // One economy step: docking promotes the front (h1) to occupant/Unloading; h2 waits.
    advance(world, []);
    const d = world.game.global.docks.get(dockId)!;
    expect(d.occupantId).toBe(h1.id);
    expect(world.game.global.harvesters.get(h1.id)!.phase).toBe(HarvesterPhase.Unloading);
    expect(world.game.global.harvesters.get(h2.id)!.phase).toBe(HarvesterPhase.Docking);
    expect(d.queue).toEqual([h2.id]);
  });

  it('is deterministic across two independent runs (same per-tick hashes)', () => {
    const run = (): number[] => {
      const w = 24, h = 24;
      const ore = oreGrid(w, h, [{ x: 12, y: 8, bails: 100 }, { x: 13, y: 8, bails: 100 }]);
      const world = makeWorld({ w, h, ore });
      const refinery = placeRefinery(world, 0, 6, 6);
      spawnFreeUnit(world, 0, refinery);
      spawn(world, 0, 'HARV', 14, 8);
      spawn(world, 0, 'HARV', 15, 8);
      const hashes: number[] = [];
      for (let t = 0; t < 300; t++) {
        advance(world, []);
        hashes.push(hashWorld(world));
      }
      return hashes;
    };
    expect(run()).toEqual(run());
  });
});

describe('ore economy: ore regrowth rng determinism', () => {
  it('two runs with identical seeds/maps produce identical final hashes', () => {
    const build = (): World => {
      const w = 12, h = 12;
      const ore = oreGrid(w, h, [{ x: 3, y: 3, bails: 10 }, { x: 8, y: 9, bails: 5 }]);
      // Short growth period so passes actually fire within the test horizon.
      const rules = makeRules({ growthRateFx: 0 }); // period clamps to 1 tick -> every tick
      return createWorld({ map: flatMap(w, h), seed: 777, playerCount: 1, rules, oreByCell: ore });
    };
    const a = build();
    const b = build();
    for (let t = 0; t < 200; t++) { advance(a, []); advance(b, []); }
    expect(hashWorld(a)).toBe(hashWorld(b));
  });

  it('consumes rng identically regardless of ore-cell count/order (stream independence)', () => {
    // Two worlds with DIFFERENT ore content but the same seed must advance the rng by
    // the SAME amount per growth pass (one draw per pass), so their rng states match
    // after the same number of ticks even though their ore grids differ.
    const w = 12, h = 12;
    const rules = makeRules({ growthRateFx: 0 }); // grow every tick
    const sparse = createWorld({ map: flatMap(w, h), seed: 555, playerCount: 1, rules, oreByCell: oreGrid(w, h, [{ x: 1, y: 1, bails: 3 }]) });
    const dense = createWorld({ map: flatMap(w, h), seed: 555, playerCount: 1, rules, oreByCell: (() => { const g = new Uint16Array(w * h); for (let i = 0; i < g.length; i++) g[i] = 5; return g; })() });
    for (let t = 0; t < 50; t++) { advance(sparse, []); advance(dense, []); }
    // The rng streams must be identical (same number of draws) despite very different
    // ore content — this is the determinism guarantee the brief requires.
    expect(sparse.rng.serialize()).toEqual(dense.rng.serialize());
  });

  it('regrows an ore-bearing cell toward the max and does not spread to empty cells', () => {
    const w = 8, h = 8;
    const ore = oreGrid(w, h, [{ x: 2, y: 2, bails: 10 }]);
    const rules = makeRules({ growthRateFx: 0 }); // grow every tick
    const world = createWorld({ map: flatMap(w, h), seed: 9, playerCount: 1, rules, oreByCell: ore });
    const before = world.game.global.oreByCell[2 * w + 2]!;
    advance(world, []); // one growth pass (period 1)
    advance(world, []);
    expect(world.game.global.oreByCell[2 * w + 2]!).toBeGreaterThan(before);
    // Empty neighbor cells stay empty (no spread — documented FIDELITY deferral).
    expect(world.game.global.oreByCell[2 * w + 3]!).toBe(0);
    expect(world.game.global.oreByCell[3 * w + 2]!).toBe(0);
  });

  it('does not regrow when tiberiumGrows is false', () => {
    const w = 8, h = 8;
    const ore = oreGrid(w, h, [{ x: 2, y: 2, bails: 10 }]);
    const rules = makeRules({ growthRateFx: 0, tiberiumGrows: false });
    const world = createWorld({ map: flatMap(w, h), seed: 9, playerCount: 1, rules, oreByCell: ore });
    for (let t = 0; t < 20; t++) advance(world, []);
    expect(world.game.global.oreByCell[2 * w + 2]!).toBe(10);
    // rng also untouched by growth (no draws) since the pass early-returns.
  });
});

describe('ore economy: shuffled orders reach the same state', () => {
  it('HarvestOrders applied in any arrangement yield the identical hash', () => {
    const w = 24, h = 24;
    const buildBatch = (): { world: World; batch: Order[] } => {
      const ore = oreGrid(w, h, [{ x: 12, y: 6, bails: 100 }, { x: 4, y: 18, bails: 100 }]);
      const world = makeWorld({ w, h, players: 2, ore });
      // Two players, one harvester each.
      const h0 = spawn(world, 0, 'HARV', 8, 8);
      const h1 = spawn(world, 1, 'HARV', 16, 16);
      const drafts: OrderDraft[] = [
        { kind: OrderKind.Harvest, playerIndex: 0, entityId: h0.id, cellX: 12, cellY: 6 },
        { kind: OrderKind.Harvest, playerIndex: 1, entityId: h1.id, cellX: 4, cellY: 18 },
      ];
      return { world, batch: withOrderIndices(drafts) };
    };
    const straight = buildBatch();
    advance(straight.world, straight.batch);
    for (let t = 0; t < 60; t++) advance(straight.world, []);

    const shuffled = buildBatch();
    // Reverse the batch; sortOrders (applied inside advance) restores canonical order.
    advance(shuffled.world, sortOrders([...shuffled.batch].reverse()));
    for (let t = 0; t < 60; t++) advance(shuffled.world, []);

    expect(hashWorld(shuffled.world)).toBe(hashWorld(straight.world));
    // And the directed fields were honored.
    const ds = straight.world.game.global.harvesters;
    for (const [, s] of ds) {
      expect(s.directedCellX >= 0).toBe(true);
    }
  });
});

describe('ore economy: dead harvester/refinery reaping', () => {
  it('drops the harvester state when its entity dies and frees the dock', () => {
    const world = makeWorld({ w: 16, h: 16 });
    const refinery = placeRefinery(world, 0, 4, 4);
    const harv = spawn(world, 0, 'HARV', 8, 8);
    const s = harvesterStateOf(world, harv.id);
    s.refineryId = refinery.id;
    world.game.global.docks.set(refinery.id, { refineryId: refinery.id, occupantId: harv.id, queue: [] });
    // Kill the harvester.
    harv.state = EntityState.Dead;
    world.entities.delete(harv.id);
    advance(world, []); // reap pass runs in economySystem
    expect(world.game.global.harvesters.has(harv.id)).toBe(false);
    expect(world.game.global.docks.get(refinery.id)!.occupantId).toBe(-1);
  });

  it('does not recreate a destroyed refinery dock or bank cargo into it mid-unload (zombie-dock regression)', () => {
    const world = makeWorld({ w: 16, h: 16 });
    const refinery = placeRefinery(world, 0, 4, 4);
    const harv = spawn(world, 0, 'HARV', 8, 8);
    const s = harvesterStateOf(world, harv.id);
    economySystem(world); // set storage capacity
    // Put the harvester mid-unload with cargo, dock granted, timer ready to deposit.
    s.phase = HarvesterPhase.Unloading;
    s.cargo = 20;
    s.timer = 0;
    s.refineryId = refinery.id;
    world.game.global.docks.set(refinery.id, { refineryId: refinery.id, occupantId: harv.id, queue: [] });

    const creditsBefore = world.players[0]!.credits;
    const storedBefore = world.game.players[0]!.economy.oreStored;

    // Destroy the refinery mid-unload.
    refinery.state = EntityState.Dead;
    world.entities.delete(refinery.id);

    advance(world, []); // E2 reaps the dock; E3 must NOT recreate it and deposit.

    // The dock record must NOT be resurrected by dockOf() inside unloading().
    expect(world.game.global.docks.has(refinery.id)).toBe(false);
    // No cargo was banked into the dead refinery: credits/stored unchanged this tick.
    expect(world.players[0]!.credits).toBe(creditsBefore);
    expect(world.game.players[0]!.economy.oreStored).toBe(storedBefore);
    // Harvester kept its cargo and detached to re-seek a live refinery.
    expect(s.cargo).toBe(20);
    expect(s.refineryId).toBe(-1);
    expect(s.phase).toBe(HarvesterPhase.ReturnToRefinery);
  });
});

// ---------------------------------------------------------------------------
// Fix 5: redirecting a harvester releases its dock slot (no phantom occupant)
// ---------------------------------------------------------------------------

describe('ore economy: redirect releases the dock slot (Fix 5)', () => {
  it('a HarvestOrder redirect frees the dock occupant slot the harvester held', () => {
    const w = 24, h = 24;
    const ore = oreGrid(w, h, [{ x: 12, y: 12, bails: 200 }]);
    const world = makeWorld({ w, h, ore });
    const refinery = placeRefinery(world, 0, 6, 6); // dock cell (6, 8)
    const harv = spawn(world, 0, 'HARV', 6, 8, 600); // sits on the dock cell
    const s = harvesterStateOf(world, harv.id);
    // Pretend it is docked (occupies the dock) with some cargo, mid-unload.
    s.phase = HarvesterPhase.Unloading;
    s.refineryId = refinery.id;
    s.cargo = 10;
    const dock = world.game.global.docks.get(refinery.id) ?? { refineryId: refinery.id, occupantId: -1, queue: [] };
    dock.occupantId = harv.id;
    world.game.global.docks.set(refinery.id, dock);

    // Redirect it to a far ore field. It has room (<cap) so the redirect takes effect now.
    const res = harvestOrder(world, 0, harv.id, 12, 12);
    expect(res.ok).toBe(true);
    // The dock occupant slot is released -> another harvester could now dock.
    expect(world.game.global.docks.get(refinery.id)!.occupantId).toBe(-1);
    // The harvester left dock intent: no longer bound to that refinery, now seeking.
    expect(s.refineryId).toBe(-1);
    expect(s.phase).toBe(HarvesterPhase.SeekOre);
    expect(s.cargo).toBe(10); // cargo preserved
  });

  it('a second harvester can dock after the occupant is redirected away', () => {
    const w = 24, h = 24;
    const ore = oreGrid(w, h, [{ x: 12, y: 12, bails: 400 }]);
    const world = makeWorld({ w, h, ore });
    const refinery = placeRefinery(world, 0, 6, 6);
    const occupant = spawn(world, 0, 'HARV', 6, 8, 600);
    const waiter = spawn(world, 0, 'HARV', 7, 8, 600);
    const so = harvesterStateOf(world, occupant.id);
    const sw = harvesterStateOf(world, waiter.id);
    // Occupant has ROOM (cargo < cap) so a redirect takes effect immediately and frees the slot.
    so.phase = HarvesterPhase.Unloading; so.refineryId = refinery.id; so.cargo = 10;
    sw.phase = HarvesterPhase.Docking; sw.refineryId = refinery.id; sw.cargo = 40;
    const dock = { refineryId: refinery.id, occupantId: occupant.id, queue: [waiter.id] };
    world.game.global.docks.set(refinery.id, dock);

    // Redirect the occupant. Its slot frees; the waiter is promoted next docking tick.
    harvestOrder(world, 0, occupant.id, 12, 12);
    expect(world.game.global.docks.get(refinery.id)!.occupantId).toBe(-1);
    advance(world, []); // one economy tick: docking() promotes the front-of-queue waiter
    expect(world.game.global.docks.get(refinery.id)!.occupantId).toBe(waiter.id);
  });
});

// ---------------------------------------------------------------------------
// Fix 6: a player MoveEntity cleanly overrides the harvest cycle
// ---------------------------------------------------------------------------

describe('ore economy: player MoveEntity overrides harvest (Fix 6)', () => {
  it('a MoveEntity on a harvesting harvester parks it Manual and it does NOT snap back', () => {
    const w = 24, h = 24;
    const oreX = 8, oreY = 8;
    const ore = oreGrid(w, h, [{ x: oreX, y: oreY, bails: 200 }]);
    const world = makeWorld({ w, h, ore });
    placeRefinery(world, 0, 2, 2);
    const harv = spawn(world, 0, 'HARV', oreX, oreY, 600);
    const s = harvesterStateOf(world, harv.id);
    s.phase = HarvesterPhase.Harvesting;
    s.oreCellX = oreX; s.oreCellY = oreY; s.cargo = 5;

    // Player orders it to a distant cell.
    const dstX = 18, dstY = 18;
    advance(world, withOrderIndices([
      { kind: OrderKind.MoveEntity, playerIndex: 0, entityId: harv.id, targetX: dstX * 256 + 128, targetY: dstY * 256 + 128 },
    ]));
    // Immediately after the order: it is under manual control (not Harvesting) and moving.
    expect(s.phase).toBe(HarvesterPhase.Manual);
    expect(s.cargo).toBe(5); // cargo preserved
    // Drive it to the destination; the economy loop must NOT snap it back to the ore cell. Under the
    // pre-fix behaviour the still-Harvesting harvester would re-steer to (8,8) and never reach dst.
    let reached = false;
    for (let t = 0; t < 400 && !reached; t++) {
      advance(world, []);
      const e = world.entities.get(harv.id)!;
      // It must never be snapped BACK onto the ore cell while under manual control.
      expect(!(e.cellX === oreX && e.cellY === oreY && s.phase === HarvesterPhase.Harvesting)).toBe(true);
      if (e.cellX === dstX && e.cellY === dstY) reached = true;
    }
    expect(reached, 'harvester obeyed the player move to the far cell (not snapped back to ore)').toBe(true);
    expect(s.cargo).toBe(5); // cargo still preserved after the whole move
  });

  it('a Manual harvester at rest resumes auto-harvest (Manual -> Idle) once Idle', () => {
    // Direct unit test of the Manual -> Idle resume rule, isolated from movement-arrival timing.
    const world = makeWorld({ w: 16, h: 16, ore: oreGrid(16, 16, [{ x: 8, y: 8, bails: 100 }]) });
    placeRefinery(world, 0, 2, 2);
    const harv = spawn(world, 0, 'HARV', 5, 5, 600);
    const s = harvesterStateOf(world, harv.id);
    // Park it Manual and Idle (as if the manual move already completed).
    s.phase = HarvesterPhase.Manual;
    world.entities.get(harv.id)!.state = EntityState.Idle;
    advance(world, []); // stepOneHarvester: Manual + Idle -> revert to Idle (auto-harvest resumes)
    expect(s.phase).not.toBe(HarvesterPhase.Manual);
  });

  it('overrideHarvesterWithMove is a no-op for a non-harvester', () => {
    const world = makeWorld({ w: 16, h: 16 });
    const rock = spawn(world, 0, 'NAREFN', 4, 4, 1000); // a building, not a harvester
    expect(overrideHarvesterWithMove(world, rock.id)).toBe(false);
  });
});

describe('ore economy: player Stop halts a harvester (cycle-4 P2-5)', () => {
  it('a Stop parks the harvester Stopped-at-rest: stays put 50+ ticks, keeps cargo, does not re-plan', () => {
    const w = 24, h = 24;
    const oreX = 8, oreY = 8;
    const ore = oreGrid(w, h, [{ x: oreX, y: oreY, bails: 200 }]);
    const world = makeWorld({ w, h, ore });
    placeRefinery(world, 0, 2, 2);
    const harv = spawn(world, 0, 'HARV', oreX, oreY, 600);
    const s = harvesterStateOf(world, harv.id);
    // Mid-cycle, meaningfully loaded, actively harvesting.
    s.phase = HarvesterPhase.Harvesting;
    s.oreCellX = oreX; s.oreCellY = oreY; s.cargo = 7;

    // Player Stop.
    advance(world, withOrderIndices([{ kind: OrderKind.Stop, playerIndex: 0, entityId: harv.id }]));
    expect(s.phase).toBe(HarvesterPhase.Stopped);
    expect(s.cargo).toBe(7); // cargo kept
    expect(s.directedCellX).toBe(-1); // directed field cleared
    expect(s.directedCellY).toBe(-1);
    expect(s.pinnedRefinery).toBe(0); // pin cleared

    const e0 = world.entities.get(harv.id)!;
    const posX0 = e0.posX, posY0 = e0.posY;
    // 50+ ticks pass: it must stay Stopped, stay put, keep cargo, and NEVER re-plan (no auto-seek).
    for (let t = 0; t < 60; t++) {
      advance(world, []);
      expect(s.phase).toBe(HarvesterPhase.Stopped);
    }
    const e1 = world.entities.get(harv.id)!;
    expect(e1.posX).toBe(posX0);
    expect(e1.posY).toBe(posY0);
    expect(s.cargo).toBe(7);
  });

  it('a Stopped harvester RESUMES the cycle on a new Harvest order', () => {
    const w = 24, h = 24;
    const oreX = 10, oreY = 10;
    const world = makeWorld({ w, h, ore: oreGrid(w, h, [{ x: oreX, y: oreY, bails: 200 }]) });
    placeRefinery(world, 0, 2, 2);
    const harv = spawn(world, 0, 'HARV', 5, 5, 600);
    const s = harvesterStateOf(world, harv.id);
    s.phase = HarvesterPhase.Harvesting; s.cargo = 3;

    advance(world, withOrderIndices([{ kind: OrderKind.Stop, playerIndex: 0, entityId: harv.id }]));
    expect(s.phase).toBe(HarvesterPhase.Stopped);

    // A fresh Harvest order must un-stick it (harvestOrder sets a live phase regardless of Stopped).
    advance(world, withOrderIndices([
      { kind: OrderKind.Harvest, playerIndex: 0, entityId: harv.id, cellX: oreX, cellY: oreY, refineryId: -1 },
    ]));
    expect(s.phase).not.toBe(HarvesterPhase.Stopped);
    expect(s.directedCellX).toBe(oreX);
    expect(s.directedCellY).toBe(oreY);
    // And it actually gets going again (reaches the directed field within a bounded window).
    let arrived = false;
    for (let t = 0; t < 400 && !arrived; t++) {
      advance(world, []);
      const e = world.entities.get(harv.id)!;
      if (e.cellX === oreX && e.cellY === oreY) arrived = true;
    }
    expect(arrived).toBe(true);
  });

  it('a Stop on a NON-harvester still clears its task but does not touch harvester state', () => {
    // stopHarvester is a no-op for a non-harvester: a Stop on an ordinary building just clears combat/
    // movement (handled by stopEntity), leaving no HarvesterState side effects.
    const world = makeWorld({ w: 16, h: 16 });
    const bld = spawn(world, 0, 'NAREFN', 4, 4, 1000);
    advance(world, withOrderIndices([{ kind: OrderKind.Stop, playerIndex: 0, entityId: bld.id }]));
    expect(world.game.global.harvesters.has(bld.id)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// SIM fix P1/P2: a loaded harvester that goes Idle unloads BEFORE seeking ore.
//   P1: a FULLY-LOADED idle harvester with NO reachable ore must still return+unload
//       (not park stranded with its cargo forever).
//   P2: a HALF-OR-MORE-loaded idle harvester returns+unloads first (does not wander
//       to a distant field before banking); a LESS-than-half load still seeks ore.
// ---------------------------------------------------------------------------

describe('ore economy: loaded idle harvester unloads before seeking (P1/P2)', () => {
  it('P1: a FULL harvester stranded with NO reachable ore returns and unloads within N ticks', () => {
    const w = 20, h = 20;
    // NO ore anywhere on the map: an idle full harvester cannot seek ore at all.
    const world = makeWorld({ w, h });
    placeRefinery(world, 0, 4, 4); // reachable dock on open ground
    const harv = spawn(world, 0, 'HARV', 12, 12, 600);
    const s = harvesterStateOf(world, harv.id);
    // Full cargo, Idle, no ore target: pre-fix this parks stranded forever (beginSeek -> seekOre
    // -> nearestOreCell undefined -> parkStranded) and NEVER unloads.
    s.phase = HarvesterPhase.Idle;
    s.cargo = HARV_CAP;

    // Run until the load is fully unloaded (cargo drained to 0), then read banked credits.
    for (let t = 0; t < 2000; t++) {
      advance(world, []);
      if (world.game.global.harvesters.get(harv.id)!.cargo === 0) break;
    }
    // MUTATION-QUALITY: remove the `cargo >= half cap -> beginReturn` guard in beginSeek and the
    // full harvester never returns (no ore to seek) -> cargo stays HARV_CAP and banked stays 0.
    expect(world.game.global.harvesters.get(harv.id)!.cargo, 'stranded full harvester unloaded').toBe(0);
    expect(world.players[0]!.credits, 'banked the full load').toBe(HARV_CAP * ORE_VALUE);
  });

  it('P2: a HALF-loaded idle harvester returns to unload first rather than seeking a distant field', () => {
    const w = 30, h = 30;
    // A distant ore field exists, but a meaningfully-loaded idle harvester should return to the
    // NEARBY refinery to bank first, not path all the way out to the field.
    const ore = oreGrid(w, h, [{ x: 26, y: 26, bails: 200 }]);
    const world = makeWorld({ w, h, ore });
    placeRefinery(world, 0, 4, 4); // dock cell (4,6), close to the harvester
    const harv = spawn(world, 0, 'HARV', 6, 6, 600);
    const s = harvesterStateOf(world, harv.id);
    s.phase = HarvesterPhase.Idle;
    s.cargo = HARV_CAP >> 1; // exactly half capacity

    // One economy step: beginSeek must route it to RETURN (not SeekOre toward the far field).
    advance(world, []);
    const after = world.game.global.harvesters.get(harv.id)!;
    // MUTATION-QUALITY: without the half-cargo guard it enters SeekOre toward (26,26) instead.
    expect(after.phase).not.toBe(HarvesterPhase.SeekOre);
    expect([HarvesterPhase.ReturnToRefinery, HarvesterPhase.Docking, HarvesterPhase.Unloading])
      .toContain(after.phase);

    // And it fully banks its half-load without ever visiting the distant field.
    for (let t = 0; t < 2000; t++) {
      advance(world, []);
      if (world.game.global.harvesters.get(harv.id)!.cargo === 0) break;
    }
    expect(world.players[0]!.credits).toBe((HARV_CAP >> 1) * ORE_VALUE);
    // Never traveled to the far field: the harvester's ore target was never set to (26,26).
    expect(world.game.global.harvesters.get(harv.id)!.oreCellX).not.toBe(26);
  });

  it('a LESS-than-half-loaded idle harvester still seeks ore first (does not return early)', () => {
    const w = 24, h = 24;
    const oreX = 10, oreY = 6;
    const ore = oreGrid(w, h, [{ x: oreX, y: oreY, bails: 200 }]);
    const world = makeWorld({ w, h, ore });
    placeRefinery(world, 0, 4, 4);
    const harv = spawn(world, 0, 'HARV', 6, 6, 600);
    const s = harvesterStateOf(world, harv.id);
    s.phase = HarvesterPhase.Idle;
    s.cargo = (HARV_CAP >> 1) - 1; // just under half

    advance(world, []);
    const after = world.game.global.harvesters.get(harv.id)!;
    // A lightly-loaded harvester keeps topping up: it seeks ore, it does NOT return to unload.
    expect(after.phase).toBe(HarvesterPhase.SeekOre);
  });

  it('an EMPTY idle harvester still seeks ore (guard does not fire at cargo 0)', () => {
    const w = 24, h = 24;
    const ore = oreGrid(w, h, [{ x: 10, y: 6, bails: 200 }]);
    const world = makeWorld({ w, h, ore });
    placeRefinery(world, 0, 4, 4);
    const harv = spawn(world, 0, 'HARV', 6, 6, 600);
    const s = harvesterStateOf(world, harv.id);
    s.phase = HarvesterPhase.Idle;
    s.cargo = 0;

    advance(world, []);
    const after = world.game.global.harvesters.get(harv.id)!;
    expect(after.phase).toBe(HarvesterPhase.SeekOre);
  });
});

// ---------------------------------------------------------------------------
// Fix 4: tolerant docking around a walled canonical dock cell
// ---------------------------------------------------------------------------

describe('ore economy: tolerant docking when the dock cell is walled (Fix 4)', () => {
  it('a full harvester still docks + unloads when the canonical dock tile is blocked off', () => {
    const w = 30, h = 30;
    const oreX = 20, oreY = 20;
    const ore = oreGrid(w, h, [{ x: oreX, y: oreY, bails: 200 }]);
    const world = makeWorld({ w, h, ore });
    // Refinery at (6,6), 4x3 -> canonical dock cell = (6, 8). Wall the cells that would let a
    // path REACH (6,8) from the SW so A* to the canonical tile fails, forcing the fallback.
    placeRefinery(world, 0, 6, 6);
    // Block a ring of Blocked terrain immediately around the bottom-left dock tile (6,8),
    // leaving other footprint-adjacent cells open so the fallback approach can be reached.
    const blocked: [number, number][] = [[5, 7], [5, 8], [5, 9], [6, 9], [7, 9]];
    for (const [bx, by] of blocked) (world.terrain as Uint8Array)[by * w + bx] = Terrain.Blocked;

    const harv = spawn(world, 0, 'HARV', oreX, oreY, 600);
    const s = harvesterStateOf(world, harv.id);
    s.phase = HarvesterPhase.Harvesting;
    s.timer = HARVEST_TICKS_PER_BAIL;
    s.oreCellX = oreX; s.oreCellY = oreY;

    let banked = -1;
    for (let t = 0; t < 4000; t++) {
      advance(world, []);
      if (world.players[0]!.credits > 0) { banked = world.players[0]!.credits; break; }
    }
    // It reached a dock (canonical or a fallback ring cell) and unloaded -> credits banked.
    expect(banked, 'a full harvester docked despite the walled canonical tile').toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Harvester-wedge fix: an ore-bearing but UNREACHABLE target must not wedge the
// harvester forever — it blacklists the cell and picks a different reachable field.
// ---------------------------------------------------------------------------

describe('ore economy: unreachable ore field does not wedge the harvester', () => {
  // Build a fully-walled 1-cell ore pocket (surrounded by Blocked terrain) that BEARS ore but
  // has NO A* route, plus a second REACHABLE ore field. The walled pocket is the NEAREST field to
  // the harvester, so the old (pre-fix) seekOre re-selected it every tick and steered into an
  // empty path forever — the harvester never moved and never banked a credit. With the fix it
  // blacklists the pocket and harvests the reachable field instead.
  function wall1x1(world: World, w: number, x: number, y: number): void {
    for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const) {
      (world.terrain as Uint8Array)[(y + dy) * w + (x + dx)] = Terrain.Blocked;
    }
  }

  it('blacklists a walled-off ore cell and banks credits from a reachable field', () => {
    const w = 30, h = 30;
    const walledX = 12, walledY = 12; // the NEAREST field to the harvester, but unreachable
    const reachX = 20, reachY = 20; // a farther but reachable field
    const ore = oreGrid(w, h, [
      { x: walledX, y: walledY, bails: 200 },
      { x: reachX, y: reachY, bails: 200 },
    ]);
    const world = makeWorld({ w, h, ore });
    wall1x1(world, w, walledX, walledY); // seal the nearest pocket completely
    // Refinery placed clear of both the reachable field (20,20) and the walls; its 4x3 footprint
    // covers (15..18, 15..17) with a reachable dock cell (15,17), all on open ground.
    placeRefinery(world, 0, 15, 15);
    // Harvester starts adjacent to the walled pocket (so the walled cell is unambiguously nearest).
    const harv = spawn(world, 0, 'HARV', 10, 10, 600);
    harvesterStateOf(world, harv.id);

    let banked = 0;
    for (let t = 0; t < 6000; t++) {
      advance(world, []);
      banked = world.players[0]!.credits;
      if (banked > 0) break;
    }
    // MUTATION-QUALITY: revert the fix (seekOre re-picks the nearest unreachable cell and discards
    // the steer failure) and the harvester wedges on the walled pocket -> banked stays 0 and this
    // fails. The blacklist marker records the walled cell was skipped.
    expect(banked, 'harvester routed around the unreachable pocket and banked credits').toBeGreaterThan(0);
    // The harvester ended up mining/carrying from the reachable field, not stuck at the pocket.
    expect(harv.state).not.toBe(EntityState.Dead);
  });

  it('parks Idle (not wedged Moving) and clears target when NO ore is reachable at all', () => {
    const w = 20, h = 20;
    const walledX = 10, walledY = 10;
    const ore = oreGrid(w, h, [{ x: walledX, y: walledY, bails: 200 }]);
    const world = makeWorld({ w, h, ore });
    wall1x1(world, w, walledX, walledY); // the ONLY ore field is sealed off
    const harv = spawn(world, 0, 'HARV', 5, 5, 600);
    const s = harvesterStateOf(world, harv.id);

    // Run well past the first staggered retry period; it must settle Idle with no live ore target,
    // never wedged in a permanent SeekOre/Moving loop toward the unreachable cell.
    for (let t = 0; t < 300; t++) advance(world, []);
    expect(s.phase).toBe(HarvesterPhase.Idle);
    expect(harv.state).not.toBe(EntityState.Moving);
    // It recorded a blacklist marker (the wedge cell) rather than silently re-selecting it.
    expect(s.lastFailedOreCell).toBeGreaterThanOrEqual(0);
  });

  // FIX 2 (economy.ts blacklist stall): a cell blacklisted while TEMPORARILY blocked must be
  // re-attempted once it becomes reachable — the blacklist is cleared on the staggered idle-retry
  // cadence. Without that clear the harvester idles FOREVER even after the only ore pocket opens up.
  it('resumes harvesting a previously-blacklisted pocket once it becomes reachable', () => {
    const w = 20, h = 20;
    const pocketX = 10, pocketY = 10; // the ONLY ore field
    const ore = oreGrid(w, h, [{ x: pocketX, y: pocketY, bails: 200 }]);
    const world = makeWorld({ w, h, ore });
    // Seal the pocket completely so it bears ore but has no A* route -> it gets blacklisted.
    wall1x1(world, w, pocketX, pocketY);
    // A refinery on open ground with a reachable dock so unloading can bank credits later.
    placeRefinery(world, 0, 3, 3);
    const harv = spawn(world, 0, 'HARV', 5, 5, 600);
    const s = harvesterStateOf(world, harv.id);

    // Phase 1: run until the harvester is stranded (blacklist set, Idle) — the pocket is walled.
    for (let t = 0; t < 300; t++) advance(world, []);
    expect(s.phase).toBe(HarvesterPhase.Idle);
    expect(s.lastFailedOreCell, 'the walled pocket was blacklisted').toBeGreaterThanOrEqual(0);
    expect(world.players[0]!.credits, 'nothing banked while walled off').toBe(0);

    // Phase 2: UNBLOCK the pocket (a route now exists). Clear the wall ring around it.
    for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const) {
      (world.terrain as Uint8Array)[(pocketY + dy) * w + (pocketX + dx)] = Terrain.Clear;
    }
    const resumeStart = world.tick;

    // The staggered re-probe clears the stale blacklist and re-attempts the pocket. It must resume
    // and bank credits within a bounded window. SEEK_IDLE_RETRY_PERIOD is 64, so worst-case first
    // re-probe is < 64 ticks; then travel + harvest + return + unload. Allow a generous 6000-tick
    // ceiling for the full cycle, but assert the harvester STARTED moving toward ore within ~128
    // ticks (2 retry periods) of the unblock — the direct evidence the blacklist was cleared.
    let movedWithin = -1;
    let banked = 0;
    for (let t = 0; t < 6000; t++) {
      advance(world, []);
      if (movedWithin < 0 && s.lastFailedOreCell < 0 && s.phase !== HarvesterPhase.Idle) {
        movedWithin = world.tick - resumeStart; // blacklist cleared and it re-engaged
      }
      banked = world.players[0]!.credits;
      if (banked > 0) break;
    }
    // MUTATION-QUALITY: revert the fix (beginSeek keeps s.lastFailedOreCell set on re-probe ticks)
    // and the pocket is excluded forever -> movedWithin stays -1 and banked stays 0, failing both.
    expect(movedWithin, 're-engaged the unblocked pocket within ~128 ticks').toBeGreaterThanOrEqual(0);
    expect(movedWithin).toBeLessThanOrEqual(128);
    expect(banked, 'banked credits after the pocket became reachable').toBeGreaterThan(0);
  });

  // MULTI-POCKET WEDGE (P1): with TWO (or more) unreachable pockets both nearer than the first
  // reachable field, the single-slot blacklist ping-pongs between them forever: select A (fail)
  // -> blacklist A, alt-select B (fail) -> park; the periodic blacklist clear then restarts the
  // cycle at A. The farther reachable field is NEVER selected. The fix escalates a hashed
  // consecutive-failure ordinal (HarvesterState.seekFailures) passed to nearestOreCell as
  // "skip the N nearest", so each failure deterministically probes the next-nearest field.
  it('escapes TWO near unreachable pockets and banks credits from a farther reachable field', () => {
    const w = 40, h = 40;
    const pocketA = { x: 10, y: 10 }; // nearest to the harvester, walled
    const pocketB = { x: 13, y: 13 }; // second nearest, walled
    const reach = { x: 25, y: 25 };   // farthest, reachable
    const ore = oreGrid(w, h, [
      { ...pocketA, bails: 200 },
      { ...pocketB, bails: 200 },
      { ...reach, bails: 200 },
    ]);
    const world = makeWorld({ w, h, ore });
    wall1x1(world, w, pocketA.x, pocketA.y);
    wall1x1(world, w, pocketB.x, pocketB.y);
    // Refinery clear of the walls and the reachable field; 4x3 footprint at (20,24),
    // dock cell (20,26) on open ground.
    placeRefinery(world, 0, 20, 24);
    const harv = spawn(world, 0, 'HARV', 5, 5, 600);
    harvesterStateOf(world, harv.id);

    let banked = 0;
    for (let t = 0; t < 8000; t++) {
      advance(world, []);
      banked = world.players[0]!.credits;
      if (banked > 0) break;
    }
    // MUTATION-QUALITY: revert to the single-exclude (alt-select passes only the blacklisted
    // cell, no seekFailures ordinal skip — e.g. drop the skipNearest argument from either
    // nearestOreCell call in seekOre) and the seek ping-pongs A -> B -> park -> A ... forever;
    // banked stays 0 and this fails.
    expect(banked, 'harvester escaped both unreachable pockets and banked credits').toBeGreaterThan(0);
    expect(harv.state).not.toBe(EntityState.Dead);
  });

  // THREE pockets pin the PERSISTENCE of the failure ordinal across the staggered idle
  // retries: escaping N unreachable pockets needs the ordinal to KEEP CLIMBING between probe
  // cycles (beginSeek clears only the blacklist on a re-probe, never seekFailures).
  it('escapes THREE near unreachable pockets (ordinal persists across staggered retries)', () => {
    const w = 40, h = 40;
    const pockets = [{ x: 10, y: 10 }, { x: 13, y: 13 }, { x: 16, y: 16 }]; // all walled, all nearer
    const reach = { x: 25, y: 25 };
    const ore = oreGrid(w, h, [...pockets.map((p) => ({ ...p, bails: 200 })), { ...reach, bails: 200 }]);
    const world = makeWorld({ w, h, ore });
    for (const p of pockets) wall1x1(world, w, p.x, p.y);
    placeRefinery(world, 0, 20, 24);
    const harv = spawn(world, 0, 'HARV', 5, 5, 600);
    harvesterStateOf(world, harv.id);

    let banked = 0;
    for (let t = 0; t < 8000; t++) {
      advance(world, []);
      banked = world.players[0]!.credits;
      if (banked > 0) break;
    }
    // MUTATION-QUALITY: reset s.seekFailures on the beginSeek re-probe (or clamp it at 1) and
    // every probe cycle replays the same failed prefix of the nearest-first order — the
    // reachable field is never reached and banked stays 0.
    expect(banked, 'ordinal escalation walked past all three pockets').toBeGreaterThan(0);
    expect(harv.state).not.toBe(EntityState.Dead);
  });

  // DIRECTED-ORDER WEDGE (P1): a PLAYER-DIRECTED harvest order onto a walled ore pocket used to
  // wedge the harvester FOREVER: nearestOreCell's directed override wins every re-selection while
  // the cell bears ore (it ignores the seekFailures ordinal, and beginSeek's staggered re-probe
  // clears the blacklist), so the auto-seek escalation never engaged. The fix clears the directed
  // target on the FIRST failed route, reverting the harvester to auto-harvest (best-effort intent,
  // like retail).
  it('a directed order onto WALLED ore falls back to auto-seek and banks credits', () => {
    const w = 30, h = 30;
    const walledX = 12, walledY = 12; // the directed cell: bears ore, no A* route
    const reachX = 20, reachY = 20;   // a reachable field elsewhere
    const ore = oreGrid(w, h, [
      { x: walledX, y: walledY, bails: 200 },
      { x: reachX, y: reachY, bails: 200 },
    ]);
    const world = makeWorld({ w, h, ore });
    wall1x1(world, w, walledX, walledY); // seal the directed pocket completely
    placeRefinery(world, 0, 15, 15); // 4x3 at (15..18,15..17), dock (15,17) on open ground
    const harv = spawn(world, 0, 'HARV', 10, 10, 600);
    const s = harvesterStateOf(world, harv.id);

    // Player right-clicks the walled ore cell.
    const res = harvestOrder(world, 0, harv.id, walledX, walledY);
    expect(res.ok).toBe(true);
    expect(s.directedCellX).toBe(walledX);

    let banked = 0;
    for (let t = 0; t < 6000; t++) {
      advance(world, []);
      banked = world.players[0]!.credits;
      if (banked > 0) break;
    }
    // MUTATION-QUALITY: keep honoring the failed directed cell (revert the directed-target clear
    // in seekOre's steer-failure path) and the directed override re-selects the walled cell every
    // probe forever — banked stays 0 and both asserts fail.
    expect(banked, 'directed-to-walled-ore harvester fell back to auto-seek and banked').toBeGreaterThan(0);
    // The directed target was cleared on the failed route (reverted to auto-harvest).
    expect(s.directedCellX).toBe(-1);
    expect(s.directedCellY).toBe(-1);
  });

  // Player intent must still be honored when the directed cell IS reachable: the harvester goes
  // to the directed field, not the nearest one.
  it('a directed order onto REACHABLE ore is still honored over a nearer field', () => {
    const w = 30, h = 30;
    const nearX = 12, nearY = 12;      // nearest field (would win auto-seek)
    const directedX = 20, directedY = 20; // farther, player-directed, reachable
    const ore = oreGrid(w, h, [
      { x: nearX, y: nearY, bails: 200 },
      { x: directedX, y: directedY, bails: 200 },
    ]);
    const world = makeWorld({ w, h, ore });
    const harv = spawn(world, 0, 'HARV', 10, 10, 600);
    const s = harvesterStateOf(world, harv.id);

    expect(harvestOrder(world, 0, harv.id, directedX, directedY).ok).toBe(true);

    let harvestingAt: { x: number; y: number } | undefined;
    for (let t = 0; t < 2000; t++) {
      advance(world, []);
      if (s.phase === HarvesterPhase.Harvesting) {
        harvestingAt = { x: s.oreCellX, y: s.oreCellY };
        break;
      }
    }
    // It travelled PAST the nearer field to the directed one, and the directed target survives.
    expect(harvestingAt, 'reached Harvesting within the window').toBeDefined();
    expect(harvestingAt).toEqual({ x: directedX, y: directedY });
    expect(s.directedCellX).toBe(directedX);
    expect(s.directedCellY).toBe(directedY);
  });
});

describe('nearestOreCell ordinal skip (skipNearest)', () => {
  it('returns the (N+1)-th nearest harvestable cell in (dist, y, x) order, undefined past the end', () => {
    const w = 12, h = 12;
    // Three fields at strictly increasing distance from (2,2).
    const ore = oreGrid(w, h, [
      { x: 3, y: 3, bails: 10 }, // dist^2 = 2
      { x: 5, y: 5, bails: 10 }, // dist^2 = 18
      { x: 9, y: 9, bails: 10 }, // dist^2 = 98
    ]);
    const world = makeWorld({ w, h, ore });
    expect(nearestOreCell(world, 2, 2, -1, -1, -1, 0)).toEqual({ x: 3, y: 3 });
    expect(nearestOreCell(world, 2, 2, -1, -1, -1, 1)).toEqual({ x: 5, y: 5 });
    expect(nearestOreCell(world, 2, 2, -1, -1, -1, 2)).toEqual({ x: 9, y: 9 });
    // Skip past the end of the list -> undefined (the caller resets its ordinal).
    expect(nearestOreCell(world, 2, 2, -1, -1, -1, 3)).toBeUndefined();
    // The blocked cell is excluded BEFORE the ordinal is applied.
    const blockedNearest = 3 * w + 3;
    expect(nearestOreCell(world, 2, 2, -1, -1, blockedNearest, 1)).toEqual({ x: 9, y: 9 });
  });

  it('applies the documented (dist, y, x) tie-break at every ordinal', () => {
    const w = 10, h = 10;
    // Two cells equidistant from (5,5): row-major order yields (5,3) then (3,5).
    const ore = oreGrid(w, h, [
      { x: 3, y: 5, bails: 10 },
      { x: 5, y: 3, bails: 10 },
    ]);
    const world = makeWorld({ w, h, ore });
    expect(nearestOreCell(world, 5, 5, -1, -1, -1, 0)).toEqual({ x: 5, y: 3 });
    expect(nearestOreCell(world, 5, 5, -1, -1, -1, 1)).toEqual({ x: 3, y: 5 });
    expect(nearestOreCell(world, 5, 5, -1, -1, -1, 2)).toBeUndefined();
  });
});

describe('ore economy: dock-at-a-specific-refinery HarvestOrder (pinned refinery)', () => {
  it('a loaded harvester ordered to a FAR refinery unloads THERE, not at the nearest', () => {
    const w = 24, h = 24;
    const world = makeWorld({ w, h, ore: oreGrid(w, h, []) });
    // Two own refineries: near (dock ~ (4,6)) and far (dock ~ (4,22)). Harvester starts near the
    // near one carrying a load, but is pinned to the FAR one.
    const near = placeRefinery(world, 0, 2, 4); // dock cell bottom-left (2, 6)
    const far = placeRefinery(world, 0, 2, 20); // dock cell (2, 22)
    const harv = spawn(world, 0, 'HARV', 4, 6); // right next to the near dock
    const s = harvesterStateOf(world, harv.id);
    s.cargo = HARV_CAP; // full load to unload
    // Sanity: absent a pin, nearestRefinery from the harvester's cell is the NEAR one.
    expect(nearestRefinery(world, 0, harv.cellX, harv.cellY)!.id).toBe(near.id);

    // Dock-at order naming the FAR refinery (cell args are the ore-cell, ignored for a dock order).
    const res = harvestOrder(world, 0, harv.id, 0, 0, far.id);
    expect(res.ok).toBe(true);
    expect(s.pinnedRefinery).toBe(1);
    expect(s.refineryId).toBe(far.id);
    expect(s.phase).toBe(HarvesterPhase.ReturnToRefinery); // cargo>0 -> return

    // Run until it unloads (credits bank). It must have docked at the FAR refinery: verify by
    // driving the cycle and confirming the pinned id was honored the whole way (not swapped to near).
    let banked = -1;
    for (let t = 0; t < 4000; t++) {
      advance(world, []);
      // The pin must never silently retarget to the nearer refinery while both are alive.
      expect(s.refineryId === far.id || s.pinnedRefinery === 0).toBe(true);
      if (world.players[0]!.credits > 0 && s.cargo === 0) { banked = world.players[0]!.credits; break; }
    }
    expect(banked).toBe(HARV_CAP * ORE_VALUE);
    // It unloaded at the FAR refinery's dock — the far refinery's dock record shows the unload path
    // ran (occupant cleared after unload), and the near refinery never took an occupant.
    const nearDock = world.game.global.docks.get(near.id);
    expect(nearDock === undefined || nearDock.occupantId === -1).toBe(true);
  });

  it('an EMPTY pinned harvester re-seeks ore first and only docks the pinned refinery to unload', () => {
    const w = 24, h = 24;
    const oreX = 10, oreY = 10;
    const world = makeWorld({ w, h, ore: oreGrid(w, h, [{ x: oreX, y: oreY, bails: 200 }]) });
    const ref = placeRefinery(world, 0, 2, 2);
    const harv = spawn(world, 0, 'HARV', 5, 5);
    const s = harvesterStateOf(world, harv.id);
    s.cargo = 0; // empty
    const res = harvestOrder(world, 0, harv.id, 0, 0, ref.id);
    expect(res.ok).toBe(true);
    expect(s.pinnedRefinery).toBe(1);
    // Empty -> it does NOT head to the refinery; it re-seeks ore.
    expect(s.phase).toBe(HarvesterPhase.SeekOre);
    // Run: it mines a full load then returns to the PINNED refinery and banks.
    let banked = -1;
    for (let t = 0; t < 6000; t++) {
      advance(world, []);
      if (world.players[0]!.credits > 0 && s.cargo === 0 && s.phase !== HarvesterPhase.ReturnToRefinery) {
        banked = world.players[0]!.credits;
        break;
      }
    }
    expect(banked).toBeGreaterThanOrEqual(HARV_CAP * ORE_VALUE);
  });

  it('a pinned refinery that DIES falls back to the nearest and clears the pin', () => {
    const w = 24, h = 24;
    const world = makeWorld({ w, h, ore: oreGrid(w, h, []) });
    const near = placeRefinery(world, 0, 2, 4); // dock (2,6)
    const far = placeRefinery(world, 0, 2, 20); // dock (2,22)
    const harv = spawn(world, 0, 'HARV', 4, 6);
    const s = harvesterStateOf(world, harv.id);
    s.cargo = HARV_CAP;
    harvestOrder(world, 0, harv.id, 0, 0, far.id);
    expect(s.pinnedRefinery).toBe(1);
    expect(s.refineryId).toBe(far.id);
    // Kill the pinned (far) refinery mid-return.
    advance(world, []);
    const farEnt = world.entities.get(far.id)!;
    farEnt.state = EntityState.Dead;
    // Next tick the return path detects the dead pin, drops it, and re-picks the nearest (near).
    advance(world, []);
    expect(s.pinnedRefinery).toBe(0);
    expect(s.refineryId).toBe(near.id);
    // And it still banks its cargo at the fallback refinery.
    let banked = -1;
    for (let t = 0; t < 4000; t++) {
      advance(world, []);
      if (world.players[0]!.credits > 0 && s.cargo === 0) { banked = world.players[0]!.credits; break; }
    }
    expect(banked).toBe(HARV_CAP * ORE_VALUE);
  });

  it('a plain ore-cell harvest order (no refineryId) still mines THAT patch and clears any pin', () => {
    const w = 20, h = 20;
    const oreX = 12, oreY = 12;
    const world = makeWorld({ w, h, ore: oreGrid(w, h, [{ x: oreX, y: oreY, bails: 200 }, { x: 2, y: 2, bails: 200 }]) });
    const ref = placeRefinery(world, 0, 2, 4);
    const harv = spawn(world, 0, 'HARV', 6, 6);
    const s = harvesterStateOf(world, harv.id);
    // Pin it first, then a plain ore-cell order must clear the pin and direct the named far patch.
    harvestOrder(world, 0, harv.id, 0, 0, ref.id);
    expect(s.pinnedRefinery).toBe(1);
    const res = harvestOrder(world, 0, harv.id, oreX, oreY); // no refineryId -> plain harvest
    expect(res.ok).toBe(true);
    expect(s.pinnedRefinery).toBe(0);
    expect(s.directedCellX).toBe(oreX);
    expect(s.directedCellY).toBe(oreY);
    // It mines the DIRECTED patch (12,12), not the nearer (2,2): that cell draws down.
    for (let t = 0; t < 400; t++) advance(world, []);
    expect(world.game.global.oreByCell[oreY * w + oreX]).toBeLessThan(200);
  });

  it('a foreign / non-refinery id is rejected to plain ore-cell harvest semantics (no pin)', () => {
    const w = 20, h = 20;
    const oreX = 8, oreY = 8;
    const world = makeWorld({ w, h, ore: oreGrid(w, h, [{ x: oreX, y: oreY, bails: 100 }]), players: 2 });
    // An enemy refinery owned by player 1: naming it in a player-0 order is a FOREIGN id.
    const enemyRef = placeRefinery(world, 1, 2, 2);
    const harv = spawn(world, 0, 'HARV', oreX, oreY);
    const s = harvesterStateOf(world, harv.id);
    // Enemy refinery id: not owned -> falls through to plain harvest, no pin.
    const res = harvestOrder(world, 0, harv.id, oreX, oreY, enemyRef.id);
    expect(res.ok).toBe(true);
    expect(s.pinnedRefinery).toBe(0);
    expect(s.directedCellX).toBe(oreX);
  });
});

// ---------------------------------------------------------------------------
// Round-4 c5 P2: dock-queue harvesters must WAIT AT DISTINCT CELLS, not stack
// on the canonical dock tile. FIFO/economy correctness is unchanged; only the
// physical waiting positions move to the refinery's ring.
// ---------------------------------------------------------------------------

describe('dock queue: waiters park on distinct ring cells (round-4 c5 P2)', () => {
  it('never leaves two settled harvesters co-occupying one cell, and everyone still unloads', () => {
    const w = 40, h = 40;
    const ore = oreGrid(w, h, [{ x: 30, y: 30, bails: 200 }]);
    const world = makeWorld({ w, h, ore });
    const refinery = placeRefinery(world, 0, 12, 12);
    const harvs = [0, 1, 2, 3].map((i) => spawn(world, 0, 'HARV', 26 + i, 30));
    for (const hv of harvs) harvesterStateOf(world, hv.id); // register in the economy

    let persistentOverlap = 0;
    for (let t = 0; t < 6000; t++) {
      advance(world, []);
      // Snapshot every 250 ticks: count settled (non-moving) harvesters sharing a cell.
      if (t % 250 === 249) {
        const settled = new Map<string, number>();
        for (const hv of harvs) {
          const e = world.entities.get(hv.id);
          if (!e || e.state === EntityState.Moving) continue;
          const k = e.cellX + ',' + e.cellY;
          settled.set(k, (settled.get(k) ?? 0) + 1);
        }
        for (const n of settled.values()) if (n > 1) persistentOverlap++;
      }
    }
    expect(persistentOverlap, 'settled harvesters sharing one cell at a snapshot').toBe(0);
    // The economy still works: credits grew (unloads happened for player 0).
    expect(world.players[0]!.credits).toBeGreaterThan(0);
    expect(refinery.hp).toBeGreaterThan(0);
  });

  it('is deterministic: two identical runs settle identically', () => {
    const run = (): number => {
      const w = 40, h = 40;
      const ore = oreGrid(w, h, [{ x: 30, y: 30, bails: 200 }]);
      const world = makeWorld({ w, h, ore });
      placeRefinery(world, 0, 12, 12);
      for (const i of [0, 1, 2]) harvesterStateOf(world, spawn(world, 0, 'HARV', 26 + i, 30).id);
      for (let t = 0; t < 3000; t++) advance(world, []);
      return hashWorld(world) >>> 0;
    };
    expect(run()).toBe(run());
  });
});
