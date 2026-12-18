// Unit tests for the PHASE-1 free-asset loaders: HD terrain props (hdProps.ts), HD
// combat-effect sheets (hdEffects.ts), and HD unit cameos (hdCameos.ts). NO OpenAI
// calls — every image is a synthetic PNG built in-test with the repo's own encoder,
// and the committed-art round-trips write into a throwaway temp clientDir. This pins
// the two behaviours the /assets routes rely on for each class:
//   * committed art PRESENT  -> the loader returns a ConvertedSprite (route serves it)
//   * committed art ABSENT   -> the loader returns undefined (route falls back to retail)
//
// The pure slicers (hdPropFromPng / hdEffectFromPng) are also asserted directly so the
// frame geometry the transport packs is correct independent of any file I/O.

import { describe, expect, it, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { encodePng } from './png.js';
import { decodeRgbaPng } from './hdBuildings.js';
import {
  hdPropFromPng,
  loadHdProp,
  loadHdPropManifest,
  hdPropsDir,
} from './hdProps.js';
import {
  hdEffectFromPng,
  loadHdEffect,
  loadHdEffectManifest,
  type HdEffectEntry,
} from './hdEffects.js';
import { loadHdUnitCameo, loadHdCameoManifest } from './hdCameos.js';
import {
  sliceGroundStrip,
  applyHdGround,
  applyHdGroundFamily,
  buildFamilyVariantMap,
  loadHdGround,
  loadHdGroundManifest,
  loadHdGroundFamilies,
  loadHdGroundFamiliesManifest,
  hdGroundDir,
  type HdGroundEntry,
  type HdGroundFamilyEntry,
} from './hdGround.js';
import {
  loadHdAudioWav,
  loadHdAudioManifest,
  mergeHdAudioManifest,
  mergeHdMusic,
  hdAudioDir,
} from './hdAudio.js';
import { CAMEO_WIDTH, CAMEO_HEIGHT } from './cameo.js';
import { AssetSource } from './assetSource.js';
import { buildTileSlots, theaterIniName, clearTileGlobalNum, tileNumsForFileName } from './theater.js';
import { tileInputFromTmp, convertTilesToAtlas, type TerrainTileInput } from './terrain.js';

const RA2_DIR = process.env.RA2_DIR;

const CLIENT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');

/** A solid opaque RGBA rectangle. */
function solid(w: number, h: number, r = 40, g = 90, b = 40): Uint8Array {
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = r; rgba[i * 4 + 1] = g; rgba[i * 4 + 2] = b; rgba[i * 4 + 3] = 255;
  }
  return rgba;
}

/**
 * An RGBA image with an opaque blob inset by `margin` transparent px on every side,
 * so alpha-bbox trimming has real margin to remove.
 */
function insetBlob(w: number, h: number, margin: number): Uint8Array {
  const rgba = new Uint8Array(w * h * 4);
  for (let y = margin; y < h - margin; y++) {
    for (let x = margin; x < w - margin; x++) {
      const i = (y * w + x) * 4;
      rgba[i] = 60; rgba[i + 1] = 120; rgba[i + 2] = 60; rgba[i + 3] = 255;
    }
  }
  return rgba;
}

// Track temp dirs for cleanup.
const temps: string[] = [];
function tempClient(): string {
  const d = mkdtempSync(join(tmpdir(), 'vanguard-free-'));
  temps.push(d);
  return d;
}
afterAll(() => { for (const d of temps) rmSync(d, { recursive: true, force: true }); });

// ---------------------------------------------------------------------------
// HD PROPS
// ---------------------------------------------------------------------------

describe('hdPropFromPng', () => {
  it('crops to the alpha bbox and keeps position via frame offsets (no renderScale)', () => {
    const w = 40, h = 60, margin = 8;
    const png = decodeRgbaPng(encodePng(insetBlob(w, h, margin), w, h));
    const sprite = hdPropFromPng('TREE01', png);
    // Single-frame, full-image box, tightly-cropped atlas.
    expect(sprite.frameCount).toBe(1);
    expect(sprite.spriteWidth).toBe(w);
    expect(sprite.spriteHeight).toBe(h);
    expect(sprite.atlasWidth).toBe(w - margin * 2);
    expect(sprite.atlasHeight).toBe(h - margin * 2);
    const f = sprite.frames[0]!;
    expect(f.offsetX).toBe(margin);
    expect(f.offsetY).toBe(margin);
    expect(f.w).toBe(w - margin * 2);
    // Props are drawn 1:1 by the render layer — NO renderScale is attached.
    expect(sprite.renderScale).toBeUndefined();
  });
});

describe('loadHdProp', () => {
  it('returns undefined when no props manifest is committed (retail fallback)', () => {
    const client = tempClient();
    expect(loadHdPropManifest(client)).toBeUndefined();
    expect(loadHdProp(client, 'TREE28')).toBeUndefined();
  });

  it('serves a committed prop PNG round-trip (present -> served)', () => {
    const client = tempClient();
    const dir = hdPropsDir(client);
    mkdirSync(dir, { recursive: true });
    const w = 30, h = 44;
    writeFileSync(join(dir, 'TREE28.png'), encodePng(solid(w, h), w, h));
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({
      TREE28: { file: 'TREE28.png', foundationW: 1, foundationH: 1, width: w, height: h, anchor: 'bottomCenter' },
    }));
    const sprite = loadHdProp(client, 'tree28'); // case-insensitive
    expect(sprite).toBeDefined();
    expect(sprite!.name).toBe('prop:tree28');
    expect(sprite!.spriteWidth).toBe(w);
    expect(sprite!.frameCount).toBe(1);
    // A type absent from the manifest still falls back.
    expect(loadHdProp(client, 'TREE99')).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// HD EFFECTS
// ---------------------------------------------------------------------------

describe('hdEffectFromPng', () => {
  const entry: HdEffectEntry = { file: 'explomed.png', cols: 4, rows: 4, frameCount: 15, cellW: 16, cellH: 16 };

  it('slices the NxN grid into frameCount row-major cell frames', () => {
    const dim = entry.cols * entry.cellW; // 64
    const png = { width: dim, height: dim, rgba: solid(dim, dim) };
    const sprite = hdEffectFromPng('explomed', png, entry);
    expect(sprite.frameCount).toBe(15); // < 16 cells: last grid cell unused
    expect(sprite.spriteWidth).toBe(entry.cellW);
    expect(sprite.spriteHeight).toBe(entry.cellH);
    expect(sprite.atlasWidth).toBe(dim);
    // Frame 0 top-left, frame 4 wraps to row 1, frame 14 at (col2,row3).
    expect(sprite.frames[0]).toMatchObject({ x: 0, y: 0, w: 16, h: 16 });
    expect(sprite.frames[4]).toMatchObject({ x: 0, y: 16 });
    expect(sprite.frames[14]).toMatchObject({ x: 2 * 16, y: 3 * 16 });
    // No shadow half — effects are a linear forward anim.
    expect(sprite.shadowFrameBase).toBeUndefined();
  });

  it('clamps frameCount to the number of grid cells', () => {
    const clamp: HdEffectEntry = { file: 'x.png', cols: 2, rows: 2, frameCount: 99, cellW: 8, cellH: 8 };
    const png = { width: 16, height: 16, rgba: solid(16, 16) };
    expect(hdEffectFromPng('x', png, clamp).frameCount).toBe(4);
  });
});

describe('loadHdEffect', () => {
  it('returns undefined when no effects manifest is committed (retail fallback)', () => {
    const client = tempClient();
    expect(loadHdEffectManifest(client)).toBeUndefined();
    expect(loadHdEffect(client, 'explomed')).toBeUndefined();
  });

  it('serves a committed effect sheet round-trip (present -> served)', () => {
    const client = tempClient();
    const dir = join(client, 'public', 'hd', 'effects');
    mkdirSync(dir, { recursive: true });
    const cols = 2, cell = 12, dim = cols * cell;
    writeFileSync(join(dir, 'flash.png'), encodePng(solid(dim, dim, 240, 230, 120), dim, dim));
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({
      flash: { file: 'flash.png', cols, rows: cols, frameCount: 4, cellW: cell, cellH: cell },
    }));
    const sprite = loadHdEffect(client, 'flash');
    expect(sprite).toBeDefined();
    expect(sprite!.frameCount).toBe(4);
    expect(sprite!.spriteWidth).toBe(cell);
  });
});

// ---------------------------------------------------------------------------
// HD UNIT CAMEOS
// ---------------------------------------------------------------------------

describe('loadHdUnitCameo', () => {
  it('returns undefined when no cameo manifest is committed (fallback to generated)', () => {
    const client = tempClient();
    expect(loadHdCameoManifest(client)).toBeUndefined();
    expect(loadHdUnitCameo(client, 'HTNK')).toBeUndefined();
  });

  it('composes a committed portrait into a 60x48 cameo (present -> served)', () => {
    const client = tempClient();
    const dir = join(client, 'public', 'hd', 'cameos');
    mkdirSync(dir, { recursive: true });
    const w = 80, h = 80;
    writeFileSync(join(dir, 'HTNK.png'), encodePng(insetBlob(w, h, 10), w, h));
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ HTNK: { file: 'HTNK.png', width: w, height: h } }));
    const cameo = loadHdUnitCameo(client, 'htnk');
    expect(cameo).toBeDefined();
    expect(cameo!.spriteWidth).toBe(CAMEO_WIDTH);
    expect(cameo!.spriteHeight).toBe(CAMEO_HEIGHT);
    expect(cameo!.generatedCameo).toBe(true);
    // The bevel background is fully opaque (alpha 255 everywhere).
    let transparent = 0;
    for (let i = 3; i < cameo!.colorRgba.length; i += 4) if (cameo!.colorRgba[i]! < 255) transparent++;
    expect(transparent).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// HD GROUND (freeground override)
// ---------------------------------------------------------------------------

describe('hdGround', () => {
  const entry: HdGroundEntry = { file: 'temperate.png', tileW: 4, tileH: 2, variants: 4 };

  function stripPng() {
    // A variants*tileW x tileH strip; sub-tile s painted a distinct opaque colour.
    const W = entry.variants * entry.tileW, H = entry.tileH;
    const rgba = new Uint8Array(W * H * 4);
    for (let s = 0; s < entry.variants; s++) {
      for (let py = 0; py < H; py++) {
        for (let px = 0; px < entry.tileW; px++) {
          const d = (py * W + s * entry.tileW + px) * 4;
          rgba[d] = 10 * (s + 1); rgba[d + 1] = 20; rgba[d + 2] = 30; rgba[d + 3] = 255;
        }
      }
    }
    return { width: W, height: H, rgba };
  }

  it('sliceGroundStrip splits the strip into `variants` sub-tiles', () => {
    const g = sliceGroundStrip(stripPng(), entry);
    expect(g.subTiles).toHaveLength(4);
    expect(g.subTiles[0]!.length).toBe(entry.tileW * entry.tileH * 4);
    // Sub-tile 2 carries its distinct colour (10*(2+1)=30).
    expect(g.subTiles[2]![0]).toBe(30);
  });

  it('applyHdGround overwrites ONLY clear tiles, keying by subTile', () => {
    const g = sliceGroundStrip(stripPng(), entry);
    const atlasW = 8, atlasH = 4;
    const atlas = new Uint8Array(atlasW * atlasH * 4); // all zero
    const tiles = [
      { tileIndex: 100, subTile: 1, x: 0, y: 0, anchorX: 0, anchorY: 0 }, // clear -> sub 1
      { tileIndex: 7, subTile: 0, x: 4, y: 0, anchorX: 0, anchorY: 0 },   // cliff -> untouched
    ];
    const n = applyHdGround(atlas, atlasW, tiles, 100, g);
    expect(n).toBe(1);
    // Clear tile rect painted with sub-tile 1's colour (10*2=20).
    expect(atlas[0]).toBe(20);
    // Non-clear rect at x=4 stays zero.
    expect(atlas[(0 * atlasW + 4) * 4]).toBe(0);
  });

  it('returns undefined when no ground manifest is committed (retail clear tiles)', () => {
    const client = tempClient();
    expect(loadHdGroundManifest(client)).toBeUndefined();
    expect(loadHdGround(client, 'temperate')).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// HD GROUND LAT FAMILIES (Class B): flat bulk-ground families (sand/roughgrass/
// pavement) overwritten by tileNum RANGE with a single seamless diamond, behind
// ?freeground=1. Still default-unchanged; non-family tiles untouched.
// ---------------------------------------------------------------------------

describe('tileNumsForFileName', () => {
  it('returns EXACT matching tileNums (not a range) even when a base is reused non-adjacently', () => {
    const slots = [
      { tileNum: 0, file: 'clear01.tem' },
      { tileNum: 1, file: 'green01.tem' }, // LAT Sand base (tileset A)
      { tileNum: 2, file: 'glat01.tem' },  // Sand Individual (tileset B)
      { tileNum: 3, file: 'glat02.tem' },
      { tileNum: 4, file: 'green02.tem' }, // green REUSED by a later (morph) tileset — NON-adjacent
      { tileNum: 5, file: 'cliff01.tem' },
    ];
    // green matches 1 and 4 (a range [1,5) would wrongly swallow glat 2,3 + cliff 5).
    expect(tileNumsForFileName(slots, 'green')).toEqual([1, 4]);
    expect(tileNumsForFileName(slots, 'glat')).toEqual([2, 3]);
    // A base with no match returns [].
    expect(tileNumsForFileName(slots, 'grass')).toEqual([]);
  });
});

describe('buildFamilyVariantMap', () => {
  it('maps every matched tileNum to variant 0 for a single-diamond family', () => {
    const map = buildFamilyVariantMap([[1, 4], [2, 3]], 1);
    expect([...map.entries()].sort((a, b) => a[0] - b[0])).toEqual([[1, 0], [2, 0], [3, 0], [4, 0]]);
  });
  it('assigns variants round-robin by ascending tileNum for a multi-variant family', () => {
    const map = buildFamilyVariantMap([[10, 12], [11]], 2);
    expect(map.get(10)).toBe(0);
    expect(map.get(11)).toBe(1);
    expect(map.get(12)).toBe(0);
  });
});

describe('applyHdGroundFamily', () => {
  const entry: HdGroundFamilyEntry = {
    file: 'temperate-sand.png', tileW: 4, tileH: 2, variants: 1, material: 'sand', fileNames: ['green', 'glat'],
  };

  function singleDiamond(): { width: number; height: number; rgba: Uint8Array } {
    // One tileW x tileH opaque diamond sheet (variants=1) painted a distinct colour.
    const W = entry.tileW, H = entry.tileH;
    const rgba = new Uint8Array(W * H * 4);
    for (let i = 0; i < W * H; i++) { rgba[i * 4] = 77; rgba[i * 4 + 1] = 88; rgba[i * 4 + 2] = 99; rgba[i * 4 + 3] = 255; }
    return { width: W, height: H, rgba };
  }

  it('overwrites ONLY tiles keyed in the variant map, one seamless diamond for all', () => {
    const g = sliceGroundStrip(singleDiamond(), entry);
    const atlasW = 12, atlasH = 2;
    const atlas = new Uint8Array(atlasW * atlasH * 4);
    // Family tiles 2 and 4 are NON-adjacent (a range would wrongly swallow 3); 9 is not a family tile.
    const map = buildFamilyVariantMap([[2, 4]], 1);
    const tiles = [
      { tileIndex: 2, subTile: 0, x: 0, y: 0, anchorX: 0, anchorY: 0 }, // in map -> painted
      { tileIndex: 3, subTile: 0, x: 4, y: 0, anchorX: 0, anchorY: 0 }, // NOT in map -> untouched
      { tileIndex: 4, subTile: 0, x: 8, y: 0, anchorX: 0, anchorY: 0 }, // in map -> painted (same diamond)
    ];
    const n = applyHdGroundFamily(atlas, atlasW, tiles, map, g);
    expect(n).toBe(2);
    expect(atlas[0]).toBe(77);                     // tile @ 2 painted
    expect(atlas[(0 * atlasW + 4) * 4]).toBe(0);   // tile @ 3 (not in family) stays zero
    expect(atlas[(0 * atlasW + 8) * 4]).toBe(77);  // tile @ 4 painted (variants=1 -> same)
  });
});

describe('loadHdGroundFamilies', () => {
  it('returns [] when no families manifest is committed', () => {
    const client = tempClient();
    expect(loadHdGroundFamiliesManifest(client)).toBeUndefined();
    expect(loadHdGroundFamilies(client, 'temperate')).toEqual([]);
  });

  it('loads each committed family sheet sliced to its diamonds (present -> served)', () => {
    const client = tempClient();
    const dir = hdGroundDir(client);
    mkdirSync(dir, { recursive: true });
    const tileW = 4, tileH = 2, variants = 1;
    // A variants*tileW x tileH strip.
    const W = variants * tileW, H = tileH;
    const rgba = new Uint8Array(W * H * 4);
    for (let i = 0; i < W * H; i++) { rgba[i * 4] = 12; rgba[i * 4 + 3] = 255; }
    writeFileSync(join(dir, 'temperate-sand.png'), encodePng(rgba, W, H));
    writeFileSync(join(dir, 'families.json'), JSON.stringify({
      temperate: [{ file: 'temperate-sand.png', tileW, tileH, variants, material: 'sand', fileNames: ['green', 'glat'] }],
    }));
    const fams = loadHdGroundFamilies(client, 'TEMPERATE'); // case-insensitive
    expect(fams).toHaveLength(1);
    expect(fams[0]!.entry.material).toBe('sand');
    expect(fams[0]!.ground.subTiles).toHaveLength(1);
    // A theater with no families returns [].
    expect(loadHdGroundFamilies(client, 'urban')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// COMMITTED-ART INTEGRITY (skipped until each class is finalized + committed)
// ---------------------------------------------------------------------------

describe('committed free-asset manifests decode', () => {
  it('every committed prop entry decodes + loads', () => {
    const manifest = loadHdPropManifest(CLIENT_DIR);
    if (!manifest) return; // not yet committed — skip
    for (const [type, entry] of Object.entries(manifest)) {
      const file = join(hdPropsDir(CLIENT_DIR), entry.file);
      expect(existsSync(file), `${type} png present`).toBe(true);
      const png = decodeRgbaPng(readFileSync(file));
      expect(png.width).toBe(entry.width);
      expect(png.height).toBe(entry.height);
      expect(loadHdProp(CLIENT_DIR, type), `${type} loads`).toBeDefined();
    }
  });

  it('every committed effect entry slices to its declared frame count', () => {
    const manifest = loadHdEffectManifest(CLIENT_DIR);
    if (!manifest) return;
    for (const [name, entry] of Object.entries(manifest)) {
      const sprite = loadHdEffect(CLIENT_DIR, name);
      expect(sprite, `${name} loads`).toBeDefined();
      expect(sprite!.frameCount).toBe(Math.min(entry.frameCount, entry.cols * entry.rows));
    }
  });

  it('every committed unit cameo composes to 60x48', () => {
    const manifest = loadHdCameoManifest(CLIENT_DIR);
    if (!manifest) return;
    for (const type of Object.keys(manifest)) {
      const cameo = loadHdUnitCameo(CLIENT_DIR, type);
      expect(cameo, `${type} composes`).toBeDefined();
      expect(cameo!.spriteWidth).toBe(CAMEO_WIDTH);
    }
  });
});

// ---------------------------------------------------------------------------
// PROP GROUNDING (round-5 free-mode QA fix): the HD neutral-map trees + rock cluster
// used to carry a baked bright-tan SAND ground-disc that reads as a sand patch on
// pavement/urban ground; the fix (apps/client/dev/fixPropGrounding.mjs, pure image
// processing) removes that disc and grounds every tree + rock with ONE soft dark
// elliptical contact shadow. These locks pin the committed art and are PORTABLE — the
// sand classifier + base-band geometry are inlined here, independent of the fix script,
// so they detect a regression even if the tool changes. Mutation proofs:
//   * restore a pre-fix disc PNG from git (e.g. `git checkout HEAD~ -- .../TREE11.png`)
//     -> its base band is full of bright tan again -> the disc-ratio lock goes RED.
//   * strip the contact shadow (any tree with no dark base pixels) -> shadow lock RED.
// ---------------------------------------------------------------------------
describe('committed prop grounding (no sand disc, uniform contact shadow)', () => {
  // Trees + tiberium trees + rock whose ENTIRE sand disc was removed ('all' mode): the
  // trunk is non-(bright-tan) so it survives, leaving ~0 bright-tan in the base band.
  const DISC_REMOVED = [
    'TREE03', 'TREE04', 'TREE05', 'TREE06', 'TREE07', 'TREE08', 'TREE09', 'TREE10',
    'TREE11', 'TREE12', 'TREE13', 'TREE14', 'TREE15', 'TREE16', 'TREE17', 'TREE18',
    'TREE19', 'TREE20', 'TREE28', 'TIBTRE01', 'TIBTRE02', 'TIBTRE03', 'HDSTN01',
  ];
  // Birches: their trunk is a pale WHITE-tan the classifier can't separate from sand, so
  // a tight trunk column is kept — a thin tan strip survives, hence a looser bound.
  const BIRCHES = ['TREE01', 'TREE02'];
  const ALL = [...DISC_REMOVED, ...BIRCHES];
  const bandFrac = (t: string) => (t === 'HDSTN01' ? 0.34 : 0.30);

  function propPng(t: string) {
    return decodeRgbaPng(readFileSync(join(hdPropsDir(CLIENT_DIR), `${t}.png`)));
  }
  function tightBox(png: { width: number; height: number; rgba: Uint8Array }) {
    const { width: W, height: H, rgba } = png;
    let minX = W, minY = H, maxX = -1, maxY = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (rgba[(y * W + x) * 4 + 3]! >= 8) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
    return { minX, minY, maxX, maxY };
  }
  // Bright warm sand/beige — identical to fixPropGrounding.isSandTan.
  function isSandTan(r: number, g: number, b: number, a: number) {
    if (a < 128) return false;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const lum = (r + g + b) / 3;
    const sat = mx === 0 ? 0 : (mx - mn) / mx;
    return r > g && g >= b && lum > 120 && r > 140 && sat < 0.55 && (r - b) > 12;
  }
  function bandTanRatio(png: { width: number; rgba: Uint8Array }, frac: number, box: ReturnType<typeof tightBox>) {
    const bandStartY = box.maxY - Math.round((box.maxY - box.minY + 1) * frac) + 1;
    let tan = 0, area = 0;
    for (let y = bandStartY; y <= box.maxY; y++) for (let x = box.minX; x <= box.maxX; x++) {
      const i = (y * png.width + x) * 4; area++;
      if (isSandTan(png.rgba[i]!, png.rgba[i + 1]!, png.rgba[i + 2]!, png.rgba[i + 3]!)) tan++;
    }
    return area > 0 ? tan / area : 0;
  }
  // Contact-shadow marker: pure-black (0,0,0) partial-alpha pixels in the base band —
  // only addContactShadow writes these; original art has no such cluster.
  function shadowMarkers(png: { width: number; rgba: Uint8Array }, box: ReturnType<typeof tightBox>) {
    const bandStartY = box.maxY - Math.round((box.maxY - box.minY + 1) * 0.34);
    let n = 0;
    for (let y = bandStartY; y <= box.maxY; y++) for (let x = box.minX; x <= box.maxX; x++) {
      const i = (y * png.width + x) * 4, a = png.rgba[i + 3]!;
      if (a >= 8 && a <= 130 && png.rgba[i] === 0 && png.rgba[i + 1] === 0 && png.rgba[i + 2] === 0) n++;
    }
    return n;
  }

  it('every disc-removed tree/rock has NO bright-tan sand disc in its base band', () => {
    if (!loadHdPropManifest(CLIENT_DIR)) return; // not committed — skip
    for (const t of DISC_REMOVED) {
      const png = propPng(t);
      const ratio = bandTanRatio(png, bandFrac(t), tightBox(png));
      expect(ratio, `${t} base-band bright-tan ratio`).toBeLessThan(0.03);
    }
  });

  it('birches keep only a slim trunk strip — well under a disc (<12%)', () => {
    if (!loadHdPropManifest(CLIENT_DIR)) return;
    for (const t of BIRCHES) {
      const png = propPng(t);
      const ratio = bandTanRatio(png, bandFrac(t), tightBox(png));
      expect(ratio, `${t} base-band bright-tan ratio`).toBeLessThan(0.12);
    }
  });

  it('every affected tree + rock grounds with a dark contact shadow', () => {
    if (!loadHdPropManifest(CLIENT_DIR)) return;
    for (const t of ALL) {
      const png = propPng(t);
      expect(shadowMarkers(png, tightBox(png)), `${t} contact-shadow pixels`).toBeGreaterThanOrEqual(20);
    }
  });

  it('the grounding fix left every prop PNG dimension (and the manifest) intact', () => {
    const manifest = loadHdPropManifest(CLIENT_DIR);
    if (!manifest) return;
    for (const t of ALL) {
      const entry = manifest[t];
      expect(entry, `${t} in manifest`).toBeDefined();
      const png = propPng(t);
      expect(png.width, `${t} width`).toBe(entry!.width);
      expect(png.height, `${t} height`).toBe(entry!.height);
    }
  });
});

// ---------------------------------------------------------------------------
// FREEGROUND end-to-end over the REAL install (RA2-gated): pack the temperate
// clear TMP variants exactly like the terrain route, then apply the committed HD
// ground and assert every packed clear diamond was overwritten with real pixels.
// ---------------------------------------------------------------------------

describe.skipIf(!RA2_DIR)('freeground override on the real temperate clear tileset', () => {
  it('overwrites every packed clear tile with committed HD ground, non-clear untouched', () => {
    const ground = loadHdGround(CLIENT_DIR, 'temperate');
    if (!ground) return; // ground art not committed yet
    const src = AssetSource.open(RA2_DIR);
    const iniName = theaterIniName('temperate');
    const ini = src.iniLatin1(iniName);
    const clearNum = clearTileGlobalNum(ini);
    expect(clearNum).toBeDefined();
    const slots = buildTileSlots(ini, 'temperate');
    const slot = slots[clearNum!]!;
    const tmp = src.tmp(slot.file);
    const variants = Math.min(16, tmp.tileCount);

    // Pack the clear variants (the flat-clear family) plus one deliberately non-clear
    // marker tile so we can prove it stays untouched.
    const inputs: TerrainTileInput[] = [];
    for (let v = 0; v < variants; v++) {
      const t = tmp.getTile(v);
      if (t) inputs.push(tileInputFromTmp(clearNum!, v, t, tmp.tileWidth, tmp.tileHeight));
    }
    const nonClearIdx = inputs.length;
    const t0 = tmp.getTile(0)!;
    inputs.push(tileInputFromTmp(clearNum! + 999, 0, t0, tmp.tileWidth, tmp.tileHeight)); // fake non-clear

    const pal = src.palette('isotem.pal');
    const converted = convertTilesToAtlas(inputs, pal);

    // Snapshot the non-clear tile's center pixel before applying ground.
    const nc = converted.tiles[nonClearIdx]!;
    const ncCenter = ((nc.y + 14) * converted.atlasWidth + (nc.x + 30)) * 4;
    const before = converted.atlasRgba.slice(ncCenter, ncCenter + 4);

    const n = applyHdGround(converted.atlasRgba, converted.atlasWidth, converted.tiles, clearNum!, ground);
    expect(n).toBe(variants); // every clear variant overwritten, the fake non-clear skipped

    // The non-clear tile's center pixel is unchanged.
    const after = converted.atlasRgba.slice(ncCenter, ncCenter + 4);
    expect(Array.from(after)).toEqual(Array.from(before));
  });
});

// LAT family overwrite over the REAL temperate install (RA2-gated): resolve the committed
// sand family's TileSet ranges, pack those flat LAT tiles plus a non-family marker, apply
// the family, and assert every LAT tile was overwritten while the non-family tile is untouched.
describe.skipIf(!RA2_DIR)('freeground LAT families on the real temperate install', () => {
  it('overwrites every committed LAT family tile, non-family tiles untouched', () => {
    const fams = loadHdGroundFamilies(CLIENT_DIR, 'temperate');
    if (fams.length === 0) return; // families not committed yet
    const src = AssetSource.open(RA2_DIR);
    const ini = src.iniLatin1(theaterIniName('temperate'));
    const slots = buildTileSlots(ini, 'temperate');
    const pal = src.palette('isotem.pal');

    const fam = fams[0]!; // e.g. sand (green + glat)
    const variantMap = buildFamilyVariantMap(fam.entry.fileNames.map((b) => tileNumsForFileName(slots, b)), fam.entry.variants);
    // Pack every family tile the map identifies.
    const inputs: TerrainTileInput[] = [];
    let famTileCount = 0;
    for (const tileNum of variantMap.keys()) {
      const slot = slots[tileNum];
      if (!slot || !src.has(slot.file)) continue;
      const tmp = src.tmp(slot.file);
      const t = tmp.getTile(0);
      if (t) { inputs.push(tileInputFromTmp(tileNum, 0, t, tmp.tileWidth, tmp.tileHeight)); famTileCount++; }
    }
    expect(famTileCount).toBeGreaterThan(0);

    // A deliberately non-family marker tile (a clear tile), proven untouched.
    const clearNum = clearTileGlobalNum(ini)!;
    expect(variantMap.has(clearNum)).toBe(false);
    const clearTmp = src.tmp(slots[clearNum]!.file);
    const nonFamIdx = inputs.length;
    inputs.push(tileInputFromTmp(clearNum, 0, clearTmp.getTile(0)!, clearTmp.tileWidth, clearTmp.tileHeight));

    const converted = convertTilesToAtlas(inputs, pal);
    const nf = converted.tiles[nonFamIdx]!;
    const nfCenter = ((nf.y + 14) * converted.atlasWidth + (nf.x + 30)) * 4;
    const before = converted.atlasRgba.slice(nfCenter, nfCenter + 4);

    const overwritten = applyHdGroundFamily(
      converted.atlasRgba, converted.atlasWidth, converted.tiles, variantMap, fam.ground,
    );
    // clearNum is not a family tile, so it is never counted.
    expect(overwritten).toBe(famTileCount);

    const after = converted.atlasRgba.slice(nfCenter, nfCenter + 4);
    expect(Array.from(after)).toEqual(Array.from(before)); // non-family marker unchanged
  });
});

describe('committed ground families integrity', () => {
  it('every committed family sheet decodes + slices to its declared variants', () => {
    const fams = loadHdGroundFamilies(CLIENT_DIR, 'temperate').concat(loadHdGroundFamilies(CLIENT_DIR, 'urban'));
    const manifest = loadHdGroundFamiliesManifest(CLIENT_DIR);
    if (!manifest) return; // not committed — skip
    for (const fam of fams) {
      expect(fam.ground.subTiles.length, `${fam.entry.material} variants`).toBe(fam.entry.variants);
      expect(fam.entry.fileNames.length, `${fam.entry.material} has target FileNames`).toBeGreaterThan(0);
    }
  });
});

// ---------------------------------------------------------------------------
// HD VOICE PACK (Class C): committed WAV served portable, absent -> retail fallback,
// canonical RIFF header well-formed, and the manifest merge overlays EVA + unit acks.
// No TTS calls — each WAV is a synthetic canonical PCM16 header built in-test.
// ---------------------------------------------------------------------------

/** The 44-byte canonical PCM16 RIFF/WAVE header fields the route (encodeWavPcm16) emits. */
function wavHeaderFields(w: Uint8Array) {
  const s = (o: number) => String.fromCharCode(w[o]!, w[o + 1]!, w[o + 2]!, w[o + 3]!);
  const u16 = (o: number) => w[o]! | (w[o + 1]! << 8);
  const u32 = (o: number) => (w[o]! | (w[o + 1]! << 8) | (w[o + 2]! << 16) | (w[o + 3]! << 24)) >>> 0;
  return {
    riff: s(0), wave: s(8), fmt: s(12), fmtSize: u32(16), audioFormat: u16(20),
    channels: u16(22), sampleRate: u32(24), bitsPerSample: u16(34), dataTag: s(36), dataBytes: u32(40),
  };
}

/** Build a minimal but VALID canonical PCM16 mono/22050 WAV with `samples` zero samples. */
function canonicalWav(samples: number, sampleRate = 22050): Uint8Array {
  const dataBytes = samples * 2;
  const w = new Uint8Array(44 + dataBytes);
  const dv = new DataView(w.buffer);
  const str = (o: number, t: string) => { for (let i = 0; i < t.length; i++) w[o + i] = t.charCodeAt(i); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + dataBytes, true); str(8, 'WAVE');
  str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, sampleRate, true); dv.setUint32(28, sampleRate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  str(36, 'data'); dv.setUint32(40, dataBytes, true);
  return w;
}

/** Assert `w` is a well-formed canonical PCM16 mono/22050 RIFF/WAVE (the c32 critic's checks). */
function expectCanonicalWav(w: Uint8Array, label: string) {
  const h = wavHeaderFields(w);
  expect(h.riff, `${label} RIFF`).toBe('RIFF');
  expect(h.wave, `${label} WAVE`).toBe('WAVE');
  expect(h.fmt, `${label} fmt `).toBe('fmt ');
  expect(h.fmtSize, `${label} fmt size`).toBe(16);
  expect(h.audioFormat, `${label} PCM`).toBe(1);
  expect(h.channels, `${label} mono`).toBe(1);
  expect(h.sampleRate, `${label} 22050Hz`).toBe(22050);
  expect(h.bitsPerSample, `${label} 16-bit`).toBe(16);
  expect(h.dataTag, `${label} data chunk immediately after fmt`).toBe('data');
  // File length is the 44-byte header plus exactly the declared data bytes (no trailing junk).
  expect(w.length, `${label} length = 44 + dataBytes`).toBe(44 + h.dataBytes);
}

function tempAudioClient(files: Record<string, Uint8Array>, manifest: unknown): string {
  const client = tempClient();
  const dir = hdAudioDir(client);
  mkdirSync(dir, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(dir, name), bytes);
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
  return client;
}

describe('loadHdAudioWav', () => {
  it('returns undefined when no voice pack is committed (retail fallback)', () => {
    const client = tempClient();
    expect(loadHdAudioManifest(client)).toBeUndefined();
    expect(loadHdAudioWav(client, 'csof048')).toBeUndefined();
  });

  it('serves a committed clip by served name, case-insensitively (present -> served)', () => {
    const wav = canonicalWav(8);
    const client = tempAudioClient(
      { 'csof048.wav': wav, 'iconsea.wav': canonicalWav(4) },
      { eva: { ConstructionComplete: 'csof048' }, units: { E2: { select: 'iconsea' } },
        files: { csof048: 'csof048.wav', iconsea: 'iconsea.wav' } },
    );
    const served = loadHdAudioWav(client, 'CSOF048'); // case-insensitive served-name lookup
    expect(served).toBeDefined();
    expectCanonicalWav(served!, 'served csof048');
    expect(loadHdAudioWav(client, 'iconsea')).toBeDefined();
    // A name absent from the files allowlist falls back (undefined), even if it looks like a stem.
    expect(loadHdAudioWav(client, 'csof999')).toBeUndefined();
  });

  it('does not serve a manifest entry whose backing file is missing', () => {
    const client = tempAudioClient(
      {}, // no wav files on disk
      { eva: {}, units: {}, files: { csof048: 'csof048.wav' } },
    );
    expect(loadHdAudioWav(client, 'csof048')).toBeUndefined();
  });
});

describe('mergeHdAudioManifest', () => {
  it('overlays committed EVA + unit acks onto a built manifest, leaving others intact', () => {
    const client = tempAudioClient(
      { 'csof048.wav': canonicalWav(2), 'vmcsata.wav': canonicalWav(2) },
      {
        eva: { ConstructionComplete: 'csof048' },
        units: { SMCV: { attack: 'vmcsata' } },
        files: { csof048: 'csof048.wav', vmcsata: 'vmcsata.wav' },
      },
    );
    const base = {
      eva: { ConstructionComplete: 'csof048retail', UnitLost: 'csof064' },
      units: { SMCV: { select: 'vmcssea_r', move: 'vmcsmoa_r' }, E2: { select: 'iconsea_r' } },
      weapons: {}, effects: {}, music: '',
    };
    const merged = mergeHdAudioManifest(base, client);
    // EVA event overridden to the committed stem; the untouched event stays.
    expect(merged.eva.ConstructionComplete).toBe('csof048');
    expect(merged.eva.UnitLost).toBe('csof064');
    // SMCV.attack added from HD; its retail select/move preserved; E2 untouched.
    expect(merged.units.SMCV).toEqual({ select: 'vmcssea_r', move: 'vmcsmoa_r', attack: 'vmcsata' });
    expect(merged.units.E2).toEqual({ select: 'iconsea_r' });
    // Non-audio fields carried through unchanged; the base object is not mutated.
    expect(merged.music).toBe('');
    expect(base.eva.ConstructionComplete).toBe('csof048retail');
  });

  it('is a no-op when no voice pack is committed', () => {
    const client = tempClient();
    const base = { eva: { A: 'x' }, units: { E2: { select: 's' } }, weapons: {}, effects: {}, music: '' };
    expect(mergeHdAudioManifest(base, client)).toEqual(base);
  });
});

describe('mergeHdMusic', () => {
  it('overlays the committed music playlist onto the manifest (free-only), first track -> music', () => {
    const client = tempAudioClient(
      { 'a.wav': canonicalWav(2), 'b.wav': canonicalWav(2) },
      { eva: {}, units: {}, music: ['mus_a', 'mus_b'], files: { mus_a: 'a.wav', mus_b: 'b.wav' } },
    );
    const base: { eva: object; units: object; weapons: object; effects: object; music: string; playlist?: string[] } =
      { eva: {}, units: {}, weapons: {}, effects: {}, music: '' };
    const merged = mergeHdMusic(base, client);
    expect(merged.playlist).toEqual(['mus_a', 'mus_b']);
    expect(merged.music).toBe('mus_a'); // backward-compat single-string first track
    // Base is not mutated.
    expect(base.music).toBe('');
    expect('playlist' in base).toBe(false);
  });

  it('is a no-op when no music is committed (retail keeps its thememd playlist)', () => {
    const client = tempAudioClient({}, { eva: {}, units: {}, files: {} }); // no music key
    const base = { eva: {}, units: {}, weapons: {}, effects: {}, music: 'grinder', playlist: ['grinder'] };
    expect(mergeHdMusic(base, client)).toEqual(base);
  });
});

describe('committed music playlist integrity', () => {
  it('every committed music track resolves + is a well-formed canonical PCM16 WAV', () => {
    const manifest = loadHdAudioManifest(CLIENT_DIR);
    if (!manifest || manifest.music.length === 0) return; // not committed — skip
    for (const name of manifest.music) {
      expect(name.toLowerCase() in manifest.files, `${name} in files allowlist`).toBe(true);
      const bytes = loadHdAudioWav(CLIENT_DIR, name);
      expect(bytes, `${name} loads`).toBeDefined();
      expectCanonicalWav(bytes!, `${name}`);
    }
  });
});

describe('committed voice pack integrity', () => {
  it('every committed audio clip is a well-formed canonical PCM16 WAV', () => {
    const manifest = loadHdAudioManifest(CLIENT_DIR);
    if (!manifest) return; // not yet committed — skip
    for (const [served, file] of Object.entries(manifest.files)) {
      const bytes = loadHdAudioWav(CLIENT_DIR, served);
      expect(bytes, `${served} (${file}) loads`).toBeDefined();
      expectCanonicalWav(bytes!, `${served}`);
    }
  });

  it('every EVA-event + unit-ack override names a clip present in the files allowlist', () => {
    const manifest = loadHdAudioManifest(CLIENT_DIR);
    if (!manifest) return;
    const has = (n: string) => n.toLowerCase() in manifest.files;
    for (const [event, stem] of Object.entries(manifest.eva)) {
      expect(has(stem), `EVA ${event} -> ${stem} committed`).toBe(true);
    }
    for (const [unit, acks] of Object.entries(manifest.units)) {
      for (const name of Object.values(acks)) {
        expect(has(name as string), `${unit} ack ${name} committed`).toBe(true);
      }
    }
  });
});
