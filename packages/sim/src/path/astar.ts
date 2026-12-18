// Deterministic grid A* pathfinding on the cell grid.
//
// WHY A* HERE (and not the movement layer)
// ----------------------------------------
// Movement (world/systems.ts) integrates a unit along a *path* — an ordered list of
// cells. This module is the sole producer of those paths. It is a pure query over the
// world's terrain + building occupancy: `findPath(world, from, to)` -> cell list | null.
// It mutates nothing, so it can be called from Phase A order application, from the
// movement system when a repath is needed, or from tests, and always yields the same
// answer for the same world bytes.
//
// DETERMINISM CONTRACT (this is a @vanguard/sim module — integer-only)
// --------------------------------------------------------------------
// No floats, no Math.* transcendentals, no Date, no random. Costs are integers. The
// open set is a binary min-heap keyed on a TOTAL, content-addressed comparison so two
// peers exploring the same graph pop nodes in the identical order regardless of insertion
// history (see COMPARISON below). Working sets are typed arrays sized to the map, so the
// algorithm allocates no per-node objects and its iteration is index-deterministic.
//
// COSTS (documented, fixed)
// -------------------------
//   Straight (orthogonal) step: 10.
//   Diagonal step:              14.
// These are the classic integer approximation of 1 and sqrt(2) (14/10 = 1.4 ~ 1.41421).
// Using 10/14 instead of 1/sqrt(2) keeps every g/f value an exact integer, which is
// required for a total, reproducible heap ordering. The heuristic (see `octileHeuristic`)
// uses the SAME 10/14 so it is admissible and consistent (never overestimates), which
// keeps A* optimal on this cost model.
//
// PASSABILITY (v1)
// ----------------
//   A cell is enterable iff it is in-bounds, on Clear terrain (world.isPassable), and its
//   occupancy slot is 0 (no building). BUILDINGS BLOCK. Moving units do NOT block for
//   pathing purposes in v1 — units do not reserve occupancy, so a path may route "through"
//   a cell another unit currently sits on. FIDELITY: vanilla RA2 has richer behaviors —
//   units nudge each other aside, and some units can crush others (the `Crushable`/
//   `Crusher` tags) — both of which are deferred; v1 treats other units as transparent to
//   the planner and lets the movement layer's per-tick repath handle a cell that BECAME a
//   building since planning. Diagonal moves additionally require BOTH orthogonally-adjacent
//   corner cells to be enterable (no cutting a corner between two blocked cells) — a
//   documented, deterministic no-corner-cutting rule.
//
// TIE-BREAK TOTALITY (why ties must never depend on insertion order)
// ------------------------------------------------------------------
// If two open nodes have equal f, the heap must still pop them in an order that is a pure
// function of their identity — never of when they were pushed — or two peers whose search
// frontier grew in a different (but still valid) sequence could expand cells in different
// orders and, on a graph with equal-cost alternatives, return DIFFERENT (both optimal)
// paths. That is a desync. The comparison key is therefore the lexicographic tuple:
//   (f ascending, then h ascending, then cellIndex ascending).
// f is the primary A* key; breaking ties on lower h first steers toward the goal (fewer
// expansions) and is itself a pure function of the cell; the final cellIndex tie-break is
// a globally-unique integer per cell, so the key is TOTAL — no two distinct open cells
// ever compare equal, hence the pop order is fully determined by cell identity alone.
//
// NODE CAP -> DETERMINISTIC null
// ------------------------------
// Exploration is capped at MAX_EXPANSIONS popped nodes. On a genuinely unreachable goal
// the search exhausts the reachable component and returns null; the cap is a belt-and-
// suspenders bound so a pathological/huge map cannot stall a tick. Hitting the cap returns
// null deterministically (same cap on every peer). PATH SMOOTHING is OFF in v1: the
// returned path is the raw grid cell sequence (grid-following movement is acceptable for
// the v1 slice; string-pulling / line-of-sight smoothing is deferred).

import type { World } from '../world/world.js';

/** Orthogonal (straight) step cost. See module header. */
export const COST_STRAIGHT = 10;
/** Diagonal step cost (integer approximation of sqrt(2)*10). See module header. */
export const COST_DIAGONAL = 14;

/**
 * Maximum number of nodes A* will POP (expand) before giving up and returning null.
 * A cell can be expanded at most once (closed set), so this also bounds the search to
 * this many distinct cells. Sized generously for the v1 slice's maps; a search that
 * would exceed it is treated as unreachable. Documented constant — identical on every
 * peer, so the null result is deterministic.
 */
export const MAX_EXPANSIONS = 1 << 16; // 65536 cells

/** A cell coordinate pair (cells, not leptons). */
export interface PathCell {
  readonly x: number;
  readonly y: number;
}

/** Options for {@link findPath}. */
export interface FindPathOpts {
  /**
   * Override the node-expansion cap (mainly for tests exercising the unreachable/cap
   * path deterministically). Defaults to {@link MAX_EXPANSIONS}. Clamped to >= 1.
   */
  readonly maxExpansions?: number;
  /**
   * When true, the GOAL cell may be occupied by a building (it must still be in-bounds and
   * on passable terrain). Used for DOCKING: a refinery's dock tile is inside the refinery's
   * own footprint (occupied), and a harvester must drive onto it. All INTERMEDIATE cells
   * still respect occupancy — only the final goal is allowed to be occupied. Defaults false.
   * FIDELITY: vanilla routes the harvester to the art-defined docking cell; we allow the
   * planner to end on the (occupied) foundation dock tile as a deterministic stand-in.
   */
  readonly allowOccupiedGoal?: boolean;
}

// The 8 neighbor offsets, in a FIXED order. The order is part of the determinism story:
// with the total heap comparison it does not affect WHICH path is returned, but keeping
// it fixed makes the algorithm's behavior stable and easy to reason about. Diagonals are
// last so, at equal cost/heuristic, the heap (not this list) governs selection.
//   Index: 0=E 1=W 2=S 3=N 4=SE 5=SW 6=NE 7=NW
const NEIGHBOR_DX = [1, -1, 0, 0, 1, -1, 1, -1] as const;
const NEIGHBOR_DY = [0, 0, 1, -1, 1, 1, -1, -1] as const;
const NEIGHBOR_DIAGONAL = [false, false, false, false, true, true, true, true] as const;

/**
 * True iff a ground unit may ENTER cell (x, y) for pathing: in-bounds, Clear terrain, and
 * no building occupying it. Moving units are transparent (they do not reserve occupancy).
 */
function isEnterable(world: World, x: number, y: number): boolean {
  if (!world.isPassable(x, y)) return false; // in-bounds + Clear terrain
  const occ = world.game.global.occupancy;
  return (occ[y * world.width + x] as number) === 0; // no building
}

/**
 * True iff the step from (cx, cy) to its `n`-th neighbor (in the fixed {@link NEIGHBOR_DX}/DY
 * order) is a LEGAL move under the shared movement rules: the neighbor must be enterable, and a
 * DIAGONAL step additionally requires BOTH orthogonally-adjacent corner cells enterable (the
 * no-corner-cutting rule). `canEnterGoal` overrides enterability for the goal cell only (docking /
 * occupied-goal); pass a function that returns true for the permitted goal, else () => false.
 *
 * This is the SINGLE definition of the neighbor-legality rules shared by {@link findPath} (A*) and
 * {@link reachableSet} (flood) so the two can never diverge on which cells are reachable.
 */
function neighborEnterable(
  world: World,
  cx: number,
  cy: number,
  n: number,
  canEnterGoal: (x: number, y: number) => boolean,
): boolean {
  const nx = cx + NEIGHBOR_DX[n]!;
  const ny = cy + NEIGHBOR_DY[n]!;
  if (!isEnterable(world, nx, ny) && !canEnterGoal(nx, ny)) return false;
  if (NEIGHBOR_DIAGONAL[n]!) {
    // No corner cutting: both orthogonal neighbors sharing this diagonal must be enterable.
    if (!isEnterable(world, cx + NEIGHBOR_DX[n]!, cy) || !isEnterable(world, cx, cy + NEIGHBOR_DY[n]!)) {
      return false;
    }
  }
  return true;
}

/**
 * Octile-distance heuristic in the 10/14 cost model. h = 10*(dmax - dmin) + 14*dmin where
 * dmin/dmax are the min/max of the axis-aligned cell deltas. This is the exact cost of the
 * cheapest obstacle-free path (dmin diagonal steps + (dmax-dmin) straight steps), so it is
 * admissible AND consistent under these costs — A* stays optimal. Pure integer math.
 */
function octileHeuristic(x: number, y: number, gx: number, gy: number): number {
  const dx = x < gx ? gx - x : x - gx;
  const dy = y < gy ? gy - y : y - gy;
  const dmin = dx < dy ? dx : dy;
  const dmax = dx < dy ? dy : dx;
  return COST_STRAIGHT * (dmax - dmin) + COST_DIAGONAL * dmin;
}

// ---------------------------------------------------------------------------
// Binary min-heap over cell indices with a TOTAL (f, h, cellIndex) comparison.
// ---------------------------------------------------------------------------
//
// The heap stores cell indices (into the width*height grid) TOGETHER WITH THE (f, h) KEYS
// FROZEN AT PUSH TIME, held in parallel arrays alongside `items`. A decrease-key is handled
// the standard "lazy deletion" way: push the improved node again (with its new, lower frozen
// key) and skip the stale entry when it later pops (the closed check at pop time in findPath).
//
// WHY FROZEN KEYS (and not live gScore/hScore reads) — this was a correctness bug.
// A* does decrease-key by RE-PUSHING a relaxed node. If the comparator read the LIVE
// gScore/hScore arrays, that re-push would lower gScore[cell] and thereby mutate the sort key
// of the STALE in-heap entry for the same cell *underneath its current heap position*,
// silently violating the heap invariant. pop() could then return a non-minimum node and close
// it with a non-optimal g, so findPath returned NON-SHORTEST paths. Freezing (f, h) into the
// heap entry at push time makes each entry's key immutable for its whole heap lifetime, so the
// invariant holds; the stale (higher-key) entry always pops AFTER the improved (lower-key) one
// — which is closed by then — and is skipped. Determinism is unchanged: at any pop the
// current-best entry for a cell carries key (g+h, h) that is a pure function of that cell's
// final g, and cellIndex breaks the remaining ties, so the pop order over live entries is a
// total function of cell identity, never of insertion timing.

class CellHeap {
  private readonly items: number[] = []; // cell indices
  private readonly fKeys: number[] = []; // frozen f = g + h at push time (parallel to items)
  private readonly hKeys: number[] = []; // frozen h at push time (parallel to items)

  get size(): number {
    return this.items.length;
  }

  /**
   * True iff heap SLOT i precedes SLOT j under the total order: frozen f asc, then frozen h
   * asc, then cellIndex asc. cellIndex is globally unique, so the order is TOTAL — no two
   * distinct heap entries ever compare equal on all three.
   */
  private less(i: number, j: number): boolean {
    const fi = this.fKeys[i] as number;
    const fj = this.fKeys[j] as number;
    if (fi !== fj) return fi < fj;
    const hi = this.hKeys[i] as number;
    const hj = this.hKeys[j] as number;
    if (hi !== hj) return hi < hj;
    return (this.items[i] as number) < (this.items[j] as number); // cellIndex tie-break
  }

  /** Swap heap slots i and j across all three parallel arrays. */
  private swap(i: number, j: number): void {
    const items = this.items,
      fKeys = this.fKeys,
      hKeys = this.hKeys;
    const ti = items[i] as number;
    items[i] = items[j] as number;
    items[j] = ti;
    const tf = fKeys[i] as number;
    fKeys[i] = fKeys[j] as number;
    fKeys[j] = tf;
    const th = hKeys[i] as number;
    hKeys[i] = hKeys[j] as number;
    hKeys[j] = th;
  }

  /** Push `cell` with its FROZEN key (f = g + h, and h) captured now for the entry's lifetime. */
  push(cell: number, f: number, h: number): void {
    this.items.push(cell);
    this.fKeys.push(f);
    this.hKeys.push(h);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.less(i, parent)) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  pop(): number {
    const items = this.items,
      fKeys = this.fKeys,
      hKeys = this.hKeys;
    const top = items[0] as number;
    const lastItem = items.pop() as number;
    const lastF = fKeys.pop() as number;
    const lastH = hKeys.pop() as number;
    if (items.length > 0) {
      items[0] = lastItem;
      fKeys[0] = lastF;
      hKeys[0] = lastH;
      let i = 0;
      const n = items.length;
      for (;;) {
        const l = 2 * i + 1;
        const r = 2 * i + 2;
        let smallest = i;
        if (l < n && this.less(l, smallest)) smallest = l;
        if (r < n && this.less(r, smallest)) smallest = r;
        if (smallest === i) break;
        this.swap(i, smallest);
        i = smallest;
      }
    }
    return top;
  }
}

/**
 * Find a shortest cell path from `from` to `to` on the world's cell grid using A* with
 * integer octile costs (straight 10, diagonal 14), building occupancy as obstacles, and a
 * total deterministic tie-break. Returns the cell list from `from` to `to` INCLUSIVE
 * (length >= 1; a length-1 list means from == to), or `null` if `to` is unreachable /
 * out-of-bounds / blocked, or the expansion cap is hit.
 *
 * The path is the raw grid sequence (no smoothing — v1). The START cell is not required to
 * be currently enterable (a unit may sit on a cell that a building later occupied), but the
 * GOAL must be enterable, else null (callers wanting the nearest reachable cell to a blocked
 * goal pick the goal via a ring scan BEFORE calling this — see movement layer).
 */
export function findPath(
  world: World,
  from: PathCell,
  to: PathCell,
  opts: FindPathOpts = {},
): PathCell[] | null {
  const w = world.width;
  const h = world.height;
  const fx = from.x | 0;
  const fy = from.y | 0;
  const gx = to.x | 0;
  const gy = to.y | 0;

  if (!world.inBounds(fx, fy) || !world.inBounds(gx, gy)) return null;
  // Trivial: already at the goal. A single-cell path (unit is where it wants to be).
  if (fx === gx && fy === gy) return [{ x: fx, y: fy }];
  const allowOccupiedGoal = opts.allowOccupiedGoal === true;
  // The goal must be reachable: normally enterable (Clear + unoccupied); when docking, an
  // occupied goal is allowed but must still be passable terrain (a unit can stand there).
  const goalOk = allowOccupiedGoal ? world.isPassable(gx, gy) : isEnterable(world, gx, gy);
  if (!goalOk) return null;
  // The goal-override predicate: the goal cell may be entered even when occupied IF allowOccupiedGoal
  // is set (and it is passable terrain). Intermediate cells always respect occupancy — this only ever
  // returns true for the goal, so neighborEnterable applies the standard rule everywhere else.
  const canEnterGoal = (x: number, y: number): boolean =>
    allowOccupiedGoal && x === gx && y === gy && world.isPassable(x, y);

  const size = w * h;
  const startIdx = fy * w + fx;
  const goalIdx = gy * w + gx;

  // gScore: best known cost from start. hScore: heuristic to goal (constant per cell).
  // cameFrom: predecessor cell index for path reconstruction (-1 == none).
  // closed: 1 once a cell has been expanded (its g is final under a consistent heuristic).
  const gScore = new Int32Array(size).fill(0x7fffffff);
  const hScore = new Int32Array(size);
  const cameFrom = new Int32Array(size).fill(-1);
  const closed = new Uint8Array(size);

  gScore[startIdx] = 0;
  hScore[startIdx] = octileHeuristic(fx, fy, gx, gy);

  const open = new CellHeap();
  open.push(startIdx, (gScore[startIdx] as number) + (hScore[startIdx] as number), hScore[startIdx] as number);

  const cap = Math.max(1, (opts.maxExpansions ?? MAX_EXPANSIONS) | 0);
  let expansions = 0;

  while (open.size > 0) {
    const currentIdx = open.pop();
    // Lazy deletion: skip a stale heap entry for an already-expanded cell.
    if (closed[currentIdx] === 1) continue;

    if (currentIdx === goalIdx) {
      return reconstruct(cameFrom, startIdx, goalIdx, w);
    }

    closed[currentIdx] = 1;
    if (++expansions > cap) return null; // deterministic give-up

    const cx = currentIdx % w;
    const cy = (currentIdx - cx) / w;
    const gCur = gScore[currentIdx] as number;

    for (let n = 0; n < 8; n++) {
      if (!neighborEnterable(world, cx, cy, n, canEnterGoal)) continue;
      const nx = cx + NEIGHBOR_DX[n]!;
      const ny = cy + NEIGHBOR_DY[n]!;
      const diag = NEIGHBOR_DIAGONAL[n]!;
      const nIdx = ny * w + nx;
      if (closed[nIdx] === 1) continue;
      const tentative = gCur + (diag ? COST_DIAGONAL : COST_STRAIGHT);
      if (tentative < (gScore[nIdx] as number)) {
        cameFrom[nIdx] = currentIdx;
        gScore[nIdx] = tentative;
        const hN = octileHeuristic(nx, ny, gx, gy);
        hScore[nIdx] = hN;
        // decrease-key via re-push + lazy deletion at pop. The key is FROZEN here (f=tentative+hN,
        // h=hN): a later relaxation re-pushes with a strictly lower f and leaves this entry's key
        // untouched, so the heap invariant holds and the stale entry is skipped (closed) at pop.
        open.push(nIdx, tentative + hN, hN);
      }
    }
  }

  return null; // reachable component exhausted without finding the goal
}

/** Options for {@link reachableSet}. */
export interface ReachableOpts {
  /**
   * Override the cap on the number of cells the flood will POP (visit). Defaults to the map area
   * (w*h) — every cell can be visited at most once, so the flood is naturally O(area). Clamped to
   * >= 1. A cap smaller than the reachable component leaves far cells unmarked deterministically.
   */
  readonly maxExpansions?: number;
}

/**
 * Compute the set of cells REACHABLE from `origin` on the world's cell grid as a Uint8Array mask
 * (1 == reachable, 0 == not), length w*h. A cell's bit is set iff {@link findPath}(origin, cell)
 * would return non-null — i.e. the cell is in origin's connected component under the SAME movement
 * rules findPath uses (shared {@link isEnterable}, the no-corner-cutting diagonal rule, and the
 * fixed {@link NEIGHBOR_DX}/DY neighbor order, all via {@link neighborEnterable}).
 *
 * This is a single breadth-first flood: O(map area) total work, cap {@link ReachableOpts.maxExpansions}
 * (default w*h) — each cell is dequeued at most once (the visited mask doubles as the closed set), so
 * the flood NEVER re-expands a cell. Use it to answer many "is X reachable from a FIXED origin?"
 * queries with ONE flood instead of one A* per query.
 *
 * FIDELITY / EQUIVALENCE: for any goal cell C, findPath(origin, C) is non-null exactly when
 * mask[C]==1 — findPath succeeds iff C is enterable and connected to origin through enterable cells,
 * which is precisely what this flood marks. The origin cell itself is marked reachable (findPath
 * returns a length-1 path for origin==goal) even if it is currently unenterable (a unit may sit on a
 * cell a building later occupied), mirroring findPath's start-cell rule. Pure, deterministic; mutates
 * nothing.
 */
export function reachableSet(world: World, origin: PathCell, opts: ReachableOpts = {}): Uint8Array {
  const w = world.width;
  const h = world.height;
  const size = w * h;
  const mask = new Uint8Array(size);
  const ox = origin.x | 0;
  const oy = origin.y | 0;
  if (!world.inBounds(ox, oy)) return mask; // out-of-bounds origin: nothing reachable
  // Never enter a goal that is "occupied-only" here — the flood has no single goal, so the
  // goal-override is always false (identical to findPath with allowOccupiedGoal=false).
  const noGoalOverride = (): boolean => false;

  const cap = Math.max(1, (opts.maxExpansions ?? size) | 0);
  // BFS queue of cell indices. The origin is reachable by definition (matches findPath's length-1
  // path for origin==goal), so mark + enqueue it even if it is not itself enterable.
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  const startIdx = oy * w + ox;
  mask[startIdx] = 1;
  queue[tail++] = startIdx;
  let expansions = 0;

  while (head < tail) {
    const cur = queue[head++]!;
    if (++expansions > cap) break; // deterministic bound
    const cx = cur % w;
    const cy = (cur - cx) / w;
    for (let n = 0; n < 8; n++) {
      if (!neighborEnterable(world, cx, cy, n, noGoalOverride)) continue;
      const nx = cx + NEIGHBOR_DX[n]!;
      const ny = cy + NEIGHBOR_DY[n]!;
      const nIdx = ny * w + nx;
      if (mask[nIdx] === 1) continue; // visited (mask doubles as the closed set)
      mask[nIdx] = 1;
      queue[tail++] = nIdx;
    }
  }
  return mask;
}

/** Walk cameFrom from goal back to start, then reverse into a start->goal cell list. */
function reconstruct(cameFrom: Int32Array, startIdx: number, goalIdx: number, w: number): PathCell[] {
  const rev: number[] = [];
  let cur = goalIdx;
  // Bounded by the number of cells; cameFrom is a tree rooted at start, so this terminates.
  while (cur !== -1) {
    rev.push(cur);
    if (cur === startIdx) break;
    cur = cameFrom[cur] as number;
  }
  const out: PathCell[] = new Array(rev.length);
  for (let i = 0; i < rev.length; i++) {
    const idx = rev[rev.length - 1 - i]!;
    const x = idx % w;
    out[i] = { x, y: (idx - x) / w };
  }
  return out;
}
