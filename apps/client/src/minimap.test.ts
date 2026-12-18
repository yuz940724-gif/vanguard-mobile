import { describe, expect, it } from 'vitest';
import { Terrain } from '@vanguard/sim';
import { FogCellState } from '@vanguard/render';
import {
  terrainColor,
  tintOre,
  cellColor,
  minimapLayout,
  cellToMinimap,
  minimapToCell,
  viewportRect,
  fogTint,
  shouldDrawDotFootprint,
  MINIMAP_SHROUD,
  MINIMAP_EXPLORED_MIX,
  type MinimapFog,
} from './minimap.js';
import { EXPLORED_ALPHA } from '@vanguard/render';

describe('terrainColor', () => {
  it('maps each terrain code to a distinct color', () => {
    const clear = terrainColor(Terrain.Clear);
    const blocked = terrainColor(Terrain.Blocked);
    const water = terrainColor(Terrain.Water);
    expect(clear).not.toEqual(blocked);
    expect(clear).not.toEqual(water);
    expect(blocked).not.toEqual(water);
    // Water is the bluest (b channel dominant).
    expect(water[2]).toBeGreaterThan(water[0]);
    expect(water[2]).toBeGreaterThan(water[1]);
  });

  it('falls back to the clear color for unknown codes', () => {
    expect(terrainColor(99)).toEqual(terrainColor(Terrain.Clear));
  });
});

describe('tintOre', () => {
  it('returns the base color unchanged when there is no ore', () => {
    const base = terrainColor(Terrain.Clear);
    expect(tintOre(base, 0, 10)).toEqual(base);
    expect(tintOre(base, 5, 0)).toEqual(base);
  });

  it('blends toward gold as ore density rises', () => {
    const base = terrainColor(Terrain.Clear);
    const light = tintOre(base, 2, 10);
    const heavy = tintOre(base, 10, 10);
    // Heavier ore -> more gold: red channel climbs toward 196.
    expect(heavy[0]).toBeGreaterThan(light[0]);
    expect(heavy[0]).toBeGreaterThan(base[0]);
  });

  it('caps the blend at full density (ore beyond max does not overshoot)', () => {
    const base = terrainColor(Terrain.Clear);
    const full = tintOre(base, 10, 10);
    const over = tintOre(base, 100, 10);
    expect(over).toEqual(full);
  });
});

describe('cellColor', () => {
  it('composes terrain + ore tint', () => {
    const dry = cellColor(Terrain.Clear, 0, 10);
    const ore = cellColor(Terrain.Clear, 10, 10);
    expect(dry).toEqual(terrainColor(Terrain.Clear));
    expect(ore[0]).toBeGreaterThan(dry[0]);
  });
});

describe('minimapLayout', () => {
  it('fits a square map centered with no offset in a square canvas', () => {
    const l = minimapLayout(100, 100, 200, 200);
    expect(l.scale).toBe(2);
    expect(l.offsetX).toBe(0);
    expect(l.offsetY).toBe(0);
    expect(l.drawW).toBe(200);
    expect(l.drawH).toBe(200);
  });

  it('letterboxes a wide map vertically (offsetY margin)', () => {
    // 200x50 map into 200x200 canvas -> scale 1, drawH 50, centered -> offsetY 75.
    const l = minimapLayout(200, 50, 200, 200);
    expect(l.scale).toBe(1);
    expect(l.offsetX).toBe(0);
    expect(l.offsetY).toBe(75);
  });

  it('is robust to a zero-size map (never divides by zero)', () => {
    const l = minimapLayout(0, 0, 128, 128);
    expect(Number.isFinite(l.scale)).toBe(true);
    expect(l.scale).toBeGreaterThan(0);
  });
});

describe('cellToMinimap / minimapToCell round-trip', () => {
  const layout = minimapLayout(64, 64, 128, 128); // scale 2

  it('projects a cell to its top-left minimap pixel', () => {
    expect(cellToMinimap(0, 0, layout)).toEqual({ px: 0, py: 0 });
    expect(cellToMinimap(10, 20, layout)).toEqual({ px: 20, py: 40 });
  });

  it('inverts a minimap pixel back to the containing cell', () => {
    expect(minimapToCell(0, 0, layout, 64, 64)).toEqual({ cellX: 0, cellY: 0 });
    expect(minimapToCell(21, 41, layout, 64, 64)).toEqual({ cellX: 10, cellY: 20 });
  });

  it('clamps out-of-bounds pixels into the map', () => {
    expect(minimapToCell(-50, -50, layout, 64, 64)).toEqual({ cellX: 0, cellY: 0 });
    expect(minimapToCell(9999, 9999, layout, 64, 64)).toEqual({ cellX: 63, cellY: 63 });
  });
});

describe('viewportRect', () => {
  const layout = minimapLayout(100, 100, 200, 200); // scale 2

  it('bounds the visible cell corners and projects the rect', () => {
    const corners = [
      { x: 10, y: 10 }, { x: 30, y: 10 }, { x: 10, y: 25 }, { x: 30, y: 25 },
    ];
    const r = viewportRect(corners, layout);
    expect(r).not.toBeNull();
    // min cell (10,10) -> px (20,20); max+1 cell (31,26) -> px (62,52).
    expect(r!.x).toBe(20);
    expect(r!.y).toBe(20);
    expect(r!.w).toBe(42);
    expect(r!.h).toBe(32);
  });

  it('returns null for empty corner lists', () => {
    expect(viewportRect([], layout)).toBeNull();
  });

  it('guarantees at least 1px width/height for a single-cell view', () => {
    const r = viewportRect([{ x: 5, y: 5 }], layout);
    expect(r).not.toBeNull();
    expect(r!.w).toBeGreaterThanOrEqual(1);
    expect(r!.h).toBeGreaterThanOrEqual(1);
  });

  it('clamps the rect to the letterboxed map draw area (no bleed into the black margins)', () => {
    // A WIDE map letterboxed vertically: 120x60 map into a 120x120 canvas -> scale 1, drawH 60,
    // offsetY 30. The map occupies canvas rows [30, 90); rows [0,30) and [90,120) are black margin.
    const box = minimapLayout(120, 60, 120, 120);
    expect(box.offsetY).toBe(30);
    expect(box.drawH).toBe(60);
    // A camera whose visible corners run OFF the top/bottom of the map (cells -20..80 in y). Raw
    // projection would give y = offsetY + (-20) = 10 (in the top margin) and extend past the bottom.
    const corners = [
      { x: 0, y: -20 }, { x: 100, y: -20 }, { x: 0, y: 80 }, { x: 100, y: 80 },
    ];
    const r = viewportRect(corners, box)!;
    expect(r).not.toBeNull();
    // Clamped into the draw rect: top pinned to offsetY (30), bottom pinned to offsetY+drawH (90).
    expect(r.y).toBe(30);
    expect(r.y + r.h).toBe(90);
    // Horizontally the map fills the full canvas width [0,120]; the rect stays within it.
    expect(r.x).toBeGreaterThanOrEqual(box.offsetX);
    expect(r.x + r.w).toBeLessThanOrEqual(box.offsetX + box.drawW);
    // A pre-clamp rect would have y=10 (in the margin) — the clamp is what pins it to 30.
    expect(r.y).not.toBe(10);
  });

  it('leaves a fully-in-bounds rect unchanged (clamp is a no-op on the visible portion)', () => {
    const box = minimapLayout(100, 100, 200, 200); // offset 0, drawW/H 200
    const corners = [{ x: 10, y: 10 }, { x: 30, y: 10 }, { x: 10, y: 25 }, { x: 30, y: 25 }];
    const r = viewportRect(corners, box)!;
    expect(r).toEqual({ x: 20, y: 20, w: 42, h: 32 });
  });
});

describe('shouldDrawDotFootprint — enemy dots gate on ANY footprint cell', () => {
  // A fog where only cell (5,5) is Visible; everything else Explored.
  const fog: MinimapFog = {
    enabled: true,
    cellState: (x, y) => (x === 5 && y === 5 ? FogCellState.Visible : FogCellState.Explored),
  };

  it('draws own dots regardless of fog', () => {
    expect(shouldDrawDotFootprint(fog, true, 0, 0, 1, 1)).toBe(true);
    expect(shouldDrawDotFootprint(fog, true, 0, 0, 3, 3)).toBe(true);
  });

  it('draws everything when fog is disabled', () => {
    const off: MinimapFog = { enabled: false, cellState: () => FogCellState.Unexplored };
    expect(shouldDrawDotFootprint(off, false, 0, 0, 2, 2)).toBe(true);
  });

  it('draws a 1x1 enemy unit only on a visible cell', () => {
    expect(shouldDrawDotFootprint(fog, false, 5, 5, 1, 1)).toBe(true);
    expect(shouldDrawDotFootprint(fog, false, 4, 4, 1, 1)).toBe(false);
  });

  it('draws a multi-cell enemy building when ANY footprint cell is visible', () => {
    // Anchor (3,3), 3x3 footprint spans (3,3)..(5,5) — cell (5,5) is Visible.
    expect(shouldDrawDotFootprint(fog, false, 3, 3, 3, 3)).toBe(true);
    // A single-origin-cell gate at (3,3) alone would return FALSE — proving footprint gate.
    expect(shouldDrawDotFootprint(fog, false, 3, 3, 1, 1)).toBe(false);
  });

  it('hides a multi-cell enemy building whose whole footprint is out of sight', () => {
    // Anchor (0,0), 3x3 footprint (0,0)..(2,2) — none visible.
    expect(shouldDrawDotFootprint(fog, false, 0, 0, 3, 3)).toBe(false);
  });
});

describe('fogTint — SHROUD-ONLY radar styling (explored == visible full-bright)', () => {
  const base: [number, number, number] = [120, 180, 90]; // a bright terrain color

  it('explored radar cells render full-bright (== visible); only unexplored is the shroud', () => {
    const visible = fogTint(base, FogCellState.Visible);
    const explored = fogTint(base, FogCellState.Explored);
    const unexplored = fogTint(base, FogCellState.Unexplored);
    expect(visible).toEqual(base); // full brightness
    expect(unexplored).toEqual(MINIMAP_SHROUD); // solid shroud — the ONLY dark cells
    // CONTRACT: remembered ground on the radar is identical to visible ground — no dim wash,
    // no vision circles. Reverting to a non-zero MINIMAP_EXPLORED_MIX would fail this.
    expect(explored).toEqual(base);
    expect(explored).toEqual(visible);
  });

  it('MINIMAP_EXPLORED_MIX is locked in lockstep to the render EXPLORED_ALPHA (both 0)', () => {
    // The radar mix is DERIVED from the world shroud's alpha so they cannot drift; shroud-only
    // fog makes both 0. If the render constant changes, this pins that the minimap tracks it.
    expect(MINIMAP_EXPLORED_MIX).toBe(EXPLORED_ALPHA);
    expect(MINIMAP_EXPLORED_MIX).toBe(0);
  });
});
