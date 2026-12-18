// The fixed, ordered per-tick system pipeline (advance() Phase B).
//
// WHY AN EXPLICIT LIST
// --------------------
// Determinism requires that every mutation to world state happen in ONE fixed,
// documented order every tick on every machine. Phase B used to be an inline loop
// over entity movement. As the game layer grows (construction, production, ore
// economy), more systems run each tick — and their RELATIVE ORDER is part of the
// determinism contract. We therefore make Phase B an explicit ordered array of
// system functions. Each runs to completion before the next begins.
//
// A "system" is `(world) => void`: it reads and mutates world state in place. It
// must be deterministic (integer-only, no wall-clock, iterate ordered collections
// only) exactly like the rest of the sim.
//
// SLOT ORDERING (fixed — do not reorder; insert new systems at a documented index)
// --------------------------------------------------------------------------------
//   0. SLOT_CONSTRUCTION — building placement / buildup completion (later stage).
//   1. SLOT_PRODUCTION   — production queues charge cost + emit finished units
//                          (later stage).
//   2. SLOT_ECONOMY      — power balance, ore harvest/unload, ore regrowth
//                          (later stage).
//   3. movementSystem    — integrate in-progress path-following movement (A* paths).
//   4. combatSystem      — engagement/guard/attack resolution + death (Stage 2). Runs
//                          AFTER movement so combat sees the tick's FINAL positions.
//   5. fogSystem         — recompute per-player fog-of-war visibility (Stage 3). Runs
//                          after combat so it observes the tick's FINAL positions AND the
//                          post-death entity set (a unit killed this tick reveals nothing).
//   6. matchEndSystem    — per-player elimination + match-over/winner decision (match end).
//                          Runs LAST so it observes the tick's FINAL, post-death entity set:
//                          a base destroyed this tick is already gone, so its owner can be
//                          marked defeated the same tick.
//
// RATIONALE FOR THIS ORDER: construction/production/economy resolve the frame's
// discrete state changes (what exists, what is owed/paid, what power/ore is
// available) BEFORE continuous movement integrates, so a unit that spawns from a
// factory this tick is present in a consistent world before it (or others) move.
// Movement runs last so its integration observes the final entity set for the tick.
// Later stages REPLACE the no-op slot bodies; they must not change this ordering.

import type { World } from './world.js';
import { productionSystem } from '../game/production.js';
import { economySystem } from '../game/economy.js';
import { integrateMovement } from '../path/movement.js';
import { runCombatSystem } from '../game/combat.js';
import { recomputeFog } from '../game/fog.js';
import { runMatchEndSystem } from '../game/matchEnd.js';

/** A per-tick system: mutates world state in place, deterministically. */
export type System = (world: World) => void;

/**
 * SLOT_CONSTRUCTION — building placement and buildup completion.
 *
 * DOCUMENTED DEFERRAL (v1): this slot is intentionally EMPTY. All discrete
 * construction state changes in the v1 slice are ORDER-DRIVEN, not per-tick:
 *   * DeployEntity (MCV -> Con Yard) and PlaceBuilding are applied in advance()'s
 *     Phase A (order application), which spawns the building, reserves its footprint
 *     occupancy, and fires the free-unit hook synchronously — see world/advance.ts and
 *     game/construction.ts. A completed Building-queue item is HELD ready-to-place by
 *     SLOT_PRODUCTION; the actual placement is the player's PlaceBuilding order.
 * There is therefore no per-tick construction work to do: v1 has no buildup animation
 * gating (a building is live the instant it is placed) and occupancy is maintained at
 * placement/removal time. The slot is kept in the pipeline at its fixed index so that
 * when buildup timing IS modeled, it lands here (before SLOT_PRODUCTION, so a building
 * finishing its buildup this tick is a valid factory for production the same tick)
 * without reordering the pipeline. FIDELITY: retail plays a short buildup animation
 * during which the structure is not yet functional; v1 makes it functional immediately
 * (documented approximation). The hook point for that is this slot's body.
 */
export const SLOT_CONSTRUCTION: System = function slotConstruction(): void {
  // Intentionally empty — see the deferral rationale above. Construction is order-driven
  // (advance() Phase A); this slot reserves the pipeline position for future buildup
  // timing and reads/writes `world` via the System signature parameter when filled.
};

/**
 * SLOT_PRODUCTION — production queues charge cost and emit finished items.
 *
 * Stage 3: delegates to {@link productionSystem} (game/production.ts), which
 * recomputes the power ledger from live buildings, then draws down each front item's
 * remainingCost/ticksRemaining against the BuildSpeed formula (gated by low power and
 * credit availability), marks items Ready, holds finished buildings for placement,
 * and spawns finished units at their factory's exit cell (honoring rally + primary).
 */
export const SLOT_PRODUCTION: System = function slotProduction(world: World): void {
  productionSystem(world);
};

/**
 * SLOT_ECONOMY — ore harvesting/unload and ore regrowth.
 *
 * Stage 4: delegates to {@link economySystem} (game/economy.ts), which steps every
 * harvester's cycle state machine (seek ore, harvest, return, dock FIFO, unload),
 * converts unloaded ore to credits (storage-capped), and regrows ore per GrowthRate
 * (single deterministic rng draw per pass). The POWER balance is recomputed at the top
 * of SLOT_PRODUCTION (a pure idempotent function of the live building set), not here.
 *
 * This runs BEFORE movementSystem so a harvester's movement goal set this tick (e.g.
 * steer toward the chosen ore cell / dock) is integrated in the same tick by movement.
 */
export const SLOT_ECONOMY: System = function slotEconomy(world: World): void {
  economySystem(world);
};

/**
 * movementSystem — integrate every Moving entity one tick along its planned A* path, in
 * the store's deterministic insertion order. The per-entity path-following integrator
 * (speed-based stepping, facing, waypoint hopping, at-most-one repath on a newly-blocked
 * cell) lives in path/movement.ts; this system just drives it over the entity set.
 */
export const movementSystem: System = function movementSystem(world: World): void {
  for (const e of world.entities.valuesInOrder()) {
    integrateMovement(world, e);
  }
};

/**
 * combatSystem — resolve engagement, guard, and attack tasks against the tick's FINAL
 * positions, applying damage and removing dead entities (Stage 2). Delegates to
 * {@link runCombatSystem} (game/combat.ts). Runs LAST in Phase B: movement has already integrated
 * this tick's positions, so an attacker that reached range this tick can fire this tick, and
 * a chase move-goal set here is integrated by movementSystem next tick (documented one-tick
 * chase latency). Kills flow through the single removal path (buildings free occupancy;
 * harvesters clean up dock state).
 */
export const combatSystem: System = function combatSystem(world: World): void {
  runCombatSystem(world);
};

/**
 * fogSystem — recompute per-player fog-of-war visibility (Stage 3). Delegates to
 * {@link recomputeFog} (game/fog.ts): clears each player's `visible` grid, then reveals a
 * deterministic integer sight-disc around every live entity into its owner's `visible` +
 * (sticky) `explored` bit-grids. Runs LAST in Phase B so it observes the tick's FINAL
 * (post-movement, post-combat, post-death) entity set and positions — a unit that moved
 * this tick reveals from its new cell, and a unit killed this tick reveals nothing. Reads
 * no rng and is a pure function of the entity set + rules Sight (deterministic).
 */
export const fogSystem: System = function fogSystem(world: World): void {
  recomputeFog(world);
};

/**
 * matchEndSystem — per-player elimination detection + the match-over/winner decision
 * (match end). Delegates to {@link runMatchEndSystem} (game/matchEnd.ts). Runs LAST in
 * Phase B so it observes the tick's FINAL, post-combat, post-death entity set: a base
 * destroyed this tick is already removed from the store, so its owner is evaluated against
 * the settled world and can be marked defeated the same tick. Latches the hashed `defeated`
 * (per player) and `matchOver`/`winner` (global) flags and emits PlayerDefeated / MatchOver.
 */
export const matchEndSystem: System = function matchEndSystem(world: World): void {
  runMatchEndSystem(world);
};

/**
 * The Phase B pipeline: the fixed ordered list of systems advance() runs each
 * tick. Order is load-bearing (see module header). Later stages REPLACE the
 * no-op slot bodies but MUST NOT reorder this array.
 */
export const PHASE_B_SYSTEMS: readonly System[] = [
  SLOT_CONSTRUCTION,
  SLOT_PRODUCTION,
  SLOT_ECONOMY,
  movementSystem,
  combatSystem,
  fogSystem,
  matchEndSystem,
];

/** Run the full Phase B pipeline in fixed order. Called by advance(). */
export function runPhaseB(world: World): void {
  for (let i = 0; i < PHASE_B_SYSTEMS.length; i++) {
    (PHASE_B_SYSTEMS[i] as System)(world);
  }
}
