// The EFFECTS layer: transient combat VFX (muzzle flashes, tracers, impact/death
// explosions) drawn ABOVE the entity layer.
//
// READ-ONLY over the sim, like every render module: the client scans the sim's
// UNHASHED `world.events` each frame and calls {@link EffectSystem.spawn*} for the
// NEW ShotFired / ProjectileImpact / UnitKilled / BuildingDestroyed events. The sim
// never learns effects exist — they are pure presentation, so they cannot shift the
// deterministic hash or the goldens.
//
// TWO HALVES, split for testability:
//   1. A PURE LOGIC core ({@link EffectSystem} + the free frame/expiry functions):
//      owns the pool of live effects, advances them on a RENDER-TIME millisecond
//      clock (wall time the client passes in — NOT the 15 tps sim tick, so the
//      animations are smooth at rAF rate), computes each effect's current atlas
//      frame, and expires finished ones. No three.js, no DOM — unit-tested directly
//      (spawn/expire/frame math + the barrel-offset + tracer-interpolation helpers).
//   2. A THREE.JS draw layer ({@link EffectsLayer}) that, each frame, asks the pure
//      system for the live effects and emits pooled textured quads / a tracer line
//      into a Group whose renderOrder sits ABOVE the entity layer.
//
// WHY A RENDER-MS CLOCK (not the sim tick): a muzzle flash is ~4 frames and a tracer
// travels in ~3-5 frames; at 15 tps those would be a stuttery ~0.25s. Driving the
// effect clocks off wall-time ms lets them animate at display rate while their
// LIFETIME is still bounded in ms, so they look right regardless of sim cadence.
// Determinism is unaffected because none of this feeds back into the sim.

import * as THREE from 'three';
import type { SpriteAtlas } from '../assets/types.js';
import { leptonToScreen } from '../iso/transform.js';
import { TextureCache } from './textures.js';
import { makeSpriteQuad, setSpriteQuadUv } from './entities.js';

/** The kind of a transient effect, picking its atlas + draw treatment. */
export type EffectKind = 'flash' | 'impact' | 'death' | 'tracer';

/**
 * A resolved effect ART entry the system draws from: a sprite atlas whose frames
 * play once, forward, at `msPerFrame`. `scale` multiplies the drawn pixel size (a
 * warhead-scaled explosion). Frames are assumed to be a LINEAR anim (frame 0..N-1,
 * no facing) — RA2 effect SHPs (gunfire, piff, explomed, explolrg) are exactly this.
 */
export interface EffectArt {
  readonly atlas: SpriteAtlas;
  /** How many COLOR frames to play (atlas.frameCount when no shadow half). */
  readonly frameCount: number;
  /** Wall-clock ms each frame is held. Lower = faster anim. */
  readonly msPerFrame: number;
}

/**
 * A live effect instance in the pool. Positions are SCREEN pixels (+Y DOWN, the
 * transform.ts convention) already projected from leptons at spawn — the effect is
 * a fire-and-forget decal, so it does not track a moving entity (matching v1's
 * same-tick hit model where the impact is at the target's position when it fired).
 */
export interface EffectInstance {
  readonly kind: EffectKind;
  /** Screen X of the effect's anchor (bottom-center hotspot). */
  readonly sx: number;
  /** Screen Y of the effect's anchor (+Y down). */
  readonly sy: number;
  /** For a TRACER: the far endpoint screen position; unused for sprite effects. */
  readonly sx2: number;
  readonly sy2: number;
  /** Render-ms timestamp the effect was spawned. */
  readonly startMs: number;
  /** Total lifetime in render-ms (frameCount * msPerFrame for sprites). */
  readonly lifeMs: number;
  /** The art (atlas + timing) for a sprite effect; undefined for a bare tracer line. */
  readonly art?: EffectArt;
  /** Draw scale multiplier (warhead-scaled explosions). */
  readonly scale: number;
  /** Tracer color (0xRRGGBB) — only used for kind 'tracer'. */
  readonly color: number;
}

/**
 * The current animation frame of a sprite effect at time `nowMs`, or -1 when the
 * effect has finished (elapsed >= frameCount*msPerFrame). Pure: floor(elapsed /
 * msPerFrame), clamped so a just-expired effect reports -1 rather than indexing
 * past the last frame. A non-positive msPerFrame clamps to 1ms so it never divides
 * by zero.
 */
export function effectFrame(art: EffectArt, startMs: number, nowMs: number): number {
  const rate = art.msPerFrame > 0 ? art.msPerFrame : 1;
  const elapsed = nowMs - startMs;
  if (elapsed < 0) return 0;
  const step = Math.floor(elapsed / rate);
  return step >= art.frameCount ? -1 : step;
}

/**
 * Progress [0,1] of an effect through its lifetime at `nowMs` (for a tracer's
 * travel + fade). Clamped to [0,1]; a zero/negative lifeMs reports 1 (already done).
 */
export function effectProgress(startMs: number, lifeMs: number, nowMs: number): number {
  if (lifeMs <= 0) return 1;
  const p = (nowMs - startMs) / lifeMs;
  return p < 0 ? 0 : p > 1 ? 1 : p;
}

/** True iff an effect has outlived its lifetime at `nowMs` (should be reaped). */
export function effectExpired(startMs: number, lifeMs: number, nowMs: number): boolean {
  return nowMs - startMs >= lifeMs;
}

/**
 * The muzzle-flash BARREL offset in screen pixels for a unit at `(sx,sy)` facing
 * BAM `facing`: push the flash a short distance in the facing's screen direction so
 * it sits at the gun muzzle rather than the unit's center. The iso screen basis maps
 * world +X to screen (+x,+y·½) and world +Y to screen (−x,+y·½); a BAM facing (0=N,
 * clockwise) converts to a world direction (dx,dy) = (sin θ, −cos θ) with θ = facing
 * turns, then into screen space. Pure trig (render side — floats fine).
 */
export function barrelOffset(facing: number, distancePx: number): { dx: number; dy: number } {
  const theta = (facing / 65536) * Math.PI * 2; // 0 = north, clockwise
  // World direction: north (facing 0) is world -Y, east (facing 16384) is world +X.
  const wx = Math.sin(theta);
  const wy = -Math.cos(theta);
  // Iso screen basis (transform.ts): sx = (cx-cy)*30, sy = (cx+cy)*15, +Y DOWN.
  const dx = (wx - wy) * 0.5 * distancePx;
  const dy = (wx + wy) * 0.25 * distancePx;
  return { dx, dy };
}

/**
 * Linear interpolation of a tracer's HEAD position from the muzzle `(sx,sy)` to the
 * target `(sx2,sy2)` at progress `p` in [0,1]. The tracer draws a short bright
 * segment whose head advances to the target — see {@link EffectsLayer.drawTracer}.
 */
export function tracerHead(
  sx: number, sy: number, sx2: number, sy2: number, p: number,
): { hx: number; hy: number } {
  return { hx: sx + (sx2 - sx) * p, hy: sy + (sy2 - sy) * p };
}

/** Default barrel push (px) for a muzzle flash from the unit center. */
export const MUZZLE_OFFSET_PX = 10;
/** Fraction of its life a tracer spends travelling before it fades out. */
export const TRACER_TRAVEL_FRACTION = 0.6;
/**
 * Tracer streak WIDTH in screen px. WebGL ignores `LineBasicMaterial.linewidth`, so a
 * tracer drawn as a line is always a 1px hairline (near-invisible when zoomed out). We
 * instead draw the streak as a camera-facing stretched QUAD this many px wide, giving a
 * visible bright streak like Chrono Divide's tracers. ~2.5px reads as a crisp round.
 */
export const TRACER_WIDTH_PX = 2.5;

/**
 * The PURE effect pool + clock. The client `spawn*`s effects from sim events and
 * calls {@link advance} once per render frame with the current render-ms; {@link live}
 * returns the still-alive instances for the draw layer. No three.js — fully unit
 * tested. A hard cap keeps a runaway battle from unbounded growth (oldest reaped).
 */
export class EffectSystem {
  private readonly pool: EffectInstance[] = [];
  private readonly maxLive: number;

  /** @param maxLive Hard cap on simultaneously-live effects (oldest dropped over it). */
  constructor(maxLive = 512) {
    this.maxLive = maxLive > 0 ? maxLive : 512;
  }

  /** Number of live effects currently pooled (post last advance). */
  get count(): number {
    return this.pool.length;
  }

  /** Push an instance, enforcing the live cap (drop the oldest if over). */
  private push(inst: EffectInstance): void {
    this.pool.push(inst);
    if (this.pool.length > this.maxLive) this.pool.shift();
  }

  /**
   * Spawn a MUZZLE FLASH at a unit's barrel: project the unit's lepton position to
   * screen, push it `MUZZLE_OFFSET_PX` along the turret facing, and start the flash
   * atlas. No-op when `art` is undefined (install lacks the flash SHP).
   */
  spawnFlash(art: EffectArt | undefined, leptonX: number, leptonY: number, facing: number, nowMs: number): void {
    if (!art) return;
    const p = leptonToScreen(leptonX, leptonY);
    const off = barrelOffset(facing, MUZZLE_OFFSET_PX);
    this.push({
      kind: 'flash',
      sx: p.sx + off.dx,
      sy: p.sy + off.dy,
      sx2: 0, sy2: 0,
      startMs: nowMs,
      lifeMs: art.frameCount * art.msPerFrame,
      art,
      scale: 1,
      color: 0xffffff,
    });
  }

  /**
   * Spawn a TRACER from a muzzle lepton position to a target lepton position. The
   * tracer is a bright travelling segment; it has no atlas. `lifeMs` bounds its
   * short travel (a few frames). Skipped when muzzle == target (degenerate).
   */
  spawnTracer(
    fromLeptonX: number, fromLeptonY: number,
    toLeptonX: number, toLeptonY: number,
    facing: number, lifeMs: number, color: number, nowMs: number,
  ): void {
    // DEGENERATE GUARD: a muzzle==target tracer has zero travel — the draw layer produces no
    // visible streak (head==tail => len<0.01 => early-out in drawTracer), so pooling it just
    // burns a pool slot (and can evict a real tracer under the live cap) for nothing. Skip it.
    // Compared in LEPTON space (the sim's exact integer positions) so co-located shots are caught
    // before the float screen projection can perturb them.
    if (fromLeptonX === toLeptonX && fromLeptonY === toLeptonY) return;
    const a = leptonToScreen(fromLeptonX, fromLeptonY);
    const b = leptonToScreen(toLeptonX, toLeptonY);
    const off = barrelOffset(facing, MUZZLE_OFFSET_PX);
    this.push({
      kind: 'tracer',
      sx: a.sx + off.dx,
      sy: a.sy + off.dy,
      sx2: b.sx,
      sy2: b.sy,
      startMs: nowMs,
      lifeMs: lifeMs > 0 ? lifeMs : 1,
      scale: 1,
      color,
    });
  }

  /**
   * Spawn an IMPACT or DEATH explosion at a lepton position with a warhead-derived
   * `scale`. `kind` distinguishes impacts (small piff/explosion) from deaths (bigger
   * explosion), which the draw layer treats identically save for the art the caller
   * picks. No-op when `art` is undefined.
   */
  spawnExplosion(
    kind: 'impact' | 'death',
    art: EffectArt | undefined,
    leptonX: number, leptonY: number, scale: number, nowMs: number,
  ): void {
    if (!art) return;
    const p = leptonToScreen(leptonX, leptonY);
    this.push({
      kind,
      sx: p.sx,
      sy: p.sy,
      sx2: 0, sy2: 0,
      startMs: nowMs,
      lifeMs: art.frameCount * art.msPerFrame,
      art,
      scale: scale > 0 ? scale : 1,
      color: 0xffffff,
    });
  }

  /** Reap every effect whose lifetime elapsed at `nowMs`. Call once per render frame. */
  advance(nowMs: number): void {
    // Compact in place: keep only still-live effects (cheap; pool is small + capped).
    let w = 0;
    for (let r = 0; r < this.pool.length; r++) {
      const e = this.pool[r]!;
      if (!effectExpired(e.startMs, e.lifeMs, nowMs)) {
        this.pool[w++] = e;
      }
    }
    this.pool.length = w;
  }

  /** The currently-live effects (read-only view for the draw layer). */
  live(): readonly EffectInstance[] {
    return this.pool;
  }

  /** Drop all live effects (e.g. on a hard scene reset). */
  clear(): void {
    this.pool.length = 0;
  }
}

// ---------------------------------------------------------------------------
// THREE.JS draw layer
// ---------------------------------------------------------------------------

/** How far ABOVE the entity layer the effects group sits (entity group is 10). */
export const EFFECTS_RENDER_ORDER = 5000;

/**
 * The three.js draw layer for the pure {@link EffectSystem}. `sync(system, nowMs)`
 * clears last frame's quads and rebuilds them from the system's live effects, so the
 * layer is a thin projection of the pure pool. Owns a Group the renderer adds once.
 */
export class EffectsLayer {
  readonly group = new THREE.Group();
  private readonly textures: TextureCache;
  /**
   * A SHARED unit quad for tracer streaks: local X in [0,1] runs tail->head, local Y in
   * [-0.5,0.5] is the streak WIDTH. A tracer mesh reuses this one geometry (positioned at
   * the tail, rotated to the shot line, scaled by length x width), so no per-tracer
   * BufferGeometry is allocated each frame. Created once; disposed in {@link dispose}.
   */
  private readonly tracerQuad: THREE.BufferGeometry = makeUnitTracerQuad();
  /**
   * POOLS of live meshes, one per draw kind. sync() walks a cursor from 0 and acquires
   * the next slot each frame (allocating only to grow past the busiest prior frame),
   * mutating its geometry-UVs / material / transform in place; the surplus tail is hidden.
   * Sprite meshes own a per-slot geometry (mutable UVs); tracer meshes share {@link tracerQuad}.
   * Nothing is disposed per frame — only at {@link dispose}.
   */
  private readonly spritePool: THREE.Mesh[] = [];
  private readonly tracerPool: THREE.Mesh[] = [];
  private spriteCursor = 0;
  private tracerCursor = 0;

  constructor(textures: TextureCache) {
    this.textures = textures;
    // Sit well above the entity layer (renderOrder 10..~thousands of entities) so
    // flashes/explosions always draw on top of the units that produced them.
    this.group.renderOrder = EFFECTS_RENDER_ORDER;
  }

  /** Rebuild the effect quads from the system's live effects at `nowMs`. */
  sync(system: EffectSystem, nowMs: number): void {
    this.spriteCursor = 0;
    this.tracerCursor = 0;
    let order = EFFECTS_RENDER_ORDER + 1;
    for (const e of system.live()) {
      if (e.kind === 'tracer') {
        this.drawTracer(e, nowMs, order);
      } else if (e.art) {
        this.drawSprite(e, nowMs, order);
      }
      order += 1;
    }
    // Hide surplus pooled meshes left over from a busier prior frame (kept alive).
    for (let i = this.spriteCursor; i < this.spritePool.length; i++) this.spritePool[i]!.visible = false;
    for (let i = this.tracerCursor; i < this.tracerPool.length; i++) this.tracerPool[i]!.visible = false;
  }

  /** Acquire the next pooled sprite quad (own geometry with mutable UVs + own material). */
  private acquireSprite(): THREE.Mesh {
    let mesh = this.spritePool[this.spriteCursor];
    if (!mesh) {
      const geom = makeSpriteQuad(0, 0, 1, 1);
      const mat = new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.01, depthWrite: false });
      mesh = new THREE.Mesh(geom, mat);
      this.spritePool[this.spriteCursor] = mesh;
      this.group.add(mesh);
    }
    this.spriteCursor++;
    mesh.visible = true;
    return mesh;
  }

  /** Acquire the next pooled tracer streak (shared {@link tracerQuad} geometry + own material). */
  private acquireTracer(): THREE.Mesh {
    let mesh = this.tracerPool[this.tracerCursor];
    if (!mesh) {
      const mat = new THREE.MeshBasicMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      mesh = new THREE.Mesh(this.tracerQuad, mat);
      this.tracerPool[this.tracerCursor] = mesh;
      this.group.add(mesh);
    }
    this.tracerCursor++;
    mesh.visible = true;
    return mesh;
  }

  /** Draw one sprite effect's current frame as a scaled quad centered at its anchor. */
  private drawSprite(e: EffectInstance, nowMs: number, order: number): void {
    const art = e.art!;
    const frameIdx = effectFrame(art, e.startMs, nowMs);
    if (frameIdx < 0) return; // finished this frame (reaped next advance)
    const f = art.atlas.frames[frameIdx] ?? art.atlas.frames[0];
    if (!f || f.w === 0 || f.h === 0) return;

    const aw = art.atlas.color.width;
    const ah = art.atlas.color.height;
    const u0 = f.x / aw;
    const u1 = (f.x + f.w) / aw;
    const v0 = f.y / ah;
    const v1 = (f.y + f.h) / ah;
    // Effects are house-NEUTRAL: draw the color plane untinted (spriteColor, no remap).
    const tex = this.textures.spriteColor(art.atlas);
    // BLEND MODE by kind: a muzzle FLASH is a brief hot glow -> ADDITIVE (it lights
    // the scene). An IMPACT/DEATH explosion has real fire+smoke colour -> NORMAL alpha
    // blend, so its oranges/blacks read as painted art rather than blowing out to white
    // when added over bright desert terrain (the additive-explosion washout bug).
    const additive = e.kind === 'flash';
    const mesh = this.acquireSprite();
    setSpriteQuadUv(mesh.geometry, u0, v0, u1, v1);
    const mat = mesh.material as THREE.MeshBasicMaterial;
    mat.map = tex;
    mat.opacity = 1;
    mat.blending = additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    mat.needsUpdate = true;
    mesh.scale.set(f.w * e.scale, f.h * e.scale, 1);
    mesh.rotation.z = 0;
    // Center the frame on the anchor (explosions are radial; flash centered on muzzle).
    // The atlas frame carries its own offset within the sprite box; center on the box.
    const boxCx = art.atlas.spriteWidth / 2;
    const boxCy = art.atlas.spriteHeight / 2;
    const frameCenterX = f.offsetX + f.w / 2;
    const frameCenterY = f.offsetY + f.h / 2;
    const px = e.sx + (frameCenterX - boxCx) * e.scale;
    const py = e.sy + (frameCenterY - boxCy) * e.scale;
    // High Z so effects sit above every entity slot; +Y up in world (negate screen Y).
    mesh.position.set(px, -py, 5);
    mesh.renderOrder = order;
  }

  /**
   * Draw a tracer as a short bright STREAK whose HEAD advances from muzzle to target over
   * the first {@link TRACER_TRAVEL_FRACTION} of its life, then the whole thing fades.
   *
   * Rendered as a camera-facing stretched QUAD (a thin textured rectangle {@link
   * TRACER_WIDTH_PX} wide along the shot line), NOT a `LineSegments` line: WebGL ignores
   * `LineBasicMaterial.linewidth`, so a line tracer is always a 1px hairline that is
   * near-invisible when zoomed out. The quad reuses the shared unit geometry (positioned
   * at the tail, rotated to the streak angle, scaled by length x width), so it has a real
   * on-screen thickness like Chrono Divide's tracers while allocating no per-frame geometry.
   */
  private drawTracer(e: EffectInstance, nowMs: number, order: number): void {
    const p = effectProgress(e.startMs, e.lifeMs, nowMs);
    // Head travels during the travel phase, then holds at the target while it fades.
    const travel = p / TRACER_TRAVEL_FRACTION;
    const headP = travel < 1 ? travel : 1;
    // Tail trails a little behind the head so the tracer is a short streak, not a full line.
    const tailP = Math.max(0, headP - 0.25);
    const head = tracerHead(e.sx, e.sy, e.sx2, e.sy2, headP);
    const tail = tracerHead(e.sx, e.sy, e.sx2, e.sy2, tailP);
    // Fade the tracer out over the LAST (1-travelFraction) of life.
    const fade = p < TRACER_TRAVEL_FRACTION ? 1 : 1 - (p - TRACER_TRAVEL_FRACTION) / (1 - TRACER_TRAVEL_FRACTION);
    // World coords (three.js +Y up): negate the +Y-down screen Y at both ends.
    const tx = tail.hx, ty = -tail.hy;
    const hx = head.hx, hy = -head.hy;
    const dx = hx - tx, dy = hy - ty;
    const len = Math.hypot(dx, dy);
    if (len < 0.01) return; // degenerate (head == tail): nothing to stretch
    const angle = Math.atan2(dy, dx);
    const mesh = this.acquireTracer();
    const mat = mesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(e.color);
    mat.opacity = fade < 0 ? 0 : fade;
    // Local quad: X in [0,1] tail->head, Y in [-0.5,0.5] width. Scale to (len, width),
    // rotate to the streak angle, translate to the tail — a stretched rectangle on the line.
    mesh.scale.set(len, TRACER_WIDTH_PX, 1);
    mesh.rotation.z = angle;
    mesh.position.set(tx, ty, 6);
    mesh.renderOrder = order;
  }

  /** Free pooled GPU resources. Teardown only — nothing is freed per frame. */
  dispose(): void {
    // Sprite meshes own a per-slot geometry + material; tracer meshes share the tracerQuad
    // (disposed once below) but own their material.
    for (const m of this.spritePool) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    for (const m of this.tracerPool) (m.material as THREE.Material).dispose();
    this.spritePool.length = 0;
    this.tracerPool.length = 0;
    this.tracerQuad.dispose();
    this.group.clear();
  }
}

/**
 * The shared unit quad for tracer streaks: local X in [0,1] (tail->head), local Y in
 * [-0.5,0.5] (streak width). A tracer mesh scales this to (length x width), rotates it to
 * the shot line, and positions it at the tail. Untextured (a flat colour fill via the
 * material), so no UVs are needed. Created once and reused across all tracers + frames.
 */
function makeUnitTracerQuad(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  // Corners CCW: (0,-0.5) (1,-0.5) (1,0.5) (0,0.5) — a rectangle from x=0 (tail) to x=1 (head).
  const pos = [0, -0.5, 0, 1, -0.5, 0, 1, 0.5, 0, 0, 0.5, 0];
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}
