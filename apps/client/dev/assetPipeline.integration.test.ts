// RA2_DIR-gated end-to-end tests for the asset conversion pipeline. These mount
// the real install through AssetSource and run the same conversion functions the
// dev plugin serves, asserting frame counts / dimensions / grids are plausible.
// Skipped entirely when RA2_DIR is unset, so the suite is green either way.

import { describe, expect, it } from 'vitest';
import { MapFile } from '@vanguard/formats';
import { toSimRules, toSimMap } from '@vanguard/game';
import { QueueKind, queueKindForType } from '@vanguard/sim';
import { compareSidebarItems, type SidebarCandidate, type SidebarItem } from '../src/sidebar.js';
import { AssetSource } from './assetSource.js';
import { convertShpToAtlas, makeVehiclePlaceholder } from './sprite.js';
import { renderVoxelToSprite } from './voxelRender.js';
import { getVoxelSprite } from './voxelCache.js';
import { convertTilesToAtlas, tileInputFromTmp, type TerrainTileInput } from './terrain.js';
import { resolveShpName, resolveShpNameWithFallback, sliceArtFor } from './spriteCatalog.js';
import { buildTileSlots, theaterIniName, CLEAR_TILE_NUM } from './theater.js';
import { serializeMap } from './serialize.js';
import { encodePng } from './png.js';

const RA2_DIR = process.env.RA2_DIR;

describe.skipIf(!RA2_DIR)('asset pipeline integration (real RA2/YR install)', () => {
  const src = (): AssetSource => AssetSource.open(RA2_DIR);

  it('converts NAPOWR (a NewTheater building SHP) into a color+remap atlas', () => {
    const s = src();
    const image = s.imageStemFor('NAPOWR');
    const name = resolveShpName('NAPOWR', image, 'temperate');
    // Verified: temperate NewTheater substitution gives ngpowr.shp.
    expect(name).toBe('ngpowr.shp');
    const shp = s.shp(name);
    // Building SHPs carry a buildup sequence: several frames.
    expect(shp.count).toBeGreaterThanOrEqual(1);

    const pal = s.palette('unittem.pal');
    const atlas = convertShpToAtlas(name, shp, pal);
    expect(atlas.frameCount).toBe(shp.count);
    expect(atlas.spriteWidth).toBe(shp.cx);
    expect(atlas.spriteHeight).toBe(shp.cy);
    // Atlas is power-of-two and holds the color plane.
    const isPow2 = (n: number): boolean => (n & (n - 1)) === 0;
    expect(isPow2(atlas.atlasWidth)).toBe(true);
    expect(isPow2(atlas.atlasHeight)).toBe(true);
    expect(atlas.colorRgba.length).toBe(atlas.atlasWidth * atlas.atlasHeight * 4);
    // A player building has remap pixels -> a mask plane exists.
    expect(atlas.maskRgba).toBeDefined();
    // Some pixels are opaque (real art decoded).
    let opaque = 0;
    for (let i = 3; i < atlas.colorRgba.length; i += 4) if (atlas.colorRgba[i]! > 0) opaque++;
    expect(opaque).toBeGreaterThan(0);
    // The color plane PNG-encodes without error.
    const png = encodePng(atlas.colorRgba, atlas.atlasWidth, atlas.atlasHeight);
    expect(png.length).toBeGreaterThan(8);
  });

  it('resolves + converts NAREFN active-anim from artmd (ngrefnl1.shp, not the 404 ngrefn_a.shp)', () => {
    // REGRESSION: the refinery drew permanently static because /assets/sprite/anim hardcoded
    // a `<body>_A` suffix -> ngrefn_a.shp (absent -> 404). artmd says [NAREFN] ActiveAnim=NAREFNL1,
    // so the overlay is ngrefnl1.shp. This drives the exact sendAnimSprite which=a path headlessly.
    const s = src();
    const animStem = s.activeAnimImageFor('NAREFN');
    expect(animStem.toUpperCase()).toBe('NAREFNL1');
    const name = resolveShpName('NAREFN', animStem, 'temperate');
    expect(name).toBe('ngrefnl1.shp'); // NewTheater 2nd-char substitution
    expect(name).not.toBe('ngrefn_a.shp'); // the old hardcoded (missing) name
    expect(s.has('ngrefnl1.shp')).toBe(true);
    expect(s.has('ngrefn_a.shp')).toBe(false);

    const shp = s.shp(name);
    // Verified: the refinery's primary active anim is 12 frames at 210x184.
    expect(shp.count).toBe(12);
    expect(shp.cx).toBe(210);
    expect(shp.cy).toBe(184);

    const atlas = convertShpToAtlas(name, shp, s.palette('unittem.pal'));
    expect(atlas.frameCount).toBe(12);
    let opaque = 0;
    for (let i = 3; i < atlas.colorRgba.length; i += 4) if (atlas.colorRgba[i]! > 0) opaque++;
    expect(opaque).toBeGreaterThan(0); // real anim art decoded

    // The _A-suffixed buildings still resolve (NAPOWR ActiveAnim=NAPOWR_A -> ngpowr_a.shp).
    const powrStem = s.activeAnimImageFor('NAPOWR');
    expect(resolveShpName('NAPOWR', powrStem, 'temperate')).toBe('ngpowr_a.shp');
    expect(s.has('ngpowr_a.shp')).toBe(true);

    // A building whose artmd declares no ActiveAnim yields no overlay (route 404s, client degrades).
    expect(s.activeAnimImageFor('NALASR')).toBe('');
  });

  it('FIX-1: the URBAN active-anim falls back to the temperate anim SHP (same atlas), not a 404', () => {
    // On an Arena (urban) map this install ships no urban anim SHP (nupowr_a.shp / nurefnl1.shp
    // absent), so the un-fallen-back anim path 404'd and every building rendered FROZEN while its
    // body fell back fine. sendAnimSprite now resolves via resolveShpNameWithFallback exactly like
    // the body, so the urban anim resolves to the temperate SHP and converts to the SAME atlas.
    const s = src();
    const has = (n: string): boolean => s.has(n);

    // NAPOWR: urban primary nupowr_a.shp absent -> temperate ngpowr_a.shp.
    const powrStem = s.activeAnimImageFor('NAPOWR');
    const powrUrban = resolveShpNameWithFallback('NAPOWR', powrStem, 'urban', has);
    expect(powrUrban).toBe('ngpowr_a.shp');
    expect(resolveShpName('NAPOWR', powrStem, 'urban')).toBe('nupowr_a.shp'); // the missing primary
    expect(s.has('nupowr_a.shp')).toBe(false);

    // NAREFN: urban primary nurefnl1.shp absent -> temperate ngrefnl1.shp (arbitrary artmd stem).
    const refnStem = s.activeAnimImageFor('NAREFN');
    const refnUrban = resolveShpNameWithFallback('NAREFN', refnStem, 'urban', has);
    expect(refnUrban).toBe('ngrefnl1.shp');

    // The urban-fallback SHP converts to the SAME atlas the temperate anim path produces.
    const temperate = resolveShpNameWithFallback('NAREFN', refnStem, 'temperate', has);
    expect(refnUrban).toBe(temperate);
    const atlas = convertShpToAtlas(refnUrban, s.shp(refnUrban), s.palette('unittem.pal'));
    expect(atlas.frameCount).toBe(12); // real refinery anim decoded via the urban path
  });

  it('converts E2 (Conscript, image CONS) into a multi-facing atlas', () => {
    const s = src();
    const image = s.imageStemFor('E2');
    const name = resolveShpName('E2', image, 'temperate');
    expect(name).toBe('cons.shp'); // rulesmd Image=CONS
    const shp = s.shp(name);
    // Infantry sprites carry many facings/anim frames.
    expect(shp.count).toBeGreaterThan(100);
    const atlas = convertShpToAtlas(name, shp, s.palette('unittem.pal'));
    expect(atlas.frameCount).toBe(shp.count);
    // Infantry are remap (house-colored uniforms) -> mask present.
    expect(atlas.maskRgba).toBeDefined();
  });

  it('prerenders the VXL vehicles (SMCV/HARV/HTNK) into 32-facing atlases', () => {
    const s = src();
    const pal = s.palette('unittem.pal');
    const isPow2 = (n: number): boolean => (n & (n - 1)) === 0;
    for (const id of ['SMCV', 'HARV', 'HTNK']) {
      const rec = sliceArtFor(id)!;
      expect(rec.kind).toBe('vxl');

      const vxlBytes = s.tryRead(`${rec.defaultStem}.vxl`);
      const hvaBytes = s.tryRead(`${rec.defaultStem}.hva`);
      expect(vxlBytes, `${id} .vxl present`).toBeDefined();
      expect(hvaBytes, `${id} .hva present`).toBeDefined();

      const vxl = s.vxl(`${rec.defaultStem}.vxl`);
      const hva = s.hva(`${rec.defaultStem}.hva`);
      const atlas = getVoxelSprite(id, vxlBytes!, hvaBytes!, vxl, hva, pal);

      // 32 body facings, power-of-two atlas, real color plane.
      expect(atlas.frameCount).toBe(32);
      expect(atlas.frames.length).toBe(32);
      expect(isPow2(atlas.atlasWidth)).toBe(true);
      expect(isPow2(atlas.atlasHeight)).toBe(true);
      expect(atlas.colorRgba.length).toBe(atlas.atlasWidth * atlas.atlasHeight * 4);
      expect(atlas.placeholder).toBeUndefined();

      // Every facing frame has opaque pixels (the model renders in all 32 views).
      for (let i = 0; i < atlas.frames.length; i++) {
        const f = atlas.frames[i]!;
        let opaque = 0;
        for (let y = 0; y < f.h; y++) {
          for (let x = 0; x < f.w; x++) {
            const off = ((f.y + y) * atlas.atlasWidth + (f.x + x)) * 4;
            if (atlas.colorRgba[off + 3]! > 0) opaque++;
          }
        }
        expect(opaque, `${id} frame ${i} opaque`).toBeGreaterThan(0);
      }

      // House-colored voxels (16..31) yield a non-empty remap mask.
      expect(atlas.maskRgba).toBeDefined();
      let maskPx = 0;
      for (let i = 3; i < atlas.maskRgba!.length; i += 4) if (atlas.maskRgba![i]! > 0) maskPx++;
      expect(maskPx, `${id} remap mask nonempty`).toBeGreaterThan(0);

      // Facing 0 and facing 8 (a quarter turn) differ.
      const alpha = (fi: number): string => {
        const f = atlas.frames[fi]!;
        const out: number[] = [];
        for (let y = 0; y < f.h; y++)
          for (let x = 0; x < f.w; x++) {
            const off = ((f.y + y) * atlas.atlasWidth + (f.x + x)) * 4;
            out.push(atlas.colorRgba[off + 3]!);
          }
        return out.join(',');
      };
      expect(alpha(0)).not.toBe(alpha(8));

      // The color plane PNG-encodes without error.
      expect(encodePng(atlas.colorRgba, atlas.atlasWidth, atlas.atlasHeight).length).toBeGreaterThan(8);
    }
  });

  it('renders each vehicle voxel in well under the 2s budget (uncached)', () => {
    const s = src();
    const pal = s.palette('unittem.pal');
    for (const stem of ['smcv', 'harv', 'htnk']) {
      const vxl = s.vxl(`${stem}.vxl`);
      const hva = s.hva(`${stem}.hva`);
      const t0 = performance.now();
      // Use the raw renderer (bypassing the cache) to measure a cold render.
      const atlas = renderVoxelToSprite(stem.toUpperCase(), vxl, hva, pal);
      const ms = performance.now() - t0;
      expect(atlas.frameCount).toBe(32);
      expect(ms, `${stem} render time ${ms.toFixed(0)}ms`).toBeLessThan(2000);
    }
  });

  it('falls back to a placeholder when a vehicle has no voxel art', () => {
    // makeVehiclePlaceholder is the documented fallback path (used when .vxl/.hva
    // are absent from an install).
    const ph = makeVehiclePlaceholder('HTNK');
    expect(ph.placeholder).toBe(true);
    expect(ph.maskRgba).toBeDefined();
  });

  it('projects the real Soviet-slice rules to SimGameRules', () => {
    const s = src();
    const rules = toSimRules(s.rulesDb(), s.rulesIni());
    // Golden slice members present.
    expect(rules.buildings.has('NAPOWR')).toBe(true);
    expect(rules.units.has('HTNK')).toBe(true);
    expect(rules.units.get('HTNK')!.cost).toBe(900);
  });

  it('orders the BUILD + UNITS cameos by TechLevel then INI declaration order (live path)', () => {
    // LIVE-PATH ordering check: build the sidebar candidates from the REAL projected rules exactly
    // as hud.ts candidatesFor does (techLevel + INI declaration index threaded), sort with the real
    // compareSidebarItems, and assert the retail cameo order. This is the true toSimRules path, not
    // a fixture. If compareSidebarItems reverts to cost/name ordering this fails.
    const s = src();
    const rules = toSimRules(s.rulesDb(), s.rulesIni());
    const candidatesFor = (kind: QueueKind): SidebarCandidate[] => {
      const out: SidebarCandidate[] = [];
      let bi = 0;
      for (const [name, b] of rules.buildings) {
        const iniIndex = bi++;
        if (b.techLevel < 0) continue; // unbuildable (NACNST TechLevel=-1) — dropped like the HUD
        if (queueKindForType(rules, name) !== kind) continue;
        out.push({ typeName: name, cost: b.cost, kind, isBuilding: true, prerequisites: b.prerequisites, techLevel: b.techLevel, iniIndex });
      }
      let ui = 0;
      for (const [name, u] of rules.units) {
        const iniIndex = ui++;
        if (u.deploysInto) continue;
        if (u.techLevel < 0) continue;
        if (queueKindForType(rules, name) !== kind) continue;
        out.push({ typeName: name, cost: u.cost, kind, isBuilding: false, prerequisites: u.prerequisites, techLevel: u.techLevel, iniIndex });
      }
      return out;
    };
    const orderOf = (kind: QueueKind): string[] => {
      const items = candidatesFor(kind).map((c) => ({ ...c, status: 'available', progress: 0 } as unknown as SidebarItem));
      items.sort(compareSidebarItems);
      return items.map((i) => i.typeName.toUpperCase());
    };
    // Retail BUILD tab (Building queue): NACNST (TechLevel=-1) excluded; the rest ordered by
    // techLevel asc (NAPOWR/NAREFN tl1, NAHAND/NAWEAP tl2, NARADR tl3) then RAW [BuildingTypes] INI
    // declaration order. cycle-4 P1-3: iniIndex now comes from the raw registry order (NAPOWR,
    // NAHAND, NARADR, NAWEAP, ...) not the SOVIET_SLICE hand order — so within tl2, NAHAND (raw idx 1)
    // precedes NAWEAP (raw idx 3), matching retail. Previously the slice hand order put NAWEAP first.
    expect(orderOf(QueueKind.Building)).toEqual(['NAPOWR', 'NAREFN', 'NAHAND', 'NAWEAP', 'NARADR']);
    // Retail UNITS tab (Vehicle queue): HARV before HTNK.
    expect(orderOf(QueueKind.Vehicle)).toEqual(['HARV', 'HTNK']);
  });

  it('converts a real map to passability + ore and packs its temperate tiles', () => {
    const s = src();
    // Hills.mmx is a temperate map used across the formats/game integration tests.
    const bytes = s.readTopLevel('Hills.mmx');
    const map = MapFile.fromPackage(bytes, 'hills');
    expect(map.theater.toUpperCase()).toBe('TEMPERATE');

    const sim = toSimMap(map);
    expect(sim.width).toBe(160);
    expect(sim.height).toBe(160);
    let oreCells = 0;
    for (const v of sim.oreByCell) if (v > 0) oreCells++;
    expect(oreCells).toBeGreaterThan(0);

    // Terrain packing: resolve the map's tiles through the theater table.
    const iniName = theaterIniName('temperate');
    const ini = s.iniLatin1(iniName);
    const slots = buildTileSlots(ini, 'temperate');
    expect(slots.length).toBeGreaterThan(100);

    const pal = s.palette('isotem.pal');
    const seen = new Set<string>();
    const inputs: TerrainTileInput[] = [];
    for (const t of map.tiles) {
      if (t.tileNum === CLEAR_TILE_NUM || t.tileNum < 0 || t.tileNum >= slots.length) continue;
      const key = `${t.tileNum}:${t.subTile}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const file = slots[t.tileNum]!.file;
      if (!s.has(file)) continue;
      const tmp = s.tmp(file);
      if (t.subTile < 0 || t.subTile >= tmp.tileCount) continue;
      const tile = tmp.getTile(t.subTile);
      if (!tile) continue;
      inputs.push(tileInputFromTmp(t.tileNum, t.subTile, tile, tmp.tileWidth, tmp.tileHeight));
      if (inputs.length >= 50) break; // a representative sample is enough
    }
    expect(inputs.length).toBeGreaterThan(0);

    const terrain = convertTilesToAtlas(inputs, pal);
    expect(terrain.tileWidth).toBe(60);
    expect(terrain.tileHeight).toBe(30);
    expect(terrain.tiles.length).toBe(inputs.length);
    // Some tile pixels are opaque (real terrain art decoded).
    let opaque = 0;
    for (let i = 3; i < terrain.atlasRgba.length; i += 4) if (terrain.atlasRgba[i]! > 0) opaque++;
    expect(opaque).toBeGreaterThan(0);
  });

  // REGRESSION GUARD: the "mostly black terrain" bug. Every non-clear ground cell
  // of a real map must resolve to a drawable atlas tile, and the map's ground must
  // NOT collapse onto a single parity sublattice (the checkerboard that left black
  // gaps between every drawn diamond). We assert both facts on two retail maps.
  for (const mapName of ['Dustbowl', 'Arena']) {
    it(`${mapName}: >=99% of ground cells resolve to a drawable tile (no black terrain)`, () => {
      const s = src();
      const stem = mapName.toLowerCase();
      const map = MapFile.fromPackage(s.readTopLevel(`${mapName}.mmx`), stem);
      const theater = map.theater.toLowerCase();

      const ini = s.iniLatin1(theaterIniName(theater));
      const slots = buildTileSlots(ini, theater);

      // Per-cell resolution over the WHOLE map (not a 50-tile sample).
      let total = 0;
      let clear = 0;
      let resolved = 0;
      const missKeys = new Set<string>();
      const drawKeys = new Set<string>();
      for (const t of map.tiles) {
        total++;
        if (t.tileNum === CLEAR_TILE_NUM) {
          clear++;
          continue;
        }
        const key = `${t.tileNum}:${t.subTile}`;
        if (drawKeys.has(key)) {
          resolved++;
          continue;
        }
        if (missKeys.has(key)) continue;
        let ok = false;
        if (t.tileNum >= 0 && t.tileNum < slots.length) {
          const file = slots[t.tileNum]!.file;
          if (s.has(file)) {
            const tmp = s.tmp(file);
            if (t.subTile >= 0 && t.subTile < tmp.tileCount && tmp.getTile(t.subTile)) ok = true;
          }
        }
        if (ok) {
          drawKeys.add(key);
          resolved++;
        } else {
          missKeys.add(key);
        }
      }
      const nonClear = total - clear;
      expect(nonClear).toBeGreaterThan(1000);
      const coverage = resolved / nonClear;
      expect(coverage).toBeGreaterThanOrEqual(0.99);

      // No checkerboard: the serialized per-cell grid must fill BOTH parities.
      // (The old isoToGameCell rotation put every ground tile on even parity only.)
      const sim = toSimMap(map);
      const ser = serializeMap(sim, theater, map);
      let even = 0;
      let odd = 0;
      for (let y = 0; y < ser.height; y++) {
        for (let x = 0; x < ser.width; x++) {
          if (ser.tileNum[y * ser.width + x] === CLEAR_TILE_NUM) continue;
          if ((x + y) % 2 === 0) even++;
          else odd++;
        }
      }
      expect(even).toBeGreaterThan(1000);
      expect(odd).toBeGreaterThan(1000);
    });

    // PIXEL-LEVEL TRUTH the resolution stats missed: resolving a (tileNum,subTile)
    // to a packed rect is not enough — the rect the RENDERER samples must actually
    // be OPAQUE. This drives the full client lookup (serialized grid -> findTile ->
    // atlas rect) and samples the rect's CENTER texel (the diamond body, opaque even
    // for slope tiles whose corners are transparent). This is the metric that stayed
    // 100% "resolved" while the floor rendered black.
    it(`${mapName}: >=95% of ground cells sample an OPAQUE atlas center texel`, () => {
      const s = src();
      const stem = mapName.toLowerCase();
      const map = MapFile.fromPackage(s.readTopLevel(`${mapName}.mmx`), stem);
      const theater = map.theater.toLowerCase();
      const ini = s.iniLatin1(theaterIniName(theater));
      const slots = buildTileSlots(ini, theater);
      const pal = s.palette('isotem.pal');

      // Server terrain endpoint: pack the distinct tiles the map uses into one atlas.
      const seen = new Set<string>();
      const inputs: TerrainTileInput[] = [];
      for (const t of map.tiles) {
        if (t.tileNum === CLEAR_TILE_NUM || t.tileNum < 0 || t.tileNum >= slots.length) continue;
        const file = slots[t.tileNum]!.file;
        if (!s.has(file)) continue;
        const tmp = s.tmp(file);
        if (t.subTile < 0 || t.subTile >= tmp.tileCount) continue;
        const tile = tmp.getTile(t.subTile);
        if (!tile) continue;
        const key = `${t.tileNum}:${t.subTile}`;
        if (seen.has(key)) continue;
        seen.add(key);
        inputs.push(tileInputFromTmp(t.tileNum, t.subTile, tile, tmp.tileWidth, tmp.tileHeight));
      }
      const conv = convertTilesToAtlas(inputs, pal);
      const aw = conv.atlasWidth;
      const rgba = conv.atlasRgba;
      // Client-side findTile (linear scan by tileIndex+subTile, first-tile fallback).
      const findTile = (ti: number, sub: number): (typeof conv.tiles)[number] | undefined => {
        for (const t of conv.tiles) if (t.tileIndex === ti && t.subTile === sub) return t;
        return conv.tiles[0];
      };

      // Walk the SERIALIZED per-cell grid the browser draws from.
      const sim = toSimMap(map);
      const ser = serializeMap(sim, theater, map);
      let ground = 0;
      let opaqueCenter = 0;
      for (let i = 0; i < ser.tileNum.length; i++) {
        const tn = ser.tileNum[i]!;
        if (tn === CLEAR_TILE_NUM) continue;
        ground++;
        const tile = findTile(tn, ser.subTile[i]!);
        if (!tile || tile.w === 0 || tile.h === 0) continue;
        const cx = tile.x + Math.floor(tile.w / 2);
        const cy = tile.y + Math.floor(tile.h / 2);
        if (rgba[(cy * aw + cx) * 4 + 3]! > 0) opaqueCenter++;
      }
      expect(ground).toBeGreaterThan(1000);
      const coverage = opaqueCenter / ground;
      expect(coverage).toBeGreaterThanOrEqual(0.95);
    });

    // BLACK-CLIFF REGRESSION (Stage 1): a cell whose tile carries a cliff-face
    // overlay used to pack ONLY its 60x30 diamond and drop the face, so the raised
    // cliff cells rendered as fully-transparent voids over black — the large black
    // chunks along every cliff line. With the face composited into the tile raster,
    // fewer than 0.5% of INTERIOR ground cells (cells whose 4-neighbours are all
    // ground, so not map-edge falloff) may sample fully-transparent atlas content
    // at the point the renderer draws the tile's diamond center.
    it(`${mapName}: <0.5% of interior ground cells sample a transparent void`, () => {
      const s = src();
      const stem = mapName.toLowerCase();
      const map = MapFile.fromPackage(s.readTopLevel(`${mapName}.mmx`), stem);
      const theater = map.theater.toLowerCase();
      const ini = s.iniLatin1(theaterIniName(theater));
      const slots = buildTileSlots(ini, theater);
      const pal = s.palette('isotem.pal');

      const seen = new Set<string>();
      const inputs: TerrainTileInput[] = [];
      for (const t of map.tiles) {
        if (t.tileNum === CLEAR_TILE_NUM || t.tileNum < 0 || t.tileNum >= slots.length) continue;
        const file = slots[t.tileNum]!.file;
        if (!s.has(file)) continue;
        const tmp = s.tmp(file);
        if (t.subTile < 0 || t.subTile >= tmp.tileCount) continue;
        const tile = tmp.getTile(t.subTile);
        if (!tile) continue;
        const key = `${t.tileNum}:${t.subTile}`;
        if (seen.has(key)) continue;
        seen.add(key);
        inputs.push(tileInputFromTmp(t.tileNum, t.subTile, tile, tmp.tileWidth, tmp.tileHeight));
      }
      const conv = convertTilesToAtlas(inputs, pal);
      const aw = conv.atlasWidth;
      const rgba = conv.atlasRgba;
      const findTile = (ti: number, sub: number): (typeof conv.tiles)[number] | undefined => {
        for (const t of conv.tiles) if (t.tileIndex === ti && t.subTile === sub) return t;
        return conv.tiles[0];
      };

      const sim = toSimMap(map);
      const ser = serializeMap(sim, theater, map);
      const W = ser.width;
      const H = ser.height;
      const isGround = (x: number, y: number): boolean =>
        x >= 0 && y >= 0 && x < W && y < H && ser.tileNum[y * W + x]! !== CLEAR_TILE_NUM;

      let interior = 0;
      let voids = 0;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          if (!isGround(x, y)) continue;
          // Interior = all four orthogonal neighbours are ground too.
          if (!isGround(x - 1, y) || !isGround(x + 1, y) || !isGround(x, y - 1) || !isGround(x, y + 1)) continue;
          interior++;
          const tile = findTile(ser.tileNum[y * W + x]!, ser.subTile[y * W + x]!);
          if (!tile || tile.w === 0 || tile.h === 0) {
            voids++;
            continue;
          }
          // Sample where the renderer draws the tile's DIAMOND CENTER: the diamond
          // top-left sits at (anchorX, anchorY) within the raster, and its center
          // is half a base tile (30x15) further in. This is the cell's visual body.
          const ax = tile.anchorX ?? 0;
          const ay = tile.anchorY ?? 0;
          const px = tile.x + ax + 30;
          const py = tile.y + ay + 15;
          if (rgba[(py * aw + px) * 4 + 3]! === 0) voids++;
        }
      }
      expect(interior).toBeGreaterThan(1000);
      const voidFrac = voids / interior;
      expect(voidFrac).toBeLessThan(0.005);
    });
  }

  // ATLAS GUTTER: convertTilesToAtlas packs with a 1px padding so bilinear/edge
  // sampling of one tile never bleeds into its shelf neighbor. Assert adjacent
  // frames on the same shelf are separated by at least that gutter (their rects
  // do not abut). Closes the previously-untested packing-stride gap.
  it('packs terrain tiles with a padding gutter between shelf neighbors', () => {
    const s = src();
    const map = MapFile.fromPackage(s.readTopLevel('Dustbowl.mmx'), 'dustbowl');
    const theater = map.theater.toLowerCase();
    const slots = buildTileSlots(s.iniLatin1(theaterIniName(theater)), theater);
    const pal = s.palette('isotem.pal');
    const seen = new Set<string>();
    const inputs: TerrainTileInput[] = [];
    for (const t of map.tiles) {
      if (t.tileNum === CLEAR_TILE_NUM || t.tileNum < 0 || t.tileNum >= slots.length) continue;
      const file = slots[t.tileNum]!.file;
      if (!s.has(file)) continue;
      const tmp = s.tmp(file);
      if (t.subTile < 0 || t.subTile >= tmp.tileCount) continue;
      const tile = tmp.getTile(t.subTile);
      if (!tile) continue;
      const key = `${t.tileNum}:${t.subTile}`;
      if (seen.has(key)) continue;
      seen.add(key);
      inputs.push(tileInputFromTmp(t.tileNum, t.subTile, tile, tmp.tileWidth, tmp.tileHeight));
    }
    const conv = convertTilesToAtlas(inputs, pal); // default padding = 1
    // Sort rects by shelf (y) then x; any two on the same shelf must have a >=1px
    // gap between the right edge of the left rect and the left edge of the next.
    const rects = conv.tiles.filter((t) => t.w > 0 && t.h > 0).map((t) => ({ x: t.x, y: t.y, w: t.w }));
    rects.sort((a, b) => (a.y - b.y) || (a.x - b.x));
    let checkedPairs = 0;
    for (let i = 1; i < rects.length; i++) {
      const prev = rects[i - 1]!;
      const cur = rects[i]!;
      if (cur.y !== prev.y) continue; // different shelf
      checkedPairs++;
      expect(cur.x).toBeGreaterThanOrEqual(prev.x + prev.w + 1); // >=1px gutter
    }
    expect(checkedPairs).toBeGreaterThan(0);
  });
});
