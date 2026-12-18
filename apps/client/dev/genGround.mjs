// HD GROUND-TEXTURE generator for the Vanguard sandbox (DEV/BUILD TOOL — never bundled).
//
// Calls the OpenAI Images API (gpt-image-1) to generate ORIGINAL AI SEAMLESS ground
// textures (temperate dry earth, urban pavement) and slices each into the 16 clear
// diamond SUB-TILES the terrain atlas packs for the flat-clear tile family. This is
// the FLAT-CLEAR-ONLY slice: cliffs/slopes/shores stay retail. The terrain route
// consults these committed sub-tiles ONLY on the FREE-mode path, so classic rendering
// is unchanged.
//
// SEAMLESS SLICE MATH
// -------------------
// The map substitutes a clear cell (x,y) with sub-tile s = (x&3) + ((y&3)<<2) — a 4x4
// repeating pattern (see serialize.ts). Sub-tile s therefore lives at iso cell
// (col = s&3, row = (s>>2)&3) within a repeating 4x4 block. RA2 clear diamonds are
// 60x30. To make the 16 diamonds tile SEAMLESSLY, each diamond pixel's screen position
// is mapped onto the iso repeat LATTICE (e1 = +4 cells in x = (120,60) screen px,
// e2 = +4 cells in y = (-120,60)); the fractional lattice coords index a wrapped
// (seamless) sample of the source texture. Because the source wraps and the lattice
// matches the 4-cell period, adjacent cells' diamonds line up with no visible seam.
//
// Finals committed under apps/client/public/hd/ground/<theater>.png (a 16-wide strip of
// 60x30 masked diamonds) + manifest.json. Reads the OpenAI key from apps/client/.env.local
// at runtime (never printed/committed).
//
//   node apps/client/dev/genGround.mjs [theater|all]        # candidates -> scratch
//   node apps/client/dev/genGround.mjs --pick <theater> <N> # promote a winner sheet
//   node apps/client/dev/genGround.mjs --finalize           # slice diamonds + manifest

import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync, deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLIENT_DIR = join(__dirname, '..');
const OUT_DIR = join(CLIENT_DIR, 'public', 'hd', 'ground');
const MANIFEST = join(OUT_DIR, 'manifest.json');
const ENV_FILE = join(CLIENT_DIR, '.env.local');
const SCRATCH_DIR =
  process.env.FREE_ASSETS_DIR
    ? join(process.env.FREE_ASSETS_DIR, 'ground')
    : join(tmpdir(), 'vanguard-free-assets', 'ground');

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

/** Base RA2 clear diamond footprint + the 4x4 clear variant pattern. */
const TILE_W = 60;
const TILE_H = 30;
const VARIANTS = 16;

/**
 * Ground families to replace on the FREE-mode path. Two KINDS:
 *
 *   'clear' — the implicit floor, cell-position-substituted with sub-tile
 *     s = (x&3)+((y&3)<<2) (a 4x4 lattice). Sliced into 16 seamless diamonds at that
 *     4-cell period (the phase-1 slice). Committed to manifest.json keyed by `theater`.
 *
 *   'lat' — a flat LAT ("Land Alternative Type") ground family the maps place in BULK by
 *     adjacency, NOT a cell-position lattice (Dustbowl's real floor: clear is ~0% there;
 *     Sand/RoughGrass LAT dominate). Each LAT tile is a flat (height 0, ramp 0), full-
 *     coverage 60x30 diamond, so it is cleanly overwritable — but because placement is
 *     adjacency-driven there is NO deducible per-cell lattice, so distinct per-variant
 *     diamonds could not tile seamlessly. Instead each LAT family is overwritten with a
 *     SINGLE period-1-seamless diamond (variants=1) that tiles perfectly with itself over
 *     the whole region (parity with retail's single-tile LAT base; the subtle retail
 *     per-variant edge blending is intentionally dropped for this opt-in preview).
 *     `fileNames` are the TileSet FileName bases the route resolves to global tileNum
 *     ranges at runtime. Committed to families.json keyed by `theater` -> [entries].
 */
const GROUNDS = [
  {
    id: 'temperate', theater: 'temperate', kind: 'clear', variants: VARIANTS, period: 4,
    desc: 'seamless tileable top-down texture of arid sun-baked earth: cracked dry soil in warm tan and ' +
      'ochre browns, scattered small pebbles and gravel, sparse patches of dry olive scrub grass, subtle ' +
      'natural noise, evenly lit, no distinct large features, no shadows',
  },
  {
    id: 'urban', theater: 'urban', kind: 'clear', variants: VARIANTS, period: 4,
    desc: 'seamless tileable top-down texture of weathered urban ground: cracked grey concrete and asphalt ' +
      'pavement with faint hairline cracks, oil stains, grime and scattered grit, subtle expansion-joint lines, ' +
      'evenly lit, no distinct large features, no shadows',
  },
  // --- Phase-2 LAT bulk-ground families (single seamless diamond each) --------
  {
    id: 'temperate-sand', theater: 'temperate', kind: 'lat', material: 'sand', variants: 1, period: 1,
    fileNames: ['green', 'glat'],
    desc: 'seamless tileable top-down texture of fine dry desert sand: soft pale tan and buff granular sand ' +
      'with faint wind ripples and a few tiny scattered pebbles, very uniform low-contrast, evenly lit, no ' +
      'distinct large features, no shadows',
  },
  {
    id: 'temperate-roughgrass', theater: 'temperate', kind: 'lat', material: 'roughgrass', variants: 1, period: 1,
    desc: 'seamless tileable top-down texture of dry rough scrubland: patchy sun-bleached olive and khaki grass ' +
      'over cracked tan dirt, sparse dead tufts and small stones, very uniform low-contrast, evenly lit, no ' +
      'distinct large features, no shadows',
    fileNames: ['sandy', 'dlat'],
  },
  {
    id: 'temperate-pavement', theater: 'temperate', kind: 'lat', material: 'pavement', variants: 1, period: 1,
    fileNames: ['plat'],
    desc: 'seamless tileable top-down texture of worn grey concrete paving: flat light-grey concrete with faint ' +
      'hairline cracks and subtle grime, very uniform low-contrast, evenly lit, no distinct large features, no shadows',
  },
  {
    id: 'urban-sand', theater: 'urban', kind: 'lat', material: 'sand', variants: 1, period: 1,
    fileNames: ['green', 'glat'],
    desc: 'seamless tileable top-down texture of dry sandy dirt on an urban lot: pale tan compacted sandy soil ' +
      'with faint grit and a few small pebbles, very uniform low-contrast, evenly lit, no distinct large features, no shadows',
  },
  {
    id: 'urban-pavement', theater: 'urban', kind: 'lat', material: 'pavement', variants: 1, period: 1,
    fileNames: ['plat'],
    desc: 'seamless tileable top-down texture of weathered urban concrete pavement: flat grey concrete with faint ' +
      'expansion-joint hairlines, grime and scattered grit, very uniform low-contrast, evenly lit, no distinct large features, no shadows',
  },
];

function specFor(t) { const k = t.toLowerCase(); return GROUNDS.find((g) => g.id === k); }
function promptFor(spec) {
  return (
    `A ${spec.desc}. The texture MUST tile seamlessly (edges wrap continuously left-to-right and top-to-bottom). ` +
    `Photorealistic game ground texture, flat orthographic top-down view, uniform lighting, high detail. ` +
    `Fills the entire square frame edge to edge. NO text, NO watermark, NO border, NO vignette, NO objects.`
  );
}

// --- OpenAI ------------------------------------------------------------------

async function generate(prompt) {
  const res = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({
      model: 'gpt-image-1', prompt, size: '1024x1024', n: 1,
      quality: env.GROUND_QUALITY ?? 'medium', output_format: 'png',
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
      console.log(`  [${spec.id}] candidate ${i}/${attempts} …`);
      const png = await generate(prompt);
      const file = join(SCRATCH_DIR, `${spec.id}.cand${i}.png`);
      writeFileSync(file, png);
      console.log(`  [${spec.id}] saved ${file} (${png.length} bytes)`);
    } catch (err) {
      console.error(`  [${spec.id}] candidate ${i} FAILED: ${err.message}`);
    }
  }
}

// --- PNG decode/encode (shared shape with genProps.mjs) ----------------------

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
  const raw = inflateSync(Buffer.concat(idat));
  // Support RGB (colorType 2) and RGBA (6); ground textures may come back opaque RGB.
  const channels = colorType === 2 ? 3 : 4;
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) throw new Error(`unsupported PNG (bitDepth=${bitDepth}, colorType=${colorType}); need 8-bit RGB/RGBA`);
  const stride = width * channels; const rgba = new Uint8Array(width * height * 4);
  let prevRow = new Uint8Array(stride); let src = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[src++]; const row = new Uint8Array(stride);
    for (let x = 0; x < stride; x++) {
      const rawByte = raw[src++]; const a = x >= channels ? row[x - channels] : 0; const b = prevRow[x]; const c = x >= channels ? prevRow[x - channels] : 0; let val;
      switch (filter) { case 0: val = rawByte; break; case 1: val = rawByte + a; break; case 2: val = rawByte + b; break; case 3: val = rawByte + ((a + b) >> 1); break; case 4: val = rawByte + paeth(a, b, c); break; default: throw new Error(`bad PNG row filter ${filter}`); }
      row[x] = val & 0xff;
    }
    for (let x = 0; x < width; x++) {
      const s = x * channels, d = (y * width + x) * 4;
      rgba[d] = row[s]; rgba[d + 1] = row[s + 1]; rgba[d + 2] = row[s + 2]; rgba[d + 3] = channels === 4 ? row[s + 3] : 255;
    }
    prevRow = row;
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

// --- Seamless diamond slice --------------------------------------------------

/** True when local diamond pixel (px,py) is inside the 60x30 RA2 iso diamond. */
function inDiamond(px, py) {
  // Diamond centered at (30,15) with half-extents (30,15): |x'|/30 + |y'|/15 <= 1.
  return Math.abs((px + 0.5) - TILE_W / 2) / (TILE_W / 2) + Math.abs((py + 0.5) - TILE_H / 2) / (TILE_H / 2) <= 1.0;
}

/** Bilinear WRAPPED sample of the source texture at continuous (u,v) in [0,1). */
function sampleWrap(src, u, v) {
  const fx = ((u % 1) + 1) % 1 * src.width - 0.5;
  const fy = ((v % 1) + 1) % 1 * src.height - 0.5;
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const tx = fx - x0, ty = fy - y0;
  const px = (x, y) => {
    const xx = ((x % src.width) + src.width) % src.width;
    const yy = ((y % src.height) + src.height) % src.height;
    return (yy * src.width + xx) * 4;
  };
  const a = px(x0, y0), b = px(x0 + 1, y0), c = px(x0, y0 + 1), d = px(x0 + 1, y0 + 1);
  const lerp = (o) => {
    const top = src.rgba[a + o] * (1 - tx) + src.rgba[b + o] * tx;
    const bot = src.rgba[c + o] * (1 - tx) + src.rgba[d + o] * tx;
    return Math.round(top * (1 - ty) + bot * ty);
  };
  return [lerp(0), lerp(1), lerp(2)];
}

/**
 * Slice one seamless source texture into `variants` diamond sub-tiles, packed into a
 * (variants*60)x30 strip. Sub-tile s sits at iso cell (col=s%period, row=(s/period)%period)
 * within a `period`x`period` block; each diamond pixel is mapped onto the iso repeat
 * lattice (period cells per step) and wrapped-sampled from the source, so the diamonds
 * tile seamlessly when placed at their cells.
 *
 *   clear: period=4, variants=16 — the 4x4 cell-position lattice (phase-1 slice).
 *   lat:   period=1, variants=1  — ONE diamond seamless with itself at every iso neighbour
 *          (a single repeated tile, safe for adjacency-placed LAT families).
 */
function sliceDiamonds(src, period = 4, variants = VARIANTS) {
  const strip = new Uint8Array(variants * TILE_W * TILE_H * 4);
  // Iso repeat lattice basis (screen px for +period cells in x / +period cells in y):
  // e1 = (period*30, period*15), e2 = (-period*30, period*15). Solving
  // [sx,sy] = a*e1 + b*e2 gives a = sx/(60p) + sy/(30p), b = -sx/(60p) + sy/(30p).
  const denomX = 60 * period, denomY = 30 * period;
  for (let s = 0; s < variants; s++) {
    const col = s % period, row = Math.floor(s / period) % period;
    // Cell screen origin (top-left of its 60x30 diamond box), block-relative.
    const baseX = (col - row) * (TILE_W / 2);
    const baseY = (col + row) * (TILE_H / 2);
    // Paint row-major into the strip (strip is variants*TILE_W wide, TILE_H tall).
    for (let py = 0; py < TILE_H; py++) {
      for (let px = 0; px < TILE_W; px++) {
        const dstX = s * TILE_W + px;
        const d = (py * variants * TILE_W + dstX) * 4;
        if (!inDiamond(px, py)) { strip[d + 3] = 0; continue; }
        const sx = baseX + px, sy = baseY + py;
        const a = sx / denomX + sy / denomY;
        const b = -sx / denomX + sy / denomY;
        const [r, g, bl] = sampleWrap(src, a, b);
        strip[d] = r; strip[d + 1] = g; strip[d + 2] = bl; strip[d + 3] = 255;
      }
    }
  }
  return strip;
}

// --- Finalize ----------------------------------------------------------------

/** LAT family manifest (Phase-2), kept SEPARATE from the clear manifest.json so the
 *  committed clear entries stay byte-identical. Shape: theater -> [family entry]. */
const FAMILIES_MANIFEST = join(OUT_DIR, 'families.json');

/** Trim+slice one promoted source PNG in place to its diamond strip; return its entry. */
function finalizeOne(spec) {
  const file = join(OUT_DIR, `${spec.id}.png`);
  if (!existsSync(file)) return undefined;
  const src = decodePng(readFileSync(file));
  const variants = spec.variants ?? VARIANTS;
  const strip = sliceDiamonds(src, spec.period ?? 4, variants);
  writeFileSync(file, encodePng(strip, variants * TILE_W, TILE_H));
  console.log(`  [${spec.id}] source ${src.width}x${src.height} -> ${variants} diamond(s) strip ${variants * TILE_W}x${TILE_H}`);
  const entry = { file: `${spec.id}.png`, tileW: TILE_W, tileH: TILE_H, variants };
  if (spec.kind === 'lat') { entry.material = spec.material; entry.fileNames = spec.fileNames; }
  return entry;
}

/**
 * Finalize INCREMENTALLY (mirrors genProps): a clear theater already in manifest.json, or a
 * LAT family already in families.json (by theater+material), is kept byte-identical — only a
 * freshly promoted PNG with no entry yet is sliced + merged. Clear entries land in
 * manifest.json (keyed by theater); LAT families in families.json (theater -> [entries]).
 */
function finalize(which) {
  const clear = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : {};
  const families = existsSync(FAMILIES_MANIFEST) ? JSON.parse(readFileSync(FAMILIES_MANIFEST, 'utf8')) : {};
  let clearNew = 0, latNew = 0;
  for (const spec of which) {
    if (spec.kind === 'lat') {
      const list = (families[spec.theater] ??= []);
      if (list.some((e) => e.material === spec.material)) { console.log(`  [${spec.id}] already finalized (kept)`); continue; }
      const entry = finalizeOne(spec);
      if (entry) { list.push(entry); latNew++; } else console.log(`  [${spec.id}] no promoted PNG yet (skip)`);
    } else {
      if (clear[spec.theater]) { console.log(`  [${spec.id}] already finalized (kept)`); continue; }
      const entry = finalizeOne(spec);
      if (entry) { clear[spec.theater] = entry; clearNew++; } else console.log(`  [${spec.id}] no promoted PNG yet (skip)`);
    }
  }
  if (clearNew > 0) writeFileSync(MANIFEST, JSON.stringify(clear, null, 2) + '\n');
  if (latNew > 0) writeFileSync(FAMILIES_MANIFEST, JSON.stringify(families, null, 2) + '\n');
  console.log(`clear manifest: ${Object.keys(clear).length} theater(s) (+${clearNew}); families: ${Object.values(families).reduce((n, l) => n + l.length, 0)} (+${latNew}).`);
}

// --- CLI ---------------------------------------------------------------------

async function main() {
  const arg = (process.argv[2] ?? 'all').toLowerCase();
  const candidates = Number(env.GROUND_CANDIDATES ?? 3);

  if (arg === '--pick') {
    const name = (process.argv[3] ?? '').toLowerCase();
    const idx = process.argv[4];
    if (!name || !idx) { console.error('usage: --pick <theater> <candIndex>'); process.exit(1); }
    const from = join(SCRATCH_DIR, `${name}.cand${idx}.png`);
    const to = join(OUT_DIR, `${name}.png`);
    if (!existsSync(from)) { console.error(`no such candidate: ${from}`); process.exit(1); }
    mkdirSync(OUT_DIR, { recursive: true });
    copyFileSync(from, to);
    console.log(`promoted ${from} -> ${to}`);
    return;
  }

  if (arg === '--finalize') { finalize(GROUNDS); return; }

  if (!KEY) { console.error(`No OPENAI_API_KEY found (looked in ${ENV_FILE} and process.env).`); process.exit(1); }

  // 'lat' = only the Phase-2 LAT families (never regen the committed clear sheets).
  const which =
    arg === 'all' ? GROUNDS
    : arg === 'lat' ? GROUNDS.filter((g) => g.kind === 'lat')
    : [specFor(arg)].filter(Boolean);
  if (which.length === 0) { console.error(`unknown ground '${arg}' (${GROUNDS.map((g) => g.id).join('|')}|all|lat)`); process.exit(1); }
  for (const spec of which) {
    console.log(`Generating ground '${spec.theater}' …`);
    await generateCandidates(spec, candidates);
  }
  console.log(`Done. Candidates in ${SCRATCH_DIR}. Promote with --pick <theater> <N>, then --finalize.`);
}

if (process.argv[1] && process.argv[1].endsWith('genGround.mjs')) {
  main().catch((err) => { console.error(`genGround ERROR: ${err.message}`); process.exit(2); });
}

export { GROUNDS, sliceDiamonds, inDiamond, TILE_W, TILE_H, VARIANTS };
