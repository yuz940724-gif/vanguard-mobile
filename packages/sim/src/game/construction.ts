// Construction + placement — deploy an MCV into a Construction Yard, place a
// completed production item onto the map, and answer placement-validity queries.
//
// SCOPE (Stage 2 of the game layer)
// ---------------------------------
// This module owns the discrete "what buildings exist and where" state changes:
//   * DeployEntity  — an entity whose def has `deploysInto` (SMCV -> NACNST)
//                     transforms in place into a building entity.
//   * PlaceBuilding — a player commits a COMPLETED (readyToPlace) production item
//                     to a validated map location, spawning the building entity.
//   * checkPlacement — a PURE query the render layer drives to paint the green/red
//                     placement box. No world mutation.
//   * occupancy maintenance — buildings reserve their whole footprint in
//                     world.game.global.occupancy; removal frees it.
//
// BUILDINGS ARE JUST ENTITIES
// ---------------------------
// The sim has one Entity shape (world.ts). A building is an Entity whose interned
// type resolves (via world.rules.buildings) to a SimBuildingDef. There is NO new
// hashed Entity field for "is a building" or "footprint": both are DERIVED from the
// entity's typeId -> type name -> rules building def, and `rules` is immutable setup
// input (not hashed). This keeps hashWorld unchanged: the only hashed state this
// module touches is `occupancy` (already hashed since Stage 1) and, on deploy, the
// existing entity fields (typeId, hp, cell/pos). No golden-hash schema shift.
//
// A building entity's `cellX,cellY` is its foundation's TOP-LEFT anchor cell; its
// `posX,posY` is the lepton center of that anchor cell (an arbitrary-but-fixed
// convention — buildings do not move, so the sub-cell position is cosmetic and only
// needs to be deterministic). The footprint is the w*h block of cells whose
// top-left is the anchor.
//
// DETERMINISM
// -----------
// Integer-only, no float/Date/random. All iteration is over ordered structures.
// checkPlacement is a pure function of (world, player, type, cell).

import type { World, Entity } from '../world/world.js';
import { EntityState, newCombatFields } from '../world/world.js';
import { LEPTONS_PER_CELL } from '../world/coords.js';
import { cellHasUnit, unitCountAt, removeUnitCell } from '../world/unitGrid.js';
import { getBuildingDef, getUnitDef, canonType, type SimBuildingDef } from './rules.js';
import { isCellExplored } from './fog.js';

/** SimEvent kind strings emitted by construction/placement (EVA hooks). Stable. */
export const CONSTRUCTION_EVENTS = {
  /** A building finished (deployed or placed) and now occupies the map. */
  ConstructionComplete: 'ConstructionComplete',
  /** A player placed a completed production item. */
  BuildingPlaced: 'BuildingPlaced',
  /** A DeployEntity order could not deploy (blocked/out-of-bounds/occupied). */
  CannotDeploy: 'CannotDeploy',
} as const;

/** Per-cell placement validity, index-aligned with the foundation cell list. */
export interface CellValidity {
  /** Cell X (map cell coordinate). */
  readonly x: number;
  /** Cell Y (map cell coordinate). */
  readonly y: number;
  /** True when this individual cell is in-bounds, passable, and unoccupied. */
  readonly ok: boolean;
}

/** Result of {@link checkPlacement}: overall verdict + per-cell breakdown. */
export interface PlacementResult {
  /**
   * True iff EVERY foundation cell is individually valid AND the footprint is
   * within build radius of a friendly BaseNormal building (adjacency).
   */
  readonly ok: boolean;
  /** Per-cell validity for the footprint, in row-major (y then x) order. */
  readonly perCellValidity: readonly CellValidity[];
  /**
   * True iff every cell passed its individual in-bounds/passable/unoccupied test.
   * (Separated from adjacency so the render layer / tests can distinguish a
   * blocked-terrain rejection from a too-far-from-base rejection.)
   */
  readonly cellsOk: boolean;
  /** True iff the adjacency (build-radius) rule is satisfied. */
  readonly adjacencyOk: boolean;
}

/**
 * Cells a footprint of `w x h` occupies given its TOP-LEFT anchor cell. Row-major
 * (y outer, x inner) so the order is deterministic and matches checkPlacement's
 * perCellValidity ordering.
 */
export function foundationCells(
  anchorX: number,
  anchorY: number,
  w: number,
  h: number,
): { x: number; y: number }[] {
  const cells: { x: number; y: number }[] = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      cells.push({ x: (anchorX + dx) | 0, y: (anchorY + dy) | 0 });
    }
  }
  return cells;
}

/**
 * Default maximum ring distance for {@link firstFreeRingCell}: the outward search for a
 * free cell around a footprint gives up beyond this Chebyshev distance. Shared by the
 * factory-exit scan (production.ts) and the free-unit spawn scan (economy.ts) so the two
 * cannot drift; 8 rings is ample for the v1 slice's building sizes.
 */
export const FREE_CELL_MAX_RING = 8;

/**
 * The first FREE (in-bounds, passable, unoccupied) cell in a deterministic outward RING
 * scan around a footprint rectangle whose TOP-LEFT is (fx0, fy0) and size is w x h.
 *
 * Scan order (documented, fixed — two peers must agree): ring distance d = 1, 2, 3, …
 * outward; for each d, the cells forming the rectangular border at Chebyshev distance d
 * from the footprint are visited in ROW-MAJOR order (y outer ascending, x inner
 * ascending) over the expanded bounding box, skipping cells interior to the previous
 * ring. The first free cell wins. Returns undefined if none within {@link
 * FREE_CELL_MAX_RING} (or `maxRing` when given).
 *
 * "Free" == in-bounds + passable terrain + occupancy cell 0 (no building) + no resting
 * unit (unitOccupancy count 0). Stage 1 added the unit-occupancy term so the shared scan
 * used for factory exits, free-unit spawns, move-goal diversion, and arrival diversion
 * never picks a cell another unit already rests on — the deterministic "nearest free cell"
 * a diverted arrival or spawn falls back to. This is the SINGLE implementation of the
 * outward free-cell search; callers that key off a building entity derive its footprint first.
 */
export function firstFreeRingCell(
  world: World,
  fx0: number,
  fy0: number,
  w: number,
  h: number,
  maxRing: number = FREE_CELL_MAX_RING,
): { x: number; y: number } | undefined {
  const occ = world.game.global.occupancy;
  const fx1 = fx0 + w - 1;
  const fy1 = fy0 + h - 1;
  const isFree = (x: number, y: number): boolean =>
    world.inBounds(x, y) &&
    world.isPassable(x, y) &&
    (occ[y * world.width + x] as number) === 0 &&
    !cellHasUnit(world, x, y);

  for (let d = 1; d <= maxRing; d++) {
    const x0 = fx0 - d;
    const y0 = fy0 - d;
    const x1 = fx1 + d;
    const y1 = fy1 + d;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        // Only the border of THIS ring (Chebyshev distance exactly d): skip the interior.
        const insidePrev = x >= x0 + 1 && x <= x1 - 1 && y >= y0 + 1 && y <= y1 - 1;
        if (insidePrev) continue;
        if (isFree(x, y)) return { x, y };
      }
    }
  }
  return undefined;
}

/**
 * TIE-BROKEN variant of {@link firstFreeRingCell} for symmetry-breaking among units that
 * divert to the SAME footprint simultaneously (the group-move livelock: N units ordered to
 * one cell all arrive together and, using the plain scan, each picks the IDENTICAL first
 * free ring cell, re-collide, and never settle). Same ring order (d = 1, 2, … outward;
 * row-major within a ring), but each ring's border cells are collected and then ROTATED by
 * a per-entity `startOffset` before the free check, so two entities with different offsets
 * probe the ring's free cells in a different order and land on DIFFERENT cells. The rotation
 * is a pure deterministic function of (footprint, startOffset) — no rng, no mutable state —
 * so peers agree. "Free" is identical to {@link firstFreeRingCell}. Passing startOffset=0
 * reproduces the plain scan's first result. Callers pass an entity-derived offset (e.g. the
 * entity id) so the tie-break is stable per unit and unique enough to spread a diverting
 * group across the ring.
 */
export function firstFreeRingCellFrom(
  world: World,
  fx0: number,
  fy0: number,
  w: number,
  h: number,
  startOffset: number,
  maxRing: number = FREE_CELL_MAX_RING,
): { x: number; y: number } | undefined {
  const occ = world.game.global.occupancy;
  const fx1 = fx0 + w - 1;
  const fy1 = fy0 + h - 1;
  const isFree = (x: number, y: number): boolean =>
    world.inBounds(x, y) &&
    world.isPassable(x, y) &&
    (occ[y * world.width + x] as number) === 0 &&
    !cellHasUnit(world, x, y);

  for (let d = 1; d <= maxRing; d++) {
    const x0 = fx0 - d;
    const y0 = fy0 - d;
    const x1 = fx1 + d;
    const y1 = fy1 + d;
    // Collect this ring's border cells in the canonical row-major order, then rotate the
    // visitation by startOffset so different entities probe a different starting point.
    const cells: { x: number; y: number }[] = [];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const insidePrev = x >= x0 + 1 && x <= x1 - 1 && y >= y0 + 1 && y <= y1 - 1;
        if (insidePrev) continue;
        cells.push({ x, y });
      }
    }
    const n = cells.length;
    if (n === 0) continue;
    // Non-negative modulo of the offset into the ring's cell count.
    const rot = (((startOffset % n) + n) % n) | 0;
    for (let k = 0; k < n; k++) {
      const c = cells[(k + rot) % n]!;
      if (isFree(c.x, c.y)) return c;
    }
  }
  return undefined;
}

/**
 * FRONT-FIRST variant of {@link firstFreeRingCell}: the first FREE cell in a deterministic
 * outward RING scan around a footprint, but with each ring's cells visited so the building's
 * FRONT (screen-south) is preferred.
 *
 * WHY THIS EXISTS (usability, not fidelity). In this game's screen projection larger (x + y)
 * is further "down/front" and smaller (x + y) is "up/back" (behind the building's tall
 * sprite). {@link firstFreeRingCell}'s row-major order picks the NORTH-side cells first, so a
 * factory-produced unit or a refinery's free harvester spawns visually BEHIND the building art
 * and looks invisible until it moves. This variant makes new units exit at the front instead.
 *
 * Scan order (documented, fixed — the factory-exit scan and free-unit spawn scan must agree):
 * ring distance d = 1, 2, 3, … outward exactly as the row-major scan; but WITHIN each ring the
 * border cells are visited sorted by:
 *   1. (x + y) DESCENDING  — front-most (screen-south) cells first;
 *   2. y DESCENDING        — tie-break: lower-on-screen row first;
 *   3. x ASCENDING         — final tie-break: left-to-right, for a total deterministic order.
 * The first free cell in that order wins. Returns undefined if none within {@link
 * FREE_CELL_MAX_RING} (or `maxRing`). "Free" is identical to {@link firstFreeRingCell}
 * (in-bounds + passable + no building + no resting unit), so only the visit ORDER differs —
 * the result is still a pure, deterministic function of the world/occupancy/unitOccupancy.
 * Since Stage 1 "free" now excludes cells holding a resting unit, two same-tick factory
 * exits / free-unit spawns pick DIFFERENT front cells (the second skips the first's cell),
 * so freshly-produced units no longer stack — vanilla-style.
 */
export function frontFreeRingCell(
  world: World,
  fx0: number,
  fy0: number,
  w: number,
  h: number,
  maxRing: number = FREE_CELL_MAX_RING,
): { x: number; y: number } | undefined {
  const occ = world.game.global.occupancy;
  const fx1 = fx0 + w - 1;
  const fy1 = fy0 + h - 1;
  const isFree = (x: number, y: number): boolean =>
    world.inBounds(x, y) &&
    world.isPassable(x, y) &&
    (occ[y * world.width + x] as number) === 0 &&
    !cellHasUnit(world, x, y);

  for (let d = 1; d <= maxRing; d++) {
    const x0 = fx0 - d;
    const y0 = fy0 - d;
    const x1 = fx1 + d;
    const y1 = fy1 + d;
    // Collect this ring's border cells, then sort front-first. The ring is O(d) cells so the
    // per-ring sort is cheap and keeps the order fully deterministic across peers.
    const cells: { x: number; y: number }[] = [];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const insidePrev = x >= x0 + 1 && x <= x1 - 1 && y >= y0 + 1 && y <= y1 - 1;
        if (insidePrev) continue;
        cells.push({ x, y });
      }
    }
    cells.sort((a, b) => {
      const sa = a.x + a.y;
      const sb = b.x + b.y;
      if (sa !== sb) return sb - sa; // (x+y) descending — front-most first
      if (a.y !== b.y) return b.y - a.y; // y descending
      return a.x - b.x; // x ascending
    });
    for (const c of cells) if (isFree(c.x, c.y)) return c;
  }
  return undefined;
}

/** Read the occupancy cell (entityId+1, 0 == free). Out-of-bounds reads as free. */
function occupancyAt(world: World, x: number, y: number): number {
  if (!world.inBounds(x, y)) return 0;
  return world.game.global.occupancy[y * world.width + x] as number;
}

/** Write an occupancy cell to `entityId+1` (or 0 to free). Ignores out-of-bounds. */
function setOccupancy(world: World, x: number, y: number, value: number): void {
  if (!world.inBounds(x, y)) return;
  world.game.global.occupancy[y * world.width + x] = value & 0xffff;
}

/**
 * DEPLOY ANCHOR CONVENTION (documented choice)
 * --------------------------------------------
 * When a mobile unit deploys into a building (MCV -> ConYard), RA2 keeps the base
 * roughly where the MCV stood. There is no single retail-exact rule that generalizes
 * across foundation sizes, so we adopt a fixed, deterministic convention: the MCV's
 * cell becomes the CENTER cell of the new foundation. The foundation's top-left
 * anchor is therefore:
 *
 *   anchorX = mcvCellX - floor((w - 1) / 2)
 *   anchorY = mcvCellY - floor((h - 1) / 2)
 *
 * For odd dimensions (the 3x3 NACNST) this is the exact geometric center. For even
 * dimensions it biases the MCV toward the upper-left of the two center cells. This
 * matches the common clone convention and is documented as a FIDELITY choice.
 */
export function deployAnchorFor(
  mcvCellX: number,
  mcvCellY: number,
  foundationW: number,
  foundationH: number,
): { x: number; y: number } {
  return {
    x: (mcvCellX - ((foundationW - 1) >> 1)) | 0,
    y: (mcvCellY - ((foundationH - 1) >> 1)) | 0,
  };
}

/** The building def an entity's type resolves to, or undefined if it is not a building. */
export function buildingDefOfEntity(world: World, e: Entity): SimBuildingDef | undefined {
  const name = world.types.nameOf(e.typeId);
  if (name === undefined) return undefined;
  return getBuildingDef(world.rules, name);
}

/**
 * Test every cell of a footprint individually: in-bounds, passable terrain, not occupied by
 * another BUILDING, and — the unit-collision fix — not occupied by a resting MOBILE UNIT.
 *
 * WHY THE UNIT CHECK. The footprint validation used to consult ONLY the building-occupancy grid,
 * so a deploy/placement whose footprint covered a live unit's cell would spawn the building on
 * TOP of that unit — permanently wedging it in double-occupancy (a unit trapped inside a building
 * it can never leave). Retail RA2 rejects this with the red placement cursor. We now also reject a
 * footprint cell that holds a resting unit (unit-occupancy count > 0), so checkPlacement (ghost UI
 * + placement hint) and deploy both refuse to bury a live unit.
 *
 * `ignoreEntityId`, when >= 0, treats BUILDING-occupancy cells the given entity owns as free (used
 * on deploy, where the MCV's building-occupancy — if any — must not block its own transform).
 * `deployerCellX/Y`, when in-bounds (>= 0), exempts ONE unit-occupancy cell — the DEPLOYING unit's
 * own resting cell — from the unit check, since that unit is about to be removed and transformed;
 * its reservation must not block its own footprint. A cell with MORE than one resting unit is still
 * rejected even at the deployer's cell (another unit also stands there). Pass (-1,-1) to apply the
 * unit check to every cell (placement — no deployer to exempt).
 */
function checkFootprintCells(
  world: World,
  anchorX: number,
  anchorY: number,
  w: number,
  h: number,
  ignoreEntityId: number,
  deployerCellX = -1,
  deployerCellY = -1,
): { perCell: CellValidity[]; allOk: boolean } {
  const ignoreOcc = ignoreEntityId >= 0 ? (ignoreEntityId + 1) & 0xffff : 0;
  const perCell: CellValidity[] = [];
  let allOk = true;
  for (const c of foundationCells(anchorX, anchorY, w, h)) {
    const inB = world.inBounds(c.x, c.y);
    const passable = inB && world.isPassable(c.x, c.y);
    const occ = occupancyAt(world, c.x, c.y);
    const buildingFree = occ === 0 || occ === ignoreOcc;
    // Unit check: the cell must hold no resting unit, EXCEPT the deploying unit's own single
    // reservation on its own cell (deployerCellX/Y). If more than one unit rests there, the extra
    // occupant still blocks even at the deployer's cell.
    const isDeployerCell = c.x === deployerCellX && c.y === deployerCellY;
    const unitCount = inB ? unitCountAt(world, c.x, c.y) : 0;
    const unitFree = unitCount === 0 || (isDeployerCell && unitCount === 1);
    const ok = inB && passable && buildingFree && unitFree;
    if (!ok) allOk = false;
    perCell.push({ x: c.x, y: c.y, ok });
  }
  return { perCell, allOk };
}

/**
 * CLEAR-CELL GAP between two axis-aligned cell rectangles (the ModEnc `Adjacent=`
 * metric). For rect A with inclusive cell ranges [ax0,ax1]x[ay0,ay1] and rect B
 * [bx0,bx1]x[by0,by1], the number of clear cells strictly BETWEEN them on an axis is
 *     gapX = max(0, ax0 - bx1 - 1, bx0 - ax1 - 1)
 * (0 when they overlap or ABUT along that axis, since abutting leaves no clear cell
 * between). The rectangle gap is the Chebyshev combine max(gapX, gapY): touching
 * (share an edge or corner) -> 0; exactly one clear cell between -> 1; etc. This
 * matches ModEnc: `Adjacent=0` requires touching (gap 0), `Adjacent=1` allows a
 * one-cell gap, and the retail default is 3.
 */
export function rectChebyshevGap(
  ax0: number, ay0: number, ax1: number, ay1: number,
  bx0: number, by0: number, bx1: number, by1: number,
): number {
  const gapX = Math.max(0, ax0 - bx1 - 1, bx0 - ax1 - 1);
  const gapY = Math.max(0, ay0 - by1 - 1, by0 - ay1 - 1);
  return gapX >= gapY ? gapX : gapY;
}

/**
 * ADJACENCY / BUILD-RADIUS RULE (verified against ModEnc `Adjacent=`)
 * ------------------------------------------------------------------
 * ModEnc: `Adjacent=` belongs to the building BEING PLACED and is the maximum
 * allowed GAP, in cells, between the new footprint and an existing friendly
 * `BaseNormal=yes` structure. `Adjacent=0` means the new building must TOUCH an
 * existing one (zero clear cells between); `Adjacent=1` allows a one-cell gap; the
 * retail default is 3.
 *
 * We measure the gap as {@link rectChebyshevGap} (touching -> 0). The placement is
 * within build radius iff there EXISTS a friendly BaseNormal building whose
 * footprint has rectChebyshevGap <= placedDef.adjacentRange.
 *
 * FIDELITY: retail measures against the base building's foundation cells (and its
 * own influence footprint); we use the whole rectangle, which is exact for the
 * rectangular vanilla foundations in the v1 slice.
 */
function checkAdjacency(
  world: World,
  playerIndex: number,
  anchorX: number,
  anchorY: number,
  placedDef: SimBuildingDef,
): boolean {
  const ax0 = anchorX;
  const ay0 = anchorY;
  const ax1 = anchorX + placedDef.foundation.w - 1;
  const ay1 = anchorY + placedDef.foundation.h - 1;
  const maxGap = placedDef.adjacentRange;
  for (const e of world.entities.valuesInOrder()) {
    if (e.owner !== playerIndex) continue;
    if (e.state === EntityState.Dead) continue;
    const bd = buildingDefOfEntity(world, e);
    if (bd === undefined || !bd.isBaseNormal) continue;
    const bx0 = e.cellX;
    const by0 = e.cellY;
    const bx1 = e.cellX + bd.foundation.w - 1;
    const by1 = e.cellY + bd.foundation.h - 1;
    const gap = rectChebyshevGap(ax0, ay0, ax1, ay1, bx0, by0, bx1, by1);
    if (gap <= maxGap) return true;
  }
  return false;
}

/**
 * checkPlacement — the pure placement-validity query the render layer drives.
 *
 * Given a building `typeName` and the intended TOP-LEFT anchor cell (cellX, cellY),
 * returns whether it can be placed and a per-cell validity breakdown. Never mutates
 * the world. Unknown type -> not ok, empty per-cell list.
 */
export function checkPlacement(
  world: World,
  playerIndex: number,
  typeName: string,
  cellX: number,
  cellY: number,
): PlacementResult {
  const def = getBuildingDef(world.rules, typeName);
  if (def === undefined || world.player(playerIndex) === undefined) {
    return { ok: false, perCellValidity: [], cellsOk: false, adjacencyOk: false };
  }
  const base = checkFootprintCells(
    world,
    cellX,
    cellY,
    def.foundation.w,
    def.foundation.h,
    -1,
  );
  // FOG GATE (retail parity): RA2 forbids constructing on shrouded/unexplored ground. Any
  // footprint cell the PLACING player has never explored is marked not-ok REGARDLESS of its
  // (hidden) building/unit occupancy. This is the anti-leak property: build radius
  // (adjacentRange, up to 10) exceeds a building's Sight (5), so an unexplored annulus exists
  // inside the radius; without this gate an EMPTY unexplored cell paints green while an enemy-
  // occupied unexplored cell paints red, and sliding the ghost across shroud reads out hidden
  // enemy positions. Gating on the sticky `explored` bit (NOT the per-tick `visible` bit) makes
  // every unexplored cell UNIFORMLY not-ok, so the two cases become indistinguishable (leak
  // dead), while explored-but-currently-fogged cells (full-fog mode) stay placeable exactly as
  // before. deployEntity does NOT go through here — its footprint sits inside the deployer's own
  // sight, so checkFootprintCells is left un-gated and deploy is unaffected.
  const perCell: CellValidity[] = [];
  let allOk = base.allOk;
  for (const c of base.perCell) {
    const explored = isCellExplored(world, playerIndex, c.x, c.y);
    const ok = c.ok && explored;
    if (!ok) allOk = false;
    perCell.push(ok === c.ok ? c : { x: c.x, y: c.y, ok });
  }
  const adjacencyOk = checkAdjacency(world, playerIndex, cellX, cellY, def);
  return {
    ok: allOk && adjacencyOk,
    perCellValidity: perCell,
    cellsOk: allOk,
    adjacencyOk,
  };
}

/**
 * Reserve a building entity's whole footprint in the occupancy grid (writing
 * entityId+1 into every cell). Called when a building comes into existence.
 */
export function reserveFootprint(world: World, e: Entity, def: SimBuildingDef): void {
  const value = (e.id + 1) & 0xffff;
  for (const c of foundationCells(e.cellX, e.cellY, def.foundation.w, def.foundation.h)) {
    setOccupancy(world, c.x, c.y, value);
  }
}

/**
 * Free a building entity's footprint (writing 0 into every cell it owns). Idempotent
 * and defensive: only clears cells that actually reference this entity, so it never
 * stomps a neighbor's occupancy if grids ever overlap due to a bug.
 */
export function freeFootprint(world: World, e: Entity, def: SimBuildingDef): void {
  const mine = (e.id + 1) & 0xffff;
  for (const c of foundationCells(e.cellX, e.cellY, def.foundation.w, def.foundation.h)) {
    if (occupancyAt(world, c.x, c.y) === mine) setOccupancy(world, c.x, c.y, 0);
  }
}

/**
 * Remove a building entity from the world: free its footprint occupancy and mark it
 * Dead, then drop it from the entity store. This is the single building-removal path
 * (building death / sell wire into it). Freeing occupancy BEFORE deletion keeps the
 * grid consistent. Returns true if a building was removed.
 *
 * Non-building entities (no building def) are removed without footprint work — they
 * never reserve occupancy in Stage 2.
 */
export function removeBuilding(world: World, entityId: number): boolean {
  const e = world.entities.get(entityId);
  if (e === undefined) return false;
  const def = buildingDefOfEntity(world, e);
  if (def !== undefined) freeFootprint(world, e, def);
  e.state = EntityState.Dead;
  world.entities.delete(entityId);
  return true;
}

/**
 * Spawn a fresh building entity at a TOP-LEFT anchor with the given owner and hp,
 * reserving its footprint. Internal helper for placement (deploy transforms an
 * existing entity instead, see deployEntity).
 */
function spawnBuilding(
  world: World,
  playerIndex: number,
  def: SimBuildingDef,
  anchorX: number,
  anchorY: number,
  hp: number,
): Entity {
  const half = LEPTONS_PER_CELL >> 1;
  const id = world.allocEntityId();
  const e: Entity = {
    id,
    typeId: world.types.intern(def.typeName),
    owner: playerIndex,
    cellX: anchorX | 0,
    cellY: anchorY | 0,
    posX: (anchorX | 0) * LEPTONS_PER_CELL + half,
    posY: (anchorY | 0) * LEPTONS_PER_CELL + half,
    facing: 0,
    turretFacing: 0,
    hp: hp | 0,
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
  reserveFootprint(world, e, def);
  return e;
}

/** Outcome of a deploy/place attempt (for callers/tests; advance() only needs ok). */
export interface DeployResult {
  readonly ok: boolean;
  /** The resulting building entity id when ok, else -1. */
  readonly buildingId: number;
  /** Machine-readable reason when not ok (e.g. 'not-deployable', 'blocked'). */
  readonly reason: string;
}

/**
 * HP TRANSFER ON DEPLOY (rounding documented)
 * -------------------------------------------
 * The deploying unit's damage carries over: the new building keeps the same HEALTH
 * RATIO the unit had. newHp = round(buildingStrength * unitHp / unitStrength),
 * clamped to [1, buildingStrength]. Rounding adds floor(unitStrength/2) to the
 * numerator before integer-dividing: exact halves round UP for even unitStrength
 * and DOWN for odd (the bias is 0.5 short). Deterministic either way — documented
 * so nobody "fixes" the bias and silently shifts sync hashes.
 * A unit at full health yields a full-health building; a unit at 1 hp yields at
 * least 1 hp (never 0 — a just-deployed building is alive).
 */
export function transferHp(unitHp: number, unitStrength: number, buildingStrength: number): number {
  if (unitStrength <= 0) return buildingStrength; // degenerate rules: full health
  const num = buildingStrength * unitHp + (unitStrength >> 1); // round half up
  let hp = Math.trunc(num / unitStrength);
  if (hp < 1) hp = 1;
  if (hp > buildingStrength) hp = buildingStrength;
  return hp | 0;
}

/**
 * Deploy an entity that has a `deploysInto` building. Validates that the entity
 * exists, is owned by the player, is alive, is deployable, and that the resulting
 * foundation is entirely in-bounds / passable / unoccupied (ignoring the deploying
 * unit's own cell). On success: the unit entity is REMOVED and a building entity is
 * created at the deploy anchor, inheriting owner and a strength-ratio hp; occupancy
 * is reserved; a ConstructionComplete event is emitted. On failure: no state change,
 * a CannotDeploy event is emitted, and reason is set.
 */
export function deployEntity(world: World, playerIndex: number, entityId: number): DeployResult {
  // cycle-5 P1-3: player-tag the CannotDeploy detail (`p<owner> <reason>`) so the client's
  // eventPlayerIndex parses the owner and scopes the EVA line to the local player — without the
  // tag a bot re-trying a blocked MCV footprint every tick spammed the human's speakers. Events
  // are NOT hashed (world.pushEvent feeds the render/audio lane only), so this has no golden
  // impact. Matches the `p<owner> ...` convention every other player-scoped event uses.
  const fail = (reason: string, detail: string): DeployResult => {
    world.pushEvent({
      tick: world.tick,
      kind: CONSTRUCTION_EVENTS.CannotDeploy,
      detail: `p${playerIndex} ${detail}`,
    });
    return { ok: false, buildingId: -1, reason };
  };

  const e = world.entities.get(entityId);
  if (e === undefined) return fail('no-entity', `deploy: no entity ${entityId}`);
  if (e.owner !== playerIndex) {
    return fail('not-owner', `deploy: entity ${entityId} not owned by ${playerIndex}`);
  }
  if (e.state === EntityState.Dead) return fail('dead', `deploy: entity ${entityId} dead`);

  const unitName = world.types.nameOf(e.typeId);
  const unitDef = unitName !== undefined ? getUnitDef(world.rules, unitName) : undefined;
  if (unitDef === undefined || unitDef.deploysInto === undefined || unitDef.deploysInto === '') {
    return fail('not-deployable', `deploy: entity ${entityId} type ${unitName ?? '?'} not deployable`);
  }
  const buildingDef = getBuildingDef(world.rules, unitDef.deploysInto);
  if (buildingDef === undefined) {
    return fail('no-building-def', `deploy: ${unitDef.deploysInto} has no building def`);
  }

  const { w, h } = buildingDef.foundation;
  const anchor = deployAnchorFor(e.cellX, e.cellY, w, h);
  // Exempt the deploying unit's OWN building-occupancy id AND its own resting unit cell: it is
  // about to be removed and transformed, so neither must block its own footprint. Any OTHER live
  // unit standing in the footprint DOES block (retail rejects burying a unit under the new base).
  const { allOk } = checkFootprintCells(world, anchor.x, anchor.y, w, h, entityId, e.cellX, e.cellY);
  if (!allOk) {
    return fail('blocked', `deploy: footprint at ${anchor.x},${anchor.y} blocked`);
  }

  // Transform: remove the unit (frees its unit-occupancy cell — the deploying unit was a
  // mobile unit tracked in the unit grid; the resulting building reserves the separate
  // building-occupancy footprint via spawnBuilding instead), then spawn the building at the
  // anchor with inherited owner + ratio hp.
  const hp = transferHp(e.hp, unitDef.strength, buildingDef.strength);
  removeUnitCell(world, e.cellX, e.cellY);
  world.entities.delete(entityId);
  const building = spawnBuilding(world, playerIndex, buildingDef, anchor.x, anchor.y, hp);
  world.pushEvent({
    tick: world.tick,
    kind: CONSTRUCTION_EVENTS.ConstructionComplete,
    // Fix 7: player-tag the detail (`p<owner> TYPE@x,y`) so the client's eventPlayerIndex parses
    // the owner and scopes this to the local feed/EVA — without the tag it leaked as globally
    // relevant, announcing enemy construction. Format matches every other player-scoped event and
    // both hud.ts parsers (eventPlayerIndex `^p<N>` + eventTypeToken scoped `^p<N>\s+TYPE`).
    detail: `p${playerIndex} ${canonType(buildingDef.typeName)}@${anchor.x},${anchor.y}`,
  });
  return { ok: true, buildingId: building.id, reason: '' };
}

/**
 * Place a COMPLETED (ready-to-place) building at a TOP-LEFT anchor cell. Validates
 * placement (checkPlacement.ok) AND that the type is present in the player's
 * `readyToPlace` set (populated by Stage 3's production system; for Stage 2 tests it
 * is seeded directly). On success: the building spawns, occupancy is reserved, the
 * type is consumed from readyToPlace, and BuildingPlaced + ConstructionComplete
 * events are emitted. The building starts at FULL strength (fresh construction).
 */
export function placeBuilding(
  world: World,
  playerIndex: number,
  typeName: string,
  cellX: number,
  cellY: number,
): DeployResult {
  const def = getBuildingDef(world.rules, typeName);
  if (def === undefined) return { ok: false, buildingId: -1, reason: 'unknown-type' };
  if (world.player(playerIndex) === undefined) {
    return { ok: false, buildingId: -1, reason: 'bad-player' };
  }
  const ready = readyToPlaceOf(world, playerIndex);
  const key = canonType(typeName);
  if (!ready.has(key)) {
    return { ok: false, buildingId: -1, reason: 'not-ready' };
  }
  const placement = checkPlacement(world, playerIndex, typeName, cellX, cellY);
  if (!placement.ok) {
    const reason = placement.cellsOk ? 'out-of-radius' : 'blocked';
    return { ok: false, buildingId: -1, reason };
  }
  const building = spawnBuilding(world, playerIndex, def, cellX, cellY, def.strength);
  ready.delete(key);
  world.pushEvent({
    tick: world.tick,
    kind: CONSTRUCTION_EVENTS.BuildingPlaced,
    // Fix 7: player-tag the detail (`p<owner> TYPE@x,y`) — see deployEntity above. Parsed by the
    // client's eventPlayerIndex (owner) + eventTypeToken (TYPE); untagged it leaked enemy placement.
    detail: `p${playerIndex} ${key}@${cellX},${cellY}`,
  });
  world.pushEvent({
    tick: world.tick,
    kind: CONSTRUCTION_EVENTS.ConstructionComplete,
    detail: `p${playerIndex} ${key}@${cellX},${cellY}`,
  });
  return { ok: true, buildingId: building.id, reason: '' };
}

// ---------------------------------------------------------------------------
// readyToPlace bridge to production state
// ---------------------------------------------------------------------------
// PlaceBuilding validates against a per-player set of building type names that
// production has finished and is holding for placement. Stage 3's production system
// will populate this when a Building-queue item reaches Ready. Stage 2 needs the
// set to exist so placement can be validated and tested; we attach it lazily to the
// world (a WeakMap keyed by world) so no hashed World field is added for it.
//
// IS THIS HASHED? readyToPlace is derived production bookkeeping. The AUTHORITATIVE
// source in the committed model is the production queue item marked Ready
// (ProductionItemState.Ready, state.ts) which IS hashed. This set is a fast index
// into that; Stage 3 keeps it in sync with the hashed queue. To avoid a hash-schema
// shift in Stage 2 (and a golden regen for a field Stage 3 owns), it lives off-band
// here. Stage 3 will fold placement-holding state into the hash via the queue items
// it already hashes.

const READY_TO_PLACE = new WeakMap<World, Map<number, Set<string>>>();

/** Get (creating if needed) the per-player readyToPlace set for a world. */
export function readyToPlaceOf(world: World, playerIndex: number): Set<string> {
  let byWorld = READY_TO_PLACE.get(world);
  if (byWorld === undefined) {
    byWorld = new Map();
    READY_TO_PLACE.set(world, byWorld);
  }
  let set = byWorld.get(playerIndex);
  if (set === undefined) {
    set = new Set();
    byWorld.set(playerIndex, set);
  }
  return set;
}

/** Mark a building type ready-to-place for a player (test seed / Stage-3 hook). */
export function markReadyToPlace(world: World, playerIndex: number, typeName: string): void {
  readyToPlaceOf(world, playerIndex).add(canonType(typeName));
}

// ---------------------------------------------------------------------------
// Occupancy invariant checker (debug / tests)
// ---------------------------------------------------------------------------

/** A discovered occupancy inconsistency (empty list == grid is consistent). */
export interface OccupancyProblem {
  readonly cellIndex: number;
  readonly detail: string;
}

/**
 * validateOccupancy — assert the occupancy grid is a faithful index of live
 * building footprints. Checks, deterministically:
 *   1. Every non-zero cell references a LIVE entity id (occ = id+1) that is a
 *      building and whose footprint actually covers that cell.
 *   2. Every live building's footprint cells all reference that building.
 * Returns the list of problems (empty == consistent). Pure (no mutation).
 */
export function validateOccupancy(world: World): OccupancyProblem[] {
  const problems: OccupancyProblem[] = [];
  const occ = world.game.global.occupancy;

  // 1. Every occupied cell points at a live building covering it.
  for (let i = 0; i < occ.length; i++) {
    const v = occ[i] as number;
    if (v === 0) continue;
    const id = v - 1;
    const e = world.entities.get(id);
    const x = i % world.width;
    const y = (i / world.width) | 0;
    if (e === undefined) {
      problems.push({ cellIndex: i, detail: `cell ${x},${y} -> dead/absent entity ${id}` });
      continue;
    }
    const def = buildingDefOfEntity(world, e);
    if (def === undefined) {
      problems.push({ cellIndex: i, detail: `cell ${x},${y} -> non-building entity ${id}` });
      continue;
    }
    const inFootprint =
      x >= e.cellX && x < e.cellX + def.foundation.w &&
      y >= e.cellY && y < e.cellY + def.foundation.h;
    if (!inFootprint) {
      problems.push({ cellIndex: i, detail: `cell ${x},${y} outside footprint of ${id}` });
    }
  }

  // 2. Every live building reserves its full footprint.
  for (const e of world.entities.valuesInOrder()) {
    const def = buildingDefOfEntity(world, e);
    if (def === undefined) continue;
    const want = (e.id + 1) & 0xffff;
    for (const c of foundationCells(e.cellX, e.cellY, def.foundation.w, def.foundation.h)) {
      if (!world.inBounds(c.x, c.y)) {
        problems.push({ cellIndex: -1, detail: `building ${e.id} footprint cell ${c.x},${c.y} out-of-bounds` });
        continue;
      }
      const idx = c.y * world.width + c.x;
      if ((occ[idx] as number) !== want) {
        problems.push({ cellIndex: idx, detail: `building ${e.id} cell ${c.x},${c.y} not reserved (occ=${occ[idx]})` });
      }
    }
  }

  return problems;
}
