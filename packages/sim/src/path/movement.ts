// Real path-following movement — the integrator that replaced the teleport-step stub.
//
// WHAT CHANGED FROM THE STUB
// --------------------------
// The old movementSystem moved an entity in a straight line toward a raw lepton target at
// a per-order `stepLeptons`. That ignored terrain and buildings and let units walk through
// walls. This module makes movement PATH-FOLLOWING:
//   * A move is planned once (A*, path/astar.ts) into an ordered list of cells stored on
//     the entity (`path` = packed cell indices, `pathIndex` = next waypoint cursor).
//   * Each tick the entity advances up to `moveSpeed` leptons along the straight segment to
//     the CENTER of its next path cell, with the existing no-overshoot integer stepping.
//     Reaching a waypoint advances the cursor; the final waypoint snaps and goes Idle.
//   * Facing is updated toward the current waypoint each moving tick (integer octant math,
//     coords.ts facingToward — NO atan2).
//   * If the next path cell has BECOME blocked (a building placed since planning), the
//     entity repaths ONCE this tick from its current cell to the final goal; a failed
//     repath stops the unit (Idle) deterministically.
//
// SPEED MAPPING (rulesmd Speed -> leptons/tick) — documented, ModEnc-sourced
// --------------------------------------------------------------------------
// rulesmd `Speed=` is an engine unit, not leptons. ModEnc's Speed page gives the engine's
// internal conversion `min( min(Speed,100)*256/100, 255 )`, which yields the per-frame
// movement in LEPTONS (256 leptons = one cell) at normal game speed. We adopt exactly that:
//   leptonsPerTick = clamp( floor(min(Speed,100) * 256 / 100), 1, 255 )
// So Speed=6 -> 15 leptons/tick, Speed=4 -> 10 leptons/tick (a Speed-6 unit crosses a
// 256-lepton cell in ~17 ticks). We clamp the low end to 1 so any positive Speed produces
// motion (a 0-leptons/tick unit would never arrive). FIDELITY: acceleration/deceleration,
// per-LandType SpeedModifiers, and the ISOMETRIC diagonal-speed nuance are deferred — a
// unit moves at a constant leptons/tick along each straight segment of its grid path.

import type { World, Entity } from '../world/world.js';
import { EntityState } from '../world/world.js';
import {
  LEPTONS_PER_CELL,
  FACING_FULL_TURN,
  cellToLeptonCenter,
  leptonToCell,
  facingToward,
  facingDelta,
  rotateFacing,
} from '../world/coords.js';
import { getUnitDef, veteranScaleSpeed } from '../game/rules.js';
import { firstFreeRingCell, firstFreeRingCellFrom, FREE_CELL_MAX_RING } from '../game/construction.js';
import { addUnitCell, removeUnitCell, cellHasUnit } from '../world/unitGrid.js';
import { findPath, type PathCell } from './astar.js';

/** Default leptons/tick for an entity whose type has no Speed in the ruleset. */
export const DEFAULT_LEPTONS_PER_TICK = 15;

/**
 * Octile distance-cost scale, matching path/astar.ts (straight 10, diagonal 14). Movement
 * consumes its per-tick lepton budget in THIS scaled space so a diagonal segment costs
 * 14/10 of an orthogonal one — the true ~1.414 length ratio — instead of the Chebyshev
 * (max-axis) length, which undercounts a diagonal and made diagonal ground speed ~41%
 * faster than orthogonal. Integer-only: everything below multiplies leptons by 10.
 */
const OCTILE_STRAIGHT = 10;
const OCTILE_DIAGONAL = 14;

/**
 * Minimum per-tick step (leptons) used when integrating a Moving entity. GUARANTEES the invariant
 * "any mover advances >=1 lepton per tick on any segment": the tick budget is `step * OCTILE_STRAIGHT`
 * and the worst case is a pure diagonal (segCost = OCTILE_DIAGONAL * dmax), so the proportional
 * partial step is trunc(dmax * step*10 / (14*dmax)) = trunc(step*10/14), which is >=1 exactly when
 * step >= 2. At step==1 (budget 10 < 14) BOTH axes truncate to 0 on a diagonal and the unit is
 * "Moving" forever without moving — a zero-progress stall. Clamping the step floor to 2 removes it.
 * No unit in the slice is below 10 leptons/tick (speedToLeptonsPerTick floors real Speeds well above
 * this), so this clamp NEVER changes a reachable trace — golden playback is byte-identical.
 */
const MIN_MOVE_STEP = 2;

/**
 * The octile LENGTH (in the 10x-scaled cost space above) of the straight segment (dx, dy):
 * 10*(dmax-dmin) + 14*dmin where dmax/dmin are the larger/smaller absolute axis deltas. For a
 * pure orthogonal segment (dmin==0) this is 10*dmax == 10x the lepton length (unchanged from
 * the old Chebyshev cost), so orthogonal movement is bit-identical; only diagonals get the
 * 14/10 correction. Pure integer math.
 */
function octileCost(adx: number, ady: number): number {
  const dmax = adx >= ady ? adx : ady;
  const dmin = adx >= ady ? ady : adx;
  return OCTILE_STRAIGHT * (dmax - dmin) + OCTILE_DIAGONAL * dmin;
}

/**
 * Convert a rulesmd `Speed=` value to leptons/tick per the documented ModEnc formula
 * (see module header): clamp(floor(min(Speed,100)*256/100), 1, 255). A non-positive Speed
 * falls back to {@link DEFAULT_LEPTONS_PER_TICK} so the base movement sim (EMPTY rules,
 * no per-type Speed) still moves at a sensible constant rate.
 */
export function speedToLeptonsPerTick(speed: number): number {
  const s = speed | 0;
  if (s <= 0) return DEFAULT_LEPTONS_PER_TICK;
  const capped = s > 100 ? 100 : s;
  const lpt = ((capped * LEPTONS_PER_CELL) / 100) | 0; // floor
  if (lpt < 1) return 1;
  return lpt > 255 ? 255 : lpt;
}

/**
 * The leptons/tick an entity should move at, derived from its unit def's Speed via
 * {@link speedToLeptonsPerTick}. Unknown types / no def -> {@link DEFAULT_LEPTONS_PER_TICK}.
 * Pure query over world.rules + the type registry.
 */
export function entityLeptonsPerTick(world: World, e: Entity): number {
  const name = world.types.nameOf(e.typeId);
  const def = name !== undefined ? getUnitDef(world.rules, name) : undefined;
  return speedToLeptonsPerTick(def?.speed ?? 0);
}

/**
 * Per-tick hull turn rate in binary-angle units for a default unit (no ruleset `rot`). Full
 * turn is 65536, so 8192/tick sweeps a full circle in 8 ticks and a 180-degree reverse in 4 —
 * snappy but visible (matches the brief: "a Rhino's reverse takes a visible-but-snappy few
 * ticks, not seconds"). Mirrors the combat turret pattern (TURRET_TURN_RATE) for the hull.
 */
export const DEFAULT_HULL_TURN_RATE = 8192;

/** Scale from vanilla `ROT=` units to binary-angle/tick. ROT=5 (Rhino) -> ~8192/tick. */
const HULL_ROT_SCALE = 1638;
/** Clamp bounds for the derived hull turn rate: never so slow it stalls, never instant. */
const HULL_TURN_MIN = 2048; // full turn in 32 ticks (~2.1s) — the slowest (MCV-ish) hull
const HULL_TURN_MAX = 16384; // quarter-turn/tick — the snappiest hull still shows a pivot

/**
 * The hull turn rate (binary-angle units/tick) for `e`, derived from its unit def's `rot` via
 * {@link HULL_ROT_SCALE} and clamped to [{@link HULL_TURN_MIN}, {@link HULL_TURN_MAX}]. A unit
 * with no def or no `rot` uses {@link DEFAULT_HULL_TURN_RATE}. Pure integer query.
 */
export function hullTurnRate(world: World, e: Entity): number {
  const name = world.types.nameOf(e.typeId);
  const def = name !== undefined ? getUnitDef(world.rules, name) : undefined;
  const rot = def?.rot;
  if (rot === undefined || rot <= 0) return DEFAULT_HULL_TURN_RATE;
  const r = (rot * HULL_ROT_SCALE) | 0;
  if (r < HULL_TURN_MIN) return HULL_TURN_MIN;
  return r > HULL_TURN_MAX ? HULL_TURN_MAX : r;
}

/** One facing sector = 1/16 turn (4096). The hull may drive forward once within one sector. */
const HULL_ALIGN_TOLERANCE = FACING_FULL_TURN >> 4; // 4096

/**
 * Turn `e`'s hull toward the bearing of `target` by at most one {@link hullTurnRate} step this
 * hop, along the shortest arc (coords.ts facingDelta). Returns true iff the hull is now aligned
 * within {@link HULL_ALIGN_TOLERANCE} of the travel bearing — the caller then drives forward.
 * While the hull is MORE than one sector off (a reverse or a sharp corner) this returns false
 * and the unit turns IN PLACE (no forward motion this hop), giving the vanilla "pivot before
 * driving" feel. Convergence is guaranteed: each call rotates strictly toward the exact bearing
 * and snaps on when within one step, so a unit can never spin-lock — after ceil(delta/rate)
 * hops it is aligned and moves. A zero-length segment (already on the waypoint) is trivially
 * aligned. Pure integer binary-angle math; mutates only e.facing.
 */
function advanceHullFacing(world: World, e: Entity, target: { x: number; y: number }): boolean {
  const dx = target.x - e.posX;
  const dy = target.y - e.posY;
  if (dx === 0 && dy === 0) return true; // no direction: already there
  const bearing = facingToward(dx, dy);
  const delta = facingDelta(e.facing, bearing); // [-32768, 32767], + == clockwise
  const mag = delta < 0 ? -delta : delta;
  const rate = hullTurnRate(world, e);
  if (mag <= rate) {
    e.facing = bearing; // snap on: no overshoot/oscillation
    return true;
  }
  // Turn one step toward the bearing along the shorter arc.
  e.facing = rotateFacing(e.facing, delta < 0 ? -rate : rate);
  // Drive forward only if now within one sector of the travel direction; otherwise pivot-only.
  return mag - rate <= HULL_ALIGN_TOLERANCE;
}

/** Pack a cell (x, y) into a single grid index for compact hashed storage on the entity. */
export function packCell(world: World, x: number, y: number): number {
  return (y * world.width + x) | 0;
}

/**
 * Assign a planned path (list of cells, start-inclusive) to an entity and put it in the
 * Moving state, deriving its speed from the ruleset. Stores the path as packed cell indices
 * on the entity with the cursor pointing at the FIRST cell that is not the entity's current
 * cell. The entity target (targetX/targetY, leptons) is set to the CENTER of the last path
 * cell — the exact snap point on arrival and the goal a repath re-plans toward. Clears
 * movement (goes Idle) and returns false if the path is null/empty.
 *
 * FIDELITY: v1 always arrives at a cell CENTER; sub-cell arrival points (e.g. a rally lepton
 * that is not a cell center) are quantized to their containing cell's center. Exact sub-cell
 * arrival is deferred.
 */
export function assignPath(world: World, e: Entity, path: PathCell[] | null): boolean {
  if (path === null || path.length === 0) {
    stopMoving(e);
    return false;
  }
  const last = path[path.length - 1]!;
  const goal = cellToLeptonCenter({ x: last.x, y: last.y });
  // Pack cells; find the first cell that differs from the current cell as the cursor start
  // so a unit already centered on path[0] heads straight for path[1].
  const packed: number[] = new Array(path.length);
  for (let i = 0; i < path.length; i++) packed[i] = packCell(world, path[i]!.x, path[i]!.y);
  e.path = packed;
  // A fresh plan starts with no carried movement budget (no stale sub-lepton momentum).
  e.moveBudgetCarry = 0;
  // Cursor: skip a leading cell equal to the current cell (the start cell).
  let idx = 0;
  if (path.length > 1 && path[0]!.x === e.cellX && path[0]!.y === e.cellY) idx = 1;
  e.pathIndex = idx;
  e.hasTarget = true;
  e.targetX = goal.x;
  e.targetY = goal.y;
  e.state = EntityState.Moving;
  // THE single place move speed is derived on a (re)plan: base leptons/tick from the ruleset
  // Speed=, scaled by the unit's veterancy (VeteranSpeed, no-op for rookies). Centralizing it
  // here fixes the P1 where a plain right-click Move order gave a veteran only rookie speed
  // (only combat.ts call sites used to re-apply the multiplier after startMoveToCell); every
  // planner — orders, combat chase/guard/attack-move, economy, rally, integrator repaths —
  // funnels through assignPath, so the multiplier is applied exactly once, everywhere.
  // (combat.ts creditVeterancy separately re-derives moveSpeed on a MID-move promotion,
  // which re-computes from base — never a double application.)
  {
    const dn = world.types.nameOf(e.typeId);
    const udef = dn !== undefined ? getUnitDef(world.rules, dn) : undefined;
    e.moveSpeed = veteranScaleSpeed(world.rules, e.veterancy, entityLeptonsPerTick(world, e), udef);
  }
  // Fresh plan: reset the consecutive arrival-diversion counter. The integrator's arrival
  // diversion RE-RAISES it explicitly (after this call) so its own re-plans keep accumulating;
  // every OTHER caller (a real order, a repath-on-block) is a genuinely new intent and starts
  // the livelock breaker's count over.
  e.arrivalDiversions = 0;
  // Degenerate single-cell path already at goal cell: arrive immediately next integrate.
  return true;
}

/**
 * The number of CONSECUTIVE arrival-diversions the integrator will perform on one move order
 * before giving up and accepting the current cell as final. Group moves through a 1-wide choke
 * to a single destination can otherwise ping-pong forever: units repeatedly arrive on a shared
 * cell, divert to a nearby free cell, get displaced again next arrival, and never settle. After
 * this many diversions the unit STOPS diverting and goes Idle on whatever cell it is on — a
 * deterministic, bounded terminator that guarantees the whole group settles. 3 is enough to let
 * the id-seeded ring spread (firstFreeRingCellFrom) resolve normal contention while capping the
 * pathological case; larger values only delay settling.
 */
export const MAX_ARRIVAL_DIVERSIONS = 3;

/**
 * Absolute upper bound on consecutive arrival diversions after which the unit HARD-STOPS on
 * whatever cell it is on, even if that cell is still shared. This is the true livelock terminator:
 * between {@link MAX_ARRIVAL_DIVERSIONS} and this cap the unit does DIRECT snap-settles onto free
 * ring cells (see the arrival block), which resolve ordinary open-ground contention onto distinct
 * cells within a few hops; but a pathological funnel (a whole group serialized through a 1-wide
 * choke to ONE destination) can keep re-contending the far side longer, so this hard cap guarantees
 * the loop cannot run unbounded — past it the unit accepts its cell (bounded co-occupation) and goes
 * Idle. Chosen comfortably above {@link MAX_ARRIVAL_DIVERSIONS} so genuine open-ground group moves
 * always resolve to distinct cells before it binds, while the choke case still terminates
 * deterministically. Pure integer; part of the hashed-state discipline (arrivalDiversions is a
 * hashed entity field).
 */
export const HARD_STOP_DIVERSIONS = 24;

/** Options for {@link startMoveToCell}. */
export interface MoveOpts {
  /**
   * Allow the goal cell to be occupied by a building (docking). Forwarded to A*
   * (path/astar.ts allowOccupiedGoal). Used by the harvester's return-to-refinery, whose
   * dock tile sits inside the refinery footprint. Defaults false.
   */
  readonly allowOccupiedGoal?: boolean;
}

/**
 * Plan and assign a path for `e` to the goal cell (gx, gy). Returns true if a path was
 * assigned (entity is now Moving), false if unreachable (entity is Idle). The single entry
 * point order application and repath both use, so the planning policy lives in one place.
 *
 * UNIT-COLLISION GOAL DIVERSION (Stage 1): units do not stack, so a move's FINAL destination
 * cannot be a cell another unit already rests on. If (gx, gy) is unit-occupied by a DIFFERENT
 * unit (not `e` itself standing there) and the caller did not request allowOccupiedGoal (the
 * harvester docking path, whose dock tile legitimately holds the harvester), the goal is
 * diverted to the nearest FREE cell in the shared deterministic ring scan
 * ({@link firstFreeRingCell}, whose "free" excludes resting units) before planning. Passing
 * THROUGH other units' cells en route is still allowed (soft collision — A* ignores unit
 * occupancy for intermediate cells); only the resting destination is kept clear. When the
 * goal is diverted the entity heads for the nearest open cell instead of piling onto an
 * occupied one.
 *
 * EXEMPTIONS (both documented, deterministic):
 *   * allowOccupiedGoal callers bypass diversion entirely (harvester docking onto the
 *     refinery dock tile inside its footprint).
 *   * HARVESTERS are exempt from diversion (see {@link isDiversionExempt}): the economy state
 *     machine owns harvester positioning — a harvester must be able to rest ON its chosen ore
 *     cell (mining) and on the shared dock tile (FIFO), so diverting it off would strand the
 *     cycle. Harvesters still RESERVE their cell in the grid (so other units divert around
 *     THEM); they simply are not themselves diverted. This generalizes the brief's
 *     "harvester docking keeps its special allowOccupiedGoal path".
 */
export function startMoveToCell(world: World, e: Entity, gx: number, gy: number, opts: MoveOpts = {}): boolean {
  const allowOccupied = opts.allowOccupiedGoal === true;
  let goalX = gx;
  let goalY = gy;
  if (!allowOccupied && diversionNeeded(world, e, gx, gy)) {
    const free = firstFreeRingCell(world, gx, gy, 1, 1);
    if (free !== undefined) {
      goalX = free.x;
      goalY = free.y;
    }
    // If no free cell within the ring, fall through with the original goal: A* will still try
    // it (a unit-occupied cell is passable to the planner) so the unit at least approaches,
    // and the arrival-diversion in the integrator retries once it gets there.
  }
  const findOpts = allowOccupied ? { allowOccupiedGoal: true } : {};
  const path = findPath(world, { x: e.cellX, y: e.cellY }, { x: goalX, y: goalY }, findOpts);
  const ok = assignPath(world, e, path);
  // Record the DOCK-GOAL intent for the mid-path repath: only a deliberate allow-occupied move
  // (docking/deploy) may later re-plan onto an occupied goal. A plain move whose goal cell gains a
  // building after planning must divert to a free cell instead of parking on the footprint. Set
  // AFTER assignPath because a failed plan routes through stopMoving (which clears the flag).
  if (ok) e.pathDockGoal = allowOccupied;
  return ok;
}

/**
 * True iff a move to (gx, gy) should be diverted off an occupied destination: the goal is a
 * DIFFERENT cell than the entity's current one, the entity is not diversion-exempt, AND some
 * OTHER unit that is IDLE/RESTING (not itself mid-move) rests there. A unit already standing on
 * its goal (gx,gy == its cell) is not diverted (it is already home); a harvester is never
 * diverted (see {@link isDiversionExempt}).
 *
 * WHY ONLY IDLE OCCUPANTS (swap-scatter fix): the unit-occupancy grid counts a resting cell even
 * for an occupant that is MOVING and will VACATE this tick. Diverting off such a cell made two
 * adjacent units ordered to swap places both scatter ~2 cells off their intended goals. We now
 * divert only when the occupant is Idle (genuinely parked); a moving occupant is treated as
 * clearing, so the mover heads for the true goal and the post-plan ARRIVAL diversion
 * (integrateMovementCore) still resolves the rare case where it is somehow still occupied on
 * arrival. Checking occupant STATE needs the entity, so this scans entities on the goal cell —
 * bounded and only at plan time (order application / repath), not per tick.
 */
function diversionNeeded(world: World, e: Entity, gx: number, gy: number): boolean {
  if (e.cellX === gx && e.cellY === gy) return false;
  if (isDiversionExempt(world, e)) return false;
  if (!cellHasUnit(world, gx, gy)) return false;
  return cellHasIdleOccupant(world, e, gx, gy);
}

/**
 * True iff some OTHER (non-`self`) mobile unit is resting on cell (gx, gy) in the Idle state.
 * Deterministic scan in ascending insertion (id) order; returns on the first match. A unit in
 * the Moving state is skipped (it is vacating), which is what lets an ordered swap NOT scatter.
 */
function cellHasIdleOccupant(world: World, self: Entity, gx: number, gy: number): boolean {
  for (const o of world.entities.valuesInOrder()) {
    if (o.id === self.id) continue;
    if (o.state !== EntityState.Idle) continue;
    if (o.cellX === gx && o.cellY === gy) return true;
  }
  return false;
}

/**
 * True iff `e` is exempt from unit-collision diversion. Harvesters are exempt: they are
 * registered in `world.game.global.harvesters` and their economy state machine (game/economy.ts)
 * owns their positioning — they must be able to rest on an ore cell or the shared dock tile,
 * which diversion would prevent. Checking the harvester registry keeps this a pure, cycle-free
 * query (no rules import) and deterministic (the registry is hashed sim state).
 */
function isDiversionExempt(world: World, e: Entity): boolean {
  return world.game.global.harvesters.has(e.id);
}

/** Clear all movement state on an entity (stop where it is, go Idle). */
export function stopMoving(e: Entity): void {
  e.hasTarget = false;
  e.state = EntityState.Idle;
  e.moveSpeed = 0;
  e.path = [];
  e.pathIndex = 0;
  e.moveBudgetCarry = 0;
  // Clear the dock-goal intent: the next move re-establishes it via startMoveToCell. A Stop must
  // not leave a stale allow-occupied flag that a later repath could read.
  e.pathDockGoal = false;
}

/** The lepton center of the entity's current waypoint (path[pathIndex]), or null if none. */
function currentWaypointLepton(world: World, e: Entity): { x: number; y: number } | null {
  if (e.pathIndex < 0 || e.pathIndex >= e.path.length) return null;
  const idx = e.path[e.pathIndex]!;
  const x = idx % world.width;
  const y = (idx - x) / world.width;
  return cellToLeptonCenter({ x, y });
}

/** The cell (x, y) of the entity's current waypoint, or null if the path is exhausted. */
function currentWaypointCell(world: World, e: Entity): PathCell | null {
  if (e.pathIndex < 0 || e.pathIndex >= e.path.length) return null;
  const idx = e.path[e.pathIndex]!;
  const x = idx % world.width;
  return { x, y: (idx - x) / world.width };
}

/**
 * True iff a cell is enterable for movement (in-bounds, Clear, no building). Exported for the
 * combat chase (game/combat.ts): a target standing on an UN-enterable cell (a building's
 * footprint) can never be a path GOAL, so the chase must aim at a nearby enterable cell instead.
 */
export function cellEnterable(world: World, x: number, y: number): boolean {
  if (!world.isPassable(x, y)) return false;
  const occ = world.game.global.occupancy;
  return (occ[y * world.width + x] as number) === 0;
}

/**
 * The 8 neighbor offsets of a cell in the canonical ROW-MAJOR ring order (y outer ascending,
 * x inner ascending) — identical to ring d=1 of construction.firstFreeRingCellFrom, so the
 * PHASE-2 snap (below) probes the same cells in the same rotated order the old full-ring scan
 * did for its first ring, keeping the common-case snap choice unchanged.
 */
const ADJ_DX = [-1, 0, 1, -1, 1, -1, 0, 1] as const;
const ADJ_DY = [-1, -1, -1, 0, 0, 1, 1, 1] as const;

/**
 * PHASE-2 snap candidate: the first FREE cell ADJACENT to (cx, cy) — a genuine single step —
 * probing the 8 neighbors in the canonical row-major order rotated by `seed` (the same
 * rotation scheme as {@link firstFreeRingCellFrom}, so co-located units still fan out onto
 * DIFFERENT cells). "Free" matches construction's ring scan (in-bounds + passable + no
 * building + no resting unit). A DIAGONAL candidate additionally requires BOTH shared
 * orthogonal neighbors to be enterable — the pathfinder's no-corner-cutting rule (astar.ts) —
 * so a snap can never squeeze through a wall corner A* itself would refuse to cut.
 *
 * WHY ADJACENT-ONLY (wall-teleport fix): the old PHASE-2 snap accepted ANY free ring cell up
 * to FREE_CELL_MAX_RING and SET the unit's cell directly, with no path or adjacency check.
 * With a pile-up hugging a 1-cell-thick impassable wall, ring 1's near-side cells fill up and
 * ring 2 contains free cells on the FAR side of the wall — the snap then TELEPORTED the unit
 * through the wall (probe: 20 tanks to (14,15) against a full-height Blocked column at x=15
 * left a unit Idle at (16,16)). Restricting the snap to a single A*-legal step keeps the
 * atomic settle (twin-lockstep breaker) while making teleporting geometrically impossible;
 * a unit with no adjacent free cell falls back to the A*-verified path-diversion, which
 * cannot cross walls, and otherwise stops in place — stationary beats teleport.
 */
function firstAdjacentSnapCell(
  world: World,
  cx: number,
  cy: number,
  seed: number,
): { x: number; y: number } | undefined {
  const rot = (((seed % 8) + 8) % 8) | 0;
  for (let k = 0; k < 8; k++) {
    const i = (k + rot) % 8;
    const dx = ADJ_DX[i]!;
    const dy = ADJ_DY[i]!;
    const x = cx + dx;
    const y = cy + dy;
    if (!world.inBounds(x, y) || !cellEnterable(world, x, y) || cellHasUnit(world, x, y)) continue;
    // No corner cutting on a diagonal snap: both shared orthogonal neighbors must be enterable.
    if (dx !== 0 && dy !== 0 && (!cellEnterable(world, cx + dx, cy) || !cellEnterable(world, cx, cy + dy))) {
      continue;
    }
    return { x, y };
  }
  return undefined;
}

/**
 * Integrate ONE entity's path-following movement by up to `moveSpeed` leptons this tick,
 * keeping the unit-occupancy grid (world/unitGrid.ts) in sync: the entity's OWN resting-cell
 * reservation is REMOVED before stepping and RE-ADDED at its final cell after, so (a) the grid
 * always reflects each unit's current cell, and (b) during stepping the entity is TRANSPARENT
 * to its own occupancy checks — the arrival-diversion's `cellHasUnit(arrive)` then counts only
 * OTHER units, never the entity's own reservation (which may already sit on the arrival cell
 * from a prior tick's partial step). Because the movement system integrates entities in
 * insertion order, a later entity this tick observes the earlier ones' updated cells —
 * deterministic. Delegates the stepping to {@link integrateMovementCore}; this wrapper owns
 * only the grid reconciliation so every exit path is covered without threading it through each
 * early return.
 *
 * A move-exempt (harvester) entity is still removed/re-added the same way (its reservation must
 * track its cell so OTHER units divert around it), so this bookkeeping is uniform.
 */
export function integrateMovement(world: World, e: Entity): void {
  if (e.state !== EntityState.Moving || !e.hasTarget) return;
  removeUnitCell(world, e.cellX, e.cellY);
  integrateMovementCore(world, e);
  addUnitCell(world, e.cellX, e.cellY);
}

/**
 * The stepping core (grid-reconciliation-free). At most ONE repath per tick (contract): if
 * the next waypoint cell has become blocked, we replan once to the final goal and, if that
 * fails, stop. Deterministic, integer-only. Callers go through {@link integrateMovement}.
 */
function integrateMovementCore(world: World, e: Entity): void {
  if (e.state !== EntityState.Moving || !e.hasTarget) return;
  if (e.moveSpeed <= 0) return;
  // Floor the per-tick step so a slow mover still advances on a diagonal (see MIN_MOVE_STEP). Only
  // a (slice-unreachable) moveSpeed of 1 is affected, so goldens are unchanged.
  let step = e.moveSpeed < MIN_MOVE_STEP ? MIN_MOVE_STEP : e.moveSpeed;

  // Exhausted path (shouldn't happen while Moving, but be total): snap to target and idle.
  let wp = currentWaypointCell(world, e);
  if (wp === null) {
    e.posX = e.targetX;
    e.posY = e.targetY;
    const c = leptonToCell({ x: e.posX, y: e.posY });
    e.cellX = c.x;
    e.cellY = c.y;
    stopMoving(e);
    return;
  }

  // Repath-on-block: if the next waypoint cell is no longer enterable, replan ONCE from the
  // current cell to the final goal cell. A single repath per tick keeps the work bounded and
  // deterministic; a failed repath stops the unit.
  if (!cellEnterable(world, wp.x, wp.y)) {
    let goalCell = leptonToCell({ x: e.targetX, y: e.targetY });
    const goalOccupied = !cellEnterable(world, goalCell.x, goalCell.y);
    // The FINAL goal cell has become occupied (a building placed after planning). Two cases,
    // distinguished by the move's INTENT (e.pathDockGoal), NOT by geometry:
    //   * DOCK/deploy move (pathDockGoal): the occupied goal is deliberate (the dock tile inside a
    //     refinery footprint). Preserve allowOccupiedGoal so the replan still reaches it.
    //   * PLAIN move (not pathDockGoal): the goal cell gained a building mid-path. Do NOT path onto
    //     the footprint and park there; DIVERT to the nearest FREE cell around the goal (the same
    //     plan-time diversion startMoveToCell/planMoveTo use), or stop if none is free.
    // The old code inferred allowOccupiedGoal from goalOccupied alone, so a plain move rested on a
    // building placed on its goal mid-path (the cycle-7 FIX 2 race).
    let findOpts: { allowOccupiedGoal?: boolean } = {};
    if (goalOccupied) {
      if (e.pathDockGoal) {
        findOpts = { allowOccupiedGoal: true };
      } else {
        const free = firstFreeRingCell(world, goalCell.x, goalCell.y, 1, 1);
        if (free === undefined) {
          // No free cell anywhere near the now-blocked goal: stop adjacent (Idle in place).
          stopMoving(e);
          return;
        }
        goalCell = free;
      }
    }
    const replanned = findPath(world, { x: e.cellX, y: e.cellY }, { x: goalCell.x, y: goalCell.y }, findOpts);
    if (replanned === null) {
      stopMoving(e);
      return;
    }
    assignPath(world, e, replanned);
    step = e.moveSpeed < MIN_MOVE_STEP ? MIN_MOVE_STEP : e.moveSpeed;
    wp = currentWaypointCell(world, e);
    if (wp === null || step <= 0) {
      stopMoving(e);
      return;
    }
  }

  // Advance along the straight segment to the current waypoint center, consuming the tick's
  // lepton budget, hopping waypoints as we exactly reach them (a fast unit can cross several
  // small segments in one tick). No-overshoot integer stepping, per-hop. The budget is spent
  // in the 10x-scaled octile cost space (octileCost) so a diagonal segment costs 14/10 of its
  // Chebyshev length — diagonal and orthogonal GROUND speed match. On a purely orthogonal
  // segment octileCost == 10*length, so this is bit-identical to the old Chebyshev stepping.
  // Fold in any sub-lepton budget banked last tick (diagonal-fraction carry) so slow units keep
  // their octile-correct diagonal speed instead of losing the truncated fraction every tick.
  let remaining = step * OCTILE_STRAIGHT + e.moveBudgetCarry;
  e.moveBudgetCarry = 0; // consumed into `remaining`; re-banked below only if a whole-lepton step won't fit
  while (remaining > 0) {
    const target = currentWaypointLepton(world, e);
    if (target === null) break; // path exhausted mid-tick
    const turned = advanceHullFacing(world, e, target);
    if (!turned) break; // hull must first turn in place toward the segment (turn-in-place)

    const dx = target.x - e.posX;
    const dy = target.y - e.posY;
    const adx = dx < 0 ? -dx : dx;
    const ady = dy < 0 ? -dy : dy;
    const segCost = octileCost(adx, ady);

    if (segCost <= remaining) {
      // Reach this waypoint exactly; consume its scaled cost and advance the cursor.
      e.posX = target.x;
      e.posY = target.y;
      remaining -= segCost;
      e.pathIndex = (e.pathIndex + 1) | 0;
      if (e.pathIndex >= e.path.length) {
        // Final waypoint reached: snap onto the arrival cell.
        const arrive = leptonToCell({ x: e.posX, y: e.posY });
        // ARRIVAL DIVERSION (Stage 1): the destination may have been claimed by ANOTHER unit
        // AFTER this move was planned (it arrived there first this run). `cellHasUnit` here
        // counts only OTHER units — this entity's reservation is still on its ENTRY cell (the
        // wrapper reconciles the grid AFTER core returns), so a positive count means a real
        // conflict. When conflicted, divert ONCE to the nearest free ring cell and re-plan;
        // the unit finishes the short hop on following ticks. This is the post-plan companion
        // to startMoveToCell's plan-time goal diversion, covering the race where the goal was
        // free at planning but occupied by arrival. If no free cell exists or a route to it
        // cannot be found, the unit stops on the (shared) cell — a bounded, deterministic
        // fallback (units may briefly co-occupy rather than deadlock). Harvesters are exempt
        // (isDiversionExempt) — they legitimately rest on ore cells / the shared dock tile.
        //
        // SYMMETRY BREAK (group-move livelock fix): a plain firstFreeRingCell would return the
        // IDENTICAL free cell for every unit diverting off the same arrival cell on the same
        // tick, so all of them re-target one cell, re-collide next arrival, and never settle.
        // Use the entity-id-seeded {@link firstFreeRingCellFrom} so each diverting unit probes
        // the ring from a different start and lands on a DIFFERENT free cell — deterministic
        // (pure function of id) and bounded (once units spread onto distinct cells, none is
        // conflicted on its next arrival and all go Idle).
        // LIVELOCK BREAKER + OPEN-GROUND STACK FIX. While UNDER the consecutive-diversion cap a
        // shared arrival re-plans a SHORT hop to the id-seeded nearest free ring cell (spreads a
        // contending group across distinct cells). Once the cap fires the group must SETTLE, not
        // ping-pong forever — but the old code then fell straight through to stopMoving, ACCEPTING
        // the current cell EVEN WHEN it was still SHARED, so plain open-ground group moves left
        // units permanently stacked (probe: 50 -> one cell stacked 27 units; 12 -> 2 stacked).
        //
        // Fix has two phases, gated by the consecutive-diversion counter:
        //
        // PHASE 1 (counter < MAX): the original id-seeded diverting RE-PLAN — path a fresh A* hop to
        // the nearest free ring cell. This spreads a contending group and covers the plan-time race.
        //
        // PHASE 2 (MAX <= counter < HARD_STOP): a DIRECT settle. Two co-located units path-diverting
        // in phase 1 can lockstep forever: a multi-tick diverted hop only RESERVES its target cell on
        // ARRIVAL, so a co-located twin (which integrates the same tick, before this unit has moved)
        // targets the SAME free cell, both step onto it together, and swap back next tick — an endless
        // 2-cell oscillation (probe: id 8 & 24 pinned together). So once the soft cap is hit we stop
        // path-diverting and instead SNAP the unit straight onto a free ADJACENT cell and stopMoving.
        // ADJACENT-ONLY (wall-teleport fix, see {@link firstAdjacentSnapCell}): the snap sets the cell
        // directly with no A* check, so it must be a single legal step — the old any-ring-cell snap
        // could teleport a unit THROUGH a 1-cell wall to a far-side ring-2 cell. If no adjacent cell
        // is free the unit falls back to the phase-1 path-diversion below (A* cannot cross walls).
        // Because the movement system reconciles each unit's cell into the grid in id order right
        // after its integrate, the snap RESERVES that cell ATOMICALLY: the next co-located unit this
        // tick sees it taken (the scan excludes resting units) and snaps to a DIFFERENT cell — so a
        // co-located group deterministically fans out onto DISTINCT cells and all go Idle.
        //
        // PHASE 3 (counter >= HARD_STOP, or no free cell anywhere, or no route to one): accept the
        // shared cell (bounded co-occupation fallback — deadlock avoidance beats strict distinctness,
        // and stationary beats teleport). The hard cap is the absolute livelock terminator for a
        // pathological funnel (a whole group serialized through a 1-wide choke to one destination)
        // where even the snap cannot immediately seat everyone.
        //
        // The seed folds the id WITH the diversion count so a co-located pair whose ids are congruent
        // modulo a ring's cell count still probe DIFFERENT rotations each retry (id alone deadlocks).
        const arrivalShared = !isDiversionExempt(world, e) && cellHasUnit(world, arrive.x, arrive.y);
        if (arrivalShared && e.arrivalDiversions < HARD_STOP_DIVERSIONS) {
          const seed = (e.id * 2654435761 + e.arrivalDiversions * 40503) | 0;
          if (e.arrivalDiversions >= MAX_ARRIVAL_DIVERSIONS) {
            // PHASE 2: direct atomic snap-and-settle onto an adjacent free cell (breaks the twin
            // lockstep). Adjacent-only + no-corner-cutting, so the snap is always a legal A* step.
            const adj = firstAdjacentSnapCell(world, arrive.x, arrive.y, seed);
            if (adj !== undefined) {
              e.posX = adj.x * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1);
              e.posY = adj.y * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1);
              e.cellX = adj.x;
              e.cellY = adj.y;
              stopMoving(e);
              return;
            }
            // No adjacent free cell: fall through to the A*-verified path-diversion (which cannot
            // cross walls); if that fails too, the unit stops in place on the shared cell.
          }
          const free = firstFreeRingCellFrom(world, arrive.x, arrive.y, 1, 1, seed, FREE_CELL_MAX_RING);
          if (free !== undefined && (free.x !== arrive.x || free.y !== arrive.y)) {
            // PHASE 1 (and the phase-2 fallback): path-divert one hop; count toward the caps.
            e.cellX = arrive.x;
            e.cellY = arrive.y;
            const diverted = findPath(world, { x: arrive.x, y: arrive.y }, { x: free.x, y: free.y });
            if (diverted !== null) {
              // assignPath resets arrivalDiversions to 0; re-raise it to the incremented count so
              // this integrator's own re-plans keep accumulating toward the caps.
              const next = (e.arrivalDiversions + 1) | 0;
              assignPath(world, e, diverted);
              e.arrivalDiversions = next;
              return;
            }
          }
        }
        e.cellX = arrive.x;
        e.cellY = arrive.y;
        stopMoving(e);
        return;
      }
      // Keep the occupied cell consistent as we cross into the reached cell.
      const c = leptonToCell({ x: e.posX, y: e.posY });
      e.cellX = c.x;
      e.cellY = c.y;
    } else {
      // Partial step toward the waypoint; proportional integer move. Both numerator
      // (remaining) and divisor (segCost) live in the same 10x-scaled octile space, so the
      // fraction is the correct share of the segment. |dx|,|dy| <= dmax and segCost >=
      // 10*dmax, so |move| <= remaining/10 — the step can never overshoot the waypoint.
      const moveX = Math.trunc((dx * remaining) / segCost);
      const moveY = Math.trunc((dy * remaining) / segCost);
      if (moveX === 0 && moveY === 0) {
        // Budget too small to advance a whole lepton this tick (a slow unit's sub-lepton
        // diagonal fraction). BANK the leftover for next tick rather than discarding it —
        // discarding was the octile-slowdown bug (diagonal 7-43% slow on Speed=4 units).
        e.moveBudgetCarry = remaining | 0;
        break;
      }
      e.posX = (e.posX + moveX) | 0;
      e.posY = (e.posY + moveY) | 0;
      // Subtract the ACTUAL octile cost of the truncated step (never > remaining, since
      // |move| <= remaining/segCost-scale) rather than zeroing the whole budget; the loop then
      // either reaches the waypoint or takes another partial step, and banks any final leftover.
      const usedX = moveX < 0 ? -moveX : moveX;
      const usedY = moveY < 0 ? -moveY : moveY;
      remaining -= octileCost(usedX, usedY);
      const c = leptonToCell({ x: e.posX, y: e.posY });
      e.cellX = c.x;
      e.cellY = c.y;
    }
  }
}
