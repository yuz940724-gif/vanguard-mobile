// The FOG-OF-WAR render layer: a shroud overlay + the pure per-cell/entity fog rules.
//
// READ-ONLY over the sim: like every render module this NEVER mutates sim state. The
// client resolves the LOCAL player's two fog bit-grids (explored + visible) off the sim
// World and hands the renderer a {@link FogView} — a pure per-cell membership query. The
// renderer draws a dark shroud ONLY over never-seen (Unexplored) cells and (via the pure
// helpers here) skips enemy entities the local player cannot currently see.
//
// SHROUD-ONLY FOG (RA2 fidelity): retail RA2 has NO "explored dim" wash. Once a cell has
// been seen it renders at FULL brightness forever; the only dark thing on the map is the
// never-seen shroud. So Explored is a full-bright state (identical to Visible for terrain);
// there are NO vision/influence circles darkening remembered ground.
//
// THREE VISIBILITY STATES (per cell, for the LOCAL player)
//   * Unexplored — never seen. Drawn as a SOLID dark shroud tile; terrain + everything on
//     it is hidden.
//   * Explored (not currently visible) — seen before, not in sight now. Terrain shows at
//     FULL brightness (NO dark wash — shroud-only fog), but NO enemy entities are drawn
//     (you see the last-known EMPTY ground, not live enemy positions).
//   * Visible — in a friendly unit/building's sight this tick. Full brightness, all
//     entities drawn.
//
// SHROUD IMPLEMENTATION (documented choice): ONE screen-space RECTANGLE OVERLAY covering the
// map's bounding box, textured by a per-cell LUMINANCE/ALPHA texture (one texel per cell),
// LINEAR-filtered so the boundary feathers smoothly over ~1 cell on the GPU. Rebuilt cheaply
// per tick by re-uploading the texel buffer (no geometry churn).
//   * WHY the rect overlay over per-cell diamond quads: the authored map IS an iso diamond,
//     but the screen->cell map is a plain AFFINE (linear) transform (see iso/transform.ts), so
//     UVs are LINEAR in screen position. A single quad with per-vertex UVs computed from that
//     affine map therefore samples the per-cell texture EXACTLY on the staggered iso grid — no
//     shader needed (linear-in-position UVs interpolate exactly). LINEAR texture filtering
//     feathers boundaries the same way, but WITHOUT the seams the old per-cell diamond mesh
//     produced: iso diamonds do NOT tile the plane (the square gaps between diamond rows were
//     only covered by neighbour rows at full opacity), so per-corner alpha left a dense black
//     zigzag / checkerboard over explored-dim areas. The rect overlay has no seams: it is one
//     continuous surface, and the texture carries every cell's level.
//   * The texture value at a texel is TRANSPARENCY (see {@link fogTexel}): 0 = opaque shroud
//     (unexplored), {@link VISIBLE_TEXEL} = 1 = fully transparent (BOTH visible and explored —
//     shroud-only fog has no middle level). The material's per-fragment alpha is (1 - sampled
//     transparency), so a texel of 1 draws nothing and a texel of 0 draws solid shroud.
//   * MAP EXTERIOR stays dark: cells outside the map are Unexplored (transparency 0 / opaque),
//     and the texture is ClampToEdge with an opaque border, so the LINEAR filter never bleeds a
//     bright halo past the map edge; anything sampled beyond the quad clamps to the opaque edge.
//
// ONE level drives the texture: Unexplored is opaque, and BOTH Explored and Visible are fully
// transparent (shroud-only fog — no explored wash). These come from the SAME pure helpers
// ({@link shroudAlpha} / {@link fogTexel}) the minimap and tests share.

import * as THREE from 'three';
import { cellToScreen, HALF_TILE_H, HALF_TILE_W } from '../iso/transform.js';

/** Per-cell fog state for the LOCAL player. Stable int encoding (used as array index). */
export enum FogCellState {
  /** Never seen — solid shroud. */
  Unexplored = 0,
  /** Seen before, not in sight now — full-bright terrain (shroud-only fog), no live enemies. */
  Explored = 1,
  /** In sight this tick — full brightness. */
  Visible = 2,
}

/**
 * The read-only fog query the renderer draws from. The client implements it over the
 * LOCAL player's sim fog grids (isCellVisible / isCellExplored). `enabled` lets the client
 * globally disable fog (the `?fog=0` debug toggle) — when false the renderer treats every
 * in-bounds cell as {@link FogCellState.Visible} and draws no shroud.
 */
export interface FogView {
  /** Map dimensions (cells). */
  readonly width: number;
  readonly height: number;
  /** True when fog is active; false makes everything Visible (debug `?fog=0`). */
  readonly enabled: boolean;
  /**
   * A monotonically-increasing version the client bumps whenever the underlying fog grids
   * change (typically once per sim tick). The renderer dirty-checks it to re-upload the
   * shroud texture only when the fog actually changed. Omit for a static view (rebuild every
   * call).
   */
  readonly version?: number;
  /** The local player's fog state at a cell. Out-of-bounds should return Unexplored. */
  cellState(cellX: number, cellY: number): FogCellState;
}

/** A FogView that reveals everything (fog disabled): the `?fog=0` / no-fog default. */
export const NO_FOG: FogView = {
  width: 0,
  height: 0,
  enabled: false,
  cellState: () => FogCellState.Visible,
};

/**
 * Shroud darkness ALPHA for a cell state (0 = draw nothing / fully bright). Pure — the
 * single source of the shroud level, unit-tested.
 *   * Visible   -> 0    (no shroud)
 *   * Explored  -> {@link EXPLORED_ALPHA} = 0 (SHROUD-ONLY fog: remembered terrain is full-bright)
 *   * Unexplored-> 1    (opaque black — solid shroud, the ONLY dark state)
 * When fog is disabled every state resolves to Visible upstream, so this returns 0.
 */
// SHROUD-ONLY fog (RA2 fidelity): explored ground renders identical to visible — no dark wash,
// no vision circles. Only never-seen (Unexplored) cells draw the shroud.
export const EXPLORED_ALPHA = 0;
export function shroudAlpha(state: FogCellState): number {
  switch (state) {
    case FogCellState.Visible: return 0;
    case FogCellState.Explored: return EXPLORED_ALPHA;
    default: return 1; // Unexplored
  }
}

/**
 * The shroud alpha at a single grid CELL for a fog view. Out-of-bounds cells are treated as
 * Unexplored (alpha 1) so the shroud stays opaque right up to and past the map edge (no bright
 * halo leaking off-map). Pure.
 */
export function cellShroudAlpha(view: FogView, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= view.width || y >= view.height) return 1;
  return shroudAlpha(view.cellState(x, y));
}

/**
 * The fog TEXTURE value (TRANSPARENCY) at a cell state — the per-texel byte uploaded to the
 * shroud overlay texture. It is the COMPLEMENT of {@link shroudAlpha}: 1 = fully transparent
 * (the shroud draws nothing), 0 = fully opaque shroud. LINEAR filtering interpolates these
 * cell values across the quad, so the material's fragment alpha = (1 - sampled value) feathers
 * the boundary over ~1 cell with NO seams (unlike per-cell diamonds). Pure — the level
 * derivation the texture upload + tests share.
 *   * Visible    -> 1                       (fully transparent)
 *   * Explored   -> 1 - {@link EXPLORED_ALPHA} = 1 (full-bright: shroud-only fog, no wash)
 *   * Unexplored -> 0                       (opaque shroud)
 */
export const VISIBLE_TEXEL = 1;
export function fogTexel(state: FogCellState): number {
  return 1 - shroudAlpha(state);
}

/**
 * The fog texture value at a grid CELL (byte-domain complement of {@link cellShroudAlpha}):
 * out-of-bounds cells clamp to 0 (opaque) so the map EXTERIOR stays dark. Pure.
 */
export function cellFogTexel(view: FogView, x: number, y: number): number {
  return 1 - cellShroudAlpha(view, x, y);
}

/**
 * Should an ENEMY-or-neutral entity at (cellX,cellY) be DRAWN, given the local player's
 * fog and whether the entity is the local player's own? Pure — the entity-layer skip rule.
 *
 * RULES (matching retail):
 *   * The local player's OWN entities are ALWAYS drawn (you always see your own units).
 *   * A non-owned entity is drawn ONLY when its cell is currently {@link FogCellState.Visible}.
 *     Under Explored (remembered) or Unexplored fog an enemy is hidden — you see the last-
 *     known empty ground, not live enemy positions (no "ghost" buildings in v1; retail keeps
 *     explored ENEMY BUILDINGS as a static memory, a documented deferral — see module note).
 *   * When fog is disabled (`view.enabled === false`) everything is drawn.
 *
 * FIDELITY: retail remembers ENEMY STRUCTURES you have scouted (they persist greyed under
 * explored fog until re-sighted). v1 hides ALL non-visible enemies (buildings included);
 * the remembered-structure snapshot is a deferred polish. Units are correctly hidden either
 * way (retail never remembers a mobile unit's position).
 */
export function shouldDrawEntity(
  view: FogView,
  isLocalOwned: boolean,
  cellX: number,
  cellY: number,
): boolean {
  if (!view.enabled) return true;
  if (isLocalOwned) return true;
  return view.cellState(cellX, cellY) === FogCellState.Visible;
}

/**
 * Footprint-aware {@link shouldDrawEntity} for a multi-cell building: draw a non-owned
 * building when ANY cell of its `w x h` foundation (origin at `cellX,cellY`) is currently
 * {@link FogCellState.Visible}, not only the origin cell.
 *
 * WHY: the sim reveals fog from EVERY footprint cell of a building, so a large enemy
 * structure whose visible body is under a friendly unit's sight should be drawn even when
 * its top-left origin cell is fogged — and one whose origin is barely sighted should not pop
 * fully. Gating on the origin cell alone (the old single-cell path) is inconsistent with the
 * sim's reveal: it hides a building the player can see, and flickers a building on its origin
 * cell. A 1x1 footprint reduces exactly to {@link shouldDrawEntity}. Pure + unit-tested.
 */
export function shouldDrawEntityFootprint(
  view: FogView,
  isLocalOwned: boolean,
  cellX: number,
  cellY: number,
  footW: number,
  footH: number,
): boolean {
  if (!view.enabled) return true;
  if (isLocalOwned) return true;
  const w = footW > 0 ? footW : 1;
  const h = footH > 0 ? footH : 1;
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      if (view.cellState(cellX + dx, cellY + dy) === FogCellState.Visible) return true;
    }
  }
  return false;
}

// --- Affine screen<->cell UV mapping (exact, no shader) ----------------------

/**
 * The screen->cell affine map, returned as CONTINUOUS (fractional) cell coordinates. This is
 * the EXACT inverse of {@link cellToScreen} at z=0 (see iso/transform.ts):
 *   cellX = (sx/HALF_TILE_W + sy/HALF_TILE_H) / 2
 *   cellY = (sy/HALF_TILE_H - sx/HALF_TILE_W) / 2
 * It is AFFINE (linear in sx,sy), which is why plain per-vertex UVs on the shroud quad sample
 * the per-cell texture exactly — no shader needed. Pure — unit-tested against cellToScreen.
 */
export function screenToCellContinuous(sx: number, sy: number): { cellX: number; cellY: number } {
  const u = sx / HALF_TILE_W;
  const v = sy / HALF_TILE_H;
  return { cellX: (u + v) / 2, cellY: (v - u) / 2 };
}

/**
 * A 1-texel OPAQUE border ring is baked around the per-cell fog texture so ClampToEdge samples
 * beyond the map clamp to an opaque (shroud) texel — the map EXTERIOR can never read bright,
 * even where a live map-edge cell is Visible. So the texture is (width+2) x (height+2) texels
 * and cell (cx,cy) lives at texel (cx+1, cy+1).
 */
export const FOG_TEXTURE_BORDER = 1;

/**
 * The fog TEXTURE UV for a screen point, over the BORDERED (width+2)x(height+2) per-cell texture.
 * A cell (cellX,cellY) samples the CENTER of its texel — the +0.5 texel centering — shifted by
 * the {@link FOG_TEXTURE_BORDER} ring: cellToScreen's exact cell center maps to
 * ((cellX + 1 + 0.5)/(width+2), (cellY + 1 + 0.5)/(height+2)). With LINEAR filtering this places
 * each cell's authored level at its texel center and interpolates between centers (feathers over
 * exactly one cell); off-map samples clamp to the opaque border. Pure — the core of the seam-free
 * shroud, unit-tested.
 */
export function screenToFogUv(sx: number, sy: number, width: number, height: number): { u: number; v: number } {
  const { cellX, cellY } = screenToCellContinuous(sx, sy);
  const texW = width + 2 * FOG_TEXTURE_BORDER;
  const texH = height + 2 * FOG_TEXTURE_BORDER;
  return { u: (cellX + FOG_TEXTURE_BORDER + 0.5) / texW, v: (cellY + FOG_TEXTURE_BORDER + 0.5) / texH };
}

/**
 * The screen-space bounding box (min/max sx,sy) of the whole map diamond: the four map corners
 * (0,0),(w,0),(0,h),(w,h) projected via {@link cellToScreen}. The shroud quad spans this box so
 * every cell is inside it. We inflate by one full tile on each side so the LINEAR filter has an
 * opaque border cell to clamp to (map exterior stays dark, no bright edge halo). Pure.
 */
export function mapScreenBounds(width: number, height: number): { minX: number; minY: number; maxX: number; maxY: number } {
  const corners = [
    cellToScreen(0, 0, 0),
    cellToScreen(width, 0, 0),
    cellToScreen(0, height, 0),
    cellToScreen(width, height, 0),
  ];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const c of corners) {
    if (c.sx < minX) minX = c.sx;
    if (c.sx > maxX) maxX = c.sx;
    if (c.sy < minY) minY = c.sy;
    if (c.sy > maxY) maxY = c.sy;
  }
  // Inflate by one tile so the quad's edge falls on off-map (opaque) cells — the LINEAR
  // filter then clamps to the opaque border rather than bleeding the outermost live cell.
  return {
    minX: minX - HALF_TILE_W, maxX: maxX + HALF_TILE_W,
    minY: minY - HALF_TILE_H, maxY: maxY + HALF_TILE_H,
  };
}

/**
 * The shroud overlay layer: ONE screen-space RECTANGLE covering the map's bounding box, textured
 * by a per-cell luminance/alpha texture (one texel per cell, {@link fogTexel} values, LINEAR
 * filtered, ClampToEdge). Per-vertex UVs are computed from the exact affine screen->cell map
 * ({@link screenToFogUv}), so the single quad samples the per-cell texture on the iso grid with
 * NO seams and NO checkerboard (the old per-cell diamond mesh's failure mode). {@link sync}
 * re-uploads the texel buffer only when the fog changed (the caller dirty-checks). Added to the
 * scene ABOVE terrain/entities so it occludes them, below the DOM HUD.
 */
export class ShroudLayer {
  readonly group = new THREE.Group();
  private mesh: THREE.Mesh | undefined;
  private geom: THREE.BufferGeometry | undefined;
  private material: THREE.MeshBasicMaterial | undefined;
  private texture: THREE.DataTexture | undefined;
  private texelBuf: Uint8Array | undefined;
  /** Current MAP dims (cells) the texture/quad were built for; the texture is +2 in each dim. */
  private mapW = 0;
  private mapH = 0;
  /**
   * Shroud RGB color: PURE BLACK (0x000000). This is deliberate and load-bearing for the
   * MONOTONIC-DARKENING guarantee, and MUST NOT be a near-black tint like the void frame.
   *
   * The material blends NORMAL, non-premultiplied: out = src.rgb*src.a + dst.rgb*(1-src.a).
   * At the visible->unexplored feather edge the sampled alpha ramps through partial values in
   * (0,1) while RGB stays constant. With RGB = 0 the fragment contributes `dst.rgb*(1-a)`, i.e.
   * it can only SCALE terrain toward black (perceived luminance strictly non-increasing). With
   * ANY non-zero RGB (e.g. the old 0x0a0a0c) the `src.rgb*src.a` term ADDS a constant tint at
   * partial alpha, which brightens terrain darker than that tint — the warm halo RING seen at
   * the boundary. Pure black removes the additive term entirely, so the overlay only darkens.
   */
  static readonly SHROUD_COLOR = 0x000000;
  /** Z of the shroud quad: above terrain + entities, below the DOM HUD. */
  static readonly SHROUD_Z = 0.95;

  constructor() {
    this.group.renderOrder = 900; // above entities (10..), below the DOM HUD
  }

  /**
   * Rebuild the shroud from the current fog view. Allocates (or reuses) a width x height texel
   * texture, writes {@link fogTexel} for every cell, and re-uploads it (needsUpdate). The quad
   * geometry is (re)built to the map's screen bounds with per-vertex UVs from the affine map.
   * When fog is disabled (`view.enabled === false`) the layer clears. Cheap: one small texel
   * upload per changed tick; geometry only rebuilds when the map dimensions change.
   */
  sync(view: FogView): void {
    if (!view.enabled || view.width <= 0 || view.height <= 0) {
      this.clear();
      return;
    }

    // (Re)allocate the texel texture + quad when the map dimensions change.
    if (!this.texture || this.mapW !== view.width || this.mapH !== view.height) {
      this.buildForDims(view.width, view.height);
    }

    // Write the per-cell transparency into the BORDERED texel buffer (RGBA: we drive ALPHA; RGB
    // is the shroud color so LINEAR filtering blends toward a dark edge, not a bright one). The
    // stored channel is the SHROUD alpha (opaque=255) = 255*cellShroudAlpha. Cell (x,y) lives at
    // texel (x+BORDER, y+BORDER); the border ring was pre-filled opaque in buildForDims and is
    // left untouched here so ClampToEdge samples off-map to an opaque texel.
    const buf = this.texelBuf!;
    const texW = view.width + 2 * FOG_TEXTURE_BORDER;
    const [cr, cg, cb] = [
      (ShroudLayer.SHROUD_COLOR >> 16) & 0xff,
      (ShroudLayer.SHROUD_COLOR >> 8) & 0xff,
      ShroudLayer.SHROUD_COLOR & 0xff,
    ];
    for (let y = 0; y < view.height; y++) {
      for (let x = 0; x < view.width; x++) {
        const alpha = Math.round(cellShroudAlpha(view, x, y) * 255); // 0 visible .. 255 opaque
        const i = ((y + FOG_TEXTURE_BORDER) * texW + (x + FOG_TEXTURE_BORDER)) * 4;
        buf[i] = cr;
        buf[i + 1] = cg;
        buf[i + 2] = cb;
        buf[i + 3] = alpha;
      }
    }
    this.texture!.needsUpdate = true;
  }

  /** (Re)create the bordered DataTexture + quad geometry/material for a given MAP size. */
  private buildForDims(width: number, height: number): void {
    this.clear();
    this.mapW = width;
    this.mapH = height;

    // Bordered texture: (width+2) x (height+2). Pre-fill the whole buffer with the OPAQUE shroud
    // color+alpha so the 1-texel border ring is opaque (and stays so — sync only writes the
    // interior); ClampToEdge then clamps every off-map sample to an opaque texel.
    const texW = width + 2 * FOG_TEXTURE_BORDER;
    const texH = height + 2 * FOG_TEXTURE_BORDER;
    const buf = new Uint8Array(texW * texH * 4);
    const [br, bg, bb] = [
      (ShroudLayer.SHROUD_COLOR >> 16) & 0xff,
      (ShroudLayer.SHROUD_COLOR >> 8) & 0xff,
      ShroudLayer.SHROUD_COLOR & 0xff,
    ];
    for (let i = 0; i < texW * texH; i++) {
      buf[i * 4] = br;
      buf[i * 4 + 1] = bg;
      buf[i * 4 + 2] = bb;
      buf[i * 4 + 3] = 255; // opaque border (interior overwritten each sync)
    }
    const tex = new THREE.DataTexture(buf, texW, texH, THREE.RGBAFormat);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;

    const b = mapScreenBounds(width, height);
    // Quad corners in world XY (screen Y is negated for three.js, matching drawSprite/terrain).
    // Order: bottom-left, bottom-right, top-right, top-left (in SCREEN space; sy grows down).
    const corners: Array<{ sx: number; sy: number }> = [
      { sx: b.minX, sy: b.maxY },
      { sx: b.maxX, sy: b.maxY },
      { sx: b.maxX, sy: b.minY },
      { sx: b.minX, sy: b.minY },
    ];
    const positions: number[] = [];
    const uvs: number[] = [];
    for (const c of corners) {
      positions.push(c.sx, -c.sy, ShroudLayer.SHROUD_Z);
      const { u, v } = screenToFogUv(c.sx, c.sy, width, height);
      uvs.push(u, v);
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setIndex([0, 1, 2, 0, 2, 3]);

    // NORMAL, non-premultiplied alpha blending is REQUIRED for monotonic darkening: the shroud
    // must only ever reduce perceived luminance. Additive blending would ADD the (black) shroud
    // over terrain = a no-op interior but a bright fringe from filtering; premultiplied alpha
    // would double-apply alpha. Pinned explicitly (not relying on the material default) alongside
    // the pure-black SHROUD_COLOR so out = terrain*(1-a) at every feathered edge — darken only.
    const material = new THREE.MeshBasicMaterial({
      map: tex,
      color: 0xffffff, // no tint on the sampled texel RGB (which is already pure black)
      transparent: true,
      blending: THREE.NormalBlending,
      premultipliedAlpha: false,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geom, material);
    mesh.renderOrder = 900;
    mesh.frustumCulled = false;

    this.texelBuf = buf;
    this.texture = tex;
    this.geom = geom;
    this.material = material;
    this.mesh = mesh;
    this.group.add(mesh);
  }

  /** Drop the mesh/geometry/material/texture (rebuild-on-resize or fog-disabled). */
  private clear(): void {
    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh = undefined;
    }
    this.geom?.dispose();
    this.geom = undefined;
    this.material?.dispose();
    this.material = undefined;
    this.texture?.dispose();
    this.texture = undefined;
    this.texelBuf = undefined;
    this.mapW = 0;
    this.mapH = 0;
  }

  dispose(): void {
    this.clear();
    this.group.clear();
  }
}
