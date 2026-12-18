// ROUND-5 free-mode QA fix: PROP GROUNDING (DEV/BUILD TOOL — never bundled).
//
// PROBLEM (proven in round-4/5 hunt): the HD neutral-map trees + rocks under
// apps/client/public/hd/props/ carry a baked bright-tan SAND GROUND-DISC at their
// base. On temperate roughgrass it blends, but on urban PAVEMENT and grey ground it
// reads as a sand patch stuck under the tree. Grounding across the prop set is
// inconsistent: lamps/signs/traffic-lights already have small dark drop-shadows,
// trees have tan discs, rocks have discs too. The fix makes grounding UNIFORM: no
// prop shows a sand patch; every tree + rock grounds with ONE consistent soft dark
// contact shadow (the same decal lamps/signs already approximate).
//
// PURE IMAGE PROCESSING — NO OpenAI, NO regeneration. Deterministic + idempotent:
//   1. DISC REMOVAL. In the base band (lowest BAND_FRAC of the trimmed sprite), make
//      bright-tan (sand/beige: R>G>B, bright, low-mid saturation) pixels transparent
//      when they lie OUTSIDE a protected TRUNK COLUMN centred on the trunk. Green
//      foliage + brown trunks/roots are non-tan and never touched; the column keeps
//      pale birch/poplar trunks intact. The new alpha edge is 1px feathered.
//   2. CONTACT SHADOW. Composite ONE soft dark elliptical contact shadow UNDER every
//      tree + rock (behind existing pixels), anchored at the sprite base, width ~60%
//      of the sprite, height ~w/4, ~35% core alpha with a smooth radial falloff.
//      Lamps/signs/poles/traffic already ground with dark shadows and are SKIPPED so
//      we don't double up. Rocks (HDSTN01) + all trees get the shadow.
//
// The committed PNG canvas dims are UNCHANGED (the shadow sits inside the existing
// bottom margin), so the manifest width/height stay valid and prop anchoring (which
// derives from spriteWidth/Height + the alpha bbox in hdProps.ts / props.ts) is
// preserved: disc removal never raises the bbox top, and the shadow keeps the bbox
// bottom at the original base row, so trees do not shift on the cell.
//
//   node apps/client/dev/fixPropGrounding.mjs            # fix committed props in place
//   node apps/client/dev/fixPropGrounding.mjs --dir DIR  # fix a copy under DIR (tuning)
//   node apps/client/dev/fixPropGrounding.mjs --check    # measure only, write nothing
//
// Reuses the self-contained PNG codec from genProps.mjs (a .mjs can't import the TS
// helpers); the classifier + geometry are the only new logic and are unit-locked in
// hdFreeAssets.test.ts (bottom-band disc ratio + contact-shadow presence).

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, encodePng } from './genProps.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLIENT_DIR = join(__dirname, '..');
const DEFAULT_DIR = join(CLIENT_DIR, 'public', 'hd', 'props');

// ---------------------------------------------------------------------------
// Affected prop set + per-image tuning. Every entry is a TREE or ROCK that grounds
// on a sand disc; lamps/signs/poles/traffic are intentionally ABSENT (they already
// carry acceptable dark drop-shadows — see finding). `disc` toggles disc removal
// (false for pale-trunk trees with no real disc wings, e.g. birches — they get only
// the contact shadow). Params override the generic defaults when the generic classifier
// would bite a trunk or miss a tall disc. All values verified visually before commit.
// ---------------------------------------------------------------------------
const DEFAULTS = { bandFrac: 0.30, shadow: true, disc: true };

const AFFECTED = {
  // Wide-disc trees with NON-tan (brown/dark) trunks + tiberium trees + the rock
  // cluster: the whole sand disc is removed ('all' mode) — the trunk is not bright tan
  // so it survives untouched, and a fringe pass clears the disc's soft AA rim. The poplar
  // (TREE12) and pale multi-trunk (TREE15) also belong here: their trunks read BROWN, so
  // 'all' removal keeps them (verified) while stripping the bright sand mound.
  TREE03: {}, TREE04: {}, TREE05: {}, TREE06: {}, TREE07: {}, TREE08: {},
  TREE09: {}, TREE10: {}, TREE11: {}, TREE12: {}, TREE13: {}, TREE14: {},
  TREE15: {}, TREE16: {}, TREE17: {}, TREE18: {}, TREE19: {}, TREE20: {},
  TREE28: {},
  TIBTRE01: {}, TIBTRE02: {}, TIBTRE03: {},
  HDSTN01: { bandFrac: 0.34 },
  // BIRCHES ONLY (TREE01/02): their trunk is a pale WHITE-tan that the sand classifier
  // cannot separate from the disc, so 'all' removal eats the trunk base (verified). Keep a
  // TIGHT protected column (discCol px half-width) centred on the trunk — it strips the
  // small disc/wings and leaves a thin trunk strip. Their retained base tan keeps them
  // above the <10% disc lock, so they are locked on shadow-presence instead.
  TREE01: { discCol: 5 }, TREE02: { discCol: 5 },
};

// ---------------------------------------------------------------------------
// Pure classifier + geometry (exported for the unit lock).
// ---------------------------------------------------------------------------

/** Bright warm sand/beige: opaque, red-dominant (R>G>=B), bright, low-mid saturation. */
export function isSandTan(r, g, b, a) {
  if (a < 128) return false;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const lum = (r + g + b) / 3;
  const sat = mx === 0 ? 0 : (mx - mn) / mx;
  return r > g && g >= b && lum > 120 && r > 140 && sat < 0.55 && (r - b) > 12;
}

/** Tight alpha bbox (alpha >= 8), matching hdBuildings.alphaBboxTrim / props.ts. */
export function bbox(rgba, W, H) {
  let minX = W, minY = H, maxX = -1, maxY = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (rgba[(y * W + x) * 4 + 3] >= 8) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  if (maxX < minX) return { minX: 0, minY: 0, maxX: W - 1, maxY: H - 1 };
  return { minX, minY, maxX, maxY };
}

/**
 * The x-centroid of the opaque body just above the base band — the trunk/base centre
 * the contact shadow is anchored to. Deterministic; falls back to the bbox centre when
 * the reference rows are empty (never, for a real prop).
 */
export function baseCenterX(rgba, W, box, bandStartY) {
  const refTop = Math.max(box.minY, bandStartY - Math.round((box.maxY - box.minY + 1) * 0.10));
  let ax = 0, an = 0;
  for (let y = refTop; y <= box.maxY; y++) for (let x = box.minX; x <= box.maxX; x++) {
    if (rgba[(y * W + x) * 4 + 3] >= 128) { ax += x; an++; }
  }
  return an > 0 ? ax / an : (box.minX + box.maxX) / 2;
}

/**
 * The trunk X-centre: the x-centroid of the opaque cross-section in the rows JUST above
 * the base band (where the trunk is isolated from the disc). Used only for the tight
 * protected-column mode on pale/tan-trunk trees. Deterministic.
 */
export function trunkCenterX(rgba, W, box, bandStartY) {
  const bh = box.maxY - box.minY + 1;
  const top = Math.max(box.minY, bandStartY - Math.round(bh * 0.14));
  let ax = 0, an = 0;
  for (let y = top; y < bandStartY; y++) for (let x = box.minX; x <= box.maxX; x++) {
    if (rgba[(y * W + x) * 4 + 3] >= 128) { ax += x; an++; }
  }
  return an > 0 ? ax / an : (box.minX + box.maxX) / 2;
}

/** Loose warm-fringe test for the disc's soft anti-aliased rim (any partial alpha). */
function isSandFringe(r, g, b, a) {
  if (a < 8 || a > 220) return false;         // solid body (a>220) is trunk/foliage, kept
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const lum = (r + g + b) / 3;
  const sat = mx === 0 ? 0 : (mx - mn) / mx;
  return r >= g && g >= b - 4 && lum > 95 && r > 115 && sat < 0.62 && (r - b) > 6;
}

/**
 * Remove the sand disc: transparent-out every bright-tan pixel in the base band (the
 * trunk is non-tan for most trees, so it survives), then a fringe pass clears the disc's
 * soft warm AA rim. For PALE/TAN-TRUNK trees the trunk is itself sand-coloured, so a tight
 * protected column of half-width `params.discCol` px (centred on the trunk) is kept — this
 * strips the wide disc + wings while leaving a thin trunk strip, without the rectangular
 * residue a wide column leaves. Returns { removed, band }. Mutates rgba. Idempotent.
 */
export function removeDisc(rgba, W, H, box, params) {
  const bh = box.maxY - box.minY + 1;
  const bandStartY = box.maxY - Math.round(bh * params.bandFrac) + 1;
  const colHalf = params.discCol;                 // px; undefined -> remove all (no trunk)
  const cx = colHalf != null ? trunkCenterX(rgba, W, box, bandStartY) : 0;
  const kept = (x) => colHalf != null && Math.abs(x - cx) <= colHalf;
  let removed = 0;
  const clear = (i) => { rgba[i] = 0; rgba[i + 1] = 0; rgba[i + 2] = 0; rgba[i + 3] = 0; removed++; };
  for (let y = bandStartY; y <= box.maxY; y++) for (let x = box.minX; x <= box.maxX; x++) {
    if (kept(x)) continue;
    const i = (y * W + x) * 4;
    if (isSandTan(rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3])) clear(i);
  }
  // Fringe cleanup: after the core disc is gone, kill the leftover warm AA halo (partial
  // alpha) in the band — this is the disc's feathered edge, never the solid trunk body.
  for (let y = bandStartY; y <= box.maxY; y++) for (let x = box.minX; x <= box.maxX; x++) {
    if (kept(x)) continue;
    const i = (y * W + x) * 4;
    if (isSandFringe(rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3])) clear(i);
  }
  return { removed, band: [bandStartY, box.maxY] };
}

/** Contact-shadow tuning. Core alpha ~35%; flat centre + soft rim so the ground shadow
 *  reads even where the trunk hides the core. Geometry is a fraction of the sprite width. */
export const SHADOW_ALPHA = 92;   // ~36% black core
const SHADOW_RX = 0.42;           // half-width  as a fraction of the bbox width
const SHADOW_RY = 0.16;           // half-height as a fraction of the bbox width

/**
 * Lay ONE soft dark elliptical contact shadow into the EMPTY ground around the sprite
 * base — i.e. only into fully-transparent pixels (alpha < 8), so it sits BEHIND the tree
 * (foliage/trunk/roots are untouched) exactly like an under-composite, but is written by
 * assignment rather than blending. The ellipse is anchored so its BOTTOM lands on the
 * original base row (box.maxY) and never paints below it, preserving the alpha bbox bottom
 * so prop anchoring does not shift. Alpha uses a flat-core radial ramp (full within the
 * inner ~1/3, linear fade to the rim). IDEMPOTENT: a re-run assigns the identical black +
 * alpha to the identical pixels (empty ones stay empty, shadowed ones are re-set to the
 * same value or skipped once opaque), so the PNG is byte-stable. Mutates rgba.
 */
export function addContactShadow(rgba, W, H, box, cx) {
  const sw = box.maxX - box.minX + 1;
  const rx = Math.max(8, sw * SHADOW_RX);
  const ry = Math.max(3, sw * SHADOW_RY);
  const cy = box.maxY - 2;               // bottom of the ellipse lands on/near box.maxY
  let painted = 0;
  const y0 = Math.max(0, Math.floor(cy - ry));
  const x0 = Math.max(0, Math.floor(cx - rx));
  const x1 = Math.min(W - 1, Math.ceil(cx + rx));
  for (let y = y0; y <= box.maxY; y++) for (let x = x0; x <= x1; x++) { // clip at box.maxY
    const i = (y * W + x) * 4;
    if (rgba[i + 3] >= 8) continue;      // base pixel present -> shadow behind it, skip
    const nx = (x - cx) / rx, ny = (y - cy) / ry;
    const d = Math.sqrt(nx * nx + ny * ny);
    if (d >= 1) continue;
    const sa = Math.round(SHADOW_ALPHA * Math.min(1, 1.5 * (1 - d))); // flat core, soft rim
    if (sa < 8) continue;                // sub-8 alpha would re-trigger the pass; skip
    rgba[i] = 0; rgba[i + 1] = 0; rgba[i + 2] = 0; rgba[i + 3] = sa;
    painted++;
  }
  return { painted, cx, cy, rx, ry };
}

/**
 * Count the contact-shadow marker: pure-black (r=g=b=0) partial-alpha pixels in the base
 * band. addContactShadow is the only thing that writes these; original AI art never has a
 * cluster of exact-black soft pixels at the base. A count above the threshold means the
 * prop is already fixed — the idempotency guard for a re-run.
 */
export function countShadowMarker(rgba, W, box) {
  const bandStartY = box.maxY - Math.round((box.maxY - box.minY + 1) * 0.34);
  let n = 0;
  for (let y = bandStartY; y <= box.maxY; y++) for (let x = box.minX; x <= box.maxX; x++) {
    const i = (y * W + x) * 4, a = rgba[i + 3];
    if (a >= 8 && a <= 130 && rgba[i] === 0 && rgba[i + 1] === 0 && rgba[i + 2] === 0) n++;
  }
  return n;
}

/** Fix one prop PNG (mutates + rewrites the file). Returns a report row. Idempotent:
 *  a prop that already carries the contact-shadow marker is left byte-untouched. */
export function fixPropFile(file, type, params) {
  const png = decodePng(readFileSync(file));
  const { width: W, height: H } = png;
  const rgba = png.rgba;
  const box = bbox(rgba, W, H);
  if (params.shadow && countShadowMarker(rgba, W, box) >= 20) {
    return { type, W, H, removed: 0, shadow: 0, skipped: true };
  }
  const bandStartY = box.maxY - Math.round((box.maxY - box.minY + 1) * params.bandFrac) + 1;
  const cx = baseCenterX(rgba, W, box, bandStartY);
  let disc = { removed: 0 };
  if (params.disc) disc = removeDisc(rgba, W, H, box, params);
  const shadow = params.shadow ? addContactShadow(rgba, W, H, box, cx) : { painted: 0 };
  writeFileSync(file, encodePng(rgba, W, H));
  return { type, W, H, removed: disc.removed, shadow: shadow.painted };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------
function main() {
  const args = process.argv.slice(2);
  const dirIdx = args.indexOf('--dir');
  const dir = dirIdx >= 0 ? args[dirIdx + 1] : DEFAULT_DIR;
  const check = args.includes('--check');
  const rows = [];
  for (const [type, over] of Object.entries(AFFECTED)) {
    const params = { ...DEFAULTS, ...over };
    const file = join(dir, `${type}.png`);
    if (!existsSync(file)) { console.warn(`  [${type}] MISSING ${file}`); continue; }
    if (check) {
      const png = decodePng(readFileSync(file));
      const box = bbox(png.rgba, png.width, png.height);
      const bandStartY = box.maxY - Math.round((box.maxY - box.minY + 1) * params.bandFrac) + 1;
      let tan = 0, area = 0;
      for (let y = bandStartY; y <= box.maxY; y++) for (let x = box.minX; x <= box.maxX; x++) {
        const i = (y * png.width + x) * 4; area++;
        if (isSandTan(png.rgba[i], png.rgba[i + 1], png.rgba[i + 2], png.rgba[i + 3])) tan++;
      }
      rows.push(`  [${type}] band-tan ${tan}/${area} = ${(100 * tan / area).toFixed(1)}%`);
    } else {
      const r = fixPropFile(file, type, params);
      rows.push(r.skipped
        ? `  [${type}] ${r.W}x${r.H}  already fixed (skip)`
        : `  [${type}] ${r.W}x${r.H}  disc-removed ${r.removed}px  shadow ${r.shadow}px`);
    }
  }
  console.log(`fixPropGrounding ${check ? '(check)' : ''} dir=${dir}`);
  for (const r of rows) console.log(r);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
