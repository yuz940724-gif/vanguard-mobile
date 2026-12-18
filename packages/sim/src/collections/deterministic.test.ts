import { describe, it, expect } from 'vitest';
import { sortedNumericKeys, iterInIdOrder, OrderedIdMap } from './deterministic.js';

describe('sortedNumericKeys', () => {
  it('sorts numerically, not lexicographically', () => {
    const m = new Map<number, string>([
      [10, 'a'],
      [2, 'b'],
      [1, 'c'],
      [100, 'd'],
    ]);
    expect(sortedNumericKeys(m)).toStrictEqual([1, 2, 10, 100]);
  });

  it('handles negatives', () => {
    const m = new Map<number, number>([
      [-5, 0],
      [3, 0],
      [-1, 0],
    ]);
    expect(sortedNumericKeys(m)).toStrictEqual([-5, -1, 3]);
  });
});

describe('iterInIdOrder', () => {
  it('yields entries in ascending key order regardless of insertion order', () => {
    const m = new Map<number, string>();
    m.set(5, 'e');
    m.set(1, 'a');
    m.set(3, 'c');
    expect([...iterInIdOrder(m)]).toStrictEqual([
      [1, 'a'],
      [3, 'c'],
      [5, 'e'],
    ]);
  });

  it('snapshots keys so deletion during iteration is safe', () => {
    const m = new Map<number, number>([
      [1, 1],
      [2, 2],
      [3, 3],
    ]);
    const out: number[] = [];
    for (const [k] of iterInIdOrder(m)) {
      out.push(k);
      m.delete(3); // mutate during iteration
    }
    // key 3 was captured in the snapshot; get() returns undefined for it.
    expect(out).toStrictEqual([1, 2, 3]);
  });
});

describe('OrderedIdMap: basic operations', () => {
  it('supports set/get/has/size/delete', () => {
    const map = new OrderedIdMap<string>();
    expect(map.size).toBe(0);
    map.set(42, 'answer');
    expect(map.get(42)).toBe('answer');
    expect(map.has(42)).toBe(true);
    expect(map.size).toBe(1);
    expect(map.delete(42)).toBe(true);
    expect(map.delete(42)).toBe(false);
    expect(map.get(42)).toBeUndefined();
    expect(map.size).toBe(0);
  });

  it('clear resets everything', () => {
    const map = new OrderedIdMap<number>();
    map.set(1, 1).set(2, 2);
    map.clear();
    expect(map.size).toBe(0);
    expect([...map]).toStrictEqual([]);
  });
});

describe('OrderedIdMap: insertion-order iteration', () => {
  it('iterates in insertion order, not id order', () => {
    const map = new OrderedIdMap<string>();
    map.set(30, 'c').set(10, 'a').set(20, 'b');
    expect(map.entries()).toStrictEqual([
      [30, 'c'],
      [10, 'a'],
      [20, 'b'],
    ]);
  });

  it('re-setting an existing id keeps its position', () => {
    const map = new OrderedIdMap<string>();
    map.set(1, 'x').set(2, 'y').set(3, 'z');
    map.set(1, 'X'); // update in place
    expect(map.entries()).toStrictEqual([
      [1, 'X'],
      [2, 'y'],
      [3, 'z'],
    ]);
  });

  it('ids() and valuesInOrder() follow insertion order', () => {
    const map = new OrderedIdMap<number>();
    map.set(7, 70).set(3, 30).set(9, 90);
    expect([...map.ids()]).toStrictEqual([7, 3, 9]);
    expect([...map.valuesInOrder()]).toStrictEqual([70, 30, 90]);
  });
});

describe('OrderedIdMap: deletion and compaction', () => {
  it('deletion removes from iteration while preserving order of the rest', () => {
    const map = new OrderedIdMap<string>();
    map.set(1, 'a').set(2, 'b').set(3, 'c').set(4, 'd');
    map.delete(2);
    expect(map.entries()).toStrictEqual([
      [1, 'a'],
      [3, 'c'],
      [4, 'd'],
    ]);
  });

  it('stays correct and stable across heavy churn (triggers compaction)', () => {
    const map = new OrderedIdMap<number>();
    for (let i = 0; i < 1000; i++) map.set(i, i * 2);
    // delete all evens
    for (let i = 0; i < 1000; i += 2) map.delete(i);
    const expected: [number, number][] = [];
    for (let i = 1; i < 1000; i += 2) expected.push([i, i * 2]);
    expect(map.entries()).toStrictEqual(expected);
    expect(map.size).toBe(500);
  });

  it('re-inserting a deleted id appends it at the end', () => {
    const map = new OrderedIdMap<string>();
    map.set(1, 'a').set(2, 'b');
    map.delete(1);
    map.set(1, 'a2');
    expect(map.entries()).toStrictEqual([
      [2, 'b'],
      [1, 'a2'],
    ]);
  });

  it('supports undefined-like falsy values without dropping them', () => {
    const map = new OrderedIdMap<number>();
    map.set(1, 0).set(2, 0);
    expect(map.entries()).toStrictEqual([
      [1, 0],
      [2, 0],
    ]);
  });
});
