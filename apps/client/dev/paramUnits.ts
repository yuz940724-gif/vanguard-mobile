// PARAMETRIC DIMETRIC UNIT RENDERER for FREE MODE (no RA2_DIR, no committed PNG).
//
// A tiny SOFTWARE 3D rasterizer that draws ORIGINAL, real-looking vehicle/infantry
// sprites entirely from authored geometry — the fix for the "colored blob" free-mode
// placeholders (proceduralUnits.ts used to draw a rotationally-symmetric iso ellipse
// per facing, which reads as a featureless disc). Here each unit is a small MODEL of
// flat-shaded convex primitives (boxes, cylinders, n-prisms) rendered with the SAME
// dimetric camera the retail voxel path uses (voxelRender.ts), so the free units read
// identically in-world to the real vehicles.
//
// CAMERA — byte-for-byte the voxel family (apps/client/dev/voxelRender.ts):
//   * projection: screenX=(py-px)*PX_X, screenY=-(px+py)*PX_Y - pz*PX_Z (Y grows DOWN),
//     camera depth = -(px+py)*PX_Y + pz*PX_Z (larger = nearer, drawn on top);
//   * PX_X=1, PX_Y=0.5, PX_Z=1.7 — the identical ground 2:1 iso + RA2 voxel-camera
//     vertical emphasis, so a free tank and a retail voxel tank sit at the same scale;
//   * facing 0 = sim NORTH (model +Y forward) projecting UP-RIGHT, advancing CLOCKWISE
//     (facingAngle = i/facings * 2π), matching VEHICLE_32_FACING_LAYOUT;
//   * per-face LAMBERT from a fixed top-left light (LIGHT_DIR), normal rotated WITH the
//     model (recomputed from the rotated verts), ambient+diffuse — the voxel look;
//   * rendered at SUPERSAMPLE x and box-downsampled with coverage alpha, exactly like
//     voxelRender, so edges anti-alias the same way.
//
// TEAM COLOUR: a vehicle's HULL is FIXED grey (never tints); its ACCENT band + fittings
// are REMAP pixels (neutral grey in the colour plane + a ramp position in the mask) so
// they tint to the owning house — reads as a grey Soviet vehicle with a house-coloured
// (red, for the Soviets) stripe, the RA2 convention. The lambert brightness scales BOTH
// planes (colour and ramp), matching voxelRender.remapMaskValue, so the house-tinted band
// keeps its 3D shading after the renderer tints it. Deterministic: no Math.random / Date.
//
// Only the pure atlas packer + the ConvertedSprite/TurretPart/SequenceTable types are
// imported, so the whole module is unit-testable with no game data and no render surface.

import { packAtlas, type PackInput } from './atlas.js';
import type { ConvertedSprite, TurretPart } from './sprite.js';
import type { SequenceTable } from './sequence.js';

// --------------------------------------------------------------------------
// Camera constants — MUST match voxelRender.ts so free + retail units co-scale.
// --------------------------------------------------------------------------
/** Horizontal ground spread per world unit (2:1 iso, same as voxelRender PX_PER_UNIT_X). */
export const PX_X = 1;
/** Vertical ground component per world unit (2:1 iso, voxelRender PX_PER_UNIT_Y). */
export const PX_Y = 0.5;
/** Screen rise per world Z unit (RA2 voxel-camera pitch, voxelRender PX_PER_UNIT_Z). */
export const PX_Z = 1.7;
/** Supersample factor: render at SS x, box-downsample to the frame (voxelRender SUPERSAMPLE). */
const SS = 2;
/** Lighting: ambient floor + diffuse gain (voxelRender AMBIENT/DIFFUSE). */
const AMBIENT = 0.45;
const DIFFUSE = 0.75;

type Vec3 = readonly [number, number, number];

/** Light direction: top-left, toward the camera, above — voxelRender LIGHT_DIR, normalized. */
const LIGHT_DIR: Vec3 = normalize([-0.5, -0.5, 0.7]);

// --------------------------------------------------------------------------
// Tiny vector helpers (pure).
// --------------------------------------------------------------------------
function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-9) return [0, 0, 1];
  return [v[0] / len, v[1] / len, v[2] / len];
}
function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function centroid(verts: readonly Vec3[]): Vec3 {
  let x = 0;
  let y = 0;
  let z = 0;
  for (const v of verts) {
    x += v[0];
    y += v[1];
    z += v[2];
  }
  const n = verts.length || 1;
  return [x / n, y / n, z / n];
}
/** Outward normal of a planar polygon (first three non-degenerate verts). */
function faceNormal(verts: readonly Vec3[]): Vec3 {
  const n = cross(sub(verts[1]!, verts[0]!), sub(verts[2]!, verts[0]!));
  return normalize(n);
}

// --------------------------------------------------------------------------
// Model = a set of flat-shaded convex-primitive FACES in model space
// (x right, y forward/north, z up; z=0 is the ground plane).
// --------------------------------------------------------------------------
/** A colour spec for a face: FIXED rgb (no tint) or a house-REMAP grey+ramp. */
interface Paint {
  /** Base colour bytes drawn into the colour plane (before lambert). */
  readonly rgb: readonly [number, number, number];
  /** Remap ramp position (0..255) written to the mask; undefined => fixed (never tints). */
  readonly ramp?: number;
}
interface Face {
  readonly verts: readonly Vec3[];
  readonly paint: Paint;
}
interface Model {
  readonly faces: readonly Face[];
}

/** A remap paint (house-tinting): grey `shade` in the colour plane, `ramp` in the mask. */
function remap(shade: number, ramp: number): Paint {
  return { rgb: [shade, shade, shade], ramp };
}
/** A fixed paint (never tints): explicit rgb, no mask. */
function fixed(r: number, g: number, b: number): Paint {
  return { rgb: [r, g, b] };
}

/**
 * Orient a face's winding so its normal points AWAY from `ref` (the primitive centre),
 * so lambert uses the true outward normal regardless of the corner order given. Convex
 * primitives pass their own centre, so every face is oriented outward automatically.
 */
function outwardFace(verts: readonly Vec3[], ref: Vec3, paint: Paint): Face {
  const n = faceNormal(verts);
  const dir = sub(centroid(verts), ref);
  return dot(n, dir) >= 0 ? { verts, paint } : { verts: [...verts].reverse(), paint };
}

/** An axis-aligned BOX: centre `c`, half-extents `h`. Six quads, oriented outward. */
function box(c: Vec3, h: Vec3, paint: Paint): Face[] {
  const [cx, cy, cz] = c;
  const [hx, hy, hz] = h;
  const p = (sx: number, sy: number, sz: number): Vec3 => [cx + sx * hx, cy + sy * hy, cz + sz * hz];
  const quads: Vec3[][] = [
    [p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1)], // +z top
    [p(-1, -1, -1), p(1, -1, -1), p(1, 1, -1), p(-1, 1, -1)], // -z bottom
    [p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1)], // -x
    [p(1, -1, -1), p(1, -1, 1), p(1, 1, 1), p(1, 1, -1)], // +x
    [p(-1, 1, -1), p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1)], // +y front
    [p(-1, -1, -1), p(-1, -1, 1), p(1, -1, 1), p(1, -1, -1)], // -y back
  ];
  return quads.map((q) => outwardFace(q, c, paint));
}

/**
 * An n-gon PRISM (cylinder when n is large) whose axis is a cardinal axis. `axis`
 * selects the extrusion axis (0=x, 1=y, 2=z); the n-gon lies in the other two axes.
 * `radius` sizes the n-gon, `half` is the half-length along the axis, `phase` rotates
 * the ring. Side quads + two end caps, all oriented outward. Used for wheels/rollers
 * (axis x), gun barrels (axis y), the tank turret + ore hopper (axis z).
 */
function prism(c: Vec3, axis: 0 | 1 | 2, radius: number, half: number, n: number, paint: Paint, phase = 0): Face[] {
  const u = (axis + 1) % 3;
  const w = (axis + 2) % 3;
  const ringPt = (k: number, end: 1 | -1): Vec3 => {
    const a = phase + (2 * Math.PI * k) / n;
    const du = Math.cos(a) * radius;
    const dw = Math.sin(a) * radius;
    const dax = end * half;
    // Build the offset per-axis (no dynamic tuple index write, so it typechecks under
    // noUncheckedIndexedAccess): each output axis takes the ring/axis contribution it owns.
    const contrib = (ax: number): number =>
      (ax === u ? du : 0) + (ax === w ? dw : 0) + (ax === axis ? dax : 0);
    return [c[0] + contrib(0), c[1] + contrib(1), c[2] + contrib(2)];
  };
  const faces: Face[] = [];
  for (let k = 0; k < n; k++) {
    const k2 = (k + 1) % n;
    faces.push(outwardFace([ringPt(k, -1), ringPt(k2, -1), ringPt(k2, 1), ringPt(k, 1)], c, paint));
  }
  // Caps.
  const capPos: Vec3[] = [];
  const capNeg: Vec3[] = [];
  for (let k = 0; k < n; k++) {
    capPos.push(ringPt(k, 1));
    capNeg.push(ringPt(k, -1));
  }
  faces.push(outwardFace(capPos, c, paint));
  faces.push(outwardFace(capNeg, c, paint));
  return faces;
}

/** A single explicit QUAD face with a chosen normal side (ref point on the inside). */
function quad(a: Vec3, b: Vec3, cc: Vec3, d: Vec3, ref: Vec3, paint: Paint): Face {
  return outwardFace([a, b, cc, d], ref, paint);
}

// --------------------------------------------------------------------------
// Projection + rasterization.
// --------------------------------------------------------------------------
/** Rotate a point about the vertical (Z) axis by `angle` (voxelRender.rotateZ). */
function rotateZ(p: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]];
}
/** Reflected dimetric projection (voxelRender.projectModelPoint); sy grows DOWN. */
function project(px: number, py: number, pz: number): { sx: number; sy: number; depth: number } {
  return {
    sx: (py - px) * PX_X,
    sy: -(px + py) * PX_Y - pz * PX_Z,
    depth: -(px + py) * PX_Y + pz * PX_Z,
  };
}
/** Facing sector -> rotation angle about Z (voxelRender.facingAngle), CLOCKWISE from north. */
export function facingAngle(i: number, facings: number): number {
  return (i / facings) * 2 * Math.PI;
}

/** A face projected to (supersampled) screen space with its flat shaded colour. */
interface ProjFace {
  readonly sx: number[];
  readonly sy: number[];
  readonly depth: number[];
  readonly r: number;
  readonly g: number;
  readonly b: number;
  /** Shaded ramp byte, or -1 for a fixed (non-remap) face. */
  readonly ramp: number;
}

/** Project + shade one model at a facing angle & scale; returns SS-space faces + bounds. */
function projectModel(
  model: Model,
  angle: number,
  scale: number,
): { faces: ProjFace[]; minX: number; minY: number; maxX: number; maxY: number } {
  const faces: ProjFace[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const f of model.faces) {
    const rot = f.verts.map((v) => rotateZ(v, angle));
    const n = faceNormal(rot);
    const bright = Math.min(1, AMBIENT + DIFFUSE * Math.max(0, dot(n, LIGHT_DIR)));
    const sx: number[] = [];
    const sy: number[] = [];
    const depth: number[] = [];
    for (const v of rot) {
      const p = project(v[0] * scale, v[1] * scale, v[2] * scale);
      const px = p.sx * SS;
      const py = p.sy * SS;
      sx.push(px);
      sy.push(py);
      depth.push(p.depth);
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    const r = clamp255(f.paint.rgb[0] * bright);
    const g = clamp255(f.paint.rgb[1] * bright);
    const b = clamp255(f.paint.rgb[2] * bright);
    const ramp = f.paint.ramp === undefined ? -1 : clamp255(f.paint.ramp * bright);
    faces.push({ sx, sy, depth, r, g, b, ramp });
  }
  return { faces, minX, minY, maxX, maxY };
}

function clamp255(v: number): number {
  const n = Math.round(v);
  return n < 0 ? 0 : n > 255 ? 255 : n;
}

/** SS render target: colour + remap-mask planes + a per-pixel depth buffer. */
interface Target {
  readonly w: number;
  readonly h: number;
  readonly color: Uint8Array;
  readonly mask: Uint8Array;
  readonly z: Float64Array;
}

/**
 * Rasterize one projected face into the SS target with the z-buffer (nearest-camera
 * wins). Fan-triangulate the convex polygon and fill each triangle with barycentric
 * depth interpolation, writing the flat colour (and ramp, for remap faces).
 */
function rasterFace(t: Target, f: ProjFace, offX: number, offY: number): void {
  for (let i = 1; i + 1 < f.sx.length; i++) {
    fillTri(
      t,
      f.sx[0]! - offX, f.sy[0]! - offY, f.depth[0]!,
      f.sx[i]! - offX, f.sy[i]! - offY, f.depth[i]!,
      f.sx[i + 1]! - offX, f.sy[i + 1]! - offY, f.depth[i + 1]!,
      f.r, f.g, f.b, f.ramp,
    );
  }
}

function fillTri(
  t: Target,
  x0: number, y0: number, d0: number,
  x1: number, y1: number, d1: number,
  x2: number, y2: number, d2: number,
  r: number, g: number, b: number, ramp: number,
): void {
  const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
  const maxX = Math.min(t.w - 1, Math.ceil(Math.max(x0, x1, x2)));
  const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
  const maxY = Math.min(t.h - 1, Math.ceil(Math.max(y0, y1, y2)));
  const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
  if (Math.abs(area) < 1e-9) return;
  const inv = 1 / area;
  for (let y = minY; y <= maxY; y++) {
    const py = y + 0.5;
    for (let x = minX; x <= maxX; x++) {
      const px = x + 0.5;
      // Barycentric weights.
      const w0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) * inv;
      const w1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) * inv;
      const w2 = 1 - w0 - w1;
      if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
      const depth = w0 * d0 + w1 * d1 + w2 * d2;
      const idx = y * t.w + x;
      if (depth <= t.z[idx]!) continue;
      t.z[idx] = depth;
      const o = idx * 4;
      t.color[o] = r;
      t.color[o + 1] = g;
      t.color[o + 2] = b;
      t.color[o + 3] = 0xff;
      if (ramp >= 0) {
        t.mask[o] = ramp;
        t.mask[o + 1] = ramp;
        t.mask[o + 2] = ramp;
        t.mask[o + 3] = 0xff;
      } else {
        t.mask[o + 3] = 0;
      }
    }
  }
}

/** One downsampled frame: colour + mask planes at final resolution + whether it has remap. */
interface Frame {
  readonly w: number;
  readonly h: number;
  readonly color: Uint8Array;
  readonly mask: Uint8Array;
  anyRemap: boolean;
}

/** Box-downsample the SS target region into a final-resolution frame (voxelRender path). */
function downsample(t: Target): Frame {
  const w = Math.ceil(t.w / SS);
  const h = Math.ceil(t.h / SS);
  const color = new Uint8Array(w * h * 4);
  const mask = new Uint8Array(w * h * 4);
  let anyRemap = false;
  const total = SS * SS;
  for (let oy = 0; oy < h; oy++) {
    for (let ox = 0; ox < w; ox++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let aCount = 0;
      let mr = 0;
      let mCount = 0;
      for (let dy = 0; dy < SS; dy++) {
        for (let dx = 0; dx < SS; dx++) {
          const sxp = ox * SS + dx;
          const syp = oy * SS + dy;
          if (sxp >= t.w || syp >= t.h) continue;
          const o = (syp * t.w + sxp) * 4;
          if (t.color[o + 3]! > 0) {
            r += t.color[o]!;
            g += t.color[o + 1]!;
            b += t.color[o + 2]!;
            aCount++;
          }
          if (t.mask[o + 3]! > 0) {
            mr += t.mask[o]!;
            mCount++;
          }
        }
      }
      const oo = (oy * w + ox) * 4;
      if (aCount > 0) {
        color[oo] = Math.round(r / aCount);
        color[oo + 1] = Math.round(g / aCount);
        color[oo + 2] = Math.round(b / aCount);
        color[oo + 3] = Math.round((aCount / total) * 255);
      }
      if (mCount > 0) {
        anyRemap = true;
        const ramp = Math.round(mr / mCount);
        mask[oo] = ramp;
        mask[oo + 1] = ramp;
        mask[oo + 2] = ramp;
        mask[oo + 3] = Math.round((mCount / total) * 255);
      }
    }
  }
  return { w, h, color, mask, anyRemap };
}

/** A per-frame model + the angle to spin it to (vehicles reuse one model; infantry pose per frame). */
export interface FrameSpec {
  readonly model: Model;
  readonly angle: number;
}

/** A packed multi-frame atlas: colour (+ optional mask) planes, geometry, remap flag. */
export interface AssembledAtlas {
  readonly frameCount: number;
  readonly spriteWidth: number;
  readonly spriteHeight: number;
  readonly atlasWidth: number;
  readonly atlasHeight: number;
  readonly colorRgba: Uint8Array;
  readonly maskRgba?: Uint8Array;
  readonly frames: ConvertedSprite['frames'];
  readonly anyRemap: boolean;
}

/**
 * Render every frame spec into ONE shared bounding box (so frames align when the render
 * layer swaps facing/anim frames), rasterize each with the z-buffer, downsample, and pack
 * into a pow2 atlas — the same two-pass shape voxelRender.assembleSprite uses. Every frame
 * ends up the SAME size with offset 0, so the frame CENTER sits on the entity anchor
 * (drawSprite centers by offset + w/2 - box/2), exactly like the old placeholder path.
 * Deterministic: identical specs -> byte-identical output.
 */
export function assembleFrames(specs: readonly FrameSpec[], scale: number): AssembledAtlas {
  // Pass 1: project all frames, find the shared SS bounds.
  const projected = specs.map((s) => projectModel(s.model, s.angle, scale));
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of projected) {
    if (!Number.isFinite(p.minX)) continue;
    if (p.minX < minX) minX = p.minX;
    if (p.minY < minY) minY = p.minY;
    if (p.maxX > maxX) maxX = p.maxX;
    if (p.maxY > maxY) maxY = p.maxY;
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 0;
    maxY = 0;
  }
  const ssW = Math.max(1, Math.ceil(maxX - minX) + SS + 1);
  const ssH = Math.max(1, Math.ceil(maxY - minY) + SS + 1);

  // Pass 2: rasterize each frame into its own SS target, downsample.
  const frames: Frame[] = projected.map((p) => {
    const t: Target = {
      w: ssW,
      h: ssH,
      color: new Uint8Array(ssW * ssH * 4),
      mask: new Uint8Array(ssW * ssH * 4),
      z: new Float64Array(ssW * ssH).fill(-Infinity),
    };
    for (const f of p.faces) rasterFace(t, f, minX, minY);
    return downsample(t);
  });

  const frameW = frames[0]?.w ?? 1;
  const frameH = frames[0]?.h ?? 1;

  const inputs: PackInput[] = frames.map((f) => ({ w: f.w, h: f.h }));
  const pack = packAtlas(inputs, 1);
  const colorRgba = new Uint8Array(pack.width * pack.height * 4);
  const maskRgba = new Uint8Array(pack.width * pack.height * 4);
  let anyRemap = false;
  const outFrames: ConvertedSprite['frames'] = frames.map((f, i) => {
    const rect = pack.rects[i]!;
    if (f.anyRemap) anyRemap = true;
    for (let y = 0; y < f.h; y++) {
      for (let x = 0; x < f.w; x++) {
        const s = (y * f.w + x) * 4;
        const d = ((rect.y + y) * pack.width + (rect.x + x)) * 4;
        colorRgba[d] = f.color[s]!;
        colorRgba[d + 1] = f.color[s + 1]!;
        colorRgba[d + 2] = f.color[s + 2]!;
        colorRgba[d + 3] = f.color[s + 3]!;
        maskRgba[d] = f.mask[s]!;
        maskRgba[d + 1] = f.mask[s + 1]!;
        maskRgba[d + 2] = f.mask[s + 2]!;
        maskRgba[d + 3] = f.mask[s + 3]!;
      }
    }
    return { x: rect.x, y: rect.y, w: f.w, h: f.h, offsetX: 0, offsetY: 0 };
  });

  return {
    frameCount: frames.length,
    spriteWidth: frameW,
    spriteHeight: frameH,
    atlasWidth: pack.width,
    atlasHeight: pack.height,
    colorRgba,
    frames: outFrames,
    anyRemap,
    ...(anyRemap ? { maskRgba } : {}),
  };
}

// --------------------------------------------------------------------------
// AUTHORED MODELS. Model space: x right, y forward (north/front), z up; z=0 ground.
// Sizes are chosen (see SCALE) so a vehicle reads at ~one cell on the 60x30 tile.
// --------------------------------------------------------------------------
/** World-units -> px scale for VEHICLES: a ~30-unit-long hull reads ~one cell wide. */
export const VEHICLE_SCALE = 1;
/** World-units -> px scale for INFANTRY: a soldier reads ~20px tall. */
export const INFANTRY_SCALE = 1;

// Shared palette (fixed, house-neutral). Greys read as painted steel; treads near-black.
const HULL = fixed(96, 100, 108);
const HULL_LIT = fixed(120, 124, 132);
const HULL_DARK = fixed(70, 74, 82);
const TREAD = fixed(38, 40, 46);
const TREAD_LIT = fixed(52, 55, 62);
const GLASS = fixed(60, 92, 120);
const STEEL = fixed(120, 124, 130);
const ORE = fixed(210, 138, 44);
const ORE_DK = fixed(150, 96, 30);
const STAR = fixed(150, 26, 26);
const BARREL = fixed(58, 60, 66);
// Remap accent (tints to house; Soviet reads red). Bright ramp so the band reads strong.
const ACCENT = remap(150, 232);
const ACCENT_DK = remap(110, 150);

/** HTNK — Rhino heavy tank HULL (angular tracked chassis; turret is a separate model). */
function htnkBody(): Model {
  const faces: Face[] = [];
  // Tracks: two long near-black boxes flanking the hull.
  faces.push(...box([-8, 0, 2.6], [1.8, 14, 2.6], TREAD));
  faces.push(...box([8, 0, 2.6], [1.8, 14, 2.6], TREAD));
  // Return-roller cylinders on each track (axle along X) — the "cylinder" primitive.
  for (const ty of [-9, 0, 9]) {
    faces.push(...prism([-8, ty, 2.6], 0, 2.4, 2.1, 8, TREAD_LIT));
    faces.push(...prism([8, ty, 2.6], 0, 2.4, 2.1, 8, TREAD_LIT));
  }
  // Lower hull tub between the tracks.
  faces.push(...box([0, 0, 3], [6.4, 13, 2.4], HULL));
  // Sloped GLACIS front plate (a wedge: top edge set back + up, bottom edge forward + low).
  const gy = 13;
  faces.push(
    quad([-6.4, gy, 5.4], [6.4, gy, 5.4], [6.4, gy + 3.5, 1], [-6.4, gy + 3.5, 1], [0, 0, 3], HULL_LIT),
  );
  // Upper superstructure (narrower, set back), the turret sits on this.
  faces.push(...box([0, -1, 6], [5.4, 9.5, 1.6], HULL_LIT));
  // House-colour accent fender strips on TOP of each track (clearly visible from the
  // pitched camera, so the hull tints per house without fighting the hull side faces).
  faces.push(...box([-8, 0, 5.3], [1.9, 11, 0.45], ACCENT));
  faces.push(...box([8, 0, 5.3], [1.9, 11, 0.45], ACCENT));
  // Red star hint on the superstructure top (a small proud plate).
  faces.push(...box([0, -1, 7.7], [2.2, 2.2, 0.35], STAR));
  return { faces };
}

/** HTNK turret: octagonal turret body + long barrel + muzzle (rotates independently). */
function htnkTurret(): Model {
  const faces: Face[] = [];
  // Octagonal turret drum (axis z) — reads round.
  faces.push(...prism([0, -0.5, 1.8], 2, 5, 1.7, 8, HULL_LIT, Math.PI / 8));
  // Mantlet block at the front.
  faces.push(...box([0, 4.5, 1.8], [2.4, 1.6, 1.4], HULL));
  // Long barrel (cylinder, axis y) reaching well forward.
  faces.push(...prism([0, 11, 1.9], 1, 0.85, 6.5, 8, BARREL));
  // Muzzle brake at the tip.
  faces.push(...box([0, 17.5, 1.9], [1.3, 1.2, 1.3], BARREL));
  // Accent top plate on the turret roof (house colour, clearly visible from above).
  faces.push(...prism([0, -0.5, 3.55], 2, 4.4, 0.18, 8, ACCENT, Math.PI / 8));
  // Commander's cupola.
  faces.push(...prism([-1.5, -3, 4], 2, 1.6, 0.9, 6, HULL_DARK));
  return { faces };
}

/** HARV — war miner: tracked chassis, front scoop, cab, big open ore hopper + MG turret hull. */
function harvBody(): Model {
  const faces: Face[] = [];
  // Tracks.
  faces.push(...box([-8.5, -1, 2.8], [1.8, 13, 2.8], TREAD));
  faces.push(...box([8.5, -1, 2.8], [1.8, 13, 2.8], TREAD));
  for (const ty of [-8, 2]) {
    faces.push(...prism([-8.5, ty, 2.8], 0, 2.5, 2.1, 8, TREAD_LIT));
    faces.push(...prism([8.5, ty, 2.8], 0, 2.5, 2.1, 8, TREAD_LIT));
  }
  // Chassis deck.
  faces.push(...box([0, -1, 3.4], [7, 12, 2], HULL_DARK));
  // Front driver cab.
  faces.push(...box([0, 8.5, 6], [5, 3, 3], HULL));
  // Cab windshield (fixed dark glass, tilted).
  faces.push(quad([-5, 11.4, 8.6], [5, 11.4, 8.6], [5, 11.9, 4], [-5, 11.9, 4], [0, 8.5, 6], GLASS));
  // Front intake scoop (angled plate to the ground) + roller.
  faces.push(quad([-6, 11.5, 4.5], [6, 11.5, 4.5], [6, 15, 0.4], [-6, 15, 0.4], [0, 0, 4], STEEL));
  faces.push(...prism([0, 15, 0.9], 0, 1.1, 6.2, 10, STEEL)); // scoop roller (cylinder)
  // BIG ore hopper at the rear: four walls (OPEN top) + an ore-orange fill quad inside.
  const hx = 6.2;
  const hy0 = -12.5;
  const hy1 = -3;
  const top = 10.5;
  const bot = 4.6;
  // Outer walls (house-dark steel).
  faces.push(quad([-hx, hy0, bot], [-hx, hy1, bot], [-hx, hy1, top], [-hx, hy0, top], [0, -8, 7], HULL_DARK)); // -x
  faces.push(quad([hx, hy0, bot], [hx, hy1, bot], [hx, hy1, top], [hx, hy0, top], [0, -8, 7], HULL_DARK)); // +x
  faces.push(quad([-hx, hy0, bot], [hx, hy0, bot], [hx, hy0, top], [-hx, hy0, top], [0, -8, 7], HULL)); // -y back
  faces.push(quad([-hx, hy1, bot], [hx, hy1, bot], [hx, hy1, top], [-hx, hy1, top], [0, -8, 7], HULL)); // +y front
  // Ore fill hint: an orange top surface just below the rim, faceted for a heaped read.
  faces.push(quad([-hx + 0.6, hy0 + 0.6, top - 1], [hx - 0.6, hy0 + 0.6, top - 1], [hx - 0.6, hy1 - 0.6, top - 0.4], [-hx + 0.6, hy1 - 0.6, top - 0.4], [0, -8, 0], ORE));
  faces.push(...box([-3, -8, top - 0.7], [1.8, 2.5, 0.9], ORE_DK));
  faces.push(...box([2.5, -6, top - 0.6], [1.6, 2, 0.8], ORE));
  // Accent strip on TOP of the chassis deck (house colour, visible from above; inside the
  // track gauge so it isn't buried in the track boxes).
  faces.push(...box([0, 3, 5.5], [6.4, 5.5, 0.4], ACCENT));
  return { faces };
}

/** HARV MG turret: small drum + short barrel (the retail HARV carries a turret atlas). */
function harvTurret(): Model {
  const faces: Face[] = [];
  faces.push(...prism([0, 0, 1.2], 2, 2.4, 1.2, 8, HULL, Math.PI / 8));
  faces.push(...prism([0, 4.5, 1.4], 1, 0.5, 2.6, 6, BARREL)); // short MG barrel
  faces.push(...prism([0, 0, 2.45], 2, 2.2, 0.16, 8, ACCENT, Math.PI / 8)); // accent roof plate
  return { faces };
}

/** SMCV — heavy 6-wheel construction truck: cab, flatbed, folded crane, red accent. */
function smcvBody(): Model {
  const faces: Face[] = [];
  // Six road wheels (cylinders, axle along X): 3 per side.
  for (const wy of [-9, 0, 9]) {
    faces.push(...prism([-6.5, wy, 2.8], 0, 3, 1.6, 10, TREAD));
    faces.push(...prism([6.5, wy, 2.8], 0, 3, 1.6, 10, TREAD));
    faces.push(...prism([-6.5, wy, 2.8], 0, 1.2, 1.7, 8, TREAD_LIT)); // hub
    faces.push(...prism([6.5, wy, 2.8], 0, 1.2, 1.7, 8, TREAD_LIT));
  }
  // Chassis rail.
  faces.push(...box([0, 0, 4.2], [5.5, 13, 1.2], HULL_DARK));
  // Cab at the front.
  faces.push(...box([0, 9.5, 6.6], [5, 3, 3.4], HULL));
  faces.push(quad([-5, 12.4, 9.4], [5, 12.4, 9.4], [5, 12.6, 4.5], [-5, 12.6, 4.5], [0, 9.5, 6.6], GLASS));
  // Flatbed behind the cab.
  faces.push(...box([0, -2.5, 5.8], [5.6, 8.5, 0.8], HULL_LIT));
  // Folded crane: a bed post, a long boom laid over the flatbed, a hook block.
  faces.push(...box([0, 4, 7.4], [1.6, 1.4, 1.6], STEEL)); // crane pedestal
  faces.push(...box([0, -3, 7.6], [1, 8, 0.9], STEEL)); // boom lying back over the bed
  faces.push(...box([0, -10.5, 6.6], [1.3, 1, 1.3], HULL_DARK)); // boom head / hook block
  // Soviet red (house) accent strips on TOP of the flatbed and cab roof (visible from
  // above; tint per house). ACCENT_DK gives a two-tone band on the cab front.
  faces.push(...box([0, -2.5, 6.75], [5.2, 7.5, 0.35], ACCENT));
  faces.push(...box([0, 9.5, 10.15], [4.6, 2.9, 0.3], ACCENT));
  faces.push(...box([0, 12.5, 6.6], [5, 0.4, 1.6], ACCENT_DK)); // front bumper band
  return { faces };
}

// --------------------------------------------------------------------------
// E2 CONSCRIPT — an articulated soldier posed by joint angles (real walk cycle).
// --------------------------------------------------------------------------
// Uniform (house-remap) + skin/gear (fixed). Sizes ~ human, scaled to ~20px tall.
const SKIN = fixed(198, 156, 120);
const HELMET = remap(120, 150);
const COAT = remap(150, 210);
const BOOT = fixed(46, 40, 36);
const GUN = fixed(48, 46, 52);

/** Rotate a point about the X axis (pitch) — swings limbs in the forward/back (Y-Z) plane. */
function pitch(p: Vec3, a: number, pivot: Vec3): Vec3 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const y = p[1] - pivot[1];
  const z = p[2] - pivot[2];
  return [p[0], pivot[1] + y * c - z * s, pivot[2] + y * s + z * c];
}

/** A limb SEGMENT: a thin box from `pivot` down its length, pitched by `angle` about X. */
function limb(pivot: Vec3, length: number, halfW: number, angle: number, paint: Paint): Face[] {
  // Local box hanging straight down from the pivot (before pitch).
  const c: Vec3 = [pivot[0], pivot[1], pivot[2] - length / 2];
  const h: Vec3 = [halfW, halfW, length / 2];
  return box(c, h, paint).map((f) => ({ verts: f.verts.map((v) => pitch(v, angle, pivot)), paint: f.paint }));
}

/** Joint angles for one soldier pose (radians; +hip swings that leg FORWARD/+Y). */
interface Pose {
  readonly lHip: number;
  readonly rHip: number;
  readonly lKnee: number;
  readonly rKnee: number;
  readonly lSh: number;
  readonly rSh: number;
  readonly bob: number;
}

/** Build the E2 soldier model in a given pose, facing +Y (rotated to the facing later). */
function e2Soldier(p: Pose): Model {
  const faces: Face[] = [];
  const cx = 0;
  const hipZ = 6.2 + p.bob;
  const shZ = 11.4 + p.bob;
  // Legs (thigh + shin) — the shin knee-bends relative to the thigh's end.
  for (const side of [-1, 1] as const) {
    const hip = side < 0 ? p.lHip : p.rHip;
    const knee = side < 0 ? p.lKnee : p.rKnee;
    const hx = cx + side * 1.5;
    const thighLen = 3.4;
    faces.push(...limb([hx, 0, hipZ], thighLen, 1.1, hip, COAT));
    // Knee point = end of the thigh after its pitch.
    const kneePt = pitch([hx, 0, hipZ - thighLen], hip, [hx, 0, hipZ]);
    faces.push(...limb(kneePt, 3.2, 1, hip + knee, BOOT));
  }
  // Torso (coat) + a backpack on the BACK (-y), offset LEFT, plus a canteen on the right
  // hip — the lateral asymmetry keeps every facing (and its mirror) distinct at this scale.
  faces.push(...box([cx, 0, (hipZ + shZ) / 2], [2.5, 1.6, (shZ - hipZ) / 2 + 0.4], COAT));
  faces.push(...box([cx - 0.7, -2, shZ - 2.2], [1.7, 1.2, 2], BOOT));
  faces.push(...box([cx + 2.1, -1, hipZ + 0.6], [0.7, 0.9, 1.1], BOOT));
  // Arms (upper + fore) swinging opposite the legs.
  for (const side of [-1, 1] as const) {
    const sh = side < 0 ? p.lSh : p.rSh;
    const sx = cx + side * 3.1;
    faces.push(...limb([sx, 0, shZ], 2.6, 0.85, sh, COAT));
    const elbow = pitch([sx, 0, shZ - 2.6], sh, [sx, 0, shZ]);
    faces.push(...limb(elbow, 2.4, 0.75, sh * 0.4, SKIN));
  }
  // Head + helmet.
  faces.push(...box([cx, 0, shZ + 1.4], [1.2, 1.2, 1.2], SKIN));
  faces.push(...box([cx, 0.1, shZ + 2.5], [1.6, 1.7, 0.9], HELMET));
  // Rifle held to the RIGHT, barrel forward — a bold lateralized bar so every facing (and
  // its mirror) reads distinct at infantry scale, not a bilaterally-symmetric blob. Long
  // barrel out to +Y/+X front, short stock back-left at the shoulder.
  faces.push(...box([cx + 1.6, 3.0, shZ - 1.2], [0.5, 4.4, 0.5], GUN));
  faces.push(...box([cx + 0.4, -0.6, shZ - 0.4], [0.5, 1.6, 0.6], GUN));
  return { faces };
}

/** READY (idle) pose: standing, LEFT arm at ease, RIGHT arm forward gripping the rifle. */
const E2_READY: Pose = { lHip: 0.08, rHip: -0.08, lKnee: -0.05, rKnee: -0.05, lSh: 0.1, rSh: -0.5, bob: 0 };

/**
 * Six WALK-cycle poses. `swing = cos(phase)` puts the two CONTACT extremes (legs fully
 * fore/aft) on frames 0 and 3, so frame 0 vs frame 3 differ strongly; the passing leg
 * (mid-stride) knee-bends and the body bobs up. Legs and arms counter-swing; the cycle
 * loops seamlessly (frame 6 == frame 0).
 */
function e2WalkPose(k: number): Pose {
  const phase = (k / WALK_FRAMES) * 2 * Math.PI;
  const swing = 0.75 * Math.cos(phase);
  const lLift = Math.max(0, -Math.sin(phase)); // left leg lifts through one half-cycle
  const rLift = Math.max(0, Math.sin(phase)); // right leg lifts through the other
  return {
    lHip: swing,
    rHip: -swing,
    lKnee: -0.6 * lLift,
    rKnee: -0.6 * rLift,
    lSh: -swing * 0.8,
    rSh: swing * 0.8,
    bob: (0.5 - 0.5 * Math.cos(2 * phase)) * 0.5,
  };
}

// --------------------------------------------------------------------------
// Public builders — ConvertedSprite in the exact shape the free techno route serves.
// --------------------------------------------------------------------------
/** Body facings the render layer draws vehicles with (VEHICLE_32_FACING_LAYOUT). */
export const VEHICLE_FACINGS = 32;
/** Infantry facings (RA2 infantry are 8-way). */
export const INFANTRY_FACINGS = 8;
/** Walk-cycle stride frames per infantry facing. */
export const WALK_FRAMES = 6;

function toTurretPart(a: AssembledAtlas, pivot: readonly [number, number, number]): TurretPart {
  return {
    colorRgba: a.colorRgba,
    frameCount: a.frameCount,
    spriteWidth: a.spriteWidth,
    spriteHeight: a.spriteHeight,
    atlasWidth: a.atlasWidth,
    atlasHeight: a.atlasHeight,
    frames: a.frames,
    pivot: [pivot[0], pivot[1], pivot[2]],
    ...(a.maskRgba ? { maskRgba: a.maskRgba } : {}),
  };
}

function vehicleFrames(model: Model): FrameSpec[] {
  const out: FrameSpec[] = [];
  for (let i = 0; i < VEHICLE_FACINGS; i++) out.push({ model, angle: facingAngle(i, VEHICLE_FACINGS) });
  return out;
}

/** Build a 32-facing vehicle ConvertedSprite from a body model (+ optional turret model/pivot). */
function buildVehicle(
  name: string,
  bodyModel: Model,
  turret?: { model: Model; pivot: readonly [number, number, number] },
): ConvertedSprite {
  const body = assembleFrames(vehicleFrames(bodyModel), VEHICLE_SCALE);
  let turretPart: TurretPart | undefined;
  if (turret) {
    const specs: FrameSpec[] = [];
    for (let i = 0; i < VEHICLE_FACINGS; i++) specs.push({ model: turret.model, angle: facingAngle(i, VEHICLE_FACINGS) });
    const t = assembleFrames(specs, VEHICLE_SCALE);
    turretPart = toTurretPart(t, [turret.pivot[0] * VEHICLE_SCALE, turret.pivot[1] * VEHICLE_SCALE, turret.pivot[2] * VEHICLE_SCALE]);
  }
  return {
    name,
    frameCount: VEHICLE_FACINGS,
    spriteWidth: body.spriteWidth,
    spriteHeight: body.spriteHeight,
    atlasWidth: body.atlasWidth,
    atlasHeight: body.atlasHeight,
    colorRgba: body.colorRgba,
    frames: body.frames,
    placeholder: true,
    ...(body.maskRgba ? { maskRgba: body.maskRgba } : {}),
    ...(turretPart ? { turret: turretPart } : {}),
  };
}

/** Build the E2 8-facing walk ConvertedSprite (READY 0..7 + WALK 8..55) with its sequence. */
function buildInfantry(name: string): ConvertedSprite {
  const specs: FrameSpec[] = [];
  // READY: one pose per facing.
  for (let s = 0; s < INFANTRY_FACINGS; s++) {
    specs.push({ model: e2Soldier(E2_READY), angle: facingAngle(s, INFANTRY_FACINGS) });
  }
  // WALK: WALK_FRAMES stride poses per facing.
  for (let s = 0; s < INFANTRY_FACINGS; s++) {
    for (let k = 0; k < WALK_FRAMES; k++) {
      specs.push({ model: e2Soldier(e2WalkPose(k)), angle: facingAngle(s, INFANTRY_FACINGS) });
    }
  }
  const a = assembleFrames(specs, INFANTRY_SCALE);
  const sequence: SequenceTable = {
    facings: INFANTRY_FACINGS,
    states: {
      ready: { start: 0, count: 1, facingStride: 1 },
      guard: { start: 0, count: 1, facingStride: 1 },
      walk: { start: INFANTRY_FACINGS, count: WALK_FRAMES, facingStride: WALK_FRAMES },
    },
  };
  return {
    name,
    frameCount: a.frameCount,
    spriteWidth: a.spriteWidth,
    spriteHeight: a.spriteHeight,
    atlasWidth: a.atlasWidth,
    atlasHeight: a.atlasHeight,
    colorRgba: a.colorRgba,
    frames: a.frames,
    placeholder: true,
    sequence,
    ...(a.maskRgba ? { maskRgba: a.maskRgba } : {}),
  };
}

/**
 * Procedural PARAMETRIC art for a slice techno in free mode, or undefined for a type that
 * is not one of the four authored units. HTNK/HARV carry a separate turret; SMCV is
 * body-only; E2 is the articulated walk atlas. Deterministic — same type -> identical bytes.
 */
export function makeParamUnit(typeName: string): ConvertedSprite | undefined {
  switch (typeName.toUpperCase()) {
    case 'HTNK':
      return buildVehicle('HTNK', htnkBody(), { model: htnkTurret(), pivot: [0, -0.5, 8] });
    case 'HARV':
      return buildVehicle('HARV', harvBody(), { model: harvTurret(), pivot: [0, 6, 8.5] });
    case 'SMCV':
      return buildVehicle('SMCV', smcvBody());
    case 'E2':
      return buildInfantry('E2');
    default:
      return undefined;
  }
}
