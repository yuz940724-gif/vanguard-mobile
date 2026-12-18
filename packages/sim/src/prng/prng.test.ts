import { describe, it, expect } from 'vitest';
import { Pcg32, createRng, type RngState } from './prng.js';

describe('prng: reproducibility', () => {
  it('same seed produces the identical golden sequence', () => {
    const rng = Pcg32.create(42, 0);
    const seq = [rng.nextU32(), rng.nextU32(), rng.nextU32(), rng.nextU32(), rng.nextU32()];
    // Golden values computed from the reference PCG32 XSH-RR routine.
    expect(seq).toStrictEqual([565663470, 3244226384, 2504567229, 903561869, 4026996297]);
  });

  it('two generators from the same seed stay in lockstep', () => {
    const a = Pcg32.create(12345, 7);
    const b = Pcg32.create(12345, 7);
    for (let i = 0; i < 100; i++) {
      expect(a.nextU32()).toBe(b.nextU32());
    }
  });

  it('nextU32 outputs are within the unsigned 32-bit range', () => {
    const rng = createRng(999);
    for (let i = 0; i < 1000; i++) {
      const v = rng.nextU32();
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(0xffffffff);
    }
  });
});

describe('prng: nextInt', () => {
  it('stays within [min, max)', () => {
    const rng = Pcg32.create(1);
    for (let i = 0; i < 5000; i++) {
      const v = rng.nextInt(10, 20);
      expect(v).toBeGreaterThanOrEqual(10);
      expect(v).toBeLessThan(20);
    }
  });

  it('covers the full range for a small span', () => {
    const rng = Pcg32.create(2);
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) seen.add(rng.nextInt(0, 6));
    expect([...seen].sort((a, b) => a - b)).toStrictEqual([0, 1, 2, 3, 4, 5]);
  });

  it('throws on an empty range', () => {
    const rng = Pcg32.create(3);
    expect(() => rng.nextInt(5, 5)).toThrow(RangeError);
    expect(() => rng.nextInt(5, 4)).toThrow(RangeError);
  });

  it('is reproducible for the same seed', () => {
    const a = Pcg32.create(77);
    const b = Pcg32.create(77);
    for (let i = 0; i < 200; i++) {
      expect(a.nextInt(0, 1000)).toBe(b.nextInt(0, 1000));
    }
  });
});

describe('prng: serialize / deserialize', () => {
  it('restores mid-stream and continues identically', () => {
    const rng = Pcg32.create(555, 3);
    for (let i = 0; i < 17; i++) rng.nextU32(); // advance mid-stream
    const snapshot: RngState = rng.serialize();

    const rest = [rng.nextU32(), rng.nextU32(), rng.nextU32()];

    const restored = Pcg32.fromState(snapshot);
    expect([restored.nextU32(), restored.nextU32(), restored.nextU32()]).toStrictEqual(rest);
  });

  it('deserialize onto an existing instance overwrites state', () => {
    const src = Pcg32.create(101);
    for (let i = 0; i < 5; i++) src.nextU32();
    const state = src.serialize();

    const other = Pcg32.create(202);
    other.deserialize(state);
    expect(other.nextU32()).toBe(src.nextU32());
  });

  it('state is portable JSON (round-trips through stringify)', () => {
    const rng = Pcg32.create(9);
    rng.nextU32();
    const parsed = JSON.parse(JSON.stringify(rng.serialize())) as RngState;
    const restored = Pcg32.fromState(parsed);
    expect(restored.nextU32()).toBe(rng.nextU32());
  });

  it('rejects an unknown state kind', () => {
    const bad = { kind: 'lcg', state: '1', inc: '1' } as unknown as RngState;
    expect(() => Pcg32.fromState(bad)).toThrow(TypeError);
  });
});

describe('prng: fork', () => {
  it('produces reproducible substreams', () => {
    const parentA = Pcg32.create(2024);
    const parentB = Pcg32.create(2024);
    const childA = parentA.fork(1);
    const childB = parentB.fork(1);
    for (let i = 0; i < 50; i++) {
      expect(childA.nextU32()).toBe(childB.nextU32());
    }
  });

  it('different stream ids give independent sequences', () => {
    const parent = Pcg32.create(2024);
    const c1 = parent.fork(1);
    const c2 = parent.fork(2);
    // Compare first 20 draws; they must not be identical sequences.
    const s1: number[] = [];
    const s2: number[] = [];
    for (let i = 0; i < 20; i++) {
      s1.push(c1.nextU32());
      s2.push(c2.nextU32());
    }
    expect(s1).not.toStrictEqual(s2);
  });

  it('fork consumes exactly one draw from the parent', () => {
    // A fork draws one u32 from the parent to seed the child, so a parent that
    // forks then draws should match a sibling that skips one draw.
    const p = Pcg32.create(5);
    const sibling = p.clone();
    p.fork(9);
    sibling.nextU32(); // consume the draw fork would have used
    expect(p.nextU32()).toBe(sibling.nextU32());
  });

  it('clone is an exact independent copy', () => {
    const p = Pcg32.create(88);
    p.nextU32();
    const c = p.clone();
    expect(c.nextU32()).toBe(p.nextU32());
    // Advancing the clone must not affect the parent.
    const pNext = p.serialize();
    c.nextU32();
    expect(p.serialize()).toStrictEqual(pNext);
  });
});
