// HD terrain-PROP generator for the Vanguard sandbox (DEV/BUILD TOOL — never bundled).
//
// Calls the OpenAI Images API (gpt-image-1) to generate ORIGINAL AI single-frame
// sprites for the highest-frequency NEUTRAL map decorations (desert-scrub trees +
// tiberium blossom trees) used on the Dustbowl (temperate) + Arena (urban) maps, so
// the /assets/terrainobj route can serve modern art in place of the 2001 SHP props.
//
// PATTERN MIRRORS genHdBuildings.mjs, with two deliberate differences for props:
//   (1) CANDIDATES are written to a SCRATCH dir (never committed); only the picked
//       final <TYPE>.png + manifest.json land under public/hd/props/.
//   (2) --finalize DOWNSCALES the alpha-trimmed art to a small retail-comparable
//       pixel size. The render props layer (packages/render/src/scene/props.ts) draws
//       the frame at its RAW pixel w/h and does NOT honour a renderScale (unlike the
//       entity/HD-building path), so the committed prop PNG must already be small.
//
// The GENERATED finals are ORIGINAL AI art and ARE committed under
// apps/client/public/hd/props/. This SCRIPT reads the OpenAI key from
// apps/client/.env.local at runtime (never hard-coded, printed, or committed).
//
//   node apps/client/dev/genProps.mjs [TYPE|all]            # candidates -> scratch
//   node apps/client/dev/genProps.mjs --pick <TYPE> <N>     # promote a winner
//   node apps/client/dev/genProps.mjs --finalize            # trim+downscale + manifest
//
// Candidate scratch dir: $FREE_ASSETS_DIR/props (default: the OS temp dir).

import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync, deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLIENT_DIR = join(__dirname, '..');
const OUT_DIR = join(CLIENT_DIR, 'public', 'hd', 'props');
const MANIFEST = join(OUT_DIR, 'manifest.json');
const ENV_FILE = join(CLIENT_DIR, '.env.local');
const SCRATCH_DIR =
  process.env.FREE_ASSETS_DIR
    ? join(process.env.FREE_ASSETS_DIR, 'props')
    : join(tmpdir(), 'vanguard-free-assets', 'props');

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
// Consistent desert-scrub identity across every prop so the set reads as one map's
// dressing; per-type DESC gives each a distinct silhouette (RA2 TREE ids are distinct
// species). NO trademark names.

const PROMPT_PREFIX =
  'A single isometric video-game terrain-decoration sprite, dimetric 2:1 projection viewed ' +
  'from the classic RTS south-east camera angle (like Red Alert 2): ';
// FOLIAGE (tree / rock / tiberium) — the phase-1 desert-scrub identity so the whole
// vegetation set reads as one map's dressing.
const PROMPT_SUFFIX =
  ', arid desert-scrub setting, dusty sage-and-olive foliage, sun-bleached bark, muted earthy palette, ' +
  'dramatic top-left sunlight with a soft warm rim, crisp painterly detail, a SINGLE small object ' +
  'centered in frame, fully transparent background, no ground plane, no cast shadow baked in, ' +
  'no text, no watermark, no border';
// URBAN STREET FURNITURE (sign / pole / lamp / traffic-light / lit-sign) — a distinct
// man-made identity so poles and lamps read as a city street, NOT vegetation. Lit
// fixtures carry a soft self-illuminated glow. NO lettering on signs (keeps them
// trademark-free + legible at prop scale).
const PROMPT_SUFFIX_URBAN =
  ', modern urban street-furniture object, painted metal and weathered concrete, realistic ' +
  'clean materials, a slim vertical fixture standing upright, dramatic top-left sunlight with a ' +
  'soft cool rim, crisp painterly detail, a SINGLE small object centered in frame, fully ' +
  'transparent background, no ground plane, no cast shadow baked in, no lettering, no text, ' +
  'no logo, no watermark, no border';

/**
 * The audited terrainobj union across Dustbowl (temperate) + Arena (urban): 44 distinct
 * types. Phase-1 shipped the top-14 vegetation props; phase-2 completes the catalog with
 * the remaining 30 (more trees + the URBAN street furniture: signs, poles, lamps, traffic
 * lights, a rock). `foundationW/H` is the cell footprint (all 1x1 here). `klass` selects
 * the prompt identity — 'tree'|'rock'|'tiberium' use the desert-scrub suffix, everything
 * else uses the urban street-furniture suffix. `targetPx` optionally overrides the
 * on-screen WIDTH the finalized art is downscaled to (thin poles/lamps want a narrow
 * width; big urban trees want a wider one) — omit to use the 1x1 foundation default
 * (~69px, the phase-1 tree width). `desc` is a distinct, trademark-free identity per id.
 */
const PROPS = [
  // --- Phase-1 vegetation (top-14) ------------------------------------------
  { type: 'TREE28', fw: 1, fh: 1, klass: 'tree', desc: 'a tall slender desert cypress tree with a narrow dark-green conical crown' },
  { type: 'TREE19', fw: 1, fh: 1, klass: 'tree', desc: 'a broad rounded acacia tree with a wide flat-topped dusty-green canopy' },
  { type: 'TREE17', fw: 1, fh: 1, klass: 'tree', desc: 'a gnarled old olive tree with a twisted trunk and silvery-green leaves' },
  { type: 'TREE02', fw: 1, fh: 1, klass: 'tree', desc: 'a small bushy juniper shrub-tree with a dense mound of blue-green needles' },
  { type: 'TREE11', fw: 1, fh: 1, klass: 'tree', desc: 'a windswept lone pine leaning slightly, sparse dark needles on bare branches' },
  { type: 'TREE05', fw: 1, fh: 1, klass: 'tree', desc: 'a stout deciduous oak with a full billowing olive-green canopy' },
  { type: 'TREE10', fw: 1, fh: 1, klass: 'tree', desc: 'a scrubby mesquite tree with a low spreading thorny crown' },
  { type: 'TREE01', fw: 1, fh: 1, klass: 'tree', desc: 'a young birch-like sapling with a slim pale trunk and light airy foliage' },
  { type: 'TREE20', fw: 1, fh: 1, klass: 'tree', desc: 'a dead bare-branched snag tree, weathered grey wood with no leaves' },
  { type: 'TREE12', fw: 1, fh: 1, klass: 'tree', desc: 'a rounded poplar with a compact upright column of trembling green leaves' },
  { type: 'TREE07', fw: 1, fh: 1, klass: 'tree', desc: 'a squat palm-like fan tree with a short trunk and drooping fronds' },
  { type: 'TIBTRE02', fw: 1, fh: 1, klass: 'tiberium', desc: 'a pale flowering blossom tree with faint crystalline pods clustered at its base' },
  { type: 'TREE06', fw: 1, fh: 1, klass: 'tree', desc: 'a thick evergreen fir with layered downward-sloping dark boughs' },
  { type: 'TREE15', fw: 1, fh: 1, klass: 'tree', desc: 'a small clumped copse of two thin saplings sharing one root base' },

  // --- Phase-2 additional trees (desert-scrub, matching the phase-1 set) -----
  { type: 'TREE03', fw: 1, fh: 1, klass: 'tree', targetPx: 74, desc: 'a leafy full-canopy maple tree with a broad rounded crown of dense green foliage' },
  { type: 'TREE04', fw: 1, fh: 1, klass: 'tree', targetPx: 78, desc: 'a tall stately elm with an arching vase-shaped crown of layered dusty-green leaves' },
  { type: 'TREE08', fw: 1, fh: 1, klass: 'tree', targetPx: 74, desc: 'a rounded chestnut tree with a thick dome of dark sage-green summer leaves' },
  { type: 'TREE09', fw: 1, fh: 1, klass: 'tree', targetPx: 76, desc: 'a spreading plane tree with a wide irregular canopy and mottled pale bark' },
  { type: 'TREE13', fw: 1, fh: 1, klass: 'tree', targetPx: 84, desc: 'a very large old oak with a massive billowing multi-lobed olive-green crown' },
  { type: 'TREE14', fw: 1, fh: 1, klass: 'tree', targetPx: 80, desc: 'a broad linden tree with a tall dense heart-shaped leaf canopy' },
  { type: 'TREE16', fw: 1, fh: 1, klass: 'tree', targetPx: 52, desc: 'a small ornamental shrub-tree, a compact tidy ball of dusty-green leaves on a short trunk' },
  { type: 'TREE18', fw: 1, fh: 1, klass: 'tree', targetPx: 48, desc: 'a low bushy hedge-shrub, a rounded clump of dense small sage-green foliage' },
  { type: 'TIBTRE01', fw: 1, fh: 1, klass: 'tiberium', targetPx: 64, desc: 'a pale crystal-blossom tree with faint luminous green mineral pods along its slim limbs' },
  { type: 'TIBTRE03', fw: 1, fh: 1, klass: 'tiberium', targetPx: 60, desc: 'a withered crystal-touched tree, bare pale limbs dusted with faint green mineral crystals' },

  // --- Phase-2 rock ---------------------------------------------------------
  { type: 'HDSTN01', fw: 1, fh: 1, klass: 'rock', targetPx: 54, desc: 'a weathered grey boulder outcrop, a cluster of rounded sun-bleached desert rocks' },

  // --- Phase-2 urban street furniture: poles --------------------------------
  { type: 'POLE01', fw: 1, fh: 1, klass: 'pole', targetPx: 30, desc: 'a tall weathered wooden utility pole with cross-arms and a few sagging power lines' },
  { type: 'POLE02', fw: 1, fh: 1, klass: 'pole', targetPx: 28, desc: 'a tall grey concrete utility pole with ceramic insulators and thin overhead wires' },

  // --- Phase-2 urban street furniture: street lamps -------------------------
  { type: 'LT_EUR01', fw: 1, fh: 1, klass: 'lamp', targetPx: 34, desc: 'an ornate cast-iron European street lamp with a glowing warm lantern head on a fluted black post' },
  { type: 'LT_GEN01', fw: 1, fh: 1, klass: 'lamp', targetPx: 30, desc: 'a modern galvanized cobra-head street lamp glowing warm amber on a tall straight grey pole' },
  { type: 'LT_GEN02', fw: 1, fh: 1, klass: 'lamp', targetPx: 34, desc: 'a twin-headed highway street lamp on a tall pole with two glowing amber lights' },
  { type: 'LT_GEN03', fw: 1, fh: 1, klass: 'lamp', targetPx: 30, desc: 'a short pedestrian street lamp with a frosted glowing white globe on a stout dark post' },
  { type: 'LT_GEN04', fw: 1, fh: 1, klass: 'lamp', targetPx: 32, desc: 'a tall angled boulevard street lamp casting a single bright cool-white light' },

  // --- Phase-2 urban street furniture: traffic lights -----------------------
  { type: 'TRFF01', fw: 1, fh: 1, klass: 'traffic', targetPx: 28, desc: 'an urban traffic signal on a grey pole, a vertical stack of red-amber-green lenses, the red lens lit' },
  { type: 'TRFF02', fw: 1, fh: 1, klass: 'traffic', targetPx: 28, desc: 'an urban traffic signal on a grey pole, a vertical stack of red-amber-green lenses, the green lens lit' },
  { type: 'TRFF03', fw: 1, fh: 1, klass: 'traffic', targetPx: 40, desc: 'a horizontal traffic signal on a short mast arm, three round red-amber-green lenses in a row, the amber lit' },
  { type: 'TRFF04', fw: 1, fh: 1, klass: 'traffic', targetPx: 26, desc: 'a slim pedestrian crossing signal box on a thin pole with a small glowing walk light' },

  // --- Phase-2 urban street furniture: road signs (no lettering) ------------
  { type: 'SIGN01', fw: 1, fh: 1, klass: 'sign', targetPx: 46, desc: 'a rectangular roadside information sign board on two metal posts, a plain reflective blue face' },
  { type: 'SIGN02', fw: 1, fh: 1, klass: 'sign', targetPx: 34, desc: 'a diamond-shaped yellow warning road sign on a single slim metal post' },
  { type: 'SIGN03', fw: 1, fh: 1, klass: 'sign', targetPx: 30, desc: 'a round red-bordered regulatory road sign with a blank white face on a slim pole' },
  { type: 'SIGN04', fw: 1, fh: 1, klass: 'sign', targetPx: 50, desc: 'a wide green rectangular highway direction sign board on twin metal posts' },
  { type: 'SIGN05', fw: 1, fh: 1, klass: 'sign', targetPx: 34, desc: 'a small square white parking sign on a short grey pole' },
  { type: 'SIGN06', fw: 1, fh: 1, klass: 'sign', targetPx: 30, desc: 'a tall narrow blank street-name sign board mounted crosswise on a thin metal post' },

  // --- Phase-2 urban street furniture: illuminated signs --------------------
  { type: 'LT_SGN01', fw: 1, fh: 1, klass: 'litsign', targetPx: 48, desc: 'a small illuminated storefront sign box glowing soft warm white, mounted on a low metal frame' },
  { type: 'LT_SGN03', fw: 1, fh: 1, klass: 'litsign', targetPx: 44, desc: 'a tall backlit advertising sign panel glowing warm, a blank luminous face on a metal support post' },
];

/** RA2 iso diamond half-width in px (mirrors hdBuildings.HALF_TILE_W). */
const HALF_TILE_W = 30;
/**
 * A little on-screen presence gain over the bare footprint so a 1x1 tree canopy isn't
 * cramped to a single diamond width. The DRAWN width (props.ts draws raw px) is
 * targetW; kept small so props stay retail-scale scenery, not billboards.
 */
const PROP_GAIN = 1.15;

/**
 * On-screen (px) target WIDTH the trimmed prop art is downscaled to at finalize. An
 * explicit `spec.targetPx` wins (thin poles/lamps want a narrow width, big urban trees a
 * wider one); otherwise the 1x1 foundation default (~69px, the phase-1 tree width).
 */
function targetWidth(spec) {
  if (typeof spec.targetPx === 'number') return spec.targetPx;
  return Math.round((spec.fw + spec.fh) * HALF_TILE_W * PROP_GAIN);
}

function specFor(type) { return PROPS.find((p) => p.type === type.toUpperCase()); }
/** Foliage (tree/rock/tiberium) uses the desert-scrub suffix; everything else urban. */
function promptFor(spec) {
  const foliage = spec.klass === 'tree' || spec.klass === 'rock' || spec.klass === 'tiberium' || spec.klass === undefined;
  return PROMPT_PREFIX + spec.desc + (foliage ? PROMPT_SUFFIX : PROMPT_SUFFIX_URBAN);
}

// --- OpenAI ------------------------------------------------------------------

/** One image generation against gpt-image-1. Returns a Buffer (PNG). */
async function generate(prompt) {
  const res = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({
      model: 'gpt-image-1',
      prompt,
      size: '1024x1024',
      n: 1,
      background: 'transparent',
      quality: env.PROPS_QUALITY ?? 'medium',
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

// --- PNG decode/encode (8-bit RGBA color-type-6, non-interlaced) -------------
// Copied from genHdBuildings.mjs (a .mjs cannot import the TS helpers).

function readU32(b, o) { return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0; }

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePng(buf) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < 8; i++) if (buf[i] !== sig[i]) throw new Error('not a PNG');
  let width = 0, height = 0, bitDepth = 0, colorType = 0;
  const idat = [];
  let p = 8;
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
  const stride = width * 4;
  const rgba = new Uint8Array(width * height * 4);
  let prevRow = new Uint8Array(stride);
  let src = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[src++];
    const row = new Uint8Array(stride);
    for (let x = 0; x < stride; x++) {
      const rawByte = raw[src++];
      const a = x >= 4 ? row[x - 4] : 0;
      const b = prevRow[x];
      const c = x >= 4 ? prevRow[x - 4] : 0;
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

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(bytes) { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function u32(v) { return Buffer.from([(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]); }
function chunk(type, data) { const tb = Buffer.from(type, 'ascii'); const crc = crc32(Buffer.concat([tb, data])); return Buffer.concat([u32(data.length), tb, data, u32(crc)]); }
function encodePng(rgba, width, height) {
  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) { raw[y * (stride + 1)] = 0; Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1); }
  const ihdr = Buffer.concat([u32(width), u32(height), Buffer.from([8, 6, 0, 0, 0])]);
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// --- Trim + downscale --------------------------------------------------------

/** Trim fully-transparent margins. Returns { rgba,width,height,coverage }. */
function trimTransparent(rgba, width, height, alphaMin = 8) {
  let minX = width, minY = height, maxX = -1, maxY = -1, opaque = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const a = rgba[(y * width + x) * 4 + 3];
    if (a > alphaMin) { opaque++; if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y; }
  }
  if (maxX < 0) return { rgba: new Uint8Array(4), width: 1, height: 1, coverage: 0 };
  const tw = maxX - minX + 1, th = maxY - minY + 1;
  const out = new Uint8Array(tw * th * 4);
  for (let y = 0; y < th; y++) { const s = ((minY + y) * width + minX) * 4; out.set(rgba.subarray(s, s + tw * 4), y * tw * 4); }
  return { rgba: out, width: tw, height: th, coverage: opaque / (width * height) };
}

/**
 * Area-average (box) downscale of an RGBA image to (dw,dh). Averages source pixels
 * covered by each destination pixel, alpha-weighting the colour so transparent
 * fringe doesn't bleed dark halos. Good enough + deterministic for prop-scale art.
 */
function downscale(rgba, sw, sh, dw, dh) {
  const out = new Uint8Array(dw * dh * 4);
  for (let dy = 0; dy < dh; dy++) {
    const sy0 = Math.floor((dy * sh) / dh), sy1 = Math.max(sy0 + 1, Math.floor(((dy + 1) * sh) / dh));
    for (let dx = 0; dx < dw; dx++) {
      const sx0 = Math.floor((dx * sw) / dw), sx1 = Math.max(sx0 + 1, Math.floor(((dx + 1) * sw) / dw));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let sy = sy0; sy < sy1; sy++) for (let sx = sx0; sx < sx1; sx++) {
        const s = (sy * sw + sx) * 4, av = rgba[s + 3];
        r += rgba[s] * av; g += rgba[s + 1] * av; b += rgba[s + 2] * av; a += av; n++;
      }
      const d = (dy * dw + dx) * 4;
      if (a > 0) { out[d] = Math.round(r / a); out[d + 1] = Math.round(g / a); out[d + 2] = Math.round(b / a); out[d + 3] = Math.round(a / n); }
    }
  }
  return out;
}

// --- Finalize ----------------------------------------------------------------

/** Trim + downscale one promoted prop PNG in place; return its manifest entry. */
function finalizeOne(spec) {
  const file = join(OUT_DIR, `${spec.type}.png`);
  if (!existsSync(file)) return undefined;
  const png = decodePng(readFileSync(file));
  const t = trimTransparent(png.rgba, png.width, png.height);
  const targetW = targetWidth(spec);
  const scale = targetW / t.width;
  const dw = Math.max(1, Math.round(t.width * scale));
  const dh = Math.max(1, Math.round(t.height * scale));
  const small = downscale(t.rgba, t.width, t.height, dw, dh);
  writeFileSync(file, encodePng(small, dw, dh));
  const covPct = (t.coverage * 100).toFixed(1);
  console.log(`  [${spec.type}] trim ${png.width}x${png.height} -> ${t.width}x${t.height} (cov ${covPct}%), downscale -> ${dw}x${dh}`);
  return { file: `${spec.type}.png`, foundationW: spec.fw, foundationH: spec.fh, width: dw, height: dh, anchor: 'bottomCenter' };
}

/**
 * Finalize INCREMENTALLY. Any type already present in the committed manifest is assumed
 * already finalized (its small PNG + entry are left byte-identical — critical so re-running
 * finalize after phase-2 never re-downscales the phase-1 finals). Only types with a freshly
 * promoted (full-size) PNG and NO manifest entry yet are trimmed+downscaled and merged in.
 */
function finalize(which) {
  const manifest = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : {};
  const before = Object.keys(manifest).length;
  for (const spec of which) {
    if (manifest[spec.type]) { console.log(`  [${spec.type}] already finalized (kept as-is)`); continue; }
    const entry = finalizeOne(spec);
    if (entry) manifest[spec.type] = entry;
    else console.log(`  [${spec.type}] no promoted PNG yet (skip)`);
  }
  writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Wrote ${MANIFEST}: ${before} kept + ${Object.keys(manifest).length - before} new = ${Object.keys(manifest).length} prop(s).`);
}

// --- CLI ---------------------------------------------------------------------

async function main() {
  const arg = (process.argv[2] ?? 'all').toLowerCase();
  const candidates = Number(env.PROPS_CANDIDATES ?? 3);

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

  if (arg === '--finalize') { finalize(PROPS); return; }

  if (!KEY) { console.error(`No OPENAI_API_KEY found (looked in ${ENV_FILE} and process.env).`); process.exit(1); }

  // 'new' = only types not yet in the committed manifest (phase-2 additions), so a
  // regen never re-hits the API for the already-committed phase-1 finals.
  const committed = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : {};
  const which =
    arg === 'all' ? PROPS
    : arg === 'new' ? PROPS.filter((p) => !committed[p.type])
    : [specFor(arg)].filter(Boolean);
  if (which.length === 0) { console.error(`unknown prop '${arg}' (${PROPS.map((p) => p.type).join('|')}|all|new)`); process.exit(1); }
  for (const spec of which) {
    console.log(`Generating '${spec.type}' (footprint ${spec.fw}x${spec.fh}) …`);
    await generateCandidates(spec, candidates);
  }
  console.log(`Done. Candidates in ${SCRATCH_DIR}. Promote with --pick <TYPE> <N>, then --finalize.`);
}

if (process.argv[1] && process.argv[1].endsWith('genProps.mjs')) {
  main().catch((err) => { console.error(`genProps ERROR: ${err.message}`); process.exit(2); });
}

export { PROPS, targetWidth, decodePng, encodePng, trimTransparent, downscale };
