// Minimap pure helpers (color mapping + viewport math) — unit tested.
//
// The radar/minimap paints the map ONCE into an offscreen canvas from the sim
// terrain grid (Clear/Blocked/Water) with an ore tint, then each frame overlays
// entity dots (house colors) and the camera viewport rectangle. Click/drag on the
// minimap recenters the camera. This module owns the two pure pieces that logic
// needs (and tests can exercise without a canvas): the per-cell color and the
// cell<->minimap-pixel projection. The DOM/canvas wiring lives in minimapView.ts.

import { Terrain } from '@vanguard/sim';
import { FogCellState, EXPLORED_ALPHA } from '@vanguard/render';

/** An 8-bit RGB triple. */
export type Rgb = readonly [number, number, number];

/** Minimap terrain base colors (dark, desaturated — a real radar look). */
const COLOR_CLEAR: Rgb = [58, 78, 44]; // muted ground green
const COLOR_BLOCKED: Rgb = [64, 60, 54]; // rock/cliff grey-brown
const COLOR_WATER: Rgb = [24, 46, 78]; // deep water blue
const COLOR_ORE: Rgb = [196, 168, 64]; // ore gold (blended by density)

/**
 * The base radar color for a terrain code. Unknown codes fall back to the clear
 * ground color so a new movement zone never paints as pure black. Pure.
 */
export function terrainColor(code: number): Rgb {
  switch (code) {
    case Terrain.Clear: return COLOR_CLEAR;
    case Terrain.Blocked: return COLOR_BLOCKED;
    case Terrain.Water: return COLOR_WATER;
    default: return COLOR_CLEAR;
  }
}

/**
 * Blend the ore gold over a base terrain color by ore density. `oreBails` is the
 * cell's ore amount; `maxBails` normalizes it to a 0..1 blend factor (capped).
 * Zero ore returns the base color unchanged. Pure — the core of the ore tint.
 */
export function tintOre(base: Rgb, oreBails: number, maxBails: number): Rgb {
  if (oreBails <= 0 || maxBails <= 0) return base;
  const t = Math.min(1, oreBails / maxBails);
  return [
    Math.round(base[0] + (COLOR_ORE[0] - base[0]) * t),
    Math.round(base[1] + (COLOR_ORE[1] - base[1]) * t),
    Math.round(base[2] + (COLOR_ORE[2] - base[2]) * t),
  ];
}

/**
 * The fully-resolved minimap color for one cell: terrain base tinted by ore.
 * `maxOre` is the normalization ceiling for the ore blend (e.g. a typical full
 * cell's bail count). Pure convenience over {@link terrainColor} + {@link tintOre}.
 */
export function cellColor(terrainCode: number, oreBails: number, maxOre: number): Rgb {
  return tintOre(terrainColor(terrainCode), oreBails, maxOre);
}

/**
 * The integer pixel size (scale + centered offset) of a `mapW x mapH` cell grid
 * drawn into a `canvasW x canvasH` minimap, preserving aspect ratio. The map is
 * scaled by an INTEGER-agnostic float `scale` (so it fills as much as possible)
 * and centered; `offsetX/offsetY` are the letterbox margins. Pure.
 */
export interface MinimapLayout {
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly drawW: number;
  readonly drawH: number;
}

/** Compute the aspect-preserving fit of a map grid inside the minimap canvas. */
export function minimapLayout(
  mapW: number,
  mapH: number,
  canvasW: number,
  canvasH: number,
): MinimapLayout {
  const safeW = Math.max(1, mapW);
  const safeH = Math.max(1, mapH);
  const scale = Math.min(canvasW / safeW, canvasH / safeH);
  const drawW = scale * safeW;
  const drawH = scale * safeH;
  const offsetX = (canvasW - drawW) / 2;
  const offsetY = (canvasH - drawH) / 2;
  return { scale, offsetX, offsetY, drawW, drawH };
}

/** Project a map cell to a minimap-canvas pixel (top-left of the cell's rect). */
export function cellToMinimap(cellX: number, cellY: number, layout: MinimapLayout): { px: number; py: number } {
  return {
    px: layout.offsetX + cellX * layout.scale,
    py: layout.offsetY + cellY * layout.scale,
  };
}

/**
 * Inverse of {@link cellToMinimap}: a minimap-canvas pixel back to a map cell,
 * clamped into [0, mapW) x [0, mapH). Used to convert a minimap click/drag to the
 * cell the camera should recenter on. Pure.
 */
export function minimapToCell(
  px: number,
  py: number,
  layout: MinimapLayout,
  mapW: number,
  mapH: number,
): { cellX: number; cellY: number } {
  const cx = Math.floor((px - layout.offsetX) / layout.scale);
  const cy = Math.floor((py - layout.offsetY) / layout.scale);
  return {
    cellX: Math.max(0, Math.min(mapW - 1, cx)),
    cellY: Math.max(0, Math.min(mapH - 1, cy)),
  };
}

/**
 * The camera viewport rectangle in minimap-canvas pixels, from the four visible
 * WORLD-cell corners the renderer reports (top-left, top-right, bottom-left,
 * bottom-right of the screen). We take the bounding box of those cells and project
 * it. Returns null if the box is degenerate. Pure — the DOM layer supplies the
 * corners via renderer.pickCell at the screen corners.
 */
export interface CellPoint { readonly x: number; readonly y: number; }

export function viewportRect(
  corners: readonly CellPoint[],
  layout: MinimapLayout,
): { x: number; y: number; w: number; h: number } | null {
  if (corners.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of corners) {
    if (c.x < minX) minX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.x > maxX) maxX = c.x;
    if (c.y > maxY) maxY = c.y;
  }
  if (!Number.isFinite(minX) || maxX < minX || maxY < minY) return null;
  const tl = cellToMinimap(minX, minY, layout);
  const br = cellToMinimap(maxX + 1, maxY + 1, layout);
  // Clamp the projected rect to the map's letterboxed DRAW area. The visible corners the renderer
  // reports can lie beyond the map edge (a camera panned so the map fills only part of the screen),
  // which would otherwise project the viewport rect into the black letterbox margins (e.g. a
  // negative y on a map drawn below the canvas top). Intersecting with the draw rect keeps the
  // rectangle over the visible portion of the map only, preserving its correct on-map position.
  const drawL = layout.offsetX;
  const drawT = layout.offsetY;
  const drawR = layout.offsetX + layout.drawW;
  const drawB = layout.offsetY + layout.drawH;
  const left = Math.max(drawL, Math.min(tl.px, drawR));
  const top = Math.max(drawT, Math.min(tl.py, drawB));
  const right = Math.max(drawL, Math.min(br.px, drawR));
  const bottom = Math.max(drawT, Math.min(br.py, drawB));
  return { x: left, y: top, w: Math.max(1, right - left), h: Math.max(1, bottom - top) };
}

// ---------------------------------------------------------------------------
// FOG OF WAR on the minimap (Stage 3).
//
// The radar respects the SAME per-cell fog states the world shroud does, for the
// LOCAL player: Unexplored -> painted the solid shroud color (dark); Explored (seen
// before, not in sight now) -> the terrain color DIMMED toward the shroud; Visible ->
// full brightness. Entity DOTS follow the render entity-skip rule: own dots always
// draw; a non-owned (enemy/neutral) dot draws only on a currently-Visible cell (so a
// remembered explored area shows terrain but not live enemy positions). The `?fog=0`
// debug toggle disables all of this (every cell Visible) via `enabled === false`.
//
// These are the PURE pieces (color math + the dot gate) so they unit-test without a
// canvas; the DOM/canvas compositing that consumes them lives in minimapView.ts. We
// reuse the render layer's {@link FogCellState} enum so the sim/render/minimap all
// speak one visibility vocabulary.

/**
 * A read-only per-cell fog query for the minimap, for the LOCAL player. The DOM view
 * builds it over the sim world's fog grids (isCellVisible / isCellExplored). `enabled`
 * false is the `?fog=0` path (everything Visible, no darkening/skipping).
 */
export interface MinimapFog {
  readonly enabled: boolean;
  /** The local player's fog state at a cell (out-of-bounds -> Unexplored). */
  cellState(cellX: number, cellY: number): FogCellState;
}

/** A MinimapFog that reveals everything (the `?fog=0` / no-fog default). */
export const MINIMAP_NO_FOG: MinimapFog = {
  enabled: false,
  cellState: () => FogCellState.Visible,
};

/** The solid shroud color the minimap paints over unexplored cells (near-black). */
export const MINIMAP_SHROUD: Rgb = [5, 6, 10];
/**
 * How far an EXPLORED (remembered) cell is blended toward the shroud (0=none,1=full). Derived
 * from the render layer's {@link EXPLORED_ALPHA} so the radar and world shroud CANNOT drift:
 * shroud-only fog makes this 0, so explored radar cells render at the base terrain color (only
 * Unexplored is the shroud color). If EXPLORED_ALPHA ever changes, this tracks it in lockstep.
 */
export const MINIMAP_EXPLORED_MIX = EXPLORED_ALPHA;

/**
 * Apply a fog state to a minimap terrain color for the LOCAL player. Pure — the single
 * source of the radar's look under SHROUD-ONLY fog:
 *   * Visible    -> `base` unchanged (full brightness).
 *   * Explored   -> `base` blended {@link MINIMAP_EXPLORED_MIX}=0 toward the shroud, i.e. the
 *     base terrain color unchanged (remembered ground stays full-bright — no vision circles).
 *   * Unexplored -> the solid {@link MINIMAP_SHROUD} color (dark, terrain hidden).
 * Locked to the world shroud's EXPLORED_ALPHA (shroud-only) and opaque-unexplored tiles.
 */
export function fogTint(base: Rgb, state: FogCellState): Rgb {
  switch (state) {
    case FogCellState.Visible:
      return base;
    case FogCellState.Explored: {
      const t = MINIMAP_EXPLORED_MIX;
      return [
        Math.round(base[0] + (MINIMAP_SHROUD[0] - base[0]) * t),
        Math.round(base[1] + (MINIMAP_SHROUD[1] - base[1]) * t),
        Math.round(base[2] + (MINIMAP_SHROUD[2] - base[2]) * t),
      ];
    }
    default:
      return MINIMAP_SHROUD;
  }
}

/**
 * Should an entity DOT be painted on the minimap, given the local player's fog, whether
 * the entity is the local player's own, and its cell? Pure — mirrors the render layer's
 * `shouldDrawEntity`: own dots always draw; a non-owned dot draws only on a currently-
 * Visible cell; when fog is disabled everything draws.
 */
export function shouldDrawDot(
  fog: MinimapFog,
  isLocalOwned: boolean,
  cellX: number,
  cellY: number,
): boolean {
  if (!fog.enabled) return true;
  if (isLocalOwned) return true;
  return fog.cellState(cellX, cellY) === FogCellState.Visible;
}

/**
 * Should a non-owned entity DOT be painted, gating on ANY cell of a multi-cell FOOTPRINT
 * (anchor `cellX,cellY`, size `fw x fh`) being currently Visible — not just the origin cell.
 * The sim reveals from EVERY footprint cell, so a large enemy building should show on the
 * radar as soon as any part of it is under sight, and vanish only when its whole footprint
 * falls out of sight — matching the world reveal. Own dots always draw; fog-disabled draws
 * everything. `fw`/`fh` default to 1 for units, collapsing to {@link shouldDrawDot}. Pure.
 */
export function shouldDrawDotFootprint(
  fog: MinimapFog,
  isLocalOwned: boolean,
  cellX: number,
  cellY: number,
  fw: number,
  fh: number,
): boolean {
  if (!fog.enabled) return true;
  if (isLocalOwned) return true;
  for (let dy = 0; dy < fh; dy++) {
    for (let dx = 0; dx < fw; dx++) {
      if (fog.cellState(cellX + dx, cellY + dy) === FogCellState.Visible) return true;
    }
  }
  return false;
}
