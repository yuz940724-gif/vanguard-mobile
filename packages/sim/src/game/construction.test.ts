import { describe, it, expect } from 'vitest';
import { createWorld, Terrain, EntityState, type SimMapData, type Entity, World } from '../world/world.js';
import { unitCountAt } from '../world/unitGrid.js';
import { LEPTONS_PER_CELL } from '../world/coords.js';
import { weaponOfEntity } from './combat.js';
import { advance } from '../world/advance.js';
import { hashWorld } from '../world/hashWorld.js';
import { OrderKind, withOrderIndices, type OrderDraft } from '../orders/orders.js';
import {
  checkPlacement,
  deployEntity,
  placeBuilding,
  markReadyToPlace,
  removeBuilding,
  validateOccupancy,
  transferHp,
  deployAnchorFor,
  rectChebyshevGap,
  foundationCells,
  buildingDefOfEntity,
  firstFreeRingCell,
  firstFreeRingCellFrom,
  frontFreeRingCell,
  reserveFootprint,
  CONSTRUCTION_EVENTS,
} from './construction.js';
import {
  type SimGameRules,
  type SimBuildingDef,
  type SimUnitDef,
  type SimGeneralRules,
} from './rules.js';
import { isCellExplored, revealDisc, recomputeFog } from './fog.js';

// --- Synthetic rules fixture (no game install needed) -----------------------
// A 3x3 Construction Yard (NACNST), a 2x2 power plant (NAPOWR, BaseNormal), a 1x1
// non-BaseNormal outpost (OUTP), and the SMCV unit that deploys into NACNST.

const GENERAL: SimGeneralRules = {
  buildSpeedFx: 0,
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
  lowPowerPenaltyModifierFx: 0,
  minLowPowerProductionSpeedFx: 65536,
  maxLowPowerProductionSpeedFx: 65536,
  multipleFactoryFx: 65536,
};

function building(partial: Partial<SimBuildingDef> & Pick<SimBuildingDef, 'typeName'>): SimBuildingDef {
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
    ...partial,
  };
}

function unit(partial: Partial<SimUnitDef> & Pick<SimUnitDef, 'typeName'>): SimUnitDef {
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
    ...partial,
  };
}

function makeRules(): SimGameRules {
  const buildings = new Map<string, SimBuildingDef>();
  buildings.set('NACNST', building({
    typeName: 'NACNST',
    strength: 1000,
    foundation: { w: 3, h: 3 },
    factoryKind: 'building',
    isConYard: true,
    isBaseNormal: true,
    adjacentRange: 1,
  }));
  buildings.set('NAPOWR', building({
    typeName: 'NAPOWR',
    strength: 750,
    foundation: { w: 2, h: 2 },
    power: 200,
    isBaseNormal: true,
    adjacentRange: 3,
  }));
  buildings.set('OUTP', building({
    typeName: 'OUTP',
    strength: 500,
    foundation: { w: 1, h: 1 },
    isBaseNormal: false, // does NOT extend build radius
    adjacentRange: 3,
  }));
  // An ARMED 1x1 defense (like a Sentry Gun): has a primaryWeapon so isArmed()==true.
  buildings.set('NALASR', building({
    typeName: 'NALASR',
    strength: 500,
    foundation: { w: 1, h: 1 },
    isBaseNormal: false,
    primaryWeapon: 'LaserBeam',
  }));

  const units = new Map<string, SimUnitDef>();
  units.set('SMCV', unit({ typeName: 'SMCV', strength: 600, deploysInto: 'NACNST' }));
  units.set('HTNK', unit({ typeName: 'HTNK', strength: 450 })); // not deployable

  // A minimal weapon so NALASR's primaryWeapon resolves -> isArmed()==true (else AttackMove would
  // reject 'unarmed' and we'd never exercise the building-immovable gate). Registry keys are
  // canonicalized (uppercased) on lookup, so the map keys must be uppercase.
  const weapons = new Map<string, import('./rules.js').SimWeaponDef>();
  weapons.set('LASERBEAM', {
    name: 'LaserBeam', damage: 40, rof: 20, rangeLeptons: 5 * 256, minRangeLeptons: 0,
    burst: 1, warhead: 'HE', projectile: 'INVISO',
  });
  const warheads = new Map<string, import('./rules.js').SimWarheadDef>();
  warheads.set('HE', { name: 'HE', versesByArmor: [100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100], spreadLeptons: 0, cellSpreadLeptons: 0 });
  const projectiles = new Map<string, import('./rules.js').SimProjectileDef>();
  projectiles.set('INVISO', { name: 'INVISO', inviso: true, arcing: false, rot: 0 });

  return { general: GENERAL, buildings, units, weapons, warheads, projectiles };
}

function flatMap(w: number, h: number): SimMapData {
  return { width: w, height: h, cells: new Uint8Array(w * h).fill(Terrain.Clear) };
}

function makeWorld(w = 20, h = 20): World {
  return createWorld({
    map: flatMap(w, h),
    seed: 7,
    playerCount: 2,
    startingCredits: 10000,
    rules: makeRules(),
  });
}

/** Spawn a raw entity via order and return it. */
function spawn(world: World, playerIndex: number, typeName: string, cellX: number, cellY: number, hp: number): Entity {
  advance(world, withOrderIndices([
    { kind: OrderKind.SpawnEntity, playerIndex, typeName, cellX, cellY, facing: 0, hp },
  ]));
  // Newest entity is last in insertion order.
  const all = [...world.entities.valuesInOrder()];
  return all[all.length - 1]!;
}

/**
 * Reveal a disc of fog for a player (test-only). Marks the `explored` (and `visible`) bits so a
 * checkPlacement fog-gate test can isolate the adjacency/occupancy dimension on EXPLORED ground.
 * Mirrors what a friendly unit/building's Sight does during a real tick.
 */
function reveal(world: World, player: number, cx: number, cy: number, r: number): void {
  revealDisc(world.game.players[player]!.fog, world.width, world.height, cx, cy, r);
}

/** Block a rectangle of terrain. */
function blockCells(world: World, x0: number, y0: number, w: number, h: number): void {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      // Directly mutate the owned terrain grid (test-only setup).
      (world.terrain as Uint8Array)[y * world.width + x] = Terrain.Blocked;
    }
  }
}

describe('foundationCells + rect geometry', () => {
  it('lists w*h cells row-major from the top-left anchor', () => {
    expect(foundationCells(3, 4, 2, 2)).toEqual([
      { x: 3, y: 4 }, { x: 4, y: 4 },
      { x: 3, y: 5 }, { x: 4, y: 5 },
    ]);
  });

  it('rectChebyshevGap: touching rects -> 0 clear cells, one clear cell -> 1', () => {
    // A = [0..2]x[0..2] (3x3). B directly to the right starting at x=3 -> abut, gap 0.
    expect(rectChebyshevGap(0, 0, 2, 2, 3, 0, 3, 0)).toBe(0);
    // B one cell further (x=4) -> one clear cell between -> gap 1.
    expect(rectChebyshevGap(0, 0, 2, 2, 4, 0, 4, 0)).toBe(1);
    // Overlap -> 0.
    expect(rectChebyshevGap(0, 0, 2, 2, 1, 1, 1, 1)).toBe(0);
    // Diagonal: B at (4,4), A ends at (2,2) -> one clear cell on each axis -> 1.
    expect(rectChebyshevGap(0, 0, 2, 2, 4, 4, 4, 4)).toBe(1);
  });
});

describe('firstFreeRingCell vs frontFreeRingCell (exit-cell order)', () => {
  // A 3x3 footprint at (5,5) -> covers x/y 5..7. Ring d=1 spans (4,4)..(8,8). Nothing is
  // occupied on the flat map, so the ONLY difference between the two scans is visit ORDER.
  const FX = 5;
  const FY = 5;
  const W = 3;
  const H = 3;

  it('firstFreeRingCell picks the BACK (row-major, NW) corner (4,4)', () => {
    const w = makeWorld();
    // Row-major over the expanded box starts at the top-left corner of the ring.
    expect(firstFreeRingCell(w, FX, FY, W, H)).toEqual({ x: 4, y: 4 });
  });

  it('frontFreeRingCell picks the FRONT (screen-south, SE) corner (8,8)', () => {
    const w = makeWorld();
    // (x+y) DESCENDING => the SE corner (8,8) (x+y=16) is the front-most cell.
    expect(frontFreeRingCell(w, FX, FY, W, H)).toEqual({ x: 8, y: 8 });
  });

  it('frontFreeRingCell tie-break: equal (x+y) -> y DESCENDING then x ASCENDING', () => {
    const w = makeWorld();
    // Block the SE corner (8,8); the next front cells tie at (x+y)=15: (7,8) and (8,7).
    // y-descending prefers the lower-on-screen row -> (7,8).
    blockCells(w, 8, 8, 1, 1);
    expect(frontFreeRingCell(w, FX, FY, W, H)).toEqual({ x: 7, y: 8 });
  });

  it('frontFreeRingCell advances to the next ring when the whole front ring is blocked', () => {
    const w = makeWorld();
    // Block every cell of ring d=1 (the (4,4)..(8,8) border). The scan must reach ring d=2
    // and return its front-most free corner (9,9) (x+y=18).
    for (let y = 4; y <= 8; y++) {
      for (let x = 4; x <= 8; x++) {
        const border = x === 4 || x === 8 || y === 4 || y === 8;
        if (border) blockCells(w, x, y, 1, 1);
      }
    }
    expect(frontFreeRingCell(w, FX, FY, W, H)).toEqual({ x: 9, y: 9 });
  });

  it('is a deterministic pure function of the world (two calls agree)', () => {
    const w = makeWorld();
    expect(frontFreeRingCell(w, FX, FY, W, H)).toEqual(frontFreeRingCell(w, FX, FY, W, H));
  });
});

describe('firstFreeRingCellFrom (entity-id tie-break for arrival diversion)', () => {
  // A 1x1 footprint at (5,5); ring d=1 is the 8-cell border (4,4)..(6,6) in row-major order:
  // (4,4)(5,4)(6,4)(6,5)(6,6)(5,6)(4,6)(4,5) — but visited row-major, so the sequence the scan
  // sees is (4,4)(5,4)(6,4)(4,5)(6,5)(4,6)(5,6)(6,6). startOffset rotates that visitation.
  const FX = 5, FY = 5, W = 1, H = 1;

  it('startOffset 0 reproduces the plain firstFreeRingCell result', () => {
    const w = makeWorld();
    expect(firstFreeRingCellFrom(w, FX, FY, W, H, 0)).toEqual(firstFreeRingCell(w, FX, FY, W, H));
  });

  it('different offsets pick DIFFERENT free ring cells (symmetry break)', () => {
    const w = makeWorld();
    const a = firstFreeRingCellFrom(w, FX, FY, W, H, 0);
    const b = firstFreeRingCellFrom(w, FX, FY, W, H, 1);
    const c = firstFreeRingCellFrom(w, FX, FY, W, H, 2);
    expect(a).not.toEqual(b);
    expect(b).not.toEqual(c);
    // All are genuine ring-d1 border cells (Chebyshev distance 1 from the footprint).
    for (const p of [a, b, c]) {
      expect(p).toBeDefined();
      expect(Math.max(Math.abs(p!.x - FX), Math.abs(p!.y - FY))).toBe(1);
    }
  });

  it('is deterministic per (world, offset) — repeated calls agree', () => {
    const w = makeWorld();
    expect(firstFreeRingCellFrom(w, FX, FY, W, H, 7)).toEqual(firstFreeRingCellFrom(w, FX, FY, W, H, 7));
  });

  it('a large offset wraps (non-negative modulo of ring size) and still returns a ring cell', () => {
    const w = makeWorld();
    const p = firstFreeRingCellFrom(w, FX, FY, W, H, 1000);
    expect(p).toBeDefined();
    expect(Math.max(Math.abs(p!.x - FX), Math.abs(p!.y - FY))).toBe(1);
  });
});

describe('deployAnchorFor', () => {
  it('centers an odd (3x3) foundation on the MCV cell', () => {
    expect(deployAnchorFor(10, 10, 3, 3)).toEqual({ x: 9, y: 9 });
  });
  it('biases an even (2x2) foundation toward upper-left of center', () => {
    expect(deployAnchorFor(10, 10, 2, 2)).toEqual({ x: 10, y: 10 });
  });
});

describe('transferHp rounding', () => {
  it('full-health unit -> full-health building', () => {
    expect(transferHp(600, 600, 1000)).toBe(1000);
  });
  it('half-health unit -> ~half building (rounded half-up)', () => {
    // 1000 * 300 / 600 = 500 exactly.
    expect(transferHp(300, 600, 1000)).toBe(500);
  });
  it('rounds half up on a non-integer ratio', () => {
    // building 1000, unit 599/600: 1000*599/600 = 998.33 -> +300 num -> 599300/600 = 998.83 -> trunc 998.
    expect(transferHp(599, 600, 1000)).toBe(998);
    // building 3, unit 1/2: 3*1/2 = 1.5 -> round half up -> (3+1)/2=2.
    expect(transferHp(1, 2, 3)).toBe(2);
  });
  it('never drops below 1 hp for a live unit', () => {
    expect(transferHp(1, 1000, 1000)).toBe(1);
  });
  it('degenerate zero-strength unit yields full building strength', () => {
    expect(transferHp(0, 0, 1000)).toBe(1000);
  });
});

describe('DeployEntity', () => {
  it('deploys SMCV into a 3x3 NACNST centered on its cell, reserving occupancy', () => {
    const w = makeWorld();
    const mcv = spawn(w, 0, 'SMCV', 10, 10, 600);
    const res = deployEntity(w, 0, mcv.id);
    expect(res.ok).toBe(true);
    // Original unit gone.
    expect(w.entities.get(mcv.id)).toBeUndefined();
    const b = w.entities.get(res.buildingId)!;
    expect(buildingDefOfEntity(w, b)!.typeName).toBe('NACNST');
    expect(b.owner).toBe(0);
    expect({ x: b.cellX, y: b.cellY }).toEqual({ x: 9, y: 9 });
    expect(b.hp).toBe(1000); // full-health MCV -> full ConYard
    // All 9 footprint cells reserved.
    expect(validateOccupancy(w)).toEqual([]);
    for (const c of foundationCells(9, 9, 3, 3)) {
      expect(w.game.global.occupancy[c.y * w.width + c.x]).toBe(res.buildingId + 1);
    }
    // ConstructionComplete event emitted, owner-tagged (Fix 7) so the client scopes it locally.
    const cc = w.events.find((e) => e.kind === CONSTRUCTION_EVENTS.ConstructionComplete)!;
    expect(cc).toBeDefined();
    expect(cc.detail).toBe('p0 NACNST@9,9');
    expect(/^p(\d+)(?:\s|$)/.exec(cc.detail)?.[1]).toBe('0');
  });

  it('transfers partial hp by strength ratio', () => {
    const w = makeWorld();
    const mcv = spawn(w, 0, 'SMCV', 10, 10, 300); // half of 600
    const res = deployEntity(w, 0, mcv.id);
    expect(w.entities.get(res.buildingId)!.hp).toBe(500); // 1000 * 300/600
  });

  it('rejects a non-deployable unit (HTNK) and emits CannotDeploy', () => {
    const w = makeWorld();
    const tank = spawn(w, 0, 'HTNK', 10, 10, 400);
    const res = deployEntity(w, 0, tank.id);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('not-deployable');
    expect(w.entities.get(tank.id)).toBeDefined(); // unchanged
    expect(w.events.some((e) => e.kind === CONSTRUCTION_EVENTS.CannotDeploy)).toBe(true);
  });

  it('cycle-5 P1-3: the CannotDeploy detail is player-tagged with the ORDERING player (`p<N> ...`)', () => {
    // The client gates the "cannot deploy" EVA line on this tag — untagged, a BOT re-trying a
    // blocked footprint every tick spammed the human's speakers. Assert BOTH player indices so
    // the tag provably carries the deployer (a mutation to a constant `p0` fails on p1).
    const w = makeWorld();
    const tank = spawn(w, 0, 'HTNK', 10, 10, 400);
    deployEntity(w, 0, tank.id);
    const mcv = spawn(w, 1, 'SMCV', 0, 0, 600); // p1's own blocked deploy (map edge)
    deployEntity(w, 1, mcv.id);
    const evs = w.events.filter((e) => e.kind === CONSTRUCTION_EVENTS.CannotDeploy);
    expect(evs).toHaveLength(2);
    expect(evs[0]!.detail.startsWith('p0 ')).toBe(true);
    expect(evs[1]!.detail.startsWith('p1 ')).toBe(true);
  });

  it('rejects deploy that would run off the map edge', () => {
    const w = makeWorld();
    // MCV at (0,0): anchor would be (-1,-1) -> out of bounds.
    const mcv = spawn(w, 0, 'SMCV', 0, 0, 600);
    const res = deployEntity(w, 0, mcv.id);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('blocked');
    expect(w.entities.get(mcv.id)).toBeDefined();
  });

  it('rejects deploy onto impassable terrain in the footprint', () => {
    const w = makeWorld();
    blockCells(w, 9, 9, 1, 1); // one foundation cell blocked
    const mcv = spawn(w, 0, 'SMCV', 10, 10, 600);
    expect(deployEntity(w, 0, mcv.id).ok).toBe(false);
  });

  it('rejects deploy when the footprint overlaps another building', () => {
    const w = makeWorld();
    // Place an existing building overlapping the intended footprint.
    markReadyToPlace(w, 0, 'NAPOWR');
    // First get a base building down via deploy so radius/occupancy exist.
    const mcv = spawn(w, 0, 'SMCV', 5, 5, 600);
    deployEntity(w, 0, mcv.id); // NACNST at (4,4)-(6,6)
    // Now a second MCV whose 3x3 footprint (anchor 5,5 -> cells 5..7) overlaps.
    const mcv2 = spawn(w, 0, 'SMCV', 6, 6, 600);
    const res = deployEntity(w, 0, mcv2.id); // anchor (5,5), overlaps (5,5),(6,6)
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('blocked');
  });

  it('rejects deploy for wrong owner', () => {
    const w = makeWorld();
    const mcv = spawn(w, 0, 'SMCV', 10, 10, 600);
    expect(deployEntity(w, 1, mcv.id).reason).toBe('not-owner');
  });
});

// ---------------------------------------------------------------------------
// Unit-collision fix: a footprint must not BURY a live mobile unit (deploy /
// placement both reject a unit-occupied cell; retail shows the red cursor).
// ---------------------------------------------------------------------------

describe('footprint rejects burying a live unit (checkPlacement + deploy)', () => {
  it('checkPlacement marks a unit-occupied footprint cell invalid (red) and rejects', () => {
    const w = makeWorld();
    // Establish a base so adjacency is satisfied; then park a tank where a NAPOWR would go.
    const mcv = spawn(w, 0, 'SMCV', 9, 9, 600);
    deployEntity(w, 0, mcv.id); // NACNST at (8,8)-(10,10)
    // A 2x2 NAPOWR at (11,9) covers (11,9),(12,9),(11,10),(12,10) — adjacent to the conyard.
    // Park a tank on (12,10), one of those footprint cells.
    spawn(w, 0, 'HTNK', 12, 10, 400);
    const r = checkPlacement(w, 0, 'NAPOWR', 11, 9);
    // The unit-occupied cell is individually invalid; overall placement is rejected.
    const buried = r.perCellValidity.find((c) => c.x === 12 && c.y === 10)!;
    expect(buried.ok, 'a cell holding a live unit is invalid (red)').toBe(false);
    expect(r.cellsOk).toBe(false);
    expect(r.ok).toBe(false);
    // MUTATION-QUALITY: revert the unit check (footprint consults only building occupancy) and this
    // cell reads ok=true, cellsOk=true — the placement would bury the tank. This pins the fix.
  });

  it('placeBuilding refuses to place onto a live unit (would bury it)', () => {
    const w = makeWorld();
    const mcv = spawn(w, 0, 'SMCV', 9, 9, 600);
    deployEntity(w, 0, mcv.id); // NACNST at (8,8)-(10,10)
    spawn(w, 0, 'HTNK', 12, 10, 400); // sits in the intended NAPOWR footprint
    markReadyToPlace(w, 0, 'NAPOWR');
    const res = placeBuilding(w, 0, 'NAPOWR', 11, 9);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('blocked');
    // The tank is untouched and no building spawned on top of it.
    expect(validateOccupancy(w)).toEqual([]);
  });

  it('deploy rejects when ANOTHER unit stands in the resulting footprint', () => {
    const w = makeWorld();
    // A second unit parked where the NACNST (3x3, anchor (9,9)) footprint will land.
    spawn(w, 0, 'HTNK', 11, 11, 400); // inside (9,9)-(11,11)
    const mcv = spawn(w, 0, 'SMCV', 10, 10, 600);
    const res = deployEntity(w, 0, mcv.id);
    expect(res.ok, 'deploy must not bury the parked tank').toBe(false);
    expect(res.reason).toBe('blocked');
    // The MCV is unchanged (still a live unit), not consumed.
    expect(w.entities.get(mcv.id)).toBeDefined();
  });

  it('deploy still succeeds when ONLY the deploying MCV sits in its own footprint (self-exempt)', () => {
    const w = makeWorld();
    const mcv = spawn(w, 0, 'SMCV', 10, 10, 600); // its own cell (10,10) is inside the footprint
    const res = deployEntity(w, 0, mcv.id);
    // The deployer's own unit reservation must NOT block its transform.
    expect(res.ok, 'the deployer exempts its own cell').toBe(true);
    expect(w.entities.get(mcv.id)).toBeUndefined(); // transformed
    expect(validateOccupancy(w)).toEqual([]);
  });
});

describe('checkPlacement (pure query)', () => {
  function baseWorld(): { w: World; conyardId: number } {
    const w = makeWorld();
    const mcv = spawn(w, 0, 'SMCV', 10, 10, 600);
    const res = deployEntity(w, 0, mcv.id); // NACNST at (9,9)-(11,11), Adjacent=1
    return { w, conyardId: res.buildingId };
  }

  it('per-cell validity lists every foundation cell in row-major order', () => {
    const { w } = baseWorld();
    const r = checkPlacement(w, 0, 'NAPOWR', 12, 9); // 2x2 touching conyard on the right
    expect(r.perCellValidity.map((c) => ({ x: c.x, y: c.y }))).toEqual([
      { x: 12, y: 9 }, { x: 13, y: 9 },
      { x: 12, y: 10 }, { x: 13, y: 10 },
    ]);
    expect(r.cellsOk).toBe(true);
  });

  it('accepts a placement touching a friendly BaseNormal building (gap 0 within Adjacent=3)', () => {
    const { w } = baseWorld();
    const r = checkPlacement(w, 0, 'NAPOWR', 12, 9);
    expect(r.adjacencyOk).toBe(true);
    expect(r.ok).toBe(true);
  });

  it('radius boundary: exact max gap accepted, one further rejected', () => {
    const { w } = baseWorld();
    // NAPOWR has Adjacent=3. Conyard occupies x in [9..11]. A 2x2 at x0 has gapX =
    // x0 - 12 (cells strictly measured via rect gap). x0=12 -> gap 0 ... x0=15 -> gap 3 (ok),
    // x0=16 -> gap 4 (reject). Keep y overlapping the conyard rows.
    expect(checkPlacement(w, 0, 'NAPOWR', 15, 9).adjacencyOk).toBe(true);
    expect(checkPlacement(w, 0, 'NAPOWR', 16, 9).adjacencyOk).toBe(false);
  });

  it('rejects when out of build radius entirely', () => {
    const { w } = baseWorld();
    // (0,0) sits outside the base's Sight, so it is unexplored — reveal it so this test isolates
    // the ADJACENCY dimension (out-of-radius) rather than tripping the fog gate. On EXPLORED ground
    // the cells are individually fine; only the build-radius rule rejects the placement.
    reveal(w, 0, 0, 0, 3);
    const r = checkPlacement(w, 0, 'NAPOWR', 0, 0);
    expect(r.cellsOk).toBe(true);      // cells themselves fine (explored + empty)
    expect(r.adjacencyOk).toBe(false); // but too far
    expect(r.ok).toBe(false);
  });

  it('a non-BaseNormal building does not provide build radius', () => {
    const w = makeWorld();
    // Only an OUTP (isBaseNormal=false) exists.
    markReadyToPlace(w, 0, 'OUTP');
    // Manually place OUTP without adjacency needs by seeding a conyard first, then remove it.
    const mcv = spawn(w, 0, 'SMCV', 10, 10, 600);
    const cy = deployEntity(w, 0, mcv.id).buildingId;
    // Place OUTP next to conyard, then remove the conyard.
    placeBuilding(w, 0, 'OUTP', 12, 10);
    removeBuilding(w, cy);
    // Now try to place a NAPOWR next to only the OUTP: adjacency must fail.
    markReadyToPlace(w, 0, 'NAPOWR');
    const r = checkPlacement(w, 0, 'NAPOWR', 13, 10);
    expect(r.adjacencyOk).toBe(false);
  });

  it('rejects an out-of-bounds footprint cell', () => {
    const { w } = baseWorld();
    const r = checkPlacement(w, 0, 'NAPOWR', 19, 19); // 2x2 -> cells 20,20 out of bounds (map 20)
    expect(r.cellsOk).toBe(false);
    expect(r.ok).toBe(false);
    // Off-map cells are marked not-ok.
    expect(r.perCellValidity.some((c) => !c.ok)).toBe(true);
  });

  it('unknown type -> not ok, empty per-cell list', () => {
    const { w } = baseWorld();
    const r = checkPlacement(w, 0, 'NOPE', 12, 9);
    expect(r.ok).toBe(false);
    expect(r.perCellValidity).toEqual([]);
  });
});

describe('PlaceBuilding order', () => {
  function baseWorld(): World {
    const w = makeWorld();
    const mcv = spawn(w, 0, 'SMCV', 10, 10, 600);
    deployEntity(w, 0, mcv.id);
    return w;
  }

  it('rejects placement of a type not in readyToPlace', () => {
    const w = baseWorld();
    const res = placeBuilding(w, 0, 'NAPOWR', 12, 9);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('not-ready');
  });

  it('places a ready building at full strength and consumes the ready flag', () => {
    const w = baseWorld();
    markReadyToPlace(w, 0, 'NAPOWR');
    const res = placeBuilding(w, 0, 'NAPOWR', 12, 9);
    expect(res.ok).toBe(true);
    const b = w.entities.get(res.buildingId)!;
    expect(b.hp).toBe(750); // full NAPOWR strength
    expect(validateOccupancy(w)).toEqual([]);
    expect(w.events.some((e) => e.kind === CONSTRUCTION_EVENTS.BuildingPlaced)).toBe(true);
    // Second placement of the same type now fails (flag consumed).
    expect(placeBuilding(w, 0, 'NAPOWR', 14, 9).reason).toBe('not-ready');
  });

  it('tags placement events with the owner (Fix 7): `p<owner> TYPE@x,y`', () => {
    // The client's eventPlayerIndex parses a leading `p<N>` to scope an event to the local
    // player's feed/EVA. Without it, ConstructionComplete/BuildingPlaced leaked enemy construction.
    const w = baseWorld(); // deploys player 0's conyard (emits its own p0 event)
    w.events.length = 0; // isolate the placement events below
    markReadyToPlace(w, 0, 'NAPOWR');
    const res = placeBuilding(w, 0, 'NAPOWR', 12, 9);
    expect(res.ok).toBe(true);
    const placed = w.events.find((e) => e.kind === CONSTRUCTION_EVENTS.BuildingPlaced)!;
    const complete = w.events.find((e) => e.kind === CONSTRUCTION_EVENTS.ConstructionComplete)!;
    // Owner-tagged, in the exact `p<N> TYPE@x,y` shape both hud.ts parsers accept.
    expect(placed.detail).toBe('p0 NAPOWR@12,9');
    expect(complete.detail).toBe('p0 NAPOWR@12,9');
    // The leading player index parses to the OWNER (mirrors hud.ts eventPlayerIndex `^p(\d+)`).
    expect(/^p(\d+)(?:\s|$)/.exec(placed.detail)?.[1]).toBe('0');
    // The type token still parses out of the scoped detail (mirrors eventTypeToken scoped form).
    expect(/^p\d+\s+([A-Za-z][A-Za-z0-9]*)/.exec(placed.detail)?.[1]).toBe('NAPOWR');
  });

  it('rejects a ready building placed out of radius (distinct reason)', () => {
    const w = baseWorld();
    markReadyToPlace(w, 0, 'NAPOWR');
    // Reveal (0,0) so the rejection is purely the out-of-radius path, not the fog gate (which would
    // report 'blocked'). On explored ground the distinct 'out-of-radius' reason must still surface.
    reveal(w, 0, 0, 0, 3);
    expect(placeBuilding(w, 0, 'NAPOWR', 0, 0).reason).toBe('out-of-radius');
  });

  it('rejects a ready building placed on a blocked cell (distinct reason)', () => {
    const w = baseWorld();
    markReadyToPlace(w, 0, 'NAPOWR');
    blockCells(w, 12, 9, 1, 1);
    expect(placeBuilding(w, 0, 'NAPOWR', 12, 9).reason).toBe('blocked');
  });
});

describe('checkPlacement fog gate (retail parity — no building on shrouded ground)', () => {
  // Build radius (adjacentRange) exceeds a building's Sight, so cells exist that are within the
  // player's build radius yet UNEXPLORED. Retail RA2 forbids constructing on shrouded ground; the
  // sim must mark such cells not-ok so (a) the ghost paints them uniformly red — no hidden-occupancy
  // leak — and (b) a placement click onto them is rejected (reason 'blocked'). NALASR is a 1x1, so a
  // single unexplored cell decides the whole footprint. In this fixture NACNST has adjacentRange=1
  // and NALASR none; we widen NALASR's radius so the leak annulus is reachable.
  function leakWorld(): { w: World; enemyBaseX: number } {
    const w = makeWorld(40, 40);
    // Local base at (5,5): SMCV spawn (advance reveals its sight-6 disc) then deploy in place.
    const mcv = spawn(w, 0, 'SMCV', 6, 6, 600);
    deployEntity(w, 0, mcv.id); // NACNST anchor (5,5)-(7,7)
    // A hidden ENEMY building far east, its footprint reserved exactly like a real building so the
    // occupancy grid would betray it if the fog gate were absent.
    const enemy = spawn(w, 1, 'NACNST', 15, 6, 1000);
    reserveFootprint(w, enemy, buildingDefOfEntity(w, enemy)!);
    // Widen the local build radius so the enemy column sits inside build radius but outside sight.
    (w.rules.buildings.get('NALASR') as { adjacentRange: number }).adjacentRange = 20;
    return { w, enemyBaseX: 15 };
  }

  it('marks an UNEXPLORED empty cell within build radius not-ok (mutation: drop explored → RED)', () => {
    const { w } = leakWorld();
    const emptyX = 15, emptyY = 12; // within radius, empty, and unexplored
    expect(isCellExplored(w, 0, emptyX, emptyY)).toBe(false);
    const r = checkPlacement(w, 0, 'NALASR', emptyX, emptyY);
    expect(r.adjacencyOk, 'the cell IS within the widened build radius').toBe(true);
    expect(r.perCellValidity[0]!.ok, 'unexplored empty cell is not-ok').toBe(false);
    expect(r.cellsOk).toBe(false);
    expect(r.ok).toBe(false);
    // MUTATION: revert the fog gate (checkPlacement ignores `explored`) and this empty cell reads
    // ok=true / cellsOk=true / ok=true — the ghost would paint it GREEN on shrouded ground.
  });

  it('the SAME cell EXPLORED becomes ok (explored is the only thing that changed)', () => {
    const { w } = leakWorld();
    const x = 15, y = 12;
    expect(checkPlacement(w, 0, 'NALASR', x, y).perCellValidity[0]!.ok).toBe(false); // unexplored
    reveal(w, 0, x, y, 1); // now explored
    const r = checkPlacement(w, 0, 'NALASR', x, y);
    expect(r.perCellValidity[0]!.ok, 'explored empty cell is ok').toBe(true);
    expect(r.cellsOk).toBe(true);
    expect(r.ok).toBe(true);
  });

  it('ANTI-LEAK: unexplored empty and unexplored hidden-enemy-occupied cells give IDENTICAL results', () => {
    // THE census property. The whole leak is that the ghost DISTINGUISHES an empty unexplored cell
    // from an enemy-occupied unexplored cell. With the fog gate both must be EQUAL (uniformly red),
    // so sliding the ghost over shroud reveals nothing about hidden occupancy.
    const { w } = leakWorld();
    const occX = 15, occY = 6;   // sits on the hidden enemy NACNST footprint
    const emptyX = 15, emptyY = 12; // same column, empty
    expect(isCellExplored(w, 0, occX, occY)).toBe(false);
    expect(isCellExplored(w, 0, emptyX, emptyY)).toBe(false);
    // Sanity: the occupancy grid genuinely differs between the two cells (the thing the gate hides).
    expect(w.game.global.occupancy[occY * w.width + occX]).not.toBe(0);
    expect(w.game.global.occupancy[emptyY * w.width + emptyX]).toBe(0);
    const rOcc = checkPlacement(w, 0, 'NALASR', occX, occY);
    const rEmpty = checkPlacement(w, 0, 'NALASR', emptyX, emptyY);
    // Uniformity: EQUAL results (both not-ok). This is the assertion the mutation must break.
    expect(rOcc.perCellValidity[0]!.ok).toBe(rEmpty.perCellValidity[0]!.ok);
    expect(rOcc.cellsOk).toBe(rEmpty.cellsOk);
    expect(rOcc.ok).toBe(rEmpty.ok);
    expect(rOcc.ok).toBe(false);
    expect(rEmpty.ok).toBe(false);
    // MUTATION: without the gate, rEmpty.ok=true but rOcc.ok=false — results DIVERGE and the ghost
    // reads out the hidden building. The equality above goes RED.
  });

  it('placeBuilding onto an unexplored footprint is REJECTED with reason blocked (UI cannot lie)', () => {
    const { w } = leakWorld();
    markReadyToPlace(w, 0, 'NALASR');
    const emptyX = 15, emptyY = 12;
    expect(isCellExplored(w, 0, emptyX, emptyY)).toBe(false);
    const res = placeBuilding(w, 0, 'NALASR', emptyX, emptyY);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('blocked'); // shroud is a cell-level (not radius) rejection
    // The ready flag is NOT consumed and no building spawned on shrouded ground.
    expect([...w.entities.valuesInOrder()].some((e) => e.owner === 0 && buildingDefOfEntity(w, e)?.typeName === 'NALASR')).toBe(false);
    expect(validateOccupancy(w)).toEqual([]);
  });

  it('explored-but-currently-FOGGED (full-fog) ground stays placeable — gate uses sticky explored, not visible', () => {
    const { w } = leakWorld();
    const x = 15, y = 12;
    reveal(w, 0, x, y, 1);       // mark explored (and momentarily visible)
    recomputeFog(w);              // rebuild `visible` from real sight: (15,12) is far from base -> not visible
    // Precondition: explored yet NOT currently visible (the "grey remembered terrain" case).
    expect(isCellExplored(w, 0, x, y)).toBe(true);
    const r = checkPlacement(w, 0, 'NALASR', x, y);
    // Retail allows building on explored ground even when it is currently fogged.
    expect(r.perCellValidity[0]!.ok).toBe(true);
    expect(r.ok).toBe(true);
  });
});

describe('occupancy maintenance', () => {
  it('removeBuilding frees the full footprint and keeps the invariant', () => {
    const w = makeWorld();
    const mcv = spawn(w, 0, 'SMCV', 10, 10, 600);
    const id = deployEntity(w, 0, mcv.id).buildingId;
    expect(validateOccupancy(w)).toEqual([]);
    expect(removeBuilding(w, id)).toBe(true);
    // Every former footprint cell is free.
    for (const c of foundationCells(9, 9, 3, 3)) {
      expect(w.game.global.occupancy[c.y * w.width + c.x]).toBe(0);
    }
    expect(validateOccupancy(w)).toEqual([]);
    expect(w.entities.get(id)).toBeUndefined();
  });

  it('validateOccupancy detects a stale (dangling) occupancy entry', () => {
    const w = makeWorld();
    const mcv = spawn(w, 0, 'SMCV', 10, 10, 600);
    const id = deployEntity(w, 0, mcv.id).buildingId;
    // Corrupt: delete the entity WITHOUT freeing occupancy.
    w.entities.delete(id);
    const problems = validateOccupancy(w);
    expect(problems.length).toBeGreaterThan(0);
  });

  it('validateOccupancy detects an under-reserved footprint', () => {
    const w = makeWorld();
    const mcv = spawn(w, 0, 'SMCV', 10, 10, 600);
    const id = deployEntity(w, 0, mcv.id).buildingId;
    // Corrupt: clear one footprint cell.
    w.game.global.occupancy[9 * w.width + 9] = 0;
    void id;
    expect(validateOccupancy(w).length).toBeGreaterThan(0);
  });

  it('holds the invariant across a scripted deploy/place/remove sequence', () => {
    const w = makeWorld(30, 30);
    const mcv = spawn(w, 0, 'SMCV', 15, 15, 600);
    const cy = deployEntity(w, 0, mcv.id).buildingId; // NACNST (14,14)-(16,16)
    markReadyToPlace(w, 0, 'NAPOWR');
    const p1 = placeBuilding(w, 0, 'NAPOWR', 17, 14).buildingId; // touch right
    markReadyToPlace(w, 0, 'NAPOWR');
    const p2 = placeBuilding(w, 0, 'NAPOWR', 14, 17).buildingId; // touch below
    expect(validateOccupancy(w)).toEqual([]);
    removeBuilding(w, p1);
    expect(validateOccupancy(w)).toEqual([]);
    // The freed cells can be reused.
    markReadyToPlace(w, 0, 'NAPOWR');
    const p3 = placeBuilding(w, 0, 'NAPOWR', 17, 14).buildingId;
    expect(p3).toBeGreaterThanOrEqual(0);
    expect(validateOccupancy(w)).toEqual([]);
    void cy; void p2;
  });
});

describe('buildings reject movement orders (cycle-10 FIX 1)', () => {
  // A deployed building is IMMOVABLE. Before the fix, applyMoveCommand only checked
  // exists/owner/dead, so a Con Yard accepted a MoveEntity, drove across the map, corrupted
  // unitOccupancy, and orphaned its footprint on death. AttackMove had the same gap for armed
  // defenses (guarded by isArmed only). These are the publicly reachable order paths.

  function deployConYard(w: World, px: number, cx: number, cy: number): number {
    const mcv = spawn(w, px, 'SMCV', cx, cy, 600);
    advance(w, withOrderIndices([{ kind: OrderKind.DeployEntity, playerIndex: px, entityId: mcv.id }]));
    // The deployed Con Yard is the only building owned by px near here; find it.
    for (const e of w.entities.valuesInOrder()) {
      if (buildingDefOfEntity(w, e) !== undefined && e.owner === px) return e.id;
    }
    throw new Error('no con yard');
  }

  it('rejects MoveEntity on a Con Yard: event emitted, no state change, occupancy intact', () => {
    const w = makeWorld();
    const cyId = deployConYard(w, 0, 10, 10); // NACNST anchor (9,9)-(11,11)
    const cy = w.entities.get(cyId)!;
    const beforeState = cy.state;
    const beforeCellX = cy.cellX;
    const beforeCellY = cy.cellY;
    const beforeSpeed = cy.moveSpeed;
    expect(validateOccupancy(w)).toEqual([]);
    const eventsBefore = w.events.length;

    advance(w, withOrderIndices([
      { kind: OrderKind.MoveEntity, playerIndex: 0, entityId: cyId, targetX: 2 * LEPTONS_PER_CELL + 128, targetY: 2 * LEPTONS_PER_CELL + 128 },
    ]));

    // A reject:move event was emitted...
    expect(w.events.slice(eventsBefore).some((e) => e.kind === 'reject:move')).toBe(true);
    // ...and NOTHING about the building changed.
    expect(cy.state).toBe(beforeState);
    expect(cy.cellX).toBe(beforeCellX);
    expect(cy.cellY).toBe(beforeCellY);
    expect(cy.moveSpeed).toBe(beforeSpeed);
    expect(cy.path).toHaveLength(0);
    // Occupancy invariant holds: the footprint is still reserved at the original anchor.
    expect(validateOccupancy(w)).toEqual([]);
  });

  it('rejects AttackMove on an armed defense (NALASR)', () => {
    const w = makeWorld();
    // Deploy a con yard so the base has radius, then hand-place NALASR (armed defense).
    deployConYard(w, 0, 10, 10);
    markReadyToPlace(w, 0, 'NALASR');
    const placed = placeBuilding(w, 0, 'NALASR', 12, 10);
    expect(placed.ok).toBe(true);
    const lasr = w.entities.get(placed.buildingId)!;
    // Sanity: NALASR must be genuinely armed (else we'd be testing the 'unarmed' path, not the
    // building-immovable gate). weaponOfEntity resolves its primaryWeapon in the fixture.
    expect(weaponOfEntity(w, lasr)).toBeDefined();
    const beforeState = lasr.state;
    const beforeMode = lasr.combatMode; // must NOT flip to AttackMove
    const eventsBefore = w.events.length;

    advance(w, withOrderIndices([
      { kind: OrderKind.AttackMove, playerIndex: 0, entityId: lasr.id, targetX: 2, targetY: 2 },
    ]));

    expect(w.events.slice(eventsBefore).some((e) => e.kind === 'reject:attackMove')).toBe(true);
    expect(lasr.state).toBe(beforeState);
    // The pre-fix bug set combatMode=AttackMove/combatTargetId=-1 BEFORE failing to path; the
    // fix rejects earlier so the building keeps its resting combat task untouched.
    expect(lasr.combatMode).toBe(beforeMode);
    expect(lasr.path).toHaveLength(0);
    expect(validateOccupancy(w)).toEqual([]);
  });

  it('chaos invariant: unitOccupancy total == live mobile-unit count after a move-spam on a building', () => {
    const w = makeWorld(30, 30);
    // Two real mobile units + a deployed building. The building must NOT contribute to unitOccupancy.
    const t0 = spawn(w, 0, 'HTNK', 3, 3, 400);
    const t1 = spawn(w, 0, 'HTNK', 5, 5, 400);
    const cyId = deployConYard(w, 0, 15, 15);

    // Count live mobile units (buildingDefOfEntity === undefined, not Dead).
    function liveMobile(): number {
      let n = 0;
      for (const e of w.entities.valuesInOrder()) {
        if (e.state !== EntityState.Dead && buildingDefOfEntity(w, e) === undefined) n++;
      }
      return n;
    }
    // Sum the unit-occupancy grid.
    function occTotal(): number {
      let n = 0;
      for (let y = 0; y < w.height; y++) for (let x = 0; x < w.width; x++) n += unitCountAt(w, x, y);
      return n;
    }

    // Spam MoveEntity at the building for many ticks; it must be rejected every time.
    for (let i = 0; i < 20; i++) {
      advance(w, withOrderIndices([
        { kind: OrderKind.MoveEntity, playerIndex: 0, entityId: cyId, targetX: (i % 10) * LEPTONS_PER_CELL + 128, targetY: 128 },
      ]));
    }
    expect(occTotal()).toBe(liveMobile()); // 2 tanks; the building never entered the grid
    expect(validateOccupancy(w)).toEqual([]);
    void t0; void t1;
  });

  it('building death frees its footprint at the ORIGINAL anchor (a rejected move never moved it)', () => {
    const w = makeWorld();
    const cyId = deployConYard(w, 0, 10, 10); // anchor (9,9)-(11,11)
    const cy = w.entities.get(cyId)!;
    const anchorX = cy.cellX; // deploy-time cell (top-left anchor of the 3x3 footprint)
    const anchorY = cy.cellY;
    // Attempt to move it (rejected), then let many ticks pass. Pre-fix the building would have
    // driven several cells away by now; on death freeFootprint would then clear the MOVED cell and
    // orphan the original anchor. Advancing enough ticks makes that divergence observable.
    advance(w, withOrderIndices([
      { kind: OrderKind.MoveEntity, playerIndex: 0, entityId: cyId, targetX: 2 * LEPTONS_PER_CELL + 128, targetY: 2 * LEPTONS_PER_CELL + 128 },
    ]));
    for (let i = 0; i < 30; i++) advance(w, []);
    // The building never moved: its anchor cell is unchanged.
    expect(cy.cellX).toBe(anchorX);
    expect(cy.cellY).toBe(anchorY);
    // Now remove it; the freed cells must be the ORIGINAL footprint, not a moved one.
    expect(removeBuilding(w, cyId)).toBe(true);
    for (const c of foundationCells(9, 9, 3, 3)) {
      expect(w.game.global.occupancy[c.y * w.width + c.x]).toBe(0);
    }
    expect(validateOccupancy(w)).toEqual([]);
  });
});

describe('determinism', () => {
  it('shuffled order of independent deploy/place orders yields the same hash', () => {
    // Two players, each deploys an MCV and places a power plant. The orders are
    // independent (different players / cells), so any permutation must resolve to
    // the same world by the deterministic (playerIndex, orderIndex) sort.
    function build(order: 'ab' | 'ba'): number {
      const w = makeWorld(40, 40);
      // Pre-place a conyard for each player so PlaceBuilding has radius.
      const m0 = spawn(w, 0, 'SMCV', 10, 10, 600);
      deployEntity(w, 0, m0.id);
      const m1 = spawn(w, 1, 'SMCV', 30, 30, 600);
      deployEntity(w, 1, m1.id);
      markReadyToPlace(w, 0, 'NAPOWR');
      markReadyToPlace(w, 1, 'NAPOWR');
      const oA: OrderDraft = { kind: OrderKind.PlaceBuilding, playerIndex: 0, typeName: 'NAPOWR', cellX: 12, cellY: 10 };
      const oB: OrderDraft = { kind: OrderKind.PlaceBuilding, playerIndex: 1, typeName: 'NAPOWR', cellX: 32, cellY: 30 };
      const raw = order === 'ab' ? [oA, oB] : [oB, oA];
      advance(w, withOrderIndices(raw));
      return hashWorld(w);
    }
    expect(build('ab')).toBe(build('ba'));
  });

  it('deploy + place via advance() are reflected in the world hash', () => {
    const w = makeWorld();
    const before = hashWorld(w);
    const mcv = spawn(w, 0, 'SMCV', 10, 10, 600);
    advance(w, withOrderIndices([{ kind: OrderKind.DeployEntity, playerIndex: 0, entityId: mcv.id }]));
    const afterDeploy = hashWorld(w);
    expect(afterDeploy).not.toBe(before);
    // The occupancy grid changed, so a fresh world without the building differs.
    const fresh = makeWorld();
    expect(hashWorld(fresh)).not.toBe(afterDeploy);
  });
});

describe('advance() integration', () => {
  it('DeployEntity order deploys and records a ConstructionComplete event', () => {
    const w = makeWorld();
    const mcv = spawn(w, 0, 'SMCV', 10, 10, 600);
    advance(w, withOrderIndices([{ kind: OrderKind.DeployEntity, playerIndex: 0, entityId: mcv.id }]));
    expect([...w.entities.valuesInOrder()].some((e) => buildingDefOfEntity(w, e)?.typeName === 'NACNST')).toBe(true);
    expect(w.events.some((e) => e.kind === CONSTRUCTION_EVENTS.ConstructionComplete)).toBe(true);
  });

  it('a failed DeployEntity order records both CannotDeploy and a reject event', () => {
    const w = makeWorld();
    const tank = spawn(w, 0, 'HTNK', 10, 10, 400);
    advance(w, withOrderIndices([{ kind: OrderKind.DeployEntity, playerIndex: 0, entityId: tank.id }]));
    expect(w.events.some((e) => e.kind === CONSTRUCTION_EVENTS.CannotDeploy)).toBe(true);
    expect(w.events.some((e) => e.kind === 'reject:deploy')).toBe(true);
    // Entity survived.
    expect(w.entities.get(tank.id)).toBeDefined();
  });

  it('PlaceBuilding order places a ready building through advance()', () => {
    const w = makeWorld();
    const mcv = spawn(w, 0, 'SMCV', 10, 10, 600);
    advance(w, withOrderIndices([{ kind: OrderKind.DeployEntity, playerIndex: 0, entityId: mcv.id }]));
    markReadyToPlace(w, 0, 'NAPOWR');
    advance(w, withOrderIndices([{ kind: OrderKind.PlaceBuilding, playerIndex: 0, typeName: 'NAPOWR', cellX: 12, cellY: 9 }]));
    expect([...w.entities.valuesInOrder()].some((e) => buildingDefOfEntity(w, e)?.typeName === 'NAPOWR')).toBe(true);
    expect(validateOccupancy(w)).toEqual([]);
  });
});
