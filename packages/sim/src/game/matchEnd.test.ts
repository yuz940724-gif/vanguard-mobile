import { describe, it, expect } from 'vitest';
import { createWorld, Terrain, EntityState, type SimMapData, type Entity, World } from '../world/world.js';
import { advance } from '../world/advance.js';
import { hashWorld } from '../world/hashWorld.js';
import { OrderKind, withOrderIndices, type OrderDraft, type Order } from '../orders/orders.js';
import {
  isPlayerEliminated,
  isPlayerDefeated,
  hasBaseOrSeed,
  runMatchEndSystem,
  MATCH_END_EVENTS,
} from './matchEnd.js';
import { killEntity } from './combat.js';
import { deployEntity, buildingDefOfEntity } from './construction.js';
import {
  type SimGameRules,
  type SimBuildingDef,
  type SimUnitDef,
  type SimGeneralRules,
} from './rules.js';

// MATCH END — per-player elimination + match-over/winner decision (game/matchEnd.ts).
// ============================================================================
// Reuses the construction.test.ts synthetic-rules pattern: a Construction Yard the SMCV
// deploys into, a BaseNormal power plant, and a plain HTNK vehicle (units-only, not a
// structure-in-waiting). No game install needed.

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
    cost: 1000, strength: 1000, power: 0, powered: false, storage: 0, foundation: { w: 1, h: 1 },
    buildCat: '', adjacentRange: 3, factoryKind: 'none', sight: 5, isBaseNormal: true,
    isConYard: false, isRefinery: false, freeUnit: '', techLevel: 1, prerequisites: [],
    buildTimeMultiplierFx: 65536,
    armor: 0, primaryWeapon: '', secondaryWeapon: '', ...partial,
  };
}

function unit(partial: Partial<SimUnitDef> & Pick<SimUnitDef, 'typeName'>): SimUnitDef {
  return {
    cost: 1000, strength: 1000, speed: 5, techLevel: 1, prerequisites: [], buildTimeMultiplierFx: 65536, isInfantry: false,
    hasTurret: false, isHarvester: false, armor: 0, primaryWeapon: '', secondaryWeapon: '',
    guardRangeLeptons: 0, sight: 6, vetHasRof: false, eliteHasRof: false, vetHasStronger: false, eliteHasStronger: false, vetHasFirepower: false, eliteHasFirepower: false, vetHasFaster: false, eliteHasFaster: false, ...partial,
  };
}

function makeRules(): SimGameRules {
  const buildings = new Map<string, SimBuildingDef>();
  buildings.set('NACNST', building({
    typeName: 'NACNST', strength: 1000, foundation: { w: 3, h: 3 },
    factoryKind: 'building', isConYard: true, isBaseNormal: true, adjacentRange: 1,
  }));
  buildings.set('NAPOWR', building({
    typeName: 'NAPOWR', strength: 750, foundation: { w: 2, h: 2 }, power: 200,
    isBaseNormal: true, adjacentRange: 3,
  }));
  const units = new Map<string, SimUnitDef>();
  units.set('SMCV', unit({ typeName: 'SMCV', strength: 600, deploysInto: 'NACNST' }));
  units.set('HTNK', unit({ typeName: 'HTNK', strength: 450 })); // plain vehicle, not deployable
  return { general: GENERAL, buildings, units, weapons: new Map(), warheads: new Map(), projectiles: new Map() };
}

function flatMap(w: number, h: number): SimMapData {
  return { width: w, height: h, cells: new Uint8Array(w * h).fill(Terrain.Clear) };
}

function makeWorld(playerCount = 2): World {
  return createWorld({
    map: flatMap(24, 24), seed: 7, playerCount, startingCredits: 10000, rules: makeRules(),
  });
}

/**
 * Insert a raw entity DIRECTLY into the store (no advance()). Used in setup so building a
 * board over several calls never runs the match-end pass mid-setup and prematurely defeats a
 * player that has not been given its assets yet. Buildings reserve their footprint occupancy;
 * plain units are placed without occupancy (mirroring the debug SpawnEntity path in advance.ts).
 */
function spawn(world: World, playerIndex: number, typeName: string, cellX: number, cellY: number, hp = 500): Entity {
  const typeId = world.types.intern(typeName);
  const id = world.allocEntityId();
  const half = 128; // LEPTONS_PER_CELL/2 for the 256-lepton cell
  const e = {
    id, typeId, owner: playerIndex, cellX, cellY,
    posX: cellX * 256 + half, posY: cellY * 256 + half,
    facing: 0, turretFacing: 0, hp, state: EntityState.Idle,
    hasTarget: false, targetX: 0, targetY: 0, path: [] as number[], pathIndex: 0, moveSpeed: 0,
    combatMode: 0, combatTargetId: -1, weaponCooldown: 0, veterancy: 0, veterancyPoints: 0,
    lastAttackerId: -1, leashX: -1, leashY: -1,
  } as Entity;
  world.entities.set(id, e);
  const def = buildingDefOfEntity(world, e);
  if (def !== undefined) {
    // Reserve the footprint so occupancy/removal paths behave as they do for real buildings.
    for (let dy = 0; dy < def.foundation.h; dy++) {
      for (let dx = 0; dx < def.foundation.w; dx++) {
        const cx = cellX + dx, cy = cellY + dy;
        if (world.inBounds(cx, cy)) world.game.global.occupancy[cy * world.width + cx] = (id + 1) & 0xffff;
      }
    }
  }
  return e;
}

/** Events of a given kind appended to the world. */
function eventsOfKind(world: World, kind: string): { tick: number; detail: string }[] {
  return world.events.filter((e) => e.kind === kind).map((e) => ({ tick: e.tick, detail: e.detail }));
}

describe('match end — elimination detection', () => {
  it('hasBaseOrSeed: a building or MCV counts; a plain unit does not', () => {
    const w = makeWorld();
    spawn(w, 0, 'NAPOWR', 2, 2); // building
    spawn(w, 1, 'HTNK', 18, 18); // plain vehicle
    expect(hasBaseOrSeed(w, 0)).toBe(true);
    expect(hasBaseOrSeed(w, 1)).toBe(false);
    const w2 = makeWorld();
    spawn(w2, 1, 'SMCV', 5, 5, 600); // deployable base-seed
    expect(hasBaseOrSeed(w2, 1)).toBe(true);
  });

  it('a NEVER-established player (units only, no base) is NOT eliminated', () => {
    // Guards the whole unit-only test surface: a player that never held a structure is not
    // "in the match" and is never spuriously defeated even with zero buildings.
    const w = makeWorld();
    spawn(w, 0, 'NAPOWR', 2, 2);
    spawn(w, 1, 'HTNK', 18, 18);
    for (let i = 0; i < 3; i++) advance(w, []);
    expect(isPlayerDefeated(w, 1)).toBe(false);
    expect(w.game.players[1]!.established).toBe(false);
    expect(w.game.global.matchOver).toBe(false);
  });

  it('destroying the LAST building defeats the player (units remain, but it is out)', () => {
    const w = makeWorld();
    spawn(w, 0, 'NAPOWR', 2, 2);
    const p1building = spawn(w, 1, 'NAPOWR', 18, 18);
    const p1tank = spawn(w, 1, 'HTNK', 16, 16); // survives the base loss
    advance(w, []);
    expect(isPlayerDefeated(w, 1)).toBe(false);

    // Destroy P1's only building; the match-end system (runs in advance's last slot) latches it.
    killEntity(w, p1building.id, -1);
    advance(w, []);

    expect(isPlayerDefeated(w, 1)).toBe(true);
    // The surviving tank entity is untouched — a defeated player's units stay on the map.
    expect(w.entities.get(p1tank.id)?.state).toBe(EntityState.Idle);
    const defeatedEvents = eventsOfKind(w, MATCH_END_EVENTS.PlayerDefeated);
    expect(defeatedEvents.some((e) => e.detail === 'p1')).toBe(true);
  });

  it('an undeployed MCV counts as a structure-in-waiting: NOT defeated with zero buildings', () => {
    const w = makeWorld();
    spawn(w, 0, 'NAPOWR', 2, 2); // keep P0 alive so the match does not end
    // P1 has NO building but owns an SMCV (deploysInto NACNST) => not yet defeated.
    spawn(w, 1, 'SMCV', 18, 18, 600);
    advance(w, []);
    expect(isPlayerEliminated(w, 1)).toBe(false);
    expect(isPlayerDefeated(w, 1)).toBe(false);
    expect(w.game.global.matchOver).toBe(false);
  });

  it('deploy-after-losing-base keeps the player in: lose all buildings but MCV redeploys a base', () => {
    const w = makeWorld();
    spawn(w, 0, 'NAPOWR', 2, 2); // opponent stays alive
    const p1building = spawn(w, 1, 'NAPOWR', 18, 18);
    const mcv = spawn(w, 1, 'SMCV', 15, 15, 600); // packed MCV kept in reserve
    advance(w, []);
    expect(isPlayerDefeated(w, 1)).toBe(false);

    // Lose the base — but the MCV keeps P1 in the game (never defeated).
    killEntity(w, p1building.id, -1);
    advance(w, []);
    expect(isPlayerDefeated(w, 1)).toBe(false); // MCV = structure-in-waiting

    // Redeploy the MCV into a fresh Construction Yard: P1 has a building again, still in.
    deployEntity(w, 1, mcv.id);
    advance(w, []);
    expect(isPlayerDefeated(w, 1)).toBe(false);
    expect([...w.entities.valuesInOrder()].some(
      (e) => e.owner === 1 && buildingDefOfEntity(w, e)?.typeName === 'NACNST',
    )).toBe(true);
  });
});

describe('match end — orders rejected after defeat', () => {
  it("a defeated player's orders are rejected; a survivor's are still applied", () => {
    const w = makeWorld();
    spawn(w, 0, 'NAPOWR', 2, 2);
    const p1building = spawn(w, 1, 'NAPOWR', 18, 18);
    const p1tank = spawn(w, 1, 'HTNK', 16, 16);
    advance(w, []); // establish both players
    killEntity(w, p1building.id, -1);
    advance(w, []); // latches P1 defeated
    expect(isPlayerDefeated(w, 1)).toBe(true);

    const before = w.events.length;
    // P1 (defeated) tries to move its surviving tank — must be rejected, no path assigned.
    advance(w, withOrderIndices([
      { kind: OrderKind.MoveEntity, playerIndex: 1, entityId: p1tank.id, targetX: 100, targetY: 100 } as OrderDraft,
    ]));
    const rejects = w.events.slice(before).filter((e) => e.kind === 'reject:defeated');
    expect(rejects.length).toBe(1);
    const tank = w.entities.get(p1tank.id)!;
    expect(tank.state).toBe(EntityState.Idle); // never started moving
    expect(tank.hasTarget).toBe(false);
  });

  it("the surviving player can still issue orders after match-over (mop-up)", () => {
    const w = makeWorld();
    const p0building = spawn(w, 0, 'NAPOWR', 2, 2);
    void p0building;
    const p0tank = spawn(w, 0, 'HTNK', 4, 4);
    const p1building = spawn(w, 1, 'NAPOWR', 18, 18);
    advance(w, []); // establish both players
    killEntity(w, p1building.id, -1);
    advance(w, []); // P1 defeated, match over, winner 0
    expect(w.game.global.matchOver).toBe(true);
    expect(w.game.global.winner).toBe(0);

    // P0 (the winner, not defeated) can still move a unit — spectate/mop-up is allowed.
    advance(w, withOrderIndices([
      { kind: OrderKind.MoveEntity, playerIndex: 0, entityId: p0tank.id, targetX: 8 * 256, targetY: 8 * 256 } as OrderDraft,
    ]));
    const rejects = w.events.filter((e) => e.kind === 'reject:defeated' && e.detail.startsWith('p0'));
    expect(rejects.length).toBe(0);
  });
});

describe('match end — match over + winner', () => {
  it('sole survivor wins when the other player is eliminated', () => {
    const w = makeWorld();
    spawn(w, 0, 'NAPOWR', 2, 2);
    const p1building = spawn(w, 1, 'NAPOWR', 18, 18);
    advance(w, []);
    expect(w.game.global.matchOver).toBe(false);
    expect(w.game.global.winner).toBe(-1);

    killEntity(w, p1building.id, -1);
    advance(w, []);
    expect(w.game.global.matchOver).toBe(true);
    expect(w.game.global.winner).toBe(0);
    const overEvents = eventsOfKind(w, MATCH_END_EVENTS.MatchOver);
    expect(overEvents.length).toBe(1);
    expect(overEvents[0]!.detail).toBe('winner=0');
  });

  it('simultaneous elimination of the last two players is a DRAW (winner -1)', () => {
    const w = makeWorld();
    const b0 = spawn(w, 0, 'NAPOWR', 2, 2);
    const b1 = spawn(w, 1, 'NAPOWR', 18, 18);
    advance(w, []);
    // Kill BOTH last buildings before running the match-end pass this tick.
    killEntity(w, b0.id, -1);
    killEntity(w, b1.id, -1);
    advance(w, []);
    expect(isPlayerDefeated(w, 0)).toBe(true);
    expect(isPlayerDefeated(w, 1)).toBe(true);
    expect(w.game.global.matchOver).toBe(true);
    expect(w.game.global.winner).toBe(-1); // mutual destruction
  });

  it('the match-over + winner latch is write-once (does not re-decide as the sim runs on)', () => {
    const w = makeWorld();
    spawn(w, 0, 'NAPOWR', 2, 2);
    const p1building = spawn(w, 1, 'NAPOWR', 18, 18);
    advance(w, []); // establish both players
    killEntity(w, p1building.id, -1);
    advance(w, []);
    expect(w.game.global.winner).toBe(0);
    // Even if P0 later loses its base too, the decided winner never changes (latch).
    const p0building = [...w.entities.valuesInOrder()].find(
      (e) => e.owner === 0 && buildingDefOfEntity(w, e) !== undefined,
    )!;
    killEntity(w, p0building.id, -1);
    for (let i = 0; i < 5; i++) advance(w, []);
    expect(w.game.global.matchOver).toBe(true);
    expect(w.game.global.winner).toBe(0); // unchanged
    // Only ONE MatchOver event was ever emitted.
    expect(eventsOfKind(w, MATCH_END_EVENTS.MatchOver).length).toBe(1);
  });
});

describe('match end — determinism', () => {
  it('shuffled same-tick orders reach the identical defeat/match-over state + hash', () => {
    // Build two identical worlds; apply the SAME set of orders on the deciding tick in
    // two DIFFERENT input arrangements. advance() sorts by (playerIndex, orderIndex) so the
    // result — including the match-end latches folded into the hash — must be bit-identical.
    const buildBoard = (): { w: World; p1b: number; orders: Order[] } => {
      const w = makeWorld();
      spawn(w, 0, 'NAPOWR', 2, 2);
      spawn(w, 0, 'HTNK', 4, 4);
      const p1b = spawn(w, 1, 'NAPOWR', 18, 18).id;
      spawn(w, 1, 'HTNK', 16, 16);
      advance(w, []);
      // Two survivor (P0) move orders issued the same tick P1's base falls.
      const orders = withOrderIndices([
        { kind: OrderKind.MoveEntity, playerIndex: 0, entityId: 1, targetX: 8 * 256, targetY: 8 * 256 } as OrderDraft,
      ]);
      return { w, p1b, orders };
    };

    const a = buildBoard();
    const b = buildBoard();
    killEntity(a.w, a.p1b, -1);
    killEntity(b.w, b.p1b, -1);
    advance(a.w, [...a.orders]);
    advance(b.w, [...b.orders].reverse()); // shuffled arrangement of the same batch

    expect(a.w.game.global.matchOver).toBe(true);
    expect(a.w.game.global.winner).toBe(0);
    expect(hashWorld(a.w)).toBe(hashWorld(b.w));
  });

  it('the match-end pass consumes NO rng and mutating latches is a pure state change', () => {
    const w = makeWorld();
    spawn(w, 0, 'NAPOWR', 2, 2);
    const b1 = spawn(w, 1, 'NAPOWR', 18, 18); // establish P1 first
    runMatchEndSystem(w); // latches established for both
    expect(w.game.players[1]!.established).toBe(true);
    killEntity(w, b1.id, -1); // P1 loses its only base
    const rngBefore = w.rng.serialize().state;
    runMatchEndSystem(w);
    expect(w.rng.serialize().state).toBe(rngBefore); // no rng draw
    expect(isPlayerDefeated(w, 1)).toBe(true);
  });
});
