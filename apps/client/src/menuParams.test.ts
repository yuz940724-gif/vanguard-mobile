import { describe, it, expect } from 'vitest';
import {
  shouldShowMenu,
  coerceMap,
  coerceDifficulty,
  randomSeed,
  clampSeed,
  MAX_SEED,
  configToSearch,
  searchToConfig,
  MENU_MAPS,
  MENU_DIFFICULTIES,
  MENU_SPEEDS,
  SPEED_MULTIPLIER,
  DEFAULT_MENU_CONFIG,
  coerceSpeed,
  coerceFogMode,
  type MenuConfig,
  resolveAssetsMode,
  defaultMapForMode,
} from './menuParams.js';

describe('shouldShowMenu', () => {
  it('shows the menu on a bare load (no ?map)', () => {
    expect(shouldShowMenu('')).toBe(true);
    expect(shouldShowMenu('?bot=0')).toBe(true);
  });

  it('boots straight into a match when a map is named (deep link)', () => {
    expect(shouldShowMenu('?map=Arena')).toBe(false);
    expect(shouldShowMenu('?map=Dustbowl&bot=1&seed=5')).toBe(false);
  });

  it('forces the menu with ?menu=1 even when a map is present (in-game return)', () => {
    expect(shouldShowMenu('?menu=1')).toBe(true);
    expect(shouldShowMenu('?menu=1&map=Arena')).toBe(true);
  });

  it('never shows the menu for the headless self-test (it drives the sim directly)', () => {
    expect(shouldShowMenu('?selftest=1')).toBe(false);
    expect(shouldShowMenu('?selftest=1&map=Dustbowl')).toBe(false);
    // selftest wins even if ?menu=1 is also present.
    expect(shouldShowMenu('?selftest=1&menu=1')).toBe(false);
  });
});

describe('coerceMap / coerceDifficulty', () => {
  it('passes known values through', () => {
    for (const m of MENU_MAPS) expect(coerceMap(m)).toBe(m);
    for (const d of MENU_DIFFICULTIES) expect(coerceDifficulty(d)).toBe(d);
  });
  it('defaults unknown/absent values', () => {
    expect(coerceMap('Nope')).toBe('Dustbowl');
    expect(coerceMap(null)).toBe('Dustbowl');
    expect(coerceDifficulty('brutal')).toBe('normal');
    expect(coerceDifficulty(null)).toBe('normal');
  });
  it('honours a FREE-mode allow-list + default (free map stems accepted, others snap to default)', () => {
    const freeMaps = ['provinggrounds', 'plains'];
    // A committed free stem passes through instead of clamping to a retail name.
    expect(coerceMap('plains', freeMaps, 'provinggrounds')).toBe('plains');
    expect(coerceMap('provinggrounds', freeMaps, 'provinggrounds')).toBe('provinggrounds');
    // An unknown/retail stem snaps to the free default (not the retail Dustbowl).
    expect(coerceMap('Dustbowl', freeMaps, 'provinggrounds')).toBe('provinggrounds');
    expect(coerceMap(null, freeMaps, 'provinggrounds')).toBe('provinggrounds');
    // Fallback defaults to the first allowed stem when omitted.
    expect(coerceMap('nope', freeMaps)).toBe('provinggrounds');
  });
});

describe('randomSeed', () => {
  it('is a non-negative 31-bit integer derived from the injected rand', () => {
    expect(randomSeed(() => 0)).toBe(0);
    expect(randomSeed(() => 0.5)).toBe(Math.floor(0.5 * 0x7fffffff));
    const s = randomSeed(() => 0.999999);
    expect(Number.isInteger(s)).toBe(true);
    expect(s).toBeGreaterThanOrEqual(0);
    expect(s).toBeLessThan(0x7fffffff);
  });
});

describe('config <-> search round-trip', () => {
  const configs: MenuConfig[] = [
    { map: 'Dustbowl', difficulty: 'normal', bot: true, seed: 1, speed: 'fastest', fogOfWar: false, assetsFree: false },
    { map: 'Arena', difficulty: 'hard', bot: false, seed: 123456, speed: 'normal', fogOfWar: true, assetsFree: false },
    { map: 'Arena', difficulty: 'easy', bot: true, seed: 0, speed: 'fast', fogOfWar: false, assetsFree: false },
  ];

  it('encodes the exact param contract the boot reads', () => {
    const s = configToSearch(configs[1]!);
    const p = new URLSearchParams(s);
    expect(p.get('map')).toBe('Arena');
    expect(p.get('difficulty')).toBe('hard');
    expect(p.get('bot')).toBe('0');
    expect(p.get('seed')).toBe('123456');
  });

  it('LOCK (classic-pure): configToSearch NEVER emits an art-mixing `hd` param', () => {
    // The old `?hd=` param let a classic (retail-install) match render committed AI
    // building art. Art is now chosen by the ASSETS mode selector ALONE: no config
    // may emit `hd`, so a START link can never mix committed art into classic.
    for (const cfg of configs) {
      expect(new URLSearchParams(configToSearch(cfg)).has('hd')).toBe(false);
    }
  });

  it('round-trips config -> search -> config identically', () => {
    for (const cfg of configs) {
      expect(searchToConfig(configToSearch(cfg))).toEqual(cfg);
    }
  });

  it('decodes a partial/garbage link into a sane clamped config', () => {
    const cfg = searchToConfig('?map=WAT&difficulty=x&bot=nope&seed=-5', () => 0.25);
    expect(cfg.map).toBe('Dustbowl');
    expect(cfg.difficulty).toBe('normal');
    // bot defaults ON unless explicitly '0'; a garbage value is truthy (not '0').
    expect(cfg.bot).toBe(true);
    // Negative/NaN seed falls back to a fresh random one from the injected rand.
    expect(cfg.seed).toBe(randomSeed(() => 0.25));
  });

  it('defaults bot ON when absent (matches boot defaults)', () => {
    const cfg = searchToConfig('?map=Arena&seed=9');
    expect(cfg.bot).toBe(true);
  });

  it('honors explicit bot=0, and IGNORES a legacy stale-link hd param', () => {
    const cfg = searchToConfig('?map=Arena&bot=0&hd=0&seed=9');
    expect(cfg.bot).toBe(false);
    // Legacy `?hd=` (pre classic-pure) decodes to nothing: no config field carries it.
    expect('hd' in cfg).toBe(false);
  });

  it('CLAMPS a large seed instead of wrapping it via >>> 0 (menu-shown seed == booted seed)', () => {
    // The old code encoded `5000000000 >>> 0` = 705032704, booting a different match than shown.
    const s = configToSearch({ map: 'Arena', difficulty: 'normal', bot: true, seed: 5000000000, speed: 'normal', fogOfWar: false, assetsFree: false });
    expect(new URLSearchParams(s).get('seed')).toBe(String(MAX_SEED));
    // And the decode agrees, so the round-trip is now stable at the clamped value.
    expect(searchToConfig(s).seed).toBe(MAX_SEED);
  });
});

describe('clampSeed', () => {
  it('pins seeds to [0, MAX_SEED]', () => {
    expect(clampSeed(0)).toBe(0);
    expect(clampSeed(123456)).toBe(123456);
    expect(clampSeed(MAX_SEED)).toBe(MAX_SEED);
    expect(clampSeed(5000000000)).toBe(MAX_SEED); // would-be >>> 0 wrap
    expect(clampSeed(-5)).toBe(0); // negatives floor to 0
    expect(clampSeed(Number.NaN)).toBe(0);
    expect(clampSeed(3.9)).toBe(3); // truncates toward zero
  });
});

// ---------------------------------------------------------------------------
// Game speed (`?speed=`): scales the LOOP's wall-time->tick conversion only.
// Sim semantics / goldens / replays are tick-indexed and speed-independent.
// ---------------------------------------------------------------------------

describe('game speed param (menu <-> URL round-trip)', () => {
  it('defaults to FASTEST — a bare link and the fresh menu both get the faster clock', () => {
    expect(DEFAULT_MENU_CONFIG.speed).toBe('fastest');
    expect(coerceSpeed(null)).toBe('fastest');
    expect(searchToConfig('?map=Dustbowl', () => 0.5).speed).toBe('fastest');
  });

  it('phase-3 lock: assets=free survives the START round-trip (and is absent by default)', () => {
    // The live-found bug: START rebuilt the URL from MenuConfig and dropped ?assets=free, so a
    // free-mode boot silently relaunched into retail (with an install mounted). The flag must
    // ride along encode->decode; a retail config must emit NO assets param (byte-identical links).
    const free = searchToConfig('?assets=free&map=provinggrounds&seed=7');
    expect(free.assetsFree).toBe(true);
    const s = configToSearch(free);
    expect(new URLSearchParams(s).get('assets'), 'START must keep the boot in free mode').toBe('free');
    expect(searchToConfig(s).assetsFree).toBe(true);
    const retail = configToSearch({ map: 'Arena', difficulty: 'normal', bot: true, seed: 7, speed: 'normal', fogOfWar: false, assetsFree: false });
    expect(new URLSearchParams(retail).has('assets')).toBe(false);
  });

  it('round-trips every preset through encode/decode', () => {
    for (const speed of MENU_SPEEDS) {
      const s = configToSearch({ map: 'Arena', difficulty: 'hard', bot: true, seed: 7, speed, fogOfWar: false, assetsFree: false });
      expect(new URLSearchParams(s).get('speed')).toBe(speed);
      expect(searchToConfig(s).speed).toBe(speed);
    }
  });

  it('clamps garbage to the default instead of leaking an unknown value to the loop', () => {
    expect(coerceSpeed('ludicrous')).toBe('fastest');
    expect(coerceSpeed('')).toBe('fastest');
    expect(searchToConfig('?speed=99', () => 0.5).speed).toBe('fastest');
  });

  it('multipliers are the tuned ladder: normal 1x < fast 2x < fastest 3x (default)', () => {
    expect(SPEED_MULTIPLIER.normal).toBe(1);
    expect(SPEED_MULTIPLIER.fast).toBe(2);
    expect(SPEED_MULTIPLIER.fastest).toBe(3); // user-tuned: 2x still read as slow
    // Every preset must survive the loop's deep-link guard unchanged (cap is 4).
    for (const sp of MENU_SPEEDS) expect(SPEED_MULTIPLIER[sp]).toBeLessThanOrEqual(4);
  });
});

// ---------------------------------------------------------------------------
// Fog of war (`?fog=`): shroud (retail default) / full (opt-in) / off (debug).
// The menu checkbox is the fog=full opt-in; a bare link is shroud.
// ---------------------------------------------------------------------------

describe('fog mode param (menu <-> URL round-trip)', () => {
  it('DEFAULTS to shroud: absent ?fog resolves to shroud (retail parity — not the old full)', () => {
    // The load-bearing default. If this mutates to 'full', a bare skirmish runs the old
    // enemy-hidden-on-explored-ground behaviour and the enemy-draw lock in fog.test.ts goes RED.
    expect(coerceFogMode(null)).toBe('shroud');
    expect(coerceFogMode('shroud')).toBe('shroud');
    expect(coerceFogMode('garbage')).toBe('shroud');
    expect(DEFAULT_MENU_CONFIG.fogOfWar).toBe(false);
  });

  it('maps the debug + opt-in params: ?fog=0 -> off, ?fog=full -> full (legacy ?fog=1 too)', () => {
    expect(coerceFogMode('0')).toBe('off');
    expect(coerceFogMode('off')).toBe('off');
    expect(coerceFogMode('full')).toBe('full');
    expect(coerceFogMode('1')).toBe('full');
  });

  it('CHECKBOX -> ?fog=full: the menu box only encodes the full opt-in', () => {
    const checked = configToSearch({
      map: 'Arena', difficulty: 'normal', bot: true, seed: 3, speed: 'fastest', fogOfWar: true, assetsFree: false,
    });
    expect(new URLSearchParams(checked).get('fog')).toBe('full');
    expect(coerceFogMode(new URLSearchParams(checked).get('fog'))).toBe('full');
  });

  it('UNCHECKED emits NO fog param (bare link -> shroud default), and round-trips to false', () => {
    const unchecked = configToSearch({
      map: 'Arena', difficulty: 'normal', bot: true, seed: 3, speed: 'fastest', fogOfWar: false, assetsFree: false,
    });
    expect(new URLSearchParams(unchecked).has('fog')).toBe(false);
    expect(coerceFogMode(new URLSearchParams(unchecked).get('fog'))).toBe('shroud');
    expect(searchToConfig(unchecked).fogOfWar).toBe(false);
  });

  it('decodes fogOfWar from the URL: full -> true, absent/off -> false', () => {
    expect(searchToConfig('?map=Arena&fog=full&seed=1').fogOfWar).toBe(true);
    expect(searchToConfig('?map=Arena&seed=1').fogOfWar).toBe(false);       // absent -> shroud -> unchecked
    expect(searchToConfig('?map=Arena&fog=0&seed=1').fogOfWar).toBe(false); // off (debug) -> unchecked
  });
});

describe('ASSETS mode selector rules (menu Classic vs Original)', () => {
  it('resolveAssetsMode: no install forces Original; no free maps forces Classic; else user choice', () => {
    // No install mounted -> Original is the only playable mode, whatever was requested.
    expect(resolveAssetsMode(false, false, 3)).toBe(true);
    expect(resolveAssetsMode(true, false, 0)).toBe(true);
    // Install present but nothing committed -> Classic only (pure-retail back-compat).
    expect(resolveAssetsMode(true, true, 0)).toBe(false);
    // Both viable -> the user's choice stands, both ways.
    expect(resolveAssetsMode(true, true, 3)).toBe(true);
    expect(resolveAssetsMode(false, true, 3)).toBe(false);
  });

  it('defaultMapForMode: Original picks the committed default (else first); Classic the first retail stem', () => {
    expect(defaultMapForMode(true, ['provinggrounds', 'plains'], 'provinggrounds')).toBe('provinggrounds');
    expect(defaultMapForMode(true, ['plains', 'straits'], null)).toBe('plains');
    expect(defaultMapForMode(false, ['provinggrounds'], 'provinggrounds')).toBe('Dustbowl');
    expect(defaultMapForMode(true, [], null)).toBe('Dustbowl'); // degenerate: no free maps
  });
});
