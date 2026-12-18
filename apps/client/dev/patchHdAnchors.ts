// HD building ANCHOR PATCHER (DEV/BUILD TOOL — never bundled).
//
// The HD building manifest (apps/client/public/hd/buildings/manifest.json, written by
// genHdBuildings.mjs --finalize) describes each AI-generated building's trimmed dims +
// foundation. HD art is BOX-CENTERED, but a retail SHP frame0 sits OFF-CENTER inside its
// SHP box (Westwood's authored per-frame draw offset), so without a correction the HD art
// plants several px sideways vs where the retail SHP landed (probe-verified on NAWEAP/NAPOWR).
//
// hdBuildings.ts already SUPPORTS a retailOffsetXFrac / retailOffsetYFrac correction
// (hdSpriteFromPng bakes an equivalent pixel offset when those fields are present) and
// exports the exact formula ({@link retailDrawOffsetFrac}). But finalize never WROTE those
// fields, so the correction was inert. This tool fills that gap:
//
//   1. mount the retail install (RA2_DIR) via AssetSource,
//   2. for each HD building in the manifest, resolve its retail SHP (NewTheater + cross-
//      theater fallback, exactly as the sprite route does), read frame0's header + the SHP
//      box (cx/cy),
//   3. compute retailDrawOffsetFrac(frame0.x, frame0.y, frame0.cx, frame0.cy, shp.cx, shp.cy),
//   4. patch retailOffsetXFrac / retailOffsetYFrac into the manifest entry (preserving all
//      other fields) and rewrite manifest.json.
//
// Buildings with no resolvable retail SHP (e.g. RUBBLE — a generic damaged sprite with no
// single retail counterpart) are left box-centered (fields omitted), which hdSpriteFromPng
// treats as offset 0 (unchanged behaviour).
//
// RUN (needs a real install):
//   RA2_DIR=/path/to/ra2 npx vite-node apps/client/dev/patchHdAnchors.ts
//
// This is a .ts tool (unlike genHdBuildings.mjs) because it imports the repo's SHP parser +
// AssetSource + the shared offset formula; run it under vite-node. genHdBuildings.mjs
// --finalize auto-invokes it so future generations get the fields for free.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AssetSource } from './assetSource.js';
import { resolveShpNameWithFallback } from './spriteCatalog.js';
import { retailDrawOffsetFrac, hdBuildingsDir, type HdManifest, type HdManifestEntry } from './hdBuildings.js';

const CLIENT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');

/** One patched entry: the frac fields (or nothing when no retail SHP resolved). */
export interface AnchorPatch {
  readonly retailOffsetXFrac: number;
  readonly retailOffsetYFrac: number;
}

/**
 * Compute the retail draw-offset fraction for one building type from a mounted install.
 * Returns undefined when the building has no resolvable retail SHP (leave it box-centered),
 * or when the SHP has no usable frame0. Pure over its inputs (src + type name); no I/O beyond
 * the AssetSource reads. `theater` defaults to temperate (the manifest art is authored SE-temperate).
 */
export function anchorPatchFor(
  src: AssetSource,
  typeName: string,
  theater = 'temperate',
): AnchorPatch | undefined {
  const image = src.imageStemFor(typeName.toUpperCase());
  const shpName = resolveShpNameWithFallback(
    typeName.toUpperCase(),
    image,
    theater,
    (name) => src.has(name),
  );
  if (!src.has(shpName)) return undefined; // no retail counterpart (e.g. RUBBLE) — box-center
  const shp = src.shp(shpName);
  const f0 = shp.frames[0];
  if (!f0 || shp.cx <= 0) return undefined;
  const frac = retailDrawOffsetFrac(f0.x, f0.y, f0.cx, f0.cy, shp.cx, shp.cy);
  return { retailOffsetXFrac: frac.x, retailOffsetYFrac: frac.y };
}

/**
 * Patch every entry of a loaded manifest with its retail anchor fraction, returning a FRESH
 * manifest object (never mutates the input). Entries with no resolvable retail SHP keep their
 * original fields unchanged (box-centered). Pure over (manifest, src) so it is unit-testable
 * with a fake AssetSource.
 */
export function patchManifestAnchors(manifest: HdManifest, src: AssetSource): {
  patched: HdManifest;
  results: Record<string, AnchorPatch | 'skipped'>;
} {
  const patched: Record<string, HdManifestEntry> = {};
  const results: Record<string, AnchorPatch | 'skipped'> = {};
  for (const [type, entry] of Object.entries(manifest)) {
    const patch = anchorPatchFor(src, type);
    if (patch) {
      patched[type] = { ...entry, retailOffsetXFrac: patch.retailOffsetXFrac, retailOffsetYFrac: patch.retailOffsetYFrac };
      results[type] = patch;
    } else {
      // Strip any stale frac fields so a no-retail entry is unambiguously box-centered.
      const { retailOffsetXFrac: _x, retailOffsetYFrac: _y, ...rest } = entry;
      patched[type] = rest;
      results[type] = 'skipped';
    }
  }
  return { patched, results };
}

/** CLI: read manifest.json, patch anchors from RA2_DIR, rewrite it. */
function main(): void {
  const dir = hdBuildingsDir(CLIENT_DIR);
  const manifestFile = join(dir, 'manifest.json');
  if (!existsSync(manifestFile)) {
    console.error(`No manifest at ${manifestFile} — run genHdBuildings.mjs --finalize first.`);
    process.exit(1);
  }
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as HdManifest;
  const src = AssetSource.open(process.env.RA2_DIR);
  const { patched, results } = patchManifestAnchors(manifest, src);
  for (const [type, r] of Object.entries(results)) {
    if (r === 'skipped') console.log(`  [${type}] no retail SHP — box-centered (skipped)`);
    else console.log(`  [${type}] retailOffsetXFrac=${r.retailOffsetXFrac.toFixed(5)} retailOffsetYFrac=${r.retailOffsetYFrac.toFixed(5)}`);
  }
  writeFileSync(manifestFile, JSON.stringify(patched, null, 2) + '\n');
  console.log(`Patched ${manifestFile} (${Object.keys(patched).length} entries).`);
}

// Run main() only when this file is the process entry point. Under vite-node
// process.argv[1] is the vite-node binary (not the script), so match the running
// module's own URL against argv[1] AND fall back to a filename check on either.
const entry = process.argv[1] ?? '';
const isEntry =
  import.meta.url.endsWith('patchHdAnchors.ts') &&
  (entry.endsWith('patchHdAnchors.ts') || entry.includes('vite-node') || entry.endsWith('vite-node'));
if (isEntry) {
  main();
}
