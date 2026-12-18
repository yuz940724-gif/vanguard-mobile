// The TERRAIN layer: one static mesh of textured diamond quads, built once from
// the map + tile set, plus an ore overlay of tinted diamond decals.
//
// GEOMETRY CHOICE (documented): ONE MERGED BufferGeometry, not per-tile meshes and
// not instancing.
//   * Per-tile Mesh objects would be tens of thousands of draw calls — a non-starter.
//   * Instanced quads share ONE frame's UVs, but our tiles each need DIFFERENT UVs
//     (a different rect in the terrain atlas per tileNum), so instancing would need
//     a per-instance UV attribute anyway — no simpler than a merged mesh and harder
//     to reason about. A single interleaved BufferGeometry with per-vertex position
//     + UV is the clearest fit: the terrain is static (built once, never re-tessellated
//     per frame), all tiles share ONE atlas texture, so it collapses to a SINGLE draw
//     call. That is the standard approach for a static iso tile floor.
// Depth: terrain is drawn first (renderOrder 0) into an orthographic scene with the
// painter's algorithm handled by vertex Z derived from the cell's depthKey, so a
// raised tile still overlaps the tile behind it correctly. The entity layer draws
// after with a higher renderOrder.
//
// ORE OVERLAY (v1): a small tinted diamond sprite per ore-bearing cell, its opacity
// scaled by bail count (fuller cells read denser). Kept as a second merged mesh so
// it can be toggled/updated independently of the static floor. It is a deliberately
// simple stand-in for the real animated ore overlay art (FIDELITY).

import * as THREE from 'three';
import type { TerrainTile, TerrainTileSet } from '../assets/types.js';
import { cellToScreen, depthKey, HALF_TILE_H, HALF_TILE_W } from '../iso/transform.js';
import { TextureCache } from './textures.js';

/** The minimal map view the terrain builder needs (a SimMapData-compatible shape). */
export interface TerrainMapView {
  readonly width: number;
  readonly height: number;
  /** Row-major terrain passability codes (unused for drawing; documents the grid). */
  readonly cells: Uint8Array;
  /**
   * Per-cell tile template id, row-major (y*width+x), matching a map's IsoMapPack
   * tileNum. When omitted the builder falls back to the tile set's first tile for
   * every in-map cell so a floor still renders during bring-up.
   */
  readonly tileNum?: Uint16Array;
  /** Per-cell sub-tile index, row-major. Defaults to 0 per cell when omitted. */
  readonly subTile?: Uint8Array;
  /** Per-cell height LEVEL, row-major. Defaults to 0 (flat) when omitted. */
  readonly heightLevel?: Uint8Array;
  /** Per-cell ore bail count (0..12), row-major. Optional. */
  readonly oreByCell?: Uint16Array;
}

/**
 * A tile quad's four corners as flat XY pairs, a full RECTANGLE covering the
 * tile's ATLAS RASTER (which may be taller/wider than the 60x30 diamond for cliff
 * tiles) — NOT an inset diamond.
 *
 * WHY A RECT, NOT A DIAMOND: a TMP tile rasterizes to a 60x30 diamond whose
 * OPAQUE pixels touch the bounding-box edges only at the diamond tips (mid-top,
 * mid-left/right at the widest scanline, mid-bottom) — the rect's four *corners*
 * are transparent. If the quad is itself a diamond mapped to the rect's mid-edge
 * texels, three of those four sample points land on transparent boundary texels
 * (the widest diamond row is h/2-1, and the bottom tip sits a row shy of the rect
 * edge), so alphaTest discards nearly the whole tile and the floor renders black.
 * Drawing the FULL rect quad UV'd to the FULL atlas rect places every diamond
 * pixel exactly and lets the transparent corners be transparent (alphaTest). The
 * ore decal keeps its diamond shape (it is a solid tint, no atlas sampling).
 *
 * PLACEMENT WITH CLIFF FACES: `(cx, cy)` is the cell's screen center. The tile's
 * DIAMOND top-left sits at `(cx - 30, cy - 15)`; the atlas raster's top-left sits
 * `(anchorX, anchorY)` further up/left of that (the cliff face rises above / juts
 * left). The rect spans the raster's `w x h`, so cliff-face pixels land exactly
 * where the retail engine draws them instead of being cropped to 60x30 (the
 * "black cliff" voids).
 */
function rasterCorners(
  cx: number,
  cy: number,
  w: number,
  h: number,
  anchorX: number,
  anchorY: number,
): number[] {
  // Diamond top-left in screen space, then step back by the anchor to the raster
  // top-left. The diamond top-left is (cx - HALF_TILE_W, cy - HALF_TILE_H).
  const left = cx - HALF_TILE_W - anchorX;
  const top = cy - HALF_TILE_H - anchorY;
  const right = left + w;
  const bottom = top + h;
  return [
    left, top, // top-left
    right, top, // top-right
    right, bottom, // bottom-right
    left, bottom, // bottom-left
  ];
}

/** Look up a tile's atlas rect by (tileIndex, subTile), or the first tile as a fallback. */
function findTile(set: TerrainTileSet, tileIndex: number, subTile: number): TerrainTile | undefined {
  for (const t of set.tiles) {
    if (t.tileIndex === tileIndex && t.subTile === subTile) return t;
  }
  return set.tiles[0];
}

/**
 * The built terrain layer: the floor mesh, the ore mesh, and a dispose(). Both
 * meshes are added to the caller's scene. FLOATS fine — pure draw geometry.
 */
export interface TerrainLayer {
  readonly floor: THREE.Mesh;
  readonly ore: THREE.Mesh | undefined;
  /**
   * Push the LIVE per-cell ore bail counts into the ore-decal mesh so the main-view
   * gold overlay tracks mined-out / regrown fields instead of the frozen load-time
   * snapshot. For each ore quad (built ONCE in {@link buildTerrain} for every cell that
   * carried ore at load — regrowth is no-spread, so that set is stable) it recomputes
   * the quad's four vertex ALPHAS from `oreByCell[cellIdx]`: `0.25 + 0.55*density`
   * (density = min(bails,12)/12) when bails>0, or 0 when depleted. Uploads the color
   * attribute only when some quad's bail count changed since the last call (a per-quad
   * lastBails cache), so an unchanged frame pays no GPU re-upload. No-op when the terrain
   * carried no ore.
   */
  updateOre(oreByCell: Uint16Array): void;
  dispose(): void;
}

/** Per-ore-quad metadata for live {@link TerrainLayer.updateOre} updates. */
interface OreQuad {
  /** Row-major cell index (y*width+x) this quad's ore density is read from. */
  readonly cellIdx: number;
  /** Offset of this quad's FIRST vertex color (r) in the color BufferAttribute array. */
  readonly colorBase: number;
  /** Bail count last uploaded for this quad; skips the GPU re-upload on unchanged frames. */
  lastBails: number;
}

/**
 * Build the terrain layer from a map view + tile set. Emits ONE merged floor mesh
 * (a full-bright textured diamond per ground cell, UV'd into the terrain atlas) and,
 * when the map carries ore, ONE merged ore-decal mesh. Screen Y is negated into the
 * three.js +Y-up world so the iso projection (which grows downward) lands right-side
 * up under an orthographic camera; Z carries the painter's depth.
 */
export function buildTerrain(map: TerrainMapView, set: TerrainTileSet, textures: TextureCache): TerrainLayer {
  const atlasTex = textures.terrainAtlas(set);
  const aw = set.atlas.width;
  const ah = set.atlas.height;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vbase = 0;

  const orePositions: number[] = [];
  const oreColors: number[] = [];
  const oreIndices: number[] = [];
  const oreQuads: OreQuad[] = [];
  let ovbase = 0;
  let hasOre = false;

  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const idx = y * map.width + x;
      const tileIndex = map.tileNum ? map.tileNum[idx]! : (set.tiles[0]?.tileIndex ?? 0);
      // OFF-MAP EXTERIOR: cells outside the map diamond keep the 0xffff sentinel
      // (interior clear ground was substituted server-side). Draw NOTHING — the
      // scene clear color is the map border, like retail. Painting the tiles[0]
      // fallback here filled the void with repeating grass and left black-diamond
      // holes at the boundary parity cells.
      if (map.tileNum && tileIndex === 0xffff) continue;
      const subTile = map.subTile ? map.subTile[idx]! : 0;
      const z = map.heightLevel ? map.heightLevel[idx]! : 0;
      const tile = findTile(set, tileIndex, subTile);
      if (!tile || tile.w === 0 || tile.h === 0) continue;

      const p = cellToScreen(x, y, z);
      const depth = depthKey(x, y);
      const anchorX = tile.anchorX ?? 0;
      const anchorY = tile.anchorY ?? 0;
      const corners = rasterCorners(p.sx, p.sy, tile.w, tile.h, anchorX, anchorY);
      // Four vertices: (top-left, top-right, bottom-right, bottom-left). three.js
      // +Y up -> negate screen sy.
      for (let c = 0; c < 4; c++) {
        positions.push(corners[c * 2]!, -corners[c * 2 + 1]!, depth * 1e-3);
      }
      // Atlas UVs for the FULL tile rect, corner-to-corner (the quad is the tile's
      // bounding box, so the whole diamond raster is sampled and the transparent
      // corners fall through alphaTest). flipY is OFF on the DataTexture, so the
      // atlas data's row 0 (its TOP row, where the packer starts) sits at V=0:
      // sample V directly — the quad's top corners take v0 (the rect's top row).
      // Emitting 1-v here samples the vertical MIRROR of the atlas (every tile
      // reads some other tile's pixels or gutter) — pinned by the UV test.
      const u0 = tile.x / aw;
      const u1 = (tile.x + tile.w) / aw;
      const v0 = tile.y / ah;
      const v1 = (tile.y + tile.h) / ah;
      // top-left, top-right, bottom-right, bottom-left of the atlas rect.
      uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
      indices.push(vbase, vbase + 1, vbase + 2, vbase, vbase + 2, vbase + 3);
      vbase += 4;

      // Ore decal for this cell.
      const bails = map.oreByCell ? map.oreByCell[idx]! : 0;
      if (bails > 0) {
        hasOre = true;
        // A smaller diamond, opacity by density; drawn slightly above the floor depth.
        const s = 0.6; // decal fraction of the tile diamond
        const oc = [
          p.sx, p.sy - HALF_TILE_H * s,
          p.sx + HALF_TILE_W * s, p.sy,
          p.sx, p.sy + HALF_TILE_H * s,
          p.sx - HALF_TILE_W * s, p.sy,
        ];
        const density = Math.min(bails, 12) / 12; // 0..1
        // Ore green-gold tint; alpha scales with density via vertex color alpha.
        const cr = 0.55, cg = 0.62, cb = 0.18, ca = 0.25 + 0.55 * density;
        // The color BufferAttribute is itemSize 4 (rgba), so this quad's first
        // vertex color begins at (ovbase * 4) in the flat array; updateOre rewrites
        // the alpha (index +3) of all four vertices from there.
        oreQuads.push({ cellIdx: idx, colorBase: ovbase * 4, lastBails: bails });
        for (let c = 0; c < 4; c++) {
          orePositions.push(oc[c * 2]!, -oc[c * 2 + 1]!, depth * 1e-3 + 5e-4);
          oreColors.push(cr, cg, cb, ca);
        }
        oreIndices.push(ovbase, ovbase + 1, ovbase + 2, ovbase, ovbase + 2, ovbase + 3);
        ovbase += 4;
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  // DoubleSide: the rect corner order combined with the screen-Y negation into the
  // +Y-up world winds the tris clockwise, which the default FrontSide would back-face
  // cull (the whole floor would vanish). The floor is a flat decal viewed head-on, so
  // drawing both sides is correct and free of ordering cost.
  const floorMat = new THREE.MeshBasicMaterial({
    map: atlasTex,
    transparent: true,
    alphaTest: 0.01,
    side: THREE.DoubleSide,
  });
  const floor = new THREE.Mesh(geom, floorMat);
  floor.renderOrder = 0;
  floor.frustumCulled = false;

  let ore: THREE.Mesh | undefined;
  let oreGeom: THREE.BufferGeometry | undefined;
  let oreMat: THREE.MeshBasicMaterial | undefined;
  let oreColorAttr: THREE.BufferAttribute | undefined;
  if (hasOre) {
    oreGeom = new THREE.BufferGeometry();
    oreGeom.setAttribute('position', new THREE.Float32BufferAttribute(orePositions, 3));
    oreColorAttr = new THREE.Float32BufferAttribute(oreColors, 4);
    oreGeom.setAttribute('color', oreColorAttr);
    oreGeom.setIndex(oreIndices);
    // DoubleSide for the same winding reason as the floor (see above).
    oreMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, side: THREE.DoubleSide });
    ore = new THREE.Mesh(oreGeom, oreMat);
    ore.renderOrder = 1;
    ore.frustumCulled = false;
  }

  return {
    floor,
    ore,
    updateOre(oreByCell: Uint16Array): void {
      // No ore mesh (map carried no ore) -> nothing to update.
      if (!oreColorAttr || oreQuads.length === 0) return;
      const colors = oreColorAttr.array as Float32Array;
      let changed = false;
      for (const q of oreQuads) {
        const bails = q.cellIdx < oreByCell.length ? oreByCell[q.cellIdx]! : 0;
        // Skip a quad whose bail count is unchanged since the last upload (keeps a
        // static frame from touching the GPU buffer at all).
        if (bails === q.lastBails) continue;
        q.lastBails = bails;
        changed = true;
        // Depleted -> fully transparent; otherwise density-scaled alpha matching the
        // build-time formula (0.25 + 0.55*density, density = min(bails,12)/12).
        const alpha = bails > 0 ? 0.25 + 0.55 * (Math.min(bails, 12) / 12) : 0;
        // Four vertices, each rgba: the alpha is the 4th component (offset +3).
        colors[q.colorBase + 3] = alpha;
        colors[q.colorBase + 7] = alpha;
        colors[q.colorBase + 11] = alpha;
        colors[q.colorBase + 15] = alpha;
      }
      // Re-upload only when some quad's alpha actually moved this frame.
      if (changed) oreColorAttr.needsUpdate = true;
    },
    dispose(): void {
      geom.dispose();
      floorMat.dispose();
      oreGeom?.dispose();
      oreMat?.dispose();
      // The atlas texture is owned by TextureCache; not disposed here.
    },
  };
}
