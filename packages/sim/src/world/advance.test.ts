import { describe, it, expect } from 'vitest';
import { World, createWorld, Terrain, EntityState, type SimMapData, type Entity } from './world.js';
import { advance } from './advance.js';
import { hashWorld } from './hashWorld.js';
import { OrderKind, withOrderIndices, type Order, type OrderDraft } from '../orders/orders.js';
import { LEPTONS_PER_CELL, facingToward } from './coords.js';
import { unitCountAt, cellHasUnit } from './unitGrid.js';

function flatMap(width: number, height: number): SimMapData {
  return { width, height, cells: new Uint8Array(width * height).fill(Terrain.Clear) };
}

function freshWorld(): World {
  return createWorld({ map: flatMap(16, 16), seed: 12345, playerCount: 2, startingCredits: 1000 });
}

function onlyEntity(w: World): Entity {
  const list = [...w.entities.valuesInOrder()];
  expect(list).toHaveLength(1);
  return list[0]!;
}

describe('advance: SpawnEntity', () => {
  it('spawns an entity centered in its cell with interned type', () => {
    const w = freshWorld();
    advance(
      w,
      withOrderIndices([
        { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'GGI', cellX: 2, cellY: 3, facing: 0, hp: 100 },
      ]),
    );
    const e = onlyEntity(w);
    expect(e.id).toBe(0);
    expect(e.owner).toBe(0);
    expect(e.cellX).toBe(2);
    expect(e.cellY).toBe(3);
    expect(e.posX).toBe(2 * LEPTONS_PER_CELL + 128);
    expect(e.posY).toBe(3 * LEPTONS_PER_CELL + 128);
    expect(e.hp).toBe(100);
    expect(e.state).toBe(EntityState.Idle);
    expect(w.types.nameOf(e.typeId)).toBe('GGI');
    expect(w.tick).toBe(1);
  });

  it('rejects spawn out of bounds and records a deterministic event', () => {
    const w = freshWorld();
    advance(
      w,
      withOrderIndices([
        { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'GGI', cellX: 99, cellY: 0, facing: 0, hp: 100 },
      ]),
    );
    expect(w.entities.size).toBe(0);
    expect(w.events).toHaveLength(1);
    expect(w.events[0]!.kind).toBe('reject:spawn');
    expect(w.events[0]!.tick).toBe(0);
  });

  it('rejects spawn for an invalid player', () => {
    const w = freshWorld();
    advance(
      w,
      withOrderIndices([
        { kind: OrderKind.SpawnEntity, playerIndex: 9, typeName: 'GGI', cellX: 0, cellY: 0, facing: 0, hp: 1 },
      ]),
    );
    expect(w.entities.size).toBe(0);
    expect(w.events[0]!.kind).toBe('reject:spawn');
  });
});

describe('advance: SetCredits', () => {
  it('sets credits for a valid player and rejects invalid ones', () => {
    const w = freshWorld();
    advance(
      w,
      withOrderIndices([
        { kind: OrderKind.SetCredits, playerIndex: 1, credits: 7777 },
        { kind: OrderKind.SetCredits, playerIndex: 5, credits: 1 },
      ]),
    );
    expect(w.player(1)!.credits).toBe(7777);
    expect(w.events.some((e) => e.kind === 'reject:setCredits')).toBe(true);
  });
});

describe('advance: duplicate (playerIndex, orderIndex) guard (cycle-4 P2-8)', () => {
  // Hand-built colliding orders (same key), applied in BOTH arrival orders. Without the guard a
  // stable sort keeps them in arrival order and applies both -> the two runs diverge. With the guard
  // both colliders are dropped, so the two runs produce IDENTICAL hashes regardless of arrival order.
  const A: Order = { kind: OrderKind.SetCredits, playerIndex: 0, orderIndex: 0, credits: 111 };
  const B: Order = { kind: OrderKind.SetCredits, playerIndex: 0, orderIndex: 0, credits: 999 };

  it('drops the WHOLE collision group -> identical hashes for either arrival order', () => {
    const w1 = freshWorld();
    advance(w1, [A, B]);
    const w2 = freshWorld();
    advance(w2, [B, A]);
    expect(hashWorld(w1)).toBe(hashWorld(w2));
    // Neither colliding SetCredits took effect: credits stay at the starting 1000.
    expect(w1.player(0)!.credits).toBe(1000);
    expect(w2.player(0)!.credits).toBe(1000);
    // Each dropped order is surfaced as a reject event (observability channel).
    expect(w1.events.filter((e) => e.kind === 'reject:duplicate-order')).toHaveLength(2);
  });

  it('a non-colliding order in the SAME batch still applies', () => {
    const w = freshWorld();
    // A,B collide (dropped); C has a unique key and must apply.
    const C: Order = { kind: OrderKind.SetCredits, playerIndex: 1, orderIndex: 0, credits: 4242 };
    advance(w, [A, B, C]);
    expect(w.player(0)!.credits).toBe(1000); // colliders dropped
    expect(w.player(1)!.credits).toBe(4242); // unique-key order applied
  });
});

describe('advance: MoveEntity path-following movement', () => {
  // EMPTY rules -> HTNK has no Speed, so it moves at DEFAULT_LEPTONS_PER_TICK (15) per tick.
  // Movement is now GRID-FOLLOWING: the unit arrives at the CENTER of the goal cell (the
  // cell containing the lepton target), not at an arbitrary sub-cell lepton — a documented
  // Stage-1 semantic change from the old teleport-step which aimed at the raw lepton.
  const SPEED = 15;

  function spawnAndMove(targetCell: [number, number], ticks: number): World {
    const w = freshWorld();
    advance(
      w,
      withOrderIndices([
        { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'HTNK', cellX: 0, cellY: 0, facing: 0, hp: 100 },
      ]),
    );
    const id = onlyEntity(w).id;
    // Pre-orient the hull toward the travel direction so the per-tick hull rotation (turn-in-
    // place, path/movement.ts) adds no pivot ticks before forward motion — these tests pin the
    // straight-line stepping cadence, not the turn behaviour (movement.test.ts covers that).
    {
      const e0 = onlyEntity(w);
      e0.facing = facingToward(
        targetCell[0] * LEPTONS_PER_CELL + 128 - e0.posX,
        targetCell[1] * LEPTONS_PER_CELL + 128 - e0.posY,
      );
    }
    // Target the CENTER of the goal cell. The path persists on the entity across ticks.
    advance(
      w,
      withOrderIndices([
        {
          kind: OrderKind.MoveEntity,
          playerIndex: 0,
          entityId: id,
          targetX: targetCell[0] * LEPTONS_PER_CELL + 128,
          targetY: targetCell[1] * LEPTONS_PER_CELL + 128,
        },
      ]),
    );
    for (let t = 1; t < ticks; t++) {
      advance(w, []);
    }
    return w;
  }

  it('follows a straight path and snaps exactly onto the goal cell center, becoming Idle', () => {
    // Start cell (0,0) center (128,128). Goal cell (0,5) center (128, 5*256+128 = 1408).
    // Distance 1280 leptons; at 15/tick that is 86 ticks (last step snaps). Run plenty.
    const w = spawnAndMove([0, 5], 200);
    const e = onlyEntity(w);
    expect(e.posX).toBe(128);
    expect(e.posY).toBe(5 * LEPTONS_PER_CELL + 128);
    expect(e.cellX).toBe(0);
    expect(e.cellY).toBe(5);
    expect(e.state).toBe(EntityState.Idle);
    expect(e.hasTarget).toBe(false);
    expect(e.moveSpeed).toBe(0);
    expect(e.path).toEqual([]);
  });

  it('never overshoots on a diagonal path (arrives exactly at the goal cell center)', () => {
    // Diagonal to cell (5,5); grid path is the diagonal cell sequence, arrival snaps exact.
    const w = spawnAndMove([5, 5], 400);
    const e = onlyEntity(w);
    expect(e.posX).toBe(5 * LEPTONS_PER_CELL + 128);
    expect(e.posY).toBe(5 * LEPTONS_PER_CELL + 128);
    expect(e.state).toBe(EntityState.Idle);
  });

  it('moves at the def-derived default speed on the move-order tick', () => {
    // The advance that carries the MoveEntity order integrates ONE step in the same tick's
    // Phase B, so a single move-order tick advances exactly SPEED leptons along the +Y path.
    const w = spawnAndMove([0, 5], 1); // only the move-order advance, no extra loop iterations
    const e = onlyEntity(w);
    expect(e.posY).toBe(128 + SPEED);
    expect(e.state).toBe(EntityState.Moving);
  });

  it('rejects moving an entity not owned by the player', () => {
    const w = freshWorld();
    advance(
      w,
      withOrderIndices([
        { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'HTNK', cellX: 0, cellY: 0, facing: 0, hp: 1 },
      ]),
    );
    const id = onlyEntity(w).id;
    advance(
      w,
      withOrderIndices([
        { kind: OrderKind.MoveEntity, playerIndex: 1, entityId: id, targetX: 500, targetY: 500 },
      ]),
    );
    expect(w.events.some((e) => e.kind === 'reject:move')).toBe(true);
    expect(onlyEntity(w).state).toBe(EntityState.Idle);
  });

  it('rejects moving a nonexistent entity', () => {
    const w = freshWorld();
    advance(
      w,
      withOrderIndices([
        { kind: OrderKind.MoveEntity, playerIndex: 0, entityId: 999, targetX: 1, targetY: 1 },
      ]),
    );
    expect(w.events[0]!.kind).toBe('reject:move');
  });

  it('retargets a blocked destination to the nearest reachable cell (ring scan) instead of rejecting', () => {
    // Target cell (5,5) is a building; the unit should path to a free cell ringing it.
    const w = freshWorld();
    advance(
      w,
      withOrderIndices([
        { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'HTNK', cellX: 0, cellY: 0, facing: 0, hp: 100 },
      ]),
    );
    const id = onlyEntity(w).id;
    w.game.global.occupancy[5 * w.width + 5] = 1; // building on the goal cell
    advance(
      w,
      withOrderIndices([
        { kind: OrderKind.MoveEntity, playerIndex: 0, entityId: id, targetX: 5 * LEPTONS_PER_CELL + 128, targetY: 5 * LEPTONS_PER_CELL + 128 },
      ]),
    );
    // Not rejected: the unit is Moving toward a ring cell adjacent to the blocked goal.
    expect(w.events.some((e) => e.kind === 'reject:move')).toBe(false);
    expect(onlyEntity(w).state).toBe(EntityState.Moving);
  });

  it('rejects a move to a destination cut off from the unit (no reachable route at all)', () => {
    // Split a 7x7 map with a full vertical wall at x=3; the unit is on the left, the goal on
    // the right AND the goal cell itself blocked, so neither the goal nor any ring cell around
    // it is reachable from the left side -> deterministic rejection.
    const W = 7;
    const cells = new Uint8Array(W * W).fill(Terrain.Clear);
    for (let y = 0; y < W; y++) cells[y * W + 3] = Terrain.Blocked; // full wall column x=3
    const w = createWorld({ map: { width: W, height: W, cells }, seed: 1, playerCount: 1 });
    advance(
      w,
      withOrderIndices([
        { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'HTNK', cellX: 0, cellY: 0, facing: 0, hp: 100 },
      ]),
    );
    const id = onlyEntity(w).id;
    w.game.global.occupancy[5 * W + 5] = 1; // block the goal cell too, on the far side
    advance(
      w,
      withOrderIndices([
        { kind: OrderKind.MoveEntity, playerIndex: 0, entityId: id, targetX: 5 * LEPTONS_PER_CELL + 128, targetY: 5 * LEPTONS_PER_CELL + 128 },
      ]),
    );
    expect(w.events.some((e) => e.kind === 'reject:move')).toBe(true);
    expect(onlyEntity(w).state).toBe(EntityState.Idle);
  });
});

describe('advance: order-sequence determinism', () => {
  it('shuffled input orders produce the identical world hash', () => {
    const base: OrderDraft[] = [
      { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'GGI', cellX: 1, cellY: 1, facing: 0, hp: 50 },
      { kind: OrderKind.SpawnEntity, playerIndex: 1, typeName: 'E1', cellX: 2, cellY: 2, facing: 100, hp: 60 },
      { kind: OrderKind.SetCredits, playerIndex: 0, credits: 3000 },
      { kind: OrderKind.SetCredits, playerIndex: 1, credits: 4000 },
    ];

    const runWith = (arrangement: Order[]): number => {
      const w = freshWorld();
      advance(w, arrangement);
      return hashWorld(w);
    };

    const indexed = withOrderIndices(base);
    const forward = runWith([...indexed]);
    const reversed = runWith([...indexed].reverse());
    const rotated = runWith([indexed[2]!, indexed[3]!, indexed[0]!, indexed[1]!]);
    expect(reversed).toBe(forward);
    expect(rotated).toBe(forward);
  });
});

describe('advance: unit collision (Stage 1 soft collision + cell reservation)', () => {
  /** Spawn a mobile unit and return it (EMPTY rules => every entity is a non-building unit). */
  function spawnUnit(w: World, player: number, cx: number, cy: number): Entity {
    advance(w, withOrderIndices([
      { kind: OrderKind.SpawnEntity, playerIndex: player, typeName: 'GGI', cellX: cx, cellY: cy, facing: 0, hp: 100 },
    ]));
    let last: Entity | undefined;
    for (const e of w.entities.valuesInOrder()) last = e;
    return last!;
  }

  it('a spawned unit reserves exactly its cell in the unit-occupancy grid', () => {
    const w = freshWorld();
    const e = spawnUnit(w, 0, 4, 4);
    expect(cellHasUnit(w, 4, 4)).toBe(true);
    expect(unitCountAt(w, 4, 4)).toBe(1);
    expect(cellHasUnit(w, 5, 4)).toBe(false); // neighbor free
    expect(e.cellX).toBe(4);
  });

  it('the reservation follows the unit as it moves (old cell frees, new cell fills)', () => {
    const w = freshWorld();
    const e = spawnUnit(w, 0, 2, 2);
    advance(w, withOrderIndices([
      { kind: OrderKind.MoveEntity, playerIndex: 0, entityId: e.id, targetX: 8 * LEPTONS_PER_CELL + 128, targetY: 2 * LEPTONS_PER_CELL + 128 },
    ]));
    for (let t = 0; t < 200 && w.entities.get(e.id)!.state === EntityState.Moving; t++) advance(w, []);
    const moved = w.entities.get(e.id)!;
    expect(moved.cellX).toBe(8);
    expect(moved.cellY).toBe(2);
    // Exactly one cell (its current one) is reserved; the start cell was vacated.
    expect(cellHasUnit(w, 8, 2)).toBe(true);
    expect(cellHasUnit(w, 2, 2)).toBe(false);
    let total = 0;
    for (let i = 0; i < w.game.global.unitOccupancy.length; i++) total += w.game.global.unitOccupancy[i]!;
    expect(total).toBe(1); // one unit => one reservation
  });

  it('a move to an OCCUPIED destination diverts to a nearby free cell (no stacking)', () => {
    const w = freshWorld();
    const resident = spawnUnit(w, 0, 8, 8); // sits on (8,8)
    const mover = spawnUnit(w, 0, 2, 8);
    advance(w, withOrderIndices([
      { kind: OrderKind.MoveEntity, playerIndex: 0, entityId: mover.id, targetX: 8 * LEPTONS_PER_CELL + 128, targetY: 8 * LEPTONS_PER_CELL + 128 },
    ]));
    for (let t = 0; t < 300 && w.entities.get(mover.id)!.state === EntityState.Moving; t++) advance(w, []);
    const m = w.entities.get(mover.id)!;
    // The mover did NOT end on the resident's cell — it diverted to an adjacent free cell.
    expect(m.cellX === 8 && m.cellY === 8).toBe(false);
    expect(resident.cellX).toBe(8);
    expect(resident.cellY).toBe(8);
    // Both units rest on distinct cells (no stacking).
    expect(w.entities.get(resident.id)!.cellX !== m.cellX || w.entities.get(resident.id)!.cellY !== m.cellY).toBe(true);
  });

  it('units may pass THROUGH each other en route (soft collision — only the goal is blocked)', () => {
    const w = freshWorld();
    const blocker = spawnUnit(w, 0, 5, 8); // stands mid-path between mover and its goal
    const mover = spawnUnit(w, 0, 2, 8);
    advance(w, withOrderIndices([
      { kind: OrderKind.MoveEntity, playerIndex: 0, entityId: mover.id, targetX: 9 * LEPTONS_PER_CELL + 128, targetY: 8 * LEPTONS_PER_CELL + 128 },
    ]));
    for (let t = 0; t < 300 && w.entities.get(mover.id)!.state === EntityState.Moving; t++) advance(w, []);
    const m = w.entities.get(mover.id)!;
    // The goal (9,8) is FREE, so the mover reaches it despite the blocker on (5,8) mid-route
    // (soft collision lets it transit the blocker's cell).
    expect(m.cellX).toBe(9);
    expect(m.cellY).toBe(8);
    expect(blocker.cellX).toBe(5); // blocker undisturbed
  });

  it('is deterministic: two collision runs from the same seed hash identically', () => {
    const run = (): number => {
      const w = freshWorld();
      const a = spawnUnit(w, 0, 8, 8);
      const b = spawnUnit(w, 0, 2, 8);
      const c = spawnUnit(w, 1, 3, 2);
      advance(w, withOrderIndices([
        { kind: OrderKind.MoveEntity, playerIndex: 0, entityId: b.id, targetX: 8 * LEPTONS_PER_CELL + 128, targetY: 8 * LEPTONS_PER_CELL + 128 },
        { kind: OrderKind.MoveEntity, playerIndex: 1, entityId: c.id, targetX: 8 * LEPTONS_PER_CELL + 128, targetY: 8 * LEPTONS_PER_CELL + 128 },
      ]));
      for (let t = 0; t < 120; t++) advance(w, []);
      void a;
      return hashWorld(w);
    };
    expect(run()).toBe(run());
  });
});
