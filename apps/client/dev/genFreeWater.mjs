// Generator for the FREE-MODE WATER terrain family (apps/client/public/hd/ground/water/).
//
// Procedurally synthesizes a seamless deep-water diamond plus an 8-direction SHORE
// transition family (the 4 diamond edges N/E/S/W + the 4 diamond-vertex corners), sliced
// to the same 60x30 iso footprint as the ground diamonds. The free terrain path packs
// these into the free atlas so free maps can carry WATER cells (impassable to ground) with
// a clean sand-meets-water beach ring. Run with:
//
//   node apps/client/dev/genFreeWater.mjs
//
// EVERYTHING IS ORIGINAL + PROGRAMMATIC: the water/sand source textures are built from
// deterministic wrapping sine fields + tiny seeded noise (so they tile seamlessly at the
// per-cell iso lattice, reusing genGround's sliceDiamonds), and each shore diamond is a
// pure alpha COMPOSITE of the water + sand diamonds under an authored directional gradient
// mask. No AI/API, no EA data — re-running reproduces byte-identical PNGs.
//
// OUTPUT (keyed by theater in water.json; consumed by freeContent.ts collectFreeTiles):
//   water/<theater>-water.png       one 60x30 deep-water diamond   (tileNum FREE_WATER_TILE_NUM)
//   water/<theater>-shore-<dir>.png eight 60x30 shore diamonds      (tileNum FREE_SHORE_TILE_BASE+i)
//   water.json                      theater -> { water, shores:[{dir,file}] } in FIXED order

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { sliceDiamonds, inDiamond, TILE_W, TILE_H } from './genGround.mjs';

const CLIENT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const GROUND_DIR = join(CLIENT_DIR, 'public', 'hd', 'ground');
const WATER_DIR = join(GROUND_DIR, 'water');
const WATER_MANIFEST = join(GROUND_DIR, 'water.json');

// ---------------------------------------------------------------------------
// Deterministic hash noise (wraps by construction: keyed on integer lattice).
// ---------------------------------------------------------------------------
function hash2(x, y, seed) {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695040888963407) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h & 0xffff) / 0xffff - 0.5; // [-0.5, 0.5)
}

/**
 * Build a seamless SIZE×SIZE RGBA source texture from a per-pixel color function `f(u,v)`
 * where (u,v) are fractional coords in [0,1). Only wrapping features (integer-period sines,
 * lattice-hash noise) keep it truly seamless for the diamond slicer's wrapped sampling.
 */
function makeSource(size, f) {
  const rgba = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b] = f(x / size, y / size, x, y);
      const d = (y * size + x) * 4;
      rgba[d] = clamp8(r);
      rgba[d + 1] = clamp8(g);
      rgba[d + 2] = clamp8(b);
      rgba[d + 3] = 255;
    }
  }
  return { width: size, height: size, rgba };
}

const clamp8 = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
const TAU = Math.PI * 2;

// Deep blue-green water with a couple of gentle wrapping wave bands + micro-ripple noise.
function waterSource(size) {
  return makeSource(size, (u, v, x, y) => {
    // Two low-frequency wrapping swells at an angle + a finer cross-ripple.
    const w1 = Math.sin(TAU * (2 * u + 1 * v));
    const w2 = Math.sin(TAU * (1 * u - 2 * v) + 1.7);
    const w3 = Math.sin(TAU * (4 * u + 3 * v) + 0.5) * 0.4;
    const swell = (w1 * 0.5 + w2 * 0.35 + w3) * 0.5; // ~[-0.6,0.6]
    const ripple = hash2(x & 63, y & 63, 0x51) * 10;
    // Base deep teal; crest lightens toward a brighter sea-green.
    const t = (swell + 0.6) / 1.2; // 0..1
    const r = 20 + t * 34 + ripple * 0.6;
    const g = 62 + t * 62 + ripple;
    const b = 78 + t * 52 + ripple * 0.8;
    return [r, g, b];
  });
}

// Fine pale beach sand (the shore's land side): tan with faint wrapping ripples + grit.
function sandSource(size) {
  return makeSource(size, (u, v, x, y) => {
    const ripple = Math.sin(TAU * (3 * u + 2 * v)) * 0.5 + Math.sin(TAU * (2 * u - 3 * v) + 0.9) * 0.5;
    const grit = hash2(x & 63, y & 63, 0xa7) * 16;
    const t = (ripple + 1) / 2;
    const r = 196 + t * 14 + grit;
    const g = 178 + t * 14 + grit;
    const b = 138 + t * 10 + grit * 0.8;
    return [r, g, b];
  });
}

// ---------------------------------------------------------------------------
// Slice a source into ONE seamless 60x30 diamond (period-1, variants-1) and return
// it as a flat 60x30 RGBA buffer (alpha 0 outside the diamond mask).
// ---------------------------------------------------------------------------
function diamondOf(src) {
  const strip = sliceDiamonds(src, 1, 1); // width = TILE_W, height = TILE_H
  return strip; // already exactly TILE_W*TILE_H*4 for variants=1
}

// ---------------------------------------------------------------------------
// Shore composites — 8 directions. `dir` names the DIAMOND side/vertex the water is
// on; the gradient vector `g` (in normalized diamond space, ox in [-1,1] across the
// 60px width, oy in [-1,1] across the 30px height) points toward that water side.
// The four EDGE dirs (one orthogonal cell-neighbor is water) have a diagonal g (a full
// diamond edge floods); the four CORNER dirs (only a diagonal cell-neighbor is water)
// have an axis-aligned g (a single diamond vertex floods).
// ---------------------------------------------------------------------------
const SHORE_DIRS = [
  { dir: 'E', g: [1, 1] },
  { dir: 'W', g: [-1, -1] },
  { dir: 'N', g: [1, -1] },
  { dir: 'S', g: [-1, 1] },
  { dir: 'NE', g: [1, 0] },
  { dir: 'SE', g: [0, 1] },
  { dir: 'SW', g: [-1, 0] },
  { dir: 'NW', g: [0, -1] },
];

const smoothstep = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Composite a shore diamond: sand blended into water along `g`, with a foam line. */
function shoreDiamond(sand, water, g) {
  const [gx0, gy0] = g;
  const gl = Math.hypot(gx0, gy0) || 1;
  const gx = gx0 / gl;
  const gy = gy0 / gl;
  const out = new Uint8Array(TILE_W * TILE_H * 4);
  for (let py = 0; py < TILE_H; py++) {
    for (let px = 0; px < TILE_W; px++) {
      const d = (py * TILE_W + px) * 4;
      if (!inDiamond(px, py)) {
        out[d + 3] = 0;
        continue;
      }
      const ox = (px + 0.5 - TILE_W / 2) / (TILE_W / 2);
      const oy = (py + 0.5 - TILE_H / 2) / (TILE_H / 2);
      const t = ox * gx + oy * gy; // projection toward the water side
      // Beach ramp: sand on the inland half, water toward the flooded side.
      const a = smoothstep(0.0, 0.85, t);
      // Foam highlight right at the waterline.
      const foam = Math.max(0, 1 - Math.abs(t - 0.42) / 0.12);
      for (let c = 0; c < 3; c++) {
        const s = sand[d + c];
        const w = water[d + c];
        let v = s * (1 - a) + w * a;
        v += foam * 42; // brighten the surf line
        out[d + c] = clamp8(v);
      }
      out[d + 3] = 255;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Minimal PNG encode (RGBA, 8-bit) — self-contained (same shape as genGround).
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function u32(v) {
  return Buffer.from([(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]);
}
function chunk(type, data) {
  const tb = Buffer.from(type, 'ascii');
  const crc = crc32(Buffer.concat([tb, data]));
  return Buffer.concat([u32(data.length), tb, data, u32(crc)]);
}
function encodePng(rgba, width, height) {
  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.concat([u32(width), u32(height), Buffer.from([8, 6, 0, 0, 0])]);
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// ---------------------------------------------------------------------------
// Emit: per theater, write the water diamond + 8 shore diamonds + water.json.
// ---------------------------------------------------------------------------
const THEATERS = ['temperate', 'urban'];

mkdirSync(WATER_DIR, { recursive: true });
const manifest = existsSync(WATER_MANIFEST) ? JSON.parse(readFileSync(WATER_MANIFEST, 'utf8')) : {};

for (const theater of THEATERS) {
  const water = diamondOf(waterSource(96));
  const sand = diamondOf(sandSource(96));

  const waterFile = `water/${theater}-water.png`;
  writeFileSync(join(GROUND_DIR, waterFile), encodePng(water, TILE_W, TILE_H));

  const shores = [];
  for (const { dir, g } of SHORE_DIRS) {
    const sd = shoreDiamond(sand, water, g);
    const file = `water/${theater}-shore-${dir}.png`;
    writeFileSync(join(GROUND_DIR, file), encodePng(sd, TILE_W, TILE_H));
    shores.push({ dir, file, tileW: TILE_W, tileH: TILE_H });
  }

  manifest[theater] = { water: { file: waterFile, tileW: TILE_W, tileH: TILE_H }, shores };
}

writeFileSync(WATER_MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
console.log(`wrote water + ${SHORE_DIRS.length} shore diamond(s) for ${THEATERS.length} theater(s) -> ${WATER_MANIFEST}`);
