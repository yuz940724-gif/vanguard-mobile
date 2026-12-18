// HD combat-VFX EFFECT-SHEET generator for the Vanguard sandbox (DEV/BUILD TOOL).
//
// Calls the OpenAI Images API (gpt-image-1) to generate ORIGINAL AI sprite-SHEETS for
// the four Stage-2 combat effects the /assets/sprite/effect route serves — muzzle
// flash (gunfire), bullet puff (piff), medium + large explosions (explomed/explolrg).
// Each effect is ONE contact-sheet image: an N x N grid of animation frames that read
// as a rough progression (loose frame coherence is fine for smoke/fire/muzzle). The
// finalize step DOWNSCALES the sheet to retail-comparable frame size and writes a
// manifest describing the grid; hdEffects.ts slices it into a per-frame atlas the
// existing sprite transport serves.
//
// Frame counts mirror the retail SHPs (flash 4, piff 7, explomed 15, explolrg 21),
// packed into the smallest square grid that holds them (2x2 / 3x3 / 4x4 / 5x5); the
// first `count` cells (row-major) are the anim, the rest are ignored. The render
// EFFECTS layer (packages/render/src/scene/effects.ts) draws each frame at its RAW
// pixel size (times a per-warhead scale), so the committed sheet is finalized small.
//
// Finals committed under apps/client/public/hd/effects/. Reads the OpenAI key from
// apps/client/.env.local at runtime (never printed/committed).
//
//   node apps/client/dev/genEffects.mjs [name|all]         # candidates -> scratch
//   node apps/client/dev/genEffects.mjs --pick <name> <N>  # promote a winner sheet
//   node apps/client/dev/genEffects.mjs --finalize         # downscale + manifest

import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync, deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLIENT_DIR = join(__dirname, '..');
const OUT_DIR = join(CLIENT_DIR, 'public', 'hd', 'effects');
const MANIFEST = join(OUT_DIR, 'manifest.json');
const ENV_FILE = join(CLIENT_DIR, '.env.local');
const SCRATCH_DIR =
  process.env.FREE_ASSETS_DIR
    ? join(process.env.FREE_ASSETS_DIR, 'effects')
    : join(tmpdir(), 'vanguard-free-assets', 'effects');

function loadEnv(file) {
  if (!existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

const env = { ...loadEnv(ENV_FILE), ...process.env };
const KEY = env.OPENAI_API_KEY;

/**
 * The four effects. `name` is the logical key the client + effect route use; `cols`
 * is the square-grid dimension (cols === rows); `count` is the number of anim frames
 * consumed (row-major); `target` is the finalized per-frame pixel size (matched to
 * the retail SHP box so on-screen scale is right). `desc` is the trademark-free
 * contact-sheet prompt body.
 */
const EFFECTS = [
  {
    name: 'flash', cols: 2, count: 4, target: 32,
    desc: 'a bright yellow-white gun MUZZLE FLASH burst — a starburst of fire and sparks that ignites, ' +
      'flares to its brightest, then fades to smoke',
  },
  {
    name: 'piff', cols: 3, count: 7, target: 30,
    desc: 'a small grey bullet-impact PUFF — a tiny dust-and-smoke poof that blooms outward and dissipates',
  },
  {
    name: 'explomed', cols: 4, count: 15, target: 130,
    desc: 'a medium fiery EXPLOSION — an orange-and-yellow fireball erupting from a bright core, billowing ' +
      'into churning smoke and embers, then dissipating into dark smoke',
  },
  {
    name: 'explolrg', cols: 5, count: 21, target: 150,
    desc: 'a large violent EXPLOSION — a huge orange fireball with a white-hot flash core, a rising mushroom ' +
      'of black smoke, flying debris and embers, expanding then collapsing into smoke',
  },
];

function specFor(name) { return EFFECTS.find((e) => e.name === name.toLowerCase()); }

/**
 * Build the contact-sheet prompt. Emphasizes an even labelled grid reading left-to-
 * right, top-to-bottom as time, on a pure transparent background so the slicer gets
 * clean cells. NO trademark/text baked into the art itself.
 */
function promptFor(spec) {
  const grid = `${spec.cols} by ${spec.cols}`;
  return (
    `A sprite-sheet animation contact sheet on a FULLY TRANSPARENT background: a perfectly even ${grid} grid ` +
    `of ${spec.cols * spec.cols} equal square cells, no gridlines, no borders, generous transparent margin inside each cell. ` +
    `Each cell is one sequential frame of ${spec.desc}. The frames read left-to-right, top-to-bottom as the ` +
    `animation advances in time, each frame centered in its own cell, consistent scale between frames. ` +
    `Video-game VFX art, painterly, vivid fire and smoke, crisp against empty transparent space. ` +
    `Absolutely NO text, NO numbers, NO letters, NO grid lines, NO background colour — pure transparent alpha between cells.`
  );
}

// --- OpenAI ------------------------------------------------------------------

async function generate(prompt) {
  const res = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({
      model: 'gpt-image-1', prompt, size: '1024x1024', n: 1,
      background: 'transparent', quality: env.EFFECTS_QUALITY ?? 'medium', output_format: 'png',
    }),
  });
  if (!res.ok) { const t = await res.text().catch(() => res.statusText); throw new Error(`OpenAI images ${res.status}: ${t.slice(0, 400)}`); }
  const json = await res.json();
  const b64 = json?.data?.[0]?.b64_json;
  if (!b64) throw new Error(`OpenAI response missing b64_json: ${JSON.stringify(json).slice(0, 200)}`);
  return Buffer.from(b64, 'base64');
}

async function generateCandidates(spec, attempts) {
  mkdirSync(SCRATCH_DIR, { recursive: true });
  const prompt = promptFor(spec);
  for (let i = 1; i <= attempts; i++) {
    try {
      console.log(`  [${spec.name}] candidate ${i}/${attempts} (${spec.cols}x${spec.cols} grid) …`);
      const png = await generate(prompt);
      const file = join(SCRATCH_DIR, `${spec.name}.cand${i}.png`);
      writeFileSync(file, png);
      console.log(`  [${spec.name}] saved ${file} (${png.length} bytes)`);
    } catch (err) {
      console.error(`  [${spec.name}] candidate ${i} FAILED: ${err.message}`);
    }
  }
}

// --- PNG decode/encode + downscale (shared shape with genProps.mjs) -----------

function readU32(b, o) { return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0; }
function paeth(a, b, c) { const p = a + b - c; const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); if (pa <= pb && pa <= pc) return a; if (pb <= pc) return b; return c; }

function decodePng(buf) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < 8; i++) if (buf[i] !== sig[i]) throw new Error('not a PNG');
  let width = 0, height = 0, bitDepth = 0, colorType = 0; const idat = []; let p = 8;
  while (p < buf.length) {
    const len = readU32(buf, p);
    const type = String.fromCharCode(buf[p + 4], buf[p + 5], buf[p + 6], buf[p + 7]);
    const data = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { width = readU32(data, 0); height = readU32(data, 4); bitDepth = data[8]; colorType = data[9]; }
    else if (type === 'IDAT') idat.push(Buffer.from(data));
    else if (type === 'IEND') break;
    p += 12 + len;
  }
  if (bitDepth !== 8 || colorType !== 6) throw new Error(`unsupported PNG (bitDepth=${bitDepth}, colorType=${colorType}); need 8-bit RGBA`);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4; const rgba = new Uint8Array(width * height * 4);
  let prevRow = new Uint8Array(stride); let src = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[src++]; const row = new Uint8Array(stride);
    for (let x = 0; x < stride; x++) {
      const rawByte = raw[src++]; const a = x >= 4 ? row[x - 4] : 0; const b = prevRow[x]; const c = x >= 4 ? prevRow[x - 4] : 0; let val;
      switch (filter) { case 0: val = rawByte; break; case 1: val = rawByte + a; break; case 2: val = rawByte + b; break; case 3: val = rawByte + ((a + b) >> 1); break; case 4: val = rawByte + paeth(a, b, c); break; default: throw new Error(`bad PNG row filter ${filter}`); }
      row[x] = val & 0xff;
    }
    rgba.set(row, y * stride); prevRow = row;
  }
  return { width, height, rgba };
}

const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(bytes) { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function u32(v) { return Buffer.from([(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]); }
function chunk(type, data) { const tb = Buffer.from(type, 'ascii'); const crc = crc32(Buffer.concat([tb, data])); return Buffer.concat([u32(data.length), tb, data, u32(crc)]); }
function encodePng(rgba, width, height) {
  const stride = width * 4; const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) { raw[y * (stride + 1)] = 0; Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1); }
  const ihdr = Buffer.concat([u32(width), u32(height), Buffer.from([8, 6, 0, 0, 0])]);
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** Area-average (alpha-weighted) downscale of an RGBA image to (dw,dh). */
function downscale(rgba, sw, sh, dw, dh) {
  const out = new Uint8Array(dw * dh * 4);
  for (let dy = 0; dy < dh; dy++) {
    const sy0 = Math.floor((dy * sh) / dh), sy1 = Math.max(sy0 + 1, Math.floor(((dy + 1) * sh) / dh));
    for (let dx = 0; dx < dw; dx++) {
      const sx0 = Math.floor((dx * sw) / dw), sx1 = Math.max(sx0 + 1, Math.floor(((dx + 1) * sw) / dw));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let sy = sy0; sy < sy1; sy++) for (let sx = sx0; sx < sx1; sx++) { const s = (sy * sw + sx) * 4, av = rgba[s + 3]; r += rgba[s] * av; g += rgba[s + 1] * av; b += rgba[s + 2] * av; a += av; n++; }
      const d = (dy * dw + dx) * 4;
      if (a > 0) { out[d] = Math.round(r / a); out[d + 1] = Math.round(g / a); out[d + 2] = Math.round(b / a); out[d + 3] = Math.round(a / n); }
    }
  }
  return out;
}

// --- Finalize ----------------------------------------------------------------

/**
 * Downscale one promoted effect SHEET to (cols*target)x(cols*target) IN PLACE and
 * return its manifest entry. The whole grid is scaled uniformly so every cell stays
 * aligned to a `target`-px square the loader slices row-major.
 */
function finalizeOne(spec) {
  const file = join(OUT_DIR, `${spec.name}.png`);
  if (!existsSync(file)) return undefined;
  const png = decodePng(readFileSync(file));
  const dim = spec.cols * spec.target;
  const small = downscale(png.rgba, png.width, png.height, dim, dim);
  writeFileSync(file, encodePng(small, dim, dim));
  console.log(`  [${spec.name}] sheet ${png.width}x${png.height} -> ${dim}x${dim} (${spec.cols}x${spec.cols} of ${spec.target}px, ${spec.count} frames)`);
  return { file: `${spec.name}.png`, cols: spec.cols, rows: spec.cols, frameCount: spec.count, cellW: spec.target, cellH: spec.target };
}

function finalize(which) {
  const manifest = {};
  for (const spec of which) {
    const entry = finalizeOne(spec);
    if (entry) manifest[spec.name] = entry;
    else console.log(`  [${spec.name}] no promoted PNG yet (skip)`);
  }
  writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Wrote ${MANIFEST} with ${Object.keys(manifest).length} effect(s).`);
}

// --- CLI ---------------------------------------------------------------------

async function main() {
  const arg = (process.argv[2] ?? 'all').toLowerCase();
  const candidates = Number(env.EFFECTS_CANDIDATES ?? 3);

  if (arg === '--pick') {
    const name = (process.argv[3] ?? '').toLowerCase();
    const idx = process.argv[4];
    if (!name || !idx) { console.error('usage: --pick <name> <candIndex>'); process.exit(1); }
    const from = join(SCRATCH_DIR, `${name}.cand${idx}.png`);
    const to = join(OUT_DIR, `${name}.png`);
    if (!existsSync(from)) { console.error(`no such candidate: ${from}`); process.exit(1); }
    mkdirSync(OUT_DIR, { recursive: true });
    copyFileSync(from, to);
    console.log(`promoted ${from} -> ${to}`);
    return;
  }

  if (arg === '--finalize') { finalize(EFFECTS); return; }

  if (!KEY) { console.error(`No OPENAI_API_KEY found (looked in ${ENV_FILE} and process.env).`); process.exit(1); }

  const which = arg === 'all' ? EFFECTS : [specFor(arg)].filter(Boolean);
  if (which.length === 0) { console.error(`unknown effect '${arg}' (${EFFECTS.map((e) => e.name).join('|')}|all)`); process.exit(1); }
  for (const spec of which) {
    console.log(`Generating '${spec.name}' …`);
    await generateCandidates(spec, candidates);
  }
  console.log(`Done. Candidates in ${SCRATCH_DIR}. Promote with --pick <name> <N>, then --finalize.`);
}

if (process.argv[1] && process.argv[1].endsWith('genEffects.mjs')) {
  main().catch((err) => { console.error(`genEffects ERROR: ${err.message}`); process.exit(2); });
}

export { EFFECTS, decodePng, encodePng, downscale };
