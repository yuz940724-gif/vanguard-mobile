// advance() — the single entry point that moves the world forward one tick.
//
// PURITY / MUTATION DEVIATION (documented on purpose)
// ---------------------------------------------------
// The determinism contract in index.ts phrases the sim as a pure function
// `advance(World, orders) -> World`. For performance we instead MUTATE the World
// in place and return it. This does not weaken determinism: advance() is the one
// and only entry point, it runs single-threaded, and every step below happens in
// a FIXED documented order. Given the same starting World bytes and the same
// ordered orders, the resulting World bytes are identical on every machine.
//
// FIXED PHASE ORDER (v1)
// ----------------------
//   Phase A. ORDER APPLICATION
//            - Sort the tick's orders by (playerIndex, orderIndex) — the total,
//              stable key from orders.ts. Input arrangement is irrelevant.
//            - Apply each order in that order. Semantic validation happens here:
//              an invalid order is REJECTED deterministically and recorded as a
//              SimEvent on world.events (it does not throw, does not mutate state).
//   Phase B. SYSTEM PIPELINE
//            - Run the fixed ordered list of per-tick systems (see systems.ts):
//              SLOT_CONSTRUCTION (a documented deferral — construction is order-driven
//              here in Phase A; see systems.ts), SLOT_PRODUCTION, SLOT_ECONOMY, then
//              movementSystem which integrates in-progress MoveEntity steps. The
//              RELATIVE ORDER of these systems is part of the determinism contract and
//              lives in systems.ts.
//   Phase C. TICK ADVANCE
//            - Increment world.tick. (The hash is computed by the caller / replay
//              recorder AFTER advance returns, so it observes the post-tick state.)
//
// Adding a phase? Insert it at a FIXED position in this list and document it.

import type { World, Entity } from './world.js';
import { EntityState, newCombatFields } from './world.js';
import {
  OrderKind,
  sortOrders,
  dropDuplicateOrderKeys,
  type Order,
  type SpawnEntityOrder,
  type MoveEntityOrder,
  type SetCreditsOrder,
  type DeployEntityOrder,
  type PlaceBuildingOrder,
  type StartProductionOrder,
  type CancelProductionOrder,
  type SetRallyPointOrder,
  type SetPrimaryOrder,
  type HarvestOrder,
  type AttackEntityOrder,
  type AttackMoveOrder,
  type StopOrder,
} from '../orders/orders.js';
import { LEPTONS_PER_CELL, normalizeFacing, leptonToCell } from './coords.js';
import { runPhaseB } from './systems.js';
import { startMoveToCell } from '../path/movement.js';
import { addUnitCell } from './unitGrid.js';
import { deployEntity, placeBuilding, firstFreeRingCell, buildingDefOfEntity } from '../game/construction.js';
import { getBuildingDef, getUnitDef } from '../game/rules.js';
import {
  startProduction,
  cancelProduction,
  setRallyPoint,
  setPrimary,
  consumeReadyBuilding,
} from '../game/production.js';
import { harvestOrder, spawnFreeUnit, overrideHarvesterWithMove } from '../game/economy.js';
import { attackEntity, attackMove, stopEntity, disengageCombat } from '../game/combat.js';
import { isPlayerDefeated } from '../game/matchEnd.js';
import { QueueKind, QUEUE_KIND_COUNT } from '../game/state.js';

/** Record a deterministic rejection event on the world. */
function reject(world: World, kind: string, detail: string): void {
  world.pushEvent({ tick: world.tick, kind: `reject:${kind}`, detail });
}

/** Phase A helper: apply one already-sorted order, or reject it deterministically. */
function applyOrder(world: World, order: Order): void {
  // MATCH-END: a DEFEATED player is out — its remaining units live on (spectate / mop-up by
  // survivors) but it may no longer ISSUE orders. Reject every non-Noop order from a defeated
  // player deterministically (mutates nothing) so a defeat is an irreversible loss of control.
  // Noop is a harmless empty submission and passes. A non-defeated player is unaffected: after
  // match-over a still-alive human can keep mopping up (documented in the client loop).
  if (order.kind !== OrderKind.Noop && isPlayerDefeated(world, order.playerIndex)) {
    reject(world, 'defeated', `p${order.playerIndex} order ${order.kind} rejected (defeated)`);
    return;
  }
  switch (order.kind) {
    case OrderKind.Noop:
      return;
    case OrderKind.SpawnEntity:
      applySpawn(world, order);
      return;
    case OrderKind.MoveEntity:
      applyMoveCommand(world, order);
      return;
    case OrderKind.SetCredits:
      applySetCredits(world, order);
      return;
    case OrderKind.DeployEntity:
      applyDeploy(world, order);
      return;
    case OrderKind.PlaceBuilding:
      applyPlace(world, order);
      return;
    case OrderKind.StartProduction:
      applyStartProduction(world, order);
      return;
    case OrderKind.CancelProduction:
      applyCancelProduction(world, order);
      return;
    case OrderKind.SetRallyPoint:
      applySetRallyPoint(world, order);
      return;
    case OrderKind.SetPrimary:
      applySetPrimary(world, order);
      return;
    case OrderKind.Harvest:
      applyHarvest(world, order);
      return;
    case OrderKind.AttackEntity:
      applyAttackEntity(world, order);
      return;
    case OrderKind.AttackMove:
      applyAttackMove(world, order);
      return;
    case OrderKind.Stop:
      applyStop(world, order);
      return;
    default: {
      // Exhaustiveness guard: unknown kinds are rejected, never crash the tick.
      const bad = order as { kind?: unknown };
      reject(world, 'unknown', `unknown order kind ${String(bad.kind)}`);
      return;
    }
  }
}

function validPlayer(world: World, playerIndex: number): boolean {
  return world.player(playerIndex) !== undefined;
}

/**
 * The maximum HP a type may spawn at: its ruleset `strength` (Strength=), or the requested hp
 * itself when the type has no def (the base-sim / synthetic-fixture case, where there is no
 * authoritative cap to clamp against). Buildings and units both source it from their def.
 */
function maxHpForType(world: World, typeName: string, requestedHp: number): number {
  const b = getBuildingDef(world.rules, typeName);
  if (b !== undefined) return b.strength;
  const u = getUnitDef(world.rules, typeName);
  if (u !== undefined) return u.strength;
  return requestedHp;
}

function applySpawn(world: World, o: SpawnEntityOrder): void {
  if (!validPlayer(world, o.playerIndex)) {
    reject(world, 'spawn', `bad player ${o.playerIndex}`);
    return;
  }
  if (!world.inBounds(o.cellX, o.cellY)) {
    reject(world, 'spawn', `out-of-bounds cell ${o.cellX},${o.cellY}`);
    return;
  }
  // Clamp the requested spawn hp to the type's maxHp (Strength) so a dev/test SpawnEntity can
  // never over-heal a unit past its cap (the "HP 900/400 display" bug). Also floor at 1 so a
  // spawned entity is never born dead. Types with no def (base sim) keep the requested value.
  const maxHp = maxHpForType(world, o.typeName, o.hp | 0);
  let spawnHp = o.hp | 0;
  if (spawnHp > maxHp) spawnHp = maxHp;
  if (spawnHp < 1) spawnHp = 1;
  const half = LEPTONS_PER_CELL >> 1;
  const id = world.allocEntityId();
  const entity: Entity = {
    id,
    typeId: world.types.intern(o.typeName),
    owner: o.playerIndex,
    cellX: o.cellX | 0,
    cellY: o.cellY | 0,
    posX: (o.cellX | 0) * LEPTONS_PER_CELL + half,
    posY: (o.cellY | 0) * LEPTONS_PER_CELL + half,
    facing: normalizeFacing(o.facing),
    // Turret starts aligned with the body (turretFacing === facing); combat rotates it for
    // turreted vehicles, and it stays equal to facing for non-turreted units/buildings.
    turretFacing: normalizeFacing(o.facing),
    hp: spawnHp,
    state: EntityState.Idle,
    spawnTick: world.tick,
    hasTarget: false,
    targetX: 0,
    targetY: 0,
    path: [],
    pathIndex: 0,
    arrivalDiversions: 0,
    moveBudgetCarry: 0,
    pathDockGoal: false,
    moveSpeed: 0,
    ...newCombatFields(),
  };
  world.entities.set(id, entity);
  // Stage-1 unit occupancy: a spawned MOBILE unit reserves its cell (buildings use the
  // separate building-occupancy grid, not this one — a SpawnEntity of a building type is a
  // test/debug path that never reserves either grid, so we mirror that by tracking only
  // non-building entities here). buildingDefOfEntity is undefined for units.
  if (buildingDefOfEntity(world, entity) === undefined) {
    addUnitCell(world, entity.cellX, entity.cellY);
  }
}

function applyMoveCommand(world: World, o: MoveEntityOrder): void {
  const e = world.entities.get(o.entityId);
  if (e === undefined) {
    reject(world, 'move', `no entity ${o.entityId}`);
    return;
  }
  if (e.owner !== o.playerIndex) {
    reject(world, 'move', `entity ${o.entityId} not owned by player ${o.playerIndex}`);
    return;
  }
  if (e.state === EntityState.Dead) {
    reject(world, 'move', `entity ${o.entityId} is dead`);
    return;
  }
  // A building is IMMOVABLE: reject a MoveEntity that resolves to a building def. Without this a
  // deployed Con Yard would accept the order, get moveSpeed/state=Moving, drive off, corrupt
  // unitOccupancy (which tracks only mobile units), and on death free its footprint at the MOVED
  // cell — orphaning the original anchor cells forever. No state is mutated on reject.
  if (buildingDefOfEntity(world, e) !== undefined) {
    reject(world, 'move', `entity ${o.entityId} is a building (immovable)`);
    return;
  }
  // Fix 6: a MoveEntity on a harvester mid-cycle must OVERRIDE its harvest state machine, else the
  // economy loop snaps it back next tick. Park it in Manual (releasing any dock slot, keeping
  // cargo) BEFORE planning the move; it resumes auto-harvest once the manual move completes. No-op
  // for non-harvesters.
  overrideHarvesterWithMove(world, o.entityId);
  // cycle-31: a Move must also OVERRIDE any active attack/attack-move/guard task. Without this the
  // combat system sees the still-live target in range next tick and snaps the unit back onto it
  // (canceling the freshly-planned move) — the unit would refuse to relocate mid-fight. Retail: a
  // Move command always disengages. Clears the combat task only; the path is planned just below.
  disengageCombat(e);
  // Plan a path from the entity's current cell to the cell containing the lepton target.
  // Pathfinding is a pure query, so doing it here (Phase A) is deterministic; the movement
  // integrator (Phase B) then follows the assigned path. The path persists on the entity so
  // movement continues on subsequent ticks without a fresh order. If the target cell is
  // blocked/occupied, we retarget to the nearest reachable adjacent cell (ring scan). If
  // nothing is reachable the order is rejected deterministically (no state mutated).
  const goalCell = leptonToCell({ x: o.targetX | 0, y: o.targetY | 0 });
  if (!planMoveTo(world, e, goalCell.x, goalCell.y)) {
    reject(world, 'move', `entity ${o.entityId}: no path to ${goalCell.x},${goalCell.y}`);
  }
}

/**
 * Plan and assign a path for `e` to (gx, gy). If (gx, gy) is not directly reachable (blocked
 * terrain, a building, or no A* route), fall back to the nearest reachable cell via the
 * shared deterministic outward ring scan {@link firstFreeRingCell} (a 1x1 footprint at the
 * goal), then path there. Returns true iff the entity is now Moving.
 */
function planMoveTo(world: World, e: Entity, gx: number, gy: number): boolean {
  if (startMoveToCell(world, e, gx, gy)) return true;
  // Blocked/occupied destination: aim at the first free cell ringing the goal cell.
  const ring = firstFreeRingCell(world, gx, gy, 1, 1);
  if (ring === undefined) return false;
  return startMoveToCell(world, e, ring.x, ring.y);
}

function applySetCredits(world: World, o: SetCreditsOrder): void {
  const p = world.player(o.playerIndex);
  if (p === undefined) {
    reject(world, 'setCredits', `bad player ${o.playerIndex}`);
    return;
  }
  p.credits = o.credits | 0;
}

function applyDeploy(world: World, o: DeployEntityOrder): void {
  if (!validPlayer(world, o.playerIndex)) {
    reject(world, 'deploy', `bad player ${o.playerIndex}`);
    return;
  }
  // deployEntity self-reports its own CannotDeploy event on failure; we add a
  // reject event too so the observability channel is uniform for rejected orders.
  const res = deployEntity(world, o.playerIndex, o.entityId);
  if (!res.ok) {
    reject(world, 'deploy', `entity ${o.entityId}: ${res.reason}`);
    return;
  }
  // FREE-UNIT HOOK: a deployed building with a FreeUnit= spawns it (no-op for the
  // MCV -> Con Yard case, which has none; present for symmetry with placement).
  const built = world.entities.get(res.buildingId);
  if (built !== undefined) spawnFreeUnit(world, o.playerIndex, built);
}

function applyPlace(world: World, o: PlaceBuildingOrder): void {
  if (!validPlayer(world, o.playerIndex)) {
    reject(world, 'place', `bad player ${o.playerIndex}`);
    return;
  }
  const res = placeBuilding(world, o.playerIndex, o.typeName, o.cellX, o.cellY);
  if (!res.ok) {
    // p-tag with the ordering player so the render feed scopes it to that player (hud
    // keepFeedEvent drops a reject whose leading `p<N>` isn't the local player); without it
    // a BOT's placement reject leaked into the human's feed as a phantom banner.
    reject(world, 'place', `p${o.playerIndex} ${o.typeName}@${o.cellX},${o.cellY}: ${res.reason}`);
    return;
  }
  // The building left the ready-to-place set (construction.ts); also remove its
  // now-placed Ready item from the production Building queue so the slot frees up.
  consumeReadyBuilding(world, o.playerIndex, o.typeName);
  // FREE-UNIT HOOK: a placed building with a FreeUnit= (the Ore Refinery -> HARV)
  // spawns its free unit adjacent to the new footprint. No-op for other buildings.
  const placed = world.entities.get(res.buildingId);
  if (placed !== undefined) spawnFreeUnit(world, o.playerIndex, placed);
}

function applyStartProduction(world: World, o: StartProductionOrder): void {
  if (!validPlayer(world, o.playerIndex)) {
    reject(world, 'startProduction', `bad player ${o.playerIndex}`);
    return;
  }
  const res = startProduction(world, o.playerIndex, o.typeName);
  // p-tag with the ordering player so the feed scopes it (see applyPlace): a BOT's
  // startProduction reject otherwise leaked into the human's feed as a phantom banner.
  if (!res.ok) reject(world, 'startProduction', `p${o.playerIndex} ${o.typeName}: ${res.reason}`);
}

function applyCancelProduction(world: World, o: CancelProductionOrder): void {
  if (!validPlayer(world, o.playerIndex)) {
    reject(world, 'cancelProduction', `bad player ${o.playerIndex}`);
    return;
  }
  const kind = coerceQueueKind(o.queueKind);
  if (kind === undefined) {
    reject(world, 'cancelProduction', `bad queueKind ${o.queueKind}`);
    return;
  }
  const res = cancelProduction(world, o.playerIndex, kind, o.itemIndex | 0);
  // p-tag with the ordering player so the feed scopes it (see applyPlace): a BOT's
  // cancelProduction reject otherwise leaked into the human's feed as a phantom banner.
  if (!res.ok) {
    reject(world, 'cancelProduction', `p${o.playerIndex} q${o.queueKind}[${o.itemIndex}]: ${res.reason}`);
  }
}

function applySetRallyPoint(world: World, o: SetRallyPointOrder): void {
  if (!validPlayer(world, o.playerIndex)) {
    reject(world, 'setRallyPoint', `bad player ${o.playerIndex}`);
    return;
  }
  const kind = coerceQueueKind(o.queueKind);
  if (kind === undefined) {
    reject(world, 'setRallyPoint', `bad queueKind ${o.queueKind}`);
    return;
  }
  setRallyPoint(world, o.playerIndex, kind, o.leptonX | 0, o.leptonY | 0);
}

function applySetPrimary(world: World, o: SetPrimaryOrder): void {
  if (!validPlayer(world, o.playerIndex)) {
    reject(world, 'setPrimary', `bad player ${o.playerIndex}`);
    return;
  }
  if (!setPrimary(world, o.playerIndex, o.entityId)) {
    reject(world, 'setPrimary', `entity ${o.entityId} not an owned factory`);
  }
}

function applyHarvest(world: World, o: HarvestOrder): void {
  if (!validPlayer(world, o.playerIndex)) {
    reject(world, 'harvest', `bad player ${o.playerIndex}`);
    return;
  }
  // Pass the optional dock-at refinery id (coerced to int; absent -> -1). harvestOrder itself
  // validates it deterministically — a foreign / hostile / non-refinery / dead id reverts to plain
  // ore-cell harvest semantics rather than pinning.
  const res = harvestOrder(world, o.playerIndex, o.entityId, o.cellX, o.cellY, (o.refineryId ?? -1) | 0);
  if (!res.ok) reject(world, 'harvest', `entity ${o.entityId}: ${res.reason}`);
}

function applyAttackEntity(world: World, o: AttackEntityOrder): void {
  const res = attackEntity(world, o.playerIndex, o.entityId, o.targetId);
  if (!res.ok) reject(world, 'attack', `entity ${o.entityId} -> ${o.targetId}: ${res.reason}`);
}

function applyAttackMove(world: World, o: AttackMoveOrder): void {
  const res = attackMove(world, o.playerIndex, o.entityId, o.targetX, o.targetY);
  if (!res.ok) reject(world, 'attackMove', `entity ${o.entityId} -> ${o.targetX},${o.targetY}: ${res.reason}`);
}

function applyStop(world: World, o: StopOrder): void {
  if (!stopEntity(world, o.playerIndex, o.entityId)) {
    reject(world, 'stop', `entity ${o.entityId} not owned by player ${o.playerIndex}`);
  }
}

/** Coerce an order's numeric queueKind to a valid QueueKind, or undefined. */
function coerceQueueKind(n: number): QueueKind | undefined {
  const k = n | 0;
  // Valid range is [0, QUEUE_KIND_COUNT) — includes the appended Defense queue (kind 3).
  if (k >= 0 && k < QUEUE_KIND_COUNT) return k as QueueKind;
  return undefined;
}

/**
 * Advance the world by exactly one tick, applying `ordersThisTick`. Mutates and
 * returns `world`. The caller (or replay recorder) computes the sync hash AFTER
 * this returns to observe the post-tick state.
 */
export function advance(world: World, ordersThisTick: readonly Order[]): World {
  // Phase A: order application in fixed (playerIndex, orderIndex) order. After sorting, drop any
  // orders that collide on the (playerIndex, orderIndex) key (cycle-4 P2-8): compareOrders ties them
  // and a stable sort would leave them in ARRIVAL order, which can differ across peers -> divergence.
  // We reject the WHOLE collision group deterministically (a duplicate key is malformed input), so
  // every peer applies the identical survivor set regardless of arrival order.
  const sorted = dropDuplicateOrderKeys(sortOrders(ordersThisTick), (o) =>
    reject(world, 'duplicate-order', `p${o.playerIndex} orderIndex ${o.orderIndex} kind ${o.kind} (duplicate key)`),
  );
  for (let i = 0; i < sorted.length; i++) {
    applyOrder(world, sorted[i] as Order);
  }

  // Phase B: the fixed ordered system pipeline (see systems.ts).
  runPhaseB(world);

  // Phase C: tick advance.
  world.tick = (world.tick + 1) | 0;

  return world;
}
