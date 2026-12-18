import { describe, it, expect } from 'vitest';
import * as Fx from './fixed.js';
import { fromRaw, toRaw, type Fx as FxT } from './fixed.js';

// All expected values are expressed as raw Q16.16 integers (`value * 65536 | 0`)
// so no float participates in the assertions.
const raw = (whole: number, sixteenths = 0): FxT => fromRaw((Math.imul(whole, 65536) + sixteenths) | 0);

describe('fixed: constructors and constants', () => {
  it('ZERO/ONE/HALF have exact raw representations', () => {
    expect(toRaw(Fx.ZERO)).toBe(0);
    expect(toRaw(Fx.ONE)).toBe(65536);
    expect(toRaw(Fx.HALF)).toBe(32768);
  });

  it('fromInt scales by 2^16', () => {
    expect(toRaw(Fx.fromInt(0))).toBe(0);
    expect(toRaw(Fx.fromInt(3))).toBe(196608);
    expect(toRaw(Fx.fromInt(-5))).toBe(-327680);
  });

  it('fromRatio truncates toward zero', () => {
    expect(toRaw(Fx.fromRatio(1, 2))).toBe(32768);
    // 1/3 = 0.3333.. -> floor of 65536/3 = 21845
    expect(toRaw(Fx.fromRatio(1, 3))).toBe(21845);
    expect(toRaw(Fx.fromRatio(-1, 3))).toBe(-21845);
    expect(() => Fx.fromRatio(1, 0)).toThrow(RangeError);
  });
});

describe('fixed: integer extraction', () => {
  it('toIntFloor floors toward -Infinity', () => {
    expect(Fx.toIntFloor(raw(3, 40000))).toBe(3);
    expect(Fx.toIntFloor(raw(-3, 40000))).toBe(-3); // -3 + 40000/65536 ≈ -2.39 -> floor -3
    expect(Fx.toIntFloor(Fx.fromInt(-4))).toBe(-4);
  });

  it('toIntRound rounds half up', () => {
    expect(Fx.toIntRound(Fx.HALF)).toBe(1); // 0.5 -> 1
    expect(Fx.toIntRound(raw(0, 32767))).toBe(0); // just under 0.5
    expect(Fx.toIntRound(raw(2, 32768))).toBe(3); // 2.5 -> 3
    expect(Fx.toIntRound(raw(-1, 32768))).toBe(0); // -0.5 -> 0 (ties toward +Inf)
  });

  it('toIntTrunc truncates toward zero', () => {
    // raw(3,40000) = 3 + 40000/65536 ≈ 3.61 -> trunc 3
    expect(Fx.toIntTrunc(raw(3, 40000))).toBe(3);
    // raw(-3,40000) = -3 + 40000/65536 ≈ -2.39 -> trunc toward zero = -2
    expect(Fx.toIntTrunc(raw(-3, 40000))).toBe(-2);
    // A value below -2.5 rounds toward zero to -2 as well; use exact whole.
    expect(Fx.toIntTrunc(Fx.fromInt(-7))).toBe(-7);
    // Confirm the fractional-toward-zero case for negatives that stay < -3.
    expect(Fx.toIntTrunc(raw(-4, 10000))).toBe(-3); // ≈ -3.85 -> -3
  });
});

describe('fixed: additive algebra', () => {
  it('add/sub/neg identities', () => {
    const a = Fx.fromInt(7);
    const b = Fx.fromRatio(1, 4);
    expect(toRaw(Fx.add(a, Fx.ZERO))).toBe(toRaw(a)); // additive identity
    expect(toRaw(Fx.add(a, Fx.neg(a)))).toBe(0); // inverse
    expect(toRaw(Fx.sub(a, b))).toBe(toRaw(Fx.add(a, Fx.neg(b))));
  });

  it('add wraps on 32-bit overflow (defined)', () => {
    // MAX_VALUE + 1 raw wraps to MIN_VALUE.
    expect(toRaw(Fx.add(Fx.MAX_VALUE, fromRaw(1)))).toBe(toRaw(Fx.MIN_VALUE));
  });

  it('neg(MIN_VALUE) wraps to MIN_VALUE (documented)', () => {
    expect(toRaw(Fx.neg(Fx.MIN_VALUE))).toBe(toRaw(Fx.MIN_VALUE));
  });
});

describe('fixed: multiplication', () => {
  it('multiplicative identity and simple products', () => {
    const a = Fx.fromInt(6);
    expect(toRaw(Fx.mul(a, Fx.ONE))).toBe(toRaw(a));
    expect(toRaw(Fx.mul(Fx.fromInt(3), Fx.fromInt(4)))).toBe(toRaw(Fx.fromInt(12)));
    expect(toRaw(Fx.mul(Fx.HALF, Fx.HALF))).toBe(16384); // 0.25
  });

  it('mul truncates toward -Infinity, mulRound rounds half up', () => {
    // 1/3 * 1/3 = 1/9. raw(1/3)=21845. 21845*21845=477203... >>16
    const third = Fx.fromRatio(1, 3);
    // exact: 21845^2 = 477204025; >>16 = 7281 (floor)
    expect(toRaw(Fx.mul(third, third))).toBe(7281);
    // round: (477204025 + 32768) >> 16 = 7282
    expect(toRaw(Fx.mulRound(third, third))).toBe(7282);
  });

  it('mul with negatives floors toward -Infinity', () => {
    const negThird = Fx.fromRatio(-1, 3); // raw -21845
    const third = Fx.fromRatio(1, 3);
    // -21845*21845 = -477204025; BigInt >>16 floors toward -Inf = -7282
    expect(toRaw(Fx.mul(negThird, third))).toBe(-7282);
  });
});

describe('fixed: division', () => {
  it('div is inverse of mul on exact values', () => {
    expect(toRaw(Fx.div(Fx.fromInt(12), Fx.fromInt(4)))).toBe(toRaw(Fx.fromInt(3)));
    expect(toRaw(Fx.div(Fx.ONE, Fx.fromInt(2)))).toBe(toRaw(Fx.HALF));
  });

  it('mul/div roundtrip is close (within truncation)', () => {
    const a = Fx.fromInt(1000);
    const b = Fx.fromRatio(7, 3);
    const rt = Fx.div(Fx.mul(a, b), b);
    // Should be within a few raw units of a.
    expect(Math.abs(toRaw(rt) - toRaw(a))).toBeLessThanOrEqual(4);
  });

  it('div truncates toward zero', () => {
    // 1 / 3 raw: (65536<<16)/21845 = 4294967296/21845 = 196611 (trunc)
    expect(toRaw(Fx.div(Fx.ONE, Fx.fromRatio(1, 3)))).toBe(196611);
    expect(() => Fx.div(Fx.ONE, Fx.ZERO)).toThrow(RangeError);
  });
});

describe('fixed: abs/min/max/clamp', () => {
  it('abs', () => {
    expect(toRaw(Fx.abs(Fx.fromInt(-9)))).toBe(toRaw(Fx.fromInt(9)));
    expect(toRaw(Fx.abs(Fx.fromInt(9)))).toBe(toRaw(Fx.fromInt(9)));
  });
  it('min/max', () => {
    const a = Fx.fromInt(3);
    const b = Fx.fromInt(8);
    expect(toRaw(Fx.min(a, b))).toBe(toRaw(a));
    expect(toRaw(Fx.max(a, b))).toBe(toRaw(b));
  });
  it('clamp', () => {
    const lo = Fx.fromInt(0);
    const hi = Fx.fromInt(10);
    expect(toRaw(Fx.clamp(Fx.fromInt(-5), lo, hi))).toBe(toRaw(lo));
    expect(toRaw(Fx.clamp(Fx.fromInt(15), lo, hi))).toBe(toRaw(hi));
    expect(toRaw(Fx.clamp(Fx.fromInt(5), lo, hi))).toBe(toRaw(Fx.fromInt(5)));
  });
});

describe('fixed: floor/ceil', () => {
  it('floor toward -Infinity', () => {
    expect(toRaw(Fx.floor(raw(3, 40000)))).toBe(toRaw(Fx.fromInt(3)));
    expect(toRaw(Fx.floor(raw(-3, 40000)))).toBe(toRaw(Fx.fromInt(-3)));
    expect(toRaw(Fx.floor(Fx.fromInt(5)))).toBe(toRaw(Fx.fromInt(5)));
  });
  it('ceil toward +Infinity', () => {
    expect(toRaw(Fx.ceil(raw(3, 40000)))).toBe(toRaw(Fx.fromInt(4)));
    expect(toRaw(Fx.ceil(raw(-3, 40000)))).toBe(toRaw(Fx.fromInt(-2)));
    expect(toRaw(Fx.ceil(Fx.fromInt(5)))).toBe(toRaw(Fx.fromInt(5)));
  });
});

describe('fixed: sqrt', () => {
  it('perfect squares are exact', () => {
    // Squares must stay within the representable Q16.16 range (max ≈ 32767),
    // so n stays small enough that n*n fits.
    for (const n of [0, 1, 2, 3, 4, 5, 9, 16, 25, 100, 144, 180]) {
      expect(toRaw(Fx.sqrt(Fx.fromInt(n * n)))).toBe(toRaw(Fx.fromInt(n)));
    }
  });

  it('sqrt(2) matches integer isqrt of 2<<32', () => {
    // floor(sqrt(2 * 2^32)) = floor(sqrt(8589934592)) = 92681
    expect(toRaw(Fx.sqrt(Fx.fromInt(2)))).toBe(92681);
  });

  it('sqrt(x)^2 <= x for non-squares', () => {
    const x = Fx.fromInt(50);
    const r = Fx.sqrt(x);
    // r*r must not exceed x (floor property)
    expect(toRaw(Fx.mul(r, r))).toBeLessThanOrEqual(toRaw(x));
  });

  it('sqrt(0) is 0 and negative throws', () => {
    expect(toRaw(Fx.sqrt(Fx.ZERO))).toBe(0);
    expect(() => Fx.sqrt(Fx.fromInt(-1))).toThrow(RangeError);
  });
});

describe('fixed: compare/eq', () => {
  it('compare returns -1/0/1', () => {
    expect(Fx.compare(Fx.fromInt(1), Fx.fromInt(2))).toBe(-1);
    expect(Fx.compare(Fx.fromInt(2), Fx.fromInt(2))).toBe(0);
    expect(Fx.compare(Fx.fromInt(3), Fx.fromInt(2))).toBe(1);
  });
  it('eq is structural on raw', () => {
    expect(Fx.eq(Fx.fromInt(2), Fx.fromInt(2))).toBe(true);
    expect(Fx.eq(Fx.fromInt(2), Fx.fromInt(3))).toBe(false);
  });
});
