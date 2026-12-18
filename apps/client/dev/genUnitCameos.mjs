// HD UNIT-CAMEO generator for the Vanguard sandbox (DEV/BUILD TOOL — never bundled).
//
// Calls the OpenAI Images API (gpt-image-1) to generate ORIGINAL AI portraits for the
// four Soviet-slice UNITS the sidebar shows cameos for — E2 (conscript), HTNK (heavy
// tank), HARV (ore miner), SMCV (construction vehicle). Each portrait is the unit on a
// TRANSPARENT background, in the same crimson-accented Soviet style as the HD building
// art; the finalize step trims + downscales it, and hdCameos.ts composes it onto the
// existing 60x48 dark bevel cameo panel (composeCameo) — exactly how the HD-building
// cameos are built from HD PNGs — so the sidebar icon matches the rest of the art.
//
// Finals committed under apps/client/public/hd/cameos/. Reads the OpenAI key from
// apps/client/.env.local at runtime (never printed/committed).
//
//   node apps/client/dev/genUnitCameos.mjs [TYPE|all]        # candidates -> scratch
//   node apps/client/dev/genUnitCameos.mjs --pick <TYPE> <N> # promote a winner
//   node apps/client/dev/genUnitCameos.mjs --finalize        # trim+downscale + manifest

import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync, deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLIENT_DIR = join(__dirname, '..');
const OUT_DIR = join(CLIENT_DIR, 'public', 'hd', 'cameos');
const MANIFEST = join(OUT_DIR, 'manifest.json');
const ENV_FILE = join(CLIENT_DIR, '.env.local');
const SCRATCH_DIR =
  process.env.FREE_ASSETS_DIR
    ? join(process.env.FREE_ASSETS_DIR, 'cameos')
    : join(tmpdir(), 'vanguard-free-assets', 'cameos');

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

const PROMPT_PREFIX = 'A single video-game UNIT rendered in three-quarter view from a slightly high angle, ';
const PROMPT_SUFFIX =
  ', soviet brutalist military sci-fi style, weathered gunmetal and riveted steel with crimson-red accent ' +
  'panels, dramatic top-left studio lighting, crisp painterly detail, the SINGLE subject centered and filling ' +
  'the frame, fully transparent background, no ground, no cast shadow, no text, no watermark, no border';

/** The four slice units that get a committed cameo. `desc` is trademark-free. */
const UNITS = [
  { type: 'E2', desc: 'a lone foot-soldier conscript in a heavy brown greatcoat and steel helmet, shouldering a battle rifle' },
  { type: 'HTNK', desc: 'a heavy tracked main battle tank with thick sloped armor and a long forward-facing main cannon' },
  { type: 'HARV', desc: 'a bulky armored ore-mining crawler vehicle with a toothed front scoop and a bin hopper on treads' },
  { type: 'SMCV', desc: 'a massive boxy mobile construction vehicle on heavy treads, with a folded crane arm and deploy panels' },
];

function specFor(type) { return UNITS.find((u) => u.type === type.toUpperCase()); }
function promptFor(spec) { return PROMPT_PREFIX + spec.desc + PROMPT_SUFFIX; }

// --- OpenAI ------------------------------------------------------------------

async function generate(prompt) {
  const res = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({
      model: 'gpt-image-1', prompt, size: '1024x1024', n: 1,
      background: 'transparent', quality: env.CAMEOS_QUALITY ?? 'medium', output_format: 'png',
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
      console.log(`  [${spec.type}] candidate ${i}/${attempts} …`);
      const png = await generate(prompt);
      const file = join(SCRATCH_DIR, `${spec.type}.cand${i}.png`);
      writeFileSync(file, png);
      console.log(`  [${spec.type}] saved ${file} (${png.length} bytes)`);
    } catch (err) {
      console.error(`  [${spec.type}] candidate ${i} FAILED: ${err.message}`);
    }
  }
}

// --- PNG decode/encode + trim + downscale (shared shape with genProps.mjs) -----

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

function trimTransparent(rgba, width, height, alphaMin = 8) {
  let minX = width, minY = height, maxX = -1, maxY = -1, opaque = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const a = rgba[(y * width + x) * 4 + 3]; if (a > alphaMin) { opaque++; if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y; } }
  if (maxX < 0) return { rgba: new Uint8Array(4), width: 1, height: 1, coverage: 0 };
  const tw = maxX - minX + 1, th = maxY - minY + 1; const out = new Uint8Array(tw * th * 4);
  for (let y = 0; y < th; y++) { const s = ((minY + y) * width + minX) * 4; out.set(rgba.subarray(s, s + tw * 4), y * tw * 4); }
  return { rgba: out, width: tw, height: th, coverage: opaque / (width * height) };
}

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

/** Longest edge (px) the committed cameo portrait is trimmed+downscaled to. */
const PORTRAIT_MAX = 256;

/** Trim + downscale one promoted portrait in place; return its manifest entry. */
function finalizeOne(spec) {
  const file = join(OUT_DIR, `${spec.type}.png`);
  if (!existsSync(file)) return undefined;
  const png = decodePng(readFileSync(file));
  const t = trimTransparent(png.rgba, png.width, png.height);
  const scale = Math.min(1, PORTRAIT_MAX / Math.max(t.width, t.height));
  const dw = Math.max(1, Math.round(t.width * scale));
  const dh = Math.max(1, Math.round(t.height * scale));
  const small = scale < 1 ? downscale(t.rgba, t.width, t.height, dw, dh) : t.rgba;
  writeFileSync(file, encodePng(small, dw, dh));
  console.log(`  [${spec.type}] trim ${png.width}x${png.height} -> ${t.width}x${t.height}, downscale -> ${dw}x${dh}`);
  return { file: `${spec.type}.png`, width: dw, height: dh };
}

function finalize(which) {
  const manifest = {};
  for (const spec of which) {
    const entry = finalizeOne(spec);
    if (entry) manifest[spec.type] = entry;
    else console.log(`  [${spec.type}] no promoted PNG yet (skip)`);
  }
  writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Wrote ${MANIFEST} with ${Object.keys(manifest).length} cameo(s).`);
}

// --- CLI ---------------------------------------------------------------------

async function main() {
  const arg = (process.argv[2] ?? 'all').toLowerCase();
  const candidates = Number(env.CAMEOS_CANDIDATES ?? 3);

  if (arg === '--pick') {
    const name = (process.argv[3] ?? '').toUpperCase();
    const idx = process.argv[4];
    if (!name || !idx) { console.error('usage: --pick <TYPE> <candIndex>'); process.exit(1); }
    const from = join(SCRATCH_DIR, `${name}.cand${idx}.png`);
    const to = join(OUT_DIR, `${name}.png`);
    if (!existsSync(from)) { console.error(`no such candidate: ${from}`); process.exit(1); }
    mkdirSync(OUT_DIR, { recursive: true });
    copyFileSync(from, to);
    console.log(`promoted ${from} -> ${to}`);
    return;
  }

  if (arg === '--finalize') { finalize(UNITS); return; }

  if (!KEY) { console.error(`No OPENAI_API_KEY found (looked in ${ENV_FILE} and process.env).`); process.exit(1); }

  const which = arg === 'all' ? UNITS : [specFor(arg)].filter(Boolean);
  if (which.length === 0) { console.error(`unknown unit '${arg}' (${UNITS.map((u) => u.type).join('|')}|all)`); process.exit(1); }
  for (const spec of which) {
    console.log(`Generating cameo '${spec.type}' …`);
    await generateCandidates(spec, candidates);
  }
  console.log(`Done. Candidates in ${SCRATCH_DIR}. Promote with --pick <TYPE> <N>, then --finalize.`);
}

if (process.argv[1] && process.argv[1].endsWith('genUnitCameos.mjs')) {
  main().catch((err) => { console.error(`genUnitCameos ERROR: ${err.message}`); process.exit(2); });
}

export { UNITS };
