// TMP tiles -> terrain tile atlas conversion for the dev asset server (pure).
//
// Given a set of parsed TMP tiles (each a 60x30 diamond raster of palette indices,
// PLUS optional "extra" overlay graphics that carry cliff faces / tall slope art)
// and an isotemp palette, packs every tile into one RGBA atlas and records per-tile
// rects + a draw ANCHOR + slope metadata (height, rampType) for the renderer.
// Palette index 0 is transparent (outside the diamond / outside the overlay).
//
// CLIFF FACES (the "black cliff" fix)
// -----------------------------------
// An RA2 cliff/slope tile's visible art is NOT just the 60x30 diamond: the cliff
// FACE (the vertical rock wall that drops from a raised cell to the ground) lives
// in the tile's `extra` overlay, whose screen offset can extend far ABOVE and
// BELOW the diamond box (verified on real cliff01.tem/.urb: the face reaches up to
// ~54px below and ~60px above the diamond). The old pipeline packed ONLY the
// diamond and dropped `extra`, so every cliff cell rendered as a transparent void
// over black — the large solid-black chunks along every cliff line. We now
// COMPOSITE the diamond and its extra overlay into ONE expanded raster spanning
// their union, and record where the diamond's own top-left sits inside that raster
// (`anchorX`/`anchorY`) so the renderer can place the quad correctly.
//
// GUTTER EDGE-EXTRUSION (the "speckle" fix)
// -----------------------------------------
// Tiles are packed with a 1px gutter so bilinear/nearest sampling at a rect's edge
// never bleeds a NEIGHBOUR tile's pixels in. But a plain (zeroed) gutter is fully
// transparent, and at exact rect boundaries nearest-neighbour sampling can land on
// that transparent gutter row/column, punching 1px speckles ('-'/'^' marks) along
// tile edges. We EXTRUDE each tile's border pixels one texel into the surrounding
// gutter so an edge sample reads the tile's own border colour instead of a void.
//
// The caller (assetPlugin) discovers which TMP files the loaded map references and
// decodes their tiles; this module is the pure pack-and-resolve step so it can be
// reasoned about and (with synthetic tiles) unit-tested.

import type { Palette } from '@vanguard/formats';
import type { TmpTile } from '@vanguard/formats';
import { packAtlas, type PackInput } from './atlas.js';

/**
 * One tile to pack: its template/sub-tile ids, a composited raster (diamond +
 * optional cliff-face overlay), the raster dims, the draw anchor (where the
 * tile's diamond top-left sits inside the raster), and slope meta.
 */
export interface TerrainTileInput {
  readonly tileIndex: number;
  readonly subTile: number;
  /** Composited raster width (>= 60; wider when a cliff face juts sideways). */
  readonly width: number;
  /** Composited raster height (>= 30; taller when a cliff face drops/rises). */
  readonly height: number;
  /** Palette-indexed raster, row-major, length `width*height`. */
  readonly bitmap: Uint8Array;
  /**
   * X of the tile's DIAMOND top-left within the raster. The renderer places the
   * quad so this point lands at the cell's screen origin. 0 unless a cliff face
   * extends left of the diamond.
   */
  readonly anchorX: number;
  /** Y of the tile's diamond top-left within the raster (>0 when art rises above). */
  readonly anchorY: number;
  readonly cellHeight: number;
  readonly rampType: number;
}

/** Packed terrain result: atlas dims + RGBA + per-tile rects/anchors/meta. */
export interface ConvertedTerrain {
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly atlasWidth: number;
  readonly atlasHeight: number;
  readonly atlasRgba: Uint8Array;
  readonly tiles: readonly {
    readonly tileIndex: number;
    readonly subTile: number;
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
    /** Diamond top-left X within the tile's atlas rect (for draw placement). */
    readonly anchorX: number;
    /** Diamond top-left Y within the tile's atlas rect. */
    readonly anchorY: number;
    readonly height: number;
    readonly rampType: number;
  }[];
}

/**
 * Build a {@link TerrainTileInput} from a parsed {@link TmpTile}, compositing the
 * tile's diamond raster with its `extra` overlay (cliff face / tall slope art)
 * into one raster spanning their union.
 *
 * The diamond occupies `[0,tileWidth) x [0,tileHeight)` in the tile's own local
 * frame. The extra overlay is placed at the offset XCC uses: `(extra.x - tile.x,
 * extra.y - tile.y)` relative to the diamond top-left (both `extra.(x,y)` and
 * `tile.(x,y)` are screen offsets from the tile block origin, so their difference
 * is the overlay's placement relative to the diamond). The composited raster is
 * the union bounding box; `anchorX/anchorY` record where the diamond top-left ends
 * up inside it.
 */
export function tileInputFromTmp(
  tileIndex: number,
  subTile: number,
  tile: TmpTile,
  tileWidth: number,
  tileHeight: number,
): TerrainTileInput {
  const extra = tile.extra;
  // Diamond box in local coords: origin (0,0), size tileWidth x tileHeight.
  // Extra box (when present) at its relative offset.
  let minX = 0;
  let minY = 0;
  let maxX = tileWidth;
  let maxY = tileHeight;
  let relX = 0;
  let relY = 0;
  if (extra && extra.width > 0 && extra.height > 0) {
    relX = extra.x - tile.x;
    relY = extra.y - tile.y;
    minX = Math.min(minX, relX);
    minY = Math.min(minY, relY);
    maxX = Math.max(maxX, relX + extra.width);
    maxY = Math.max(maxY, relY + extra.height);
  }
  const width = maxX - minX;
  const height = maxY - minY;
  const anchorX = -minX || 0; // diamond top-left X inside the raster (normalize -0)
  const anchorY = -minY || 0;

  const bitmap = new Uint8Array(width * height);
  // Composite the diamond first (its transparent index-0 pixels are skipped).
  for (let py = 0; py < tileHeight; py++) {
    for (let px = 0; px < tileWidth; px++) {
      const v = tile.bitmap[py * tileWidth + px]!;
      if (v === 0) continue;
      bitmap[(py + anchorY) * width + (px + anchorX)] = v;
    }
  }
  // Composite the extra overlay ON TOP (cliff faces draw over the diamond where
  // they overlap; index 0 is transparent so ground shows through elsewhere).
  if (extra && extra.width > 0 && extra.height > 0) {
    const ox = relX + anchorX;
    const oy = relY + anchorY;
    for (let py = 0; py < extra.height; py++) {
      for (let px = 0; px < extra.width; px++) {
        const v = extra.bitmap[py * extra.width + px]!;
        if (v === 0) continue;
        bitmap[(py + oy) * width + (px + ox)] = v;
      }
    }
  }

  return {
    tileIndex,
    subTile,
    width,
    height,
    bitmap,
    anchorX,
    anchorY,
    cellHeight: tile.height,
    rampType: tile.rampType,
  };
}

/** The base RA2 cell diamond footprint (one iso cell), reported by the result. */
const BASE_TILE_W = 60;
const BASE_TILE_H = 30;

/**
 * Pack terrain tiles into one RGBA atlas. Tiles can now differ in size (cliff
 * tiles are taller/wider than the base 60x30 diamond), so each input carries its
 * own `width`/`height`. `tileWidth`/`tileHeight` in the result report the BASE
 * cell diamond footprint (60x30) — the per-cell screen size the projection uses,
 * independent of a tile's tall cliff art. `padding` gutters tiles (default 1) and
 * each tile's border pixels are EXTRUDED into that gutter to kill edge-sampling
 * speckles. Index 0 stays transparent.
 */
export function convertTilesToAtlas(
  inputs: readonly TerrainTileInput[],
  palette: Palette,
  padding = 1,
): ConvertedTerrain {
  const tileWidth = BASE_TILE_W;
  const tileHeight = BASE_TILE_H;

  const packInputs: PackInput[] = inputs.map((t) => ({ w: t.width, h: t.height }));
  const pack = packAtlas(packInputs, padding);

  const atlasRgba = new Uint8Array(pack.width * pack.height * 4);
  const tiles: ConvertedTerrain['tiles'] = inputs.map((t, i) => {
    const rect = pack.rects[i]!;
    // Paint the composited raster into the atlas.
    for (let py = 0; py < t.height; py++) {
      for (let px = 0; px < t.width; px++) {
        const idx = t.bitmap[py * t.width + px]!;
        if (idx === 0) continue; // transparent
        const ax = rect.x + px;
        const ay = rect.y + py;
        const dst = (ay * pack.width + ax) * 4;
        const c = palette.color(idx);
        atlasRgba[dst] = c.r;
        atlasRgba[dst + 1] = c.g;
        atlasRgba[dst + 2] = c.b;
        atlasRgba[dst + 3] = 0xff;
      }
    }
    // Edge-extrude the tile's border pixels into the 1px gutter (only when there
    // is a gutter). Replicates the outermost opaque pixels outward so a nearest
    // sample at the rect boundary reads the tile's own colour, not a void.
    if (padding > 0) {
      extrudeBorder(atlasRgba, pack.width, rect.x, rect.y, t.width, t.height);
    }
    return {
      tileIndex: t.tileIndex,
      subTile: t.subTile,
      x: rect.x,
      y: rect.y,
      w: rect.w,
      h: rect.h,
      anchorX: t.anchorX,
      anchorY: t.anchorY,
      height: t.cellHeight,
      rampType: t.rampType,
    };
  });

  return {
    tileWidth,
    tileHeight,
    atlasWidth: pack.width,
    atlasHeight: pack.height,
    atlasRgba,
    tiles,
  };
}

/**
 * Extrude the 1px border of an already-painted tile rect one texel outward into
 * the surrounding gutter, copying whole RGBA texels (including alpha). This makes
 * an edge-boundary nearest sample read the tile's own border pixel instead of the
 * transparent gutter, eliminating the 1px speckles along tile edges. Corners are
 * filled diagonally. The gutter is assumed to be at least 1px on every side (the
 * packer's `padding`); writes are clamped to the atlas bounds defensively.
 */
export function extrudeBorder(
  rgba: Uint8Array,
  atlasWidth: number,
  rx: number,
  ry: number,
  w: number,
  h: number,
): void {
  const atlasHeight = rgba.length / 4 / atlasWidth;
  const copy = (sx: number, sy: number, dx: number, dy: number): void => {
    if (dx < 0 || dy < 0 || dx >= atlasWidth || dy >= atlasHeight) return;
    const s = (sy * atlasWidth + sx) * 4;
    const d = (dy * atlasWidth + dx) * 4;
    rgba[d] = rgba[s]!;
    rgba[d + 1] = rgba[s + 1]!;
    rgba[d + 2] = rgba[s + 2]!;
    rgba[d + 3] = rgba[s + 3]!;
  };
  // Top and bottom rows.
  for (let px = 0; px < w; px++) {
    copy(rx + px, ry, rx + px, ry - 1);
    copy(rx + px, ry + h - 1, rx + px, ry + h);
  }
  // Left and right columns.
  for (let py = 0; py < h; py++) {
    copy(rx, ry + py, rx - 1, ry + py);
    copy(rx + w - 1, ry + py, rx + w, ry + py);
  }
  // Four corners.
  copy(rx, ry, rx - 1, ry - 1);
  copy(rx + w - 1, ry, rx + w, ry - 1);
  copy(rx, ry + h - 1, rx - 1, ry + h);
  copy(rx + w - 1, ry + h - 1, rx + w, ry + h);
}
