// Seedable, fully-integer deterministic pseudo-random number generator.
//
// ALGORITHM CHOICE: PCG32 (XSH-RR variant, O'Neill 2014).
// -------------------------------------------------------
// PCG32 is chosen over a bare xorshift/LCG because it combines an LCG state
// transition (fast, trivially seekable/forkable via distinct increments) with
// an output permutation that fixes the LCG's well-known low-bit correlation
// and passes TestU01 BigCrush. Its 64-bit state advances with a 64-bit LCG;
// the output is a 32-bit value derived by an xorshift-then-rotate permutation.
//
// All arithmetic is done in BigInt masked to 64/32 bits, so the sequence is
// bitwise identical on every JS engine — no floating point, no Math.random,
// no wall-clock. The RNG is exposed behind the `SimRng` interface so an
// alternative implementation (e.g. a Westwood-faithful LCG for AI/scenario
// fidelity) can be substituted without touching call sites.

const MASK64 = (1n << 64n) - 1n;
const MASK32 = (1n << 32n) - 1n;

// PCG32 constants (from the reference implementation).
const PCG_MULT = 6364136223846793005n;

/**
 * Deterministic random source for the simulation. Implementations MUST be pure
 * integer state machines with reproducible sequences given the same seed.
 */
export interface SimRng {
  /** Next uniformly-distributed unsigned 32-bit integer, as a JS number in [0, 2^32). */
  nextU32(): number;
  /**
   * Uniform integer in [minIncl, maxExcl). Uses rejection sampling to remove
   * modulo bias. Throws if the range is empty (maxExcl <= minIncl).
   */
  nextInt(minIncl: number, maxExcl: number): number;
  /**
   * Derive an independent substream keyed by `streamId`. The forked generator
   * shares this generator's seed but uses a distinct LCG increment, so its
   * sequence is statistically independent and does not overlap in practice.
   */
  fork(streamId: number): SimRng;
  /** Serialize the full internal state to a stable, portable representation. */
  serialize(): RngState;
  /** Replace this generator's state with a previously serialized one. */
  deserialize(state: RngState): void;
  /** Structural clone preserving exact state. */
  clone(): SimRng;
}

/** Portable serialized PCG32 state. Strings hold 64-bit unsigned values (BigInt). */
export interface RngState {
  readonly kind: 'pcg32';
  /** 64-bit LCG state, decimal string. */
  readonly state: string;
  /** 64-bit odd increment (stream selector), decimal string. */
  readonly inc: string;
}

/** Coerce any JS number to a well-defined 64-bit unsigned BigInt seed. */
function toU64(n: number): bigint {
  // Truncate toward zero, then take modulo 2^64 in the unsigned domain.
  return BigInt(Math.trunc(n)) & MASK64;
}

/** PCG32 (XSH-RR 64/32) generator. */
export class Pcg32 implements SimRng {
  private stateVal: bigint;
  private incVal: bigint;

  private constructor(state: bigint, inc: bigint) {
    this.stateVal = state & MASK64;
    // Increment must be odd for a full-period LCG.
    this.incVal = (inc | 1n) & MASK64;
  }

  /**
   * Seed a fresh generator. `seed` picks the sequence position; optional
   * `streamId` picks an independent stream (distinct increment).
   */
  static create(seed: number, streamId = 0): Pcg32 {
    const inc = ((toU64(streamId) << 1n) | 1n) & MASK64;
    const rng = new Pcg32(0n, inc);
    // Standard PCG seeding routine: step, add seed, step.
    rng.stepState();
    rng.stateVal = (rng.stateVal + toU64(seed)) & MASK64;
    rng.stepState();
    return rng;
  }

  /** Rebuild a generator directly from serialized state. */
  static fromState(state: RngState): Pcg32 {
    if (state.kind !== 'pcg32') {
      throw new TypeError(`Pcg32.fromState: unsupported kind ${String(state.kind)}`);
    }
    return new Pcg32(BigInt(state.state) & MASK64, BigInt(state.inc) & MASK64);
  }

  /** Advance the underlying 64-bit LCG one step. */
  private stepState(): void {
    this.stateVal = (this.stateVal * PCG_MULT + this.incVal) & MASK64;
  }

  nextU32(): number {
    const old = this.stateVal;
    this.stepState();
    // XSH-RR output permutation.
    const xorshifted = (((old >> 18n) ^ old) >> 27n) & MASK32;
    const rot = Number(old >> 59n) & 31;
    const out = ((xorshifted >> BigInt(rot)) | (xorshifted << BigInt((-rot) & 31))) & MASK32;
    return Number(out);
  }

  nextInt(minIncl: number, maxExcl: number): number {
    const lo = minIncl | 0;
    const hi = maxExcl | 0;
    const range = hi - lo;
    if (range <= 0) {
      throw new RangeError(`nextInt: empty range [${lo}, ${hi})`);
    }
    // Unbiased rejection sampling: reject the top partial bucket so every
    // output value maps to an equal count of u32 draws.
    const rangeB = BigInt(range);
    const limit = MASK32 + 1n - ((MASK32 + 1n) % rangeB);
    let r: bigint;
    do {
      r = BigInt(this.nextU32());
    } while (r >= limit);
    return lo + Number(r % rangeB);
  }

  fork(streamId: number): Pcg32 {
    // Seed the child from a draw of this generator so forks are reproducible,
    // but give it a distinct stream increment for independence.
    const childSeed = this.nextU32();
    return Pcg32.create(childSeed, streamId);
  }

  serialize(): RngState {
    return { kind: 'pcg32', state: this.stateVal.toString(), inc: this.incVal.toString() };
  }

  deserialize(state: RngState): void {
    if (state.kind !== 'pcg32') {
      throw new TypeError(`deserialize: unsupported kind ${String(state.kind)}`);
    }
    this.stateVal = BigInt(state.state) & MASK64;
    this.incVal = BigInt(state.inc) & MASK64;
  }

  clone(): Pcg32 {
    return new Pcg32(this.stateVal, this.incVal);
  }
}

/** Convenience factory returning the default `SimRng` implementation. */
export function createRng(seed: number, streamId = 0): SimRng {
  return Pcg32.create(seed, streamId);
}
