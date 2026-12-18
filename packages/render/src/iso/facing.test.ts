import { describe, it, expect } from 'vitest';
import {
  DEFAULT_FACING_LAYOUT,
  quantizeFacing,
  facingToFrameSector,
  facingToFrame,
  type FacingLayout,
} from './facing.js';

const FULL = 65536;

describe('quantizeFacing — 8 sectors', () => {
  it('cardinal facings land on their sector', () => {
    expect(quantizeFacing(0, 8)).toBe(0); // N
    expect(quantizeFacing(8192, 8)).toBe(1); // NE
    expect(quantizeFacing(16384, 8)).toBe(2); // E
    expect(quantizeFacing(24576, 8)).toBe(3); // SE
    expect(quantizeFacing(32768, 8)).toBe(4); // S
    expect(quantizeFacing(40960, 8)).toBe(5); // SW
    expect(quantizeFacing(49152, 8)).toBe(6); // W
    expect(quantizeFacing(57344, 8)).toBe(7); // NW
  });

  it('rounds to the nearest sector at boundaries', () => {
    // Half-way between N (0) and NE (8192) is 4096; Math.round(0.5) rounds up -> NE.
    expect(quantizeFacing(4096, 8)).toBe(1);
    // Just below the boundary snaps down to N.
    expect(quantizeFacing(4095, 8)).toBe(0);
    // Just above snaps to NE.
    expect(quantizeFacing(4097, 8)).toBe(1);
  });

  it('wraps the top boundary back to sector 0 (N)', () => {
    // 7.5 sectors = 61440 rounds to 8 which wraps to 0.
    expect(quantizeFacing(61440, 8)).toBe(0);
    // Just below wraps to NW (7).
    expect(quantizeFacing(61439, 8)).toBe(7);
    // A full turn is sector 0.
    expect(quantizeFacing(FULL, 8)).toBe(0);
  });

  it('normalizes negative and over-range facings', () => {
    expect(quantizeFacing(-8192, 8)).toBe(quantizeFacing(FULL - 8192, 8)); // NW
    expect(quantizeFacing(FULL + 16384, 8)).toBe(2); // E again
  });

  it('handles a different facing count (32 sectors)', () => {
    expect(quantizeFacing(0, 32)).toBe(0);
    expect(quantizeFacing(2048, 32)).toBe(1); // one 32nd of a turn
    expect(quantizeFacing(FULL - 1, 32)).toBe(0); // wraps
  });

  it('degenerate facing counts are safe', () => {
    expect(quantizeFacing(12345, 0)).toBe(0);
    expect(quantizeFacing(12345, -4)).toBe(0);
  });
});

describe('facingToFrameSector — default layout (north-first, clockwise)', () => {
  it('is the identity on the quantized sector', () => {
    for (let s = 0; s < 8; s++) {
      expect(facingToFrameSector(s * 8192, DEFAULT_FACING_LAYOUT)).toBe(s);
    }
  });

  it('applies a startSector offset', () => {
    // A south-first layout: frame 0 shows sector 4 (S). A unit facing S wants frame 0.
    const southFirst: FacingLayout = { facings: 8, sequenceStart: 0, startSector: 4, clockwise: true };
    expect(facingToFrameSector(32768, southFirst)).toBe(0); // S -> frame-sector 0
    expect(facingToFrameSector(0, southFirst)).toBe(4); // N -> 4 sectors past S
  });

  it('reverses winding for a counter-clockwise layout', () => {
    const ccw: FacingLayout = { facings: 8, sequenceStart: 0, startSector: 0, clockwise: false };
    expect(facingToFrameSector(0, ccw)).toBe(0);
    expect(facingToFrameSector(8192, ccw)).toBe(7); // NE winds the other way
    expect(facingToFrameSector(16384, ccw)).toBe(6); // E
  });
});

describe('facingToFrame — final atlas frame', () => {
  it('adds the sequence start offset', () => {
    const walk: FacingLayout = { facings: 8, sequenceStart: 16, startSector: 0, clockwise: true };
    expect(facingToFrame(0, walk, 64)).toBe(16); // N stand at sequence base
    expect(facingToFrame(16384, walk, 64)).toBe(18); // E is +2 sectors
  });

  it('falls back to frame 0 when the computed frame exceeds the atlas', () => {
    const layout: FacingLayout = { facings: 8, sequenceStart: 60, startSector: 0, clockwise: true };
    // sequenceStart 60 + sector 7 = 67, past a 64-frame atlas -> fallback 0.
    expect(facingToFrame(57344, layout, 64)).toBe(0);
  });

  it('defaults to the 8-facing north-first layout', () => {
    expect(facingToFrame(16384)).toBe(2); // E -> frame 2
  });
});
