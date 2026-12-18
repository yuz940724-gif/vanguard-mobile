import { describe, expect, it } from 'vitest';
import { densifyPassability, blockTerrainObjectCells } from './net.js';

/** Terrain codes (mirror @vanguard/sim Terrain). */
const CLEAR = 0;
const BLOCKED = 1;

/** Build a grid from a compact string map ('.'=clear, '#'=blocked), row per line. */
function grid(rows: string[]): { cells: Uint8Array; w: number; h: number } {
  const h = rows.length;
  const w = rows[0]!.length;
  const cells = new Uint8Array(w * h);
  rows.forEach((r, y) => {
    for (let x = 0; x < w; x++) cells[y * w + x] = r[x] === '.' ? CLEAR : BLOCKED;
  });
  return { cells, w, h };
}

describe('densifyPassability', () => {
  it('fills an interior hole with >=2 clear orthogonal neighbors', () => {
    // Center (1,1) is blocked; all 4 orthogonal neighbors are clear -> filled.
    const { cells, w, h } = grid([
      '#.#',
      '.#.',
      '#.#',
    ]);
    const out = densifyPassability(cells, w, h);
    expect(out[1 * w + 1]).toBe(CLEAR);
  });

  it('leaves a genuine exterior cell blocked (0-1 clear neighbors)', () => {
    const { cells, w, h } = grid([
      '#####',
      '##.##',
      '#####',
    ]);
    const out = densifyPassability(cells, w, h);
    // Corner (0,0) has 0 clear neighbors -> stays blocked.
    expect(out[0]).toBe(BLOCKED);
    // The single clear cell stays clear.
    expect(out[1 * w + 2]).toBe(CLEAR);
  });

  it('never un-clears an already-clear cell and does not mutate the input', () => {
    const { cells, w, h } = grid(['...', '...', '...']);
    const before = Uint8Array.from(cells);
    const out = densifyPassability(cells, w, h);
    expect(Array.from(out).every((c) => c === CLEAR)).toBe(true);
    expect(Array.from(cells)).toEqual(Array.from(before)); // input untouched
  });

  it('turns a full checkerboard interior into a contiguous clear region', () => {
    const rows: string[] = [];
    for (let y = 0; y < 5; y++) {
      let r = '';
      for (let x = 0; x < 5; x++) r += (x + y) % 2 === 0 ? '.' : '#';
      rows.push(r);
    }
    const { cells, w, h } = grid(rows);
    const out = densifyPassability(cells, w, h);
    // Every interior cell (1..3 on each axis) must be clear after densify.
    for (let y = 1; y < 4; y++) {
      for (let x = 1; x < 4; x++) {
        expect(out[y * w + x]).toBe(CLEAR);
      }
    }
  });
});

describe('blockTerrainObjectCells', () => {
  it('blocks a tree cell that densify would otherwise leave clear', () => {
    const { cells, w, h } = grid(['...', '...', '...']); // all clear
    const out = blockTerrainObjectCells(cells, w, h, [{ type: 'TREE07', x: 1, y: 1 }]);
    expect(out[1 * w + 1]).toBe(BLOCKED);
    // Neighbours untouched.
    expect(out[0]).toBe(CLEAR);
  });

  it('ignores out-of-grid objects without throwing', () => {
    const { cells, w, h } = grid(['..', '..']);
    const out = blockTerrainObjectCells(cells, w, h, [
      { type: 'TREE01', x: 0, y: 0 },
      { type: 'TREE02', x: 99, y: 99 },
    ]);
    expect(out[0]).toBe(BLOCKED);
    expect(Array.from(out.slice(1)).every((c) => c === CLEAR)).toBe(true);
  });
});
