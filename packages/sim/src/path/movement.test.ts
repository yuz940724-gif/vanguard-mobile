import { describe, it, expect } from 'vitest';
import { createWorld, EntityState, Terrain, newCombatFields, type SimMapData, type World, type Entity } from '../world/world.js';
import {
  speedToLeptonsPerTick,
  entityLeptonsPerTick,
  startMoveToCell,
  integrateMovement,
  stopMoving,
  DEFAULT_LEPTONS_PER_TICK,
} from './movement.js';
import {
  LEPTONS_PER_CELL,
  facingToward,
  FACING_N,
  FACING_E,
  FACING_S,
  FACING_W,
  facingDelta,
} from '../world/coords.js';
import { addUnitCell } from '../world/unitGrid.js';

function flatMap(w: number, h: number): SimMapData {
  return { width: w, height: h, cells: new Uint8Array(w * h).fill(Terrain.Clear) };
}

function spawnAt(world: World, cx: number, cy: number): Entity {
  const half = LEPTONS_PER_CELL >> 1;
  const id = world.allocEntityId();
  const e: Entity = {
    id,
    typeId: world.types.intern('TESTUNIT'),
    owner: 0,
    cellX: cx,
    cellY: cy,
    posX: cx * LEPTONS_PER_CELL + half,
    posY: cy * LEPTONS_PER_CELL + half,
    facing: 0,
    turretFacing: 0,
    spawnTick: 0,
    hp: 100,
    state: EntityState.Idle,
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
  return e;
}

describe('movement: speed mapping (rulesmd Speed -> leptons/tick)', () => {
  it('applies the documented ModEnc formula floor(min(Speed,100)*256/100) clamped to [1,255]', () => {
    expect(speedToLeptonsPerTick(6)).toBe(15); // 6*256/100 = 15.36 -> 15
    expect(speedToLeptonsPerTick(4)).toBe(10); // 4*256/100 = 10.24 -> 10
    expect(speedToLeptonsPerTick(100)).toBe(255); // 256 clamped to 255
    expect(speedToLeptonsPerTick(200)).toBe(255); // capped at 100 first, then 256->255
    expect(speedToLeptonsPerTick(1)).toBe(2); // 2.56 -> 2
  });

  it('falls back to the default for non-positive speed (base sim / no def)', () => {
    expect(speedToLeptonsPerTick(0)).toBe(DEFAULT_LEPTONS_PER_TICK);
    expect(speedToLeptonsPerTick(-5)).toBe(DEFAULT_LEPTONS_PER_TICK);
  });

  it('entityLeptonsPerTick uses the default when the type has no def', () => {
    const w = createWorld({ map: flatMap(8, 8), seed: 1, playerCount: 1 });
    const e = spawnAt(w, 1, 1);
    expect(entityLeptonsPerTick(w, e)).toBe(DEFAULT_LEPTONS_PER_TICK);
  });
});

describe('movement: no-overshoot arrival', () => {
  it('follows a straight path and snaps exactly onto the goal cell center', () => {
    const w = createWorld({ map: flatMap(16, 16), seed: 1, playerCount: 1 });
    const e = spawnAt(w, 0, 0);
    expect(startMoveToCell(w, e, 0, 6)).toBe(true);
    // Integrate many ticks; must land EXACTLY on (128, 6*256+128) and go Idle.
    for (let t = 0; t < 500 && e.state === EntityState.Moving; t++) integrateMovement(w, e);
    expect(e.state).toBe(EntityState.Idle);
    expect(e.posX).toBe(128);
    expect(e.posY).toBe(6 * LEPTONS_PER_CELL + 128);
    expect(e.cellX).toBe(0);
    expect(e.cellY).toBe(6);
    expect(e.path).toEqual([]);
  });

  it('never overshoots the final waypoint even when speed exceeds the remaining distance', () => {
    const w = createWorld({ map: flatMap(16, 16), seed: 1, playerCount: 1 });
    const e = spawnAt(w, 0, 0);
    startMoveToCell(w, e, 1, 0); // one cell east: 256 leptons total
    e.facing = FACING_E; // aligned so the hull drives (not pivots) this tick
    e.moveSpeed = 100000; // absurd speed: must still stop exactly on the goal center
    integrateMovement(w, e);
    expect(e.state).toBe(EntityState.Idle);
    expect(e.posX).toBe(1 * LEPTONS_PER_CELL + 128);
    expect(e.posY).toBe(128);
  });

  it('arrives on the EXACT tick when remaining distance equals the step (boundary)', () => {
    // 4 cells straight south = 1024 leptons at 256 leptons/tick must complete in
    // exactly 4 ticks: the final tick has segCost == remaining, which the
    // waypoint-consume check (<=, not <) must treat as reached ON that tick.
    const w = createWorld({ map: flatMap(16, 16), seed: 1, playerCount: 1 });
    const e = spawnAt(w, 0, 0);
    expect(startMoveToCell(w, e, 0, 4)).toBe(true);
    e.facing = FACING_S; // already aligned with travel so no turn-in-place ticks precede motion
    e.moveSpeed = LEPTONS_PER_CELL; // 256: each tick lands exactly on a cell center
    for (let t = 0; t < 4; t++) integrateMovement(w, e);
    expect(e.state).toBe(EntityState.Idle); // not one tick later
    expect(e.posY).toBe(4 * LEPTONS_PER_CELL + 128);
    expect(e.path).toEqual([]);
  });

  it('stopMoving clears all movement state', () => {
    const w = createWorld({ map: flatMap(8, 8), seed: 1, playerCount: 1 });
    const e = spawnAt(w, 0, 0);
    startMoveToCell(w, e, 5, 5);
    stopMoving(e);
    expect(e.state).toBe(EntityState.Idle);
    expect(e.hasTarget).toBe(false);
    expect(e.moveSpeed).toBe(0);
    expect(e.path).toEqual([]);
    expect(e.pathIndex).toBe(0);
  });
});

describe('movement: diagonal speed matches orthogonal (octile budget, Fix 1)', () => {
  // A diagonal segment is ~1.414x longer than an orthogonal one, so at the same leptons/tick a
  // diagonal move must take ~14/10 as many ticks to cover the same NUMBER of cells. The old
  // Chebyshev step budget consumed only the max-axis length, letting diagonals travel ~41%
  // faster. This pins the corrected octile (14/10) cost: revert the fix (back to Chebyshev) and
  // the diagonal move finishes in the same ticks as the orthogonal one, failing this test.
  function ticksToArrive(dx: number, dy: number, speed: number): number {
    const w = createWorld({ map: flatMap(24, 24), seed: 1, playerCount: 1 });
    const e = spawnAt(w, 2, 2);
    // Pre-align facing with travel so hull turn-in-place does not add ticks to either case.
    e.facing = facingToward(dx * LEPTONS_PER_CELL, dy * LEPTONS_PER_CELL);
    expect(startMoveToCell(w, e, 2 + dx, 2 + dy)).toBe(true);
    e.moveSpeed = speed;
    let t = 0;
    for (; t < 500 && e.state === EntityState.Moving; t++) integrateMovement(w, e);
    return t;
  }

  it('a pure diagonal move takes ~14/10 the ticks of an orthogonal move of equal cell span', () => {
    const speed = 32; // small, so many integrator ticks -> the 14/10 ratio is resolvable
    const ortho = ticksToArrive(8, 0, speed); // 8 cells east
    const diag = ticksToArrive(8, 8, speed); // 8 cells SE (same 8-cell king-move span)
    // Diagonal must be strictly SLOWER (more ticks) and close to the 14/10 (=1.4) ratio, not
    // equal (which the reverted Chebyshev budget would give).
    expect(diag).toBeGreaterThan(ortho);
    // Ratio within a tolerance band around 1.4 (integer rounding of the per-tick partial steps).
    expect(diag * 10).toBeGreaterThanOrEqual(ortho * 13);
    expect(diag * 10).toBeLessThanOrEqual(ortho * 15);
  });

  it('holds the ~1.4 octile ratio at the SLOWEST slice speed (cycle-30 sub-lepton-carry fix)', () => {
    // The bug: the partial-step branch zeroed the WHOLE per-tick budget after a truncated move,
    // discarding the sub-lepton diagonal fraction every tick. It hurt the slowest units worst:
    // HARV/SMCV/E2 are Speed=4 (→ step floored to MIN_MOVE_STEP, budget 20/tick), where a diagonal
    // moved only trunc(20/14)=1 lepton/axis/tick instead of the octile-correct 1.43 — a ~2.0 ratio
    // vs orthogonal (43% slow). With the moveBudgetCarry banking, the fraction is preserved and the
    // ratio returns to ~1.4. Revert the carry (set remaining=0) and this diagonal takes ~2x the
    // orthogonal ticks, tripping the upper bound below.
    const speed = 4; // the real HARV/SMCV/E2 Speed=; the worst-affected case
    const ortho = ticksToArrive(4, 0, speed); // 4 cells (1024 leptons) → 256 ticks, under the 500 cap
    const diag = ticksToArrive(4, 4, speed); // 4 cells SE → ~358 ticks (octile ~1.4×)
    expect(diag).toBeGreaterThan(ortho); // still strictly slower than orthogonal (octile > 1.0)
    // Tight band around 1.4 — the pre-fix ~2.0 ratio (remaining=0) is well outside 1.55.
    expect(diag * 100).toBeGreaterThanOrEqual(ortho * 130);
    expect(diag * 100).toBeLessThanOrEqual(ortho * 155);
  });

  it('the minimum reachable moveSpeed advances a non-zero number of leptons on a pure-diagonal segment (no zero-progress stall)', () => {
    // Regression: the proportional partial-step trunc could round BOTH axes to 0 on a slow-enough
    // diagonal. At moveSpeed=1 the tick budget is remaining = 1*OCTILE_STRAIGHT = 10, and a pure
    // diagonal segment of king-length D costs segCost = 14*D, so moveX = trunc(D*10/(14*D)) =
    // trunc(0.71) = 0 on BOTH axes — the unit sits still while Moving, forever. The zero-progress
    // floor forces a 1-lepton dominant-axis step whenever the budget is positive but both axes
    // truncate away. Revert that floor and this unit never leaves its start cell -> the invariant
    // "any mover advances >=1 lepton per tick on a segment" fails and the assertion below trips.
    const w = createWorld({ map: flatMap(24, 24), seed: 1, playerCount: 1 });
    const e = spawnAt(w, 2, 2);
    const startX = e.posX;
    const startY = e.posY;
    // Pre-align facing with the diagonal so the hull drives (does not spend the tick pivoting).
    e.facing = facingToward(LEPTONS_PER_CELL, LEPTONS_PER_CELL);
    expect(startMoveToCell(w, e, 8, 8)).toBe(true); // pure SE diagonal
    e.moveSpeed = 1; // the minimum reachable mover speed
    // A single tick must make forward progress toward the goal (strictly increasing on both axes,
    // since SE means +x and +y). Without the floor both stay pinned at the start.
    integrateMovement(w, e);
    expect(e.state).toBe(EntityState.Moving); // still en route, but...
    expect(e.posX).toBeGreaterThan(startX); // ...it moved this tick (not stalled)
    expect(e.posY).toBeGreaterThan(startY);

    // And it must eventually reach the goal, never livelocking in place.
    for (let t = 0; t < 20000 && e.state === EntityState.Moving; t++) integrateMovement(w, e);
    expect(e.state).toBe(EntityState.Idle);
    expect(e.cellX).toBe(8);
    expect(e.cellY).toBe(8);
  });
});

describe('movement: facing octants (facingToward, no atan2)', () => {
  it('points at the cardinal directions exactly', () => {
    expect(facingToward(0, -10)).toBe(FACING_N); // up = north
    expect(facingToward(10, 0)).toBe(FACING_E); // right = east
    expect(facingToward(0, 10)).toBe(FACING_S); // down = south
    expect(facingToward(-10, 0)).toBe(FACING_W); // left = west
  });

  it('points at the ordinal (diagonal) directions within half a sector', () => {
    // NE is 8192; a 45-degree vector (dx=+, dy=-) should be within ~1 sector (2048).
    expect(Math.abs(facingDelta(8192, facingToward(10, -10)))).toBeLessThanOrEqual(1024);
    // SE = 24576.
    expect(Math.abs(facingDelta(24576, facingToward(10, 10)))).toBeLessThanOrEqual(1024);
    // SW = 40960.
    expect(Math.abs(facingDelta(40960, facingToward(-10, 10)))).toBeLessThanOrEqual(1024);
    // NW = 57344.
    expect(Math.abs(facingDelta(57344, facingToward(-10, -10)))).toBeLessThanOrEqual(1024);
  });

  it('a zero vector returns the reference facing (north)', () => {
    expect(facingToward(0, 0)).toBe(FACING_N);
  });

  it('is monotonic sweeping a vector clockwise through the first octant', () => {
    // From due-N sweeping toward NE, the facing must strictly increase (clockwise).
    let prev = facingToward(0, -100);
    for (let dx = 10; dx <= 100; dx += 10) {
      const f = facingToward(dx, -100);
      expect(f).toBeGreaterThanOrEqual(prev);
      prev = f;
    }
  });

  it('the integrator turns the hull GRADUALLY toward the travel direction (turn-in-place)', () => {
    // A unit spawned facing north (0) ordered due SOUTH (a 180-degree reverse) must PIVOT in
    // place first — one integrate rotates the hull one step toward south WITHOUT the body
    // reaching south yet — then converge onto the travel facing within a bounded few ticks.
    const w = createWorld({ map: flatMap(16, 16), seed: 1, playerCount: 1 });
    const e = spawnAt(w, 5, 5);
    expect(e.facing).toBe(FACING_N);
    startMoveToCell(w, e, 5, 10); // due south
    integrateMovement(w, e);
    // After one tick the hull has rotated toward south but not snapped onto it (gradual turn).
    expect(e.facing).not.toBe(FACING_N); // it moved
    expect(e.facing).not.toBe(FACING_S); // but a 180 reverse is not instant
    // Within a bounded number of ticks the hull aligns with the travel direction (convergence).
    for (let t = 0; t < 6 && e.state === EntityState.Moving; t++) integrateMovement(w, e);
    expect(Math.abs(facingDelta(FACING_S, e.facing))).toBeLessThanOrEqual(1024);
  });
});

describe('movement: repath on a newly-blocked next cell', () => {
  it('repaths once when the next waypoint cell becomes a building mid-move', () => {
    const w = createWorld({ map: flatMap(12, 12), seed: 1, playerCount: 1 });
    const e = spawnAt(w, 0, 5);
    startMoveToCell(w, e, 8, 5); // straight east across row 5
    // Advance a couple ticks so it is partway.
    integrateMovement(w, e);
    integrateMovement(w, e);
    // Now drop a building wall in front of it (block the whole column x=4) so its next cell
    // becomes blocked and it must reroute around (there is open space above/below).
    for (let y = 3; y <= 7; y++) w.game.global.occupancy[y * w.width + 4] = 1;
    // Continue integrating; it must still reach the goal by rerouting (row 5 col 4 blocked,
    // but the wall only spans y=3..7 so it routes around via y=2 or y=8).
    for (let t = 0; t < 800 && e.state === EntityState.Moving; t++) integrateMovement(w, e);
    expect(e.state).toBe(EntityState.Idle);
    expect(e.cellX).toBe(8);
    expect(e.cellY).toBe(5);
    // It must never have stood on a blocked cell.
    // (End state check: final cell is the goal, and goal is clear.)
    expect(w.game.global.occupancy[5 * w.width + 8]).toBe(0);
  });

  // cycle-7 FIX 2 regression: a PLAIN move whose FINAL goal cell gains a building AFTER planning
  // must NOT A*-path onto the footprint and rest there. The mid-path repath used to infer
  // allowOccupiedGoal purely from geometry (goal now occupied => allow), so the unit parked on the
  // building. A plain move carries pathDockGoal=false, so the repath diverts to a free adjacent cell.
  it('a building placed on a PLAIN move goal mid-path => unit stops on a FREE adjacent cell, never the footprint', () => {
    const w = createWorld({ map: flatMap(16, 16), seed: 1, playerCount: 1 });
    const e = spawnAt(w, 4, 5);
    startMoveToCell(w, e, 12, 5); // plain move east to (12,5)
    integrateMovement(w, e);
    integrateMovement(w, e);
    // A building appears ON the goal cell (and the whole 2x2 around it) after planning.
    for (const [x, y] of [[12, 5], [13, 5], [12, 6], [13, 6]] as [number, number][]) {
      w.game.global.occupancy[y * w.width + x] = 1;
    }
    for (let t = 0; t < 2000 && e.state === EntityState.Moving; t++) integrateMovement(w, e);
    expect(e.state).toBe(EntityState.Idle);
    // MUST NOT rest on the occupied footprint.
    expect(w.game.global.occupancy[e.cellY * w.width + e.cellX]).toBe(0);
  });

  it('stops (Idle) deterministically when a repath finds no route', () => {
    const w = createWorld({ map: flatMap(6, 6), seed: 1, playerCount: 1 });
    const e = spawnAt(w, 0, 0);
    startMoveToCell(w, e, 3, 0);
    integrateMovement(w, e); // moving east
    // Seal the goal off entirely after planning: box (3,0).
    for (const [x, y] of [[2, 0], [2, 1], [3, 1], [4, 1], [4, 0]] as [number, number][]) {
      w.game.global.occupancy[y * w.width + x] = 1;
    }
    // Keep integrating; once the next cell is blocked it repaths, fails, and stops.
    for (let t = 0; t < 50 && e.state === EntityState.Moving; t++) integrateMovement(w, e);
    expect(e.state).toBe(EntityState.Idle);
  });
});

describe('movement: simultaneous group move to one cell settles (livelock regression)', () => {
  // Spawn a unit already registered in the unit-occupancy grid (as a real order-applied unit
  // is) so cellHasUnit() sees it — the arrival diversion keys off that grid.
  function spawnRegistered(world: World, cx: number, cy: number): Entity {
    const e = spawnAt(world, cx, cy);
    addUnitCell(world, cx, cy);
    return e;
  }

  // Drive the movement system the way world/systems does: every Moving entity integrated
  // once per tick in ascending id (insertion) order. Returns the tick at which all settled,
  // or -1 if still moving after `maxTicks`.
  function runUntilSettled(world: World, units: Entity[], maxTicks: number): number {
    for (let t = 0; t < maxTicks; t++) {
      for (const e of units) integrateMovement(world, e);
      if (units.every((e) => e.state === EntityState.Idle)) return t;
    }
    return -1;
  }

  it('4 units ordered to the same cell all settle within bounded ticks on distinct cells', () => {
    const w = createWorld({ map: flatMap(24, 24), seed: 1, playerCount: 1 });
    // Four units spread out; all ordered to converge on the SAME free cell (8,8).
    const units = [
      spawnRegistered(w, 2, 2),
      spawnRegistered(w, 14, 2),
      spawnRegistered(w, 2, 14),
      spawnRegistered(w, 14, 14),
    ];
    for (const e of units) startMoveToCell(w, e, 8, 8);

    const settledAt = runUntilSettled(w, units, 600);
    expect(settledAt).toBeGreaterThanOrEqual(0); // all Idle, no livelock

    // Every unit is Idle and no two occupy the same cell (they spread across the ring).
    for (const e of units) expect(e.state).toBe(EntityState.Idle);
    const cells = units.map((e) => `${e.cellX},${e.cellY}`);
    expect(new Set(cells).size).toBe(units.length);
    // One of them may hold the exact goal; the rest are on nearby ring cells.
    const near = units.every((e) => Math.abs(e.cellX - 8) <= 8 && Math.abs(e.cellY - 8) <= 8);
    expect(near).toBe(true);
  });

  it('does NOT divert onto a cell whose occupant is already vacating (mid-move) — swap fix', () => {
    // Fix 2: plan-time diversion must key off the occupant's STATE, not mere occupancy. A unit
    // ordered to a cell whose resting occupant is already MOVING (vacating this tick) heads for
    // the TRUE goal, not a scattered ring cell. Revert the fix (divert on any occupant) and the
    // mover diverts away from (6,6), failing the exact-goal assertion below.
    const w = createWorld({ map: flatMap(16, 16), seed: 3, playerCount: 1 });
    const stayer = spawnRegistered(w, 6, 6); // occupies the goal cell
    const mover = spawnRegistered(w, 2, 6);
    // The occupant is ordered away FIRST, so by the time `mover` is planned the occupant is
    // Moving (vacating). The mover must then plan straight to (6,6), not divert off it.
    expect(startMoveToCell(w, stayer, 10, 6)).toBe(true);
    expect(stayer.state).toBe(EntityState.Moving);
    expect(startMoveToCell(w, mover, 6, 6)).toBe(true);
    // The mover's final planned waypoint is the true goal cell (6,6) — no plan-time scatter.
    const lastPacked = mover.path[mover.path.length - 1]!;
    const gx = lastPacked % w.width;
    const gy = (lastPacked - gx) / w.width;
    expect({ x: gx, y: gy }).toEqual({ x: 6, y: 6 });
  });

  it('2 units ordered to the same cell both settle (no infinite oscillation)', () => {
    const w = createWorld({ map: flatMap(16, 16), seed: 7, playerCount: 1 });
    const a = spawnRegistered(w, 1, 1);
    const b = spawnRegistered(w, 12, 12);
    startMoveToCell(w, a, 6, 6);
    startMoveToCell(w, b, 6, 6);

    const settledAt = runUntilSettled(w, [a, b], 500);
    expect(settledAt).toBeGreaterThanOrEqual(0);
    expect(a.state).toBe(EntityState.Idle);
    expect(b.state).toBe(EntityState.Idle);
    expect(`${a.cellX},${a.cellY}`).not.toBe(`${b.cellX},${b.cellY}`);
  });

  it('two adjacent units ordered to SWAP cells both settle (no mutual-swap ping-pong)', () => {
    // Regression: A ordered onto B's cell and B onto A's cell (a swap). The arrival-diversion (id-
    // seeded ring spread + stop-on-shared-cell fallback) must converge — both go Idle on distinct
    // cells rather than alternately diverting onto each other's just-vacated cell forever.
    const w = createWorld({ map: flatMap(16, 16), seed: 5, playerCount: 1 });
    const a = spawnRegistered(w, 5, 5);
    const b = spawnRegistered(w, 6, 5); // directly east of a
    startMoveToCell(w, a, 6, 5); // A -> B's cell
    startMoveToCell(w, b, 5, 5); // B -> A's cell (a swap)

    const settledAt = runUntilSettled(w, [a, b], 2000);
    expect(settledAt, 'the swap must converge, not ping-pong forever').toBeGreaterThanOrEqual(0);
    expect(a.state).toBe(EntityState.Idle);
    expect(b.state).toBe(EntityState.Idle);
    expect(`${a.cellX},${a.cellY}`).not.toBe(`${b.cellX},${b.cellY}`);
  });

  it('SOAK: 20 units funneled through a 1-cell choke all reach Idle within 2000 ticks', () => {
    // A vertical wall spanning the map with a single 1-cell gap (the choke). Twenty units on the
    // west side are all ordered to a cell on the east side, so they must serialize through the gap
    // and contend heavily for cells on the far side — the worst case for arrival-diversion churn.
    // The id-priority yield must drain them ALL to Idle (bounded), proving no livelock.
    const W = 40, H = 40;
    const w = createWorld({ map: flatMap(W, H), seed: 11, playerCount: 1 });
    const wallX = 20;
    const gapY = 20;
    for (let y = 0; y < H; y++) {
      if (y === gapY) continue; // the single-cell choke
      w.game.global.occupancy[y * W + wallX] = 0xffff; // an impassable building-occupied wall cell
    }
    // Twenty units in a 4x5 block on the west side.
    const units: Entity[] = [];
    let n = 0;
    for (let gy = 0; gy < 5 && n < 20; gy++) {
      for (let gx = 0; gx < 4 && n < 20; gx++, n++) {
        units.push(spawnRegistered(w, 2 + gx, 8 + gy));
      }
    }
    // Order every unit to the SAME east-side cell so they pile up past the choke.
    for (const e of units) startMoveToCell(w, e, 30, 20);

    const settledAt = runUntilSettled(w, units, 2000);
    // PRIMARY GUARANTEE: every unit reaches Idle within 2000 ticks — no livelock. The heavy
    // arrival contention past the choke is drained by the id-seeded ring spread + stop-on-shared-
    // cell fallback; if that ever regresses into a ping-pong, runUntilSettled returns -1 and fails.
    expect(settledAt, 'all 20 units settled through the choke within 2000 ticks').toBeGreaterThanOrEqual(0);
    for (const e of units) expect(e.state).toBe(EntityState.Idle);
    // Every unit crossed the choke to the EAST side of the wall (x > wallX).
    for (const e of units) expect(e.cellX).toBeGreaterThan(wallX);
    // They spread across mostly-distinct cells. Co-occupation is a documented bounded fallback
    // (units may share a cell rather than deadlock), so we allow a small overlap but assert the
    // group did NOT collapse onto a handful of cells — the spread is real.
    const cells = new Set(units.map((e) => `${e.cellX},${e.cellY}`));
    expect(cells.size, 'units spread across the far side, not piled up').toBeGreaterThanOrEqual(units.length - 3);
  });

  // MUTATION-QUALITY SOAK (P1 livelock breaker, movement.ts MAX_ARRIVAL_DIVERSIONS).
  // Twenty units funneled through a 1-wide choke to a SINGLE destination across TEN distinct
  // seeded geometries (varying wall column, gap row, and the west-side unit block origin) must
  // ALL reach Idle within 3000 ticks. Without the consecutive-diversion cap (the `arrivalDiversions
  // < MAX_ARRIVAL_DIVERSIONS` terminator) several geometries leave 2+ units ping-ponging forever
  // (probe-verified: deleting the guard livelocks 4/10 of these seeds, e.g. geom 9 -> 2 units
  // Moving at t=3000). Deterministic (no rng in movement); the loop is the mutation sentinel.
  it('SOAK x10: 20 units / 1-wide choke / 10 geometries all reach Idle within 3000 ticks', () => {
    for (let gi = 0; gi < 10; gi++) {
      const W = 40, H = 40;
      const w = createWorld({ map: flatMap(W, H), seed: 11 + gi * 7, playerCount: 1 });
      const wallX = 18 + (gi % 5);
      const gapY = 8 + gi * 3;
      for (let y = 0; y < H; y++) {
        if (y === gapY) continue; // the single-cell choke
        w.game.global.occupancy[y * W + wallX] = 0xffff; // impassable wall cell
      }
      const bx = 2 + (gi % 3), by = 6 + (gi % 7);
      const units: Entity[] = [];
      let n = 0;
      for (let gy = 0; gy < 5 && n < 20; gy++) {
        for (let gx = 0; gx < 4 && n < 20; gx++, n++) units.push(spawnRegistered(w, bx + gx, by + gy));
      }
      const destX = wallX + 8, destY = gapY;
      for (const e of units) startMoveToCell(w, e, destX, destY);

      const settledAt = runUntilSettled(w, units, 3000);
      const moving = units.filter((e) => e.state !== EntityState.Idle).length;
      expect(
        settledAt,
        `geometry ${gi} (wallX=${wallX} gapY=${gapY}) livelocked: ${moving} units still Moving at t=3000`,
      ).toBeGreaterThanOrEqual(0);
    }
  });

  // MUTATION-QUALITY SOAK (P1 open-ground stacking, movement.ts arrival-diversion cap terminator).
  // On PLAIN OPEN GROUND (no choke) N units ordered to ONE cell must ALL settle Idle AND end on
  // DISTINCT resting cells: never two Idle units on one cell. The old cap terminator fell straight
  // through to stopMoving when the cap fired, so it accepted the CURRENT cell even when SHARED —
  // probe-verified: 50 tanks -> one cell left 27 units stacked across 9 cells; 12 -> 2 stacked.
  // The fix does ONE final diversion to a free ring cell when the cap fires on a shared cell, then
  // hard-stops. Revert it (accept shared on cap) and the distinct-cell assertion fails for 12/30/50.
  // Deterministic (no rng in movement).
  // MUTATION-QUALITY REGRESSION (P0 wall teleport, movement.ts PHASE-2 arrival snap-settle).
  // A full-height impassable wall at x=15 with NO gap; 20 units west of it all ordered to
  // (14,15), the cell hugging the wall. Ring 1 around the arrival cell fills up, so the free-
  // cell ring scan reaches ring 2 — which contains cells on the FAR side of the wall (x=16).
  // The old PHASE-2 snap accepted ANY free ring cell and SET the unit's cell directly (no path
  // or adjacency check), TELEPORTING a unit through the wall (probe-verified: unit settled Idle
  // at (16,16)). The fix restricts the snap to an ADJACENT free cell (a genuine A*-legal step,
  // no corner cutting) with the A*-verified path-diversion as fallback — restore the any-ring
  // snap (firstFreeRingCellFrom in phase 2) and this test fails. Both wall flavors are covered:
  // Terrain.Blocked cells and building-occupancy cells. Deterministic (no rng in movement).
  it('REGRESSION: 20 units piled against a 1-cell wall never snap-teleport across it', () => {
    for (const flavor of ['terrain', 'building'] as const) {
      const W = 32, H = 32;
      const map = flatMap(W, H);
      const wallX = 15;
      if (flavor === 'terrain') {
        for (let y = 0; y < H; y++) map.cells[y * W + wallX] = Terrain.Blocked;
      }
      const w = createWorld({ map, seed: 5, playerCount: 1 });
      if (flavor === 'building') {
        for (let y = 0; y < H; y++) w.game.global.occupancy[y * W + wallX] = 0xffff;
      }
      // Twenty units in a block west of the wall, all ordered to the cell hugging it.
      const units: Entity[] = [];
      let n = 0;
      for (let gy = 0; gy < 5 && n < 20; gy++) {
        for (let gx = 0; gx < 4 && n < 20; gx++, n++) units.push(spawnRegistered(w, 3 + gx * 2, 8 + gy * 2));
      }
      for (const e of units) startMoveToCell(w, e, 14, 15);

      // Assert EVERY tick, not just the end state: a transient teleport that wanders back
      // would still be a wall crossing.
      for (let t = 0; t < 3000; t++) {
        for (const e of units) integrateMovement(w, e);
        for (const e of units) {
          expect(e.cellX, `${flavor} wall: unit ${e.id} crossed to (${e.cellX},${e.cellY}) at tick ${t}`).toBeLessThan(wallX);
        }
        if (units.every((e) => e.state === EntityState.Idle)) break;
      }
      // And the group still settles (the adjacent-only snap must not reintroduce a livelock).
      for (const e of units) expect(e.state, `${flavor} wall: unit ${e.id} settled`).toBe(EntityState.Idle);
    }
  });

  it('SOAK: 12/30/50 units to ONE open-ground cell settle on DISTINCT cells (no stacking)', () => {
    for (const count of [12, 30, 50]) {
      const W = 64, H = 64;
      const w = createWorld({ map: flatMap(W, H), seed: 1, playerCount: 1 });
      const units: Entity[] = [];
      // Spread the units in a loose block far from the target so they genuinely converge.
      let n = 0;
      const side = Math.ceil(Math.sqrt(count));
      for (let gy = 0; gy < side && n < count; gy++) {
        for (let gx = 0; gx < side && n < count; gx++, n++) {
          units.push(spawnRegistered(w, 4 + gx * 2, 4 + gy * 2));
        }
      }
      const destX = 40, destY = 40; // a single free open-ground cell
      for (const e of units) startMoveToCell(w, e, destX, destY);

      const settledAt = runUntilSettled(w, units, 3000);
      expect(settledAt, `${count} units to one cell must all settle Idle`).toBeGreaterThanOrEqual(0);
      for (const e of units) expect(e.state).toBe(EntityState.Idle);
      // The core guarantee: NO two Idle units rest on the same cell on open ground.
      const cells = units.map((e) => `${e.cellX},${e.cellY}`);
      expect(new Set(cells).size, `${count} units must occupy ${count} distinct cells`).toBe(count);
    }
  });
});
