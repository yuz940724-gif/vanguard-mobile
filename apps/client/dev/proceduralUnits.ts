// PROCEDURAL unit art for FREE MODE (no RA2_DIR, no committed PNG required).
//
// When the dev server runs without a Red Alert 2 install (free mode), the slice's
// three vehicles (SMCV, HARV, HTNK) have no VXL voxel model to prerender and the
// Conscript (E2) has no cons.shp, so this module synthesizes ORIGINAL, house-remap
// placeholder sprites entirely in code:
//
//   * makeVehicleFacingAtlas — a 32-facing iso body (matching VEHICLE_32_FACING_LAYOUT:
//     frame i = the hull rotated i*(360/32) clockwise from NORTH). A small non-remap
//     "nose" marker points along the facing so rotation reads clearly. Turreted units
//     (HTNK/HARV) get a SEPARATE 32-facing turret atlas + hull pivot, exactly the shape
//     the render layer draws by turretFacing.
//   * makeInfantryWalkAtlas — an 8-facing soldier silhouette laid out as a Ready pose
//     run (frames 0..7) plus a 6-frame Walk cycle per facing (frames 8..55), carrying a
//     SequenceTable so infantryFrame() picks the Ready/Walk state exactly as it does for
//     a real cons.shp.
//
// Every body pixel is drawn as full player-remap (neutral gray in the color plane, a
// 255 ramp position in the mask) so the unit tints to its owning house — identical to
// the team-color contract convertShpToAtlas / makeVehiclePlaceholder use. Frames are
// packed into a power-of-two atlas via the shared shelf packer. No game data is read.

import { packAtlas, type PackInput } from './atlas.js';
import type { ConvertedSprite, TurretPart } from './sprite.js';
import type { SequenceTable } from './sequence.js';
import { makeParamUnit } from './paramUnits.js';

/** A tiny RGBA scratch canvas the frame painters draw into before packing. */
interface FrameCanvas {
  readonly w: number;
  readonly h: number;
  readonly color: Uint8Array;
  readonly mask: Uint8Array;
  /** True if any mask pixel was written (remap present). */
  hasRemap: boolean;
}

function makeCanvas(w: number, h: number): FrameCanvas {
  return { w, h, color: new Uint8Array(w * h * 4), mask: new Uint8Array(w * h * 4), hasRemap: false };
}

/** Paint a REMAP body pixel: neutral gray color + a ramp position in the mask (tints per house). */
function putRemap(c: FrameCanvas, x: number, y: number, shade: number, ramp: number): void {
  if (x < 0 || y < 0 || x >= c.w || y >= c.h) return;
  const d = (y * c.w + x) * 4;
  c.color[d] = shade;
  c.color[d + 1] = shade;
  c.color[d + 2] = shade;
  c.color[d + 3] = 0xff;
  c.mask[d] = ramp;
  c.mask[d + 1] = ramp;
  c.mask[d + 2] = ramp;
  c.mask[d + 3] = 0xff;
  c.hasRemap = true;
}

/** Paint a FIXED (non-remap) pixel: an explicit color, mask left transparent so it never tints. */
function putFixed(c: FrameCanvas, x: number, y: number, r: number, g: number, b: number): void {
  if (x < 0 || y < 0 || x >= c.w || y >= c.h) return;
  const d = (y * c.w + x) * 4;
  c.color[d] = r;
  c.color[d + 1] = g;
  c.color[d + 2] = b;
  c.color[d + 3] = 0xff;
  // mask stays 0 (alpha 0) -> not a remap pixel.
}

/** Draw a filled iso ellipse (2:1 diamond-ish hull) as a remap body, darker at the rim. */
function fillIsoHull(c: FrameCanvas, cx: number, cy: number, rx: number, ry: number): void {
  for (let y = -ry; y <= ry; y++) {
    for (let x = -rx; x <= rx; x++) {
      const n = (x * x) / (rx * rx) + (y * y) / (ry * ry);
      if (n > 1) continue;
      const rim = n > 0.66;
      putRemap(c, cx + x, cy + y, rim ? 96 : 176, rim ? 70 : 255);
    }
  }
}

/** Draw a short thick directional marker from center along (dx,dy), in a fixed light color. */
function drawNose(c: FrameCanvas, cx: number, cy: number, dx: number, dy: number, len: number): void {
  for (let t = 0; t <= len; t++) {
    const x = Math.round(cx + dx * t);
    const y = Math.round(cy + dy * t);
    // A 2px-thick bright nose so the facing reads on any house color.
    putFixed(c, x, y, 235, 232, 180);
    putFixed(c, x + 1, y, 235, 232, 180);
  }
}

/**
 * The unit screen-space facing direction for 32-facing sector `i`: sector 0 is NORTH
 * (up), advancing CLOCKWISE (sector 8 = east), matching VEHICLE_32_FACING_LAYOUT. The Y
 * component is halved so the marker points along the isometric ground plane.
 */
function facingDir(i: number, facings: number): { dx: number; dy: number } {
  const a = (2 * Math.PI * i) / facings;
  return { dx: Math.sin(a), dy: -Math.cos(a) * 0.5 };
}

/** Pack a list of equal-size frame canvases into a pow2 RGBA color+mask atlas. */
function packFrames(
  frames: readonly FrameCanvas[],
  size: number,
): {
  atlasWidth: number;
  atlasHeight: number;
  colorRgba: Uint8Array;
  maskRgba: Uint8Array;
  anyRemap: boolean;
  outFrames: ConvertedSprite['frames'];
} {
  const inputs: PackInput[] = frames.map(() => ({ w: size, h: size }));
  const pack = packAtlas(inputs, 1);
  const colorRgba = new Uint8Array(pack.width * pack.height * 4);
  const maskRgba = new Uint8Array(pack.width * pack.height * 4);
  let anyRemap = false;
  const outFrames = frames.map((f, i) => {
    const rect = pack.rects[i]!;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const s = (y * size + x) * 4;
        if (f.color[s + 3] === 0) continue;
        const d = ((rect.y + y) * pack.width + (rect.x + x)) * 4;
        colorRgba[d] = f.color[s]!;
        colorRgba[d + 1] = f.color[s + 1]!;
        colorRgba[d + 2] = f.color[s + 2]!;
        colorRgba[d + 3] = f.color[s + 3]!;
        if (f.mask[s + 3] !== 0) {
          anyRemap = true;
          maskRgba[d] = f.mask[s]!;
          maskRgba[d + 1] = f.mask[s + 1]!;
          maskRgba[d + 2] = f.mask[s + 2]!;
          maskRgba[d + 3] = f.mask[s + 3]!;
        }
      }
    }
    // Full-frame box, no per-frame trim: offset 0 + spriteWidth==size keeps the
    // frame CENTER on the entity anchor (drawSprite centers by offset + w/2 - box/2).
    return { x: rect.x, y: rect.y, w: size, h: size, offsetX: 0, offsetY: 0 };
  });
  return { atlasWidth: pack.width, atlasHeight: pack.height, colorRgba, maskRgba, anyRemap, outFrames };
}

/** How many facings the procedural vehicle body provides (matches VEHICLE_32_FACING_LAYOUT). */
export const PROCEDURAL_VEHICLE_FACINGS = 32;

/**
 * Build a 32-facing procedural VEHICLE body atlas (optionally with a turret part).
 * Each frame draws an iso hull with a facing nose; turreted units also get a matching
 * 32-facing turret atlas centered on a hull pivot. The result plugs straight into the
 * sprite transport (sendSpriteAtlas) and renders with VEHICLE_32_FACING_LAYOUT.
 */
export function makeVehicleFacingAtlas(
  name: string,
  opts: { turret?: boolean } = {},
): ConvertedSprite {
  const facings = PROCEDURAL_VEHICLE_FACINGS;
  const size = 48;
  const cx = size / 2;
  const cy = size / 2;

  const bodyFrames: FrameCanvas[] = [];
  for (let i = 0; i < facings; i++) {
    const c = makeCanvas(size, size);
    fillIsoHull(c, cx, cy, 15, 9);
    const { dx, dy } = facingDir(i, facings);
    drawNose(c, cx, cy, dx, dy, 15);
    bodyFrames.push(c);
  }
  const body = packFrames(bodyFrames, size);

  let turret: TurretPart | undefined;
  if (opts.turret) {
    const tSize = 32;
    const tcx = tSize / 2;
    const tcy = tSize / 2;
    const turretFrames: FrameCanvas[] = [];
    for (let i = 0; i < facings; i++) {
      const c = makeCanvas(tSize, tSize);
      fillIsoHull(c, tcx, tcy, 7, 5);
      const { dx, dy } = facingDir(i, facings);
      // Longer barrel so the turret's aim is distinct from the hull nose.
      drawNose(c, tcx, tcy, dx, dy, 13);
      turretFrames.push(c);
    }
    const t = packFrames(turretFrames, tSize);
    turret = {
      colorRgba: t.colorRgba,
      frameCount: facings,
      spriteWidth: tSize,
      spriteHeight: tSize,
      atlasWidth: t.atlasWidth,
      atlasHeight: t.atlasHeight,
      frames: t.outFrames,
      pivot: [0, 0, 6],
      ...(t.anyRemap ? { maskRgba: t.maskRgba } : {}),
    };
  }

  return {
    name,
    frameCount: facings,
    spriteWidth: size,
    spriteHeight: size,
    atlasWidth: body.atlasWidth,
    atlasHeight: body.atlasHeight,
    colorRgba: body.colorRgba,
    frames: body.outFrames,
    placeholder: true,
    ...(body.anyRemap ? { maskRgba: body.maskRgba } : {}),
    ...(turret ? { turret } : {}),
  };
}

/** Infantry facings the procedural walk atlas provides (RA2 infantry are 8-way). */
export const PROCEDURAL_INFANTRY_FACINGS = 8;
/** Walk-cycle frames per facing in the procedural infantry atlas. */
export const PROCEDURAL_WALK_FRAMES = 6;

/** Draw a standing soldier silhouette facing (dx,dy), with an optional stride bob `bob`. */
function drawSoldier(c: FrameCanvas, dx: number, dy: number, bob: number): void {
  const cx = c.w / 2;
  const feetY = c.h - 4 + (bob & 1); // slight vertical jitter on the stride
  // Legs: two short remap columns, swinging apart on alternate stride frames.
  const spread = 2 + (bob % 3);
  for (let y = feetY - 8; y < feetY; y++) {
    putRemap(c, Math.round(cx - spread), y, 150, 220);
    putRemap(c, Math.round(cx + spread), y, 150, 220);
  }
  // Torso: a filled rounded column.
  for (let y = feetY - 18; y < feetY - 7; y++) {
    for (let x = -3; x <= 3; x++) {
      const rim = Math.abs(x) === 3;
      putRemap(c, Math.round(cx + x), y, rim ? 96 : 176, rim ? 70 : 255);
    }
  }
  // Head: a small remap circle.
  const hy = feetY - 22;
  for (let y = -3; y <= 3; y++) {
    for (let x = -3; x <= 3; x++) {
      if (x * x + y * y > 9) continue;
      putRemap(c, Math.round(cx + x), hy + y, 176, 255);
    }
  }
  // Facing marker: a short fixed-color "gun" pointing along the facing.
  drawNose(c, Math.round(cx), feetY - 12, dx, dy * 0.6, 8);
}

/**
 * Build the procedural 8-facing infantry walk atlas for E2. Frame layout matches what
 * infantryFrame()/the SequenceTable expect: a READY run (frames 0..7, one static pose
 * per facing) followed by a WALK run (frames 8..55: 6 stride frames per facing). The
 * returned atlas carries the sequence so the render layer animates the walk cycle.
 */
export function makeInfantryWalkAtlas(name: string): ConvertedSprite {
  const facings = PROCEDURAL_INFANTRY_FACINGS;
  const walk = PROCEDURAL_WALK_FRAMES;
  const w = 24;
  const h = 36;

  const frames: FrameCanvas[] = [];
  // READY: one pose per facing (frames 0..facings-1).
  for (let s = 0; s < facings; s++) {
    const c = makeCanvas(w, h);
    const a = (2 * Math.PI * s) / facings;
    drawSoldier(c, Math.sin(a), -Math.cos(a), 0);
    frames.push(c);
  }
  // WALK: `walk` stride frames per facing (frames facings..facings+facings*walk-1).
  for (let s = 0; s < facings; s++) {
    const a = (2 * Math.PI * s) / facings;
    for (let k = 0; k < walk; k++) {
      const c = makeCanvas(w, h);
      drawSoldier(c, Math.sin(a), -Math.cos(a), k + 1);
      frames.push(c);
    }
  }

  // Equal-size frames, but width != height; pack with the generic packer (per-frame w/h).
  const inputs: PackInput[] = frames.map(() => ({ w, h }));
  const pack = packAtlas(inputs, 1);
  const colorRgba = new Uint8Array(pack.width * pack.height * 4);
  const maskRgba = new Uint8Array(pack.width * pack.height * 4);
  let anyRemap = false;
  const outFrames = frames.map((f, i) => {
    const rect = pack.rects[i]!;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const si = (y * w + x) * 4;
        if (f.color[si + 3] === 0) continue;
        const d = ((rect.y + y) * pack.width + (rect.x + x)) * 4;
        colorRgba[d] = f.color[si]!;
        colorRgba[d + 1] = f.color[si + 1]!;
        colorRgba[d + 2] = f.color[si + 2]!;
        colorRgba[d + 3] = f.color[si + 3]!;
        if (f.mask[si + 3] !== 0) {
          anyRemap = true;
          maskRgba[d] = f.mask[si]!;
          maskRgba[d + 1] = f.mask[si + 1]!;
          maskRgba[d + 2] = f.mask[si + 2]!;
          maskRgba[d + 3] = f.mask[si + 3]!;
        }
      }
    }
    return { x: rect.x, y: rect.y, w, h, offsetX: 0, offsetY: 0 };
  });

  const sequence: SequenceTable = {
    facings,
    states: {
      ready: { start: 0, count: 1, facingStride: 1 },
      guard: { start: 0, count: 1, facingStride: 1 },
      walk: { start: facings, count: walk, facingStride: walk },
    },
  };

  return {
    name,
    frameCount: frames.length,
    spriteWidth: w,
    spriteHeight: h,
    atlasWidth: pack.width,
    atlasHeight: pack.height,
    colorRgba,
    frames: outFrames,
    placeholder: true,
    sequence,
    ...(anyRemap ? { maskRgba } : {}),
  };
}

/**
 * Procedural art for a slice techno in free mode, or undefined when the type is not
 * one of the four procedurally-drawn units (buildings use committed HD PNGs). HTNK and
 * HARV carry a turret part; SMCV is body-only; E2 is the infantry walk atlas.
 *
 * ROUND-5: the four units now render through the PARAMETRIC DIMETRIC renderer
 * (paramUnits.ts) — real-looking, flat-shaded 3D models drawn with the retail voxel
 * camera — instead of the colored-ellipse blobs the {@link makeVehicleFacingAtlas} /
 * {@link makeInfantryWalkAtlas} builders above emit. Those legacy builders are retained
 * (and still exercised by the anti-blob mutation lock: swapping a case back to them makes
 * the silhouette locks go RED). The route contract is unchanged: same ConvertedSprite
 * shape (32-facing body, HTNK/HARV turret, E2 56-frame walk + sequence, placeholder flag).
 */
export function makeProceduralUnit(typeName: string): ConvertedSprite | undefined {
  return makeParamUnit(typeName);
}
