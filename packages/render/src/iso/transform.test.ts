import { describe, it, expect } from 'vitest';
import {
  TILE_W,
  TILE_H,
  HALF_TILE_W,
  HALF_TILE_H,
  HEIGHT_STEP_Y,
  LEPTONS_PER_CELL,
  cellToScreen,
  leptonToScreen,
  screenToCell,
  screenToCellFractional,
  depthKey,
} from './transform.js';

describe('iso constants match the TMP 60x30 diamond', () => {
  it('halves the tile dimensions', () => {
    expect(TILE_W).toBe(60);
    expect(TILE_H).toBe(30);
    expect(HALF_TILE_W).toBe(30);
    expect(HALF_TILE_H).toBe(15);
    expect(HEIGHT_STEP_Y).toBe(15);
  });
});

describe('cellToScreen forward projection', () => {
  it('maps the origin cell to screen origin', () => {
    expect(cellToScreen(0, 0)).toEqual({ sx: 0, sy: 0 });
  });

  it('steps +1 X down-right and +1 Y down-left', () => {
    expect(cellToScreen(1, 0)).toEqual({ sx: 30, sy: 15 });
    expect(cellToScreen(0, 1)).toEqual({ sx: -30, sy: 15 });
  });

  it('adds diagonals: (1,1) is straight down two half-tiles', () => {
    expect(cellToScreen(1, 1)).toEqual({ sx: 0, sy: 30 });
  });

  it('raises by height level on screen Y only', () => {
    const flat = cellToScreen(3, 2, 0);
    const raised = cellToScreen(3, 2, 2);
    expect(raised.sx).toBe(flat.sx);
    expect(raised.sy).toBe(flat.sy - 2 * HEIGHT_STEP_Y);
  });
});

describe('leptonToScreen sub-cell precision', () => {
  it('a cell-center lepton matches the cell-center screen point', () => {
    // Cell (2,3) center is at lepton (2*256+128, 3*256+128).
    const half = LEPTONS_PER_CELL / 2;
    const lx = 2 * LEPTONS_PER_CELL + half;
    const ly = 3 * LEPTONS_PER_CELL + half;
    expect(leptonToScreen(lx, ly)).toEqual(cellToScreen(2.5, 3.5));
  });

  it('is linear: half a cell east is half a cell-step of screen delta', () => {
    const base = leptonToScreen(0, 0);
    const halfEast = leptonToScreen(LEPTONS_PER_CELL / 2, 0);
    expect(halfEast.sx - base.sx).toBeCloseTo(HALF_TILE_W / 2, 10);
    expect(halfEast.sy - base.sy).toBeCloseTo(HALF_TILE_H / 2, 10);
  });
});

describe('screenToCell inverse / picking', () => {
  it('round-trips every cell across the diamond, including negatives', () => {
    for (let y = -5; y <= 5; y++) {
      for (let x = -5; x <= 5; x++) {
        const s = cellToScreen(x, y);
        // Pick at the tile CENTER (its screen anchor) must return the same cell.
        const c = screenToCell(s.sx, s.sy);
        expect(c).toEqual({ x, y });
      }
    }
  });

  it('picks the containing cell for off-center screen points', () => {
    // cellToScreen(2,2) lands on the TOP corner of cell (2,2)'s diamond (the
    // fractional-cell region cx in [2,3), cy in [2,3)). Moving DOWN the screen
    // increases both cx and cy, so a point a little below the corner stays inside.
    const corner = cellToScreen(2, 2);
    expect(screenToCell(corner.sx, corner.sy + 10)).toEqual({ x: 2, y: 2 });
    // Down-and-slightly-right stays in (2,2) as long as cx,cy remain in [2,3).
    expect(screenToCell(corner.sx + 5, corner.sy + 12)).toEqual({ x: 2, y: 2 });
    expect(screenToCell(corner.sx - 5, corner.sy + 12)).toEqual({ x: 2, y: 2 });
  });

  it('fractional inverse is the exact linear inverse of the forward map', () => {
    const s = cellToScreen(3.25, -1.5);
    const f = screenToCellFractional(s.sx, s.sy);
    expect(f.cx).toBeCloseTo(3.25, 10);
    expect(f.cy).toBeCloseTo(-1.5, 10);
  });

  it('partitions the diamond correctly across neighbouring cells', () => {
    // Near the center of cell (1,0)'s diamond (screen ~(30,15)).
    expect(screenToCell(30, 16)).toEqual({ x: 1, y: 0 });
    // Near the center of cell (0,1)'s diamond (screen ~(-30,15)).
    expect(screenToCell(-30, 16)).toEqual({ x: 0, y: 1 });
    // The shared top vertex of these two + (0,0)/(1,1) at screen (0,30) floors to (1,1).
    expect(screenToCell(0, 30)).toEqual({ x: 1, y: 1 });
  });
});

describe('depthKey', () => {
  it('is height-agnostic (cx+cy only)', () => {
    expect(depthKey(2, 3)).toBe(5);
    expect(depthKey(-1, 4)).toBe(3);
  });

  it('orders cells further down the screen as greater', () => {
    expect(depthKey(0, 0)).toBeLessThan(depthKey(1, 1));
  });
});
