// Vanguard playable sandbox — bootstrap.
//
// Wires the four load-bearing systems (construction / power / production /
// economy) to PIXELS: fetch rules + a real 2-player map from the Stage-1 asset
// server, build the deterministic World, spawn both MCVs at the map's waypoints,
// then run a fixed-timestep sim loop (advance at exactly TICKS_PER_SECOND) with a
// rAF-decoupled Three.js render, DOM HUD, controls, event feed, and the sim-
// isolation hash guardrail.
//
// The sim is only ever mutated through advance(orders); everything here reads
// world state or enqueues typed orders.

import { createRenderer, type UiState } from '@vanguard/render';
import { isCellExplored, type World, type Order } from '@vanguard/sim';
import { createBot, type Bot } from '@vanguard/game';
import { fetchRules, fetchMap, fetchAiDb, fetchAudioManifest, fetchAssetMaps, type LoadedMap, type AudioManifest } from './net.js';
import { buildClientAssets, currentMapName, registerFreeMaps } from './assets.js';
import { buildSandbox, worldView } from './sim.js';
import { startLoop, clampSpeed } from './loop.js';
import { InputController, LOCAL_PLAYER } from './controls.js';
import { Hud } from './hud.js';
import { MinimapView, TOPBAR_H, SIDEBAR_W } from './minimapView.js';
import { houseColorFor } from './assets.js';
import { GhostOverlay } from './ghost.js';
import { RallyOverlay } from './rallyOverlay.js';
import { SelectionOverlay } from './overlay.js';
import { runSelftest } from './selftest.js';
import { EffectsBridge } from './effects.js';
import { clientFogView } from './fog.js';
import { SoundManager } from './sound.js';
import { SoundBridge } from './soundBridge.js';
import { AttackPingQueue } from './attackPing.js';
import { AckController } from './ack.js';
import { MatchOverlay } from './matchOverlay.js';
import { MainMenu } from './menu.js';
import { shouldShowMenu, clampSeed, coerceSpeed, coerceFogMode, SPEED_MULTIPLIER } from './menuParams.js';

/** The enemy player index the sandbox bot controls (the human is LOCAL_PLAYER = 0). */
const BOT_PLAYER = 1;

/**
 * True in a Vite DEV build. `import.meta.env.DEV` is injected by Vite (true under `vite`,
 * false in a production `vite build`); the client tsconfig sets `types:["node"]` so the
 * `vite/client` ambient is absent — read it through a narrow cast rather than pull the
 * whole ambient in. Defaults to false (production-safe) when the field is missing.
 */
function isDevBuild(): boolean {
  const env = (import.meta as unknown as { env?: { DEV?: boolean } }).env;
  return env?.DEV === true;
}

/**
 * Read the bot config from the URL. `?bot=1` (default) enables the enemy bot;
 * `?bot=0` disables it (idle enemy). `?seed=<n>` seeds the bot's OWN rng (default
 * 1) so a run is reproducible; `?difficulty=easy|normal|hard` picks the preset.
 */
export function readBotConfig(params: URLSearchParams): { enabled: boolean; seed: number; difficulty: string } {
  const enabled = (params.get('bot') ?? '1') !== '0';
  // clampSeed is the ONE place the seed range is enforced (menuParams), so a hand-written deep link
  // and a menu START navigation are indistinguishable: a huge seed clamps to MAX_SEED (not `>>> 0`
  // wrap), a negative seed floors to 0. A MISSING/non-numeric seed keeps the historical default 1.
  const seedRaw = Number.parseInt(params.get('seed') ?? '', 10);
  const seed = Number.isFinite(seedRaw) ? clampSeed(seedRaw) : 1;
  const difficulty = params.get('difficulty') ?? 'normal';
  return { enabled, seed, difficulty };
}

/**
 * Mount the start-screen menu (the bare-load / ?menu=1 path). The menu overlays the
 * title art; on START it navigates the page to the chosen query params, which re-runs
 * boot() on the param-driven path (a full reload — the cleanest way to guarantee the
 * old world/renderer/audio are torn down before a new match starts). The loading
 * banner + art are hidden while the menu owns the screen.
 */
function mountMenu(
  maps?: readonly string[],
  assetInfo?: { installAvailable: boolean; freeMaps: readonly string[]; freeDefault: string | null },
): void {
  // Hide the loading banner (the menu draws its own title art + panel).
  const loading = document.getElementById('loading');
  if (loading) loading.style.display = 'none';
  const mount = document.getElementById('menu') ?? document.body;
  // `maps` is the FREE-mode committed stem list when the server FORCES free mode; `assetInfo`
  // carries the /assets/maps advertisement so the menu can offer the Classic/Original selector
  // whenever BOTH an install and committed free maps exist.
  new MainMenu(
    mount,
    (search) => {
      // A full navigation: sets ?map=…&… and reloads into the param-driven boot.
      location.search = search;
    },
    // Omitting (undefined) makes MainMenu use its retail default (MENU_MAPS) — retail unchanged.
    maps,
    assetInfo,
  );
}

/**
 * Wire ESC in-game to return to the main menu, after a confirm dialog (so a stray key
 * never abandons a match). Returning to the menu is a navigation to `?menu=1` (a
 * reload into {@link mountMenu}); we carry the CURRENT match config forward so the
 * menu re-opens pre-filled with what was being played. Render-only — never touches the
 * sim. Called once the match is running.
 */
function installEscToMenu(world: World): void {
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    // Once the match is OVER there is nothing to abandon, so skip the "the current match
    // will end" confirm and return to the menu directly. A still-running match keeps the
    // guard so a stray key never drops the player out mid-game.
    if (!world.game.global.matchOver && !confirm('Return to the main menu? The current match will end.')) return;
    const p = new URLSearchParams(location.search);
    p.set('menu', '1');
    location.search = `?${p.toString()}`;
  });
}

/**
 * Round-4 c1 (loop/worker lifecycle): stop the sim loop when the page is hidden for
 * navigation, and never resume a bfcache-restored page over its frozen worker.
 *
 * Every in-app teardown is a full navigation (menu START, ESC-to-menu), which normally
 * destroys the JS realm — but a bfcache-eligible navigation FREEZES the page instead,
 * heartbeat Worker included. Restoring it (`pageshow` with `persisted`) would thaw a live
 * worker over a stale world alongside whatever the restored document thinks is running —
 * the "two loops on one page" class. `pagehide` stops the loop (terminating the worker
 * makes the page bfcache-safe AND harmless if restored); a persisted `pageshow` hard-reloads
 * into a clean boot. Exported for tests; pure over its two narrow dependencies.
 */
export function installLoopTeardown(
  loop: { stop(): void },
  win: {
    addEventListener(type: string, fn: (e: { persisted?: boolean }) => void): void;
    location: { reload(): void };
  },
): void {
  win.addEventListener('pagehide', () => loop.stop());
  win.addEventListener('pageshow', (e) => {
    if (e.persisted) win.location.reload();
  });
}

/**
 * Play the "Battle control online." match-start EVA line ONCE, after the audio context unlocks.
 *
 * Browsers gate audio behind a first user gesture, so the line is played on the first
 * pointerdown/keydown (the same gesture that unlocks the SoundManager). A closure latch fires it
 * exactly once and the listeners remove themselves, so it never repeats mid-match. Each match is a
 * full page reload (menu->match), so a fresh boot()/latch per match means menu->match->menu->match
 * announces once per match, never carrying state across. Graceful no-op when audio is unavailable
 * or the manifest omits the BattleControlOnline key (playEva drops an empty/unmapped name).
 */
function playBattleControlOnline(sound: SoundManager, manifest: AudioManifest | undefined): void {
  const name = manifest?.eva['BattleControlOnline'];
  if (!name) return;
  let fired = false;
  const fire = (): void => {
    if (fired) return;
    fired = true;
    window.removeEventListener('pointerdown', fire);
    window.removeEventListener('keydown', fire);
    sound.playEva(name);
  };
  window.addEventListener('pointerdown', fire);
  window.addEventListener('keydown', fire);
}

/** Show a fatal error prominently (asset server down, RA2_DIR unset, etc.). */
function fatal(message: string): void {
  const el = document.getElementById('boot');
  if (el) {
    el.className = 'boot err';
    el.textContent = message;
  }
  console.error(message);
}

/**
 * Surface WebGL context loss to the player. Without this, a GPU reset/driver update
 * mid-match silently no-ops three.js rendering: the iso viewport freezes on its last
 * frame while the sim (worker heartbeat) and the 2D minimap keep running — a
 * confusing half-alive screen whose only recovery is a reload the player has to
 * guess at. three.js preventDefaults `webglcontextlost` itself, so the browser MAY
 * restore the context; the banner tells the player what happened either way and
 * clears itself if `webglcontextrestored` arrives. Exported for unit tests.
 */
export function installContextLossBanner(canvas: HTMLCanvasElement, doc: Document): void {
  let banner: HTMLElement | null = null;
  canvas.addEventListener('webglcontextlost', () => {
    if (!banner) {
      banner = doc.createElement('div');
      banner.id = 'gl-lost-banner';
      banner.style.cssText =
        'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:300;' +
        'background:#7a1111;color:#fff;padding:8px 16px;border-radius:4px;' +
        'font:14px system-ui,sans-serif;pointer-events:none;';
      doc.body.appendChild(banner);
    }
    banner.textContent =
      'Graphics device lost — waiting for the browser to recover… reload the page if this persists.';
    banner.style.display = 'block';
  });
  canvas.addEventListener('webglcontextrestored', () => {
    if (banner) banner.style.display = 'none';
  });
}

async function boot(): Promise<void> {
  const params = new URLSearchParams(location.search);

  // Headless self-test path: run scripted ticks in the browser console and stop.
  // (selftest carries ?map=… so it always bypasses the menu.)
  if (params.get('selftest') === '1') {
    await runSelftest();
    return;
  }

  // START SCREEN: the DEFAULT front door. On a bare load (no ?map) or ?menu=1, show the
  // main menu over the title art instead of booting straight into a match. START
  // navigates to the param-driven boot with the chosen config, so deep links (?map=…)
  // still boot directly and the menu is just a param builder. Mounted before any asset
  // work so it appears instantly.
  // Discover the server's map mode once (free vs retail) so BOTH the menu picker and the
  // param-driven boot honour the right map set. Tolerant: fetchAssetMaps falls back to a
  // retail-shaped result on any error, so this never breaks the start screen. In free mode we
  // register the committed original stems so currentMapName() honours a free map by exact stem.
  const assetMaps = await fetchAssetMaps();
  const freeMapList =
    assetMaps.free && assetMaps.maps.length > 0 && assetMaps.default ? assetMaps.maps : undefined;
  if (freeMapList && assetMaps.default) registerFreeMaps(freeMapList, assetMaps.default);

  if (shouldShowMenu(location.search)) {
    mountMenu(freeMapList, {
      installAvailable: assetMaps.installAvailable,
      freeMaps: assetMaps.freeMaps,
      freeDefault: assetMaps.freeDefault,
    });
    return;
  }

  const bootEl = document.getElementById('boot')!;
  const mapName = currentMapName();
  const botCfg = readBotConfig(params);
  bootEl.textContent = `Loading rules + map '${mapName}' from /assets …`;

  let rules;
  let map: LoadedMap;
  let aiDb;
  let audioManifest: AudioManifest | undefined;
  try {
    // The AI database is only needed when the bot is enabled. The audio manifest is
    // optional — a failed audio fetch leaves the game silent, never breaks the boot.
    [rules, map, aiDb, audioManifest] = await Promise.all([
      fetchRules(),
      fetchMap(mapName),
      botCfg.enabled ? fetchAiDb() : Promise.resolve(undefined),
      fetchAudioManifest().catch(() => undefined),
    ]);
  } catch (err) {
    fatal(
      `Failed to load assets: ${(err as Error).message}\n\n` +
        'Start the dev server with your install path, e.g.:\n' +
        '  RA2_DIR=/path/to/ra2 npm run dev --workspace @vanguard/client',
    );
    return;
  }

  bootEl.textContent = 'Converting sprites + terrain …';
  let clientAssets;
  try {
    clientAssets = await buildClientAssets(rules, map);
  } catch (err) {
    fatal(`Failed to build render assets: ${(err as Error).message}`);
    return;
  }

  // Build the deterministic world (spawns both MCVs at waypoints 0/1).
  const { world, spawns } = buildSandbox(map, rules);

  // The enemy bot (player 1). It reads the world (read-only) and submits the SAME
  // typed orders a human does; the loop merges them into each tick's order batch.
  // Its OWN seed comes from the URL so a match is reproducible. It never touches the
  // world outside advance() — mirroring the sim-isolation contract the loop guards.
  let bot: Bot | undefined;
  if (botCfg.enabled && aiDb !== undefined) {
    bot = createBot({
      playerIndex: BOT_PLAYER,
      seed: botCfg.seed,
      rules,
      aiDb,
      aiProfile: botCfg.difficulty,
    });
  }

  // Set up the canvas + renderer.
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const overlay = document.getElementById('overlay') as HTMLElement;
  const cssSize = fitCanvas(canvas);
  const renderer = createRenderer(canvas, clientAssets.renderAssets);
  renderer.resize(cssSize.width, cssSize.height);
  // The #game canvas is full-window (inset:0) but the HUD occludes a TOPBAR_H top bar and a
  // SIDEBAR_W right rail. Give the renderer that inset so centerOnCell (minimap click-to-jump,
  // base/group/event/bookmark/spawn jumps) centers on the VISIBLE sub-rect, not the full canvas.
  // Set BEFORE the spawn centering below so the initial jump is already visible-centered. Constants
  // are shared from minimapView.ts (kept in sync with #topbar height / #sidebar width in style.css).
  renderer.setViewInset(TOPBAR_H, SIDEBAR_W, 0, 0);
  installContextLossBanner(canvas, document);
  // Center on the local player's spawn.
  const mine = spawns.find((s) => s.player === LOCAL_PLAYER);
  if (mine) renderer.centerOnCell(mine.cellX, mine.cellY);

  // Controls + HUD + ghost. Thread the LOCAL player's fog gate (explored predicate) into the
  // controller so the harvest cursor and the Harvest order never leak ore under never-scouted
  // shroud (an intel leak). With `?fog=0` the whole map reads as explored, so the gate is a no-op
  // and harvesting behaves exactly as it did before fog. Reads the hashed fog grids only.
  //
  // FOG MODE: `?fog` absent -> "shroud" (retail default: bright explored terrain WITH enemies drawn
  // on it); `?fog=full` -> classic explored-memory fog (enemies hidden on remembered ground);
  // `?fog=0` -> off (reveal all). The harvest gate keys on EXPLORED in both shroud + full (a no-op in
  // off), so it is unchanged by the mode split.
  const fogMode = coerceFogMode(params.get('fog'));
  const fogEnabled = fogMode !== 'off';
  const inputFogGate = {
    isCellExplored: (x: number, y: number): boolean =>
      !fogEnabled || isCellExplored(world, LOCAL_PLAYER, x, y),
  };
  const input = new InputController(world, renderer, canvas, inputFogGate);
  const hud = new Hud(document.getElementById('hud')!, input, bot !== undefined);
  // Wire the sidebar tab hotkeys (Q/W/R) to the HUD's tab focus now that both exist.
  input.onFocusTab = (kind) => hud.focusTab(kind);
  const minimap = new MinimapView(hud.minimapMount, map, renderer, houseColorFor);
  const ghost = new GhostOverlay(overlay, renderer, input);
  const rallyOverlay = new RallyOverlay(overlay, renderer, input);
  const selectionOverlay = new SelectionOverlay(overlay, input, canvas);

  // Fade out the whole loading screen (title art + banner), not just the banner.
  const loading = document.getElementById('loading');
  if (loading) {
    loading.classList.add('done');
    // Remove from the DOM after the CSS fade so it never eats pointer events.
    setTimeout(() => loading.remove(), 650);
  }

  window.addEventListener('resize', () => {
    const s = fitCanvas(canvas);
    renderer.resize(s.width, s.height);
  });

  const view = worldView(world);
  // FOG OF WAR (Stage 3): shroud-only by default (retail parity); `?fog=full` opts into classic
  // explored-memory fog; `?fog=0` disables it for debugging (reveals the whole map, no shroud). The
  // view reads the LOCAL player's sim fog grids each frame. The SAME view drives the minimap below.
  const fog = clientFogView(world, LOCAL_PLAYER, fogMode);
  // cycle-23 P2: the inspected-enemy panel gates on the SAME mode-aware view the renderer draws
  // with, so a fogged-out enemy stops streaming live HP into the HUD (see hud.updateSelected).
  hud.setFogView(fog);
  // The RENDER-facing selection unions the inspected enemy id (Feature 3) into the own-selected
  // set each frame, so a left-clicked enemy highlights. `selected` is a live GETTER (not the raw
  // Set) so the union is recomputed per render; order paths read input.selected directly and so
  // never command the inspected enemy.
  const uiState: UiState = {
    get selected() {
      return input.renderSelection();
    },
    fog,
    localPlayer: LOCAL_PLAYER,
  };
  // Fog the RADAR the same way the viewport is fogged: hand the minimap the LOCAL player's
  // live fog view so it dims explored cells, blacks out unexplored ones, and hides enemy
  // dots outside sight. Without this the minimap stays on MINIMAP_NO_FOG (a maphack: it
  // paints full-brightness terrain and every enemy dot while the world is shrouded). The
  // FogView is structurally a MinimapFog (both are { enabled; cellState }); when fog is off
  // (`?fog=0`) `enabled` is false and the minimap behaves exactly as the no-fog default.
  minimap.setFog(fog);

  // Combat VFX: bridge the sim's (unhashed) combat events to the renderer's pooled
  // effect system each frame. Read-only over the sim — spawns muzzle flashes,
  // tracers, and explosions from ShotFired / ProjectileImpact / death events.
  // Fog-gate the VFX to the LOCAL player's sight: an enemy fight in the shroud must not leak its
  // muzzle flashes / tracers / explosions through fog. `?fog=0` (fogEnabled false) skips the gate.
  const effectsBridge = new EffectsBridge(renderer.effects, renderer.effectArt, {
    localPlayer: LOCAL_PLAYER,
    fogEnabled,
    mode: fogMode,
  });

  // AUDIO: WebAudio manager (no-op if unavailable), event->sound bridge, and unit
  // acknowledgements. All read-only over the sim. The manifest may be undefined (audio
  // fetch failed / RA2_DIR unset) — everything then degrades to silence.
  const sound = new SoundManager();
  sound.unlockOnGesture(window);
  // Fog-gate positional SFX the same way the VFX bridge is gated (same config): impacts and
  // enemy building explosions in the shroud must not leak audio intel. `?fog=0` skips the gate.
  // Attack-ping queue (Feature 2): the SoundBridge pushes fog-gated base-under-attack pings into
  // it (throttled by the EVA cooldown) and the minimap flashes decaying red blips for them. Pure
  // render-side wall-clock state — no sim coupling. Always created so pings work even if the audio
  // manifest is absent... but the pusher lives in SoundBridge, so it only fills when audio resolved.
  const attackPings = new AttackPingQueue();
  minimap.setPingQueue(attackPings);
  const soundBridge = audioManifest
    ? new SoundBridge(sound, audioManifest, LOCAL_PLAYER, { localPlayer: LOCAL_PLAYER, fogEnabled, mode: fogMode }, attackPings)
    : undefined;
  const ack = audioManifest ? new AckController(sound, audioManifest, LOCAL_PLAYER) : undefined;
  // Start the music (lower gain, muteable; respects the persisted mute). Accept BOTH manifest
  // shapes: a `playlist` array (the new jukebox — play each track once, advance + wrap) or the
  // legacy single `music` string (loop it). The running server may still serve the old shape, so
  // read `playlist` defensively (net.ts's AudioManifest type predates the field).
  const playlist = (audioManifest as { playlist?: string[] } | undefined)?.playlist;
  if (playlist && playlist.length > 0) sound.playPlaylist(playlist);
  else if (audioManifest?.music) sound.playMusic(audioManifest.music);
  // BATTLE CONTROL ONLINE: the match-start line, spoken ONCE per match after the audio context
  // unlocks (browsers gate audio behind a first gesture). We fire it on the first gesture that
  // unlocks audio; a fresh boot() runs per match (menu->match is a full page reload), so a plain
  // per-boot latch guards against a double-fire within one match. Graceful no-op when the manifest
  // omits the key (eva() drops an unmapped event) or audio never unlocks.
  playBattleControlOnline(sound, audioManifest);
  // Give the HUD the sound handle so its speaker button + M key can mute/unmute, plus the audio
  // manifest so it can voice the "New construction options" EVA on a prereq unlock (Feature 3).
  hud.attachSound(sound, audioManifest);

  // MATCH-OVER overlay: full-screen VICTORY!/DEFEAT banner + end stats, raised once the sim
  // latches world.game.global.matchOver. Read-only over the sim; the loop keeps running after
  // (spectate) and the overlay offers a "continue watching" dismiss. It plays the local player's
  // victory/defeat EVA line when the audio manifest resolved one. Mounted in #hud so its dismiss
  // button receives clicks (the #hud root is pointer-events:none but its buttons are auto).
  const matchOverlay = new MatchOverlay(
    document.getElementById('hud')!,
    LOCAL_PLAYER,
    sound,
    audioManifest,
  );
  // cycle-18 P2: keep the '?' help modal and the VICTORY!/DEFEAT banner mutually exclusive —
  // the banner is the top-most surface (z 245 > help 240). '?' won't OPEN help while the banner
  // shows (guard in controls), and the per-frame force-close below shuts a help modal that was
  // already open when the match ended. After "Continue watching" (dismiss) help works normally.
  input.matchOverVisible = () => matchOverlay.visible();

  const render = (w: World): void => {
    input.updateCamera();
    input.updatePlacement();
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    // Pump new combat events into effects BEFORE the draw so this frame shows them.
    // Uses the same wall-clock the renderer animates effects on.
    effectsBridge.pump(w, nowMs);
    // Pump the same events into sound, and ack the current selection.
    // soundBridge.pump moved to the loop's onTick (round-4 c10 P2): the radar attack-ping and
    // EVA alert lines are STATEFUL notifications, not per-frame cosmetics — pumping them on the
    // render cadence lost them under rAF starvation (the c1 class). VFX (effectsBridge) stays
    // render-driven: stale explosions have no value once the frame that missed them is gone.
    ack?.onFrame(w, input.selected);
    renderer.render(view, uiState);
    ghost.update(w);
    rallyOverlay.update(w);
    selectionOverlay.update();
    hud.update(w);
    minimap.update(w);
    matchOverlay.update(w);
    // cycle-18 P2: a help modal open at the moment the banner raises would sit invisibly under
    // it (z 240 < 245) while modally swallowing all hotkeys — force it closed while the banner
    // is on screen. Once dismissed (spectate), visible() is false and help works normally.
    if (matchOverlay.visible() && input.helpOpen) input.helpOpen = false;
  };

  // Dev/QA handle: read-only introspection + the same order entry points the UI
  // uses. Lets automated visual QA drive the game deterministically when raw
  // synthetic mouse events are unreliable. Dev server only (vite strips nothing,
  // but production builds don't ship the dev asset plugin anyway).
  (globalThis as Record<string, unknown>)['__game'] = {
    world,
    renderer,
    input,
    pickCell: (px: number, py: number) => renderer.pickCell(px, py),
    entities: () => [...world.entities.valuesInOrder()].map((e) => ({
      id: e.id, type: world.types.nameOf(e.typeId), owner: e.owner, cellX: e.cellX, cellY: e.cellY, hp: e.hp, state: e.state,
    })),
  };

  // MATCH-OVER / SPECTATE (documented): the loop keeps advancing the sim AFTER match over — the
  // match-over overlay is raised but the world keeps simulating so the player can spectate the
  // mop-up. The human's orders are still collected and submitted every tick; the SIM decides
  // whether to honor them — a NON-defeated local player (e.g. the winner mopping up, or a
  // still-alive player after another was eliminated) has its orders applied, while a DEFEATED
  // local player has them deterministically rejected in advance() Phase A. No client-side gating
  // is needed here; the sim's per-player `defeated` latch is the single source of truth.
  const loop = startLoop(world, {
    takePendingOrders: (): Order[] => {
      const human = input.takePendingOrders();
      // Move/attack acknowledgement for the local player's issued orders (render-side).
      if (human.length > 0) ack?.onOrders(world, human);
      // The bot is a PLAYER: it reads the current world and emits its own player's
      // orders, collected here and merged with the human's into this tick's batch.
      // advance() sorts by (playerIndex, orderIndex), so concatenating two players'
      // already-indexed order streams is a valid submission.
      if (bot === undefined) return human;
      const botOrders = bot.onTick(world);
      return botOrders.length === 0 ? human : [...human, ...botOrders];
    },
    render,
    // Round-4 c1 P1 (event loss under render starvation): the worker heartbeat advances the sim
    // at full rate in hidden/occluded tabs while rAF is suspended, so events can enter AND leave
    // the sim's 512-ring without any render frame ever seeing them. Every STATEFUL event consumer
    // (feed rows, match-over stats, reject banner, Space jump-to-event) must therefore fold on
    // the TICK cadence, not the render cadence. Folds are absolute-cursor incremental (O(new
    // events) per tick; O(0) when render also calls them) and run on the main thread (the worker
    // only posts the heartbeat), so DOM appends here are safe. Cosmetic per-frame consumers
    // (VFX/audio pumps) intentionally stay render-driven — stale explosions have no value.
    onTick: (w: World): void => {
      hud.foldEvents(w);
      matchOverlay.fold(w);
      input.scanEventLocation();
      // Round-4 c10 P2: sound/ping events fold at TICK cadence too — the worker keeps ticking in
      // hidden tabs (audio still plays there; the radar ping must be queued when rAF resumes).
      // Wall-clock throttles inside pump are cadence-independent; the absolute event cursor makes
      // any extra call O(0).
      soundBridge?.pump(w, typeof performance !== 'undefined' ? performance.now() : Date.now());
    },
  },
  // PERF: the pre/post-render hashWorld guardrail runs TWO full world hashes every frame.
  // Keep it in dev (catches render-layer sim mutation), but skip it in production builds so
  // the shipped game does not pay a double-hash per frame. `import.meta.env` is Vite-injected;
  // read it defensively (types:["node"] omits the vite/client ambient) — undefined -> dev-off.
  isDevBuild(),
  // GAME SPEED (`?speed=normal|fast|fastest`, default fastest): scales wall-time -> ticks in the
  // loop only. Sim semantics/goldens/replays are tick-indexed and unaffected. The menu writes the
  // param via configToSearch; coerceSpeed clamps hand-written links; clampSpeed guards the number.
  clampSpeed(SPEED_MULTIPLIER[coerceSpeed(new URLSearchParams(location.search).get('speed'))]));
  // Round-4 c1 (lifecycle): every teardown today is a full navigation (menu START / ESC-to-menu),
  // but the heartbeat WORKER survives into the bfcache — a restored page (pageshow persisted)
  // would resume a live worker over a stale world next to the fresh boot's, i.e. two loops on one
  // page. Stop the loop on pagehide; on a bfcache RESTORE do a hard reload into a clean boot.
  installLoopTeardown(loop, window);

  // ESC returns to the main menu (confirm first; skipped once the match is over).
  // Render-only navigation.
  installEscToMenu(world);

  // Expose for debugging in the console.
  (globalThis as unknown as { __vanguard?: unknown }).__vanguard = { world, renderer, input, minimap };
}

/**
 * Size the canvas to the window in CSS logical pixels, returning that CSS size.
 * The renderer (createRenderer) owns the BACKING-STORE size: it calls three.js
 * setPixelRatio(devicePixelRatio) + setSize(cssW, cssH, false), so the drawing
 * buffer becomes cssW*dpr — crisp on HiDPI. We only set the CSS style size here;
 * three.js sets `canvas.width`/`height` (the backing store) itself.
 */
function fitCanvas(canvas: HTMLCanvasElement): { width: number; height: number } {
  const w = Math.max(1, window.innerWidth);
  const h = Math.max(1, window.innerHeight);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  return { width: w, height: h };
}

// Auto-boot on load, but NOT under the test runner: importing this module for a unit test
// (e.g. readBotConfig) must not kick off the full DOM/asset boot. Vitest sets MODE='test'
// (Vite-injected import.meta.env) — read it through the same narrow cast isDevBuild uses so the
// node-typed client tsconfig stays clean. Any non-test load (dev or prod) boots normally.
const testMode = (import.meta as unknown as { env?: { MODE?: string } }).env?.MODE === 'test';
if (!testMode) void boot();
