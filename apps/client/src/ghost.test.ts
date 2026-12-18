import { describe, expect, it } from 'vitest';
import { ghostCellSize, ghostCellOk, GHOST_BASE_W, GHOST_BASE_H } from './ghost.js';

describe('ghostCellSize', () => {
  it('is the base 60x30 iso-cell at zoom 1', () => {
    expect(ghostCellSize(1)).toEqual({ w: GHOST_BASE_W, h: GHOST_BASE_H });
    expect(ghostCellSize(1)).toEqual({ w: 60, h: 30 });
  });

  it('scales linearly with the renderer zoom level', () => {
    // The whole point of the fix: a fixed 60x30 desyncs from the grid on zoom; this tracks it.
    expect(ghostCellSize(2)).toEqual({ w: 120, h: 60 });
    expect(ghostCellSize(0.5)).toEqual({ w: 30, h: 15 });
  });

  it('falls back to the base size for a non-finite / non-positive zoom', () => {
    expect(ghostCellSize(0)).toEqual({ w: 60, h: 30 });
    expect(ghostCellSize(Number.NaN)).toEqual({ w: 60, h: 30 });
    expect(ghostCellSize(-2)).toEqual({ w: 60, h: 30 });
  });
});

describe('ghostCellOk', () => {
  it('is green only when BOTH the overall placement and the cell are valid', () => {
    expect(ghostCellOk(true, true)).toBe(true);
  });

  it('is RED whenever the overall placement fails, even if the cell itself is valid', () => {
    // The adjacency bug: cells individually fine (cellOk true) but out of build radius
    // (overallOk false) must paint red, not green.
    expect(ghostCellOk(false, true)).toBe(false);
  });

  it('is RED when the cell is individually invalid (blocked / off-map)', () => {
    expect(ghostCellOk(true, false)).toBe(false);
    expect(ghostCellOk(false, false)).toBe(false);
  });
});
