// HD generated-UNIT-SPRITE generator for the Vanguard sandbox (DEV/BUILD TOOL — never bundled).
//
// Calls the OpenAI Images API (gpt-image-1) to generate ORIGINAL AI 8-VIEW TURNAROUND
// SHEETS for the free-mode substitute art of the Soviet-slice units that otherwise fall
// back to the procedural placeholder (proceduralUnits.ts): HTNK (heavy tank), HARV (ore
// miner), SMCV (deploy truck) as vehicles, and E2 (conscript) as infantry. Each sheet is
// ONE image: the SAME unit drawn from N, NE, E, SE, S, SW, W, NW in a 4-column x 2-row
// contact grid (reading order = facing order 0..7), in the established dimetric RTS view,
// transparent background, consistent scale/palette. Turreted vehicles optionally get a
// second turret-only 8-view sheet.
//
//   node apps/client/dev/genUnitSprites.mjs [TYPE|all]         # candidate sheets -> scratch
//   node apps/client/dev/genUnitSprites.mjs --pick <TYPE> <N>  # promote a body sheet winner
//   node apps/client/dev/genUnitSprites.mjs --pick-tur <TYPE> <N>  # promote a turret sheet
//   node apps/client/dev/genUnitSprites.mjs --slice <TYPE>     # slice sheet -> committed strip + manifest
//
// The picked FULL sheet is promoted to the scratch `picked/` dir; --slice reads it, cuts
// the 4x2 grid into 8 cells, alpha-trims + centers each cell into a fixed frameW x frameH
// cell, and writes the NORMALIZED horizontal STRIP that hdUnits.ts consumes to
// apps/client/public/hd/units/<TYPE>.png (+ merges manifest.json). ONLY the small committed
// strip lands in the repo; the 1536x1024 candidate sheets stay in scratch (never committed).
//
// Reads the OpenAI key from apps/client/.env.local at runtime (never printed/committed).

import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync, deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLIENT_DIR = join(__dirname, '..');
const OUT_DIR = join(CLIENT_DIR, 'public', 'hd', 'units');
const MANIFEST = join(OUT_DIR, 'manifest.json');
const ENV_FILE = join(CLIENT_DIR, '.env.local');
const SCRATCH_DIR =
  process.env.FREE_ASSETS_DIR
    ? join(process.env.FREE_ASSETS_DIR, 'units')
    : join(tmpdir(), 'vanguard-free-assets', 'phase4/units');
const PICKED_DIR = join(SCRATCH_DIR, 'picked');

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

// --- Prompt construction ------------------------------------------------------
// A turnaround sheet is HARD for a diffusion model: the coherence gate downstream
// (a human/agent Reading the sheet) rejects any candidate whose 8 views are not clearly
// the SAME unit at a consistent scale, so the prompt leans hard on "same vehicle",
// "identical", "consistent scale", and a clean grid.

const GRID =
  'arranged as a clean 4-column by 2-row contact sheet of eight separate cells, one view per cell, ' +
  'evenly spaced on a fully transparent background, reading order top-left to bottom-right showing the ' +
  'unit rotating clockwise: facing up-north, up-right, right-east, down-right, down-south, down-left, ' +
  'left-west, up-left. ';
const STYLE_VEHICLE =
  'EVERY cell is the exact SAME vehicle, identical model, identical size and scale, identical palette, ' +
  'only the viewing rotation changes. Isometric dimetric 2:1 top-down-ish RTS game view (like Red Alert 2), ' +
  'soviet military style, weathered gunmetal-grey armor with crimson-red accent panels, small crisp game ' +
  'sprite, dramatic top-left light, no ground plane, no shadow, no text, no labels, no numbers, no borders ' +
  'between cells, fully transparent background.';
const STYLE_TURRET =
  'EVERY cell is the exact SAME tank turret with its gun barrel, identical model, identical size and scale, ' +
  'only the viewing rotation changes. Isometric dimetric 2:1 RTS game view, soviet gunmetal-grey with a ' +
  'crimson accent, small crisp game sprite, the barrel pointing along the facing of each cell, dramatic ' +
  'top-left light, no hull, no ground, no shadow, no text, no labels, no borders, fully transparent background.';
const STYLE_INFANTRY =
  'EVERY cell is the exact SAME single foot-soldier, identical figure, identical size and scale, standing ' +
  'at attention shouldering a rifle, only the viewing rotation changes. Isometric dimetric RTS game view ' +
  '(like Red Alert 2), a lone conscript in a heavy brown greatcoat and steel helmet, small crisp game ' +
  'sprite, dramatic top-left light, no ground, no shadow, no text, no labels, no borders, transparent background.';

/**
 * The four slice units. `kind` selects the prompt + slice geometry. `frameW/H` is the
 * committed strip cell size (on-screen px, matched to the procedural footprint so the HD
 * art drops in at the same scale). Turreted vehicles carry a `turret` sub-spec.
 */
const UNITS = [
  {
    type: 'HTNK', kind: 'vehicle', frameW: 48, frameH: 48,
    subject: 'a heavy tracked main battle tank with thick sloped armor and a long forward main cannon',
    turret: { frameW: 32, frameH: 32, pivot: [0, 0, 6], subject: 'a heavy tank turret with a single long main gun barrel' },
  },
  {
    type: 'HARV', kind: 'vehicle', frameW: 48, frameH: 48,
    subject: 'a bulky armored ore-mining crawler on treads with a toothed front scoop and a bin hopper',
    turret: { frameW: 32, frameH: 32, pivot: [0, 0, 6], subject: 'a small ore-harvester dumping arm turret' },
  },
  {
    type: 'SMCV', kind: 'vehicle', frameW: 48, frameH: 48,
    subject: 'a boxy mobile construction vehicle on heavy treads with a folded crane arm and deploy panels',
  },
  {
    type: 'E2', kind: 'infantry', frameW: 24, frameH: 36,
    subject: 'a lone foot-soldier conscript in a heavy brown greatcoat and steel helmet shouldering a battle rifle',
  },
];

function specFor(type) { return UNITS.find((u) => u.type === type.toUpperCase()); }

function bodyPrompt(spec) {
  const style = spec.kind === 'infantry' ? STYLE_INFANTRY : STYLE_VEHICLE;
  return `Eight views of ${spec.subject}, ${GRID}${style}`;
}
function turretPrompt(spec) {
  return `Eight views of ${spec.turret.subject}, ${GRID}${STYLE_TURRET}`;
}

// --- OpenAI ------------------------------------------------------------------

/** One image generation against gpt-image-1 at a landscape size (4x2 grid). Returns a PNG Buffer. */
async function generate(prompt) {
  const res = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({
      model: 'gpt-image-1', prompt, size: '1536x1024', n: 1,
      background: 'transparent', quality: env.UNITS_QUALITY ?? 'high', output_format: 'png',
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
  for (let i = 1; i <= attempts; i++) {
    try {
      console.log(`  [${spec.type}] body sheet ${i}/${attempts} …`);
      writeFileSync(join(SCRATCH_DIR, `${spec.type}.cand${i}.png`), await generate(bodyPrompt(spec)));
    } catch (err) { console.error(`  [${spec.type}] body ${i} FAILED: ${err.message}`); }
    if (spec.turret) {
      try {
        console.log(`  [${spec.type}] turret sheet ${i}/${attempts} …`);
        writeFileSync(join(SCRATCH_DIR, `${spec.type}_tur.cand${i}.png`), await generate(turretPrompt(spec)));
      } catch (err) { console.error(`  [${spec.type}] turret ${i} FAILED: ${err.message}`); }
    }
  }
}

// --- PNG decode/encode (8-bit RGBA color-type-6) — shared shape with the other gens -----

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
function pngChunk(type, data) { const tb = Buffer.from(type, 'ascii'); const crc = crc32(Buffer.concat([tb, data])); return Buffer.concat([u32(data.length), tb, data, u32(crc)]); }
function encodePng(rgba, width, height) {
  const stride = width * 4; const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) { raw[y * (stride + 1)] = 0; Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1); }
  const ihdr = Buffer.concat([u32(width), u32(height), Buffer.from([8, 6, 0, 0, 0])]);
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0))]);
}

// --- Slice: sheet -> normalized 8-cell strip ----------------------------------

/** Tight alpha bbox of a sub-rect of an image (source px), threshold 8. */
function bboxIn(img, rx, ry, rw, rh, alphaMin = 8) {
  let minX = rx + rw, minY = ry + rh, maxX = rx - 1, maxY = ry - 1;
  for (let y = ry; y < ry + rh && y < img.height; y++) {
    for (let x = rx; x < rx + rw && x < img.width; x++) {
      if (img.rgba[(y * img.width + x) * 4 + 3] > alphaMin) { if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y; }
    }
  }
  if (maxX < minX || maxY < minY) return undefined;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/** Area-average downscale of an RGBA sub-rect to (dw,dh), alpha-weighted (no dark fringe). */
function downscaleRect(img, box, dw, dh) {
  const out = new Uint8Array(dw * dh * 4);
  for (let dy = 0; dy < dh; dy++) {
    const sy0 = box.y + Math.floor((dy * box.h) / dh), sy1 = box.y + Math.max(Math.floor((dy * box.h) / dh) + 1, Math.floor(((dy + 1) * box.h) / dh));
    for (let dx = 0; dx < dw; dx++) {
      const sx0 = box.x + Math.floor((dx * box.w) / dw), sx1 = box.x + Math.max(Math.floor((dx * box.w) / dw) + 1, Math.floor(((dx + 1) * box.w) / dw));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let sy = sy0; sy < sy1; sy++) for (let sx = sx0; sx < sx1; sx++) { const s = (sy * img.width + sx) * 4, av = img.rgba[s + 3]; r += img.rgba[s] * av; g += img.rgba[s + 1] * av; b += img.rgba[s + 2] * av; a += av; n++; }
      const d = (dy * dw + dx) * 4;
      if (a > 0) { out[d] = Math.round(r / a); out[d + 1] = Math.round(g / a); out[d + 2] = Math.round(b / a); out[d + 3] = Math.round(a / n); }
    }
  }
  return out;
}

/**
 * Slice a 4x2 turnaround sheet into a NORMALIZED horizontal strip of 8 cells, each
 * frameW x frameH with the view alpha-trimmed, uniformly scaled to fit (preserving aspect),
 * and CENTERED (bottom-aligned for infantry so feet sit on the same baseline). Returns the
 * strip RGBA (8*frameW wide, frameH tall).
 */
function sliceSheet(img, frameW, frameH, bottomAlign) {
  const cols = 4, rows = 2;
  const cellW = Math.floor(img.width / cols), cellH = Math.floor(img.height / rows);
  const stripW = 8 * frameW;
  const strip = new Uint8Array(stripW * frameH * 4);
  const padX = frameW * 0.12, padY = frameH * 0.12;
  for (let k = 0; k < 8; k++) {
    const col = k % cols, row = Math.floor(k / cols);
    const box = bboxIn(img, col * cellW, row * cellH, cellW, cellH);
    if (!box) { console.warn(`  cell ${k} is EMPTY (no opaque content)`); continue; }
    const scale = Math.min((frameW - padX) / box.w, (frameH - padY) / box.h, 4);
    const dw = Math.max(1, Math.round(box.w * scale)), dh = Math.max(1, Math.round(box.h * scale));
    const small = downscaleRect(img, box, dw, dh);
    const ox = k * frameW + Math.floor((frameW - dw) / 2);
    const oy = bottomAlign ? (frameH - dh - Math.round(padY / 2)) : Math.floor((frameH - dh) / 2);
    for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
      const s = (y * dw + x) * 4; if (small[s + 3] === 0) continue;
      const ty = oy + y, tx = ox + x; if (ty < 0 || ty >= frameH || tx < 0 || tx >= stripW) continue;
      const d = (ty * stripW + tx) * 4;
      strip[d] = small[s]; strip[d + 1] = small[s + 1]; strip[d + 2] = small[s + 2]; strip[d + 3] = small[s + 3];
    }
  }
  return { rgba: strip, width: stripW, height: frameH };
}

function readManifest() { return existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : {}; }
function writeManifest(m) { writeFileSync(MANIFEST, JSON.stringify(m, null, 2) + '\n'); }

/** Slice a promoted sheet (and its turret sheet if picked) into committed strips + manifest. */
function slice(spec) {
  mkdirSync(OUT_DIR, { recursive: true });
  const sheetFile = join(PICKED_DIR, `${spec.type}.png`);
  if (!existsSync(sheetFile)) { console.error(`  [${spec.type}] no promoted sheet at ${sheetFile} (pick first)`); return; }
  const img = decodePng(readFileSync(sheetFile));
  const bottomAlign = spec.kind === 'infantry';
  const strip = sliceSheet(img, spec.frameW, spec.frameH, bottomAlign);
  writeFileSync(join(OUT_DIR, `${spec.type}.png`), encodePng(strip.rgba, strip.width, strip.height));
  const entry = { file: `${spec.type}.png`, kind: spec.kind, facings: 8, frameW: spec.frameW, frameH: spec.frameH };
  const turSheet = join(PICKED_DIR, `${spec.type}_tur.png`);
  if (spec.turret && existsSync(turSheet)) {
    const tImg = decodePng(readFileSync(turSheet));
    const tStrip = sliceSheet(tImg, spec.turret.frameW, spec.turret.frameH, false);
    writeFileSync(join(OUT_DIR, `${spec.type}_tur.png`), encodePng(tStrip.rgba, tStrip.width, tStrip.height));
    entry.turret = { file: `${spec.type}_tur.png`, frameW: spec.turret.frameW, frameH: spec.turret.frameH, pivot: spec.turret.pivot };
  }
  const m = readManifest(); m[spec.type] = entry; writeManifest(m);
  console.log(`  [${spec.type}] sliced -> ${spec.type}.png (${strip.width}x${strip.height})${entry.turret ? ' + turret' : ''}; manifest merged.`);
}

// --- CLI ---------------------------------------------------------------------

function promote(fromName, toName) {
  mkdirSync(PICKED_DIR, { recursive: true });
  const from = join(SCRATCH_DIR, fromName);
  if (!existsSync(from)) { console.error(`no such candidate: ${from}`); process.exit(1); }
  const to = join(PICKED_DIR, toName);
  copyFileSync(from, to);
  console.log(`promoted ${from} -> ${to}`);
}

async function main() {
  const arg = (process.argv[2] ?? 'all').toLowerCase();
  const candidates = Number(env.UNITS_CANDIDATES ?? 3);

  if (arg === '--pick') {
    const name = (process.argv[3] ?? '').toUpperCase(), idx = process.argv[4];
    if (!name || !idx) { console.error('usage: --pick <TYPE> <candIndex>'); process.exit(1); }
    return promote(`${name}.cand${idx}.png`, `${name}.png`);
  }
  if (arg === '--pick-tur') {
    const name = (process.argv[3] ?? '').toUpperCase(), idx = process.argv[4];
    if (!name || !idx) { console.error('usage: --pick-tur <TYPE> <candIndex>'); process.exit(1); }
    return promote(`${name}_tur.cand${idx}.png`, `${name}_tur.png`);
  }
  if (arg === '--slice') {
    const name = (process.argv[3] ?? '').toUpperCase();
    const which = name ? [specFor(name)].filter(Boolean) : UNITS;
    if (which.length === 0) { console.error(`unknown unit '${name}'`); process.exit(1); }
    for (const spec of which) slice(spec);
    return;
  }

  if (!KEY) { console.error(`No OPENAI_API_KEY found (looked in ${ENV_FILE} and process.env).`); process.exit(1); }
  const which = arg === 'all' ? UNITS : [specFor(arg)].filter(Boolean);
  if (which.length === 0) { console.error(`unknown unit '${arg}' (${UNITS.map((u) => u.type).join('|')}|all)`); process.exit(1); }
  for (const spec of which) {
    console.log(`Generating turnaround sheets for '${spec.type}' …`);
    await generateCandidates(spec, candidates);
  }
  console.log(`Done. Candidates in ${SCRATCH_DIR}. Gate + --pick <TYPE> <N> [--pick-tur ...], then --slice <TYPE>.`);
}

if (process.argv[1] && process.argv[1].endsWith('genUnitSprites.mjs')) {
  main().catch((err) => { console.error(`genUnitSprites ERROR: ${err.message}`); process.exit(2); });
}

export { UNITS, sliceSheet, decodePng, encodePng };
