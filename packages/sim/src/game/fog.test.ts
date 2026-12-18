import { describe, it, expect } from 'vitest';
import { World, createWorld, Terrain, EntityState, type SimMapData } from '../world/world.js';
import { advance } from '../world/advance.js';
import { OrderKind, withOrderIndices } from '../orders/orders.js';
import {
  createPlayerFog,
  fogWordCount,
  fogBit,
  revealDisc,
  recomputeFog,
  isCellVisible,
  isCellExplored,
  sightOfEntity,
  type PlayerFogGrids,
} from './fog.js';
import {
  type SimGameRules,
  type SimBuildingDef,
  type SimUnitDef,
} from './rules.js';
import { attackEntity } from './combat.js';

// FOG OF WAR unit tests (Stage 3). Cover: bit-grid packing, the deterministic reveal
// circle at several radii, visibility state transitions (visible cleared each tick,
// explored sticky), building footprint reveal, neutral entities revealing nothing, and
// order rejection on a fogged target.

function flatMap(w: number, h: number): SimMapData {
  return { width: w, height: h, cells: new Uint8Array(w * h).fill(Terrain.Clear) };
}

/** Count set bits in a packed grid (for span assertions). */
function popcount(words: Uint32Array): number {
  let n = 0;
  for (const w of words) {
    let v = w >>> 0;
    while (v) {
      v &= v - 1;
      n++;
    }
  }
  return n;
}

/** All (x,y) cells set in a grid over a w*h map. */
function setCells(fog: Uint32Array, w: number, h: number): Set<string> {
  const s = new Set<string>();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (fogBit(fog, y * w + x)) s.add(`${x},${y}`);
  }
  return s;
}

// ---------------------------------------------------------------------------
// Rules fixture with explicit Sight radii.
// ---------------------------------------------------------------------------
function unitDef(p: Partial<SimUnitDef> & Pick<SimUnitDef, 'typeName'>): SimUnitDef {
  return {
    cost: 100, strength: 100, speed: 6, sight: 4, techLevel: 1, prerequisites: [],
    buildTimeMultiplierFx: 65536,
    isInfantry: false, hasTurret: false, isHarvester: false, armor: 0,
    primaryWeapon: '', secondaryWeapon: '', guardRangeLeptons: 0, vetHasRof: false, eliteHasRof: false, vetHasStronger: false, eliteHasStronger: false, vetHasFirepower: false, eliteHasFirepower: false, vetHasFaster: false, eliteHasFaster: false, ...p,
  };
}
function buildingDef(p: Partial<SimBuildingDef> & Pick<SimBuildingDef, 'typeName'>): SimBuildingDef {
  return {
    cost: 550, strength: 450, power: 0, powered: false, storage: 0, foundation: { w: 1, h: 1 },
    buildCat: '', adjacentRange: 3, factoryKind: 'none', sight: 5, isBaseNormal: true,
    isConYard: false, isRefinery: false, freeUnit: '', techLevel: 1, prerequisites: [],
    buildTimeMultiplierFx: 65536,
    armor: 0, primaryWeapon: '', secondaryWeapon: '', ...p,
  };
}
function rules(): SimGameRules {
  const buildings = new Map<string, SimBuildingDef>();
  buildings.set('BASE', buildingDef({ typeName: 'BASE', foundation: { w: 2, h: 2 }, sight: 3 }));
  const units = new Map<string, SimUnitDef>();
  units.set('SCOUT', unitDef({ typeName: 'SCOUT', sight: 4, primaryWeapon: 'GUN' }));
  units.set('BLIND', unitDef({ typeName: 'BLIND', sight: 0 }));
  return {
    general: {
      buildSpeedFx: 0, refundPercent: 0, growthRateFx: 0, tiberiumGrows: false,
      oreValuePerBail: 0, baseUnit: '', harvesterUnit: '',
      veteranRatioFx: 0, veteranCombatFx: 0, veteranSpeedFx: 0,
      veteranArmorFx: 91750,
      veteranRofFx: 42598,
      lowPowerPenaltyModifierFx: 0,
      minLowPowerProductionSpeedFx: 65536,
      maxLowPowerProductionSpeedFx: 65536,
      multipleFactoryFx: 65536,
    },
    buildings, units,
    weapons: new Map([['GUN', { name: 'GUN', damage: 10, rof: 10, rangeLeptons: 512, minRangeLeptons: 0, burst: 1, warhead: 'W', projectile: '' }]]),
    warheads: new Map([['W', { name: 'W', versesByArmor: new Array(11).fill(100), spreadLeptons: 0, cellSpreadLeptons: 0 }]]),
    projectiles: new Map(),
  };
}

// ---------------------------------------------------------------------------
// Bit-grid packing.
// ---------------------------------------------------------------------------
describe('fog bit-grid packing', () => {
  it('fogWordCount rounds up to whole 32-bit words', () => {
    expect(fogWordCount(0)).toBe(0);
    expect(fogWordCount(1)).toBe(1);
    expect(fogWordCount(32)).toBe(1);
    expect(fogWordCount(33)).toBe(2);
    expect(fogWordCount(64)).toBe(2);
    expect(fogWordCount(65)).toBe(3);
  });

  it('createPlayerFog is zeroed and sized to the map', () => {
    const fog = createPlayerFog(10, 10);
    expect(fog.explored).toHaveLength(fogWordCount(100));
    expect(fog.visible).toHaveLength(fogWordCount(100));
    expect(popcount(fog.explored)).toBe(0);
    expect(popcount(fog.visible)).toBe(0);
  });

  it('fogBit reads out-of-range indices as false (no crash)', () => {
    const fog = createPlayerFog(4, 4);
    expect(fogBit(fog.visible, -1)).toBe(false);
    expect(fogBit(fog.visible, 9999)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Reveal circle math.
// ---------------------------------------------------------------------------
describe('revealDisc — deterministic integer circle', () => {
  function discCells(cx: number, cy: number, r: number, w = 21, h = 21): Set<string> {
    const fog: PlayerFogGrids = createPlayerFog(w, h);
    revealDisc(fog, w, h, cx, cy, r);
    return setCells(fog.visible, w, h);
  }

  it('radius 0 reveals only the center cell', () => {
    const cells = discCells(10, 10, 0);
    expect(cells).toEqual(new Set(['10,10']));
  });

  it('radius 1 reveals the center + 4 orthogonal neighbors (pl+shape, dx^2+dy^2<=1)', () => {
    const cells = discCells(10, 10, 1);
    expect(cells).toEqual(new Set(['10,10', '9,10', '11,10', '10,9', '10,11']));
  });

  it('radius 2 reveals a 13-cell disc (the classic dx^2+dy^2<=4 shape)', () => {
    // Rows: y=-2 -> dx in {0}; y=-1 -> dx in {-1,0,1}; y=0 -> dx in {-2..2}; symmetric.
    const cells = discCells(10, 10, 2);
    expect(cells.size).toBe(13);
    // Corner (2,2) is dist^2=8 > 4 -> excluded; edge (2,0) is included.
    expect(cells.has('12,10')).toBe(true);
    expect(cells.has('12,12')).toBe(false);
    expect(cells.has('11,11')).toBe(true); // dist^2=2 <= 4
  });

  it('reveal is symmetric about the center (mirror invariance)', () => {
    const r = 5;
    const cells = discCells(10, 10, r);
    for (const c of cells) {
      const [x, y] = c.split(',').map(Number) as [number, number];
      const mx = 20 - x; // mirror across cx=10
      const my = 20 - y;
      expect(cells.has(`${mx},${y}`), `x-mirror of ${c}`).toBe(true);
      expect(cells.has(`${x},${my}`), `y-mirror of ${c}`).toBe(true);
      expect(cells.has(`${mx},${my}`), `xy-mirror of ${c}`).toBe(true);
    }
  });

  it('every revealed cell is within euclidean radius (dx^2+dy^2 <= r^2)', () => {
    for (const r of [3, 4, 6, 8]) {
      const cells = discCells(10, 10, r);
      for (const c of cells) {
        const [x, y] = c.split(',').map(Number) as [number, number];
        const dx = x - 10;
        const dy = y - 10;
        expect(dx * dx + dy * dy, `${c} within r=${r}`).toBeLessThanOrEqual(r * r);
      }
      // And a cell just outside the axis is NOT revealed.
      expect(cells.has(`${10 + r + 1},10`)).toBe(false);
      expect(cells.has(`${10 + r},10`)).toBe(true); // exact axis edge included
    }
  });

  it('clips to map bounds at a corner (no out-of-bounds writes)', () => {
    const w = 6, h = 6;
    const fog = createPlayerFog(w, h);
    revealDisc(fog, w, h, 0, 0, 3); // centered at the corner
    const cells = setCells(fog.visible, w, h);
    for (const c of cells) {
      const [x, y] = c.split(',').map(Number) as [number, number];
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(w);
      expect(y).toBeLessThan(h);
    }
    expect(cells.has('0,0')).toBe(true);
  });

  it('sets BOTH visible and explored bits', () => {
    const fog = createPlayerFog(9, 9);
    revealDisc(fog, 9, 9, 4, 4, 2);
    expect(setCells(fog.visible, 9, 9)).toEqual(setCells(fog.explored, 9, 9));
  });
});

// ---------------------------------------------------------------------------
// sightOfEntity + recomputeFog behavior over a live world.
// ---------------------------------------------------------------------------
function spawn(world: World, player: number, type: string, x: number, y: number): void {
  advance(world, withOrderIndices([
    { kind: OrderKind.SpawnEntity, playerIndex: player, typeName: type, cellX: x, cellY: y, facing: 0, hp: 100 },
  ]));
}

describe('recomputeFog over a world', () => {
  it('sightOfEntity reads the def Sight (unit and building)', () => {
    const world = createWorld({ map: flatMap(20, 20), seed: 1, playerCount: 2, rules: rules() });
    spawn(world, 0, 'SCOUT', 5, 5);
    const e = [...world.entities.valuesInOrder()][0]!;
    expect(sightOfEntity(world, e)).toBe(4);
  });

  it('a unit reveals a disc of its Sight radius to its OWNER only', () => {
    const world = createWorld({ map: flatMap(20, 20), seed: 1, playerCount: 2, rules: rules() });
    spawn(world, 0, 'SCOUT', 10, 10); // sight 4
    // recomputeFog already ran at the end of the spawn tick.
    expect(isCellVisible(world, 0, 10, 10)).toBe(true);
    expect(isCellVisible(world, 0, 14, 10)).toBe(true); // axis edge dist 4
    expect(isCellVisible(world, 0, 15, 10)).toBe(false); // just outside
    // Player 1 sees nothing (owns no revealing entity).
    expect(isCellVisible(world, 1, 10, 10)).toBe(false);
    expect(isCellExplored(world, 1, 10, 10)).toBe(false);
  });

  it('a Sight-0 unit reveals only its own cell', () => {
    const world = createWorld({ map: flatMap(12, 12), seed: 1, playerCount: 2, rules: rules() });
    spawn(world, 0, 'BLIND', 6, 6);
    expect(isCellVisible(world, 0, 6, 6)).toBe(true);
    expect(isCellVisible(world, 0, 7, 6)).toBe(false);
    expect(isCellVisible(world, 0, 5, 6)).toBe(false);
  });

  it('a building reveals from EVERY footprint cell (2x2 blob)', () => {
    const world = createWorld({ map: flatMap(24, 24), seed: 1, playerCount: 2, rules: rules() });
    // Spawn a building type via SpawnEntity (debug path) at its top-left cell.
    spawn(world, 0, 'BASE', 10, 10); // 2x2, sight 3
    // The right footprint cell (11,10) reveals sight-3 to the right: (11+3,10)=(14,10).
    expect(isCellVisible(world, 0, 14, 10)).toBe(true);
    // The bottom-right footprint cell (11,11) reveals down to (11,14).
    expect(isCellVisible(world, 0, 11, 14)).toBe(true);
    // A single-cell sight-3 from (10,10) would NOT reach (14,10) — proving footprint reveal.
  });

  it('VISIBLE is recomputed each tick (a moved unit stops lighting its old cell)', () => {
    const world = createWorld({ map: flatMap(30, 30), seed: 1, playerCount: 2, rules: rules() });
    spawn(world, 0, 'SCOUT', 5, 5);
    expect(isCellVisible(world, 0, 5, 5)).toBe(true);
    const e = [...world.entities.valuesInOrder()][0]!;
    // Move it far away and advance enough ticks to arrive.
    advance(world, withOrderIndices([
      { kind: OrderKind.MoveEntity, playerIndex: 0, entityId: e.id, targetX: 25 * 256 + 128, targetY: 25 * 256 + 128 },
    ]));
    for (let i = 0; i < 400 && (e.cellX !== 25 || e.cellY !== 25); i++) advance(world, []);
    // Old origin cell no longer visible; explored remembers it.
    expect(isCellVisible(world, 0, 5, 5)).toBe(false);
    expect(isCellExplored(world, 0, 5, 5)).toBe(true);
    // New position IS visible.
    expect(isCellVisible(world, 0, e.cellX, e.cellY)).toBe(true);
  });

  it('EXPLORED is sticky: cleared visibility keeps the explored bit', () => {
    const world = createWorld({ map: flatMap(16, 16), seed: 1, playerCount: 2, rules: rules() });
    spawn(world, 0, 'SCOUT', 8, 8);
    expect(isCellExplored(world, 0, 8, 8)).toBe(true);
    // Kill the unit (set Dead) then recompute: visible clears, explored persists.
    const e = [...world.entities.valuesInOrder()][0]!;
    e.state = EntityState.Dead;
    recomputeFog(world);
    expect(isCellVisible(world, 0, 8, 8)).toBe(false);
    expect(isCellExplored(world, 0, 8, 8)).toBe(true);
  });

  it('a neutral (owner -1) entity reveals nothing', () => {
    const world = createWorld({ map: flatMap(16, 16), seed: 1, playerCount: 2, rules: rules() });
    spawn(world, 0, 'SCOUT', 8, 8);
    // Manually reassign to neutral and recompute.
    const e = [...world.entities.valuesInOrder()][0]!;
    e.owner = -1;
    recomputeFog(world);
    expect(isCellVisible(world, 0, 8, 8)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Order rejection on a fogged target.
// ---------------------------------------------------------------------------
describe('AttackEntity rejects a fogged enemy target', () => {
  it('rejects when the enemy target is NOT visible to the attacker', () => {
    const world = createWorld({ map: flatMap(60, 60), seed: 1, playerCount: 2, rules: rules() });
    // Attacker for p0 near a corner; enemy for p1 far away (out of sight).
    spawn(world, 0, 'SCOUT', 5, 5);
    spawn(world, 1, 'SCOUT', 55, 55);
    const attacker = [...world.entities.valuesInOrder()].find((e) => e.owner === 0)!;
    const enemy = [...world.entities.valuesInOrder()].find((e) => e.owner === 1)!;
    expect(isCellVisible(world, 0, enemy.cellX, enemy.cellY)).toBe(false);
    const res = attackEntity(world, 0, attacker.id, enemy.id);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('fogged');
  });

  it('allows the attack once the enemy target IS visible', () => {
    const world = createWorld({ map: flatMap(20, 20), seed: 1, playerCount: 2, rules: rules() });
    spawn(world, 0, 'SCOUT', 10, 10); // sight 4
    spawn(world, 1, 'SCOUT', 12, 10); // within p0 sight
    const attacker = [...world.entities.valuesInOrder()].find((e) => e.owner === 0)!;
    const enemy = [...world.entities.valuesInOrder()].find((e) => e.owner === 1)!;
    expect(isCellVisible(world, 0, enemy.cellX, enemy.cellY)).toBe(true);
    const res = attackEntity(world, 0, attacker.id, enemy.id);
    expect(res.ok).toBe(true);
  });
});
