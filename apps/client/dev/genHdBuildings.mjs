// HD building-art generator for the Vanguard sandbox (DEV/BUILD TOOL — never bundled).
//
// Calls the OpenAI Images API (model gpt-image-1) to generate MODERN HIGH-RES
// building sprites that replace the 2001 SHP art for the 8 Soviet-slice structures.
// Each building is rendered in the classic RA2 dimetric (2:1) south-east camera
// angle so the AI art drops onto the same iso footprint the retail SHP occupied.
//
// The GENERATED PNGs are ORIGINAL AI art and ARE committed under
// apps/client/public/hd/buildings/. This SCRIPT reads the OpenAI key from
// apps/client/.env.local at runtime (never hard-coded, printed, or committed —
// the file is gitignored). Run it yourself:
//
//   node apps/client/dev/genHdBuildings.mjs [type]        # generate candidates
//   node apps/client/dev/genHdBuildings.mjs --pick <TYPE> <N>   # promote a winner
//   node apps/client/dev/genHdBuildings.mjs --finalize    # trim winners + write manifest
//
// where [type] is one of the slice building ids (NACNST, NAPOWR, …) or 'all'
// (default). Each building gets `--candidates` candidates saved as
// <TYPE>.candN.png; curate by eye (view each with the Read tool) and promote the
// best with --pick. --finalize then trims transparent margins off every promoted
// <TYPE>.png IN PLACE and (re)writes manifest.json with trimmed dims + anchor hints.
//
// NOTE: .mjs (outside the TS build) like genChrome.mjs / selftest.mjs — no repo
// imports beyond node builtins. The PNG trim uses node:zlib to decode the IDAT.

import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync, deflateSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLIENT_DIR = join(__dirname, '..');
const OUT_DIR = join(CLIENT_DIR, 'public', 'hd', 'buildings');
const MANIFEST = join(OUT_DIR, 'manifest.json');
const ENV_FILE = join(CLIENT_DIR, '.env.local');

/** Parse KEY=VALUE lines from .env.local (minimal; no external dep). */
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
//
// A shared template locks the projection + material identity; per-building
// DESCRIPTION captures the RA2 structure WITHOUT any trademark name.

const PROMPT_PREFIX =
  'isometric video-game building sprite, dimetric 2:1 projection viewed from the ' +
  'classic RTS south-east camera angle (like Red Alert 2), ';
const PROMPT_SUFFIX =
  ', soviet brutalist military sci-fi style, weathered concrete and riveted steel ' +
  'with crimson red accent panels, dramatic top-left sunlight, crisp painterly detail, ' +
  'single building only, centered, fully transparent background, no ground shadow ' +
  'baked in, no text, no watermark';

/**
 * The 8 Soviet-slice structures. `fw`/`fh` are the foundation in CELLS (verified
 * against @vanguard/game rules / integration tests where available; NAHAND +
 * NARADR use the retail 3x3 footprint). `desc` is the trademark-free RA2 identity.
 */
const BUILDINGS = [
  { type: 'NACNST', fw: 4, fh: 4, desc: 'massive construction yard with a domed command tower, crane arms and vehicle bay' },
  { type: 'NAPOWR', fw: 3, fh: 2, desc: 'compact power plant with a large glowing blue-white tesla orb between twin smokestacks' },
  { type: 'NAHAND', fw: 3, fh: 3, desc: 'infantry barracks bunker with a heroic soldier statue on a pedestal' },
  { type: 'NAREFN', fw: 4, fh: 3, desc: 'ore refinery with smelter chimneys and an unloading dock bay' },
  { type: 'NARADR', fw: 3, fh: 3, desc: 'radar station with a large red dish' },
  { type: 'NAWEAP', fw: 3, fh: 5, desc: 'tank factory with glass roof assembly hall and gantry doors' },
  { type: 'NALASR', fw: 1, fh: 1, desc: 'small automated sentry gun turret emplacement' },
  // Optional generic damaged/rubble sprite, foundation-agnostic (2x2 default).
  { type: 'RUBBLE', fw: 2, fh: 2, desc: 'pile of scorched broken concrete rubble and twisted steel debris from a destroyed building' },
];

/** Look up a building spec by type id (case-insensitive). */
function specFor(type) {
  return BUILDINGS.find((b) => b.type === type.toUpperCase());
}

/** Full prompt for one building. */
function promptFor(spec) {
  return PROMPT_PREFIX + spec.desc + PROMPT_SUFFIX;
}

// Wider foundations get the 1536x1024 canvas so the sprite isn't cramped; square-ish
// or small footprints use 1024x1024.
function sizeFor(spec) {
  return spec.fw >= spec.fh + 1 ? '1536x1024' : '1024x1024';
}

// --- OpenAI ------------------------------------------------------------------

/** One image generation request against gpt-image-1. Returns a Buffer (PNG). */
async function generate(prompt, size) {
  const res = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({
      model: 'gpt-image-1',
      prompt,
      size,
      n: 1,
      background: 'transparent',
      quality: 'high',
      output_format: 'png',
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`OpenAI images ${res.status}: ${text.slice(0, 400)}`);
  }
  const json = await res.json();
  const b64 = json?.data?.[0]?.b64_json;
  if (!b64) throw new Error(`OpenAI response missing b64_json: ${JSON.stringify(json).slice(0, 200)}`);
  return Buffer.from(b64, 'base64');
}

/** Generate `attempts` candidates for one building; save each as <TYPE>.candN.png. */
async function generateCandidates(spec, attempts) {
  mkdirSync(OUT_DIR, { recursive: true });
  const prompt = promptFor(spec);
  const size = sizeFor(spec);
  for (let i = 1; i <= attempts; i++) {
    try {
      console.log(`  [${spec.type}] candidate ${i}/${attempts} (${size}) …`);
      const png = await generate(prompt, size);
      const file = join(OUT_DIR, `${spec.type}.cand${i}.png`);
      writeFileSync(file, png);
      console.log(`  [${spec.type}] saved ${file} (${png.length} bytes)`);
    } catch (err) {
      console.error(`  [${spec.type}] candidate ${i} FAILED: ${err.message}`);
    }
  }
}

// --- Minimal PNG decode (RGBA8 only) -----------------------------------------
//
// The OpenAI PNGs are 8-bit RGBA (color type 6). We only need to decode THOSE to
// trim transparent margins + measure alpha coverage, so this decoder handles
// non-interlaced color-type-6 bit-depth-8 with the five standard row filters. It
// reuses node:zlib for IDAT inflate (matching png.ts's encoder, which uses deflate).

function readU32(b, o) { return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0; }

/** Decode an 8-bit RGBA, non-interlaced PNG buffer to { width, height, rgba }. */
export function decodePng(buf) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < 8; i++) if (buf[i] !== sig[i]) throw new Error('not a PNG');
  let width = 0, height = 0, bitDepth = 0, colorType = 0;
  const idat = [];
  let p = 8;
  while (p < buf.length) {
    const len = readU32(buf, p);
    const type = String.fromCharCode(buf[p + 4], buf[p + 5], buf[p + 6], buf[p + 7]);
    const data = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') {
      width = readU32(data, 0);
      height = readU32(data, 4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idat.push(Buffer.from(data));
    } else if (type === 'IEND') {
      break;
    }
    p += 12 + len; // len + type(4) + data + CRC(4)
  }
  if (bitDepth !== 8 || colorType !== 6) {
    throw new Error(`unsupported PNG (bitDepth=${bitDepth}, colorType=${colorType}); need 8-bit RGBA`);
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const rgba = new Uint8Array(width * height * 4);
  let prevRow = new Uint8Array(stride);
  let src = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[src++];
    const row = new Uint8Array(stride);
    for (let x = 0; x < stride; x++) {
      const rawByte = raw[src++];
      const a = x >= 4 ? row[x - 4] : 0;     // left
      const b = prevRow[x];                   // up
      const c = x >= 4 ? prevRow[x - 4] : 0;  // up-left
      let val;
      switch (filter) {
        case 0: val = rawByte; break;
        case 1: val = rawByte + a; break;
        case 2: val = rawByte + b; break;
        case 3: val = rawByte + ((a + b) >> 1); break;
        case 4: val = rawByte + paeth(a, b, c); break;
        default: throw new Error(`bad PNG row filter ${filter}`);
      }
      row[x] = val & 0xff;
    }
    rgba.set(row, y * stride);
    prevRow = row;
  }
  return { width, height, rgba };
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

// --- PNG encode (reuse png.ts's filter-0 layout, but in JS) ------------------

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
function u32(v) { return Buffer.from([(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]); }
function chunk(type, data) {
  const tb = Buffer.from(type, 'ascii');
  const crc = crc32(Buffer.concat([tb, data]));
  return Buffer.concat([u32(data.length), tb, data, u32(crc)]);
}
/** Encode straight RGBA to a PNG buffer (8-bit, color type 6, filter None). */
export function encodePng(rgba, width, height) {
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

// --- Trim + measure ----------------------------------------------------------

/**
 * Trim fully-transparent margins off an RGBA image. Returns the trimmed image plus
 * the bounding box within the original and the alpha-coverage fraction. `alphaMin`
 * treats near-transparent pixels (JPEG-ish fringing) as empty for the bbox scan.
 */
export function trimTransparent(rgba, width, height, alphaMin = 8) {
  let minX = width, minY = height, maxX = -1, maxY = -1;
  let opaque = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = rgba[(y * width + x) * 4 + 3];
      if (a > alphaMin) {
        opaque++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) {
    // Fully transparent — return a 1x1 empty image so callers don't crash.
    return { rgba: new Uint8Array(4), width: 1, height: 1, bbox: { x: 0, y: 0, w: 1, h: 1 }, coverage: 0 };
  }
  const tw = maxX - minX + 1;
  const th = maxY - minY + 1;
  const out = new Uint8Array(tw * th * 4);
  for (let y = 0; y < th; y++) {
    const srcRow = ((minY + y) * width + minX) * 4;
    out.set(rgba.subarray(srcRow, srcRow + tw * 4), y * tw * 4);
  }
  return {
    rgba: out,
    width: tw,
    height: th,
    bbox: { x: minX, y: minY, w: tw, h: th },
    coverage: opaque / (width * height),
  };
}

// --- Manifest ----------------------------------------------------------------

/**
 * Build the manifest entry for one promoted building: decode <TYPE>.png, trim it
 * IN PLACE, and record trimmed dims + foundation + anchor hints. The anchor hint
 * is `bottomCenter`: HD building art is drawn with its bounding-box bottom-center
 * on the foundation's front-center cell (matching the SHP anchor convention).
 */
function finalizeOne(spec) {
  const file = join(OUT_DIR, `${spec.type}.png`);
  if (!existsSync(file)) return undefined;
  const png = decodePng(readFileSync(file));
  const trimmed = trimTransparent(png.rgba, png.width, png.height);
  // Verify alpha coverage is sane (10%-70% of the ORIGINAL canvas is real art).
  const covPct = (trimmed.coverage * 100).toFixed(1);
  if (trimmed.coverage < 0.10 || trimmed.coverage > 0.70) {
    console.warn(`  [${spec.type}] WARNING alpha coverage ${covPct}% outside 10-70% — check the art`);
  } else {
    console.log(`  [${spec.type}] alpha coverage ${covPct}% (ok)`);
  }
  // Re-encode the trimmed image in place so the served PNG has no dead margins.
  writeFileSync(file, encodePng(trimmed.rgba, trimmed.width, trimmed.height));
  console.log(`  [${spec.type}] trimmed ${png.width}x${png.height} -> ${trimmed.width}x${trimmed.height}`);
  return {
    file: `${spec.type}.png`,
    foundationW: spec.fw,
    foundationH: spec.fh,
    trimmedW: trimmed.width,
    trimmedH: trimmed.height,
    // Anchor: the bounding-box bottom-center lands on the foundation front-center.
    anchor: 'bottomCenter',
  };
}

/** Decode + trim every promoted <TYPE>.png and (re)write manifest.json. */
function finalize(which) {
  const manifest = {};
  for (const spec of which) {
    const entry = finalizeOne(spec);
    if (entry) manifest[spec.type] = entry;
    else console.log(`  [${spec.type}] no promoted PNG yet (skip)`);
  }
  writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Wrote ${MANIFEST} with ${Object.keys(manifest).length} building(s).`);
  // RETAIL ANCHOR BAKE: HD art is box-centered but retail SHP frame0 sits off-center in its box, so
  // the two land several px apart without a correction. patchHdAnchors.ts reads each building's retail
  // SHP metadata (needs RA2_DIR + the repo's SHP parser, so it is a .ts tool run under vite-node) and
  // patches retailOffsetXFrac/YFrac into every entry — the fields hdBuildings.ts bakes into the HD
  // frame. Auto-invoke it here so a regenerated manifest keeps the anchors correct. Skipped (with a
  // hint) when RA2_DIR is unset — the base manifest is still valid, just box-centered.
  patchAnchors();
}

/**
 * Bake retail draw-anchor fractions into the freshly-written manifest by running the
 * patchHdAnchors.ts tool under vite-node (it imports the repo's SHP parser + AssetSource,
 * which this .mjs cannot). No-op with a hint when RA2_DIR is unset. Never throws — a
 * missing install leaves the manifest box-centered (still valid), it just isn't retail-aligned.
 */
function patchAnchors() {
  if (!env.RA2_DIR) {
    console.log('  (RA2_DIR unset — skipping retail anchor bake; manifest is box-centered. Set RA2_DIR and rerun --finalize, or run patchHdAnchors.ts, to align to retail.)');
    return;
  }
  const script = join(__dirname, 'patchHdAnchors.ts');
  const bin = join(CLIENT_DIR, '..', '..', 'node_modules', '.bin', 'vite-node');
  const runner = existsSync(bin) ? bin : 'npx';
  const args = runner === 'npx' ? ['vite-node', script] : [script];
  const r = spawnSync(runner, args, { stdio: 'inherit', env: process.env });
  if (r.status !== 0) console.warn(`  WARNING: patchHdAnchors exited ${r.status} — manifest left box-centered.`);
}

// --- CLI ---------------------------------------------------------------------

async function main() {
  const arg = (process.argv[2] ?? 'all').toLowerCase();
  const candidates = Number(env.HD_CANDIDATES ?? 2);

  if (arg === '--pick') {
    const name = (process.argv[3] ?? '').toUpperCase();
    const idx = process.argv[4];
    if (!name || !idx) { console.error('usage: --pick <TYPE> <candIndex>'); process.exit(1); }
    const from = join(OUT_DIR, `${name}.cand${idx}.png`);
    const to = join(OUT_DIR, `${name}.png`);
    if (!existsSync(from)) { console.error(`no such candidate: ${from}`); process.exit(1); }
    copyFileSync(from, to);
    console.log(`promoted ${from} -> ${to}`);
    return;
  }

  if (arg === '--finalize') {
    finalize(BUILDINGS);
    return;
  }

  if (!KEY) {
    console.error(`No OPENAI_API_KEY found (looked in ${ENV_FILE} and process.env).`);
    process.exit(1);
  }

  const which = arg === 'all' ? BUILDINGS : [specFor(arg)].filter(Boolean);
  if (which.length === 0) {
    console.error(`unknown building '${arg}' (${BUILDINGS.map((b) => b.type).join('|')}|all)`);
    process.exit(1);
  }
  for (const spec of which) {
    console.log(`Generating '${spec.type}' (foundation ${spec.fw}x${spec.fh}) …`);
    await generateCandidates(spec, candidates);
  }
  console.log('Done. View each .candN.png, promote the best with: --pick <TYPE> <N>, then --finalize.');
}

// Only run the CLI when invoked directly (tests import the pure helpers).
if (process.argv[1] && process.argv[1].endsWith('genHdBuildings.mjs')) {
  main().catch((err) => { console.error(`genHdBuildings ERROR: ${err.message}`); process.exit(2); });
}
