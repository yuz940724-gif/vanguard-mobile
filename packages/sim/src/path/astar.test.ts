import { describe, it, expect } from 'vitest';
import { createWorld, Terrain, type World } from '../world/world.js';
import {
  findPath,
  reachableSet,
  COST_STRAIGHT,
  COST_DIAGONAL,
  type PathCell,
} from './astar.js';

function makeWorld(w: number, h: number, blocked: [number, number][] = []): World {
  const cells = new Uint8Array(w * h).fill(Terrain.Clear);
  for (const [x, y] of blocked) cells[y * w + x] = Terrain.Blocked;
  return createWorld({ map: { width: w, height: h, cells }, seed: 1, playerCount: 1 });
}

/** Occupy a cell as a building (occupancy = entityId+1) for blocking tests. */
function occupy(world: World, x: number, y: number, entityIdPlus1 = 1): void {
  world.game.global.occupancy[y * world.width + x] = entityIdPlus1;
}

/** Total path cost under the 10/14 model (for assertions on optimality). */
function pathCost(path: PathCell[]): number {
  let c = 0;
  for (let i = 1; i < path.length; i++) {
    const dx = Math.abs(path[i]!.x - path[i - 1]!.x);
    const dy = Math.abs(path[i]!.y - path[i - 1]!.y);
    c += dx !== 0 && dy !== 0 ? COST_DIAGONAL : COST_STRAIGHT;
  }
  return c;
}

describe('astar: basic paths', () => {
  it('returns a single-cell path when from == to', () => {
    const w = makeWorld(8, 8);
    expect(findPath(w, { x: 3, y: 3 }, { x: 3, y: 3 })).toEqual([{ x: 3, y: 3 }]);
  });

  it('finds a straight horizontal path on open terrain', () => {
    const w = makeWorld(8, 8);
    const path = findPath(w, { x: 0, y: 0 }, { x: 4, y: 0 });
    expect(path).not.toBeNull();
    expect(path![0]).toEqual({ x: 0, y: 0 });
    expect(path![path!.length - 1]).toEqual({ x: 4, y: 0 });
    // Optimal cost is 4 straight steps.
    expect(pathCost(path!)).toBe(4 * COST_STRAIGHT);
  });

  it('uses diagonals: a pure diagonal is 4 diagonal steps, not 8 straight', () => {
    const w = makeWorld(8, 8);
    const path = findPath(w, { x: 0, y: 0 }, { x: 4, y: 4 });
    expect(path).not.toBeNull();
    expect(pathCost(path!)).toBe(4 * COST_DIAGONAL);
    expect(path!.length).toBe(5); // 0,0 -> 4,4 inclusive
  });

  it('pins the octile cost constants: (3,1) costs exactly 34 (hard-coded)', () => {
    // 1 diagonal (14) + 2 straight (20) = 34. Asserted as a LITERAL — not via the
    // exported constants — so a drive-by change to COST_DIAGONAL/COST_STRAIGHT
    // (which silently reshapes every path and desyncs replays) fails here.
    const w = makeWorld(8, 8);
    const path = findPath(w, { x: 0, y: 0 }, { x: 3, y: 1 });
    expect(pathCost(path!)).toBe(34);
    expect(COST_STRAIGHT).toBe(10);
    expect(COST_DIAGONAL).toBe(14);
  });

  it('returns null for an out-of-bounds or blocked goal', () => {
    const w = makeWorld(8, 8, [[5, 5]]);
    expect(findPath(w, { x: 0, y: 0 }, { x: 99, y: 0 })).toBeNull();
    expect(findPath(w, { x: 0, y: 0 }, { x: 5, y: 5 })).toBeNull(); // blocked terrain
  });

  it('treats buildings (occupancy) as obstacles and routes around them', () => {
    const w = makeWorld(8, 8);
    // A vertical wall of buildings at x=3 for y=0..6, leaving (3,7) open to pass below.
    for (let y = 0; y <= 6; y++) occupy(w, 3, y);
    const path = findPath(w, { x: 0, y: 0 }, { x: 6, y: 0 });
    expect(path).not.toBeNull();
    // No cell on the path may be the occupied wall.
    for (const c of path!) expect(!(c.x === 3 && c.y <= 6)).toBe(true);
  });
});

describe('astar: no corner cutting', () => {
  it('does not cut between two diagonally-touching blocked cells', () => {
    // Block (1,0) and (0,1); a diagonal 0,0 -> 1,1 would cut the corner and must be
    // disallowed, forcing a longer route (or here, null if fully boxed). We leave the rest
    // open so a route exists but never via the illegal corner-cut diagonal.
    const w = makeWorld(4, 4, [[1, 0], [0, 1]]);
    const path = findPath(w, { x: 0, y: 0 }, { x: 1, y: 1 });
    // A path exists only by going around; the direct corner-cut diagonal is illegal, so the
    // first step from (0,0) can never be straight to (1,1). Here (0,0) is boxed in on both
    // orthogonals, so it is unreachable -> null.
    expect(path).toBeNull();
  });

  it('allows a diagonal when only one corner is blocked-adjacent-clear', () => {
    // Block just (1,0). Diagonal 0,0->1,1 requires (1,0) AND (0,1) clear; (1,0) is blocked,
    // so that diagonal is illegal, but the unit can go (0,0)->(0,1)->(1,1) (straight+straight)
    // or (0,0)->(1,1) is blocked. Confirm a valid non-corner-cutting path is found.
    const w = makeWorld(4, 4, [[1, 0]]);
    const path = findPath(w, { x: 0, y: 0 }, { x: 1, y: 1 });
    expect(path).not.toBeNull();
    // The step into (1,1) must not be an illegal diagonal from (0,0) cutting past blocked (1,0):
    // verify (0,0)->(1,1) is not a single hop.
    expect(path!.length).toBeGreaterThan(2);
  });
});

describe('astar: determinism', () => {
  // The tie-break must be TOTAL: the same path regardless of the order neighbors are
  // discovered. We cannot reorder the internal neighbor loop from a test, but we CAN prove
  // path stability across many equivalent-cost graphs and across repeated calls, and prove
  // the (f,h,cellIndex) key yields the SAME path on a grid riddled with equal-cost choices.
  it('produces the identical path on repeated calls (pure function of world)', () => {
    const w = makeWorld(20, 20);
    const a = findPath(w, { x: 0, y: 0 }, { x: 19, y: 13 });
    const b = findPath(w, { x: 0, y: 0 }, { x: 19, y: 13 });
    expect(a).toEqual(b);
  });

  it('is independent of insertion order via a shuffled-occupancy-equivalent world', () => {
    // Two worlds that are byte-identical in terrain/occupancy but built by inserting blocks
    // in different orders must yield the same path (occupancy is a grid, not insertion-
    // ordered, so this checks the SEARCH is order-independent given identical inputs).
    const blocksA: [number, number][] = [[5, 5], [5, 6], [5, 7], [6, 5], [7, 5]];
    const blocksB = [...blocksA].reverse();
    const wa = makeWorld(16, 16, blocksA);
    const wb = makeWorld(16, 16, blocksB);
    const pa = findPath(wa, { x: 0, y: 0 }, { x: 12, y: 12 });
    const pb = findPath(wb, { x: 0, y: 0 }, { x: 12, y: 12 });
    expect(pa).toEqual(pb);
  });

  it('on an open grid with many equal-cost optimal paths, always returns the SAME one', () => {
    // 0,0 -> 3,1 has many optimal routes (one diagonal + straights in any interleaving). The
    // total (f,h,cellIndex) tie-break must pick a single deterministic representative.
    const w = makeWorld(10, 10);
    const p1 = findPath(w, { x: 0, y: 0 }, { x: 3, y: 1 });
    const p2 = findPath(w, { x: 0, y: 0 }, { x: 3, y: 1 });
    expect(p1).toEqual(p2);
    expect(pathCost(p1!)).toBe(COST_DIAGONAL + 2 * COST_STRAIGHT); // 1 diag + 2 straight
  });
});

describe('astar: unreachable and cap', () => {
  it('returns null when the goal is walled off (reachable component exhausted)', () => {
    // Box the goal (7,7) fully with buildings so no route reaches it.
    const w = makeWorld(10, 10);
    for (const [x, y] of [[6, 6], [7, 6], [8, 6], [6, 7], [8, 7], [6, 8], [7, 8], [8, 8]] as [number, number][]) {
      occupy(w, x, y);
    }
    expect(findPath(w, { x: 0, y: 0 }, { x: 7, y: 7 })).toBeNull();
  });

  it('returns null deterministically when the expansion cap is hit', () => {
    const w = makeWorld(40, 40);
    // A tiny cap forces give-up before reaching a far goal. Same cap -> same (null) result.
    const p = findPath(w, { x: 0, y: 0 }, { x: 39, y: 39 }, { maxExpansions: 3 });
    expect(p).toBeNull();
  });
});

describe('astar: corridor / maze correctness', () => {
  it('threads a single-cell-wide corridor', () => {
    // Build a serpentine corridor in a 7x7 grid: block everything except a snake path.
    const W = 7;
    const cells = new Uint8Array(W * W).fill(Terrain.Blocked);
    const open: [number, number][] = [];
    // Row 0 left->right, down at x=6, row 2 right->left, down at x=0, row 4 left->right, ...
    for (let x = 0; x < W; x++) open.push([x, 0]);
    open.push([6, 1]);
    for (let x = W - 1; x >= 0; x--) open.push([x, 2]);
    open.push([0, 3]);
    for (let x = 0; x < W; x++) open.push([x, 4]);
    for (const [x, y] of open) cells[y * W + x] = Terrain.Clear;
    const w = createWorld({ map: { width: W, height: W, cells }, seed: 1, playerCount: 1 });
    const path = findPath(w, { x: 0, y: 0 }, { x: 6, y: 4 });
    expect(path).not.toBeNull();
    // Every path cell must be an open corridor cell.
    const openSet = new Set(open.map(([x, y]) => `${x},${y}`));
    for (const c of path!) expect(openSet.has(`${c.x},${c.y}`)).toBe(true);
    expect(path![0]).toEqual({ x: 0, y: 0 });
    expect(path![path!.length - 1]).toEqual({ x: 6, y: 4 });
  });
});

describe('astar: heap-key freeze (shortest-path lock)', () => {
  // REGRESSION LOCK for the Round-4 P1 heap-corruption bug.
  // A* does decrease-key by RE-PUSHING a relaxed node. The old CellHeap.compare read the LIVE
  // gScore/hScore arrays, so a re-push mutated the sort key of the STALE in-heap entry underneath
  // its heap position, breaking the heap invariant → pop() could return a non-minimum node, close
  // it with a non-optimal g, and findPath returned a NON-SHORTEST path. The fix FREEZES each
  // entry's (f, h) key at push time. These tests fail (RED) if compare ever reverts to live reads.

  // Build the SAME LCG-generated obstacle map the finder used: 12x12, seed 1025, ~22% blocked.
  // Inlined (not a fixture) so the repro is self-contained and independent of any generator.
  function lcgMap(seed: number, W: number, H: number, density: number): World {
    let s = seed >>> 0;
    const next = (): number => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    const cells = new Uint8Array(W * H).fill(Terrain.Clear);
    for (let i = 0; i < W * H; i++) if (next() < density) cells[i] = Terrain.Blocked;
    return createWorld({ map: { width: W, height: H, cells }, seed: 1, playerCount: 1 });
  }

  /** Enterability under the SAME rules findPath uses: in-bounds, Clear terrain, unoccupied. */
  function isEnterable(world: World, x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= world.width || y >= world.height) return false;
    if (!world.isPassable(x, y)) return false;
    return (world.game.global.occupancy[y * world.width + x] as number) === 0;
  }

  const NDX = [1, -1, 0, 0, 1, -1, 1, -1];
  const NDY = [0, 0, 1, -1, 1, 1, -1, -1];
  const NDIAG = [false, false, false, false, true, true, true, true];

  /**
   * Independent Dijkstra reference (naive linear-scan PQ — deliberately NOT the heap under test)
   * over the identical movement model: 10/14 costs, building occupancy blocks, no corner cutting.
   * Returns min-cost from `from` to every cell (0x7fffffff == unreachable).
   */
  function dijkstra(world: World, from: PathCell): Int32Array {
    const W = world.width,
      H = world.height,
      size = W * H;
    const dist = new Int32Array(size).fill(0x7fffffff);
    const si = from.y * W + from.x;
    dist[si] = 0;
    const pq: [number, number][] = [[0, si]];
    while (pq.length > 0) {
      let bi = 0;
      for (let i = 1; i < pq.length; i++) if (pq[i]![0] < pq[bi]![0]) bi = i;
      const [d, cur] = pq.splice(bi, 1)[0]!;
      if (d > (dist[cur] as number)) continue;
      const cx = cur % W;
      const cy = (cur - cx) / W;
      for (let n = 0; n < 8; n++) {
        const nx = cx + NDX[n]!;
        const ny = cy + NDY[n]!;
        if (!isEnterable(world, nx, ny)) continue;
        if (NDIAG[n] && (!isEnterable(world, cx + NDX[n]!, cy) || !isEnterable(world, cx, cy + NDY[n]!))) continue;
        const nd = d + (NDIAG[n] ? COST_DIAGONAL : COST_STRAIGHT);
        const ni = ny * W + nx;
        if (nd < (dist[ni] as number)) {
          dist[ni] = nd;
          pq.push([nd, ni]);
        }
      }
    }
    return dist;
  }

  it('seed-1025 repro: findPath (0,0)->(4,4) is the 74-cost shortest path (not the 80-cost heap-corrupt one)', () => {
    // Pre-fix this returned an 80-cost path (proven: a stale heap entry with a mutated key popped
    // before the true minimum and closed (4,4) with g=80). The legal shortest is 74.
    const world = lcgMap(1025, 12, 12, 0.22);
    const path = findPath(world, { x: 0, y: 0 }, { x: 4, y: 4 });
    expect(path).not.toBeNull();
    expect(pathCost(path!)).toBe(74);
    // The path must be legal: endpoints correct, every hop a single enterable step, no corner cut.
    expect(path![0]).toEqual({ x: 0, y: 0 });
    expect(path![path!.length - 1]).toEqual({ x: 4, y: 4 });
    for (let i = 1; i < path!.length; i++) {
      const a = path![i - 1]!;
      const b = path![i]!;
      const dx = Math.abs(b.x - a.x);
      const dy = Math.abs(b.y - a.y);
      expect(dx <= 1 && dy <= 1 && dx + dy > 0).toBe(true); // one grid step
      expect(isEnterable(world, b.x, b.y)).toBe(true);
      if (dx === 1 && dy === 1) {
        // no corner cutting: both shared orthogonals enterable
        expect(isEnterable(world, a.x, b.y) && isEnterable(world, b.x, a.y)).toBe(true);
      }
    }
    // Cross-check the optimum with the independent reference.
    expect(dijkstra(world, { x: 0, y: 0 })[4 * 12 + 4]).toBe(74);
  });

  it('property sweep: findPath cost == independent Dijkstra for EVERY reachable goal on 3 seeded maps', () => {
    // 3 dense-ish ~16x16 maps: every reachable cell's findPath cost must equal the reference, and
    // findPath returns null EXACTLY when the goal is unreachable. Any live-key heap corruption
    // produces at least one over-cost (non-shortest) path here. Runtime is well under 5s.
    // These seeds are CHOSEN because the live-key (buggy) heap returns a non-shortest path for at
    // least one goal on each — so this sweep goes RED if compare ever reverts to live reads.
    for (const seed of [1000, 1061, 1055]) {
      const W = 16,
        H = 16;
      const world = lcgMap(seed, W, H, 0.2);
      const origin = { x: 0, y: 0 };
      // Skip a fully-blocked origin (no meaningful search); pick a fallback enterable start.
      const dist = dijkstra(world, origin);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const opt = dist[y * W + x] as number;
          const path = findPath(world, origin, { x, y });
          if (opt === 0x7fffffff) {
            expect(path, `seed ${seed} (${x},${y}) should be unreachable`).toBeNull();
          } else {
            expect(path, `seed ${seed} (${x},${y}) should be reachable`).not.toBeNull();
            expect(pathCost(path!), `seed ${seed} goal (${x},${y}) cost`).toBe(opt);
          }
        }
      }
    }
  });
});

describe('astar: reachableSet flood', () => {
  /** Count set bits in a Uint8Array mask. */
  function popcount(mask: Uint8Array): number {
    let n = 0;
    for (let i = 0; i < mask.length; i++) if (mask[i] === 1) n++;
    return n;
  }

  it('is EQUIVALENT to per-cell A*: mask[C]==1 iff findPath(origin, C) is non-null', () => {
    // An open map with a mix of building-occupied and terrain-blocked cells and a wall pocket.
    const W = 14, H = 12;
    const world = makeWorld(W, H, [[4, 3], [4, 4], [4, 5], [5, 3], [6, 3]]); // an L-shaped terrain wall
    // Some building occupancy too (occupancy blocks like a building).
    occupy(world, 8, 6);
    occupy(world, 8, 7);
    occupy(world, 9, 6);
    const origin = { x: 1, y: 1 };
    const mask = reachableSet(world, origin);
    // For EVERY cell, the mask bit must match the A* answer exactly.
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (x === origin.x && y === origin.y) continue; // origin==goal special-cases in findPath
        const reachable = findPath(world, origin, { x, y }) !== null;
        expect(mask[y * W + x] === 1, `cell ${x},${y}: mask ${mask[y * W + x]} vs A* ${reachable}`).toBe(reachable);
      }
    }
  });

  it('a SEALED interior origin reaches only its enclosed cells (bounded work, undefined outside)', () => {
    // A 3x3 room walled off from the rest of the map. Origin inside can reach ONLY the room interior.
    const W = 12, H = 12;
    const wall: [number, number][] = [];
    // Box the cells (5..7, 5..7): wall the ring at 4..8.
    for (let x = 4; x <= 8; x++) { wall.push([x, 4]); wall.push([x, 8]); }
    for (let y = 4; y <= 8; y++) { wall.push([4, y]); wall.push([8, y]); }
    const world = makeWorld(W, H, wall);
    const origin = { x: 6, y: 6 };
    const mask = reachableSet(world, origin);
    // The reachable set is exactly the 3x3 interior (9 cells). No cell OUTSIDE the room is reachable.
    const reachableCount = popcount(mask);
    expect(reachableCount).toBe(9);
    // Bounded work: the flood never marks more than the whole map, and here far fewer.
    expect(reachableCount).toBeLessThanOrEqual(W * H);
    // A cell outside the room is unreachable (and A* agrees) -> a ring-cell scan finds none there.
    expect(mask[1 * W + 1]).toBe(0);
    expect(findPath(world, origin, { x: 1, y: 1 })).toBeNull();
  });

  it('respects the no-corner-cutting rule identically to findPath', () => {
    // Diagonal blocked by two orthogonal walls: (1,0) and (0,1) block the (0,0)->(1,1) diagonal.
    const world = makeWorld(4, 4, [[1, 0], [0, 1]]);
    const origin = { x: 0, y: 0 };
    const mask = reachableSet(world, origin);
    // (1,1) is still reachable in this open map via a longer route, so mask matches A*.
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        if (x === 0 && y === 0) continue;
        expect(mask[y * 4 + x] === 1).toBe(findPath(world, origin, { x, y }) !== null);
      }
    }
  });

  it('an out-of-bounds origin yields an all-zero mask (no crash)', () => {
    const world = makeWorld(6, 6);
    const mask = reachableSet(world, { x: -1, y: 2 });
    expect(popcount(mask)).toBe(0);
  });

  it('the maxExpansions cap bounds the flood deterministically', () => {
    const world = makeWorld(20, 20);
    // Cap of 1 pop: only the origin (marked up front) plus its direct neighbors get enqueued, but
    // no further expansion happens, so the reachable set is far smaller than the full map.
    const capped = reachableSet(world, { x: 10, y: 10 }, { maxExpansions: 1 });
    const full = reachableSet(world, { x: 10, y: 10 });
    expect(popcount(capped)).toBeLessThan(popcount(full));
  });
});
