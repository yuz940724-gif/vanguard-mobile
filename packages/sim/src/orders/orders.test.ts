import { describe, it, expect } from 'vitest';
import { OrderKind, compareOrders, sortOrders, dropDuplicateOrderKeys, withOrderIndices, type Order } from './orders.js';

describe('order sorting determinism', () => {
  const orders: Order[] = [
    { kind: OrderKind.Noop, playerIndex: 1, orderIndex: 0 },
    { kind: OrderKind.SetCredits, playerIndex: 0, orderIndex: 1, credits: 500 },
    { kind: OrderKind.Noop, playerIndex: 0, orderIndex: 0 },
    { kind: OrderKind.Noop, playerIndex: 1, orderIndex: 1 },
  ];

  it('compareOrders sorts by (playerIndex, orderIndex)', () => {
    const sorted = sortOrders(orders);
    expect(sorted.map((o) => [o.playerIndex, o.orderIndex])).toEqual([
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ]);
  });

  it('any input arrangement yields the identical sorted result', () => {
    const shuffles: Order[][] = [
      [orders[0]!, orders[1]!, orders[2]!, orders[3]!],
      [orders[3]!, orders[2]!, orders[1]!, orders[0]!],
      [orders[2]!, orders[0]!, orders[3]!, orders[1]!],
      [orders[1]!, orders[3]!, orders[0]!, orders[2]!],
    ];
    const canonical = JSON.stringify(sortOrders(shuffles[0]!));
    for (const s of shuffles) {
      expect(JSON.stringify(sortOrders(s))).toBe(canonical);
    }
  });

  it('does not mutate the input array', () => {
    const input = [...orders];
    const snapshot = JSON.stringify(input);
    sortOrders(input);
    expect(JSON.stringify(input)).toBe(snapshot);
  });

  it('compareOrders is a total order (transitive/antisymmetric on samples)', () => {
    for (const a of orders) {
      for (const b of orders) {
        // Antisymmetry: sign(cmp(a,b)) === -sign(cmp(b,a)). Use || 0 to fold -0.
        expect(Math.sign(compareOrders(a, b)) || 0).toBe(-Math.sign(compareOrders(b, a)) || 0);
      }
    }
  });
});

describe('dropDuplicateOrderKeys (cycle-4 P2-8 duplicate-key guard)', () => {
  it('drops ALL members of a (playerIndex, orderIndex) collision group, keeps unique keys', () => {
    const colA: Order = { kind: OrderKind.SetCredits, playerIndex: 0, orderIndex: 0, credits: 111 };
    const colB: Order = { kind: OrderKind.SetCredits, playerIndex: 0, orderIndex: 0, credits: 999 };
    const unique: Order = { kind: OrderKind.Noop, playerIndex: 0, orderIndex: 1 };
    const other: Order = { kind: OrderKind.Noop, playerIndex: 1, orderIndex: 0 };
    const dropped: Order[] = [];
    const kept = dropDuplicateOrderKeys(sortOrders([colA, colB, unique, other]), (o) => dropped.push(o));
    // Both colliding orders gone; the two unique-key orders remain.
    expect(kept.map((o) => [o.playerIndex, o.orderIndex])).toEqual([[0, 1], [1, 0]]);
    expect(dropped).toHaveLength(2); // both colliders reported
  });

  it('is order-independent: either arrival order of a collision yields the SAME survivor set', () => {
    const a: Order = { kind: OrderKind.SetCredits, playerIndex: 0, orderIndex: 0, credits: 1 };
    const b: Order = { kind: OrderKind.SetCredits, playerIndex: 0, orderIndex: 0, credits: 2 };
    const c: Order = { kind: OrderKind.Noop, playerIndex: 0, orderIndex: 2 };
    const ab = dropDuplicateOrderKeys(sortOrders([a, b, c]));
    const ba = dropDuplicateOrderKeys(sortOrders([b, a, c]));
    expect(JSON.stringify(ab)).toBe(JSON.stringify(ba));
    expect(ab.map((o) => o.orderIndex)).toEqual([2]); // only the non-colliding order survives
  });

  it('a triple collision drops all three', () => {
    const mk = (credits: number): Order => ({ kind: OrderKind.SetCredits, playerIndex: 0, orderIndex: 0, credits });
    const kept = dropDuplicateOrderKeys(sortOrders([mk(1), mk(2), mk(3)]));
    expect(kept).toEqual([]);
  });

  it('passes a clean batch through unchanged', () => {
    const clean = sortOrders([
      { kind: OrderKind.Noop, playerIndex: 0, orderIndex: 0 },
      { kind: OrderKind.Noop, playerIndex: 0, orderIndex: 1 },
      { kind: OrderKind.Noop, playerIndex: 1, orderIndex: 0 },
    ]);
    expect(dropDuplicateOrderKeys(clean)).toEqual(clean);
  });
});

describe('withOrderIndices', () => {
  it('assigns per-player sequential order indices', () => {
    const out = withOrderIndices([
      { kind: OrderKind.Noop, playerIndex: 0 },
      { kind: OrderKind.Noop, playerIndex: 1 },
      { kind: OrderKind.Noop, playerIndex: 0 },
      { kind: OrderKind.Noop, playerIndex: 0 },
      { kind: OrderKind.Noop, playerIndex: 1 },
    ]);
    expect(out.map((o) => [o.playerIndex, o.orderIndex])).toEqual([
      [0, 0],
      [1, 0],
      [0, 1],
      [0, 2],
      [1, 1],
    ]);
  });
});
