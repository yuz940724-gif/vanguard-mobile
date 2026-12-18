import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  FogCellState,
  NO_FOG,
  shroudAlpha,
  cellShroudAlpha,
  fogTexel,
  cellFogTexel,
  screenToCellContinuous,
  screenToFogUv,
  mapScreenBounds,
  FOG_TEXTURE_BORDER,
  shouldDrawEntity,
  shouldDrawEntityFootprint,
  EXPLORED_ALPHA,
  VISIBLE_TEXEL,
  ShroudLayer,
  type FogView,
} from './fog.js';
import { cellToScreen, HALF_TILE_W, HALF_TILE_H } from '../iso/transform.js';

// FOG render helpers (Stage 3) — the PURE per-cell/entity rules that decide the shroud
// darkness, which entities draw under fog, and how ore/props dim. Plus the affine screen->cell
// UV math the RECT-OVERLAY shroud samples its per-cell texture with, and a ShroudLayer shape
// check (one quad, one width x height texture).

/** A FogView backed by an explicit per-cell state grid (row-major). */
function gridFog(width: number, height: number, states: FogCellState[], enabled = true): FogView {
  return {
    width,
    height,
    enabled,
    version: 1,
    cellState(x, y) {
      if (x < 0 || y < 0 || x >= width || y >= height) return FogCellState.Unexplored;
      return states[y * width + x] ?? FogCellState.Unexplored;
    },
  };
}

describe('shroudAlpha — SHROUD-ONLY fog (one dark level)', () => {
  it('Visible emits no shroud (alpha 0)', () => {
    expect(shroudAlpha(FogCellState.Visible)).toBe(0);
  });
  it('Explored terrain renders full-bright: shroud-only, no vision circles (alpha 0 == Visible)', () => {
    // CONTRACT: RA2 has no "explored dim". Remembered ground is identical to visible ground;
    // the ONLY dark state is never-seen shroud. Explored must draw NO shroud.
    expect(EXPLORED_ALPHA).toBe(0);
    expect(shroudAlpha(FogCellState.Explored)).toBe(0);
    expect(shroudAlpha(FogCellState.Explored)).toBe(shroudAlpha(FogCellState.Visible));
  });
  it('Unexplored is opaque black (alpha 1) — the only shroud', () => {
    expect(shroudAlpha(FogCellState.Unexplored)).toBe(1);
  });
});

describe('cellShroudAlpha — per-cell base level (OOB opaque)', () => {
  const view = gridFog(2, 2, [
    FogCellState.Visible, FogCellState.Explored,
    FogCellState.Unexplored, FogCellState.Visible,
  ]);
  it('maps each in-bounds cell to its state alpha', () => {
    expect(cellShroudAlpha(view, 0, 0)).toBe(0); // visible
    expect(cellShroudAlpha(view, 1, 0)).toBe(EXPLORED_ALPHA); // explored (shroud-only: 0)
    expect(cellShroudAlpha(view, 1, 0)).toBe(0); // explored == visible under shroud-only fog
    expect(cellShroudAlpha(view, 0, 1)).toBe(1); // unexplored
    expect(cellShroudAlpha(view, 1, 1)).toBe(0); // visible
  });
  it('treats out-of-bounds cells as Unexplored (opaque 1), no bright off-map halo', () => {
    expect(cellShroudAlpha(view, -1, 0)).toBe(1);
    expect(cellShroudAlpha(view, 0, -1)).toBe(1);
    expect(cellShroudAlpha(view, 2, 0)).toBe(1);
    expect(cellShroudAlpha(view, 0, 2)).toBe(1);
  });
});

describe('fogTexel / cellFogTexel — level derivation (TRANSPARENCY = 1 - shroudAlpha)', () => {
  it('Visible AND Explored fully transparent (shroud-only), Unexplored opaque', () => {
    expect(fogTexel(FogCellState.Visible)).toBe(1);
    expect(fogTexel(FogCellState.Visible)).toBe(VISIBLE_TEXEL);
    // Explored texel is fully transparent, identical to Visible — no wash bleeds into the map.
    expect(fogTexel(FogCellState.Explored)).toBe(1);
    expect(fogTexel(FogCellState.Explored)).toBe(fogTexel(FogCellState.Visible));
    expect(fogTexel(FogCellState.Unexplored)).toBe(0);
  });
  it('is exactly the complement of shroudAlpha for every state', () => {
    for (const s of [FogCellState.Visible, FogCellState.Explored, FogCellState.Unexplored]) {
      expect(fogTexel(s)).toBeCloseTo(1 - shroudAlpha(s), 6);
    }
  });
  it('cellFogTexel clamps OOB to 0 (opaque exterior)', () => {
    const view = gridFog(2, 2, new Array(4).fill(FogCellState.Visible));
    expect(cellFogTexel(view, 0, 0)).toBe(1); // in-bounds visible -> transparent
    expect(cellFogTexel(view, -1, 0)).toBe(0); // OOB -> opaque
    expect(cellFogTexel(view, 5, 5)).toBe(0);
  });
});

describe('screenToCellContinuous — exact inverse of cellToScreen (affine)', () => {
  it('round-trips every cell CENTER back to its integer coordinate', () => {
    for (let cy = 0; cy < 6; cy++) {
      for (let cx = 0; cx < 6; cx++) {
        const p = cellToScreen(cx, cy, 0);
        const back = screenToCellContinuous(p.sx, p.sy);
        expect(back.cellX).toBeCloseTo(cx, 9);
        expect(back.cellY).toBeCloseTo(cy, 9);
      }
    }
  });
  it('matches the documented affine formula exactly', () => {
    // cellX = (sx/HALF_TILE_W + sy/HALF_TILE_H)/2 ; cellY = (sy/HALF_TILE_H - sx/HALF_TILE_W)/2
    const sx = 123.5, sy = -47.25;
    const { cellX, cellY } = screenToCellContinuous(sx, sy);
    expect(cellX).toBeCloseTo((sx / HALF_TILE_W + sy / HALF_TILE_H) / 2, 9);
    expect(cellY).toBeCloseTo((sy / HALF_TILE_H - sx / HALF_TILE_W) / 2, 9);
  });
  it('is affine (linear): midpoint of two screen pts maps to midpoint of their cells', () => {
    const a = cellToScreen(1, 2, 0);
    const b = cellToScreen(4, 3, 0);
    const mid = screenToCellContinuous((a.sx + b.sx) / 2, (a.sy + b.sy) / 2);
    expect(mid.cellX).toBeCloseTo((1 + 4) / 2, 9);
    expect(mid.cellY).toBeCloseTo((2 + 3) / 2, 9);
  });
});

describe('screenToFogUv — cell CENTER maps to its exact (bordered) texel center', () => {
  const W = 8, H = 5;
  const TW = W + 2 * FOG_TEXTURE_BORDER, TH = H + 2 * FOG_TEXTURE_BORDER;
  it('cell (cx,cy) center -> UV ((cx+BORDER+0.5)/texW, (cy+BORDER+0.5)/texH)', () => {
    for (const [cx, cy] of [[0, 0], [3, 2], [7, 4], [5, 1]] as const) {
      const p = cellToScreen(cx, cy, 0);
      const { u, v } = screenToFogUv(p.sx, p.sy, W, H);
      expect(u).toBeCloseTo((cx + FOG_TEXTURE_BORDER + 0.5) / TW, 9);
      expect(v).toBeCloseTo((cy + FOG_TEXTURE_BORDER + 0.5) / TH, 9);
    }
  });
  it('cell (0,0) center samples the first INTERIOR texel (past the opaque border ring)', () => {
    const p = cellToScreen(0, 0, 0);
    const { u, v } = screenToFogUv(p.sx, p.sy, W, H);
    expect(u).toBeCloseTo((FOG_TEXTURE_BORDER + 0.5) / TW, 9);
    expect(v).toBeCloseTo((FOG_TEXTURE_BORDER + 0.5) / TH, 9);
  });
});

describe('mapScreenBounds — quad covers every cell + an opaque border', () => {
  it('contains all four map-corner projections', () => {
    const W = 10, H = 7;
    const b = mapScreenBounds(W, H);
    for (const [cx, cy] of [[0, 0], [W, 0], [0, H], [W, H]] as const) {
      const p = cellToScreen(cx, cy, 0);
      expect(p.sx).toBeGreaterThanOrEqual(b.minX);
      expect(p.sx).toBeLessThanOrEqual(b.maxX);
      expect(p.sy).toBeGreaterThanOrEqual(b.minY);
      expect(p.sy).toBeLessThanOrEqual(b.maxY);
    }
  });
  it('inflates by one tile on each axis (border cell for the LINEAR clamp)', () => {
    const W = 4, H = 4;
    const b = mapScreenBounds(W, H);
    // The un-inflated bounds: min sx is the left tip (cell (0,H)), etc. Just assert the
    // inflation delta matches one half-tile on each side.
    const corners = [cellToScreen(0, 0), cellToScreen(W, 0), cellToScreen(0, H), cellToScreen(W, H)];
    const rawMinX = Math.min(...corners.map((c) => c.sx));
    const rawMaxY = Math.max(...corners.map((c) => c.sy));
    expect(b.minX).toBeCloseTo(rawMinX - HALF_TILE_W, 9);
    expect(b.maxY).toBeCloseTo(rawMaxY + HALF_TILE_H, 9);
  });
});

describe('shouldDrawEntity — the entity-layer fog skip', () => {
  const fog = gridFog(3, 1, [FogCellState.Visible, FogCellState.Explored, FogCellState.Unexplored]);

  it('own units always draw, regardless of the cell fog state', () => {
    expect(shouldDrawEntity(fog, true, 0, 0)).toBe(true); // visible cell
    expect(shouldDrawEntity(fog, true, 1, 0)).toBe(true); // explored cell
    expect(shouldDrawEntity(fog, true, 2, 0)).toBe(true); // unexplored cell
  });

  it('an enemy draws ONLY on a currently-visible cell', () => {
    expect(shouldDrawEntity(fog, false, 0, 0)).toBe(true); // visible -> drawn
    expect(shouldDrawEntity(fog, false, 1, 0)).toBe(false); // explored -> hidden
    expect(shouldDrawEntity(fog, false, 2, 0)).toBe(false); // unexplored -> hidden
  });

  it('an out-of-bounds enemy cell is Unexplored -> hidden', () => {
    expect(shouldDrawEntity(fog, false, 9, 9)).toBe(false);
  });

  it('when fog is disabled everything draws (own or enemy, any cell)', () => {
    expect(shouldDrawEntity(NO_FOG, false, 100, 100)).toBe(true);
    const disabled = gridFog(2, 2, [FogCellState.Unexplored, FogCellState.Unexplored, FogCellState.Unexplored, FogCellState.Unexplored], false);
    expect(shouldDrawEntity(disabled, false, 0, 0)).toBe(true);
  });
});

describe('shouldDrawEntityFootprint — multi-cell building fog gate', () => {
  // 3x1 grid: origin cell (0,0) fogged (Explored), a body cell (2,0) Visible.
  const fog = gridFog(3, 1, [FogCellState.Explored, FogCellState.Unexplored, FogCellState.Visible]);

  it('draws an enemy building when ANY footprint cell is visible (not just origin)', () => {
    // Origin cell (0,0) is Explored (would hide under the old single-cell gate), but the
    // 3-wide footprint reaches the Visible cell (2,0) -> the building draws.
    expect(shouldDrawEntityFootprint(fog, false, 0, 0, 3, 1)).toBe(true);
  });

  it('hides an enemy building when NO footprint cell is visible', () => {
    const hidden = gridFog(2, 1, [FogCellState.Explored, FogCellState.Unexplored]);
    expect(shouldDrawEntityFootprint(hidden, false, 0, 0, 2, 1)).toBe(false);
  });

  it('a 1x1 footprint reduces to the single-cell rule', () => {
    expect(shouldDrawEntityFootprint(fog, false, 0, 0, 1, 1)).toBe(false); // Explored origin
    expect(shouldDrawEntityFootprint(fog, false, 2, 0, 1, 1)).toBe(true); // Visible origin
    // Matches shouldDrawEntity for both.
    expect(shouldDrawEntityFootprint(fog, false, 0, 0, 1, 1)).toBe(shouldDrawEntity(fog, false, 0, 0));
  });

  it('own buildings always draw; disabled fog always draws', () => {
    expect(shouldDrawEntityFootprint(fog, true, 0, 0, 3, 1)).toBe(true);
    expect(shouldDrawEntityFootprint(NO_FOG, false, 0, 0, 4, 4)).toBe(true);
  });

  it('clamps a zero/negative footprint to 1x1 (origin cell)', () => {
    expect(shouldDrawEntityFootprint(fog, false, 2, 0, 0, 0)).toBe(true); // Visible origin
    expect(shouldDrawEntityFootprint(fog, false, 0, 0, -3, -3)).toBe(false); // Explored origin
  });
});

describe('NO_FOG default', () => {
  it('is disabled and reports every cell Visible', () => {
    expect(NO_FOG.enabled).toBe(false);
    expect(NO_FOG.cellState(5, 5)).toBe(FogCellState.Visible);
  });
});

describe('ShroudLayer (rect overlay + per-cell texture)', () => {
  /** The DataTexture RGBA buffer the layer uploaded, or undefined if no mesh. Includes the
   *  1-texel opaque border, so width/height are (mapW+2)/(mapH+2). */
  function texelBuffer(layer: ShroudLayer): { data: Uint8Array; width: number; height: number } | undefined {
    const mesh = layer.group.children[0] as import('three').Mesh | undefined;
    if (!mesh) return undefined;
    const tex = (mesh.material as import('three').MeshBasicMaterial).map as import('three').DataTexture;
    const img = tex.image as { data: Uint8Array; width: number; height: number };
    return { data: img.data, width: img.width, height: img.height };
  }

  /** ALPHA byte for map cell (cx,cy) in a bordered texel buffer. */
  function cellAlpha(buf: { data: Uint8Array; width: number }, cx: number, cy: number): number {
    const tx = cx + FOG_TEXTURE_BORDER, ty = cy + FOG_TEXTURE_BORDER;
    return buf.data[(ty * buf.width + tx) * 4 + 3]!;
  }

  it('draws ONE quad (2 triangles, 4 verts) — not per-cell meshes', () => {
    const layer = new ShroudLayer();
    layer.sync(gridFog(16, 16, new Array(256).fill(FogCellState.Unexplored)));
    expect(layer.group.children.length).toBe(1);
    const mesh = layer.group.children[0] as import('three').Mesh;
    expect(mesh.geometry.getAttribute('position').count).toBe(4); // a single quad
    expect(mesh.geometry.getIndex()!.count).toBe(6); // two triangles
    layer.dispose();
  });

  it('texture is (width+2) x (height+2) texels (per-cell + a 1-texel opaque border)', () => {
    const layer = new ShroudLayer();
    layer.sync(gridFog(12, 9, new Array(108).fill(FogCellState.Visible)));
    const buf = texelBuffer(layer)!;
    expect(buf.width).toBe(12 + 2 * FOG_TEXTURE_BORDER);
    expect(buf.height).toBe(9 + 2 * FOG_TEXTURE_BORDER);
    expect(buf.data.length).toBe(buf.width * buf.height * 4);
    layer.dispose();
  });

  it('the per-cell ALPHA texel encodes the state level (0 visible/explored .. 255 opaque)', () => {
    const view = gridFog(3, 1, [FogCellState.Visible, FogCellState.Explored, FogCellState.Unexplored]);
    const layer = new ShroudLayer();
    layer.sync(view);
    const buf = texelBuffer(layer)!;
    expect(cellAlpha(buf, 0, 0)).toBe(0); // visible cell -> transparent shroud
    expect(cellAlpha(buf, 1, 0)).toBe(Math.round(EXPLORED_ALPHA * 255)); // explored (shroud-only: 0)
    expect(cellAlpha(buf, 1, 0)).toBe(0); // explored texel == visible texel
    expect(cellAlpha(buf, 2, 0)).toBe(255); // unexplored -> opaque
    layer.dispose();
  });

  it('explored terrain renders full-bright: only Unexplored draws shroud (TWO distinct alphas)', () => {
    // SHROUD-ONLY CONTRACT: the uploaded texture has NO explored middle level. Explored samples
    // the SAME transparent (0) alpha as Visible; only Unexplored is opaque (255). Reverting the
    // shroud-only change (a non-zero EXPLORED_ALPHA) would reintroduce a third alpha and fail here.
    const view = gridFog(3, 1, [FogCellState.Visible, FogCellState.Explored, FogCellState.Unexplored]);
    const layer = new ShroudLayer();
    layer.sync(view);
    const buf = texelBuffer(layer)!;
    const visible = cellAlpha(buf, 0, 0);
    const explored = cellAlpha(buf, 1, 0);
    const unexplored = cellAlpha(buf, 2, 0);
    expect(explored).toBe(visible); // explored ground is identical to visible ground
    expect(explored).toBe(0); // fully transparent — no dark wash, no vision circles
    expect(unexplored).toBe(255); // the ONLY opaque state
    expect(new Set([visible, explored, unexplored]).size).toBe(2); // shroud-only: two levels, not three
    layer.dispose();
  });

  it('a uniform explored region draws NO shroud at all (full-bright, zero opaque texels)', () => {
    // Under shroud-only fog an entirely-explored map has every interior texel fully transparent —
    // the remembered ground is as bright as if visible. (The old 0.55 wash washed the whole map.)
    const W = 8, H = 8;
    const view = gridFog(W, H, new Array(W * H).fill(FogCellState.Explored));
    const layer = new ShroudLayer();
    layer.sync(view);
    const buf = texelBuffer(layer)!;
    for (let cy = 0; cy < H; cy++) {
      for (let cx = 0; cx < W; cx++) {
        expect(cellAlpha(buf, cx, cy)).toBe(0); // every explored cell fully transparent
      }
    }
    layer.dispose();
  });

  it('map EXTERIOR stays opaque: the 1-texel border ring is fully opaque (255)', () => {
    // ClampToEdge samples any off-map UV to the border ring; asserting the ring is opaque proves
    // the exterior can never read bright even if a map-edge cell were Visible.
    const view = gridFog(4, 4, [
      // Top-left cell Visible (transparent) to prove the border does NOT inherit it.
      FogCellState.Visible, FogCellState.Visible, FogCellState.Visible, FogCellState.Visible,
      FogCellState.Visible, FogCellState.Visible, FogCellState.Visible, FogCellState.Visible,
      FogCellState.Visible, FogCellState.Visible, FogCellState.Visible, FogCellState.Visible,
      FogCellState.Visible, FogCellState.Visible, FogCellState.Visible, FogCellState.Visible,
    ]);
    const layer = new ShroudLayer();
    layer.sync(view);
    const { data, width, height } = texelBuffer(layer)!;
    // Every texel on the outer ring must be opaque (255).
    for (let ty = 0; ty < height; ty++) {
      for (let tx = 0; tx < width; tx++) {
        const onBorder = tx < FOG_TEXTURE_BORDER || ty < FOG_TEXTURE_BORDER ||
          tx >= width - FOG_TEXTURE_BORDER || ty >= height - FOG_TEXTURE_BORDER;
        if (onBorder) expect(data[(ty * width + tx) * 4 + 3]).toBe(255);
      }
    }
    // ...while the interior stays transparent (the visible map).
    expect(cellAlpha(texelBuffer(layer)!, 0, 0)).toBe(0);
    layer.dispose();
  });

  it('quad corner UVs come from the exact affine screen->cell map', () => {
    const W = 6, H = 6;
    const layer = new ShroudLayer();
    layer.sync(gridFog(W, H, new Array(W * H).fill(FogCellState.Visible)));
    const mesh = layer.group.children[0] as import('three').Mesh;
    const pos = mesh.geometry.getAttribute('position');
    const uv = mesh.geometry.getAttribute('uv');
    // For each vertex, the UV must equal screenToFogUv of its screen position (world Y negated).
    for (let i = 0; i < pos.count; i++) {
      const sx = pos.getX(i);
      const sy = -pos.getY(i); // world Y is negated screen Y
      const { u, v } = screenToFogUv(sx, sy, W, H);
      expect(uv.getX(i)).toBeCloseTo(u, 6);
      expect(uv.getY(i)).toBeCloseTo(v, 6);
    }
    layer.dispose();
  });

  it('draws nothing when fog is disabled', () => {
    const layer = new ShroudLayer();
    const disabled = gridFog(4, 4, new Array(16).fill(FogCellState.Unexplored), false);
    layer.sync(disabled);
    expect(layer.group.children.length).toBe(0);
    layer.dispose();
  });

  it('re-syncs in place on a fog change (texture re-uploaded, one quad, no leak)', () => {
    const layer = new ShroudLayer();
    layer.sync(gridFog(5, 5, new Array(25).fill(FogCellState.Unexplored)));
    expect(layer.group.children.length).toBe(1);
    expect(cellAlpha(texelBuffer(layer)!, 2, 2)).toBe(255); // opaque interior cell

    // Reveal everything: same single quad, interior texels flip to transparent (0).
    layer.sync(gridFog(5, 5, new Array(25).fill(FogCellState.Visible)));
    expect(layer.group.children.length).toBe(1);
    expect(cellAlpha(texelBuffer(layer)!, 2, 2)).toBe(0);
    layer.dispose();
  });

  // --- MONOTONIC-DARKENING CONTRACT (the warm-halo fog bug) ------------------------------
  // The shroud overlay at the visible->unexplored FEATHER EDGE must only ever REDUCE perceived
  // luminance. With NORMAL non-premultiplied blending out = src.rgb*a + terrain*(1-a); the only
  // way that is guaranteed <= terrain for every partial alpha is src.rgb == 0 (pure black). A
  // non-black tint (the old 0x0a0a0c void color) ADDS src.rgb*a and brightens terrain darker than
  // the tint at partial alpha — the warm halo RING. These tests pin the three invariants that
  // together forbid the halo: pure-black overlay color, normal non-premultiplied blend, alpha in
  // [0,255]. Any regression (a warm shroud tint, additive/premultiplied blend) fails here.

  it('SHROUD overlay color is PURE BLACK (0x000000) — a non-black tint brightens the feather edge', () => {
    expect(ShroudLayer.SHROUD_COLOR).toBe(0x000000);
    // Extracted RGB channels are all zero, so the src.rgb*alpha additive term vanishes.
    expect((ShroudLayer.SHROUD_COLOR >> 16) & 0xff).toBe(0);
    expect((ShroudLayer.SHROUD_COLOR >> 8) & 0xff).toBe(0);
    expect(ShroudLayer.SHROUD_COLOR & 0xff).toBe(0);
  });

  it('material blends NORMAL, non-premultiplied, with NO color tint (darken-only)', () => {
    const layer = new ShroudLayer();
    layer.sync(gridFog(4, 4, new Array(16).fill(FogCellState.Unexplored)));
    const mesh = layer.group.children[0] as import('three').Mesh;
    const mat = mesh.material as import('three').MeshBasicMaterial;
    expect(mat.transparent).toBe(true);
    // Additive blending would make the shroud a no-op interior + a bright filtered fringe.
    expect(mat.blending).toBe(THREE.NormalBlending);
    expect(mat.premultipliedAlpha).toBe(false);
    // White material color = the sampled (pure black) texel RGB is drawn untinted, not lightened.
    expect(mat.color.getHex()).toBe(0xffffff);
    layer.dispose();
  });

  it('EVERY texel RGB is pure black and alpha stays in [0,255] — overlay can only darken', () => {
    // A mixed grid so the feather edge exists between transparent (visible) and opaque (unexplored).
    const view = gridFog(3, 1, [FogCellState.Visible, FogCellState.Explored, FogCellState.Unexplored]);
    const layer = new ShroudLayer();
    layer.sync(view);
    const { data, width, height } = texelBuffer(layer)!;
    for (let i = 0; i < width * height; i++) {
      const r = data[i * 4]!, g = data[i * 4 + 1]!, b = data[i * 4 + 2]!, a = data[i * 4 + 3]!;
      // RGB is pure black everywhere (interior AND border): out = terrain*(1-a), never brighter.
      expect(r).toBe(0);
      expect(g).toBe(0);
      expect(b).toBe(0);
      // Alpha is a valid [0,1] ramp in byte domain — no over-range value that would over-darken.
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(255);
    }
    layer.dispose();
  });

  it('rebuilds the quad + texture when the map dimensions change', () => {
    const layer = new ShroudLayer();
    layer.sync(gridFog(4, 4, new Array(16).fill(FogCellState.Unexplored)));
    expect(texelBuffer(layer)!.width).toBe(4 + 2 * FOG_TEXTURE_BORDER);
    layer.sync(gridFog(9, 6, new Array(54).fill(FogCellState.Unexplored)));
    const buf = texelBuffer(layer)!;
    expect(buf.width).toBe(9 + 2 * FOG_TEXTURE_BORDER);
    expect(buf.height).toBe(6 + 2 * FOG_TEXTURE_BORDER);
    expect(layer.group.children.length).toBe(1);
    layer.dispose();
  });
});
