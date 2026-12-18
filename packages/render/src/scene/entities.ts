// The ENTITY layer: reads the sim World each frame and rebuilds the sprite quads
// for buildings, units, and their UI overlays (hp bars, selection rings).
//
// READ-ONLY over the sim: this module NEVER mutates World or any Entity. It pulls
// position (leptons), facing, hp and owner off each entity, resolves the drawing
// data from the asset atlases, and emits three.js quads. Orders go through the sim
// elsewhere; nothing here writes back.
//
// WHAT V1 DRAWS
//   * Buildings: a single sprite quad anchored at the building's foundation, atlas
//     frame 0 (buildup/damage-state anims are later). Anchored so the sprite's
//     bottom sits on the foundation's front cell.
//   * Units: a sprite quad at the unit's exact LEPTON position, with the atlas frame
//     chosen by facing->frame (iso/facing.ts — the ONE place that mapping lives).
//   * Team color: the tinted texture from TextureCache (canvas pre-tint, documented
//     in textures.ts). Neutral/unremappable art shares the untinted texture.
//   * HP bar: a two-quad bar above any entity below full hp (green->red by fraction).
//   * Selection ring: a diamond outline quad under any selected entity id.
//   * Dead entities (EntityState.Dead) are skipped entirely.
//
// Because entity state changes every tick, this layer is re-driven each render call.
// The meshes themselves are POOLED and kept alive across frames: sync() acquires one
// slot per quad from a persistent pool, mutates its position/scale/renderOrder/UV/
// material in place, and hides (visible=false) any surplus slots left over from a
// busier prior frame — nothing is disposed per frame, so a static world produces zero
// GPU buffer churn. Geometry/material are freed only at dispose() (teardown).
// Interpolation is intentionally absent in v1 (draw at current tick positions — see
// renderer.ts FIDELITY note).

import * as THREE from 'three';
import type { SpriteAtlas, SpriteSequenceState, TurretAtlas } from '../assets/types.js';
import type { HouseColor } from '../assets/types.js';
import { leptonToScreen, cellToScreen, depthKey, LEPTONS_PER_CELL, HALF_TILE_W } from '../iso/transform.js';
import { facingToFrame, facingToFrameSector, quantizeFacing, VEHICLE_32_FACING_LAYOUT, type FacingLayout } from '../iso/facing.js';
import { walkAnimStep, buildupFrame, buildupReveal, loopFrame } from './anim.js';
import { TextureCache } from './textures.js';
import { NO_FOG, shouldDrawEntityFootprint, type FogView } from './fog.js';

/** Read-only entity view the layer draws from (a superset-compatible Entity shape). */
export interface EntityView {
  readonly id: number;
  readonly typeId: number;
  readonly owner: number;
  readonly cellX: number;
  readonly cellY: number;
  readonly posX: number;
  readonly posY: number;
  readonly facing: number;
  /**
   * The TURRET facing (uint16 BAM), for units whose art carries a separate turret
   * part. The sim tracks this on every entity (turretFacing === facing for
   * non-turreted units), so it is always defined; the render layer only USES it when
   * the atlas has a {@link SpriteAtlas.turret}. Reading it never mutates the sim.
   */
  readonly turretFacing: number;
  readonly hp: number;
  /** EntityState int; 2 === Dead (mirrors @vanguard/sim EntityState.Dead). */
  readonly state: number;
  /**
   * The sim tick this entity was created on (round-4 c2). When present, buildup/reveal
   * timing keys off it — a building first SEEN long after placement (render starvation,
   * scrolled-away camera, late scouting) draws its idle body instead of replaying its
   * whole construction. Optional so lightweight fixtures/adapters without the field keep
   * the old first-seen approximation.
   */
  readonly spawnTick?: number;
}

/** Read-only world view: just what the entity layer needs, no sim coupling. */
export interface WorldView {
  /** Iterate live entities in deterministic order. */
  entitiesInOrder(): Iterable<EntityView>;
  /** Resolve an interned type id to its canonical type string. */
  typeName(typeId: number): string | undefined;
  /**
   * The current RENDER clock: the world's tick count (read-only). Drives the walk
   * cycle + buildup progression. Reading it never mutates the sim (Stage 3 contract:
   * animation is a pure function of the tick). Optional so pre-Stage-3 callers /
   * tests that omit it fall back to the static (frame-0 / ready) poses.
   */
  tick?(): number;
  /**
   * Current ore-bail cargo carried by a harvester entity id, or undefined when the id is not a
   * harvester (or the running adapter predates this accessor). Read-only over the sim: the client
   * adapter reads the harvester economy state keyed by entity id (harvesterStateOf(...).cargo) and
   * never mutates it. Optional so pre-cargo callers / non-harvester fixtures omit it — the pip row
   * is then simply not drawn.
   */
  harvesterCargo?(entityId: number): number | undefined;
  /**
   * The LIVE per-cell ore bail grid (row-major `y*width+x`, `Uint16Array`), for the main-view
   * ore decal so it tracks mined-out / regrown fields instead of the frozen load-time snapshot
   * (the minimap already reads the same live grid). Read-only over the sim — the renderer only
   * reads it to update vertex alpha. Optional so pre-Stage-3 callers / static test views omit it,
   * in which case the ore decal keeps its build-time alpha (unchanged behaviour).
   */
  oreGrid?(): Uint16Array | undefined;
}

/** Per-type drawing metadata the caller resolves from rules + atlases. */
export interface EntityTypeInfo {
  /** The sprite atlas for this type. */
  readonly atlas: SpriteAtlas;
  /** True if this type is a building (anchor at foundation, no facing frame). */
  readonly isBuilding: boolean;
  /**
   * True if this unit type gathers ore (vanilla `Harvester=yes`). A SELECTED harvester shows a
   * row of cargo pips under its hp bar (filled proportional to {@link harvesterCapacity}); every
   * other type shows none. Optional — omitted (falsey) for non-harvesters, so existing fixtures
   * are unchanged.
   */
  readonly isHarvester?: boolean;
  /**
   * Ore-bail carry capacity of this harvester (vanilla `Storage=` on the HARV), used as the pip
   * row's denominator. Only meaningful when {@link isHarvester}; omitted otherwise. A missing or
   * <=0 capacity draws no pips (nothing to divide by).
   */
  readonly harvesterCapacity?: number;
  /** Foundation size in cells (buildings); ignored for units. */
  readonly foundation?: { readonly w: number; readonly h: number };
  /** Max hp (Strength) for the hp-bar fraction. */
  readonly maxHp: number;
  /** Facing layout for units; defaults applied when omitted. */
  readonly facingLayout?: FacingLayout;
  /**
   * Ground move SPEED in leptons/tick, used to time the walk cycle to the unit's
   * motion so its feet don't slide (see {@link walkTicksPerFrame}). Optional — when
   * omitted the render layer uses the fixed {@link WALK_TICKS_PER_FRAME} cadence, so
   * callers that don't resolve speed are byte-for-byte unchanged.
   */
  readonly moveLeptonsPerTick?: number;
  /**
   * Optional one-shot BUILDUP sprite for a building: its own atlas + the tick rate
   * to play it at. When present, a freshly-placed building of this type plays the
   * buildup once (body frames 0..buildingBodyFrames-1) before swapping to its idle
   * sprite. The `*MK` buildup SHPs resolve via the urban theater fallback; retail
   * *MK atlases pack shadow silhouettes in their second half, so the render layer
   * clamps the one-shot to the BODY frames and draws the shadow half as a shadow pass
   * (see drawEntity). Omitted only when no buildup art resolves at all — the building
   * then fades in instead.
   */
  readonly buildup?: { readonly atlas: SpriteAtlas; readonly ticksPerFrame: number };
  /**
   * Optional IDLE ACTIVE-ANIMATION overlay for a running structure: its own atlas (the
   * RA2 `<image>_A` / `_B` SHP — power-plant hum, radar-dish rotation, con-yard cranes)
   * whose frames + offsets align with the body sprite, plus the tick rate to loop it at.
   * When present AND the building is not mid-buildup, the render layer composites the
   * current {@link loopFrame} frame straight over the idle body at the same anchor, so a
   * running structure animates like retail RA2 / Chrono Divide instead of sitting static.
   * Omitted for buildings with no active-anim SHP (e.g. the refinery/sentry in the slice),
   * which then simply render their static body. See the /assets/sprite/anim plugin route.
   */
  readonly idleAnim?: { readonly atlas: SpriteAtlas; readonly ticksPerFrame: number };
}

/** Everything the entity layer needs that lives outside the sim. */
export interface EntityAssets {
  /** Resolve a type NAME to its drawing info, or undefined to skip (no art). */
  typeInfo(typeName: string): EntityTypeInfo | undefined;
  /** House color for a player index (for team-color tint). */
  houseColor(player: number): HouseColor;
  /**
   * The procedural damage-decal sheet used to overlay scorch/smoke on damaged HD
   * buildings. Optional — absent when the install/build ships no decal art, in which
   * case damaged HD buildings simply show no decals (retail frame swap still works).
   */
  readonly damageDecals?: DamageDecalArt;
}

/** Which entity ids are currently selected (for selection rings). */
export interface EntitySelection {
  has(id: number): boolean;
}

/** DEAD marker — mirrors @vanguard/sim EntityState.Dead. */
const STATE_DEAD = 2;
/** MOVING marker — mirrors @vanguard/sim EntityState.Moving (walk cycle plays). */
const STATE_MOVING = 1;
/**
 * DEFAULT render ticks per infantry walk-cycle frame, used when a unit's move speed
 * is unknown. At the sim's 15 tps a stride of 2 reads the ~6-frame walk cycle at a
 * natural infantry cadence. Speed-aware units override this via {@link walkTicksPerFrame}.
 */
export const WALK_TICKS_PER_FRAME = 2;
/**
 * Leptons a unit travels per stride (one full swap of the two walk contact frames).
 * A foot plants roughly every half cell of ground travel, so holding each walk frame
 * for `stride/speed` ticks keeps the feet on the ground instead of sliding. 128
 * leptons = half a cell (LEPTONS_PER_CELL/2) reads as one footfall for RA2 infantry.
 */
export const WALK_LEPTONS_PER_STRIDE = 128;

/**
 * Ticks-per-walk-frame derived from a unit's ground speed (leptons/tick), so the
 * stride matches the distance covered and feet don't slide. Faster units flip walk
 * frames sooner (fewer ticks per frame); a stopped/unknown-speed unit falls back to
 * {@link WALK_TICKS_PER_FRAME}. Deterministic integer math (round-half-up, clamped to
 * >=1) — the render clock is integer ticks, so this must be too. Pure + unit-tested.
 */
export function walkTicksPerFrame(leptonsPerTick: number): number {
  if (!(leptonsPerTick > 0)) return WALK_TICKS_PER_FRAME;
  // Half the stride distance is one contact frame; ticks to cross it = dist/speed.
  const halfStride = WALK_LEPTONS_PER_STRIDE / 2;
  const t = Math.floor((halfStride + leptonsPerTick - 1) / leptonsPerTick); // ceil, integer
  return t < 1 ? 1 : t;
}
/**
 * Shadow decal opacity: RA2 drop shadows are a ~50% black overlay. Applied to both
 * the baked shadow-frame quad and the synthetic blob so all shadows read uniformly.
 */
export const SHADOW_OPACITY = 0.45;
/**
 * Screen offset (px) of a synthetic blob shadow from its entity anchor. The voxel
 * light comes from the top-left (voxelRender LIGHT_DIR), so the shadow falls to the
 * lower-RIGHT: +x right, +y down. A few px lifts the unit off its own shadow instead
 * of it sitting centered (the "floating" read).
 */
export const SHADOW_OFFSET_X = 4;
export const SHADOW_OFFSET_Y = 3;

/**
 * Dimetric projection constants for a voxel vehicle's TURRET pivot. These MUST match
 * the prerenderer's PX_PER_UNIT_* (apps/client/dev/voxelRender.ts) so the turret quad
 * lands over the hull exactly as the atlases were baked. The served pivot is already
 * scaled by the model-fit scale (in the same pixel units as the atlas frames); the
 * render layer only rotates it by the BODY facing and projects to a screen delta.
 * Duplicated here (not imported) because the render package must not depend on the
 * dev asset server — the same pattern facing.ts uses to document that projection.
 */
const TURRET_PX_PER_UNIT_X = 1;
const TURRET_PX_PER_UNIT_Y = 0.5;
const TURRET_PX_PER_UNIT_Z = 1.7;

/**
 * Project a turret pivot `[x, y, z]` (body render frame, model-scaled pixel units)
 * to a screen-space `{dx, dy}` offset from the body draw anchor, for a given BODY
 * facing (uint16 BAM). The pivot is a fixed point on the hull, so its (x, y) rotate
 * with the body; z lifts straight up on screen (turret sits atop the hull). Pure —
 * unit-tested. `dy` is in +Y-DOWN screen pixels (the same convention drawSprite uses
 * before negating for three.js). Facing 0 = north; increasing facing = clockwise.
 */
export function turretPivotScreenOffset(
  pivot: readonly [number, number, number],
  bodyFacing: number,
): { dx: number; dy: number } {
  // Body facing angle: 0..2π clockwise from north, matching voxelRender.facingAngle
  // (facing/65536 of a full turn).
  const angle = (((bodyFacing % 65536) + 65536) % 65536) / 65536 * 2 * Math.PI;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  // rotateZ(x, y) about the up axis (same as voxelRender.rotateZ).
  const rx = pivot[0] * c - pivot[1] * s;
  const ry = pivot[0] * s + pivot[1] * c;
  const rz = pivot[2];
  // Same reflected dimetric projection the prerenderer bakes with (voxelRender
  // projectFacing): screenX=(y-x), screenY_down=-(x+y)*PXY - z*PXZ. So the turret
  // quad lands over the hull FRONT for facing 0 (up-right), not point-reflected.
  const dx = (ry - rx) * TURRET_PX_PER_UNIT_X;
  const dy = -(rx + ry) * TURRET_PX_PER_UNIT_Y - rz * TURRET_PX_PER_UNIT_Z;
  return { dx, dy };
}

/**
 * Select the infantry animation frame for a sequenced atlas by movement state,
 * facing, and render tick. Moving units run their `walk` cycle; everything else
 * holds the `ready` pose. Falls back through: the requested state -> `ready` ->
 * `guard` -> a bare facing-sector frame (frame === sector) when no sequence state
 * matches, so a partially-specified Sequence never indexes past the atlas.
 *
 * Pure (given a tick): the ONE place infantry frame selection lives, unit-tested
 * against synthetic sequence tables.
 *
 * `ticksPerFrame` times the walk cadence; when omitted it falls back to the fixed
 * {@link WALK_TICKS_PER_FRAME} so existing callers are unchanged. Speed-aware callers
 * pass {@link walkTicksPerFrame}(speed) so the stride matches ground travel.
 */
export function infantryFrame(
  atlas: SpriteAtlas,
  facing: number,
  moving: boolean,
  nowTick: number,
  layout?: FacingLayout,
  ticksPerFrame: number = WALK_TICKS_PER_FRAME,
): number {
  const seq = atlas.sequence;
  const facings = seq?.facings ?? 8;
  // Quantize facing to the sequence's facing count (infantry: 8).
  const sector = facingToFrameSector(facing, {
    facings,
    sequenceStart: 0,
    startSector: 0,
    clockwise: true,
    ...(layout ?? {}),
  });
  if (!seq) {
    // No sequence: bare directional sprite — frame === sector, clamped.
    return sector < atlas.frameCount ? sector : 0;
  }
  const state: SpriteSequenceState | undefined = moving
    ? (seq.states['walk'] ?? seq.states['ready'] ?? seq.states['guard'])
    : (seq.states['ready'] ?? seq.states['guard'] ?? seq.states['walk']);
  if (!state) return sector < atlas.frameCount ? sector : 0;

  const animStep = moving ? walkAnimStep(nowTick, ticksPerFrame) : 0;
  const count = state.count > 0 ? state.count : 1;
  const anim = ((animStep % count) + count) % count;
  const facingTerm = state.facingStride > 0 ? sector * state.facingStride : 0;
  const frame = state.start + facingTerm + anim;
  return frame >= 0 && frame < atlas.frameCount ? frame : 0;
}

/**
 * Fraction of hp remaining, clamped to [0, 1]. maxHp<=0 yields 1 (full) so an
 * unknown-strength type never shows a phantom empty bar. Pure math — unit tested.
 */
export function hpFraction(hp: number, maxHp: number): number {
  if (maxHp <= 0) return 1;
  const f = hp / maxHp;
  return f < 0 ? 0 : f > 1 ? 1 : f;
}

/**
 * DISCRETE health-bar color by fraction (RA2-faithful three-tier, not a gradient):
 *   * frac > {@link HP_DAMAGED_THRESHOLD} (0.5)  -> green  (healthy)
 *   * frac > {@link HP_HEAVY_THRESHOLD}   (0.25) -> yellow (damaged)
 *   * else                                        -> red    (heavy)
 * Reuses the same two thresholds the building damage-frame/decal path keys off, so the bar
 * flips color at exactly the tiers the sprite damage art changes at. Pure — unit tested at
 * the tier pins (0.6 green, 0.4 yellow, 0.2 red).
 */
export function hpBarColor(frac: number): Rgb {
  if (frac > HP_DAMAGED_THRESHOLD) return [0, 1, 0]; // green
  if (frac > HP_HEAVY_THRESHOLD) return [1, 1, 0]; // yellow
  return [1, 0, 0]; // red
}

type Rgb = readonly [number, number, number];

/** Narrowest hp bar (px): the classic fixed unit-bar width — small sprites never shrink below it. */
export const HP_BAR_MIN_W = 30;
/** Widest hp bar (px): a cap so a huge HD building's bar doesn't stretch across the screen. */
export const HP_BAR_MAX_W = 64;
/** Gap (px) between the drawn sprite's top edge and the hp bar (and, offset below it, the pip row). */
export const HP_BAR_MARGIN = 8;

/**
 * cycle-5 P2-8: hp-bar width for an entity drawn `drawnW` px wide (frame width * renderScale):
 * half the drawn width, clamped to [{@link HP_BAR_MIN_W}, {@link HP_BAR_MAX_W}]. Units (~50px
 * frames) stay at the familiar 30px bar; big HD buildings get a bar that reads against their
 * footprint instead of a sliver. Non-finite / degenerate input falls back to the minimum. Pure.
 */
export function hpBarWidth(drawnW: number): number {
  if (!Number.isFinite(drawnW) || drawnW <= 0) return HP_BAR_MIN_W;
  const w = drawnW * 0.5;
  return w < HP_BAR_MIN_W ? HP_BAR_MIN_W : w > HP_BAR_MAX_W ? HP_BAR_MAX_W : w;
}

/**
 * The Y coordinate (in +Y-UP screen space, three.js convention) of the drawn sprite's TOP edge,
 * computed EXACTLY the way {@link EntityRenderer.drawSprite} positions the frame so overlays
 * (hp bar, cargo pips) can never drift off the art.
 *
 * drawSprite places the frame's CENTER at, in +Y-DOWN pixel space,
 *   py = anchor.sy + ((f.offsetY + f.h/2) - spriteHeight/2) * scale
 * then flips to three.js +Y-up via `-py`. The drawn top edge is half the drawn frame height above
 * that center: `-py + (f.h*scale)/2`.
 *
 * This is the single source of truth: real RA2 SHP frames are trimmed with a non-zero offsetY
 * inside a larger spriteHeight box, so keying an overlay off `anchor.sy` and the TRIMMED frame
 * height alone (the old bug) landed the bar ON the sprite or floating above it. The HD art path
 * (renderScale < 1) is handled identically — `scale` is the caller's `atlas.renderScale ?? 1`, the
 * same factor drawSprite applies to offsetY, f.h, and spriteHeight. Pure.
 */
export function drawnSpriteTop(
  anchorSy: number,
  f: { readonly h: number; readonly offsetY: number },
  atlas: { readonly spriteHeight: number },
  scale: number,
): number {
  const py = anchorSy + (f.offsetY + f.h / 2 - atlas.spriteHeight / 2) * scale;
  return -py + (f.h * scale) / 2;
}

/**
 * The X coordinate (screen +x-right) of the drawn sprite's horizontal CENTER, computed EXACTLY the
 * way {@link EntityRenderer.drawSprite} positions the frame so overlays (selection ring, hp bar,
 * cargo pips, damage decals) can never drift off the body horizontally — the mirror of
 * {@link drawnSpriteTop} for the X axis.
 *
 * drawSprite places the frame's center at `px = anchor.sx + (frameCenterX - boxCx)` where
 * `frameCenterX = (f.offsetX + f.w/2)*scale` and `boxCx = (spriteWidth/2)*scale`, i.e.
 *   px = anchor.sx + (f.offsetX + f.w/2 - spriteWidth/2) * scale.
 *
 * This absorbs the HD "retail anchor bake" offsetX: an HD building's frame carries a non-zero
 * offsetX so its body draws shifted left/right of the raw foundation-center anchor. Overlays that
 * key off the raw `anchor.sx` therefore sat up to ~16px off the body; keying them off THIS value
 * pins them to the SAME horizontal center as the body. For a horizontally-CENTERED SHP frame
 * (offsetX == (spriteWidth - f.w)/2) the correction is exactly 0, so retail SHP overlays don't
 * move. Pure.
 */
export function drawnSpriteCenterX(
  anchorSx: number,
  f: { readonly w: number; readonly offsetX: number },
  atlas: { readonly spriteWidth: number },
  scale: number,
): number {
  return anchorSx + (f.offsetX + f.w / 2 - atlas.spriteWidth / 2) * scale;
}

/** Clamp `v` into [lo, hi] (lo/hi may arrive in any order). */
function clampNum(v: number, lo: number, hi: number): number {
  const min = Math.min(lo, hi);
  const max = Math.max(lo, hi);
  return v < min ? min : v > max ? max : v;
}

/** Base half-width (px) of the pooled selection-ring diamond geometry (a ~1-unit ring). */
export const SELECTION_RING_BASE_W = 24;

/**
 * Scale factor for the selection-ring diamond so it spans an entity's footprint. A UNIT (or a
 * missing footprint) keeps the base ~cell-sized ring (scale 1). A BUILDING scales to its drawn
 * ground footprint: the body is drawn `(w+h)*HALF_TILE_W` px wide, so a ring that spans it has
 * half-width `(w+h)*HALF_TILE_W/2`, i.e. scale `(w+h)*HALF_TILE_W/(2*base)` over the base geometry —
 * without this, a 4x4 con-yard (drawn 240px) got the same tiny ~48px diamond as an infantryman,
 * while its hp bar already scaled to the footprint. Pure — unit tested.
 */
export function selectionRingScale(foundation: { w: number; h: number } | undefined): number {
  if (foundation === undefined) return 1;
  return ((foundation.w + foundation.h) * HALF_TILE_W) / (2 * SELECTION_RING_BASE_W);
}

/** The vertical draw params for a sprite frame clipped to its BOTTOM `reveal` fraction. */
export interface RevealVertical {
  /** World-space quad height (full frame height * scale * reveal). */
  readonly scaleY: number;
  /** World-space quad center Y (+Y up); the quad's BOTTOM edge stays pinned as it grows. */
  readonly centerYUp: number;
  /** Atlas V of the top of the VISIBLE sub-rect (bottom V, v1, is unchanged). */
  readonly v0: number;
}

/**
 * Vertical draw params to show only the BOTTOM `reveal` fraction of a sprite frame, base pinned
 * (a building rising out of the ground). Quad bottom vertices sample v1 (frame base row
 * `f.y+f.h`), top vertices sample v0; clipping to the bottom fraction raises v0 to
 * `(f.y + f.h*(1-reveal))/atlasHeight`, shrinks the quad height to `f.h*reveal*scale`, and shifts
 * the center up by half the removed height so the base edge does not move. `reveal === 1`
 * reproduces the full-frame draw EXACTLY (v0 = f.y/atlasHeight, full height, unchanged center),
 * so the non-reveal path is bit-identical. Pure — unit tested.
 */
export function revealSubFrame(
  f: { readonly y: number; readonly h: number; readonly offsetY: number },
  atlas: { readonly spriteHeight: number; readonly color: { readonly height: number } },
  scale: number,
  anchorSy: number,
  reveal: number,
): RevealVertical {
  const r = reveal < 0 ? 0 : reveal > 1 ? 1 : reveal;
  const fullCenter = drawnSpriteTop(anchorSy, f, atlas, scale) - (f.h * scale) / 2;
  const scaleY = f.h * r * scale;
  // Base edge (full quad bottom) is fullCenter - f.h*scale/2; new center sits scaleY/2 above it.
  const centerYUp = fullCenter - (f.h * scale) / 2 + scaleY / 2;
  const v0 = (f.y + f.h * (1 - r)) / atlas.color.height;
  return { scaleY, centerYUp, v0 };
}

/** Number of cargo pips in a selected harvester's load row (fixed 5, RA2-ish quantized read). */
export const CARGO_PIP_COUNT = 5;

/**
 * How many of the {@link CARGO_PIP_COUNT} pips are FILLED for a given cargo/capacity.
 *
 * cycle-4 P2-7: round(cargo/capacity * N) misstates the BOUNDARIES — a single bail (1/40, N=5 ->
 * round(0.125)=0) shows an EMPTY row while the harvester is carrying ore, and a nearly-full load
 * (39/40 -> round(4.875)=5) shows FULL before it actually is. The honest quantization is:
 *   * cargo <= 0            -> 0        (empty row)
 *   * cargo >= capacity     -> N        (full row — only when TRULY full/overfull)
 *   * else                  -> clamp(1, N-1, floor(cargo/capacity * N))  (partial: >=1 pip lit,
 *                              and NEVER the last pip until genuinely full)
 * So any non-zero cargo lights at least one pip, and the last pip lights only at true capacity.
 * A degenerate capacity (<=0) or non-finite cargo yields 0. Pure integer read — unit tested at the
 * boundaries (1 bail, capacity-1, full).
 */
export function filledCargoPips(cargo: number, capacity: number, pips: number = CARGO_PIP_COUNT): number {
  if (!(capacity > 0) || !Number.isFinite(cargo) || cargo <= 0) return 0;
  if (cargo >= capacity) return pips; // truly full/overfull -> every pip
  // Partial load: at least 1 pip, never the final pip (that is reserved for a genuinely full load).
  const raw = Math.floor((cargo / capacity) * pips);
  const lo = 1;
  const hi = pips - 1 > 0 ? pips - 1 : 1; // guard tiny N (pips===1): partials still light the one pip
  return raw < lo ? lo : raw > hi ? hi : raw;
}

/**
 * HP fraction AT OR BELOW which a building shows its DAMAGED art (yellow-damage in RA2).
 * Strictly above this the healthy art draws. Mirrors RA2's `[General] ConditionYellow`
 * default (0.5) — ModEnc: damaged at-or-below 50%. The retail damaged-FRAME swap, the HD
 * damage-DECAL overlay, and the hp-bar yellow tier all key off this threshold with the
 * same at-or-below comparator (cycle-5 P2-7 aligned all three).
 */
export const HP_DAMAGED_THRESHOLD = 0.5;
/**
 * HP fraction below which damage is HEAVY (red-damage in RA2). There is no separate
 * retail SHP frame for red in the probed slice, so the retail path reuses the yellow
 * damaged frame; the HD path stacks HEAVIER decals below this. Mirrors RA2's
 * `[General] ConditionRed` default (0.25).
 */
export const HP_HEAVY_THRESHOLD = 0.25;

/**
 * The number of BODY (non-shadow) frames in a building atlas: the shadow-half base
 * when the atlas carries a populated shadow half (RA2 stores shadows as the second
 * half), else the whole frame count. Pure — the damaged-frame math indexes only the
 * body half.
 */
export function buildingBodyFrames(atlas: SpriteAtlas): number {
  return atlas.shadowFrameBase ?? atlas.frameCount;
}

/**
 * True when a building's BODY atlas is HD art (an AI-generated hi-dpi sprite that carries a
 * {@link SpriteAtlas.renderScale} to shrink its large frame to the SHP iso footprint), rather
 * than a retail SHP (which omits renderScale and draws 1:1). This is the single discriminator
 * the render layer uses to decide HD-vs-retail body behaviour — used to SUPPRESS the retail
 * `_A` idle-anim overlay over an HD body it cannot align to (see drawEntity). A retail SHP with
 * no renderScale, or one explicitly at 1, is NOT HD. Pure + unit-tested.
 */
export function bodyUsesHdArt(atlas: SpriteAtlas): boolean {
  return atlas.renderScale !== undefined && atlas.renderScale !== 1;
}

/**
 * Select the body FRAME index for a building given its hp fraction, honoring the RA2
 * "damaged frames are the second half of the active frames" convention.
 *
 * A building's body half packs `[healthy-anim …][damaged-anim …]`; the damaged run
 * begins at `floor(bodyFrames / 2)`. So:
 *   * hp fraction >  {@link HP_DAMAGED_THRESHOLD}  -> frame 0 (healthy idle).
 *   * hp fraction <= {@link HP_DAMAGED_THRESHOLD}  -> the first DAMAGED frame
 *     (`floor(bodyFrames / 2)`), clamped into range.
 * cycle-5 P2-7: damaged AT-OR-BELOW the threshold (ModEnc ConditionYellow: "damaged at or below
 * 50%") — previously `>= 0.5` stayed healthy at exactly half hp while the hp BAR already showed
 * yellow (hpBarColor is green only STRICTLY above the threshold). Frame swap, HD decal overlay,
 * and bar now flip at the identical fraction.
 * With only one body frame (no damage art) this returns 0 at every hp — the building
 * simply never swaps, and the HD/decal path (or nothing) carries the damage read.
 * Pure + unit-tested; the ONE place the retail damaged-frame index is decided.
 */
export function damagedBuildingFrame(bodyFrames: number, hpFrac: number): number {
  if (bodyFrames <= 1) return 0;
  if (hpFrac > HP_DAMAGED_THRESHOLD) return 0;
  const damagedStart = Math.floor(bodyFrames / 2);
  return damagedStart < bodyFrames ? damagedStart : bodyFrames - 1;
}

/**
 * A 1x1 quad centered at the origin whose UVs sample the atlas rect (u0,v0)-(u1,v1).
 * The sprite textures use flipY=false, so atlas data row 0 (the frame's TOP row)
 * sits at V=0: sample V DIRECTLY — the quad's top vertices take v0 and the bottom
 * take v1. Emitting 1-v here samples the vertical MIRROR of the atlas (frames read
 * other frames' pixels or transparent gutter — the invisible-buildings bug, same
 * root cause as the terrain UV fix). The mesh is scaled to the frame's pixel size
 * by the caller.
 */
export function makeSpriteQuad(u0: number, v0: number, u1: number, v1: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  // Corners: bottom-left, bottom-right, top-right, top-left (CCW).
  const pos = [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0];
  // Bottom of the quad samples the atlas rect's BOTTOM row (v1); top samples v0.
  const uv = [u0, v1, u1, v1, u1, v0, u0, v0];
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

/**
 * Overwrite a sprite quad's UV attribute in place to sample the atlas rect
 * (u0,v0)-(u1,v1), same direct-V convention as {@link makeSpriteQuad} (bottom vertices
 * take v1, top take v0). Pooled sprite meshes reuse ONE geometry across frames and only
 * mutate these UVs, so no BufferGeometry is allocated per frame. Marks the attribute
 * needsUpdate so three.js re-uploads it.
 */
export function setSpriteQuadUv(geom: THREE.BufferGeometry, u0: number, v0: number, u1: number, v1: number): void {
  const uv = geom.getAttribute('uv') as THREE.BufferAttribute;
  const a = uv.array as Float32Array;
  // bottom-left, bottom-right, top-right, top-left — matching makeSpriteQuad order.
  a[0] = u0; a[1] = v1;
  a[2] = u1; a[3] = v1;
  a[4] = u1; a[5] = v0;
  a[6] = u0; a[7] = v0;
  uv.needsUpdate = true;
}

/**
 * A unit-radius circular fan (SEG segments) centered at the origin, reused by every
 * blob shadow via mesh.scale (rx, ry). Built ONCE and mutated only by scale — the old
 * per-unit-per-frame ellipse geometry is gone. 16 segments matches the prior blob look.
 */
const BLOB_SEG = 16;
function makeUnitCircleFan(): THREE.BufferGeometry {
  const pos: number[] = [0, 0, 0];
  const idx: number[] = [];
  for (let i = 0; i <= BLOB_SEG; i++) {
    const a = (i / BLOB_SEG) * Math.PI * 2;
    pos.push(Math.cos(a), Math.sin(a), 0);
  }
  for (let i = 1; i <= BLOB_SEG; i++) idx.push(0, i, i + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

/**
 * The procedural DAMAGE-DECAL sheet: a small atlas of scorch/smoke marks (one 512px
 * sheet of 4 marks, generated + committed like the other HD art) the render layer
 * stamps over a damaged HD building. Each mark is one cell of a uniform grid over the
 * sheet, indexed 0..count-1. House-neutral (drawn from the color plane, no remap).
 */
export interface DamageDecalArt {
  readonly atlas: SpriteAtlas;
  /** How many distinct marks the sheet holds (grid cells across the atlas). */
  readonly markCount: number;
}

/** One placed damage decal: which mark, where (screen px offset from anchor), how big. */
export interface DecalPlacement {
  /** Mark index into the decal sheet (0..markCount-1). */
  readonly mark: number;
  /** Screen-x offset from the building anchor, in px (+right). */
  readonly dx: number;
  /** Screen-y offset from the building anchor, in px (+down, screen convention). */
  readonly dy: number;
  /** Decal draw size in px (square). */
  readonly size: number;
}

/**
 * A tiny deterministic 32-bit hash -> [0,1) stream seeded by an integer. Mulberry32:
 * the SAME seed yields the SAME sequence on every call, so a building's decal layout
 * is stable across frames (and machines). Pure — used only for decal placement.
 */
function seededRng(seed: number): () => number {
  let a = (seed | 0) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministically place damage decals over a building of the given DRAWN footprint,
 * seeded ONLY by the entity id + the damage tier — so the same building at the same
 * damage level always gets the SAME marks in the SAME spots (no per-frame sparkle).
 *
 * `heavy` (hp below the red threshold) roughly doubles the mark count so heavier
 * damage reads as more scorching. Marks are scattered within the building's drawn
 * width/height box, biased toward the lower-center (where structural damage shows),
 * each picking one of `markCount` sheet marks at a size proportional to the building.
 * Pure + unit-tested (same id -> identical placements).
 */
export function damageDecalPlacements(
  entityId: number,
  drawnW: number,
  drawnH: number,
  markCount: number,
  heavy: boolean,
): DecalPlacement[] {
  if (markCount <= 0 || drawnW <= 0 || drawnH <= 0) return [];
  const base = heavy ? 5 : 3;
  // Seed folds in the tier so the heavy layout is a superset-ish reshuffle, still
  // fully determined by (id, tier). XOR a tier salt so heavy != light for the same id.
  const rng = seededRng((entityId * 2654435761) ^ (heavy ? 0x9e3779b9 : 0x1b873593));
  const size = Math.max(12, Math.min(drawnW, drawnH) * (heavy ? 0.42 : 0.34));
  const out: DecalPlacement[] = [];
  for (let i = 0; i < base; i++) {
    const mark = Math.floor(rng() * markCount) % markCount;
    // Scatter across the middle band of the footprint, biased slightly downward.
    const dx = (rng() - 0.5) * drawnW * 0.7;
    const dy = (rng() * 0.6 - 0.15) * drawnH * 0.6;
    const jitter = 0.75 + rng() * 0.5;
    out.push({ mark, dx, dy, size: size * jitter });
  }
  return out;
}

/**
 * A rebuildable group of entity quads. `sync(world, assets, selection)` clears and
 * repopulates a THREE.Group with textured sprite quads + overlays for the current
 * world state. The group is the caller's to add to the scene once; sync mutates it
 * in place each frame. dispose() frees the pooled geometries/materials.
 */
export class EntityLayer {
  readonly group = new THREE.Group();
  private readonly textures: TextureCache;
  private readonly sharedQuad = new THREE.PlaneGeometry(1, 1);
  private readonly unitCircle = makeUnitCircleFan();
  /**
   * POOLS of live meshes, one array per mesh kind. Each frame sync() walks a cursor
   * from 0 and acquires the next slot (allocating a new mesh only when the pool must
   * grow past the busiest prior frame); at frame end the surplus tail is hidden. Meshes
   * are never removed from the group or disposed per frame — only at {@link dispose}.
   */
  private readonly spritePool: THREE.Mesh[] = [];
  private readonly blobPool: THREE.Mesh[] = [];
  private readonly barPool: THREE.Mesh[] = [];
  /** Cargo-pip quads (selected harvesters). Pooled exactly like the hp bars — shared unit
   *  geometry, own material; only scale/position/color mutate per frame (no per-frame alloc). */
  private readonly pipPool: THREE.Mesh[] = [];
  private readonly ringPool: THREE.LineSegments[] = [];
  private spriteCursor = 0;
  private blobCursor = 0;
  private barCursor = 0;
  private pipCursor = 0;
  private ringCursor = 0;
  /**
   * First render-tick each BUILDING entity id EXISTED (its placement tick), so the
   * buildup one-shot can play from placement. Recorded for every live building —
   * including enemy buildings currently hidden by fog — and kept until the building
   * dies/despawns, NOT when it merely fogs out of view: dropping it on fog-out
   * re-seeded the clock on re-scout and REPLAYED the one-shot buildup every time the
   * player re-sighted an old enemy building. Render-layer state only — never a sim
   * write. Ids are monotonic per world; the map is bounded by the live building count
   * (pruned each frame against the live set).
   */
  private readonly placedTick = new Map<number, number>();
  /**
   * Persistent draw scratch: refilled + re-sorted every frame (length reset to 0, never
   * reallocated) with a precomputed painter {@link entityDepth} per entry so the sort is
   * a bare numeric compare. Paired with a persistent live-buildings set for the same reason.
   */
  private readonly drawList: { e: EntityView; info: EntityTypeInfo; name: string; depth: number }[] = [];
  private readonly liveBuildings = new Set<number>();

  constructor(textures: TextureCache) {
    this.textures = textures;
    this.group.renderOrder = 10;
  }

  /**
   * Acquire the next pooled TEXTURED sprite quad (own geometry + own MeshBasicMaterial),
   * growing the pool only when this frame is busier than any prior one. The returned mesh
   * is made visible; its geometry UVs and material are the caller's to mutate in place.
   */
  private acquireSprite(): THREE.Mesh {
    let mesh = this.spritePool[this.spriteCursor];
    if (!mesh) {
      const geom = makeSpriteQuad(0, 0, 1, 1);
      const mat = new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.01 });
      mesh = new THREE.Mesh(geom, mat);
      this.spritePool[this.spriteCursor] = mesh;
      this.group.add(mesh);
    }
    this.spriteCursor++;
    mesh.visible = true;
    return mesh;
  }

  /** Acquire the next pooled BLOB shadow mesh (shared unit-circle geometry, own material). */
  private acquireBlob(): THREE.Mesh {
    let mesh = this.blobPool[this.blobCursor];
    if (!mesh) {
      const mat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
      mesh = new THREE.Mesh(this.unitCircle, mat);
      this.blobPool[this.blobCursor] = mesh;
      this.group.add(mesh);
    }
    this.blobCursor++;
    mesh.visible = true;
    return mesh;
  }

  /** Acquire the next pooled HP-bar quad (shared unit quad geometry, own material). */
  private acquireBar(): THREE.Mesh {
    let mesh = this.barPool[this.barCursor];
    if (!mesh) {
      const mat = new THREE.MeshBasicMaterial({ transparent: true });
      mesh = new THREE.Mesh(this.sharedQuad, mat);
      this.barPool[this.barCursor] = mesh;
      this.group.add(mesh);
    }
    this.barCursor++;
    mesh.visible = true;
    return mesh;
  }

  /** Acquire the next pooled cargo-PIP quad (shared unit quad geometry, own material). */
  private acquirePip(): THREE.Mesh {
    let mesh = this.pipPool[this.pipCursor];
    if (!mesh) {
      const mat = new THREE.MeshBasicMaterial({ transparent: true });
      mesh = new THREE.Mesh(this.sharedQuad, mat);
      this.pipPool[this.pipCursor] = mesh;
      this.group.add(mesh);
    }
    this.pipCursor++;
    mesh.visible = true;
    return mesh;
  }

  /** Acquire the next pooled selection-ring LineSegments (own geometry + material). */
  private acquireRing(): THREE.LineSegments {
    let ring = this.ringPool[this.ringCursor];
    if (!ring) {
      const w = 24, h = 12;
      const geom = new THREE.BufferGeometry();
      const pts = [0, -h, 0, w, 0, 0, 0, h, 0, -w, 0, 0];
      geom.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      geom.setIndex([0, 1, 1, 2, 2, 3, 3, 0]);
      const mat = new THREE.LineBasicMaterial({ color: 0xffffff });
      ring = new THREE.LineSegments(geom, mat);
      this.ringPool[this.ringCursor] = ring;
      this.group.add(ring);
    }
    this.ringCursor++;
    ring.visible = true;
    return ring;
  }

  /**
   * Rebuild the entity quads for the current world state.
   *
   * FOG (Stage 3): `fog` is the LOCAL player's fog view and `localPlayer` selects whose
   * units are "own". An entity NOT owned by the local player is drawn only when its cell is
   * currently VISIBLE ({@link shouldDrawEntity}); own units always draw; when fog is disabled
   * everything draws. This is the entity-layer half of fog (the shroud overlay draws the
   * dark tiles). Defaults to {@link NO_FOG} / player 0 so pre-fog callers are unaffected.
   */
  sync(
    world: WorldView,
    assets: EntityAssets,
    selection: EntitySelection,
    fog: FogView = NO_FOG,
    localPlayer = 0,
  ): void {
    // Reset the pool cursors: acquire* hands out slots from 0 this frame, reusing the
    // meshes that were alive last frame (no dispose, no re-create). Surplus slots left
    // over from a busier prior frame are hidden after the draw loop below.
    this.spriteCursor = 0;
    this.blobCursor = 0;
    this.barCursor = 0;
    this.pipCursor = 0;
    this.ringCursor = 0;

    // Render clock (read-only). Falls back to 0 when the caller omits tick() — those
    // callers see static poses (ready pose / buildup already finished).
    const nowTick = world.tick?.() ?? 0;

    // Collect drawable entities with a depth key, then draw in depth order so
    // painter's ordering is correct within the transparent entity layer. The draw list
    // + its precomputed depth keys and the live-buildings set are PERSISTENT (reset,
    // not reallocated) so a steady-state frame allocates no arrays.
    const drawList = this.drawList;
    drawList.length = 0;
    const liveBuildings = this.liveBuildings;
    liveBuildings.clear();
    for (const e of world.entitiesInOrder()) {
      if (e.state === STATE_DEAD) continue;
      const name = world.typeName(e.typeId);
      if (!name) continue;
      const info = assets.typeInfo(name);
      if (!info) continue;
      // FOG: hide a non-local-owned entity the local player cannot see. For a multi-cell
      // building, gate on ANY footprint cell being visible (the sim reveals from every
      // footprint cell), not just the origin cell — a building whose visible body is under
      // sight must draw even when its origin cell is fogged. Units/1x1 reduce to the origin.
      // Record the placement tick for a building the first render-tick it EXISTS — fogged or
      // not, BEFORE the fog gate below — so the buildup one-shot plays from placement. Keying
      // on existence (not visibility) is the RE-SCOUT fix: an enemy building that fogs out of
      // view keeps its liveBuildings membership and its original placedTick, so re-scouting it
      // later does NOT re-seed the clock to "now" and REPLAY the one-shot buildup — it shows
      // its idle body (retail behavior). placedTick is forgotten only when the building dies /
      // despawns (the pruning pass after this loop). Render-layer state only; recording a
      // fogged building's tick leaks nothing on screen (the fog gate still skips its draw).
      if (info.isBuilding) {
        liveBuildings.add(e.id);
        if (!this.placedTick.has(e.id)) this.placedTick.set(e.id, nowTick);
      }
      const footW = info.isBuilding ? (info.foundation?.w ?? 1) : 1;
      const footH = info.isBuilding ? (info.foundation?.h ?? 1) : 1;
      if (!shouldDrawEntityFootprint(fog, e.owner === localPlayer, e.cellX, e.cellY, footW, footH)) continue;
      // Precompute the painter depth ONCE here so the sort comparator below is a bare
      // numeric compare (no per-comparison entityDepth recompute — O(n log n) -> cheap).
      drawList.push({ e, info, name, depth: this.entityDepth(e, info) });
    }
    // Forget placement ticks for buildings that no longer exist (kept bounded).
    if (this.placedTick.size > liveBuildings.size) {
      for (const id of this.placedTick.keys()) {
        if (!liveBuildings.has(id)) this.placedTick.delete(id);
      }
    }
    drawList.sort((a, b) => a.depth - b.depth);

    let order = 11;
    for (const { e, info } of drawList) {
      this.drawEntity(e, info, assets, selection, order, nowTick, world, localPlayer);
      order += 1;
    }

    // Hide surplus pooled meshes left over from a busier prior frame (kept alive, not
    // disposed) so they neither draw nor churn the GPU. They are reclaimed next frame.
    for (let i = this.spriteCursor; i < this.spritePool.length; i++) this.spritePool[i]!.visible = false;
    for (let i = this.blobCursor; i < this.blobPool.length; i++) this.blobPool[i]!.visible = false;
    for (let i = this.barCursor; i < this.barPool.length; i++) this.barPool[i]!.visible = false;
    for (let i = this.pipCursor; i < this.pipPool.length; i++) this.pipPool[i]!.visible = false;
    for (let i = this.ringCursor; i < this.ringPool.length; i++) this.ringPool[i]!.visible = false;
  }

  /** Painter depth for an entity: its ground cell's depthKey (units use lepton cell). */
  private entityDepth(e: EntityView, info: EntityTypeInfo): number {
    if (info.isBuilding) {
      const fw = info.foundation?.w ?? 1;
      const fh = info.foundation?.h ?? 1;
      // Anchor depth at the foundation's front (max) cell so a building sorts
      // behind units standing in front of it.
      return depthKey(e.cellX + fw - 1, e.cellY + fh - 1);
    }
    return depthKey(e.posX / LEPTONS_PER_CELL, e.posY / LEPTONS_PER_CELL);
  }

  private drawEntity(
    e: EntityView,
    info: EntityTypeInfo,
    assets: EntityAssets,
    selection: EntitySelection,
    renderOrder: number,
    nowTick: number,
    world: WorldView,
    localPlayer: number,
  ): void {
    // --- BUILDUP: a freshly-placed building animates its construction once. --
    if (info.isBuilding && info.buildup) {
      const buAtlas = info.buildup.atlas;
      // Round-4 c2: prefer the SIM's spawn tick — the first-seen map replayed the whole
      // buildup for any building first rendered late (starved rAF, scroll-away, scouting).
      const placed = e.spawnTick ?? this.placedTick.get(e.id) ?? nowTick;
      // The buildup runs over the BODY frames only. Retail *MK buildup SHPs pack shadow
      // silhouettes in their second half (shadowFrameBase); playing over the full frameCount
      // would render those flat shadow shapes as ghost bodies for the back half of the anim.
      // Mirror the idle body's damage-frame math (buildingBodyFrames) so the timing never enters
      // the shadow half. The buildup atlas supplies the DURATION (frameCount * ticksPerFrame) for
      // both modes; only WHAT is drawn differs.
      const bodyFrames = buildingBodyFrames(buAtlas);
      if (bodyUsesHdArt(info.atlas)) {
        // HD MODE: the idle body is single-frame HD art with no matching retail buildup, so
        // playing the retail *MK SHP here would show the ORIGINAL RA2 building and then POP to the
        // HD body on completion. Instead REVEAL the HD body bottom-up over the same duration — a
        // "rising out of the ground" construction that stays coherent HD art, reaching the full
        // body on its final frame so the hand-off to the static idle body is seamless.
        const rev = buildupReveal(nowTick, placed, bodyFrames, info.buildup.ticksPerFrame);
        if (rev.building) {
          // NO shadow during the HD reveal: HD art has no baked shadow half and buildings never
          // take the synthetic-blob fallback (round-4 cycle-1 — the blob previously rendered
          // full-size from tick 0, a giant dark ellipse on the ground before the building rose).
          this.drawSprite(e, info, info.atlas, 0, assets, renderOrder, 0.5, 1, rev.fraction);
          // Center the ring on the DRAWN body (frame-0 offsetX-corrected), matching the idle path,
          // so an HD building's ring tracks its art during the reveal instead of the raw anchor.
          if (selection.has(e.id)) this.addSelectionRing(this.buildupRingAnchor(e, info), renderOrder, info.foundation);
          return;
        }
        // rev.building === false → fall through to the full idle HD body (same pixels, seamless).
      } else {
        // RETAIL MODE (classic assets): the idle body IS the retail SHP, so play the retail *MK buildup
        // one-shot exactly as before (its last frame equals the idle frame — no pop).
        const bu = buildupFrame(nowTick, placed, bodyFrames, info.buildup.ticksPerFrame);
        if (bu.playing) {
          // Draw the buildup body frame in place of the idle building, plus its baked shadow
          // half as a translucent pass (same as the idle body's drawShadow). Buildings never
          // take the blob fallback — a buildup atlas without a shadow half draws no shadow.
          this.drawShadow(buAtlas, bu.frame, this.anchorFor(e, info), renderOrder, false);
          this.drawSprite(e, info, buAtlas, bu.frame, assets, renderOrder, 0.5, 1);
          // Center the ring on the DRAWN body (frame-0 offsetX-corrected), matching the idle path.
          if (selection.has(e.id)) this.addSelectionRing(this.buildupRingAnchor(e, info), renderOrder, info.foundation);
          return;
        }
      }
    }

    // --- BODY frame selection by kind ---------------------------------------
    // HD COMPOSITION (AI building art): when a building's atlas is the modern HD
    // sprite it is a SINGLE frame (frame 0) carrying a renderScale; it replaces ONLY
    // the idle body here. The BUILDUP above reveals the HD body bottom-up, and an HD
    // building draws NO shadow (no baked shadow half; buildings never blob — the art
    // carries its own grounding). See assets.ts tryFetchAtlas / hdBuildings.ts.
    const frac = hpFraction(e.hp, info.maxHp);
    let frame: number;
    if (info.isBuilding) {
      // Damage-state art: a retail multi-frame building SHP packs its damaged art in
      // the second half of the body frames; swap to it below the yellow threshold.
      // A single-frame (HD) building stays on frame 0 — its damage read comes from the
      // procedural decal overlay drawn after the body (drawDamageDecals).
      frame = damagedBuildingFrame(buildingBodyFrames(info.atlas), frac);
    } else if (info.atlas.sequence) {
      // Speed-timed walk cadence when the type carries a move speed (feet track the
      // ground); otherwise the fixed default. Deterministic integer ticks-per-frame.
      const cadence = info.moveLeptonsPerTick !== undefined
        ? walkTicksPerFrame(info.moveLeptonsPerTick)
        : WALK_TICKS_PER_FRAME;
      frame = infantryFrame(info.atlas, e.facing, e.state === STATE_MOVING, nowTick, info.facingLayout, cadence);
    } else {
      frame = facingToFrame(e.facing, info.facingLayout, info.atlas.frameCount);
    }
    const f = info.atlas.frames[frame] ?? info.atlas.frames[0];
    if (!f || f.w === 0 || f.h === 0) return;

    const anchor = this.anchorFor(e, info);

    // --- SHADOW under the body ----------------------------------------------
    // Baked shadow frame if the atlas has a populated shadow half (retail buildings,
    // infantry SHPs); else a synthetic blob — UNITS ONLY. A building whose atlas has
    // no shadow half (HD art) draws no shadow at all: its grounding is painted into
    // the art, and retail RA2 never draws a disc under structures.
    this.drawShadow(info.atlas, frame, anchor, renderOrder, !info.isBuilding);

    // --- BODY ----------------------------------------------------------------
    this.drawSprite(e, info, info.atlas, frame, assets, renderOrder, 0.5, 1);

    // --- IDLE ACTIVE ANIM (running structures) ------------------------------
    // A running structure with an active-anim overlay SHP (power-plant hum, radar-dish
    // rotation, con-yard cranes) loops that overlay OVER its idle body at the same anchor.
    // The RETAIL `_A` overlay frames align with the RETAIL body (shared spriteWidth/offsets),
    // so drawSprite places them identically; loopFrame advances the loop on the render clock,
    // and a hair more zBias (0.5 -> 0.52) keeps the anim above the body within the entity slot.
    // Only when the building is NOT mid-buildup (the buildup one-shot returned early above).
    //
    // HD-BODY SUPPRESSION: the `_A` overlay is a RETAIL SHP (no renderScale) authored to sit
    // at a fixed pixel spot on the RETAIL body box. When the idle body is HD art (its atlas
    // carries a `renderScale`, so it draws in a much larger, structurally-different box), the
    // overlay's retail box and the HD body's box share ONLY the ground anchor — the anim floats
    // detached from the HD art (probe-verified on all 5 anim buildings). The HD art has no
    // pixel-corresponding feature to pin the retail overlay to, so exact alignment is impossible;
    // per the fix's fallback we SUPPRESS the overlay on HD bodies (better a clean static HD
    // building than a misregistered floating anim). Retail SHP bodies (no renderScale) are
    // unchanged — the overlay draws exactly as before. See {@link bodyUsesHdArt}.
    if (info.isBuilding && info.idleAnim && !bodyUsesHdArt(info.atlas)) {
      const animAtlas = info.idleAnim.atlas;
      const animCount = buildingBodyFrames(animAtlas);
      const animFrame = loopFrame(nowTick, animCount, info.idleAnim.ticksPerFrame);
      this.drawSprite(e, info, animAtlas, animFrame, assets, renderOrder, 0.52, 1);
    }

    // --- DAMAGE DECALS (HD path) --------------------------------------------
    // For a SINGLE-FRAME HD building (no retail damaged frame to swap to), overlay
    // procedural scorch/smoke decals over the sprite once below the yellow threshold,
    // heavier below the red threshold. Placement is DETERMINISTIC per entity id (same
    // building -> same marks every frame), so it reads as fixed battle damage, not
    // sparkle. No-op for retail multi-frame buildings (their frame swap already reads
    // as damage) and for units. Requires the decal sheet in the asset bundle.
    //
    // DEFERRED (feature 2c): a LOOPING fire/smoke idle puff from damaged buildings.
    // The install ships usable effect SHPs (smokey.shp, fire01/02/03.shp via the
    // /assets/sprite/effect route), so the art path exists — but an idle emitter needs
    // a per-building render-clock spawner in the effects layer (a new looping effect
    // kind + emission cadence), which is out of scope here. The STATIC scorch/smoke
    // decals below already carry the "this building is hurt" read; animated smoke is a
    // later polish that can reuse the existing EffectSystem + those SHPs.
    // cycle-5 P2-7: decals appear AT-OR-BELOW the threshold (<=, not <) so the HD damage read
    // flips at exactly the same fraction as the retail frame swap and the hp bar's yellow tier.
    // Overlays (selection ring, hp bar, cargo pips, damage decals) key off the DRAWN body's
    // horizontal center — {@link drawnSpriteCenterX} mirrors {@link drawnSpriteTop} for X — so they
    // never drift off an HD building whose frame offsetX shifts the body from the raw foundation-
    // center anchor.sx. For centered SHP frames the correction is 0 (retail overlays don't move).
    // `scale` is the atlas' renderScale (HD art <1; SHP/VXL omit it → 1) and drives both the X
    // center correction here and the drawn width/top math below.
    const scale = info.atlas.renderScale ?? 1;
    // X-recenter overlays onto the drawn body ONLY for HD art, where the frame's `offsetX` is a
    // deliberate anchor-BAKE that slides the whole body off the raw foundation anchor. For retail
    // SHP (units + retail buildings) `offsetX` is just a per-frame alpha-trim inside a box that is
    // centered on the logical ground anchor — so the overlay/ground marker must stay at raw
    // anchor.sx (following the trimmed-pixel centroid would make a walking unit's ring/hp-bar JITTER
    // as its facing/walk frame changes). bodyUsesHdArt gates on the renderScale that only HD carries.
    const overlaySx = bodyUsesHdArt(info.atlas)
      ? drawnSpriteCenterX(anchor.sx, f, info.atlas, scale)
      : anchor.sx;
    const overlayAnchor = { sx: overlaySx, sy: anchor.sy };
    if (info.isBuilding && buildingBodyFrames(info.atlas) <= 1 && frac <= HP_DAMAGED_THRESHOLD) {
      this.drawDamageDecals(e, info, assets, overlayAnchor, frac, renderOrder);
    }

    // --- TURRET (voxel vehicles with a separate turret part) -----------------
    // Draw the turret by the entity's TURRET facing at the hull pivot, just above
    // the body (same tint/shadow-less conventions). Non-turreted paths are untouched.
    if (info.atlas.turret) {
      this.drawTurret(e, info, info.atlas.turret, anchor, assets, renderOrder);
    }

    // Selection ring under the entity. Centered on the DRAWN body (overlayAnchor), not the raw
    // foundation anchor, so an HD building's ring tracks its (offsetX-shifted) art.
    if (selection.has(e.id)) {
      this.addSelectionRing(overlayAnchor, renderOrder, info.isBuilding ? info.foundation : undefined);
    }

    // HP bar above damaged OR SELECTED entities. A damaged entity always shows its bar; a
    // selected entity shows it at full hp too (so you can read the health of everything you
    // have selected, RA2-style). (Hover-driven bars are lane-A input plumbing and are NOT
    // wired here yet — documented deferral; only selection + damage gate the bar for now.)
    // Use the DRAWN height (frame height * the atlas' renderScale) so an HD building — whose
    // atlas frame is ~900px but draws at the SHP footprint via renderScale (<1) — gets its bar
    // just above the ACTUAL sprite top, not ~450px up in the sky. SHP/VXL atlases omit
    // renderScale (scale 1), unchanged.
    const selected = selection.has(e.id);
    // cycle-10 P1: the bar/pips key their Y (`top`) and WIDTH off a STABLE reference frame, not the
    // LIVE body frame, for animated UNITS — the vertical/width analogue of the cycle-9 X-recenter gate.
    // A retail SHP unit's walk/facing poses trim to different heights (cons.shp offsetY swings ~21..27
    // → ~6px) and widths, so keying the bar off the live frame `f` made a SELECTED moving unit's hp
    // bar (and harvester cargo pips) BOB up/down and PULSE in width while the selection ring — pinned
    // to the raw anchor at addSelectionRing — stayed steady, a visible incoherence. Frame 0 is the
    // per-type reference pose (idle/facing-0); its trim sits the bar just above the art in every pose
    // without floating high (the loose SHP box top would be ~22px too high).
    // cycle-11 P1 (correcting a cycle-10 over-broad gate): the frame-0 pin is UNIT-ONLY. A BUILDING
    // never walk-animates; its sole body-frame change is the healthy→damaged swap
    // ({@link damagedBuildingFrame}), whose art trims LOWER (NACNST damaged top drops 19px). Pinning
    // the bar to frame 0 there STRANDED it ~19px above the damaged sprite; the bar must FOLLOW that
    // one-time swap (the pre-cycle-10 behavior), so buildings — and HD art, which is a single frame
    // where `f` IS frame 0 anyway — key off the live `f`.
    const overlayRefFrame = info.isBuilding || bodyUsesHdArt(info.atlas) ? f : (info.atlas.frames[0] ?? f);
    // cycle-5 P2-8: bar width scales with the DRAWN sprite width (min 30 keeps unit bars at their
    // familiar size; big HD buildings get a bar spanning their body up to 64px). The pip row below
    // reuses the same width so pips stay centered under the bar. (`scale` computed above.)
    const barW = hpBarWidth(overlayRefFrame.w * scale);
    // Drawn top edge of the body in +Y-up space (same math drawSprite uses), so the bar/pips ride
    // just above the ACTUAL art for trimmed SHP frames and HD-scaled buildings alike.
    const top = drawnSpriteTop(anchor.sy, overlayRefFrame, info.atlas, scale);
    if (frac < 1 || selected) {
      this.addHpBar(overlayAnchor, top, frac, renderOrder, barW);
    }

    // CARGO PIPS: a SELECTED harvester shows a row of load pips just below the hp-bar line
    // (filled proportional to its ore cargo). Read-only over the sim — the cargo comes through
    // the WorldView.harvesterCargo accessor (the client wires it to the economy harvester state).
    // Non-harvesters, unselected units, and adapters that omit the accessor draw nothing.
    //
    // cycle-5 P1-1: OWN harvesters only (e.owner === localPlayer). Load pips are own-unit UI in
    // retail; the selection set also carries an INSPECTED enemy id (read-only intel highlight),
    // and gating on selection alone leaked a visible enemy harvester's live ore load.
    if (selected && e.owner === localPlayer && info.isHarvester && world.harvesterCargo) {
      const cargo = world.harvesterCargo(e.id);
      if (cargo !== undefined) {
        this.addCargoPips(overlayAnchor, top, cargo, info.harvesterCapacity ?? 0, renderOrder, barW);
      }
    }
  }

  /**
   * Overlay procedural scorch/smoke decals over a damaged HD building. The marks are
   * placed DETERMINISTICALLY by entity id + damage tier (see {@link damageDecalPlacements}),
   * so a given building's damage layout is fixed frame-to-frame. Each mark samples one
   * cell of the decal sheet's uniform grid, drawn house-neutral above the body sprite.
   * No-op when no decal art is present in the bundle.
   */
  private drawDamageDecals(
    e: EntityView,
    info: EntityTypeInfo,
    assets: EntityAssets,
    anchor: { sx: number; sy: number },
    frac: number,
    renderOrder: number,
  ): void {
    const art = assets.damageDecals;
    if (!art || art.markCount <= 0) return;
    // Drawn footprint of the building (frame px * renderScale), used to scale/scatter.
    const f0 = info.atlas.frames[0];
    if (!f0) return;
    const scale = info.atlas.renderScale ?? 1;
    const drawnW = f0.w * scale;
    const drawnH = f0.h * scale;
    // Anchor the decal band to the SAME drawn-body geometry the body/hp-bar/pips use
    // (drawnSpriteTop), NOT the raw foundation-center anchor.sy. For HD art (large spriteHeight +
    // positive offsetY) the body is drawn shifted UP from anchor.sy, so keying decals off anchor.sy
    // floated them ABOVE the sprite. bodyTop is the drawn top edge in +Y-up space; bodyCenter its
    // midline. Retail (offsetY≈0, scale 1, spriteHeight≈f.h) has bodyCenter === -anchor.sy, so the
    // placement below is bit-identical to the old anchor.sy math for non-HD buildings.
    const bodyTop = drawnSpriteTop(anchor.sy, f0, info.atlas, scale);
    const bodyCenter = bodyTop - drawnH / 2;
    const heavy = frac < HP_HEAVY_THRESHOLD;
    const placements = damageDecalPlacements(e.id, drawnW, drawnH, art.markCount, heavy);
    if (placements.length === 0) return;

    // The decal sheet is a uniform 1-row-or-grid of marks; compute each mark's rect.
    const tex = this.textures.spriteColor(art.atlas);
    const aw = art.atlas.color.width;
    const ah = art.atlas.color.height;
    // Marks tile the sheet as a square-ish grid (cols = ceil(sqrt(markCount))).
    const cols = Math.max(1, Math.ceil(Math.sqrt(art.markCount)));
    const rows = Math.max(1, Math.ceil(art.markCount / cols));
    const cellW = aw / cols;
    const cellH = ah / rows;

    for (const p of placements) {
      const col = p.mark % cols;
      const row = Math.floor(p.mark / cols) % rows;
      const u0 = (col * cellW) / aw;
      const u1 = ((col + 1) * cellW) / aw;
      const v0 = (row * cellH) / ah;
      const v1 = ((row + 1) * cellH) / ah;
      const mesh = this.acquireSprite();
      setSpriteQuadUv(mesh.geometry, u0, v0, u1, v1);
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.map = tex;
      mat.color.setHex(0xffffff);
      mat.opacity = 1;
      mat.depthWrite = false;
      mat.blending = THREE.NormalBlending;
      mat.needsUpdate = true;
      mesh.scale.set(p.size, p.size, 1);
      mesh.rotation.z = 0;
      const px = anchor.sx + p.dx;
      // Place decals around the DRAWN body: start from bodyCenter, keep the intended upper/lower
      // scatter (the +0.45*drawnH lift onto the body + the downward-biased p.dy, which is a
      // screen-DOWN offset so it subtracts in +Y-up space), then clamp into the body band
      // [bodyTop-drawnH .. bodyTop] so a mark never rides off the top of the sprite.
      const yUp = clampNum(bodyCenter + drawnH * 0.45 - p.dy, bodyTop - drawnH, bodyTop);
      // Sit just above the body (body zBias 0.5) so decals read as painted-on damage.
      mesh.position.set(px, yUp, renderOrder * 1e-4 + 0.52);
      mesh.renderOrder = renderOrder + 1;
    }
  }

  /** Screen anchor for an entity: buildings at foundation center, units at lepton pos. */
  private anchorFor(e: EntityView, info: EntityTypeInfo): { sx: number; sy: number } {
    if (info.isBuilding) {
      const fw = info.foundation?.w ?? 1;
      const fh = info.foundation?.h ?? 1;
      return cellToScreen(e.cellX + (fw - 1) / 2, e.cellY + (fh - 1) / 2, 0);
    }
    return leptonToScreen(e.posX, e.posY, 0);
  }

  /**
   * Anchor for a buildup-path selection ring, X-centered on the DRAWN body via the idle atlas'
   * frame 0 (the reveal draws frame 0), mirroring the idle path's overlayAnchor so an HD building's
   * ring never drifts from its offsetX-shifted art. Guards a missing frame 0 (falls back to the raw
   * anchor, correction 0 for centered/retail frames).
   */
  private buildupRingAnchor(e: EntityView, info: EntityTypeInfo): { sx: number; sy: number } {
    const anchor = this.anchorFor(e, info);
    // Only the HD-REVEAL branch draws the body from info.atlas frame 0 (offsetX-baked), so only
    // there does the ring need the X-correction. The retail-buildup branch draws a DIFFERENT atlas
    // (the *MK SHP, box-centered on the anchor), so its ring belongs at the raw anchor.sx — keying
    // the correction off info.atlas frame 0 would drift the ring off the retail buildup body.
    const f0 = info.atlas.frames[0];
    if (!bodyUsesHdArt(info.atlas) || !f0) return anchor;
    const scale = info.atlas.renderScale ?? 1;
    return { sx: drawnSpriteCenterX(anchor.sx, f0, info.atlas, scale), sy: anchor.sy };
  }

  /**
   * Draw one textured atlas frame for an entity, anchored so the sprite bounding
   * box's bottom-center hotspot lands on the entity anchor. `zBias` offsets the
   * quad's Z within the entity's render slot (shadow < body); `opacity` fades it
   * (buildings mid-buildup, cross-fades). Team-tinted via the texture cache.
   */
  private drawSprite(
    e: EntityView,
    info: EntityTypeInfo,
    atlas: SpriteAtlas,
    frame: number,
    assets: EntityAssets,
    renderOrder: number,
    zBias: number,
    opacity: number,
    reveal = 1,
  ): void {
    const f = atlas.frames[frame] ?? atlas.frames[0];
    if (!f || f.w === 0 || f.h === 0) return;
    const anchor = this.anchorFor(e, info);
    const house = assets.houseColor(e.owner);
    const tex = this.textures.spriteTinted(atlas, e.owner, house);

    const aw = atlas.color.width;
    const ah = atlas.color.height;
    // HD atlases carry a renderScale (<1) so their hi-dpi frames draw at the native
    // (SHP-equivalent) footprint; ordinary SHP/VXL atlases omit it (scale 1).
    const s = atlas.renderScale ?? 1;
    // `reveal` < 1 clips the frame to its bottom fraction (a building rising from its base
    // during construction). reveal === 1 is the ordinary full draw, bit-identical.
    const rv = reveal >= 1 ? undefined : revealSubFrame(f, atlas, s, anchor.sy, reveal);
    const u0 = f.x / aw;
    const u1 = (f.x + f.w) / aw;
    const v0 = rv ? rv.v0 : f.y / ah;
    const v1 = (f.y + f.h) / ah;

    const mesh = this.acquireSprite();
    setSpriteQuadUv(mesh.geometry, u0, v0, u1, v1);
    const mat = mesh.material as THREE.MeshBasicMaterial;
    mat.map = tex;
    mat.color.setHex(0xffffff);
    mat.opacity = opacity;
    mat.depthWrite = true;
    mat.blending = THREE.NormalBlending;
    mat.needsUpdate = true;
    mesh.scale.set(f.w * s, rv ? rv.scaleY : f.h * s, 1);
    mesh.rotation.z = 0;
    const boxCx = (atlas.spriteWidth / 2) * s;
    const frameCenterX = (f.offsetX + f.w / 2) * s;
    const px = anchor.sx + (frameCenterX - boxCx);
    // Vertical placement goes through the shared {@link drawnSpriteTop} so the body and its overlays
    // (hp bar, cargo pips) key off the SAME top-edge math and can never drift apart: the frame's
    // center in +Y-up is the drawn top edge minus half the drawn frame height.
    const centerYUp = rv ? rv.centerYUp : drawnSpriteTop(anchor.sy, f, atlas, s) - (f.h * s) / 2;
    mesh.position.set(px, centerYUp, renderOrder * 1e-4 + zBias);
    mesh.renderOrder = renderOrder;
  }

  /**
   * Draw a voxel vehicle's separate TURRET over its body. The turret frame is chosen
   * by the entity's TURRET facing (32-facing layout, matching the body), tinted with
   * the same house color, and positioned at the body anchor plus the pivot's screen
   * projection for the BODY facing (the pivot is fixed on the hull). Drawn a hair
   * above the body (zBias 0.55 > body 0.5) and at renderOrder+1 so it sorts on top.
   */
  private drawTurret(
    e: EntityView,
    info: EntityTypeInfo,
    turret: TurretAtlas,
    anchor: { sx: number; sy: number },
    assets: EntityAssets,
    renderOrder: number,
  ): void {
    // Turret frame by turret facing (32-facing, north-first clockwise — same as the
    // prerendered body layout). quantizeFacing gives the sector; frame === sector.
    const sector = quantizeFacing(e.turretFacing, VEHICLE_32_FACING_LAYOUT.facings);
    const f = turret.frames[sector] ?? turret.frames[0];
    if (!f || f.w === 0 || f.h === 0) return;

    // Pivot offset in screen pixels for the BODY facing (turret sits on the hull).
    const { dx, dy } = turretPivotScreenOffset(turret.pivot, e.facing);

    const house = assets.houseColor(e.owner);
    // Wrap the turret atlas as a Tintable with a derived name so the texture cache
    // keys it separately from the body atlas.
    const tintable = { name: `${info.atlas.name}#tur`, color: turret.color, ...(turret.remap ? { remap: turret.remap } : {}) };
    const tex = this.textures.spriteTinted(tintable, e.owner, house);

    const aw = turret.color.width;
    const ah = turret.color.height;
    const u0 = f.x / aw;
    const u1 = (f.x + f.w) / aw;
    const v0 = f.y / ah;
    const v1 = (f.y + f.h) / ah;
    const mesh = this.acquireSprite();
    setSpriteQuadUv(mesh.geometry, u0, v0, u1, v1);
    const mat = mesh.material as THREE.MeshBasicMaterial;
    mat.map = tex;
    mat.color.setHex(0xffffff);
    mat.opacity = 1;
    mat.depthWrite = true;
    mat.blending = THREE.NormalBlending;
    mat.needsUpdate = true;
    mesh.scale.set(f.w, f.h, 1);
    mesh.rotation.z = 0;
    const boxCx = turret.spriteWidth / 2;
    const boxCy = turret.spriteHeight / 2;
    const frameCenterX = f.offsetX + f.w / 2;
    const frameCenterY = f.offsetY + f.h / 2;
    // Anchor + turret-box centering + pivot screen offset (dy is +Y-down like py).
    const px = anchor.sx + dx + (frameCenterX - boxCx);
    const py = anchor.sy + dy + (frameCenterY - boxCy);
    mesh.position.set(px, -py, renderOrder * 1e-4 + 0.55);
    mesh.renderOrder = renderOrder + 1;
  }

  /**
   * Draw the entity's shadow just above the terrain and below the body. Uses the
   * SHP's baked shadow frame (body frame + atlas.shadowFrameBase) when the atlas has
   * a populated shadow half — rendered as a flat ~45%-black decal from the shadow
   * frame's alpha. Otherwise draws a synthetic elliptical blob sized to the body
   * frame — but ONLY when `allowBlob` (units: vehicles/infantry whose shadow half
   * is empty). BUILDINGS must never take the blob fallback (round-4 QA cycle-1 P1:
   * every HD building sat on a giant dark ellipse — user-reported "dark circle below
   * every building"): retail building SHPs carry real baked shadow frames, and HD
   * art has its grounding/ambient shading painted into the illustration itself, so
   * a synthetic blob under a building is always wrong (retail RA2 draws none).
   */
  private drawShadow(
    atlas: SpriteAtlas,
    bodyFrame: number,
    anchor: { sx: number; sy: number },
    renderOrder: number,
    allowBlob = true,
  ): void {
    const base = atlas.shadowFrameBase;
    if (base !== undefined && bodyFrame < base) {
      const shadowIdx = bodyFrame + base;
      const sf = atlas.frames[shadowIdx];
      if (sf && sf.w > 0 && sf.h > 0) {
        this.drawShadowFrame(atlas, sf, anchor, renderOrder);
        return;
      }
    }
    if (allowBlob) this.drawBlobShadow(atlas, bodyFrame, anchor, renderOrder);
  }

  /**
   * Blit a SHP shadow frame as a flat dark decal: the shadow frame's alpha is the
   * mask (its nonzero palette pixels), painted uniform black at {@link SHADOW_OPACITY}.
   * The shadow frame carries its OWN offset within the sprite box (projected down-
   * right of the body), so it is positioned exactly like the body frame math.
   */
  private drawShadowFrame(
    atlas: SpriteAtlas,
    sf: SpriteAtlas['frames'][number],
    anchor: { sx: number; sy: number },
    renderOrder: number,
  ): void {
    const aw = atlas.color.width;
    const ah = atlas.color.height;
    const u0 = sf.x / aw;
    const u1 = (sf.x + sf.w) / aw;
    const v0 = sf.y / ah;
    const v1 = (sf.y + sf.h) / ah;
    // Sample the atlas alpha but force RGB black: MeshBasicMaterial with a black
    // color multiplies the (white-ish) shadow-pixel RGB toward black while the
    // texture's alpha gates the shape. transparent + opacity gives the ~45% wash.
    const tex = this.textures.spriteColor(atlas);
    const mesh = this.acquireSprite();
    setSpriteQuadUv(mesh.geometry, u0, v0, u1, v1);
    const mat = mesh.material as THREE.MeshBasicMaterial;
    mat.map = tex;
    mat.color.setHex(0x000000);
    mat.opacity = SHADOW_OPACITY;
    mat.depthWrite = false;
    mat.blending = THREE.NormalBlending;
    mat.needsUpdate = true;
    mesh.scale.set(sf.w, sf.h, 1);
    mesh.rotation.z = 0;
    const boxCx = atlas.spriteWidth / 2;
    const boxCy = atlas.spriteHeight / 2;
    const px = anchor.sx + (sf.offsetX + sf.w / 2 - boxCx);
    const py = anchor.sy + (sf.offsetY + sf.h / 2 - boxCy);
    // Just above terrain, below the body (zBias 0.25 < body 0.5).
    mesh.position.set(px, -py, renderOrder * 1e-4 + 0.25);
    mesh.renderOrder = renderOrder;
  }

  /**
   * A synthetic elliptical blob shadow for sprites without a baked shadow frame
   * (vehicles, infantry). Sized to the body frame's footprint and flattened to the
   * iso 2:1 ratio, centered under the entity anchor. A single flat dark ellipse
   * (documented approximation for VXL vehicles + empty-shadow infantry).
   */
  private drawBlobShadow(
    atlas: SpriteAtlas,
    bodyFrame: number,
    anchor: { sx: number; sy: number },
    renderOrder: number,
  ): void {
    const f = atlas.frames[bodyFrame] ?? atlas.frames[0];
    if (!f || f.w === 0) return;
    // Blob radius from the body's DRAWN width; flatten vertically for the iso ground plane.
    // HD atlases carry a renderScale that shrinks their large source frames to the iso
    // footprint — the blob must follow the drawn size, not the raw frame width, or an HD
    // building casts a vision-disc-sized ellipse (raw ~900-2000px * 0.42) that reads as a
    // giant dark ring around the base.
    // The geometry is the shared unit circle — radii are applied via mesh.scale, so no
    // ellipse BufferGeometry is built per unit per frame.
    // cycle-11 P2: size off the STABLE reference frame (frame 0), NOT the live walk frame, so a
    // sequenced infantry's ground shadow does not PULSE (~3px diameter/tick) as its per-frame trim
    // width changes — the shadow was the last body-attachment still riding the live frame after the
    // cycle-10 hp-bar/pip stabilization. Only units reach the blob path (buildings blit a baked
    // shadow frame); HD art is a single frame where frame 0 IS the live frame, so it is unchanged.
    const sizeFrame = atlas.frames[0] ?? f;
    const rx = Math.max(6, sizeFrame.w * (atlas.renderScale ?? 1) * 0.42);
    const ry = Math.max(3, rx * 0.5);
    const mesh = this.acquireBlob();
    const mat = mesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(0x000000);
    mat.opacity = SHADOW_OPACITY * 0.7;
    mat.depthWrite = false;
    mesh.scale.set(rx, ry, 1);
    // Follow the drawn body's X for HD art (its offsetX bake slides the body off the raw anchor, so
    // the blob would otherwise detach horizontally from the structure); retail SHP keeps raw
    // anchor.sx (box-centered on the ground anchor). Y stays on the ground anchor either way.
    const sx = bodyUsesHdArt(atlas) ? drawnSpriteCenterX(anchor.sx, f, atlas, atlas.renderScale ?? 1) : anchor.sx;
    // Offset the blob DOWN-RIGHT of the anchor: voxelRender LIGHT_DIR comes from the
    // top-left, so a body's shadow falls to the lower-right. A few px (screen +x right,
    // +y down; three.js y is up so subtract) lifts the unit off its own shadow instead
    // of sitting dead-centered (the "floating" read). SHADOW_OFFSET_* pin the amount.
    mesh.position.set(sx + SHADOW_OFFSET_X, -(anchor.sy + SHADOW_OFFSET_Y), renderOrder * 1e-4 + 0.25);
    mesh.renderOrder = renderOrder;
  }

  /** A diamond outline (four thin quads) under the entity anchor. Pooled — the ring's
   *  fixed diamond geometry is built once per pool slot and only repositioned per frame. */
  private addSelectionRing(
    anchor: { sx: number; sy: number },
    renderOrder: number,
    foundation?: { w: number; h: number },
  ): void {
    const ring = this.acquireRing();
    // Scale the pooled base diamond to the entity footprint: buildings span their ground plate,
    // units keep the base ~cell ring. Matches the hp-bar's footprint-scaled width.
    const s = selectionRingScale(foundation);
    ring.scale.set(s, s, 1);
    ring.position.set(anchor.sx, -anchor.sy, renderOrder * 1e-4 + 0.4);
    ring.renderOrder = renderOrder;
  }

  /** A background + foreground bar above the entity showing hp fraction. Both quads are
   *  pooled (shared unit geometry); only scale/position/color mutate per frame.
   *  cycle-5 P2-8: `barW` comes from {@link hpBarWidth} (drawn-width scaled) at the call site. */
  private addHpBar(anchor: { sx: number; sy: number }, top: number, frac: number, renderOrder: number, barW: number = HP_BAR_MIN_W): void {
    const barH = 4;
    // `top` is the drawn sprite's TOP edge in +Y-up space ({@link drawnSpriteTop}); sit the bar a
    // fixed margin above it so it clears trimmed SHP frames (non-zero offsetY) instead of landing
    // on the art or floating above it (the old `-anchor.sy + frameH/2 + 8` bug).
    const yAbove = top + HP_BAR_MARGIN;

    // Background (dark).
    const bg = this.acquireBar();
    const bgMat = bg.material as THREE.MeshBasicMaterial;
    bgMat.color.setHex(0x202020);
    bgMat.opacity = 0.7;
    bg.scale.set(barW, barH, 1);
    bg.position.set(anchor.sx, yAbove, renderOrder * 1e-4 + 0.6);
    bg.renderOrder = renderOrder + 1;

    // Foreground (colored), left-aligned, width by fraction.
    const [r, g, b] = hpBarColor(frac);
    const fg = this.acquireBar();
    const fgMat = fg.material as THREE.MeshBasicMaterial;
    fgMat.color.setRGB(r, g, b);
    fgMat.opacity = 1;
    const fgW = barW * frac;
    fg.scale.set(fgW, barH, 1);
    // Left-align: shift so the bar grows from the left edge of the background.
    fg.position.set(anchor.sx - (barW - fgW) / 2, yAbove, renderOrder * 1e-4 + 0.61);
    fg.renderOrder = renderOrder + 2;
  }

  /**
   * A row of {@link CARGO_PIP_COUNT} cargo pips for a selected OWN harvester, drawn just BELOW
   * the hp-bar line (so bar + pips stack). `filled` pips ({@link filledCargoPips}) are lit amber,
   * the rest dim. All pips are pooled (shared unit geometry); only scale/position/color mutate —
   * no per-frame allocation. `rowW` matches the caller's hp-bar width (cycle-5 P2-8) so the pip
   * row stays centered under the bar at every bar size.
   */
  private addCargoPips(anchor: { sx: number; sy: number }, top: number, cargo: number, capacity: number, renderOrder: number, rowW: number = HP_BAR_MIN_W): void {
    const pipH = 3;
    const gap = 1;
    const n = CARGO_PIP_COUNT;
    const pipW = (rowW - gap * (n - 1)) / n;
    const filled = filledCargoPips(cargo, capacity, n);
    // Sit just BELOW the hp bar row: the bar centers at `top + HP_BAR_MARGIN` (barH=4), so drop the
    // pip row by (barH/2 + pipH/2 + 1px) to stack it directly under the bar without overlap. `top`
    // is the drawn sprite's top edge ({@link drawnSpriteTop}) so pips track the same art as the bar.
    const yRow = top + HP_BAR_MARGIN - (4 / 2 + pipH / 2 + 1);
    const left = anchor.sx - rowW / 2 + pipW / 2;
    for (let i = 0; i < n; i++) {
      const pip = this.acquirePip();
      const mat = pip.material as THREE.MeshBasicMaterial;
      if (i < filled) {
        mat.color.setHex(0xffc04a); // amber (loaded)
        mat.opacity = 1;
      } else {
        mat.color.setHex(0x223140); // dim (empty slot)
        mat.opacity = 0.8;
      }
      pip.scale.set(pipW, pipH, 1);
      pip.position.set(left + i * (pipW + gap), yRow, renderOrder * 1e-4 + 0.62);
      pip.renderOrder = renderOrder + 3;
    }
  }

  /** Free pooled GPU resources (all pool meshes + the shared geometries). Teardown only. */
  dispose(): void {
    // Sprite meshes each own a geometry + material. Blob/bar meshes share a geometry
    // (unitCircle / sharedQuad, disposed once below) but own their material. Rings own both.
    for (const m of this.spritePool) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    for (const m of this.blobPool) (m.material as THREE.Material).dispose();
    for (const m of this.barPool) (m.material as THREE.Material).dispose();
    for (const m of this.pipPool) (m.material as THREE.Material).dispose();
    for (const r of this.ringPool) {
      r.geometry.dispose();
      (r.material as THREE.Material).dispose();
    }
    this.spritePool.length = 0;
    this.blobPool.length = 0;
    this.barPool.length = 0;
    this.pipPool.length = 0;
    this.ringPool.length = 0;
    this.sharedQuad.dispose();
    this.unitCircle.dispose();
    this.group.clear();
  }
}
