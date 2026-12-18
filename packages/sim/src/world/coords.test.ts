import { describe, it, expect } from 'vitest';
import {
  LEPTONS_PER_CELL,
  FACING_FULL_TURN,
  FACING_E,
  FACING_S,
  FACING_W,
  cell,
  lepton,
  cellToLeptonCenter,
  cellToLeptonOrigin,
  leptonToCell,
  leptonSubOffset,
  cellEquals,
  leptonEquals,
  normalizeFacing,
  rotateFacing,
  facingDelta,
  manhattanLeptons,
  chebyshevLeptons,
  squaredEuclideanLeptons,
  squaredEuclideanLeptonsBig,
  manhattanCells,
  chebyshevCells,
} from './coords.js';

describe('coords: cell <-> lepton conversions', () => {
  it('cellToLeptonCenter places the point at the cell center', () => {
    const l = cellToLeptonCenter(cell(3, 5));
    expect(l).toEqual({ x: 3 * 256 + 128, y: 5 * 256 + 128 });
  });

  it('cellToLeptonOrigin places the point at the cell top-left', () => {
    expect(cellToLeptonOrigin(cell(3, 5))).toEqual({ x: 768, y: 1280 });
  });

  it('leptonToCell is the inverse of cellToLeptonCenter (roundtrip)', () => {
    for (let x = -3; x <= 10; x++) {
      for (let y = -3; y <= 10; y++) {
        const c = cell(x, y);
        expect(leptonToCell(cellToLeptonCenter(c))).toEqual(c);
        expect(leptonToCell(cellToLeptonOrigin(c))).toEqual(c);
      }
    }
  });

  it('leptonToCell floors toward -Infinity for negative coordinates', () => {
    expect(leptonToCell(lepton(-1, -1))).toEqual({ x: -1, y: -1 });
    expect(leptonToCell(lepton(-256, -256))).toEqual({ x: -1, y: -1 });
    expect(leptonToCell(lepton(-257, -257))).toEqual({ x: -2, y: -2 });
    expect(leptonToCell(lepton(255, 255))).toEqual({ x: 0, y: 0 });
  });

  it('leptonSubOffset is always in [0, LEPTONS_PER_CELL) including negatives', () => {
    expect(leptonSubOffset(lepton(300, 130))).toEqual({ x: 44, y: 130 });
    const neg = leptonSubOffset(lepton(-1, -300));
    expect(neg.x).toBeGreaterThanOrEqual(0);
    expect(neg.x).toBeLessThan(LEPTONS_PER_CELL);
    expect(neg.y).toBeGreaterThanOrEqual(0);
    expect(neg.y).toBeLessThan(LEPTONS_PER_CELL);
    expect(neg).toEqual({ x: 255, y: 212 });
  });

  it('edge cells: origin (0,0) and a max coordinate roundtrip', () => {
    expect(leptonToCell(cellToLeptonCenter(cell(0, 0)))).toEqual({ x: 0, y: 0 });
    const big = cell(1000, 999);
    expect(leptonToCell(cellToLeptonCenter(big))).toEqual({ x: 1000, y: 999 });
  });
});

describe('coords: equality', () => {
  it('cellEquals / leptonEquals compare both axes', () => {
    expect(cellEquals(cell(1, 2), cell(1, 2))).toBe(true);
    expect(cellEquals(cell(1, 2), cell(1, 3))).toBe(false);
    expect(leptonEquals(lepton(9, 9), lepton(9, 9))).toBe(true);
    expect(leptonEquals(lepton(9, 9), lepton(9, 8))).toBe(false);
  });
});

describe('coords: facing (16-bit binary angle)', () => {
  it('normalizeFacing wraps into [0, 65535]', () => {
    expect(normalizeFacing(0)).toBe(0);
    expect(normalizeFacing(FACING_FULL_TURN)).toBe(0);
    expect(normalizeFacing(FACING_FULL_TURN + 100)).toBe(100);
    expect(normalizeFacing(-1)).toBe(FACING_FULL_TURN - 1);
    expect(normalizeFacing(-FACING_FULL_TURN - 5)).toBe(FACING_FULL_TURN - 5);
  });

  it('rotateFacing adds and wraps clockwise', () => {
    expect(rotateFacing(FACING_E, FACING_E)).toBe(FACING_S);
    expect(rotateFacing(FACING_W, FACING_S)).toBe(FACING_E); // 49152 + 32768 = 81920 -> 16384
    expect(rotateFacing(0, -1)).toBe(FACING_FULL_TURN - 1);
  });

  it('facingDelta returns the shortest signed rotation', () => {
    expect(facingDelta(0, FACING_E)).toBe(FACING_E); // +16384 (quarter turn CW)
    expect(facingDelta(0, FACING_W)).toBe(-FACING_E); // shorter to turn CCW
    // Half turn is equidistant either way; the implementation returns +32768.
    expect(facingDelta(0, FACING_S)).toBe(FACING_FULL_TURN >> 1);
    expect(facingDelta(FACING_E, 0)).toBe(-FACING_E);
    expect(Math.abs(facingDelta(1000, 60000))).toBeLessThanOrEqual(FACING_FULL_TURN >> 1);
  });
});

describe('coords: distances (integer, no sqrt)', () => {
  const a = lepton(0, 0);
  const b = lepton(300, 400);

  it('manhattanLeptons is |dx| + |dy|', () => {
    expect(manhattanLeptons(a, b)).toBe(700);
    expect(manhattanLeptons(b, a)).toBe(700);
  });

  it('chebyshevLeptons is max(|dx|, |dy|)', () => {
    expect(chebyshevLeptons(a, b)).toBe(400);
    expect(chebyshevLeptons(a, lepton(400, 300))).toBe(400);
  });

  it('squaredEuclideanLeptons is dx^2 + dy^2', () => {
    expect(squaredEuclideanLeptons(a, b)).toBe(300 * 300 + 400 * 400);
    expect(squaredEuclideanLeptons(a, b)).toBe(250000);
  });

  it('squaredEuclideanLeptonsBig matches the number variant in range', () => {
    expect(squaredEuclideanLeptonsBig(a, b)).toBe(250000n);
    // Large coordinates where the BigInt form is required for exactness.
    const p = lepton(2000000000, 0);
    const q = lepton(-2000000000, 0);
    expect(squaredEuclideanLeptonsBig(p, q)).toBe(4000000000n * 4000000000n);
  });

  it('cell-space distances', () => {
    expect(manhattanCells(cell(0, 0), cell(3, 4))).toBe(7);
    expect(chebyshevCells(cell(0, 0), cell(3, 4))).toBe(4);
  });
});
