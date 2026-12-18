// Deterministic iteration helpers.
//
// JS Map/Set iterate in insertion order, which is stable within a single
// process but a latent desync source the moment insertion order can differ
// between peers (e.g. entities created by out-of-order network events). These
// helpers make iteration order *explicit* — either numerically sorted by id,
// or an insertion-order-stable id-keyed container whose ordering is a
// deliberate, documented part of its contract. No floating point involved.

/**
 * Numeric keys of a map, ascending. Sorts with a numeric comparator (not the
 * default lexicographic string sort) so 2 < 10. Returns a fresh array.
 */
export function sortedNumericKeys<V>(map: ReadonlyMap<number, V>): number[] {
  const keys: number[] = [];
  for (const k of map.keys()) keys.push(k);
  keys.sort((a, b) => a - b);
  return keys;
}

/**
 * Iterate a `Map<number, T>` in ascending key order, yielding [id, value].
 * Snapshot semantics: the key order is computed up front, so mutating the map
 * during iteration does not change which keys are visited.
 */
export function* iterInIdOrder<T>(map: ReadonlyMap<number, T>): Generator<[number, T]> {
  const keys = sortedNumericKeys(map);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i] as number;
    yield [k, map.get(k) as T];
  }
}

/**
 * Insertion-order-stable, id-keyed container for entity storage.
 *
 * ORDERING CONTRACT
 * -----------------
 * Iteration visits entries in the exact order they were first inserted, and
 * this order is invariant across peers as long as inserts happen in the same
 * order (which the sim guarantees by applying ordered orders/events in a fixed
 * sequence). Re-`set`ting an existing id updates the value in place WITHOUT
 * changing its position. `delete` removes the id and compacts its slot lazily.
 *
 * Backed by a `Map` of live slots for O(1) lookup plus a parallel array of
 * slot objects for stable order. Each slot carries its id, value, and a `dead`
 * flag. `delete` marks the slot dead (O(1)); a re-`set` of a deleted id pushes
 * a fresh slot at the end. Iteration skips dead slots, and a compact runs
 * automatically once dead slots exceed half the array to bound memory.
 */
interface Slot<T> {
  readonly id: number;
  value: T;
  dead: boolean;
}

export class OrderedIdMap<T> implements Iterable<[number, T]> {
  /** id -> its current live slot. Only live ids appear here. */
  private readonly live = new Map<number, Slot<T>>();
  /** Insertion-ordered slots; may contain dead ones awaiting compaction. */
  private order: Slot<T>[] = [];
  private dead = 0;

  /** Number of live entries. */
  get size(): number {
    return this.live.size;
  }

  /** True if `id` is present. */
  has(id: number): boolean {
    return this.live.has(id);
  }

  /** O(1) lookup, or undefined if absent. */
  get(id: number): T | undefined {
    return this.live.get(id)?.value;
  }

  /**
   * Insert or update. New ids are appended to the iteration order; existing
   * ids keep their position and only have their value replaced. A previously
   * deleted id is treated as new and appended at the end. Returns this.
   */
  set(id: number, value: T): this {
    const existing = this.live.get(id);
    if (existing !== undefined) {
      existing.value = value; // update in place, position preserved
      return this;
    }
    const slot: Slot<T> = { id, value, dead: false };
    this.order.push(slot);
    this.live.set(id, slot);
    return this;
  }

  /** Remove an id. Returns true if it was present. */
  delete(id: number): boolean {
    const slot = this.live.get(id);
    if (slot === undefined) return false;
    slot.dead = true;
    this.live.delete(id);
    this.dead++;
    // Compact when dead slots dominate, to keep iteration/memory bounded.
    if (this.dead > this.order.length >> 1) {
      this.compact();
    }
    return true;
  }

  /** Remove all entries. */
  clear(): void {
    this.live.clear();
    this.order = [];
    this.dead = 0;
  }

  /** Rebuild the order array dropping dead slots. */
  private compact(): void {
    const next: Slot<T>[] = [];
    for (let i = 0; i < this.order.length; i++) {
      const slot = this.order[i] as Slot<T>;
      if (!slot.dead) next.push(slot);
    }
    this.order = next;
    this.dead = 0;
  }

  /** Iterate [id, value] pairs in insertion order. */
  *[Symbol.iterator](): Generator<[number, T]> {
    for (let i = 0; i < this.order.length; i++) {
      const slot = this.order[i] as Slot<T>;
      if (!slot.dead) {
        yield [slot.id, slot.value];
      }
    }
  }

  /** Iterate ids in insertion order. */
  *ids(): Generator<number> {
    for (const [id] of this) yield id;
  }

  /** Iterate values in insertion order. */
  *valuesInOrder(): Generator<T> {
    for (const [, v] of this) yield v;
  }

  /** Materialize [id, value] pairs in insertion order. */
  entries(): [number, T][] {
    return [...this];
  }
}
