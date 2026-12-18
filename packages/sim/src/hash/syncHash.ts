// Incremental FNV-1a 32-bit hasher for per-tick simulation checksums.
//
// Used to detect multiplayer desync: each peer folds its full sim state into a
// SyncHash every tick and compares digests. FNV-1a is chosen for being cheap,
// order-sensitive, and trivially reproducible with pure 32-bit integer math
// (Math.imul for the wrapping 32-bit multiply). No floating point involved —
// fixed-point values are hashed via their raw Int32 representation.

import type { Fx } from '../fixed/fixed.js';
import { toRaw } from '../fixed/fixed.js';

const FNV_OFFSET_BASIS = 0x811c9dc5 | 0; // 2166136261 as signed Int32.
const FNV_PRIME = 0x01000193; // 16777619.

/**
 * Order-sensitive incremental FNV-1a 32-bit hash. Feed bytes/ints/strings in a
 * deterministic order; `digest()` returns the accumulated hash as an unsigned
 * 32-bit integer. Instances are mutable and cheap to allocate.
 */
export class SyncHash {
  /** Current hash accumulator, held as a signed Int32 internally. */
  private h: number;

  private constructor(seed: number) {
    this.h = seed | 0;
  }

  /** Create a fresh hasher primed with the FNV offset basis. */
  static create(): SyncHash {
    return new SyncHash(FNV_OFFSET_BASIS);
  }

  /** Mix one 8-bit byte (only the low 8 bits are used). */
  writeByte(b: number): this {
    this.h ^= b & 0xff;
    // 32-bit wrapping multiply by the FNV prime.
    this.h = Math.imul(this.h, FNV_PRIME);
    return this;
  }

  /** Mix a signed 32-bit integer, little-endian, four bytes low-to-high. */
  writeI32(v: number): this {
    const x = v | 0;
    this.writeByte(x & 0xff);
    this.writeByte((x >>> 8) & 0xff);
    this.writeByte((x >>> 16) & 0xff);
    this.writeByte((x >>> 24) & 0xff);
    return this;
  }

  /** Mix an unsigned 32-bit integer. Identical byte pattern to writeI32. */
  writeU32(v: number): this {
    return this.writeI32(v | 0);
  }

  /** Mix a Q16.16 fixed-point value via its raw Int32 backing. */
  writeFx(v: Fx): this {
    return this.writeI32(toRaw(v));
  }

  /**
   * Mix an ASCII string. Each character's low 8 bits are folded in, followed
   * by the length so that "ab"+"" and "a"+"b" boundaries cannot collide with
   * concatenations across separate writeStr calls. Non-ASCII code points are
   * masked to 8 bits — callers must pass ASCII for portable results.
   */
  writeStr(s: string): this {
    for (let i = 0; i < s.length; i++) {
      this.writeByte(s.charCodeAt(i) & 0xff);
    }
    this.writeU32(s.length);
    return this;
  }

  /** Current digest as an unsigned 32-bit integer. Does not reset state. */
  digest(): number {
    return this.h >>> 0;
  }
}

/**
 * One-shot helper: FNV-1a over an array of signed 32-bit integers in order.
 * Equivalent to feeding each element through `writeI32` on a fresh hasher.
 */
export function hashArrayI32(values: readonly number[]): number {
  const h = SyncHash.create();
  for (let i = 0; i < values.length; i++) {
    h.writeI32(values[i] as number);
  }
  return h.digest();
}
