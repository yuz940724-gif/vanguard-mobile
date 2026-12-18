// Pure menu <-> URL param round-trip logic (no DOM) — unit tested.
//
// The start screen collects a match config (map, difficulty, bot, seed) and
// turns it into the SAME query params the param-driven boot already understands, so a
// deep link and a menu START are byte-identical entry points. This module owns the two
// pure halves: deciding WHETHER to show the menu, and encoding a config to a query
// string (+ decoding one back for pre-filling the menu from a link). Keeping it DOM-
// free lets the round-trip be tested without a browser.

/** The RETAIL maps the picker offers by default. Stems match the RA2_DIR packages (see net.ts). */
export const MENU_MAPS = ['Dustbowl', 'Arena'] as const;
/**
 * A map stem. Widened from the retail `MENU_MAPS` union to a bare string so FREE-mode original
 * stems (served by /assets/maps, e.g. `provinggrounds`) are also valid config values — the menu
 * offers whichever list the server reports. Retail behaviour is unchanged (MENU_MAPS is the
 * default allow-list everywhere {@link coerceMap} is called without an override).
 */
export type MenuMap = string;

/** The difficulty presets the bot understands (mirrors readBotConfig in main.ts). */
export const MENU_DIFFICULTIES = ['easy', 'normal', 'hard'] as const;
export type MenuDifficulty = (typeof MENU_DIFFICULTIES)[number];

/**
 * Game-speed presets (`?speed=`). The sim's PER-TICK semantics are untouched — speed only
 * scales how fast wall-time is converted into ticks in the client loop (startLoop), exactly
 * like RA2's game-speed slider scales its frame rate. Determinism, goldens, and replays are
 * tick-indexed and therefore speed-independent.
 *   normal  = 15 ticks/s (the original engine pace)
 *   fast    = 30 ticks/s (retail RA2's competitive speed-6 feel)
 *   fastest = 45 ticks/s (the DEFAULT — user feedback: even 30 read as slow)
 */
export const MENU_SPEEDS = ['normal', 'fast', 'fastest'] as const;
export type MenuSpeed = (typeof MENU_SPEEDS)[number];

/** Wall-time multiplier per speed preset (applied to the loop accumulator). */
export const SPEED_MULTIPLIER: Record<MenuSpeed, number> = { normal: 1, fast: 2, fastest: 3 };

/**
 * Fog-of-war render mode (`?fog=`). The SIM always computes BOTH fog grids (explored + visible)
 * and hashes them — this only chooses how the CLIENT renders them, so it never touches
 * determinism, goldens, or replays.
 *   shroud = RETAIL RA2 DEFAULT (the lobby "Fog of War" box is OFF): unexplored cells stay black
 *            shroud; explored cells render FULL-BRIGHT and enemy units on that ground DRAW (the
 *            adapter maps explored -> Visible). This is the default when `?fog` is absent.
 *   full   = classic explored-memory fog (OPT-IN): explored terrain is bright but enemy units are
 *            drawn ONLY in currently-visible cells (the old default behaviour). `?fog=full`.
 *   off    = whole map revealed, no shroud (the debug reveal). `?fog=0`.
 */
export const FOG_MODES = ['shroud', 'full', 'off'] as const;
export type FogMode = (typeof FOG_MODES)[number];

/**
 * Resolve the `?fog=` param to a {@link FogMode}. The contract:
 *   * `0` (or `off`)      -> off   (the pre-existing `?fog=0` debug reveal — UNCHANGED)
 *   * `full` (or `1`)     -> full  (opt-in explored-memory fog; legacy `?fog=1` "on" == full)
 *   * absent / `shroud` / anything else -> shroud  (the NEW retail-parity default)
 * Pure + total; the ONE place the URL fog contract is decided so the menu, boot, and tests agree.
 */
export function coerceFogMode(value: string | null): FogMode {
  if (value === '0' || value === 'off') return 'off';
  if (value === 'full' || value === '1') return 'full';
  return 'shroud';
}

/** A full match configuration the menu produces + the boot consumes. */
export interface MenuConfig {
  readonly map: MenuMap;
  readonly difficulty: MenuDifficulty;
  /** Enemy bot enabled (`?bot=1`) vs an idle enemy (`?bot=0`). */
  readonly bot: boolean;
  /** The bot rng seed (`?seed=<n>`); a random default keeps runs varied. */
  readonly seed: number;
  /** Game-speed preset (`?speed=`) — wall-clock tick rate; sim semantics unchanged. */
  readonly speed: MenuSpeed;
  /**
   * Fog of war ON (`?fog=full`, the classic explored-memory fog) vs OFF (shroud-only, the retail
   * default — no fog param). The menu's "Fog of war" checkbox is UNCHECKED by default, matching
   * RA2's lobby. `off` (`?fog=0`) is a debug-only reveal not reachable from the menu.
   */
  readonly fogOfWar: boolean;
  /**
   * Free-assets mode (`?assets=free`): the boot consumes only committed/original art+data
   * (no EA install). Not a visible menu control — the flag rides along from the page URL so
   * a START navigation stays in free mode (dropping it silently rebooted into retail; found
   * live in phase 3). Absent by default: retail links stay byte-identical.
   */
  readonly assetsFree: boolean;
}

/** The menu's out-of-the-box defaults (random seed supplied by the caller). */
export const DEFAULT_MENU_CONFIG: Omit<MenuConfig, 'seed'> = {
  map: 'Dustbowl',
  difficulty: 'normal',
  bot: true,
  // Default FASTEST (45 ticks/s = 3x): the original 15/s read as sluggish and even 2x still
  // felt slow in play — 3x is the tuned default. `?speed=fast` gives the retail speed-6 feel
  // (30/s); `?speed=normal` restores the original pace.
  speed: 'fastest',
  // Fog of war OFF by default (shroud-only): retail RA2's lobby ships the "Fog of War" box
  // UNCHECKED, so explored terrain stays bright and enemy units on it are visible. Checking the
  // menu box opts into `?fog=full`; the whole-map `?fog=0` reveal stays a debug-only entry point.
  fogOfWar: false,
  assetsFree: false,
};

/**
 * Should the main menu be shown for this URL? The menu is the DEFAULT front door:
 * it appears when there is NO `?map=` (a bare load) OR when `?menu=1` forces it (the
 * in-game "return to menu"). A deep link that names a map (`?map=Arena`) boots
 * straight into the match, so existing links + the selftest (`?selftest=1&map=…`)
 * bypass the menu. Pure over the search string.
 */
export function shouldShowMenu(search: string): boolean {
  const params = new URLSearchParams(search);
  // The headless self-test always bypasses the menu (it drives the sim directly).
  if (params.get('selftest') === '1') return false;
  if (params.get('menu') === '1') return true;
  return !params.has('map');
}

/**
 * Clamp an arbitrary string to a known map stem. `allowed` is the accepted set (defaults to the
 * retail {@link MENU_MAPS}); `fallback` is returned for an unknown/absent value (defaults to the
 * first allowed stem). Retail callers pass nothing and get the original Dustbowl-clamping
 * behaviour; FREE-mode boot passes the server's committed stems + default so a free map is honoured
 * exactly instead of being clamped away.
 */
export function coerceMap(
  value: string | null,
  allowed: readonly string[] = MENU_MAPS,
  fallback: string = allowed[0] ?? 'Dustbowl',
): MenuMap {
  return allowed.includes(value ?? '') ? (value as MenuMap) : fallback;
}

/** Clamp an arbitrary string to a known difficulty (defaults to normal). */
export function coerceDifficulty(value: string | null): MenuDifficulty {
  return (MENU_DIFFICULTIES as readonly string[]).includes(value ?? '')
    ? (value as MenuDifficulty)
    : 'normal';
}

/** Clamp an arbitrary string to a known game speed (defaults to fastest — see DEFAULT_MENU_CONFIG). */
export function coerceSpeed(value: string | null): MenuSpeed {
  return (MENU_SPEEDS as readonly string[]).includes(value ?? '') ? (value as MenuSpeed) : 'fastest';
}

/**
 * A pseudo-random 31-bit seed for a fresh match, so the seed field has a varied
 * default. Uses the injected `rand` (defaults to Math.random) so tests are
 * deterministic. Always a non-negative integer the bot rng accepts.
 */
export function randomSeed(rand: () => number = Math.random): number {
  return Math.floor(rand() * 0x7fffffff);
}

/** The inclusive max seed value. Seeds live in [0, MAX_SEED] — a 31-bit non-negative int. */
export const MAX_SEED = 0x7fffffff;

/**
 * Clamp an arbitrary number to a valid seed in [0, {@link MAX_SEED}]. This is the ONE place the
 * seed range is enforced, so the menu, the URL encode, and the URL decode all agree: a huge seed
 * (>= 2^31) is CLAMPED (not silently wrapped by `>>> 0`, which mangled 5e9 -> 705032704) and a
 * negative or non-finite seed floors to 0. Non-integers truncate toward zero.
 */
export function clampSeed(seed: number): number {
  if (!Number.isFinite(seed)) return 0;
  const n = Math.trunc(seed);
  if (n < 0) return 0;
  return n > MAX_SEED ? MAX_SEED : n;
}

/**
 * Encode a menu config to the query STRING the boot reads (leading `?`). The keys
 * mirror the existing param contract exactly: `map`, `difficulty`, `bot` (1/0),
 * `seed`. This is the ONE place the menu -> boot mapping is defined, so a START
 * navigation and a hand-written deep link are indistinguishable to boot().
 *
 * ASSET PURITY: there is deliberately NO art-mixing param here. Which art a match
 * uses is decided by the ASSETS mode selector ALONE (`assets=free` vs absent) —
 * classic serves pure retail install art, Original serves committed art.
 */
export function configToSearch(cfg: MenuConfig): string {
  const p = new URLSearchParams();
  p.set('map', cfg.map);
  p.set('difficulty', cfg.difficulty);
  p.set('bot', cfg.bot ? '1' : '0');
  p.set('speed', cfg.speed);
  // Fog of war: emit `fog=full` (classic explored-memory fog) ONLY when the box is checked. The
  // unchecked default emits NO fog param, so a bare link resolves to the retail shroud-only mode
  // (coerceFogMode(null) === 'shroud'). The `?fog=0` reveal is a debug entry point, never encoded here.
  if (cfg.fogOfWar) p.set('fog', 'full');
  // Clamp (NOT `>>> 0` wrap) so the encoded seed equals the one shown in the menu — a large seed
  // like 5000000000 is pinned to MAX_SEED instead of silently wrapping to a different match.
  // Free-assets mode rides along so START keeps the boot in free mode; absent in retail.
  if (cfg.assetsFree) p.set('assets', 'free');
  p.set('seed', String(clampSeed(cfg.seed)));
  return `?${p.toString()}`;
}

/**
 * Decode a query string back into a menu config, clamping every field to a valid
 * value and defaulting anything missing (so a partial/garbage link still pre-fills a
 * sane menu). `seed` falls back to a fresh random seed when absent/NaN. Pure — the
 * inverse of {@link configToSearch} for known-good inputs, and a total function for
 * arbitrary ones. The `rand` seed source is injectable for deterministic tests.
 */
export function searchToConfig(
  search: string,
  rand: () => number = Math.random,
  // The map stems this decode should honour. Callers that know the live picker contents
  // (retail + advertised free stems) MUST pass their union: the default retail list clamps
  // any free stem to 'Dustbowl', which the menu then snaps to the free DEFAULT — silently
  // losing the map the user was playing (r5 cycle-4 P2: ESC-to-menu from plains/straits
  // pre-selected provinggrounds and START booted the wrong match).
  mapAllow: readonly string[] = MENU_MAPS,
): MenuConfig {
  const p = new URLSearchParams(search);
  const seedRaw = Number.parseInt(p.get('seed') ?? '', 10);
  return {
    map: coerceMap(p.get('map'), mapAllow),
    difficulty: coerceDifficulty(p.get('difficulty')),
    // Default bot ON (matches boot's readBotConfig default) unless explicitly '0'.
    bot: (p.get('bot') ?? '1') !== '0',
    speed: coerceSpeed(p.get('speed')),
    // The menu checkbox represents fog ON == `full`; both `shroud` (default) and `off` (debug)
    // decode to an UNCHECKED box, so pre-filling from a bare link leaves fog off (retail parity).
    fogOfWar: coerceFogMode(p.get('fog')) === 'full',
    assetsFree: p.get('assets') === 'free',
    seed: Number.isFinite(seedRaw) && seedRaw >= 0 ? clampSeed(seedRaw) : randomSeed(rand),
  };
}

/**
 * Force the asset mode where only one is viable: no install mounted -> Original (free) is the
 * only playable mode; no committed free maps -> Classic is. Otherwise the user's choice stands.
 * Pure — the single place the menu's ASSETS selector availability rule is decided.
 */
export function resolveAssetsMode(
  requested: boolean,
  installAvailable: boolean,
  freeMapCount: number,
): boolean {
  if (!installAvailable) return true;
  if (freeMapCount === 0) return false;
  return requested;
}

/**
 * The stem a mode's picker should select when the current map is not in its list: Original mode
 * uses the committed default (else its first stem); Classic uses the first retail stem. Pure.
 */
export function defaultMapForMode(
  assetsFree: boolean,
  freeMaps: readonly string[],
  freeDefault: string | null,
  retailMaps: readonly string[] = MENU_MAPS,
): string {
  if (assetsFree && freeMaps.length > 0) return freeDefault ?? freeMaps[0]!;
  return retailMaps[0] ?? 'Dustbowl';
}
