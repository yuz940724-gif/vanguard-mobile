// Whole-world sync hash — the multiplayer desync detector.
//
// COMPLETENESS RULE (READ THIS BEFORE ADDING ANY WORLD FIELD)
// ===========================================================
//   *** EVERY field of world state that can differ between peers MUST be folded
//       into this hash, in a fixed deterministic order. ***
//
// The hash is only a desync *detector* if it covers the complete state. If you
// add a field to World, Player, or Entity (or a new collection to World) and do
// NOT hash it here, two peers can silently diverge on that field forever and the
// sync check will never notice. When you touch the World shape, update this file
// in the same change and add/adjust a completeness test in hashWorld.test.ts.
//
// The hash is built with the existing incremental FNV-1a SyncHash over integer
// fields (and ASCII strings for the type registry), in this fixed sequence:
//   1. tick
//   2. rng state (as two 64-bit values, low/high 32 bits each)
//   3. entity-id allocator
//   4. type registry (count, then each name in id order)
//   5. players (count, then each player's fields in index order)
//   6. entities (count, then each entity's every field, in the store's
//      deterministic insertion order — including the body facing, the Stage-1 Feature-3
//      turretFacing, the Stage-2 combat fields
//      combatMode/combatTargetId/weaponCooldown/veterancy/veterancyPoints, and the
//      retaliation state lastAttackerId/leashX/leashY)
//   7. terrain grid (dimensions, then every cell byte)
//   8. per-player game state (economy, power, every production queue's items, the
//      Stage-3 fog-of-war bit-grids explored+visible, then the match-end `established`
//      and `defeated` latches), in player index order — see game/state.ts
//   9. global game grids (occupancy, oreByCell, then the Stage-1 unitOccupancy count
//      grid), dimensions then every cell, then the ore-economy containers: harvester
//      state machines and refinery docks (each visited in ascending entity-id order),
//      then the ore-growth timer, then the match-end `matchOver` latch + `winner` index.
//
// The immutable `world.rules` input is NOT hashed (like the terrain-source
// rules): it is fixed setup data, not evolving state. Everything the rules DRIVE
// lives in `world.game` and IS hashed here.
//
// No floating point participates: rng state strings are 64-bit unsigned decimals
// split into two 32-bit halves via BigInt.

import { SyncHash } from '../hash/syncHash.js';
import { sortedNumericKeys } from '../collections/deterministic.js';
import type { World, Player, Entity } from './world.js';
import type {
  PlayerGameState,
  GlobalGameState,
  ProductionQueue,
  HarvesterState,
  RefineryDock,
} from '../game/state.js';

const MASK32 = (1n << 32n) - 1n;

/** Fold a decimal 64-bit-unsigned string into the hash as low then high 32 bits. */
function writeU64Decimal(h: SyncHash, decimal: string): void {
  const v = BigInt(decimal);
  h.writeU32(Number(v & MASK32));
  h.writeU32(Number((v >> 32n) & MASK32));
}

/** Fold a single entity's complete field set into the hash. */
function writeEntity(h: SyncHash, e: Entity): void {
  h.writeI32(e.id);
  h.writeI32(e.typeId);
  h.writeI32(e.owner);
  h.writeI32(e.cellX);
  h.writeI32(e.cellY);
  h.writeI32(e.posX);
  h.writeI32(e.posY);
  h.writeI32(e.facing);
  h.writeI32(e.turretFacing);
  // Round-4 c2: creation tick — immutable after spawn but part of entity state (the render
  // keys buildup timing off it); hashed for reflection-completeness like every field.
  h.writeI32(e.spawnTick);
  h.writeI32(e.hp);
  h.writeI32(e.state);
  h.writeI32(e.hasTarget ? 1 : 0);
  h.writeI32(e.targetX);
  h.writeI32(e.targetY);
  h.writeI32(e.moveSpeed);
  // The planned path: length then each packed cell index in cursor order. Variable-length
  // state, so the LENGTH is folded first (a total prefix) and then every element, so two
  // peers with different-length paths can never collide. The cursor follows.
  h.writeU32(e.path.length);
  for (let i = 0; i < e.path.length; i++) h.writeI32(e.path[i]!);
  h.writeI32(e.pathIndex);
  // Consecutive arrival-diversion count on the current order (livelock breaker). Folded
  // right after the path cursor since it is part of the same movement-order state.
  h.writeI32(e.arrivalDiversions);
  // Sub-lepton movement budget carried to the next tick (cycle-30 diagonal-speed fix). Part of the
  // movement-integration state, folded right after the arrival-diversion count.
  h.writeI32(e.moveBudgetCarry);
  // Dock-goal intent of the current move (cycle-7): whether the mid-path repath may re-plan onto an
  // occupied goal (docking/deploy) vs must divert off a building placed on the goal. Hashed as 0/1
  // right after the movement-order state it belongs to.
  h.writeU32(e.pathDockGoal ? 1 : 0);
  // Stage 2 combat fields (all hashed; folded after movement state in a fixed order).
  h.writeI32(e.combatMode);
  h.writeI32(e.combatTargetId);
  h.writeI32(e.weaponCooldown);
  h.writeI32(e.veterancy);
  h.writeI32(e.veterancyPoints);
  // Retaliation state (transient "who shot me" + the pursuit-leash anchor). Folded after the
  // Stage-2 combat fields in a fixed order.
  h.writeI32(e.lastAttackerId);
  h.writeI32(e.leashX);
  h.writeI32(e.leashY);
}

/** Fold a single player's complete field set into the hash. */
function writePlayer(h: SyncHash, p: Player): void {
  h.writeI32(p.index);
  h.writeI32(p.credits);
  h.writeI32(p.powerProduced);
  h.writeI32(p.powerDrained);
}

/** Fold one production queue (its primary + every item's fields, in order). */
function writeQueue(h: SyncHash, q: ProductionQueue): void {
  h.writeI32(q.kind);
  h.writeI32(q.primaryEntityId);
  // Build-progress accumulator (Q16.16) for the proportional low-power penalty. Folded after
  // primaryEntityId, before the items, in a fixed order (a new hashed per-queue sim field).
  h.writeI32(q.progressAccFx);
  h.writeU32(q.items.length);
  for (let i = 0; i < q.items.length; i++) {
    const it = q.items[i]!;
    h.writeI32(it.typeId);
    h.writeI32(it.remainingCost);
    h.writeI32(it.ticksRemaining);
    // Charged-tick count (pay-as-you-build under mid-build T changes). Folded next to
    // remainingCost/ticksRemaining in a fixed order (a new hashed per-item sim field).
    h.writeI32(it.charged);
    h.writeI32(it.state);
  }
}

/** Fold one player's complete game state (economy, power, production queues, fog grids). */
function writePlayerGameState(h: SyncHash, g: PlayerGameState): void {
  h.writeI32(g.economy.oreStored);
  h.writeI32(g.economy.storageCapacity);
  h.writeI32(g.power.produced);
  h.writeI32(g.power.drained);
  h.writeI32(g.power.isLowPower ? 1 : 0);
  // Power-shortfall fraction (Q16.16) driving the proportional low-power production penalty.
  // Folded right after isLowPower in a fixed order (a new hashed per-player sim field).
  h.writeI32(g.power.powerShortFx);
  h.writeU32(g.production.length);
  for (let i = 0; i < g.production.length; i++) {
    writeQueue(h, g.production[i]!);
  }
  // Fog-of-war bit-grids (Stage 3): fold the packed Uint32 WORDS of explored then visible,
  // length-prefixed. explored is folded first, then visible, in a fixed order. A single
  // flipped visibility/explored bit changes exactly one word and moves the digest.
  h.writeU32(g.fog.explored.length);
  for (let i = 0; i < g.fog.explored.length; i++) h.writeU32(g.fog.explored[i]!);
  for (let i = 0; i < g.fog.visible.length; i++) h.writeU32(g.fog.visible[i]!);
  // Match-end: this player's ESTABLISHED latch then its ELIMINATED (defeated) latch (0/1 each).
  // Folded after the fog grids in a fixed order — an establish/defeat flip moves the digest
  // exactly on the tick it latches.
  h.writeI32(g.established ? 1 : 0);
  h.writeI32(g.defeated ? 1 : 0);
}

/** Fold one harvester's complete state-machine record into the hash. */
function writeHarvester(h: SyncHash, s: HarvesterState): void {
  h.writeI32(s.entityId);
  h.writeI32(s.phase);
  h.writeI32(s.cargo);
  h.writeI32(s.oreCellX);
  h.writeI32(s.oreCellY);
  h.writeI32(s.refineryId);
  h.writeI32(s.timer);
  h.writeI32(s.directedCellX);
  h.writeI32(s.directedCellY);
  h.writeI32(s.lastFailedOreCell);
  h.writeI32(s.seekFailures);
  // Pinned-refinery flag (0/1): the harvester docks at its named refineryId instead of the nearest.
  // Folded after seekFailures in a fixed order (a new hashed per-harvester sim field).
  h.writeI32(s.pinnedRefinery);
}

/** Fold one refinery dock (occupant + FIFO queue) into the hash. */
function writeDock(h: SyncHash, d: RefineryDock): void {
  h.writeI32(d.refineryId);
  h.writeI32(d.occupantId);
  h.writeU32(d.queue.length);
  for (let i = 0; i < d.queue.length; i++) h.writeI32(d.queue[i]!);
}

/**
 * Fold the global game grids (occupancy + oreByCell), the harvester/dock economy
 * containers, and the ore-growth timer into the hash. Maps are visited in ASCENDING
 * KEY (entity-id) order — the deterministic-collections rule — so iteration order can
 * never desync two peers regardless of insertion history.
 */
function writeGlobalGameState(h: SyncHash, g: GlobalGameState): void {
  h.writeI32(g.width);
  h.writeI32(g.height);
  for (let i = 0; i < g.occupancy.length; i++) h.writeU32(g.occupancy[i]!);
  for (let i = 0; i < g.oreByCell.length; i++) h.writeU32(g.oreByCell[i]!);
  for (let i = 0; i < g.unitOccupancy.length; i++) h.writeU32(g.unitOccupancy[i]!);

  const hKeys = sortedNumericKeys(g.harvesters);
  h.writeU32(hKeys.length);
  for (let i = 0; i < hKeys.length; i++) writeHarvester(h, g.harvesters.get(hKeys[i]!)!);

  const dKeys = sortedNumericKeys(g.docks);
  h.writeU32(dKeys.length);
  for (let i = 0; i < dKeys.length; i++) writeDock(h, g.docks.get(dKeys[i]!)!);

  h.writeI32(g.oreGrowthTimer);
  // Match-end: the global matchOver latch (0/1) then the winner player index (-1 == none).
  // Folded after the ore-growth timer in a fixed order so a match-decided flip moves the digest.
  h.writeI32(g.matchOver ? 1 : 0);
  h.writeI32(g.winner);
}

/**
 * Compute the complete world sync hash as an unsigned 32-bit integer. Two Worlds
 * with identical state (same tick, rng, players, entities, terrain, type table)
 * produce the same value; any single-field difference changes it.
 */
export function hashWorld(world: World): number {
  const h = SyncHash.create();

  // 1. tick
  h.writeI32(world.tick);

  // 2. rng state
  const rng = world.rng.serialize();
  h.writeStr(rng.kind);
  writeU64Decimal(h, rng.state);
  writeU64Decimal(h, rng.inc);

  // 3. entity-id allocator
  h.writeI32(world.peekNextEntityId());

  // 4. type registry
  const names = world.types.entries();
  h.writeU32(names.length);
  for (let i = 0; i < names.length; i++) {
    h.writeStr(names[i] as string);
  }

  // 5. players (index order — players array is index-ordered by construction)
  h.writeU32(world.players.length);
  for (let i = 0; i < world.players.length; i++) {
    writePlayer(h, world.players[i] as Player);
  }

  // 6. entities (deterministic insertion order from OrderedIdMap)
  h.writeU32(world.entities.size);
  for (const e of world.entities.valuesInOrder()) {
    writeEntity(h, e);
  }

  // 7. terrain grid
  h.writeI32(world.width);
  h.writeI32(world.height);
  for (let i = 0; i < world.terrain.length; i++) {
    h.writeByte(world.terrain[i] as number);
  }

  // 8. per-player game state (index order, aligned with world.players)
  const pg = world.game.players;
  h.writeU32(pg.length);
  for (let i = 0; i < pg.length; i++) {
    writePlayerGameState(h, pg[i]!);
  }

  // 9. global game grids
  writeGlobalGameState(h, world.game.global);

  return h.digest();
}
