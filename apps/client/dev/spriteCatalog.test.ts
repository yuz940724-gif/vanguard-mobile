import { describe, expect, it } from 'vitest';
import {
  applyNewTheater,
  resolveShpName,
  resolveShpNameWithFallback,
  sliceArtFor,
  SOVIET_SLICE_ART,
} from './spriteCatalog.js';

describe('SOVIET_SLICE_ART', () => {
  it('marks buildings + E2 as SHP and the three vehicles as VXL (prerendered)', () => {
    const shp = SOVIET_SLICE_ART.filter((a) => a.kind === 'shp').map((a) => a.typeName);
    const vxl = SOVIET_SLICE_ART.filter((a) => a.kind === 'vxl').map((a) => a.typeName);
    expect(shp).toContain('NAPOWR');
    expect(shp).toContain('E2');
    expect(vxl.sort()).toEqual(['HARV', 'HTNK', 'SMCV']);
  });
});

describe('sliceArtFor', () => {
  it('is case-insensitive and returns undefined for non-slice ids', () => {
    expect(sliceArtFor('napowr')!.typeName).toBe('NAPOWR');
    expect(sliceArtFor('GACNST')).toBeUndefined();
  });
});

describe('applyNewTheater', () => {
  it('replaces the 2nd char with the temperate letter (g)', () => {
    // NAPOWR -> NGPOWR (verified against the real install).
    expect(applyNewTheater('napowr', 'temperate')).toBe('ngpowr');
    expect(applyNewTheater('nacnst', 'temperate')).toBe('ngcnst');
  });
  it('uses per-theater letters', () => {
    expect(applyNewTheater('napowr', 'snow')).toBe('napowr'); // snow letter is 'a'
    expect(applyNewTheater('napowr', 'urban')).toBe('nupowr');
  });
});

describe('resolveShpName', () => {
  it('theater-substitutes NewTheater building names', () => {
    // Building with no explicit Image: default stem napowr -> ngpowr.shp.
    expect(resolveShpName('NAPOWR', '', 'temperate')).toBe('ngpowr.shp');
  });
  it('prefers an explicit Image stem, then theater-substitutes buildings', () => {
    // If art gave an Image, it is still theater-substituted for a building.
    expect(resolveShpName('NAPOWR', 'NAPOWR', 'temperate')).toBe('ngpowr.shp');
  });
  it('keeps infantry stems verbatim (E2 image CONS -> cons.shp)', () => {
    expect(resolveShpName('E2', 'CONS', 'temperate')).toBe('cons.shp');
  });
  it('falls back to the id when neither Image nor slice default apply', () => {
    expect(resolveShpName('XYZ', '', 'temperate')).toBe('xyz.shp');
  });
});

describe('resolveShpNameWithFallback — cross-theater building SHP fallback', () => {
  // Simulate a YR-centric install: temperate building SHPs (ngpowr.shp) present, urban (nupowr.shp)
  // absent — the Arena / ?hd=0 bug where every Soviet building 404s and renders invisible.
  const onlyTemperate = new Set(['ngpowr.shp', 'ngcnst.shp', 'cons.shp']);
  const has = (name: string): boolean => onlyTemperate.has(name.toLowerCase());

  it('uses the requested-theater SHP when it IS present (byte-identical to no fallback)', () => {
    // Temperate is present -> no fallback taken.
    expect(resolveShpNameWithFallback('NAPOWR', '', 'temperate', has)).toBe('ngpowr.shp');
  });

  it('falls back to temperate when the urban building SHP is absent', () => {
    // Requested urban -> nupowr.shp absent -> falls back to the temperate ngpowr.shp (present).
    expect(resolveShpName('NAPOWR', '', 'urban')).toBe('nupowr.shp'); // the (missing) primary
    expect(resolveShpNameWithFallback('NAPOWR', '', 'urban', has)).toBe('ngpowr.shp');
    expect(resolveShpNameWithFallback('NACNST', '', 'urban', has)).toBe('ngcnst.shp');
  });

  it('returns the requested-theater name unchanged when NOTHING is shipped (preserves 404 path)', () => {
    const none = (): boolean => false;
    expect(resolveShpNameWithFallback('NAPOWR', '', 'urban', none)).toBe('nupowr.shp');
  });

  it('does not theater-vary infantry (verbatim stem, no fallback search)', () => {
    // E2 -> cons.shp regardless of theater; present, so returned as-is (never a building fallback).
    expect(resolveShpNameWithFallback('E2', 'CONS', 'urban', has)).toBe('cons.shp');
    // Even when absent, an infantry stem has no theater alternative to try.
    const noCons = (n: string): boolean => n.toLowerCase() !== 'cons.shp' && onlyTemperate.has(n.toLowerCase());
    expect(resolveShpNameWithFallback('E2', 'CONS', 'urban', noCons)).toBe('cons.shp');
  });
});

describe('resolveShpNameWithFallback — ACTIVE-ANIM / BUILDUP stems cross-theater', () => {
  // The active-anim (ngpowr_a.shp) and buildup SHPs are NewTheater-substituted exactly like the
  // body. An install may ship the temperate anim SHP but not the urban one, so on Arena (urban)
  // the anim path 404'd and the structure rendered FROZEN while the body fell back fine. The anim
  // path passes the artmd ActiveAnim stem (e.g. `napowr_a`, `narefnl1`) as the `image` arg, so
  // the SAME building-aware fallback resolves it. These pin that resolution (the FIX-1 bug).
  const onlyTemperateAnim = new Set(['ngpowr_a.shp', 'ngrefnl1.shp']);
  const hasAnim = (name: string): boolean => onlyTemperateAnim.has(name.toLowerCase());

  it('falls the urban ActiveAnim stem back to the temperate anim SHP (NAPOWR)', () => {
    // Urban primary would be nupowr_a.shp (absent) -> temperate ngpowr_a.shp.
    expect(resolveShpName('NAPOWR', 'napowr_a', 'urban')).toBe('nupowr_a.shp'); // missing primary
    expect(resolveShpNameWithFallback('NAPOWR', 'napowr_a', 'urban', hasAnim)).toBe('ngpowr_a.shp');
  });

  it('falls the urban ActiveAnim stem back for the refinery (arbitrary stem NAREFNL1 -> ngrefnl1)', () => {
    // NAREFN's ActiveAnim stem is NAREFNL1 (not `<image>_A`); urban nurefnl1.shp absent -> ngrefnl1.
    expect(resolveShpName('NAREFN', 'narefnl1', 'urban')).toBe('nurefnl1.shp'); // missing primary
    expect(resolveShpNameWithFallback('NAREFN', 'narefnl1', 'urban', hasAnim)).toBe('ngrefnl1.shp');
  });

  it('uses the requested-theater anim SHP when present (no fallback drift)', () => {
    // Temperate anim present -> byte-identical to resolveShpName, no cross-theater search.
    expect(resolveShpNameWithFallback('NAPOWR', 'napowr_a', 'temperate', hasAnim)).toBe('ngpowr_a.shp');
  });

  it('preserves the 404 path when NO anim SHP is shipped for any theater', () => {
    const none = (): boolean => false;
    expect(resolveShpNameWithFallback('NAPOWR', 'napowr_a', 'urban', none)).toBe('nupowr_a.shp');
  });
});
