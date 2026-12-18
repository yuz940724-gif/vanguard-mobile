// The renderer FAÇADE: one orthographic Three.js scene holding the static terrain
// floor + ore overlay and a per-frame entity layer, plus screen picking and a
// pan/zoom camera. This is the whole public surface the client (stage 3) drives.
//
// OWNERSHIP OF THE LOOP: the requestAnimationFrame loop lives in the CALLER. This
// façade exposes a pure `render(world, uiState)` that draws ONE frame at the world's
// current tick positions. There is NO interpolation in v1 (FIDELITY: 15 tps looks
// choppy but is honest; sub-tick smoothing is a later polish that would need the
// previous tick's positions and a fractional-tick clock the caller owns).
//
// CAMERA: a THREE.OrthographicCamera looking straight down the -Z axis at the XY
// plane. The iso projection (iso/transform.ts) already produces screen-space pixel
// coordinates, so the camera is a 1:1 pixel window we pan and zoom; no perspective.
// World +Y is up (the layers negate the downward-growing screen Y when they build
// geometry), so the picture is right-side-up.

import * as THREE from 'three';
import type { HouseColor, TerrainTileSet } from '../assets/types.js';
import { screenToCell, leptonToScreen, type Cell } from '../iso/transform.js';
import { TextureCache } from './textures.js';
import { buildTerrain, type TerrainLayer, type TerrainMapView } from './terrain.js';
import { buildProps, type PropInstance, type PropsLayer } from './props.js';
import {
  EntityLayer,
  type EntityAssets,
  type EntitySelection,
  type EntityView,
  type WorldView,
  type DamageDecalArt,
} from './entities.js';
import { EffectSystem, EffectsLayer, type EffectArt } from './effects.js';
import { ShroudLayer, NO_FOG, shouldDrawEntityFootprint, type FogView } from './fog.js';

/** Per-frame UI state the render call needs (selection, fog, cursors). */
export interface UiState {
  /** Selected entity ids (for selection rings). */
  readonly selected: ReadonlySet<number>;
  /**
   * The LOCAL player's fog-of-war view (Stage 3). Drives the shroud overlay + hides
   * enemy entities under fog. Optional — omit (or pass {@link NO_FOG}) to render with no
   * fog (tests / the `?fog=0` debug toggle). When present, `localPlayer` selects whose
   * units are "own" (always drawn).
   */
  readonly fog?: FogView;
  /** The local player index whose units are always drawn under fog. Defaults to 0. */
  readonly localPlayer?: number;
}

/** The assets bundle the renderer is created with. */
export interface RendererAssets {
  /** The terrain tile set for the map's theater. */
  readonly terrain: TerrainTileSet;
  /** Resolve a type NAME to its drawing info, or undefined to skip. */
  typeInfo: EntityAssets['typeInfo'];
  /** House color per player index. */
  houseColor(player: number): HouseColor;
  /** The map view (dimensions + optional tile/height/ore grids) to build terrain from. */
  readonly map: TerrainMapView;
  /**
   * Static neutral terrain objects (trees/rocks/props) from the map's `[Terrain]`
   * section. Optional — omit for maps/tests with no decorations.
   */
  readonly props?: readonly PropInstance[];
  /**
   * Combat-VFX effect art (Stage 2): the resolved atlases for muzzle flashes and
   * impact/death explosions. Optional — when omitted (or a given entry is absent)
   * the corresponding effect simply does not draw, so a stripped install still runs.
   * The client fills this from the dev asset server's real effect SHPs (gunfire,
   * piff, explomed, explolrg). See {@link EffectArtBundle}.
   */
  readonly effects?: EffectArtBundle;
  /**
   * The procedural damage-decal sheet (scorch/smoke marks) overlaid on damaged HD
   * buildings. Optional — when omitted, damaged HD buildings show no decals (retail
   * multi-frame buildings still swap to their damaged frame). See {@link DamageDecalArt}.
   */
  readonly damageDecals?: DamageDecalArt;
}

/**
 * The resolved effect ART the renderer spawns combat VFX from. Each is optional so a
 * missing SHP degrades to "no effect of that kind" rather than a crash.
 */
export interface EffectArtBundle {
  /** Muzzle flash played at the shooter's barrel (RA2 gunfire.shp). */
  readonly flash?: EffectArt;
  /** Small bullet/impact puff for light weapons (RA2 piff.shp). */
  readonly impactSmall?: EffectArt;
  /** Medium explosion for cannon impacts + unit deaths (RA2 explomed.shp). */
  readonly impactLarge?: EffectArt;
  /** Big explosion for building destruction (RA2 explolrg.shp). */
  readonly explosionBig?: EffectArt;
}

/** The world the renderer reads each frame (structurally a @vanguard/sim World). */
export type RenderableWorld = WorldView;

/** The renderer's public API — the whole façade. */
export interface Renderer {
  /** Draw ONE frame at the world's current positions. Pure draw call. */
  render(world: RenderableWorld, ui: UiState): void;
  /** Cell under a CLIENT pixel (relative to the canvas top-left), height-agnostic. */
  pickCell(px: number, py: number): Cell;
  /**
   * Topmost entity id under a client pixel, or undefined. FOG-GATED: entities the
   * local player cannot currently see (per the fog view of the LAST {@link render}
   * call) are never pickable — exactly the entities the entity layer did not draw.
   * See {@link pickEntityAt}.
   */
  pickEntity(world: RenderableWorld, px: number, py: number): number | undefined;
  /**
   * Pan the camera by a screen-pixel delta, returning the delta that was ACTUALLY
   * applied after the map-bounds clamp. At the map edge the clamp can absorb part (or
   * all) of the requested pan, so the applied delta is <= the requested one in
   * magnitude; callers that must stay pinned to a world point (the band-box anchor
   * freeze) need the applied delta, not the requested one.
   */
  panBy(dx: number, dy: number): { dx: number; dy: number };
  /** Multiply the zoom by `factor` (clamped), keeping the view centered. */
  zoom(factor: number): void;
  /**
   * Step the zoom by an ADDITIVE `delta` (e.g. +0.25 / -0.25 per wheel notch),
   * snapping to 0.25 increments and clamping to [0.5, 3]. This is the wheel-zoom
   * path: linear, predictable notches instead of a multiplicative ratio.
   *
   * When `cursorPx`/`cursorPy` (client px, canvas-relative) are supplied, zoom is
   * anchored to the cursor: the world point under the cursor stays fixed on screen
   * (RA2/standard map zoom). Omit them (keyboard/API zoom) to keep the view centered.
   */
  zoomStep(delta: number, cursorPx?: number, cursorPy?: number, continuous?: boolean): void;
  /** The current zoom level (1.0 = a tile reads ~60 CSS px wide). */
  zoomLevel(): number;
  /**
   * Set the VIEW INSET (client px occluded by HUD chrome on each edge) so
   * {@link centerOnCell} centers a cell on the VISIBLE sub-rect, not the full canvas.
   * The #game canvas is full-window (`inset:0`), but a top bar and right sidebar cover
   * part of it; without this a minimap click / base-jump lands off the true visible
   * center by ~half the sidebar width / top-bar height. Only centerOnCell honors it —
   * picking / cellToClient stay in real canvas px. Defaults to 0 on every edge (a jump
   * then lands at the full-canvas center, bit-identical to the pre-inset behaviour).
   */
  setViewInset(topPx: number, rightPx: number, bottomPx: number, leftPx: number): void;
  /** Center the camera on a world CELL (in the VISIBLE sub-rect when a view inset is set). */
  centerOnCell(cx: number, cy: number): void;
  /**
   * Project a (possibly fractional) world CELL to a CLIENT pixel (canvas-relative,
   * +Y down) at the current camera. Inverse of {@link pickCell}; the client uses it
   * to place DOM overlays (e.g. the building-placement ghost) over the canvas.
   */
  cellToClient(cx: number, cy: number): { px: number; py: number };
  /** Handle a canvas resize (updates camera + renderer viewport). */
  resize(width: number, height: number): void;
  /**
   * The combat-VFX effect pool (Stage 2). The client spawns muzzle flashes / tracers
   * / explosions on it from new sim events each frame; the renderer advances + draws
   * it inside {@link Renderer.render} on a render-ms clock. Read-only over the sim.
   */
  readonly effects: EffectSystem;
  /** The resolved effect art bundle (from RendererAssets.effects), for the client's spawn calls. */
  readonly effectArt: EffectArtBundle;
  /** Release all GPU resources. */
  dispose(): void;
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;

/**
 * The SHROUD-DIRTY signature for a fog view: the renderer re-uploads the shroud texture only
 * when this string changes between frames. It folds in exactly the inputs that change the
 * shroud pixels — `enabled`, the map `width`/`height`, and the monotonic `version` the client
 * bumps whenever the underlying fog grids change (typically once per sim tick).
 *
 * PERF (P2): this is the SINGLE source of the shroud dirty key. Keying on `version` is what
 * makes a STATIC frame (same tick, unchanged fog) skip the texture re-upload entirely — the
 * only `needsUpdate` set lives in {@link ShroudLayer.sync}, and the renderer calls it only when
 * this signature changes. A view that omits `version` (a static test view) collapses to a
 * stable `-1`, so an unchanged map still skips re-upload. Dropping `version` from this key (or
 * calling sync unconditionally) would re-upload the shroud every frame — the regression this
 * pins. Pure + exported so the cadence is unit-testable without a WebGL context.
 */
export function fogDirtySignature(fog: FogView): string {
  return `${fog.enabled ? 1 : 0}:${fog.width}x${fog.height}:${fog.version ?? -1}`;
}

/** Tolerant unit-pick radius in world-screen px (~half a 60px tile is 30). */
const PICK_RADIUS = 26;

/**
 * The pure core of {@link Renderer.pickEntity}: the topmost entity at a picked cell /
 * world-screen point, or undefined. Tolerant pick: buildings hit anywhere on their
 * FOUNDATION rect; units hit by nearest screen distance within {@link PICK_RADIUS}
 * (small sprites/placeholders would otherwise need pixel-perfect cell clicks). A
 * pixel-perfect sprite alpha hit-test is deferred (FIDELITY).
 *
 * FOG-GATED (intel): an entity the local player cannot currently SEE is NEVER pickable —
 * the gate is {@link shouldDrawEntityFootprint}, the EXACT rule the entity layer draws
 * with (EntityLayer.sync), so pick and draw can never disagree. Without it, hovering or
 * right-clicking a fogged cell would flip the cursor to the attack reticle / issue
 * AttackEntity at an invisible enemy, leaking hidden-unit positions. Rules mirrored:
 *   * OWN entities (owner === localPlayer) are ALWAYS pickable.
 *   * A non-owned entity is pickable only when its cell — ANY footprint cell for a
 *     multi-cell building — is currently Visible.
 *   * Fog disabled ({@link NO_FOG} / `?fog=0`) picks everything.
 * Pure + exported so the gate is unit-testable without a WebGL context.
 */
export function pickEntityAt(
  world: RenderableWorld,
  cellHit: Cell,
  point: { sx: number; sy: number },
  typeInfo: EntityAssets['typeInfo'],
  fog: FogView = NO_FOG,
  localPlayer = 0,
): number | undefined {
  let bestUnit: number | undefined;
  let bestDist = PICK_RADIUS * PICK_RADIUS;
  let bestBuilding: number | undefined;
  let bestBuildingDepth = -Infinity;
  for (const e of world.entitiesInOrder() as Iterable<EntityView>) {
    if (e.state === 2) continue; // Dead
    const name = world.typeName(e.typeId);
    const info = name !== undefined ? typeInfo(name) : undefined;
    // FOG GATE — mirror the draw gate exactly (see doc above): a fogged enemy that the
    // entity layer would not draw must not be pickable either.
    const footW = info?.isBuilding ? (info.foundation?.w ?? 1) : 1;
    const footH = info?.isBuilding ? (info.foundation?.h ?? 1) : 1;
    if (!shouldDrawEntityFootprint(fog, e.owner === localPlayer, e.cellX, e.cellY, footW, footH)) continue;
    if (info?.isBuilding) {
      const fw = info.foundation?.w ?? 1;
      const fh = info.foundation?.h ?? 1;
      if (
        cellHit.x >= e.cellX && cellHit.x < e.cellX + fw &&
        cellHit.y >= e.cellY && cellHit.y < e.cellY + fh
      ) {
        const d = e.cellX + e.cellY;
        if (d >= bestBuildingDepth) {
          bestBuildingDepth = d;
          bestBuilding = e.id;
        }
      }
      continue;
    }
    const p = leptonToScreen(e.posX, e.posY);
    const dx = p.sx - point.sx;
    const dy = p.sy - point.sy;
    const distSq = dx * dx + dy * dy;
    if (distSq <= bestDist) {
      bestDist = distSq;
      bestUnit = e.id;
    }
  }
  // Units take precedence over buildings (they draw on top and are smaller).
  return bestUnit ?? bestBuilding;
}

/** Wheel-zoom notch size: one wheel step changes zoom by this much. */
export const ZOOM_STEP = 0.25;

/**
 * The off-map void / clear colour. PURE BLACK (0x000000) so the off-diamond frame
 * matches the pure-black fog-of-war shroud overlay (fog.ts) EXACTLY — any lighter
 * colour left a faint pale rim where the map-perimeter shroud met the void. Used for
 * both the WebGL clear colour and scene.background. Exported so the invariant
 * (void === shroud black) is unit-testable without a WebGL context.
 */
export const VOID_CLEAR_COLOR = 0x000000;

/**
 * Snap a zoom value to the nearest {@link ZOOM_STEP} increment and clamp it to
 * `[MIN_ZOOM, MAX_ZOOM]` ([0.5, 3]). Pure + exported so the wheel-zoom stepping is
 * unit-testable. Snapping keeps the wheel on clean quarter-steps regardless of
 * float drift.
 */
export function clampZoomStep(zoom: number): number {
  const snapped = Math.round(zoom / ZOOM_STEP) * ZOOM_STEP;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, snapped));
}

/** Iso half-tile dims (mirror iso/transform.ts): +1 cell X -> screen (+30,+15). */
const HALF_TILE_W = 30;
const HALF_TILE_H = 15;

/**
 * Extra slack (screen px) allowed past the map's iso-diamond bbox before the camera
 * center is clamped, so the edge of the map can sit slightly inside the viewport.
 */
export const CAMERA_BOUNDS_MARGIN = 240;

/**
 * Clamp a camera CENTER (given in SCREEN space: +Y down, the same space cellToScreen
 * produces) to the map's iso-diamond bounding box expanded by `margin`. The diamond
 * for a W x H cell map spans screen-x in `[-(H-1)*30, (W-1)*30]` and screen-y in
 * `[0, (W-1+H-1)*15]`. Pure + exported so the clamp is unit-testable without WebGL.
 * When the margin-expanded span inverts (tiny map), the axis collapses to its center.
 */
export function clampCameraToBounds(
  mapW: number,
  mapH: number,
  sx: number,
  sy: number,
  margin: number = CAMERA_BOUNDS_MARGIN,
): { sx: number; sy: number } {
  const sxMin = -(mapH - 1) * HALF_TILE_W - margin;
  const sxMax = (mapW - 1) * HALF_TILE_W + margin;
  const syMin = -margin;
  const syMax = (mapW - 1 + mapH - 1) * HALF_TILE_H + margin;
  return {
    sx: clampRange(sx, sxMin, sxMax),
    sy: clampRange(sy, syMin, syMax),
  };
}

/** Clamp `v` to `[lo, hi]`; if the range inverts, return its midpoint. `+ 0` normalizes -0. */
function clampRange(v: number, lo: number, hi: number): number {
  if (lo > hi) return (lo + hi) / 2 + 0;
  return Math.min(hi, Math.max(lo, v)) + 0;
}

/**
 * The pan delta (SCREEN px) that a requested `panBy(reqDx, reqDy)` ACTUALLY applies once
 * the camera CENTER is clamped to the map bounds. `camX`/`camY` are the current camera
 * WORLD position (+Y up); `zoom` is the current zoom. The requested screen delta moves
 * the camera by `(+reqDx/zoom, -reqDy/zoom)` in world space; after clamping to the map
 * diamond the realized world move — scaled back to screen px (world X direct, world Y
 * negated) — is the APPLIED delta. At the map edge the clamp absorbs part of the request,
 * so |applied| <= |requested|. Pure + exported so the band-box anchor freeze uses the
 * SAME value the camera moved and stays pinned to its world point (unit-testable without
 * a WebGL context). Off the edge (interior), applied === requested exactly.
 */
export function appliedPanDelta(
  reqDx: number,
  reqDy: number,
  camX: number,
  camY: number,
  zoom: number,
  mapW: number,
  mapH: number,
  margin: number = CAMERA_BOUNDS_MARGIN,
): { dx: number; dy: number } {
  const nextX = camX + reqDx / zoom;
  const nextY = camY - reqDy / zoom;
  // clampCameraToBounds works in SCREEN space (+Y down): screen sy = -worldY.
  const clamped = clampCameraToBounds(mapW, mapH, nextX, -nextY, margin);
  const appliedX = clamped.sx - camX;
  const appliedY = -clamped.sy - camY;
  // `+ 0` normalizes -0 (a fully-absorbed axis yields -0*zoom) to +0 for clean equality.
  return { dx: appliedX * zoom + 0, dy: -appliedY * zoom + 0 };
}

/**
 * The WORLD camera-position delta that lands a cell at the VISIBLE sub-rect center instead of
 * the full-canvas center, given a HUD view inset (client px occluded on each edge) and the
 * current zoom. The visible center sits at canvas px `(w/2 - right/2 + left/2, h/2 + top/2 -
 * bottom/2)`; to move a cell from the canvas center to there the camera moves so the cell shifts
 * on screen by `(right/2 - left/2, top/2 - bottom/2)` px (a fixed world point shifts LEFT as the
 * camera moves +x, and DOWN as the camera moves +y — cellToClient's py grows with camera y). Both
 * axes convert canvas px -> world by `1/zoom` (ortho frustum width `viewW/zoom` over `viewW` px).
 * A zero inset yields `{dx:0, dy:0}` so centering is bit-identical to the full-canvas path. Pure +
 * exported so the visible-center shift is unit-testable without a WebGL context.
 */
export function viewInsetCameraShift(
  topPx: number,
  rightPx: number,
  bottomPx: number,
  leftPx: number,
  zoom: number,
): { dx: number; dy: number } {
  return {
    dx: (rightPx - leftPx) / 2 / zoom,
    dy: (topPx - bottomPx) / 2 / zoom,
  };
}

/**
 * The device pixel ratio to render at, clamped to a sane ceiling so a 3x/4x
 * display does not quadruple the backing-store area for no visible gain (the art
 * is nearest-filtered pixel art). Reads `window.devicePixelRatio` when available,
 * else 1 (SSR / headless tests). Pure + exported so the backing-store size is
 * unit-testable without a DOM.
 */
export function effectivePixelRatio(dpr: number | undefined): number {
  if (!dpr || !Number.isFinite(dpr) || dpr <= 0) return 1;
  return Math.min(dpr, 3);
}

/**
 * The canvas BACKING-STORE size for a CSS size at a pixel ratio: `round(css*dpr)`
 * on each axis (three.js `setSize(w,h,false)` + `setPixelRatio(dpr)` multiply
 * internally, so the drawing buffer is css*dpr). Exposed so a test can assert the
 * HiDPI invariant `backing === css * dpr` without a WebGL context.
 */
export function backingStoreSize(
  cssWidth: number,
  cssHeight: number,
  dpr: number,
): { width: number; height: number } {
  return {
    width: Math.round(cssWidth * dpr),
    height: Math.round(cssHeight * dpr),
  };
}

/**
 * Create the renderer over a canvas + assets. Builds the static terrain immediately;
 * the entity layer is (re)synced on each {@link Renderer.render}. The WebGL context
 * is created here — this is the only WebGL-touching entry point (kept thin per the
 * stage's testing rule; the math it relies on lives in the unit-tested pure modules).
 */
export function createRenderer(canvas: HTMLCanvasElement, assets: RendererAssets): Renderer {
  // preserveDrawingBuffer keeps the frame readable after present, so
  // canvas.toDataURL screenshots (dev tooling, bug reports) work; the cost is
  // negligible for this scene size.
  const three = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, preserveDrawingBuffer: true });
  // The off-map void / clear colour. PURE BLACK (0x000000) so it matches the pure-black
  // shroud overlay (fog.ts) exactly: any lighter colour left a faint pale rim where the
  // map-perimeter shroud abuts the off-diamond void. Used for BOTH the WebGL clear colour
  // and scene.background below.
  const VOID_COLOR = VOID_CLEAR_COLOR;
  // Opaque clear so the off-map region (outside the iso diamond) is a solid frame,
  // not transparent page-black. PURE BLACK to match the shroud overlay (fog.ts): the
  // shroud at the map perimeter is now pure black, so any lighter void colour drew a
  // faint pale rim where map-edge shroud meets the void. Paired with scene.background.
  three.setClearColor(VOID_COLOR, 1);
  // RETINA: render the drawing buffer at the display's pixel ratio so nearest-
  // filtered pixel art is CRISP on HiDPI (a forced ratio of 1 up-scaled a
  // half-res buffer and blurred every tile). setSize(..., false) keeps the CSS
  // logical size; setPixelRatio makes the backing store css*dpr. The ortho camera
  // works in CSS pixels below, so a tile still reads ~60 CSS px wide at zoom 1.
  const dpr = effectivePixelRatio(
    typeof window !== 'undefined' ? Math.min(2,window.devicePixelRatio,Math.sqrt(2600000/(innerWidth*innerHeight))) : undefined,
  );
  three.setPixelRatio(dpr);
  // viewW/viewH are CSS logical pixels (the camera + picking space). Fall back to
  // the canvas' own attribute size, treating it as CSS px.
  let viewW = canvas.clientWidth || canvas.width || 1;
  let viewH = canvas.clientHeight || canvas.height || 1;
  three.setSize(viewW, viewH, false);

  const scene = new THREE.Scene();
  // The authored map is an ISO DIAMOND; the rectangular viewport therefore always
  // shows some area OUTSIDE it (the corners/edges the level never tiles). Without a
  // fill that shows as raw page-black with a jagged per-cell "black diamond" edge.
  // RA2 masks this with its black map border; we set an opaque scene clear colour so
  // the off-map region reads as a clean, intentional dark frame. Purely cosmetic — no
  // geometry or sim impact — and the HUD is a separate DOM overlay, so an opaque
  // canvas is safe. setClearColor pins it even though alpha:true is on (screenshots).
  // VOID_COLOR (pure black) is declared above and shared with setClearColor.
  scene.background = new THREE.Color(VOID_COLOR);
  const textures = new TextureCache();

  // Orthographic pixel camera centered at the origin initially. Zoom scales the
  // half-extents; pan moves the camera center. Looking down -Z at the XY plane.
  let zoomLevel = 1;
  // VIEW INSET (client px hidden by HUD chrome on each edge). Only centerOnCell reads it,
  // to center a cell on the VISIBLE sub-rect instead of the full canvas. Default 0 = no shift.
  let insetTop = 0;
  let insetRight = 0;
  let insetBottom = 0;
  let insetLeft = 0;
  const camera = new THREE.OrthographicCamera(-viewW / 2, viewW / 2, viewH / 2, -viewH / 2, -1000, 1000);
  camera.position.set(0, 0, 100);
  camera.lookAt(0, 0, 0);
  scene.add(camera);

  const terrain: TerrainLayer = buildTerrain(assets.map, assets.terrain, textures);
  scene.add(terrain.floor);
  if (terrain.ore) scene.add(terrain.ore);

  // Static props (trees/rocks) between the terrain floor and the entity layer.
  const props: PropsLayer | undefined =
    assets.props && assets.props.length > 0 ? buildProps(assets.props, textures) : undefined;
  if (props) scene.add(props.group);

  const entityLayer = new EntityLayer(textures);
  scene.add(entityLayer.group);

  // Combat VFX: the pure effect pool + its draw layer (renderOrder ABOVE entities).
  // The pool is driven by the client (spawns from sim events); the renderer advances
  // + syncs it each frame on a render-ms clock. Read-only over the sim.
  const effects = new EffectSystem();
  const effectsLayer = new EffectsLayer(textures);
  scene.add(effectsLayer.group);
  const effectArt: EffectArtBundle = assets.effects ?? {};

  // Fog-of-war shroud overlay (Stage 3). Rebuilt only when the fog view changes (dirty-
  // checked below by a cheap per-frame signature) so an unchanged tick pays nothing.
  const shroud = new ShroudLayer();
  scene.add(shroud.group);
  let lastFogSig = '';
  // The fog view + local player of the LAST render() call, for fog-gated picking:
  // pickEntity must skip exactly the entities the entity layer did not draw, so it
  // reads the same fog the frame on screen was drawn with. Before the first render
  // (or with fog omitted) this is NO_FOG — everything pickable, matching the draw.
  let lastFog: FogView = NO_FOG;
  let lastLocalPlayer = 0;

  const entityAssets: EntityAssets = {
    typeInfo: assets.typeInfo,
    houseColor: (p) => assets.houseColor(p),
    ...(assets.damageDecals ? { damageDecals: assets.damageDecals } : {}),
  };

  function applyCamera(): void {
    const halfW = viewW / 2 / zoomLevel;
    const halfH = viewH / 2 / zoomLevel;
    camera.left = -halfW;
    camera.right = halfW;
    camera.top = halfH;
    camera.bottom = -halfH;
    camera.updateProjectionMatrix();
  }
  applyCamera();

  /**
   * Clamp the camera CENTER to the map's iso-diamond bbox so the view can't stray off
   * the world into the void frame. Camera world Y is +up; the bbox math works in screen
   * space (+Y down), so we negate on the way in and out.
   */
  function clampCamera(): void {
    const clamped = clampCameraToBounds(
      assets.map.width,
      assets.map.height,
      camera.position.x,
      -camera.position.y,
    );
    camera.position.x = clamped.sx;
    camera.position.y = -clamped.sy;
    camera.updateMatrixWorld();
  }

  /** Convert a client pixel (canvas-relative, +Y down) to a WORLD screen point. */
  function clientToWorldScreen(px: number, py: number): { sx: number; sy: number } {
    // NDC in [-1,1]; unproject through the ortho camera to world XY.
    const ndcX = (px / viewW) * 2 - 1;
    const ndcY = -((py / viewH) * 2 - 1);
    const v = new THREE.Vector3(ndcX, ndcY, 0).unproject(camera);
    // World Y is up (negated screen Y); the transform module works in screen space
    // where +Y is down, so flip Y back.
    return { sx: v.x, sy: -v.y };
  }

  return {
    render(world, ui): void {
      const selection: EntitySelection = { has: (id) => ui.selected.has(id) };
      const fog: FogView = ui.fog ?? NO_FOG;
      const localPlayer = ui.localPlayer ?? 0;
      // Remember the fog this frame is drawn with so pickEntity gates on the SAME view
      // (pick must never hit an entity the entity layer just hid under fog).
      lastFog = fog;
      lastLocalPlayer = localPlayer;
      entityLayer.sync(world, entityAssets, selection, fog, localPlayer);
      // Rebuild the shroud only when the fog view changed (version/enabled/dims signature).
      // The shroud DataTexture re-upload (ShroudLayer.sync -> needsUpdate) fires ONLY on this
      // change, so a static frame (same tick/version) pays nothing. See fogDirtySignature.
      const sig = fogDirtySignature(fog);
      if (sig !== lastFogSig) {
        shroud.sync(fog);
        lastFogSig = sig;
      }
      // Advance + draw combat VFX on a RENDER-ms clock (wall time — NOT the sim tick),
      // so flashes/explosions animate smoothly at rAF rate. Reads nothing on the sim.
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      effects.advance(nowMs);
      effectsLayer.sync(effects, nowMs);
      // LIVE ORE DECAL: push the current per-cell ore grid into the ore mesh so mined-out /
      // regrown fields track the world instead of the frozen load-time snapshot the minimap
      // already tracks. terrain.updateOre skips the GPU re-upload on unchanged frames, so this
      // is cheap; a view that omits oreGrid (static test view) leaves the decal at its build-time
      // alpha (unchanged behaviour).
      const ore = world.oreGrid?.();
      if (ore) terrain.updateOre(ore);
      three.render(scene, camera);
    },

    effects,
    effectArt,

    pickCell(px, py): Cell {
      const w = clientToWorldScreen(px, py);
      return screenToCell(w.sx, w.sy);
    },

    pickEntity(world, px, py): number | undefined {
      // Pure core: tolerant foundation/radius pick, FOG-GATED on the fog view of the
      // last render() (see pickEntityAt) so a fogged enemy the entity layer hid can
      // never be picked (cursor reticle / right-click intel leak).
      const cellHit = this.pickCell(px, py);
      const w = clientToWorldScreen(px, py);
      return pickEntityAt(world, cellHit, w, entityAssets.typeInfo, lastFog, lastLocalPlayer);
    },

    panBy(dx, dy): { dx: number; dy: number } {
      // Record the camera BEFORE the pan so we can report the delta the bounds clamp
      // actually kept (the anchor freeze needs the APPLIED, not the requested, delta).
      const beforeX = camera.position.x;
      const beforeY = camera.position.y;
      // Screen pixels -> world units at the current zoom. World Y is up, screen down.
      camera.position.x += dx / zoomLevel;
      camera.position.y -= dy / zoomLevel;
      clampCamera();
      // APPLIED delta (post-clamp), back in screen px: at the map edge the clamp absorbs
      // part of the requested pan. Realized world move -> screen px: world X is direct,
      // world Y is negated (screen +Y down), both scaled by zoom (world->screen).
      return {
        dx: (camera.position.x - beforeX) * zoomLevel,
        dy: -(camera.position.y - beforeY) * zoomLevel,
      };
    },

    zoom(factor): void {
      zoomLevel = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoomLevel * factor));
      applyCamera();
      clampCamera();
    },

    zoomStep(delta, cursorPx, cursorPy, continuous = false): void {
      // ZOOM-TO-CURSOR: keep the world point under the cursor fixed on screen. Record
      // the world point before the zoom, apply the new zoom, then shift the camera by
      // the pre/post delta so that same client px maps back to the same world point.
      // Without a cursor (keyboard/API zoom) this collapses to plain centered zoom.
      const anchor =
        cursorPx !== undefined && cursorPy !== undefined
          ? clientToWorldScreen(cursorPx, cursorPy)
          : undefined;
      // Pinch movements are smaller than a wheel notch. Preserve every fractional change.
      zoomLevel = continuous
        ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoomLevel + delta))
        : clampZoomStep(zoomLevel + delta);
      applyCamera();
      if (anchor) {
        const after = clientToWorldScreen(cursorPx!, cursorPy!);
        // World +Y is up; clientToWorldScreen returns screen-space (sy = -worldY), so
        // the x shift is direct and the y shift is negated.
        camera.position.x += anchor.sx - after.sx;
        camera.position.y -= anchor.sy - after.sy;
      }
      clampCamera();
    },

    zoomLevel(): number {
      return zoomLevel;
    },

    setViewInset(topPx, rightPx, bottomPx, leftPx): void {
      insetTop = topPx;
      insetRight = rightPx;
      insetBottom = bottomPx;
      insetLeft = leftPx;
    },

    centerOnCell(cx, cy): void {
      // cellToScreen at z=0, then into world (+Y up).
      const sx = (cx - cy) * 30;
      const sy = (cx + cy) * 15;
      camera.position.x = sx;
      camera.position.y = -sy;
      // VISIBLE-RECT CENTERING: the HUD occludes the canvas edges (top bar, right sidebar), so the
      // cell must land at the VISIBLE center, not the full-canvas center. viewInsetCameraShift gives
      // the world camera delta that does so (see its doc); a zero inset yields {0,0} (bit-identical
      // to full-canvas centering). Only centerOnCell applies it — picking / cellToClient stay in
      // real canvas px.
      const shift = viewInsetCameraShift(insetTop, insetRight, insetBottom, insetLeft, zoomLevel);
      camera.position.x += shift.dx;
      camera.position.y += shift.dy;
      clampCamera();
    },

    cellToClient(cx, cy): { px: number; py: number } {
      // Forward projection: cell -> screen (screen +Y down) -> world (+Y up) -> NDC
      // -> client pixels. Exact inverse of clientToWorldScreen + screenToCell.
      const sx = (cx - cy) * 30;
      const sy = (cx + cy) * 15;
      const v = new THREE.Vector3(sx, -sy, 0).project(camera);
      const px = ((v.x + 1) / 2) * viewW;
      const py = ((1 - v.y) / 2) * viewH;
      return { px, py };
    },

    resize(width, height): void {
      viewW = Math.max(1, width);
      viewH = Math.max(1, height);
      // Re-read the pixel ratio: browser zoom (cmd+/-) and dragging the window to a
      // monitor of a different density both CHANGE devicePixelRatio and fire resize.
      // setPixelRatio must be re-applied before setSize or the backing store stays
      // pinned at the boot-time ratio (blurry on densify, oversampled on de-densify).
      // Same-value guard: three's setPixelRatio has none and internally re-runs
      // setSize (a full drawing-buffer realloc) — an undebounced window-drag storm
      // would otherwise realloc the backbuffer twice per event for an unchanged DPR.
      const nextDpr = effectivePixelRatio(
        typeof window !== 'undefined' ? Math.min(2,window.devicePixelRatio,Math.sqrt(2600000/(innerWidth*innerHeight))) : undefined,
      );
      if (three.getPixelRatio() !== nextDpr) three.setPixelRatio(nextDpr);
      three.setSize(viewW, viewH, false);
      applyCamera();
    },

    dispose(): void {
      entityLayer.dispose();
      effectsLayer.dispose();
      shroud.dispose();
      props?.dispose();
      terrain.dispose();
      textures.dispose();
      three.dispose();
    },
  };
}
