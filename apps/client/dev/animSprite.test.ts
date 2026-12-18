// Unit tests for the building ACTIVE-ANIM overlay name resolution (the refinery
// "static structure" bug). The overlay SHP name is the artmd `ActiveAnim=` stem —
// arbitrary per building — NOT a hardcoded `<image>_A` suffix. These tests drive the
// REAL AssetSource.activeAnimImageFor against artmd-style fixtures and compose it with
// resolveShpName exactly as the /assets/sprite/anim route does, so a regression to the
// old `_A`-suffix logic (or a broken artmd read) fails here without needing RA2_DIR.

import { describe, expect, it } from 'vitest';
import { parseIni } from '@vanguard/formats';
import { AssetSource } from './assetSource.js';
import { resolveShpName } from './spriteCatalog.js';

// Build an AssetSource whose artIni()/rulesIni() return the given fixtures, without
// mounting a real install. activeAnimImageFor + imageStemFor only touch these two INIs.
function sourceWith(artmd: string, rulesmd = ''): AssetSource {
  // Poke the two private caches via an untyped view (intersection with a class that has
  // PRIVATE members of the same names reduces to never under strict TS).
  const src = Object.create(AssetSource.prototype) as AssetSource;
  const bag = src as unknown as { _artIni?: unknown; _rulesIni?: unknown };
  bag._artIni = parseIni(artmd);
  bag._rulesIni = parseIni(rulesmd);
  return src;
}

// Real retail artmd values (verified against the mounted install):
//   [NAPOWR] ActiveAnim=NAPOWR_A     (happens to be <image>_A)
//   [NAREFN] ActiveAnim=NAREFNL1     (NOT <image>_A — the bug)
//   [NACNST] ActiveAnim=NACNST_A, ProductionAnim=NACNST_B, IdleAnim=NACNST_C
//   [NAHAND] / [NALASR]              declare NO ActiveAnim
const ARTMD = [
  '[NAPOWR]', 'ActiveAnim=NAPOWR_A', 'Buildup=NAPOWRMK', '',
  '[NAREFN]', 'ActiveAnim=NAREFNL1', 'ActiveAnimTwo=NAREFNL2', 'SpecialAnim=NAREFNOR', 'Buildup=NAREFNMK', '',
  '[NACNST]', 'ActiveAnim=NACNST_A', 'ProductionAnim=NACNST_B', 'IdleAnim=NACNST_C', 'Buildup=NACNSTMK', '',
  '[NAHAND]', 'Buildup=NAHANDMK', '',
  '[NALASR]', 'Buildup=NALASRMK', '',
].join('\n');

describe('AssetSource.activeAnimImageFor — artmd-driven ActiveAnim stem', () => {
  const src = sourceWith(ARTMD);

  it('reads the arbitrary ActiveAnim stem, NOT an <image>_A suffix', () => {
    // The refinery bug: hardcoded `_A` derived ngrefn_a (404); artmd says NAREFNL1.
    expect(src.activeAnimImageFor('NAREFN')).toBe('NAREFNL1');
    // NAPOWR's ActiveAnim just happens to be NAPOWR_A.
    expect(src.activeAnimImageFor('NAPOWR')).toBe('NAPOWR_A');
    expect(src.activeAnimImageFor('NACNST')).toBe('NACNST_A');
  });

  it('returns "" for a building whose artmd declares no ActiveAnim', () => {
    // NAHAND / NALASR have Buildup but no ActiveAnim -> no idle overlay (route 404s).
    expect(src.activeAnimImageFor('NAHAND')).toBe('');
    expect(src.activeAnimImageFor('NALASR')).toBe('');
  });

  it('does not confuse ActiveAnim with ProductionAnim / IdleAnim / SpecialAnim', () => {
    // Only the PRIMARY ActiveAnim is surfaced today; the NACNST_B/_C and NAREFNOR chain
    // must not leak into the primary overlay (mutation guard on the key name).
    expect(src.activeAnimImageFor('NACNST')).not.toBe('NACNST_B');
    expect(src.activeAnimImageFor('NACNST')).not.toBe('NACNST_C');
    expect(src.activeAnimImageFor('NAREFN')).not.toBe('NAREFNOR');
  });
});

describe('active-anim SHP resolution (activeAnimImageFor + resolveShpName)', () => {
  const src = sourceWith(ARTMD);
  // Exactly what sendAnimSprite does for which=a: read the artmd stem, then apply the
  // building's NewTheater 2nd-char substitution.
  const animShp = (id: string, theater = 'temperate'): string | undefined => {
    const stem = src.activeAnimImageFor(id);
    return stem ? resolveShpName(id, stem, theater) : undefined;
  };

  it('resolves NAREFN to its real ngrefnl1.shp (not the 404 ngrefn_a.shp)', () => {
    expect(animShp('NAREFN')).toBe('ngrefnl1.shp');
    expect(animShp('NAREFN')).not.toBe('ngrefn_a.shp');
  });

  it('still resolves the _A-suffixed buildings correctly', () => {
    expect(animShp('NAPOWR')).toBe('ngpowr_a.shp');
    expect(animShp('NACNST')).toBe('ngcnst_a.shp');
  });

  it('NewTheater-substitutes the anim stem per theater', () => {
    // The anim stem is theater-substituted like the body (2nd char -> theater letter).
    expect(animShp('NAREFN', 'urban')).toBe('nurefnl1.shp');
    expect(animShp('NAPOWR', 'snow')).toBe('napowr_a.shp'); // snow letter 'a' keeps 'na'
  });

  it('yields no anim for a building with no ActiveAnim (route would 404)', () => {
    expect(animShp('NAHAND')).toBeUndefined();
    expect(animShp('NALASR')).toBeUndefined();
  });

  it('honours a rulesmd Image= indirection when reading ActiveAnim', () => {
    // If a building's Image points at another art section that carries the ActiveAnim,
    // imageStemFor's rulesmd->artmd indirection must find it.
    const art = ['[SHAREDIMG]', 'ActiveAnim=SHAREDIMG_A', ''].join('\n');
    const rules = ['[FOO]', 'Image=SHAREDIMG', ''].join('\n');
    const s = sourceWith(art, rules);
    expect(s.activeAnimImageFor('FOO')).toBe('SHAREDIMG_A');
  });
});
