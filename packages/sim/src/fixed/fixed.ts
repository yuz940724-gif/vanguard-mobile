// Q16.16 signed fixed-point arithmetic on 32-bit integers.
//
// DETERMINISM CONTRACT
// --------------------
// Every value is a signed 32-bit integer interpreted as a fraction with the
// low 16 bits below the binary point (Q16.16). All operations are pure integer
// math (via `| 0`, `Math.imul`, and `BigInt`) so results are bitwise identical
// on every JS engine and CPU — no floating point participates anywhere.
//
// REPRESENTABLE RANGE
// -------------------
//   min = -32768                 (INT32_MIN / 65536)
//   max =  32767.9999847412109…  ((INT32_MAX) / 65536)
// The raw integer domain is the full signed 32-bit range
// [-2_147_483_648, 2_147_483_647].
//
// OVERFLOW BEHAVIOR
// -----------------
// Overflow is *defined and wrapping*, matching two's-complement 32-bit
// integer overflow. Every result is passed through `| 0`, which coerces to a
// signed 32-bit value using JS's ToInt32 (modulo 2^32, then reinterpreted as
// signed). This mirrors what a C `int32_t` engine would do, so a desync-free
// port is possible. Operations do NOT saturate and do NOT throw on overflow;
// callers that need saturation must clamp explicitly. `div` throws only on a
// literal divide-by-zero, since that has no defined integer result.

/** A Q16.16 fixed-point value. Branded so raw `number`s can't be passed by mistake. */
export type Fx = number & { readonly __fx: unique symbol };

/** Number of fractional bits (Q16.16). */
export const FRACT_BITS = 16;

/** Scale factor 2^16, as a plain integer for internal shifts. */
const ONE_RAW = 1 << FRACT_BITS; // 65536

/** 0.0 in Q16.16. */
export const ZERO: Fx = 0 as Fx;
/** 1.0 in Q16.16. */
export const ONE: Fx = ONE_RAW as Fx;
/** 0.5 in Q16.16. */
export const HALF: Fx = (ONE_RAW >> 1) as Fx;

/** Largest representable Q16.16 value (raw INT32_MAX). */
export const MAX_VALUE: Fx = 0x7fffffff as Fx;
/** Smallest (most negative) representable Q16.16 value (raw INT32_MIN). */
export const MIN_VALUE: Fx = (-0x80000000 | 0) as Fx;

/**
 * Wrap an integer into the signed 32-bit domain and brand it as `Fx`.
 * All constructors funnel through here so overflow is consistently wrapping.
 */
function fx(raw: number): Fx {
  return (raw | 0) as Fx;
}

/** Reinterpret an already-scaled raw Int32 as `Fx` (no scaling). Escape hatch for ports. */
export function fromRaw(raw: number): Fx {
  return fx(raw);
}

/** Extract the raw scaled Int32 backing an `Fx` value. */
export function toRaw(x: Fx): number {
  return x as number;
}

/** Construct a Q16.16 value from a whole integer. Wraps on overflow. */
export function fromInt(n: number): Fx {
  return fx(Math.imul(n | 0, ONE_RAW));
}

/**
 * Construct a Q16.16 value from a numerator/denominator integer ratio,
 * e.g. `fromRatio(1, 3)` == 1/3. Rounds toward zero. Throws on zero denominator.
 */
export function fromRatio(numer: number, denom: number): Fx {
  if ((denom | 0) === 0) throw new RangeError('fromRatio: division by zero');
  const n = BigInt(numer | 0) << BigInt(FRACT_BITS);
  const d = BigInt(denom | 0);
  return fx(Number(n / d));
}

/** Truncate toward negative infinity, returning a whole integer. */
export function toIntFloor(x: Fx): number {
  // Arithmetic right shift floors toward -Infinity for two's-complement ints.
  return (x as number) >> FRACT_BITS;
}

/** Round to the nearest whole integer, ties toward +Infinity (round-half-up). */
export function toIntRound(x: Fx): number {
  return ((x as number) + HALF) >> FRACT_BITS;
}

/** Truncate toward zero, returning a whole integer. */
export function toIntTrunc(x: Fx): number {
  const v = x as number;
  return v >= 0 ? v >> FRACT_BITS : -((-v) >> FRACT_BITS);
}

/** a + b, wrapping on 32-bit overflow. */
export function add(a: Fx, b: Fx): Fx {
  return fx((a as number) + (b as number));
}

/** a - b, wrapping on 32-bit overflow. */
export function sub(a: Fx, b: Fx): Fx {
  return fx((a as number) - (b as number));
}

/** Negate, wrapping on 32-bit overflow (neg(MIN_VALUE) === MIN_VALUE). */
export function neg(a: Fx): Fx {
  return fx(-(a as number));
}

/**
 * a * b in Q16.16. The exact 64-bit product of the two raw Int32s is computed
 * with BigInt, arithmetically shifted right by 16 (flooring the fractional
 * part toward -Infinity), then wrapped to Int32. Exact and overflow-defined.
 */
export function mul(a: Fx, b: Fx): Fx {
  const product = BigInt(a as number) * BigInt(b as number);
  // Arithmetic shift right by FRACT_BITS; BigInt `>>` floors toward -Infinity.
  return fx(Number(product >> BigInt(FRACT_BITS)));
}

/**
 * a * b in Q16.16 with round-to-nearest (ties toward +Infinity) instead of
 * truncation. Useful where accumulated truncation bias would drift.
 */
export function mulRound(a: Fx, b: Fx): Fx {
  const product = BigInt(a as number) * BigInt(b as number);
  const half = 1n << BigInt(FRACT_BITS - 1);
  return fx(Number((product + half) >> BigInt(FRACT_BITS)));
}

/**
 * a / b in Q16.16. Computes (a << 16) / b exactly in BigInt and truncates
 * toward zero (matching C integer division). Throws on divide-by-zero.
 * Wraps on 32-bit overflow of the quotient.
 */
export function div(a: Fx, b: Fx): Fx {
  const bi = BigInt(b as number);
  if (bi === 0n) throw new RangeError('div: division by zero');
  const numer = BigInt(a as number) << BigInt(FRACT_BITS);
  // BigInt `/` truncates toward zero, matching two's-complement C semantics.
  return fx(Number(numer / bi));
}

/** Absolute value. abs(MIN_VALUE) wraps to MIN_VALUE (documented overflow). */
export function abs(a: Fx): Fx {
  const v = a as number;
  return fx(v < 0 ? -v : v);
}

/** Smaller of a and b. */
export function min(a: Fx, b: Fx): Fx {
  return ((a as number) <= (b as number) ? a : b);
}

/** Larger of a and b. */
export function max(a: Fx, b: Fx): Fx {
  return ((a as number) >= (b as number) ? a : b);
}

/** Clamp x into [lo, hi]. Assumes lo <= hi. */
export function clamp(x: Fx, lo: Fx, hi: Fx): Fx {
  if ((x as number) < (lo as number)) return lo;
  if ((x as number) > (hi as number)) return hi;
  return x;
}

/** Largest integral Q16.16 value <= x (floors toward -Infinity). */
export function floor(x: Fx): Fx {
  return fx((x as number) & ~(ONE_RAW - 1));
}

/** Smallest integral Q16.16 value >= x (ceils toward +Infinity). */
export function ceil(x: Fx): Fx {
  return fx(((x as number) + (ONE_RAW - 1)) & ~(ONE_RAW - 1));
}

/**
 * Integer square root of a Q16.16 value, returned in Q16.16.
 *
 * Computed by a bit-by-bit (digit-by-digit) integer algorithm on the exact
 * 64-bit value `raw << 16` using BigInt, so `sqrt(x)^2 <= x` holds and perfect
 * squares are exact. Negative inputs throw (no real result).
 */
export function sqrt(x: Fx): Fx {
  const v = x as number;
  if (v < 0) throw new RangeError('sqrt: negative input');
  if (v === 0) return ZERO;
  // We want floor(sqrt(v / 2^16)) * 2^16 == floor(sqrt(v * 2^16)).
  // Compute isqrt of (raw << 16) exactly in BigInt.
  const n = BigInt(v) << BigInt(FRACT_BITS);
  return fx(Number(bigIntSqrt(n)));
}

/**
 * Floor of the integer square root of a non-negative BigInt via Newton's
 * method (integer variant). Converges monotonically to floor(sqrt(n)); exact
 * for perfect squares and never overshoots.
 */
function bigIntSqrt(n: bigint): bigint {
  if (n < 2n) return n;
  let x = n;
  let y = (x + 1n) >> 1n;
  while (y < x) {
    x = y;
    y = (x + n / x) >> 1n;
  }
  return x;
}

/**
 * Three-way comparison. Returns -1 if a < b, 0 if equal, 1 if a > b.
 * Compares the underlying signed integers directly.
 */
export function compare(a: Fx, b: Fx): -1 | 0 | 1 {
  const av = a as number;
  const bv = b as number;
  if (av < bv) return -1;
  if (av > bv) return 1;
  return 0;
}

/** Structural equality on the raw representation. */
export function eq(a: Fx, b: Fx): boolean {
  return (a as number) === (b as number);
}
