// The ore economy loop — harvester cycle, ore regrowth, refinery docking, and the
// ore->credits conversion. This is the SLOT_ECONOMY body (see world/systems.ts).
//
// SCOPE (Stage 4 of the game layer)
// ---------------------------------
// This module owns everything between ore-on-the-ground and credits-in-the-bank:
//   * a deterministic per-harvester STATE MACHINE (HarvesterPhase) driving
//     Idle -> SeekOre -> Harvesting -> ReturnToRefinery -> Docking -> Unloading -> ...
//   * ORE REGROWTH on oreByCell, driven by GrowthRate and the world rng;
//   * the FREE HARVESTER a refinery grants when it comes into existence (FreeUnit=);
//   * the storage cap + "silos needed" overflow accounting;
//   * SimEvents: OreDepleted / HarvesterFull / CreditsChanged / SilosNeeded.
// It reuses, never reimplements:
//   * state.ts  — HarvesterState / RefineryDock / HarvesterPhase / oreByCell /
//                 economy.{oreStored,storageCapacity} are the hashed containers.
//   * construction.ts — buildingDefOfEntity, foundationCells, spawn conventions.
//   * path/movement.ts — harvesters travel by the SAME path-following movement any unit
//                 uses: we plan a route with startMoveToCell (A*) here in the economy
//                 state machine, and the movementSystem (which runs AFTER SLOT_ECONOMY
//                 each tick) integrates it along the planned path at the harvester's
//                 def-derived speed. We only SET the goal here; we never move entities
//                 directly. The dock tile is inside the refinery footprint (occupied), so
//                 the return-to-refinery steer allows an occupied goal (docking).
//
// ============================================================================
// VANILLA VALUES (verified against real rulesmd via toSimRules integration data)
// ============================================================================
//   * HARV (Ore Miner) Storage=40  -> harvesterCapacity 40 bails.
//   * [Riparius] Value=25          -> oreValuePerBail 25 credits (green ore, the
//                                     default field type). A full 40-bail load
//                                     therefore banks 40*25 = 1000 credits.
//   * NAREFN Storage=200, NumberOfDocks=1, Refinery=yes, FreeUnit=HARV.
//   * [General] GrowthRate=5 (minutes), TiberiumGrows=yes.
//
// ============================================================================
// STORAGE / ORE PROCESSING — FIDELITY READING
// ============================================================================
// IMPORTANT (verified against the extracted rulesmd.ini + C&C references, cycle 29):
// RA2/YR refineries have EFFECTIVELY UNLIMITED storage — there is NO ore-silo
// building and NO "silos needed" overflow mechanic in RA2 (that was RA1; the RA2
// refinery description explicitly notes it never has to divert or dispose of excess).
// The real INI carries `Storage=200` on refineries but no `[General]` credit/storage
// cap and no silo structure, and the v1 Soviet slice has no silo either. So UNCAPPED
// spendable credits IS the faithful RA2 behavior, not an approximation of a cap:
//
//   * storageCapacity = sum of live refineries' `Storage` (bail-equivalents),
//     recomputed each tick. It bounds only the transient UNPROCESSED-ORE BUFFER, and
//     is intentionally NOT a hard cap on spendable credits.
//   * economy.oreStored is that unprocessed-ore buffer (in bails). A harvester unload
//     deposits bails into it, clamped to storageCapacity.
//   * Each tick every player's buffer is SWEPT into spendable Player.credits at
//     oreValuePerBail credits per bail (the refinery "processes" stored ore into
//     money). Because the sweep runs every tick and refineries have a single dock
//     (≤1 bail deposited per tick), the buffer never approaches the cap in practice,
//     so the overflow/SilosNeeded branch below is effectively unreachable — retained
//     only as a defensive bound. This matches RA2's unlimited-storage economy.
//
// ============================================================================
// ORE REGROWTH — FIDELITY
// ============================================================================
// Retail YR ignores `[General] GrowthRate=` (ModEnc: "still read by the engine but has
// no code tied to it"); growth is per-Tiberium-type via Growth/GrowthPercentage and
// SPREADS to adjacent cells. Per the brief the v1 slice keeps this simple and honest:
//   * every ORE_GROWTH_PERIOD ticks (derived from GrowthRate) a regrowth pass runs;
//   * each cell that ALREADY bears ore (> 0 and < ORE_CELL_MAX) regrows by one bail;
//   * NO SPREAD to empty cells (deferred — documented).
// The pass consumes the world rng exactly ONCE per pass (a single nextInt) regardless
// of map content, so the rng stream — and thus the hash — is independent of how much
// ore exists or the order cells are visited. This satisfies the determinism brief:
// "MUST consume rng deterministically regardless of map content ordering."
// FIDELITY: the rng draw models retail's per-cell growth JITTER without letting map
// content perturb the shared stream; we deliberately do not branch growth on it in v1
// (documented) so growth is fully deterministic and every ore cell regrows in lockstep.

import type { World, Entity } from '../world/world.js';
import { EntityState, newCombatFields } from '../world/world.js';
import { LEPTONS_PER_CELL } from '../world/coords.js';
import { startMoveToCell, stopMoving } from '../path/movement.js';
import { findPath } from '../path/astar.js';
import { addUnitCell, unitCountAt } from '../world/unitGrid.js';
import {
  HarvesterPhase,
  type HarvesterState,
  type RefineryDock,
} from './state.js';
import {
  canonType,
  getUnitDef,
  type SimBuildingDef,
} from './rules.js';
import { buildingDefOfEntity, frontFreeRingCell } from './construction.js';
import { TICKS_PER_SECOND } from './production.js';

/** SimEvent kind strings emitted by the ore economy (EVA / UI hooks). Stable. */
export const ECONOMY_EVENTS = {
  /** An ore field (cell) was drawn down to 0 by a harvester. detail: `x,y`. */
  OreDepleted: 'OreDepleted',
  /** A harvester filled to capacity and is heading home. detail: `#id`. */
  HarvesterFull: 'HarvesterFull',
  /** A player's spendable credits changed this tick (coalesced). detail: `pN +D`. */
  CreditsChanged: 'CreditsChanged',
  /** Harvested ore overflowed the storage cap and was lost. detail: `pN lostN`. */
  SilosNeeded: 'SilosNeeded',
} as const;

// ---------------------------------------------------------------------------
// Tunable timing constants (FIDELITY-documented; isolated so a later stage can
// swap in retail-exact cadences without touching the state machine below).
// ---------------------------------------------------------------------------

/**
 * Ticks to draw ONE bail out of an ore cell while Harvesting. FIDELITY: retail
 * harvest speed is governed by animation timing not surfaced in the sim rules; we use
 * a fixed cadence. At TICKS_PER_SECOND=15 this is a bail every ~0.2s, so a full 40-bail
 * load takes 40*3 = 120 ticks (~8s) of on-field harvesting — in the right ballpark for
 * RA2's miner. Documented approximation.
 */
export const HARVEST_TICKS_PER_BAIL = 3;

/**
 * Ticks to deposit ONE bail into the refinery while Unloading. FIDELITY: retail unload
 * is a fixed short animation; we use a fixed cadence. A full 40-bail unload takes
 * 40*2 = 80 ticks (~5s). Documented approximation.
 */
export const UNLOAD_TICKS_PER_BAIL = 2;

/**
 * Bails drawn per harvest action (each HARVEST_TICKS_PER_BAIL window). One bail per
 * action keeps the ore-cell drawdown and cargo accounting exact and per-tick auditable.
 */
export const BAILS_PER_HARVEST_ACTION = 1;

/** Max ore bails a single cell can hold (regrowth ceiling; overlay seeds may match). */
export const ORE_CELL_MAX = 255;

/**
 * Ore regrowth period in ticks, from the ruleset GrowthRate (minutes, Q16.16).
 * period = round(GrowthRate_minutes * 60 * TICKS_PER_SECOND), clamped to >= 1. With
 * GrowthRate=5 and TICKS_PER_SECOND=15 that is 5*60*15 = 4500 ticks between passes.
 * Computed in exact BigInt from the Q16.16 value with round-half-up.
 */
export function oreGrowthPeriodTicks(growthRateFx: number): number {
  const g = BigInt(growthRateFx | 0); // Q16.16 minutes
  const numer = g * BigInt(60 * TICKS_PER_SECOND);
  const denom = 65536n; // 2^16 (Q16.16 scale)
  const t = (numer + denom / 2n) / denom;
  const ti = Number(t);
  return ti < 1 ? 1 : ti | 0;
}

// ---------------------------------------------------------------------------
// Harvester / refinery / dock helpers
// ---------------------------------------------------------------------------

/** True iff `e` is a live harvester per its unit def (isHarvester). */
export function isHarvesterEntity(world: World, e: Entity): boolean {
  if (e.state === EntityState.Dead) return false;
  const name = world.types.nameOf(e.typeId);
  if (name === undefined) return false;
  const def = getUnitDef(world.rules, name);
  return def?.isHarvester === true;
}

/** The carry capacity (bails) of a harvester entity, or 0 if unknown. */
function harvesterCapacityOf(world: World, e: Entity): number {
  const name = world.types.nameOf(e.typeId);
  if (name === undefined) return 0;
  const def = getUnitDef(world.rules, name);
  return def?.harvesterCapacity ?? 0;
}

/** Get (creating a zeroed record if absent) the harvester state for an entity id. */
export function harvesterStateOf(world: World, entityId: number): HarvesterState {
  const map = world.game.global.harvesters;
  let s = map.get(entityId);
  if (s === undefined) {
    s = {
      entityId,
      phase: HarvesterPhase.Idle,
      cargo: 0,
      oreCellX: -1,
      oreCellY: -1,
      refineryId: -1,
      timer: 0,
      directedCellX: -1,
      directedCellY: -1,
      lastFailedOreCell: -1,
      seekFailures: 0,
      pinnedRefinery: 0,
    };
    map.set(entityId, s);
  }
  return s;
}

/** Get (creating if absent) the dock record for a refinery entity id. */
function dockOf(world: World, refineryId: number): RefineryDock {
  const map = world.game.global.docks;
  let d = map.get(refineryId);
  if (d === undefined) {
    d = { refineryId, occupantId: -1, queue: [] };
    map.set(refineryId, d);
  }
  return d;
}

/**
 * The dock cell for a refinery: a fixed, documented offset on its foundation. Vanilla
 * refineries have a specific docking tile a harvester slides onto; we do not model the
 * art-driven exact tile, so we pick the BOTTOM-LEFT foundation cell as the dock cell
 * (deterministic, always within the footprint). FIDELITY: the exact retail dock offset
 * (from the building's art `DockingOffset`) is not modeled; the bottom-left cell is a
 * fixed stand-in that keeps docking positions deterministic and on the foundation.
 */
export function dockCellFor(def: SimBuildingDef, anchorX: number, anchorY: number): { x: number; y: number } {
  const x = anchorX | 0;
  const y = (anchorY + def.foundation.h - 1) | 0;
  return { x, y };
}

/** The dock cell (in cells) for a live refinery entity, or undefined if not a refinery. */
function refineryDockCell(world: World, refinery: Entity): { x: number; y: number } | undefined {
  const def = buildingDefOfEntity(world, refinery);
  if (def === undefined || !def.isRefinery) return undefined;
  return dockCellFor(def, refinery.cellX, refinery.cellY);
}

/**
 * Fix 4: the dock cell a RETURNING harvester should actually head for. The canonical dock cell
 * (dockCellFor — bottom-left foundation tile, inside the footprint) is the PREFERRED target, but
 * when an adjacent building walls the approach so A* cannot reach it, a FULL harvester would dock
 * forever (deadlock). We therefore tolerate alternatives: return the canonical cell when a path to
 * it exists (allowing the occupied-goal inside the footprint), otherwise the FIRST free passable
 * cell in a deterministic ring scan around the footprint that the harvester can actually reach.
 * Undefined only if nothing at all is reachable (harvester waits and retries next tick — no crash,
 * no deadlock). Pure aside from the A* queries; deterministic (fixed scan order, no rng).
 */
function refineryDockApproach(
  world: World,
  refinery: Entity,
  harvester: Entity,
): { x: number; y: number } | undefined {
  const def = buildingDefOfEntity(world, refinery);
  if (def === undefined || !def.isRefinery) return undefined;
  const canonical = dockCellFor(def, refinery.cellX, refinery.cellY);
  const from = { x: harvester.cellX, y: harvester.cellY };
  // Already standing on the canonical dock cell (mid-dock): keep it.
  if (harvester.cellX === canonical.x && harvester.cellY === canonical.y) return canonical;
  // Prefer the canonical dock cell when it is reachable (occupied-goal: it is inside the
  // footprint, so a normal path would be rejected — allow the occupied goal like the docking
  // steer does).
  if (findPath(world, from, canonical, { allowOccupiedGoal: true }) !== null) return canonical;
  // Canonical unreachable (walled in): scan free passable cells ringing the footprint in
  // deterministic row-major, outward-ring order and take the FIRST the harvester can path to as a
  // fallback dock cell. This is the "try multiple free cells adjacent to the refinery" tolerance.
  const fx0 = refinery.cellX;
  const fy0 = refinery.cellY;
  const fx1 = fx0 + def.foundation.w - 1;
  const fy1 = fy0 + def.foundation.h - 1;
  const g = world.game.global;
  for (let d = 1; d <= DOCK_FALLBACK_MAX_RING; d++) {
    const x0 = fx0 - d, y0 = fy0 - d, x1 = fx1 + d, y1 = fy1 + d;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        // Only the border of THIS ring (Chebyshev distance exactly d).
        if (x >= x0 + 1 && x <= x1 - 1 && y >= y0 + 1 && y <= y1 - 1) continue;
        if (!world.inBounds(x, y) || !world.isPassable(x, y)) continue;
        if ((g.occupancy[y * g.width + x] as number) !== 0) continue;
        if (findPath(world, from, { x, y }) !== null) return { x, y };
      }
    }
  }
  return undefined;
}

/** Max ring distance searched for an alternate dock cell when the canonical one is walled off. */
const DOCK_FALLBACK_MAX_RING = 4;

/**
 * Round-4 c5 P2: the DISTINCT waiting cell for the rank-th QUEUED harvester at a refinery.
 * Non-front harvesters used to "wait in place" ON the canonical dock cell, so the occupant and
 * every waiter physically stacked on one tile (retail queues them beside the refinery). Scan the
 * footprint's outward rings in the same deterministic order as refineryDockApproach, collect
 * free passable reachable cells, and return the rank-th (rank 0 = first waiter). Undefined when
 * the ring offers nothing reachable — the caller keeps the old wait-in-place behavior (tolerant,
 * never a deadlock). Deterministic: fixed scan order, no rng, rank comes from the FIFO index.
 */
function waitingRingCell(
  world: World,
  refinery: Entity,
  rank: number,
  harvester: Entity,
): { x: number; y: number } | undefined {
  const def = buildingDefOfEntity(world, refinery);
  if (def === undefined) return undefined;
  const fx0 = refinery.cellX;
  const fy0 = refinery.cellY;
  const fx1 = fx0 + def.foundation.w - 1;
  const fy1 = fy0 + def.foundation.h - 1;
  const g = world.game.global;
  const from = { x: harvester.cellX, y: harvester.cellY };
  let seen = 0;
  for (let d = 1; d <= DOCK_FALLBACK_MAX_RING; d++) {
    const x0 = fx0 - d, y0 = fy0 - d, x1 = fx1 + d, y1 = fy1 + d;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (x >= x0 + 1 && x <= x1 - 1 && y >= y0 + 1 && y <= y1 - 1) continue;
        if (!world.inBounds(x, y) || !world.isPassable(x, y)) continue;
        if ((g.occupancy[y * g.width + x] as number) !== 0) continue;
        // Skip cells another unit (e.g. an already-parked waiter) is standing on.
        if ((g.unitOccupancy[y * g.width + x] as number) !== 0) continue;
        if (findPath(world, from, { x, y }) === null) continue;
        if (seen === rank) return { x, y };
        seen++;
      }
    }
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Deterministic nearest-target scans
// ---------------------------------------------------------------------------

/**
 * The nearest ore-bearing cell to (fromCellX, fromCellY), by squared-euclidean cell
 * distance, tie-broken deterministically by (distance, y, x) ascending — so two peers
 * always pick the identical cell. Scans the whole oreByCell grid in row-major order.
 * Returns undefined if no cell bears ore. Pure.
 *
 * When `preferCellX/Y` is given (>= 0), an ore cell AT that exact cell wins outright
 * (player-directed harvest); otherwise the global nearest is chosen.
 *
 * `skipNearest` (>= 0) is the ORDINAL SKIP for the multi-pocket-wedge fix: the scan returns
 * the (skipNearest+1)-th nearest harvestable cell in (distance, y, x) order — i.e. it SKIPS
 * the `skipNearest` nearest candidates — so a caller that has failed to path to the N nearest
 * fields can deterministically probe the next one without tracking a set of failed cells.
 * Returns undefined when the skip exhausts every harvestable cell. The directed-cell override
 * ignores the skip (an explicit player order always wins while its cell bears ore). Pure.
 */
export function nearestOreCell(
  world: World,
  fromCellX: number,
  fromCellY: number,
  preferCellX = -1,
  preferCellY = -1,
  blockedPacked = -1,
  skipNearest = 0,
): { x: number; y: number } | undefined {
  const g = world.game.global;
  const ore = g.oreByCell;
  const occ = g.occupancy;
  const w = g.width;
  // A cell whose ore is BURIED under a building (occupancy != 0) can never be harvested —
  // it is unreachable, and selecting it would deadlock the harvester (seekOre would keep
  // re-picking an ore cell it cannot path to and go Idle forever). Skip such cells here so
  // the seek always yields a harvestable field. Deterministic: occupancy is hashed state.
  // A cell whose packed index equals `blockedPacked` (>= 0) is ALSO skipped: it is the cell
  // the caller (seekOre) just failed to path to (empty A* route), so re-selecting it would
  // re-wedge the harvester. Skipping it forces a DIFFERENT reachable field on re-selection.
  const harvestable = (x: number, y: number): boolean =>
    (ore[y * w + x] as number) > 0 &&
    (occ[y * w + x] as number) === 0 &&
    (blockedPacked < 0 || y * w + x !== blockedPacked);
  // Directed target: honor it iff it still bears (harvestable) ore.
  if (preferCellX >= 0 && preferCellY >= 0 && world.inBounds(preferCellX, preferCellY)) {
    if (harvestable(preferCellX, preferCellY)) {
      return { x: preferCellX | 0, y: preferCellY | 0 };
    }
  }
  // ORDINAL-SKIP scan: pass n finds the minimal (dist, y, x) key STRICTLY GREATER than the
  // key found by pass n-1, so pass n yields the (n+1)-th nearest harvestable cell. With the
  // default skipNearest=0 this is a single pass, byte-identical to the original scan. Each
  // pass is the same deterministic row-major sweep; cost is O((skip+1) * cells), and the skip
  // is bounded by the harvestable-cell count (the caller resets it when a pass finds nothing).
  let prevDist = -1;
  let prevY = -1;
  let prevX = -1;
  for (let n = 0; ; n++) {
    let best: { x: number; y: number } | undefined;
    let bestDist = 0;
    for (let y = 0; y < g.height; y++) {
      for (let x = 0; x < w; x++) {
        if (!harvestable(x, y)) continue;
        const dx = x - fromCellX;
        const dy = y - fromCellY;
        const dist = dx * dx + dy * dy;
        // Skip keys at or below the previous pass's key (already yielded ordinals).
        if (
          prevDist >= 0 &&
          (dist < prevDist || (dist === prevDist && (y < prevY || (y === prevY && x <= prevX))))
        ) continue;
        if (best === undefined || dist < bestDist) {
          best = { x, y };
          bestDist = dist;
        }
        // Equal distance: (y, x) ascending already wins because we scan row-major and
        // only replace on strictly-smaller distance, so the FIRST (lowest y, then lowest
        // x) equal-distance cell is retained. That is the documented tie-break.
      }
    }
    if (best === undefined || n >= skipNearest) return best;
    prevDist = bestDist;
    prevY = best.y;
    prevX = best.x;
  }
}

/**
 * The nearest live friendly refinery to (fromCellX, fromCellY) for `playerIndex`, by
 * squared-euclidean distance from the harvester to the refinery's dock cell, tie-broken
 * by ascending entity id (deterministic). Returns the entity, or undefined if none.
 */
export function nearestRefinery(
  world: World,
  playerIndex: number,
  fromCellX: number,
  fromCellY: number,
): Entity | undefined {
  let best: Entity | undefined;
  let bestDist = 0;
  for (const e of world.entities.valuesInOrder()) {
    if (e.owner !== playerIndex || e.state === EntityState.Dead) continue;
    const dockCell = refineryDockCell(world, e);
    if (dockCell === undefined) continue;
    const dx = dockCell.x - fromCellX;
    const dy = dockCell.y - fromCellY;
    const dist = dx * dx + dy * dy;
    // Entity iteration is in ascending insertion (== id) order, so retaining only on
    // strictly-smaller distance keeps the lowest-id refinery on ties. Documented.
    if (best === undefined || dist < bestDist) {
      best = e;
      bestDist = dist;
    }
  }
  return best;
}

/**
 * Round-4 P1: the nearest live friendly refinery to (fromCellX, fromCellY) whose dock is ACTUALLY
 * REACHABLE for this harvester (refineryDockApproach succeeds — canonical dock cell or a ring
 * fallback cell it can path to), scanning candidates nearest-first by the SAME squared-euclidean
 * metric as nearestRefinery, tie-broken by ascending entity id. Returns the refinery together with
 * the reachable approach cell, or undefined when NO friendly refinery has a reachable approach.
 *
 * This is the fallthrough for the unreachable-nearest deadlock: when a full harvester's euclid-
 * nearest refinery is walled off (its approach undefined every tick) while a FARTHER refinery is
 * reachable, returnToRefinery calls this to reroute to the reachable one instead of stalling in
 * place forever. It is invoked ONLY in that stall case (the locked target has no reachable
 * approach this tick), NEVER on the happy path, so the per-candidate A* probes stay off the hot
 * path. Pure function of current world state: deterministic candidate order (id, then a stable
 * (dist,id) sort) and deterministic A* — no wall-clock, no rng.
 */
function nearestReachableRefinery(
  world: World,
  harvester: Entity,
  playerIndex: number,
  fromCellX: number,
  fromCellY: number,
): { refinery: Entity; approach: { x: number; y: number } } | undefined {
  const candidates: { e: Entity; dist: number }[] = [];
  for (const e of world.entities.valuesInOrder()) {
    if (e.owner !== playerIndex || e.state === EntityState.Dead) continue;
    const dockCell = refineryDockCell(world, e);
    if (dockCell === undefined) continue;
    const dx = dockCell.x - fromCellX;
    const dy = dockCell.y - fromCellY;
    candidates.push({ e, dist: dx * dx + dy * dy });
  }
  // Nearest-first; ties broken by ascending entity id (explicit, engine-independent).
  candidates.sort((a, b) => a.dist - b.dist || a.e.id - b.e.id);
  for (const c of candidates) {
    const approach = refineryDockApproach(world, c.e, harvester);
    if (approach !== undefined) return { refinery: c.e, approach };
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Movement goal helpers (set the goal; movementSystem integrates it later this tick)
// ---------------------------------------------------------------------------

/**
 * Point a harvester's movement at a cell via real A* pathfinding (path/movement.ts). The
 * harvester follows the planned grid path at its def-derived speed, exactly like a
 * MoveEntity order. If the target cell is unreachable (blocked field / no route), the
 * harvester stops (goes Idle); its state machine re-selects a target on the next tick, so
 * an unreachable goal degrades to "wait and retry" deterministically rather than stalling.
 * Returns TRUE iff a path was assigned (the harvester is now Moving), FALSE if the goal was
 * unreachable (empty A* route) — the caller uses this to blacklist an unreachable ore cell so
 * it is not re-selected forever (the harvester-wedge fix).
 */
function steerToCell(
  world: World,
  e: Entity,
  cellX: number,
  cellY: number,
  allowOccupiedGoal = false,
): boolean {
  const opts = allowOccupiedGoal ? { allowOccupiedGoal: true } : {};
  if (!startMoveToCell(world, e, cellX, cellY, opts)) {
    stopMoving(e);
    return false;
  }
  return true;
}

/** True iff the harvester is centered on (cellX, cellY) (its cell matches). */
function atCell(e: Entity, cellX: number, cellY: number): boolean {
  return e.cellX === cellX && e.cellY === cellY;
}

// ---------------------------------------------------------------------------
// HarvestOrder — player directs a harvester to a specific ore field
// ---------------------------------------------------------------------------

/** Result of a HarvestOrder attempt. */
export interface HarvestResult {
  readonly ok: boolean;
  readonly reason: 'bad-player' | 'no-entity' | 'not-owner' | 'dead' | 'not-harvester' | '';
}

/**
 * Direct a harvester (by entity id) to harvest at/near a specific ore cell. Validates
 * ownership and that the entity is a live harvester. On success the harvester's directed
 * field is set and it is put into SeekOre toward that cell; when the directed field is
 * exhausted the harvester reverts to auto-harvest (nearest field). Player-issued via
 * HarvestOrder (orders.ts) and applied in advance().
 */
export function harvestOrder(
  world: World,
  playerIndex: number,
  entityId: number,
  cellX: number,
  cellY: number,
  refineryId = -1,
): HarvestResult {
  if (world.player(playerIndex) === undefined) return { ok: false, reason: 'bad-player' };
  const e = world.entities.get(entityId);
  if (e === undefined) return { ok: false, reason: 'no-entity' };
  if (e.owner !== playerIndex) return { ok: false, reason: 'not-owner' };
  if (e.state === EntityState.Dead) return { ok: false, reason: 'dead' };
  if (!isHarvesterEntity(world, e)) return { ok: false, reason: 'not-harvester' };

  const s = harvesterStateOf(world, entityId);
  const cap = harvesterCapacityOf(world, e);

  // DOCK-AT-REFINERY order: the id names a specific OWN live refinery to unload at. Validate it is
  // an owned, live refinery (refineryDockCell is undefined for anything else); a foreign / hostile /
  // non-refinery / dead id falls through to plain ore-cell harvest semantics deterministically.
  const rid = refineryId | 0;
  const pinned = rid >= 0 ? world.entities.get(rid) : undefined;
  const pinnedOk =
    pinned !== undefined &&
    pinned.owner === playerIndex &&
    pinned.state !== EntityState.Dead &&
    refineryDockCell(world, pinned) !== undefined;
  if (rid >= 0 && pinnedOk) {
    // NO-OP RE-PIN GUARD: if the harvester is ALREADY pinned to THIS exact refinery and is mid-cycle
    // (SeekOre / Harvesting / ReturnToRefinery / Docking / Unloading), a re-issue of the SAME pin must
    // do NOTHING — the pin is already in force (it persists across loads, cycle-7 FIX 3). Without this,
    // spamming the same dock order releases the dock slot AND resets the phase every tick: it snaps a
    // mid-harvest cargo>0 harvester to ReturnToRefinery (aborting the harvest) and oscillates
    // Docking<->ReturnToRefinery forever, banking ZERO income. The guard deliberately EXCLUDES
    // Idle/Manual/Stopped so a re-pin still WAKES a stopped/manually-moved harvester back into the
    // cycle. Re-pinning to a DIFFERENT refinery (rid !== s.refineryId) also falls through and re-routes.
    if (
      s.pinnedRefinery === 1 &&
      s.refineryId === rid &&
      (s.phase === HarvesterPhase.SeekOre ||
        s.phase === HarvesterPhase.Harvesting ||
        s.phase === HarvesterPhase.ReturnToRefinery ||
        s.phase === HarvesterPhase.Docking ||
        s.phase === HarvesterPhase.Unloading)
    ) {
      return { ok: true, reason: '' };
    }
    // Release any dock slot the harvester currently holds elsewhere (Fix 5), then PIN the named
    // refinery: it returns/unloads THERE (not the nearest) until the pin is cleared (refinery dies
    // or a later order retargets it). An empty harvester just re-seeks ore and only docks to unload;
    // a loaded one heads straight for the pinned refinery.
    releaseDockSlot(world, entityId, s.refineryId);
    s.refineryId = rid;
    s.pinnedRefinery = 1;
    s.directedCellX = -1;
    s.directedCellY = -1;
    s.oreCellX = -1;
    s.oreCellY = -1;
    s.phase = s.cargo > 0 ? HarvesterPhase.ReturnToRefinery : HarvesterPhase.SeekOre;
    return { ok: true, reason: '' };
  }

  // Plain ore-cell harvest: direct the field, clear any refinery pin (auto-nearest resumes).
  s.directedCellX = cellX | 0;
  s.directedCellY = cellY | 0;
  s.pinnedRefinery = 0;
  // If it has room, go seek the directed field now; if full, let it finish unloading
  // first (it will use the directed field once it returns to SeekOre).
  if (s.cargo < cap) {
    // Fix 5: if the harvester was heading to / waiting at / occupying a dock when redirected,
    // release its dock slot so it does not stay wedged as a phantom occupant/queue entry blocking
    // other harvesters. (Only meaningful while it held a refinery target; no-op otherwise.)
    releaseDockSlot(world, entityId, s.refineryId);
    s.refineryId = -1;
    s.phase = HarvesterPhase.SeekOre;
    s.oreCellX = -1;
    s.oreCellY = -1;
  }
  return { ok: true, reason: '' };
}

/**
 * Fix 6: a player MoveEntity order on a harvester must cleanly OVERRIDE its harvest cycle rather
 * than being snapped back by the economy state machine next tick. Called from the MoveEntity order
 * path (world/advance.ts) BEFORE the move is planned. If `entityId` is a live harvester, we:
 *   * release any dock occupant/queue slot it held (Fix 5 — do not wedge the dock while it leaves),
 *   * clear its refinery/ore targets and any directed field, KEEPING cargo, and
 *   * park it in HarvesterPhase.Manual so the economy loop leaves it alone until the manual move
 *     finishes; it then reverts to auto-harvest (Idle) on its own.
 * No-op (returns false) when the entity is not a harvester, so non-harvester moves are unaffected.
 */
export function overrideHarvesterWithMove(world: World, entityId: number): boolean {
  const e = world.entities.get(entityId);
  if (e === undefined || !isHarvesterEntity(world, e)) return false;
  if (!world.game.global.harvesters.has(entityId)) return false;
  const s = harvesterStateOf(world, entityId);
  releaseDockSlot(world, entityId, s.refineryId);
  s.refineryId = -1;
  s.pinnedRefinery = 0; // a manual move retargets the harvester: drop any refinery pin
  s.oreCellX = -1;
  s.oreCellY = -1;
  s.directedCellX = -1;
  s.directedCellY = -1;
  s.timer = 0;
  s.phase = HarvesterPhase.Manual; // cargo intentionally preserved
  return true;
}

/**
 * cycle-4 P2-5: a player Stop order on a harvester must IDLE it in place — retail Stop halts the
 * harvester and it stays put until re-ordered, rather than re-planning and driving off next tick.
 * Called from the Stop order path (game/combat.ts stopEntity) when the entity is a live harvester.
 * We release any dock slot it held, clear its refinery/ore targets, directed field, and refinery
 * pin, KEEP its cargo, and park it in {@link HarvesterPhase.Stopped} — a held-at-rest phase that
 * (unlike Manual) never auto-reverts to Idle, so the harvester does nothing until the player issues
 * a new order. A subsequent HarvestOrder resumes the cycle; a MoveEntity switches it to Manual.
 * No-op (returns false) when the entity is not a registered harvester, so a Stop on any other unit
 * is unaffected (combat.ts still clears its movement/combat task normally).
 */
export function stopHarvester(world: World, entityId: number): boolean {
  const e = world.entities.get(entityId);
  if (e === undefined || !isHarvesterEntity(world, e)) return false;
  if (!world.game.global.harvesters.has(entityId)) return false;
  const s = harvesterStateOf(world, entityId);
  releaseDockSlot(world, entityId, s.refineryId);
  s.refineryId = -1;
  s.pinnedRefinery = 0; // Stop drops the refinery pin
  s.oreCellX = -1;
  s.oreCellY = -1;
  s.directedCellX = -1; // and any directed field
  s.directedCellY = -1;
  s.timer = 0;
  s.phase = HarvesterPhase.Stopped; // cargo intentionally preserved
  return true;
}

// ---------------------------------------------------------------------------
// Free-harvester spawn hook (called by the construction placement path)
// ---------------------------------------------------------------------------

/**
 * Spawn a building's `FreeUnit=` (e.g. NAREFN -> HARV) as an owned, full-health unit
 * at a deterministic free cell adjacent to the building, and register a harvester state
 * for it so it begins auto-harvesting. No-op if the building has no freeUnit or the unit
 * id is unknown. Called from the construction/placement hook when a building comes into
 * existence (see construction.ts). Returns the new entity id, or -1 if none spawned.
 *
 * Placement of the free unit uses the same FRONT-FIRST ring scan production uses for factory
 * exits ({@link frontFreeRingCell} — a deterministic outward search for the first free
 * passable cell, preferring the building's screen-south front so the unit is not hidden
 * behind the building sprite), so two peers place it identically. If no free cell is found the
 * unit is not spawned (documented edge).
 */
export function spawnFreeUnit(world: World, playerIndex: number, building: Entity): number {
  const bdef = buildingDefOfEntity(world, building);
  if (bdef === undefined || bdef.freeUnit === '') return -1;
  const udef = getUnitDef(world.rules, bdef.freeUnit);
  if (udef === undefined) return -1;

  const cell = frontFreeRingCell(
    world,
    building.cellX,
    building.cellY,
    bdef.foundation.w,
    bdef.foundation.h,
  );
  if (cell === undefined) return -1;

  const half = LEPTONS_PER_CELL >> 1;
  const id = world.allocEntityId();
  const e: Entity = {
    id,
    typeId: world.types.intern(canonType(bdef.freeUnit)),
    owner: playerIndex,
    cellX: cell.x | 0,
    cellY: cell.y | 0,
    posX: (cell.x | 0) * LEPTONS_PER_CELL + half,
    posY: (cell.y | 0) * LEPTONS_PER_CELL + half,
    facing: 0,
    turretFacing: 0,
    hp: udef.strength | 0,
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
  world.entities.set(id, e);
  // Stage-1 unit occupancy: the free harvester reserves its spawn cell (units no longer stack).
  addUnitCell(world, e.cellX, e.cellY);
  if (udef.isHarvester) harvesterStateOf(world, id); // register so it auto-harvests
  return id;
}

// ---------------------------------------------------------------------------
// The per-tick economy system (SLOT_ECONOMY body)
// ---------------------------------------------------------------------------

/**
 * SLOT_ECONOMY body. Fixed sub-phase order (documented; part of the determinism
 * contract, mirroring systems.ts):
 *   E1. Recompute each player's storage capacity from live refineries/silos.
 *   E2. Reap dead harvesters/refineries from the economy containers (free docks).
 *   E3. Step every live harvester's state machine, in ascending entity-id order.
 *   E4. Sweep each player's unprocessed-ore buffer into spendable credits.
 *   E5. Ore regrowth (GrowthRate-gated, single rng draw per pass).
 *   E6. Emit coalesced CreditsChanged events for players whose credits moved.
 *
 * Deterministic: integer-only, no float/Date, all iteration over ordered structures or
 * ascending-id key order; the single rng draw in E5 is the only rng consumed and is
 * independent of map content.
 */
export function economySystem(world: World): void {
  const creditsBefore = world.players.map((p) => p.credits);

  recomputeStorage(world); // E1
  reapEconomyEntities(world); // E2
  stepHarvesters(world); // E3
  sweepBuffers(world); // E4
  regrowOre(world); // E5

  emitCreditsChanged(world, creditsBefore); // E6
}

/** E1: storageCapacity = sum of each player's live refineries'/silos' `storage`. */
function recomputeStorage(world: World): void {
  const caps = new Array<number>(world.players.length).fill(0);
  for (const e of world.entities.valuesInOrder()) {
    if (e.owner < 0 || e.owner >= caps.length || e.state === EntityState.Dead) continue;
    const def = buildingDefOfEntity(world, e);
    if (def === undefined || def.storage <= 0) continue;
    caps[e.owner] = (caps[e.owner]! + def.storage) | 0;
  }
  for (let i = 0; i < world.players.length; i++) {
    world.game.players[i]!.economy.storageCapacity = caps[i]!;
  }
}

/**
 * E2: drop harvester states whose entity is gone, and dock records whose refinery is
 * gone; also clear a dock occupant/queue entry that references a dead harvester so the
 * FIFO never blocks on a ghost. Deterministic (ascending key order).
 */
function reapEconomyEntities(world: World): void {
  const g = world.game.global;
  for (const id of [...g.harvesters.keys()].sort((a, b) => a - b)) {
    const e = world.entities.get(id);
    if (e === undefined || e.state === EntityState.Dead) g.harvesters.delete(id);
  }
  for (const id of [...g.docks.keys()].sort((a, b) => a - b)) {
    const refinery = world.entities.get(id);
    const dead = refinery === undefined || refinery.state === EntityState.Dead;
    if (dead) {
      g.docks.delete(id);
      continue;
    }
    const d = g.docks.get(id)!;
    if (d.occupantId >= 0 && !world.game.global.harvesters.has(d.occupantId)) d.occupantId = -1;
    if (d.queue.length > 0) d.queue = d.queue.filter((h) => world.game.global.harvesters.has(h));
  }
}

/** E3: advance every live harvester's state machine in ascending entity-id order. */
function stepHarvesters(world: World): void {
  const g = world.game.global;
  const ids = [...g.harvesters.keys()].sort((a, b) => a - b);
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]!;
    const e = world.entities.get(id);
    if (e === undefined || e.state === EntityState.Dead) continue;
    if (!isHarvesterEntity(world, e)) continue;
    stepOneHarvester(world, e, g.harvesters.get(id)!);
  }
}

/** One harvester's state-machine transition for this tick. */
function stepOneHarvester(world: World, e: Entity, s: HarvesterState): void {
  const cap = harvesterCapacityOf(world, e);
  switch (s.phase) {
    case HarvesterPhase.Idle:
      beginSeek(world, e, s, cap);
      return;
    case HarvesterPhase.SeekOre:
      seekOre(world, e, s);
      return;
    case HarvesterPhase.Harvesting:
      harvest(world, e, s, cap);
      return;
    case HarvesterPhase.ReturnToRefinery:
      returnToRefinery(world, e, s);
      return;
    case HarvesterPhase.Docking:
      docking(world, e, s);
      return;
    case HarvesterPhase.Unloading:
      unloading(world, e, s);
      return;
    case HarvesterPhase.Manual:
      // Fix 6: a player MoveEntity took manual control. Do nothing while the harvester is still
      // executing that move (Moving); once it is genuinely Idle again (arrived / stopped), resume
      // auto-harvest by reverting to Idle. Cargo was preserved by the override, so a partly-loaded
      // harvester will return-to-refinery on its own via the normal Idle -> SeekOre -> ... cycle.
      if (e.state !== EntityState.Moving) s.phase = HarvesterPhase.Idle;
      return;
    case HarvesterPhase.Stopped:
      // Player-issued Stop (stopHarvester): stay put at rest, holding cargo. Do NOTHING — unlike
      // Manual this NEVER auto-reverts to Idle, so the harvester will not re-plan and drive off. It
      // resumes only when the player re-orders it (a HarvestOrder sets a phase; a MoveEntity ->
      // Manual). This is the retail "Stop idles the harvester in place" behavior.
      return;
    default:
      s.phase = HarvesterPhase.Idle;
      return;
  }
}

/**
 * Idle -> pick a field (directed if set, else nearest) and enter SeekOre.
 *
 * LOADED-IDLE UNLOAD-FIRST (SIM fix P1/P2): if the harvester carries a MEANINGFUL load when it goes
 * Idle (cargo >= half capacity), it RETURNS to a refinery and unloads BEFORE seeking more ore, exactly
 * like retail — a harvester that becomes idle part-way home (e.g. a Manual move ended, or a field ran
 * dry) should bank what it holds, not wander off to a distant field first. This also breaks the P1
 * deadlock: a FULLY-LOADED harvester that reaches Idle with NO reachable ore would otherwise park
 * stranded forever with its cargo (seekOre finds nothing, parkStranded idles it) — nearestOreCell being
 * empty is irrelevant to a return. `cargo >= (cap+1)>>1` is the deterministic half-capacity rule (round
 * up so a 1-capacity harvester still returns when it holds its single bail); integer-only. A LESS-than-
 * half load falls through to the normal seek, so a barely-loaded harvester keeps topping up first.
 *
 * STRANDED THROTTLE (harvester-wedge fix): a harvester that failed to reach any ore last tick has
 * `s.lastFailedOreCell >= 0` (a persistent "stranded" marker set by parkStranded). To avoid a
 * stranded fleet re-running the O(cells) ore scan + A* every tick, we only RE-PROBE on ticks where
 * `(world.tick + entityId) % SEEK_IDLE_RETRY_PERIOD === 0` — staggered by id so peers stay in sync
 * and the load is spread. A harvester with no stranded marker (freshly Idle: just spawned, finished
 * unloading, or resumed from Manual) seeks IMMEDIATELY, so normal cycles are never delayed.
 *
 * BLACKLIST-STALL FIX: a cell is blacklisted (s.lastFailedOreCell) when it bore ore but had NO A*
 * route AT THAT MOMENT — e.g. a pocket temporarily walled off by a building/unit. If that pocket
 * is the ONLY ore and later becomes reachable, seekOre would keep EXCLUDING it forever (it always
 * passes the blacklist to nearestOreCell), so the harvester idles permanently even though ore is
 * now reachable. On each staggered RE-PROBE tick we therefore CLEAR the blacklist before re-
 * seeking, so a previously-failed cell is re-attempted. If it is still unreachable seekOre simply
 * re-blacklists it and re-parks (idempotent), so clearing costs nothing when the block persists;
 * but the moment the route opens the harvester resumes on the next retry tick (within one
 * SEEK_IDLE_RETRY_PERIOD, ~128 ticks worst case). Deterministic (no rng; hashed HarvesterState).
 */
function beginSeek(world: World, e: Entity, s: HarvesterState, cap: number): void {
  // LOADED-IDLE UNLOAD-FIRST: a meaningfully-loaded idle harvester banks its cargo before seeking
  // more ore (P2), which also rescues a full harvester stranded with no reachable ore (P1). Round
  // half-capacity UP so even a 1-bail-capacity harvester returns when it holds its bail.
  if (cap > 0 && s.cargo >= ((cap + 1) >> 1)) {
    beginReturn(world, e, s);
    return;
  }
  if (s.lastFailedOreCell >= 0 && (world.tick + e.id) % SEEK_IDLE_RETRY_PERIOD !== 0) {
    // Stranded and not a retry tick: stay Idle (cheap) and wait for the next staggered probe.
    // Do NOT interrupt an in-flight strand-sidestep hop (parkStranded steered off a shared
    // cell); stopping mid-hop would re-freeze the stack the sidestep is resolving.
    if (e.state !== EntityState.Moving) stopMoving(e);
    return;
  }
  // Re-probe tick (or never stranded): drop any stale blacklist so a pocket that was only
  // TEMPORARILY unreachable is re-attempted now that it may have opened up.
  s.lastFailedOreCell = -1;
  s.phase = HarvesterPhase.SeekOre;
  s.oreCellX = -1;
  s.oreCellY = -1;
  seekOre(world, e, s);
}

/**
 * Idle-retry cadence (ticks) for a harvester that can reach NO ore field this tick (every
 * bearing field is unreachable / blacklisted). It parks Idle and only re-attempts selection on
 * ticks where `(world.tick + entityId) % SEEK_IDLE_RETRY_PERIOD === 0`, so a fleet of stranded
 * harvesters does not all re-run the (bounded but non-trivial) A* selection every single tick —
 * the retries are STAGGERED by entity id. Deterministic (pure function of tick + id).
 */
const SEEK_IDLE_RETRY_PERIOD = 64;

/**
 * Round-4 c29: commitment window (ticks) for the returnToRefinery STALL-BRANCH reroute. When a full
 * harvester's locked target has no reachable dock approach this tick, the reroute fallthrough
 * (nearestReachableRefinery) is evaluated for a given harvester ONLY on ticks where
 * `(world.tick % REROUTE_HYSTERESIS_TICKS) === (entityId % REROUTE_HYSTERESIS_TICKS)`; on every
 * OTHER stalled tick the harvester keeps the pre-c28 wait-in-place. This is a STATELESS hysteresis
 * — no new persistent per-harvester counter, nothing to hash — that fixes the c28 regression where
 * two refineries reachable only through sole corridors sealed on ALTERNATING ticks made the target
 * flip refA<->refB every tick and the harvester steer opposite directions alternately, netting zero
 * motion (frozen forever). Because K is EVEN, every eval tick for a given harvester falls on the
 * SAME tick-parity, so it re-commits to the SAME reachable refinery each window instead of chasing
 * whichever gap happens to be open this tick — progress accumulates on the ticks its committed
 * corridor is open and it docks, with a bounded number of switches. K = 8 (~0.5 s at base 15 tps):
 * long enough to break sub-second corridor flicker, short enough that a genuine permanent-wall
 * reroute still happens within <=8 extra ticks (well inside the c28 lock's 4000-tick budget).
 */
const REROUTE_HYSTERESIS_TICKS = 8;

/**
 * SeekOre: choose/keep an ore target and travel to it; arrival -> Harvesting.
 *
 * HARVESTER-WEDGE FIX. The old body called steerToCell and DISCARDED its result, so a target
 * that bears ore but has NO A* route (walled off / no reachable path) was re-selected every tick
 * forever — the harvester wedged in place indefinitely. Now: if steering to the chosen target
 * FAILS, we BLACKLIST that cell (s.lastFailedOreCell) and re-select a DIFFERENT reachable field
 * on the same tick (excluding the blacklisted one); if NO reachable field exists we park Idle and
 * retry on the staggered SEEK_IDLE_RETRY_PERIOD cadence. A successful steer / arrival clears the
 * blacklist. Convergence is guaranteed: each tick either the harvester makes progress toward a
 * reachable field, or — when truly nothing is reachable — it idles cheaply and re-probes later.
 *
 * MULTI-POCKET WEDGE FIX (ordinal skip). The single blacklist slot excludes only ONE cell per
 * selection, so with TWO OR MORE passable-but-unreachable pockets nearer than the first reachable
 * field the old flow ping-ponged: select A (fail) -> blacklist A, alt-select B (fail) -> park;
 * next staggered probe cleared the blacklist and restarted at A — the farther REACHABLE field was
 * never tried. Now every selection passes `s.seekFailures` to nearestOreCell as an ORDINAL SKIP
 * ("skip the N nearest harvestable cells"), and the counter INCREMENTS on each failed steer and
 * PERSISTS across the staggered retries, so consecutive failures walk deterministically down the
 * nearest-first ordering until a reachable field is hit (any success resets it to 0). When the
 * skip exhausts every ore cell the counter also resets, so the probe restarts from the nearest —
 * the whole scheme is bounded, integer-only, rng-free, and hashed (HarvesterState.seekFailures).
 */
function seekOre(world: World, e: Entity, s: HarvesterState): void {
  const g = world.game.global;
  // (Re)select a target if we have none or the current one is exhausted.
  const curValid = s.oreCellX >= 0 && s.oreCellY >= 0 && world.inBounds(s.oreCellX, s.oreCellY);
  const cur = curValid ? (g.oreByCell[s.oreCellY * g.width + s.oreCellX] as number) : 0;
  if (cur === 0) {
    let target = nearestOreCell(
      world, e.cellX, e.cellY, s.directedCellX, s.directedCellY, s.lastFailedOreCell, s.seekFailures,
    );
    if (target === undefined && s.seekFailures > 0) {
      // The ordinal skip walked past the END of the list: every field was probed and failed.
      // Restart the escalation from the nearest field THIS tick (bounded: the counter only
      // regrows through further real steer failures), so a pocket that has re-opened since the
      // failures accumulated is re-attempted without wasting a probe cycle.
      s.seekFailures = 0;
      target = nearestOreCell(
        world, e.cellX, e.cellY, s.directedCellX, s.directedCellY, s.lastFailedOreCell,
      );
    }
    if (target === undefined) {
      // No harvestable ore at all this tick (all depleted, buried, or blacklisted). Park Idle;
      // the blacklist is LEFT SET (>= 0 iff we had blacklisted something, else -1) and doubles
      // as the "stranded" marker beginSeek uses to gate re-probing to the staggered cadence.
      parkStranded(world, e, s);
      return;
    }
    s.oreCellX = target.x;
    s.oreCellY = target.y;
  }
  if (atCell(e, s.oreCellX, s.oreCellY)) {
    s.phase = HarvesterPhase.Harvesting;
    s.timer = HARVEST_TICKS_PER_BAIL;
    s.lastFailedOreCell = -1; // arrived: clear any stale blacklist
    s.seekFailures = 0;
    stopMoving(e);
    return;
  }
  if (steerToCell(world, e, s.oreCellX, s.oreCellY)) {
    // A route exists: we are moving. Clear the blacklist + failure ordinal (reachable).
    s.lastFailedOreCell = -1;
    s.seekFailures = 0;
    return;
  }
  // Unreachable target: blacklist it, ESCALATE the ordinal skip, and re-select a DIFFERENT
  // field THIS tick (excluding the failed cell and skipping the already-failed ordinals).
  //
  // DIRECTED-ORDER WEDGE FIX (P1): if the unreachable cell IS the player-directed target,
  // none of the machinery below can ever unwedge the harvester — nearestOreCell's directed
  // override wins every re-selection while the cell bears ore (it ignores the seekFailures
  // ordinal, and beginSeek's staggered re-probe clears the blacklist that would otherwise
  // exclude it), so the harvester re-steers at the walled directed cell forever with zero
  // income. CLEAR the directed target on the first failed route: player intent is honored
  // best-effort — one unreachable route reverts the harvester to auto-harvest, like retail.
  // The directed failure does NOT bump seekFailures (that ordinal walks the AUTO nearest-
  // first order, which the directed pick is not part of), so the same-tick alt-select below
  // starts at the true nearest reachable field. Deterministic: hashed-state writes, no rng.
  const failed = s.oreCellY * g.width + s.oreCellX;
  const wasDirected =
    s.directedCellX >= 0 && s.directedCellY >= 0 &&
    s.oreCellX === s.directedCellX && s.oreCellY === s.directedCellY;
  if (wasDirected) {
    s.directedCellX = -1;
    s.directedCellY = -1;
  }
  s.lastFailedOreCell = failed;
  if (!wasDirected) s.seekFailures = (s.seekFailures + 1) | 0;
  const alt = nearestOreCell(
    world, e.cellX, e.cellY, s.directedCellX, s.directedCellY, failed, s.seekFailures,
  );
  if (alt !== undefined && steerToCell(world, e, alt.x, alt.y)) {
    s.oreCellX = alt.x;
    s.oreCellY = alt.y;
    s.seekFailures = 0; // reachable field found: the escalation is done
    return;
  }
  // Nothing else reachable this tick: park Idle and retry on the staggered cadence. The
  // ordinal (s.seekFailures) is deliberately KEPT so the next probe starts deeper in the
  // nearest-first order instead of re-running the same failed prefix.
  parkStranded(world, e, s);
}

/**
 * Park a harvester Idle after failing to reach ANY ore field this tick. Leaves
 * `s.lastFailedOreCell` untouched: when >= 0 it both records the unreachable cell AND flags the
 * harvester as "stranded", which {@link beginSeek} uses to throttle re-probing to the staggered
 * {@link SEEK_IDLE_RETRY_PERIOD} cadence (so a stranded fleet is not re-running A* selection every
 * tick). Clears the ore target and stops movement. Deterministic; no rng.
 */
function parkStranded(world: World, e: Entity, s: HarvesterState): void {
  s.phase = HarvesterPhase.Idle;
  s.oreCellX = -1;
  s.oreCellY = -1;
  // CO-OCCUPANCY SIDESTEP (OSS-audit follow-up): harvesters are arrival-diversion
  // EXEMPT (they legitimately rest on ore cells / the dock tile), so strandees used
  // to idle IN PLACE even on a SHARED cell — when the only ore field depleted, every
  // harvester finishing its final unload parked ON the canonical dock cell, stacking
  // the fleet three deep (surfaced at harvesterCapacity <= 36, whose faster cycles
  // drain a small field mid-match). If another unit holds this cell, sidestep to the
  // first free reachable ring cell before idling. Races self-heal: the staggered
  // stranded re-probe calls back into this function, and (world.tick + id) staggering
  // means co-strandees re-evaluate on different ticks. Deterministic: fixed scan
  // order, no rng.
  if (unitCountAt(world, e.cellX, e.cellY) > 1) {
    const spot = strandSidestepCell(world, e);
    if (spot !== undefined && steerToCell(world, e, spot.x, spot.y)) return;
  }
  stopMoving(e);
}

/** Max ring distance scanned for a strand-sidestep cell (open ground: ring 1 suffices). */
const STRAND_SIDESTEP_MAX_RING = 4;

/**
 * The first free, passable, unit-empty, reachable cell ringing a stranded harvester's
 * own position, in the same deterministic row-major outward-ring order as
 * {@link waitingRingCell}. Undefined when the rings offer nothing (the caller then
 * accepts the shared cell — deadlock avoidance beats strict distinctness).
 */
function strandSidestepCell(world: World, e: Entity): { x: number; y: number } | undefined {
  const g = world.game.global;
  const from = { x: e.cellX, y: e.cellY };
  for (let d = 1; d <= STRAND_SIDESTEP_MAX_RING; d++) {
    const x0 = e.cellX - d, y0 = e.cellY - d, x1 = e.cellX + d, y1 = e.cellY + d;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (x > x0 && x < x1 && y > y0 && y < y1) continue; // border of THIS ring only
        if (!world.inBounds(x, y) || !world.isPassable(x, y)) continue;
        if ((g.occupancy[y * g.width + x] as number) !== 0) continue;
        if ((g.unitOccupancy[y * g.width + x] as number) !== 0) continue;
        if (findPath(world, from, { x, y }) === null) continue;
        return { x, y };
      }
    }
  }
  return undefined;
}

/** Harvesting: draw bails from the cell over time; full or depleted -> return home. */
function harvest(world: World, e: Entity, s: HarvesterState, cap: number): void {
  const g = world.game.global;
  if (s.timer > 0) {
    s.timer = (s.timer - 1) | 0;
    return;
  }
  // Time to draw a bail.
  const idx = s.oreCellY * g.width + s.oreCellX;
  const inBounds = world.inBounds(s.oreCellX, s.oreCellY);
  const available = inBounds ? (g.oreByCell[idx] as number) : 0;
  if (available > 0 && s.cargo < cap) {
    const take = Math.min(BAILS_PER_HARVEST_ACTION, available, cap - s.cargo);
    g.oreByCell[idx] = (available - take) & 0xffff;
    s.cargo = (s.cargo + take) | 0;
    if ((g.oreByCell[idx] as number) === 0) {
      world.pushEvent({ tick: world.tick, kind: ECONOMY_EVENTS.OreDepleted, detail: `${s.oreCellX},${s.oreCellY}` });
    }
    s.timer = HARVEST_TICKS_PER_BAIL;
  }
  // Decide whether to keep harvesting or head home.
  const nowFull = s.cargo >= cap;
  const cellEmpty = !inBounds || (g.oreByCell[idx] as number) === 0;
  if (nowFull) {
    world.pushEvent({ tick: world.tick, kind: ECONOMY_EVENTS.HarvesterFull, detail: `#${e.id}` });
    beginReturn(world, e, s);
  } else if (cellEmpty) {
    // This cell is done; look for another field. If none and we carry something, go
    // unload what we have; if none and empty-handed, seek keeps idling.
    const next = nearestOreCell(world, e.cellX, e.cellY, s.directedCellX, s.directedCellY);
    if (next !== undefined) {
      s.oreCellX = next.x;
      s.oreCellY = next.y;
      s.phase = HarvesterPhase.SeekOre;
    } else if (s.cargo > 0) {
      beginReturn(world, e, s);
    } else {
      s.phase = HarvesterPhase.Idle;
    }
  }
}

/**
 * Transition to ReturnToRefinery. When the harvester is PINNED to a specific refinery (a dock-at
 * order named it, {@link HarvesterState.pinnedRefinery}) and that refinery is still live, KEEP the
 * pinned refineryId so it unloads there rather than the nearest; otherwise clear the target and let
 * returnToRefinery pick the nearest friendly refinery. A pinned refinery that has died falls back to
 * nearest and the pin is dropped (see returnToRefinery).
 */
function beginReturn(world: World, e: Entity, s: HarvesterState): void {
  s.phase = HarvesterPhase.ReturnToRefinery;
  if (s.pinnedRefinery === 1 && refineryPinAlive(world, e.owner, s.refineryId)) {
    // Keep the pinned refineryId; returnToRefinery will route to it.
  } else {
    s.pinnedRefinery = 0;
    s.refineryId = -1;
  }
  returnToRefinery(world, e, s);
}

/** True iff `refineryId` is a live OWN refinery for `owner` (a valid pin target). */
function refineryPinAlive(world: World, owner: number, refineryId: number): boolean {
  if (refineryId < 0) return false;
  const r = world.entities.get(refineryId);
  return (
    r !== undefined &&
    r.owner === owner &&
    r.state !== EntityState.Dead &&
    refineryDockCell(world, r) !== undefined
  );
}

/** ReturnToRefinery: travel to the chosen refinery's dock cell; arrival -> Docking. */
function returnToRefinery(world: World, e: Entity, s: HarvesterState): void {
  let refinery = s.refineryId >= 0 ? world.entities.get(s.refineryId) : undefined;
  if (refinery === undefined || refinery.state === EntityState.Dead || refineryDockCell(world, refinery) === undefined) {
    // Target refinery gone (or never set): fall back to the nearest friendly refinery and DROP any
    // pin — a dead pinned refinery reverts the harvester to auto-nearest docking.
    s.pinnedRefinery = 0;
    refinery = nearestRefinery(world, e.owner, e.cellX, e.cellY);
    s.refineryId = refinery !== undefined ? refinery.id : -1;
  }
  if (refinery === undefined) {
    // No refinery to return to: hold (idle in place) until one exists. Keep cargo.
    stopMoving(e);
    return;
  }
  const canonical = refineryDockCell(world, refinery)!;
  // Fix 4: tolerant docking. Head for the canonical dock tile when it is reachable, else the first
  // reachable free cell ringing the refinery — so a harvester whose bottom-left dock tile is walled
  // off by an adjacent building can still dock instead of deadlocking. Arrival at EITHER the
  // canonical dock cell OR the chosen fallback approach enters the dock FIFO (the FIFO keys on the
  // refinery id, not the tile, so alternate approaches do not break arrival order).
  const approach = refineryDockApproach(world, refinery, e);
  if (atCell(e, canonical.x, canonical.y) || (approach !== undefined && atCell(e, approach.x, approach.y))) {
    // Arrived at a dock cell: enter the dock FIFO.
    s.phase = HarvesterPhase.Docking;
    stopMoving(e);
    enqueueForDock(world, s.refineryId, e.id);
    return;
  }
  if (approach === undefined) {
    // Round-4 P1: the locked target refinery has NO reachable dock approach this tick (e.g. it is
    // the euclid-nearest but walled off from the harvester). Before waiting, fall through to the
    // nearest OTHER refinery whose dock IS reachable and reroute there — a full harvester whose
    // nearest refinery is unreachable must deliver to a reachable one, not stall forever. This scan
    // runs ONLY in this stall branch (never on the happy path). If a reachable refinery is found we
    // switch s.refineryId to it and DROP any pin (the pinned/locked target is unreachable). If NONE
    // is reachable, keep today's wait-in-place behavior.
    // c29 hysteresis: gate the reroute EVALUATION to one tick in K per harvester (stateless — a pure
    // function of world.tick and entity id, nothing hashed). On non-eval stalled ticks fall back to
    // the pre-c28 wait-in-place. This gives each harvester a K-tick commitment window: because K is
    // even, its eval ticks share a fixed tick-parity, so an anti-phased corridor flicker re-commits
    // to the SAME reachable refinery every window instead of flipping targets every tick (the c28
    // freeze). A genuine permanent-wall reroute still fires within <=K ticks.
    if (world.tick % REROUTE_HYSTERESIS_TICKS === e.id % REROUTE_HYSTERESIS_TICKS) {
      const alt = nearestReachableRefinery(world, e, e.owner, e.cellX, e.cellY);
      if (alt !== undefined) {
        s.pinnedRefinery = 0;
        s.refineryId = alt.refinery.id;
        if (atCell(e, alt.approach.x, alt.approach.y)) {
          s.phase = HarvesterPhase.Docking;
          stopMoving(e);
          enqueueForDock(world, s.refineryId, e.id);
          return;
        }
        steerToCell(world, e, alt.approach.x, alt.approach.y, true);
        return;
      }
    }
    // Not an eval tick, or nothing reachable this tick (fully surrounded): wait in place and retry.
    stopMoving(e);
    return;
  }
  // The canonical dock tile is inside the refinery's (occupied) footprint, so permit an occupied
  // goal when steering to it; a fallback ring cell is a normal free cell (occupied goal harmless).
  steerToCell(world, e, approach.x, approach.y, true);
}

/**
 * Fix 5: release whatever slot harvester `entityId` holds in `refineryId`'s dock record — the
 * occupant slot AND any queue entry — when it leaves dock intent (a redirect/retarget/override
 * order). Without this a harvester that was Docking/queued when redirected stays wedged as the
 * dock's occupant forever, so every OTHER harvester waits in Docking behind a phantom occupant.
 * Looks the dock up WITHOUT creating one; no-op if none held. Deterministic (registry ops only).
 */
function releaseDockSlot(world: World, entityId: number, refineryId: number): void {
  if (refineryId < 0) return;
  const d = world.game.global.docks.get(refineryId);
  if (d === undefined) return;
  if (d.occupantId === entityId) d.occupantId = -1;
  if (d.queue.length > 0) d.queue = d.queue.filter((h) => h !== entityId);
}

/**
 * Add a harvester to a refinery's dock FIFO (idempotent; preserves arrival order). If
 * the dock is free and this harvester is at the front, it will be granted the dock in
 * the Docking phase.
 */
function enqueueForDock(world: World, refineryId: number, harvesterId: number): void {
  const d = dockOf(world, refineryId);
  if (d.occupantId === harvesterId) return;
  if (!d.queue.includes(harvesterId)) d.queue.push(harvesterId);
}

/**
 * Liveness guard shared by Docking/Unloading: true iff the harvester's target refinery
 * (s.refineryId) is still a live refinery. If it has died (or is no longer a refinery),
 * detach the harvester from the (now stale) dock — clearing any occupant/queue slot it
 * held — reset it to ReturnToRefinery so it re-picks a live refinery next tick, and return
 * false. KEEPS CARGO (returnToRefinery re-routes it). This closes the zombie-dock bug where
 * dockOf() would otherwise recreate the deleted dock record and keep banking cargo into a
 * refinery that no longer exists. Deterministic (pure state read + registry ops).
 */
function refineryStillAlive(world: World, e: Entity, s: HarvesterState): boolean {
  const refinery = s.refineryId >= 0 ? world.entities.get(s.refineryId) : undefined;
  const alive =
    refinery !== undefined &&
    refinery.state !== EntityState.Dead &&
    refineryDockCell(world, refinery) !== undefined;
  if (alive) return true;
  // Refinery gone: release any slot we hold in whatever dock record still exists, then
  // detach. We look the dock up WITHOUT creating one (reaping may already have deleted it).
  const d = s.refineryId >= 0 ? world.game.global.docks.get(s.refineryId) : undefined;
  if (d !== undefined) {
    if (d.occupantId === e.id) d.occupantId = -1;
    if (d.queue.length > 0) d.queue = d.queue.filter((h) => h !== e.id);
  }
  s.refineryId = -1;
  s.pinnedRefinery = 0; // the pinned refinery died: revert to auto-nearest docking
  s.phase = HarvesterPhase.ReturnToRefinery; // re-pick a live refinery (keeps cargo)
  stopMoving(e);
  return false;
}

/**
 * Docking: FIFO contention. The front-of-queue harvester takes the dock when free and
 * transitions to Unloading; others wait. Deterministic — the queue order is arrival
 * order and only the front is ever promoted.
 */
function docking(world: World, e: Entity, s: HarvesterState): void {
  if (!refineryStillAlive(world, e, s)) return;
  const d = dockOf(world, s.refineryId);
  if (d.occupantId === e.id) {
    // Already granted the dock (e.g. re-entered): start unloading.
    s.phase = HarvesterPhase.Unloading;
    s.timer = UNLOAD_TICKS_PER_BAIL;
    return;
  }
  const refinery = world.entities.get(s.refineryId);
  const canonical = refinery !== undefined ? refineryDockCell(world, refinery) : undefined;
  if (d.occupantId < 0 && d.queue.length > 0 && d.queue[0] === e.id) {
    d.queue.shift();
    d.occupantId = e.id;
    s.phase = HarvesterPhase.Unloading;
    s.timer = UNLOAD_TICKS_PER_BAIL;
    // Round-4 c5 P2: the occupant WALKS ONTO the dock tile while its unload timer runs (retail
    // shows the unload on the dock). Unloading itself is timer-based and position-free, so this
    // is purely visual - a blocked walk can never stall the economy.
    if (canonical !== undefined && !atCell(e, canonical.x, canonical.y)) {
      steerToCell(world, e, canonical.x, canonical.y, true);
    }
    return;
  }
  // Not our turn: make sure we are enqueued, then WAIT AT A DISTINCT RING CELL instead of
  // stacking on the dock tile (round-4 c5 P2). Only harvesters parked ON the canonical cell
  // re-steer (once, when idle); a waiter already parked aside stays put as the queue drains.
  if (!d.queue.includes(e.id) && d.occupantId !== e.id) d.queue.push(e.id);
  if (
    canonical !== undefined &&
    refinery !== undefined &&
    atCell(e, canonical.x, canonical.y) &&
    e.state !== EntityState.Moving
  ) {
    const rank = Math.max(0, d.queue.indexOf(e.id));
    const spot = waitingRingCell(world, refinery, rank, e);
    if (spot !== undefined) steerToCell(world, e, spot.x, spot.y);
  }
}

/**
 * Unloading: deposit bails into the player's unprocessed-ore buffer over time, clamped
 * to storageCapacity (overflow lost -> SilosNeeded). When empty, release the dock and
 * return to SeekOre.
 */
function unloading(world: World, e: Entity, s: HarvesterState): void {
  if (!refineryStillAlive(world, e, s)) return;
  const d = dockOf(world, s.refineryId);
  if (s.timer > 0) {
    s.timer = (s.timer - 1) | 0;
    return;
  }
  if (s.cargo <= 0) {
    // Done: free the dock and go back for more.
    if (d.occupantId === e.id) d.occupantId = -1;
    s.phase = HarvesterPhase.SeekOre;
    s.oreCellX = -1;
    s.oreCellY = -1;
    // PIN PERSISTENCE (cycle-7 FIX 3): a harvester PINNED to a specific refinery must keep docking
    // there on EVERY cycle, not just the first. The dock slot is already released above (occupantId
    // cleared), so the FIFO is not wedged; but clearing s.refineryId here dropped the pinned identity
    // — the next beginReturn then failed refineryPinAlive(-1) and reverted to nearest. Keep the
    // pinned refineryId across the unload so beginReturn re-routes to the SAME refinery next load.
    // Unpinned (auto-nearest) harvesters still clear it to re-pick the nearest on return.
    if (s.pinnedRefinery !== 1) s.refineryId = -1;
    return;
  }
  const econ = world.game.players[e.owner]!.economy;
  const deposit = Math.min(1, s.cargo); // one bail per unload action
  const room = (econ.storageCapacity - econ.oreStored) | 0;
  if (room >= deposit) {
    econ.oreStored = (econ.oreStored + deposit) | 0;
    s.cargo = (s.cargo - deposit) | 0;
  } else {
    // No room: the bail overflows and is lost. Silos needed.
    s.cargo = (s.cargo - deposit) | 0;
    world.pushEvent({ tick: world.tick, kind: ECONOMY_EVENTS.SilosNeeded, detail: `p${e.owner} lost${deposit}` });
  }
  s.timer = UNLOAD_TICKS_PER_BAIL;
}

/**
 * E4: convert each player's unprocessed-ore buffer into spendable credits at
 * oreValuePerBail credits/bail. The buffer is fully swept every tick (the refinery
 * processes as fast as it is filled), so spendable credits are never hard-capped — the
 * cap only ever binds during a single unload action if the buffer is momentarily full
 * before the sweep. See the module STORAGE CAP note.
 */
function sweepBuffers(world: World): void {
  const value = world.rules.general.oreValuePerBail | 0;
  if (value <= 0) return; // no ore value defined: nothing to sweep (buffer holds bails)
  for (let i = 0; i < world.players.length; i++) {
    const econ = world.game.players[i]!.economy;
    if (econ.oreStored <= 0) continue;
    const gained = (econ.oreStored * value) | 0;
    const player = world.players[i]!;
    player.credits = (player.credits + gained) | 0;
    econ.oreStored = 0;
  }
}

/**
 * E5: ore regrowth. Every oreGrowthPeriodTicks ticks, and only when the ruleset says
 * tiberium grows, run one pass: draw the world rng ONCE (models retail growth jitter
 * without letting map content perturb the stream), then regrow every already-ore cell
 * by one bail toward ORE_CELL_MAX. No spread (FIDELITY — see module header).
 */
function regrowOre(world: World): void {
  const g = world.game.global;
  if (!world.rules.general.tiberiumGrows) return;
  const period = oreGrowthPeriodTicks(world.rules.general.growthRateFx);
  if (g.oreGrowthTimer > 0) {
    g.oreGrowthTimer = (g.oreGrowthTimer - 1) | 0;
    return;
  }
  // A growth pass fires this tick. Consume exactly one rng value up front so the rng
  // stream is identical regardless of how many ore cells exist or their order.
  world.rng.nextInt(0, 1 << 30);
  g.oreGrowthTimer = (period - 1) | 0; // count down to the next pass
  const ore = g.oreByCell;
  for (let i = 0; i < ore.length; i++) {
    const v = ore[i] as number;
    if (v > 0 && v < ORE_CELL_MAX) ore[i] = (v + 1) & 0xffff;
  }
}

/** E6: emit a coalesced CreditsChanged event per player whose credits moved this tick. */
function emitCreditsChanged(world: World, before: readonly number[]): void {
  for (let i = 0; i < world.players.length; i++) {
    const delta = (world.players[i]!.credits - (before[i] ?? 0)) | 0;
    if (delta !== 0) {
      const sign = delta > 0 ? '+' : '';
      world.pushEvent({ tick: world.tick, kind: ECONOMY_EVENTS.CreditsChanged, detail: `p${i} ${sign}${delta}` });
    }
  }
}
