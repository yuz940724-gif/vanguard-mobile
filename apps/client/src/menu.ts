// The START SCREEN: a plain-DOM main menu over the AI title art (chrome/title.png).
//
// SIM-FREE + dependency-free, like the HUD: this is pure presentation. It collects a
// match config (map / difficulty / bot / seed) and, on START, navigates the
// page to the query params the existing param-driven boot understands (see
// menuParams.configToSearch), so a deep link and a menu START are the SAME entry
// point. It is mounted BEFORE any sim/asset work, so a bare load shows the menu
// instantly (no waiting on RA2_DIR); the map THUMBNAILS lazy-load minimap-style
// renders from /assets/map data and degrade to a placeholder if the asset server
// is down. Styled with the chrome skin + HUD fonts (see style.css .menu-*).

import { cellColor } from './minimap.js';
import { minimapLayout, cellToMinimap } from './minimap.js';
import {
  MENU_MAPS,
  MENU_DIFFICULTIES,
  MENU_SPEEDS,
  DEFAULT_MENU_CONFIG,
  configToSearch,
  searchToConfig,
  randomSeed,
  type MenuConfig,
  type MenuMap,
  type MenuDifficulty,
  type MenuSpeed,
  resolveAssetsMode,
  defaultMapForMode,
} from './menuParams.js';

/** Root id the menu mounts under (asserted by the menu smoke probe). */
export const MENU_ROOT_ID = 'main-menu';

/** Thumbnail canvas pixel size (small minimap render). */
const THUMB_W = 132;
const THUMB_H = 96;

/**
 * The main menu controller. Construct with the mount element (the menu builds its own
 * subtree under it) and an onStart callback that receives the chosen query string; the
 * client wires onStart to `location.search = …` (a full navigation that re-runs boot
 * with the param-driven path). {@link show}/{@link hide} toggle it for the in-game
 * "return to menu". Reads the current URL to pre-fill from a deep link.
 */
export class MainMenu {
  private readonly root: HTMLElement;
  private readonly onStart: (search: string) => void;
  private config: MenuConfig;
  /** The RETAIL map stems (Classic mode picker list). */
  private readonly retailMaps: readonly string[];
  /** The committed ORIGINAL map stems (free/Original mode picker list; may be empty). */
  private readonly freeMaps: readonly string[];
  /** The default free stem (used when toggling into Original mode). */
  private readonly freeDefault: string | null;
  /** Whether the server has an RA2 install mounted (Classic mode possible at all). */
  private readonly installAvailable: boolean;
  /** The per-map thumbnail buttons, so selecting one can re-highlight. */
  private readonly mapButtons = new Map<MenuMap, HTMLButtonElement>();
  private seedInput!: HTMLInputElement;
  private mapGrid!: HTMLElement;

  /** The stems the picker offers for the CURRENT asset mode. */
  private get activeMaps(): readonly string[] {
    if (this.config.assetsFree && this.freeMaps.length > 0) return this.freeMaps;
    return this.retailMaps;
  }

  /**
   * @param maps the RETAIL map stems. Defaults to {@link MENU_MAPS}. (Legacy param — a server
   *   that forces free mode may pass the free stems here; assetInfo supersedes it when given.)
   * @param assetInfo the /assets/maps advertisement: whether an install is mounted (Classic mode
   *   possible) and the committed free stems (Original mode). When BOTH modes are viable the menu
   *   shows an ASSETS selector; when only one is, the selector locks (no install) or hides (no
   *   free maps committed) and behaviour matches the pre-selector menu exactly.
   */
  constructor(
    mount: HTMLElement,
    onStart: (search: string) => void,
    maps: readonly string[] = MENU_MAPS,
    assetInfo?: { installAvailable: boolean; freeMaps: readonly string[]; freeDefault: string | null },
  ) {
    this.onStart = onStart;
    this.retailMaps = maps.length > 0 ? maps : MENU_MAPS;
    this.freeMaps = assetInfo?.freeMaps ?? [];
    this.freeDefault = assetInfo?.freeDefault ?? this.freeMaps[0] ?? null;
    this.installAvailable = assetInfo?.installAvailable ?? true;
    // Pre-fill from the URL (a deep link with ?menu=1&map=… pre-selects those). Decode the
    // map against EVERYTHING this menu can offer (retail + advertised free stems): the
    // default retail allow-list would clamp a free stem away and lose the map being played.
    this.config = searchToConfig(location.search, undefined, [...this.retailMaps, ...this.freeMaps]);
    // A bare load carries no seed in the URL -> start from a fresh random one.
    if (!new URLSearchParams(location.search).has('seed')) {
      this.config = { ...this.config, seed: randomSeed() };
    }
    // Force the asset mode where only one is viable (pure rule shared with the tests).
    this.config = {
      ...this.config,
      assetsFree: resolveAssetsMode(this.config.assetsFree, this.installAvailable, this.freeMaps.length),
    };
    // If the pre-filled/selected map is not one this picker offers (e.g. a retail default in a
    // free build), snap to the mode's default stem so a map is always highlighted + bootable.
    if (!this.activeMaps.includes(this.config.map)) {
      this.config = { ...this.config, map: this.defaultMapForMode() };
    }

    this.root = document.createElement('div');
    this.root.id = MENU_ROOT_ID;
    this.root.className = 'menu-root';
    this.buildDom();
    mount.appendChild(this.root);
  }

  /** Build the whole menu subtree once. */
  private buildDom(): void {
    // Full-bleed title art behind a scrim (reuses the loading-screen art).
    const art = document.createElement('div');
    art.className = 'menu-art';
    const scrim = document.createElement('div');
    scrim.className = 'menu-scrim';
    this.root.append(art, scrim);

    // The chrome panel holding the controls.
    const panel = document.createElement('div');
    panel.className = 'menu-panel';

    const title = document.createElement('div');
    title.className = 'menu-title';
    title.textContent = 'VANGUARD';
    const subtitle = document.createElement('div');
    subtitle.className = 'menu-subtitle';
    subtitle.textContent = 'SKIRMISH';
    panel.append(title, subtitle);

    // ASSETS mode selector (Classic install vs Original free art) — only when the choice exists.
    const assetsRow = this.buildAssetsSelector();
    if (assetsRow) panel.append(assetsRow);
    panel.append(this.buildMapSection());
    panel.append(this.buildOptionsSection());

    const start = document.createElement('button');
    start.className = 'menu-start';
    start.textContent = 'START';
    start.addEventListener('click', () => this.start());
    panel.append(start);

    this.root.append(panel);
  }

  /** The map picker: one thumbnail button per map, minimap-rendered from map data. */
  private buildMapSection(): HTMLElement {
    const sec = document.createElement('div');
    sec.className = 'menu-section';
    const label = document.createElement('div');
    label.className = 'menu-label';
    label.textContent = 'MAP';
    sec.append(label);

    const grid = document.createElement('div');
    grid.className = 'menu-maps';
    this.mapGrid = grid;
    this.populateMapGrid();
    sec.append(grid);
    this.highlightMap();
    return sec;
  }

  /** (Re)fill the map grid for the CURRENT asset mode (called again on a mode toggle). */
  private populateMapGrid(): void {
    this.mapGrid.innerHTML = '';
    this.mapButtons.clear();
    for (const map of this.activeMaps) {
      const btn = document.createElement('button');
      btn.className = 'menu-map';
      btn.dataset['map'] = map;

      const canvas = document.createElement('canvas');
      canvas.className = 'menu-map-thumb';
      canvas.width = THUMB_W;
      canvas.height = THUMB_H;
      const name = document.createElement('span');
      name.className = 'menu-map-name';
      name.textContent = map;
      btn.append(canvas, name);

      btn.addEventListener('click', () => this.selectMap(map));
      this.mapButtons.set(map, btn);
      this.mapGrid.append(btn);

      // Lazy-render the thumbnail from the asset server (best-effort). In Original mode the
      // request must carry the free flag so the thumbnail renders the FREE map data even when
      // an install is mounted (the route is request-scoped).
      void this.renderThumb(canvas, map);
    }
  }

  /** The stem a freshly-toggled mode should select (pure rule shared with the tests). */
  private defaultMapForMode(): string {
    return defaultMapForMode(this.config.assetsFree, this.freeMaps, this.freeDefault, this.retailMaps);
  }

  /**
   * The ASSETS segmented control: `classic` (EA install art, retail rules/maps) vs `original`
   * (the committed free art/rules/maps — playable with no install). Returns null when only
   * Classic is viable (no free maps committed) so a pure-retail build shows no extra row; when
   * the server has NO install the row renders with Classic disabled, communicating WHY the
   * game is in Original mode instead of silently hiding the choice.
   */
  private buildAssetsSelector(): HTMLElement | null {
    if (this.freeMaps.length === 0) return null;
    const wrap = document.createElement('div');
    wrap.className = 'menu-seg';
    const modes: Array<{ id: string; free: boolean; label: string; enabled: boolean; title: string }> = [
      {
        id: 'classic',
        free: false,
        label: 'classic',
        enabled: this.installAvailable,
        title: this.installAvailable
          ? 'Original RA2 art and rules from your game install'
          : 'Needs an RA2 install (RA2_DIR) on the asset server',
      },
      {
        id: 'original',
        free: true,
        label: 'original',
        enabled: true,
        title: 'All-original AI art, rules and maps — no game files needed',
      },
    ];
    for (const m of modes) {
      const b = document.createElement('button');
      b.className = 'menu-seg-btn';
      b.textContent = m.label;
      b.dataset['assets'] = m.id;
      b.title = m.title;
      b.disabled = !m.enabled;
      b.addEventListener('click', () => {
        if (!m.enabled || this.config.assetsFree === m.free) return;
        this.config = { ...this.config, assetsFree: m.free };
        // The two modes have disjoint map lists: snap to the new mode's default and rebuild.
        this.config = { ...this.config, map: this.defaultMapForMode() };
        this.populateMapGrid();
        this.highlightMap();
        this.highlightAssets(wrap);
      });
      wrap.append(b);
    }
    this.highlightAssets(wrap);
    const labelled = this.labelled('ASSETS', wrap);
    labelled.classList.add('menu-section');
    return labelled;
  }

  /** Mark the active assets-mode button. */
  private highlightAssets(wrap: HTMLElement): void {
    for (const b of Array.from(wrap.children) as HTMLButtonElement[]) {
      b.classList.toggle('active', (b.dataset['assets'] === 'original') === this.config.assetsFree);
    }
  }

  /** Difficulty + toggles + seed. */
  private buildOptionsSection(): HTMLElement {
    const sec = document.createElement('div');
    sec.className = 'menu-section';

    // Difficulty segmented control.
    sec.append(this.labelled('DIFFICULTY', this.buildDifficulty()));

    // Game-speed segmented control (wall-clock tick rate; sim semantics unchanged).
    sec.append(this.labelled('GAME SPEED', this.buildSpeed()));

    // Bot + fog toggles (checkbox rows). NOTE: there is deliberately no art toggle here —
    // which art a match uses is decided by the ASSETS mode selector alone (classic = pure
    // retail install art; Original = committed art).
    sec.append(
      this.toggleRow('Enemy bot', this.config.bot, (v) => (this.config = { ...this.config, bot: v })),
    );
    // Fog of war OFF by default (shroud-only, retail parity): checking it opts into `?fog=full`
    // (classic explored-memory fog — enemy units on remembered ground stay hidden until re-sighted).
    sec.append(
      this.toggleRow('Fog of war', this.config.fogOfWar, (v) => (this.config = { ...this.config, fogOfWar: v })),
    );

    // Seed field with a re-roll button.
    const seedRow = document.createElement('div');
    seedRow.className = 'menu-row';
    const seedLabel = document.createElement('span');
    seedLabel.className = 'menu-row-label';
    seedLabel.textContent = 'Seed';
    this.seedInput = document.createElement('input');
    this.seedInput.className = 'menu-seed';
    this.seedInput.type = 'number';
    this.seedInput.min = '0';
    this.seedInput.value = String(this.config.seed);
    this.seedInput.addEventListener('change', () => {
      const n = Number.parseInt(this.seedInput.value, 10);
      this.config = { ...this.config, seed: Number.isFinite(n) && n >= 0 ? n : 0 };
      this.seedInput.value = String(this.config.seed);
    });
    const reroll = document.createElement('button');
    reroll.className = 'menu-reroll';
    reroll.title = 'Random seed';
    reroll.textContent = '↻'; // ↻
    reroll.addEventListener('click', () => {
      this.config = { ...this.config, seed: randomSeed() };
      this.seedInput.value = String(this.config.seed);
    });
    seedRow.append(seedLabel, this.seedInput, reroll);
    sec.append(seedRow);

    return sec;
  }

  /** The difficulty segmented control (easy/normal/hard). */
  private buildDifficulty(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'menu-seg';
    for (const d of MENU_DIFFICULTIES) {
      const b = document.createElement('button');
      b.className = 'menu-seg-btn';
      b.textContent = d;
      b.dataset['diff'] = d;
      b.addEventListener('click', () => {
        this.config = { ...this.config, difficulty: d as MenuDifficulty };
        this.highlightDifficulty(wrap);
      });
      wrap.append(b);
    }
    this.highlightDifficulty(wrap);
    return wrap;
  }

  /** Mark the active difficulty button. */
  private highlightDifficulty(wrap: HTMLElement): void {
    for (const b of Array.from(wrap.children) as HTMLButtonElement[]) {
      b.classList.toggle('active', b.dataset['diff'] === this.config.difficulty);
    }
  }

  /** The game-speed segmented control (normal / fast / fastest — default fastest). */
  private buildSpeed(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'menu-seg';
    for (const sp of MENU_SPEEDS) {
      const b = document.createElement('button');
      b.className = 'menu-seg-btn';
      b.textContent = sp;
      b.dataset['spd'] = sp;
      b.addEventListener('click', () => {
        this.config = { ...this.config, speed: sp as MenuSpeed };
        this.highlightSpeed(wrap);
      });
      wrap.append(b);
    }
    this.highlightSpeed(wrap);
    return wrap;
  }

  /** Mark the active game-speed button. */
  private highlightSpeed(wrap: HTMLElement): void {
    for (const b of Array.from(wrap.children) as HTMLButtonElement[]) {
      b.classList.toggle('active', b.dataset['spd'] === this.config.speed);
    }
  }

  /** A label above a control. */
  private labelled(text: string, control: HTMLElement): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'menu-field';
    const label = document.createElement('div');
    label.className = 'menu-label';
    label.textContent = text;
    wrap.append(label, control);
    return wrap;
  }

  /** A checkbox toggle row. */
  private toggleRow(text: string, initial: boolean, onChange: (v: boolean) => void): HTMLElement {
    const row = document.createElement('label');
    row.className = 'menu-row menu-toggle';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = initial;
    box.addEventListener('change', () => onChange(box.checked));
    const span = document.createElement('span');
    span.className = 'menu-row-label';
    span.textContent = text;
    row.append(box, span);
    return row;
  }

  /** Select a map + re-highlight. */
  private selectMap(map: MenuMap): void {
    this.config = { ...this.config, map };
    this.highlightMap();
  }

  /** Mark the active map thumbnail. */
  private highlightMap(): void {
    for (const [map, btn] of this.mapButtons) {
      btn.classList.toggle('active', map === this.config.map);
    }
  }

  /**
   * Render a minimap-style thumbnail for a map into `canvas`, from the asset server's
   * /assets/map data (terrain code + ore per cell, aspect-fit). Best-effort: on any
   * failure it paints a dark placeholder so the picker still works with the asset
   * server down. Reuses the SAME per-cell color + layout math the in-game radar uses.
   */
  private async renderThumb(canvas: HTMLCanvasElement, map: MenuMap): Promise<void> {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    // Dark placeholder first (also the failure state).
    ctx.fillStyle = '#0a1119';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    try {
      // A FREE stem must be requested in free scope (the route is request-scoped): without the
      // flag, a retail-mounted server would look the stem up in the install and 404.
      const freeScope = this.freeMaps.includes(map) ? '?assets=free' : '';
      const res = await fetch(`/assets/map/${encodeURIComponent(map)}${freeScope}`);
      if (!res.ok) return;
      const w = (await res.json()) as {
        width: number;
        height: number;
        cells: number[];
        oreByCell: number[];
        startWaypoints?: { number: number; x: number; y: number }[];
      };
      const layout = minimapLayout(w.width, w.height, canvas.width, canvas.height);
      const img = ctx.createImageData(canvas.width, canvas.height);
      // Fill background (letterbox) with the panel dark.
      for (let i = 0; i < img.data.length; i += 4) {
        img.data[i] = 8;
        img.data[i + 1] = 12;
        img.data[i + 2] = 18;
        img.data[i + 3] = 255;
      }
      const cw = Math.max(1, Math.ceil(layout.scale));
      for (let cy = 0; cy < w.height; cy++) {
        for (let cx = 0; cx < w.width; cx++) {
          const idx = cy * w.width + cx;
          const [r, g, b] = cellColor(w.cells[idx] ?? 0, w.oreByCell[idx] ?? 0, 12);
          const { px, py } = cellToMinimap(cx, cy, layout);
          const x0 = Math.floor(px);
          const y0 = Math.floor(py);
          for (let dy = 0; dy < cw; dy++) {
            for (let dx = 0; dx < cw; dx++) {
              const x = x0 + dx;
              const y = y0 + dy;
              if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) continue;
              const o = (y * canvas.width + x) * 4;
              img.data[o] = r;
              img.data[o + 1] = g;
              img.data[o + 2] = b;
              img.data[o + 3] = 255;
            }
          }
        }
      }
      ctx.putImageData(img, 0, 0);

      // Player START positions as bright dots (drawn over the terrain via the canvas 2D API so
      // they read at thumbnail scale). Same cell->minimap mapping the radar uses, so a dot lands
      // exactly on its spawn cell. Best-effort: absent waypoints simply draw nothing.
      const spawns = w.startWaypoints ?? [];
      const dotR = Math.max(1.6, layout.scale * 1.5);
      for (const wp of spawns) {
        if (wp.x < 0 || wp.y < 0 || wp.x >= w.width || wp.y >= w.height) continue;
        const { px, py } = cellToMinimap(wp.x, wp.y, layout);
        const cx = px + cw / 2;
        const cy = py + cw / 2;
        // Dark halo for contrast on light/ore terrain, then a warm spawn dot.
        ctx.beginPath();
        ctx.arc(cx, cy, dotR + 1, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0,0,0,0.7)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(cx, cy, dotR, 0, Math.PI * 2);
        ctx.fillStyle = '#ffe36e';
        ctx.fill();
      }
    } catch {
      // Placeholder already painted.
    }
  }

  /** Encode the current config to a query string and hand it to the client to navigate. */
  private start(): void {
    // Ensure the seed input's latest value is folded in even without a change event.
    const n = Number.parseInt(this.seedInput.value, 10);
    if (Number.isFinite(n) && n >= 0) this.config = { ...this.config, seed: n };
    this.onStart(configToSearch(this.config));
  }

  /** Show the menu (re-entry from in-game). */
  show(): void {
    this.root.style.display = '';
  }

  /** Hide the menu (once a match boots). */
  hide(): void {
    this.root.style.display = 'none';
  }

  /** Remove the menu from the DOM entirely. */
  remove(): void {
    this.root.remove();
  }
}

/** The default config the menu starts from (with a fresh random seed). */
export function freshMenuConfig(): MenuConfig {
  return { ...DEFAULT_MENU_CONFIG, seed: randomSeed() };
}
