// The radar minimap DOM/canvas view (render-side; reads World, drives camera).
//
// Layout: a fixed-size canvas at the TOP of the sidebar. The terrain layer is
// painted ONCE into an offscreen buffer from the sim grid (see minimap.ts colors);
// every few frames we composite that buffer + entity dots (house colors) + the
// camera viewport rectangle onto the visible canvas. Click/drag recenters the
// camera via renderer.centerOnCell.
//
// RADAR GATE (RA2 behavior):
//   * The player must own a live radar building (NARADR) for the radar to work.
//   * With no radar, the minimap shows a static noise pattern (seeded once — not
//     animated, so it is cheap and deterministic-looking).
//   * With a radar but in LOW POWER, the radar goes DEAD exactly like no-radar (RA2
//     disables radar entirely when the base is under-powered): frozen static, no camera
//     navigation, no pings — only a distinct greyed CSS class marks it visually apart from
//     the no-radar offline static. Instant on/off (no hysteresis).
//
// SIM ISOLATION: this only READS the world (entities, power) and calls the
// renderer's public camera API. It never mutates sim state.

import { LEPTONS_PER_CELL, type World, type SimBuildingDef } from '@vanguard/sim';
import type { Renderer } from '@vanguard/render';
import type { LoadedMap } from './net.js';
import type { HouseColor } from '@vanguard/render';
import {
  cellColor,
  cellToMinimap,
  fogTint,
  shouldDrawDotFootprint,
  minimapLayout,
  minimapToCell,
  viewportRect,
  MINIMAP_NO_FOG,
  type MinimapFog,
  type MinimapLayout,
  type Rgb,
} from './minimap.js';
import { FogCellState } from '@vanguard/render';
import { LOCAL_PLAYER } from './controls.js';
import { pingIntensity, PING_TTL_MS, type AttackPingQueue } from './attackPing.js';

/** The radar building type the local player must own for a live radar. */
const RADAR_TYPE = 'NARADR';
/** Ore normalization ceiling for the minimap tint (a comfortably-full cell). */
const ORE_MAX = 40;
/** Redraw the dynamic layer (dots + viewport) every N rAF frames (throttle). */
const DYNAMIC_EVERY = 4;
/**
 * HUD chrome occluding the game canvas, in CSS px — must match style.css (#topbar height,
 * #sidebar width). The visible-world viewport is the screen inset by these, so the radar
 * rectangle excludes the world hidden behind the top bar and the right build rail.
 */
export const TOPBAR_H = 40;
export const SIDEBAR_W = 208;

/** How the radar is currently functioning, derived from world state. */
type RadarState = 'live' | 'unpowered' | 'offline';

/**
 * Owns the minimap canvas. Construct with the map + house-color resolver; call
 * {@link update} each rAF frame with the live world. The terrain buffer is lazily
 * (re)painted; the dynamic overlay is throttled by {@link DYNAMIC_EVERY}.
 */
export class MinimapView {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  /** Offscreen terrain buffer (painted once), plus a noise buffer (radar-off). */
  private readonly terrainBuf: HTMLCanvasElement;
  private readonly noiseBuf: HTMLCanvasElement;
  private readonly layout: MinimapLayout;
  private frame = 0;
  private lastRadar: RadarState | null = null;
  /**
   * Optional attack-ping queue (Feature 2). The SoundBridge enqueues base-under-attack pings
   * (throttled by the EVA cooldown); when set, {@link update} flashes a decaying red blip per
   * live ping over the dot pass — but NEVER while the radar is offline (dead), where the radar
   * shows only static and the EVA still plays. Undefined leaves ping rendering off.
   */
  private pingQueue: AttackPingQueue | undefined;
  /**
   * The composited static+dynamic layers (terrain + fog + entity dots) WITHOUT the viewport
   * rectangle, rebuilt on the {@link DYNAMIC_EVERY} throttle beat. Every frame we blit this and
   * stroke the viewport rect on top, so the rect tracks camera pans at full rАF rate while the
   * expensive dot/fog pass stays throttled.
   */
  private readonly compositeBuf: HTMLCanvasElement;
  /**
   * Whether the radar is currently DEAD — offline (no NARADR) OR unpowered (low power). Gates
   * click/drag camera navigation: a dead radar shows only static and must never recenter the
   * camera. Low power is treated identically to offline here (RA2 disables radar under low power).
   */
  private radarOffline = false;
  /**
   * Live ore snapshot the terrain buffer was last painted for (per in-bounds CELL, keyed by
   * cell index). Ore depletes/regrows in the sim; on each beat we repaint only the terrain
   * pixels whose cell ore changed, so the radar's gold tint tracks mining without a full repaint.
   */
  private readonly oreSnapshot: Uint16Array;
  /**
   * The LOCAL player's fog view (Stage 3). The radar dims explored cells and hides
   * unexplored cells + fogged enemy dots, mirroring the world shroud. Defaults to the
   * no-fog view (everything visible) so the `?fog=0` path / tests are unaffected.
   */
  private fog: MinimapFog = MINIMAP_NO_FOG;
  /**
   * Per-minimap-PIXEL base terrain color (cached from {@link paintTerrain}), so the fog
   * overlay can re-tint each pixel per beat without re-deriving cell colors. Length
   * `sizeW*sizeH*3` (RGB), only filled for in-bounds pixels (others stay 0 and are
   * covered by the terrain buffer's void frame, which fog leaves untouched).
   */
  private readonly baseRgb: Uint8ClampedArray;
  /** The fog overlay buffer, repainted each beat when fog is enabled. */
  private readonly fogBuf: HTMLCanvasElement;
  /** Offscreen 2D contexts for the composite buffer (cached; getContext is not free). */
  private readonly compositeCtx: CanvasRenderingContext2D;
  private readonly terrainCtx: CanvasRenderingContext2D;

  constructor(
    container: HTMLElement,
    private readonly map: LoadedMap,
    private readonly renderer: Renderer,
    private readonly houseColorFor: (player: number) => HouseColor,
    /** Canvas pixel size (square-ish); defaults to the sidebar width. */
    private readonly sizeW = 168,
    private readonly sizeH = 120,
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = sizeW;
    this.canvas.height = sizeH;
    this.canvas.className = 'minimap-canvas';
    this.canvas.title = 'Radar — click or drag to move the view';
    container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;

    this.layout = minimapLayout(map.width, map.height, sizeW, sizeH);
    this.baseRgb = new Uint8ClampedArray(sizeW * sizeH * 3);
    // Ore snapshot the terrain buffer starts painted for (the map's initial ore); the beat
    // repaints only cells whose LIVE ore has since drifted from this snapshot.
    this.oreSnapshot = Uint16Array.from(map.oreByCell);
    this.terrainBuf = this.paintTerrain();
    this.terrainCtx = this.terrainBuf.getContext('2d')!;
    this.fogBuf = document.createElement('canvas');
    this.fogBuf.width = sizeW;
    this.fogBuf.height = sizeH;
    this.compositeBuf = document.createElement('canvas');
    this.compositeBuf.width = sizeW;
    this.compositeBuf.height = sizeH;
    this.compositeCtx = this.compositeBuf.getContext('2d')!;
    this.noiseBuf = this.paintNoise();
    this.installInput();
  }

  /**
   * Set the LOCAL player's fog view. The client calls this once after construction with
   * the sim-backed {@link MinimapFog} (or leaves the default no-fog view for `?fog=0`).
   */
  setFog(fog: MinimapFog): void {
    this.fog = fog;
  }

  /**
   * Attach the attack-ping queue (Feature 2). The client wires the SAME queue the SoundBridge
   * pushes base-under-attack pings into; {@link update} then flashes decaying red blips for the
   * live pings (never while the radar is offline). Safe to leave unset (no ping rendering).
   */
  setPingQueue(queue: AttackPingQueue): void {
    this.pingQueue = queue;
  }

  /** Paint the static terrain layer into an offscreen buffer (once). */
  private paintTerrain(): HTMLCanvasElement {
    const buf = document.createElement('canvas');
    buf.width = this.sizeW;
    buf.height = this.sizeH;
    const bctx = buf.getContext('2d')!;
    const img = bctx.createImageData(this.sizeW, this.sizeH);
    const data = img.data;
    // For each minimap pixel, find its source cell and paint the cell color. This
    // is a reverse map (pixel -> cell) so we fill every pixel with no gaps.
    for (let py = 0; py < this.sizeH; py++) {
      for (let px = 0; px < this.sizeW; px++) {
        const { cellX, cellY } = minimapToCell(px, py, this.layout, this.map.width, this.map.height);
        // Only paint inside the drawn (letterboxed) area.
        const inX = px >= this.layout.offsetX && px < this.layout.offsetX + this.layout.drawW;
        const inY = py >= this.layout.offsetY && py < this.layout.offsetY + this.layout.drawH;
        const dst = (py * this.sizeW + px) * 4;
        if (!inX || !inY) {
          data[dst] = 4; data[dst + 1] = 6; data[dst + 2] = 10; data[dst + 3] = 255;
          continue;
        }
        const idx = cellY * this.map.width + cellX;
        const terrain = this.map.sim.cells[idx] ?? 0;
        const ore = this.map.oreByCell[idx] ?? 0;
        const [r, g, b] = cellColor(terrain, ore, ORE_MAX);
        data[dst] = r; data[dst + 1] = g; data[dst + 2] = b; data[dst + 3] = 255;
        const bi = (py * this.sizeW + px) * 3;
        this.baseRgb[bi] = r; this.baseRgb[bi + 1] = g; this.baseRgb[bi + 2] = b;
      }
    }
    bctx.putImageData(img, 0, 0);
    return buf;
  }

  /**
   * Repaint the terrain buffer for cells whose LIVE ore has drifted from {@link oreSnapshot}
   * (mining depletes, regrowth refills). Cheap: we scan the ore grid, and for each changed cell
   * repaint only that cell's minimap pixel block (in the terrain buffer AND {@link baseRgb} so the
   * fog overlay re-tints the fresh color). Called on the throttle beat. Returns true if anything
   * changed (so the caller knows the static layer moved).
   */
  private repaintOre(world: World): boolean {
    const live = world.game.global.oreByCell;
    const w = this.map.width;
    const h = this.map.height;
    let changed = false;
    for (let idx = 0; idx < live.length; idx++) {
      const cur = live[idx]!;
      if (cur === this.oreSnapshot[idx]) continue;
      this.oreSnapshot[idx] = cur;
      const cellX = idx % w;
      const cellY = (idx / w) | 0;
      if (cellX >= w || cellY >= h) continue;
      const terrain = this.map.sim.cells[idx] ?? 0;
      const [r, g, b] = cellColor(terrain, cur, ORE_MAX);
      // The pixel block this cell covers (top-left inclusive, next cell's top-left exclusive).
      const px0 = Math.round(this.layout.offsetX + cellX * this.layout.scale);
      const py0 = Math.round(this.layout.offsetY + cellY * this.layout.scale);
      const px1 = Math.round(this.layout.offsetX + (cellX + 1) * this.layout.scale);
      const py1 = Math.round(this.layout.offsetY + (cellY + 1) * this.layout.scale);
      this.terrainCtx.fillStyle = `rgb(${r},${g},${b})`;
      this.terrainCtx.fillRect(px0, py0, Math.max(1, px1 - px0), Math.max(1, py1 - py0));
      for (let py = py0; py < Math.max(py0 + 1, py1); py++) {
        for (let px = px0; px < Math.max(px0 + 1, px1); px++) {
          if (px < 0 || py < 0 || px >= this.sizeW || py >= this.sizeH) continue;
          const bi = (py * this.sizeW + px) * 3;
          this.baseRgb[bi] = r; this.baseRgb[bi + 1] = g; this.baseRgb[bi + 2] = b;
        }
      }
      changed = true;
    }
    return changed;
  }

  /**
   * Repaint the fog overlay buffer from the current fog view: each in-bounds pixel gets
   * its cached base terrain color re-tinted by {@link fogTint} for the LOCAL player's fog
   * state at that pixel's cell. Under SHROUD-ONLY fog only Unexplored cells draw an overlay
   * (the solid shroud color); Explored and Visible cells are skipped (full-bright, no wash).
   * Void-frame pixels (outside the drawn map) are skipped so the terrain buffer's frame shows.
   * Called each beat when fog is enabled; the composite then draws this over terrain.
   */
  private paintFog(): void {
    const bctx = this.fogBuf.getContext('2d')!;
    const img = bctx.createImageData(this.sizeW, this.sizeH);
    const data = img.data;
    for (let py = 0; py < this.sizeH; py++) {
      for (let px = 0; px < this.sizeW; px++) {
        const inX = px >= this.layout.offsetX && px < this.layout.offsetX + this.layout.drawW;
        const inY = py >= this.layout.offsetY && py < this.layout.offsetY + this.layout.drawH;
        const dst = (py * this.sizeW + px) * 4;
        if (!inX || !inY) { data[dst + 3] = 0; continue; } // leave void frame to terrain
        const { cellX, cellY } = minimapToCell(px, py, this.layout, this.map.width, this.map.height);
        const state = this.fog.cellState(cellX, cellY);
        // SHROUD-ONLY fog: Visible AND Explored render at the base terrain color (fogTint is a
        // no-op for Explored), so only Unexplored draws an overlay. Skip the rest -> no dim wash.
        if (state !== FogCellState.Unexplored) { data[dst + 3] = 0; continue; }
        const bi = (py * this.sizeW + px) * 3;
        const [r, g, b] = fogTint(
          [this.baseRgb[bi]!, this.baseRgb[bi + 1]!, this.baseRgb[bi + 2]!],
          state,
        );
        data[dst] = r; data[dst + 1] = g; data[dst + 2] = b; data[dst + 3] = 255;
      }
    }
    bctx.putImageData(img, 0, 0);
  }

  /**
   * Paint a static grey-noise buffer (radar-off pattern). Deterministic LCG so the
   * noise is stable frame-to-frame (RA2's radar-off is a frozen static field, not
   * animated). Cheap: generated once.
   */
  private paintNoise(): HTMLCanvasElement {
    const buf = document.createElement('canvas');
    buf.width = this.sizeW;
    buf.height = this.sizeH;
    const bctx = buf.getContext('2d')!;
    const img = bctx.createImageData(this.sizeW, this.sizeH);
    const data = img.data;
    let s = 0x1234abcd >>> 0;
    for (let i = 0; i < this.sizeW * this.sizeH; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      const v = 20 + (s >>> 24) % 60; // 20..79 grey
      const dst = i * 4;
      data[dst] = v; data[dst + 1] = v; data[dst + 2] = v; data[dst + 3] = 255;
    }
    bctx.putImageData(img, 0, 0);
    return buf;
  }

  /** Resolve the current radar state from world ownership + power. */
  private radarState(world: World): RadarState {
    let ownsRadar = false;
    for (const e of world.entities.valuesInOrder()) {
      if (e.owner !== LOCAL_PLAYER || e.state === 2) continue;
      if (world.types.nameOf(e.typeId) === RADAR_TYPE) { ownsRadar = true; break; }
    }
    if (!ownsRadar) return 'offline';
    const power = world.game.players[LOCAL_PLAYER]!.power;
    return power.isLowPower ? 'unpowered' : 'live';
  }

  /**
   * Refresh the minimap. The terrain+fog+dots composite is rebuilt on the {@link DYNAMIC_EVERY}
   * throttle beat (or on a radar-state change) into an offscreen buffer; the camera viewport
   * rectangle is re-blitted EVERY frame on top of that cached composite so it tracks pans without
   * the 3-frame lag the throttle used to impose. Live ore is repainted on the beat.
   */
  update(world: World): void {
    const radar = this.radarState(world);
    // A radar that is NOT live (offline OR unpowered) is non-navigable: RA2 disables radar
    // entirely under low power, so low power behaves like no radar for display AND navigation.
    this.radarOffline = radar !== 'live';
    const beat = this.frame % DYNAMIC_EVERY === 0;
    this.frame++;

    const ctx = this.ctx;

    // Radar not live (offline or unpowered): frozen static, no viewport rect, no navigation, no
    // pings. Blit the noise once per state change; keep a distinct CSS class per state so the two
    // read differently (offline = dim static, unpowered = greyed static) while both stay dead.
    if (radar !== 'live') {
      if (radar !== this.lastRadar) {
        ctx.drawImage(this.noiseBuf, 0, 0);
        this.canvas.classList.toggle('offline', radar === 'offline');
        this.canvas.classList.toggle('unpowered', radar === 'unpowered');
      }
      this.lastRadar = radar;
      return;
    }

    // Rebuild the composite on the beat or a radar-state change; otherwise reuse the cache.
    if (beat || radar !== this.lastRadar) {
      this.canvas.classList.remove('offline');
      this.canvas.classList.remove('unpowered');
      this.rebuildComposite(world);
    }
    this.lastRadar = radar;

    // Every frame: blit the cached composite, then stroke the live viewport rect on top.
    ctx.drawImage(this.compositeBuf, 0, 0);
    const rect = this.currentViewportRect();
    if (rect) {
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1;
      ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.w - 1, rect.h - 1);
    }
    // Attack pings flash + decay on the WALL CLOCK, so paint them every frame (not just on the
    // beat). Only when the radar is live/unpowered — the offline branch returned above, so a dead
    // radar never shows pings (EVA still plays).
    this.drawPings();
  }

  /**
   * Paint a decaying red blip per LIVE attack ping (Feature 2). Purges expired pings via
   * {@link AttackPingQueue.live} on the render-side wall clock (never the sim tick), and draws
   * each surviving ping as a ring centered on its cell, fading + shrinking with
   * {@link pingIntensity}. No-op when no queue is attached or nothing is live.
   */
  private drawPings(): void {
    const queue = this.pingQueue;
    if (!queue) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const live = queue.live(now);
    if (live.length === 0) return;
    const ctx = this.ctx;
    for (const ping of live) {
      const t = pingIntensity(ping.expiresAtMs, now, PING_TTL_MS);
      if (t <= 0) continue;
      // Sit the ring on the SAME projection the entity dots use (cellToMinimap = cell
      // top-left, NO +0.5), so the ping ring registers on the dot instead of landing half
      // a cell down-right of it (the +0.5*scale diagonal misregistration).
      const { px, py } = cellToMinimap(ping.cell.x, ping.cell.y, this.layout);
      // Ring grows as it fades (a radar-sweep flash): radius from ~2px up to ~8px as t->0.
      const radius = 2 + (1 - t) * 6;
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 60, 50, ${(0.35 + 0.55 * t).toFixed(3)})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  /** Rebuild the terrain+fog+entity-dots composite into {@link compositeBuf} (throttle beat). */
  private rebuildComposite(world: World): void {
    this.repaintOre(world); // refresh the gold tint for cells whose ore drifted since last beat
    const ctx = this.compositeCtx;

    // Terrain base, then the shroud overlay (only Unexplored darkens) when fog is enabled.
    ctx.drawImage(this.terrainBuf, 0, 0);
    if (this.fog.enabled) {
      this.paintFog();
      ctx.drawImage(this.fogBuf, 0, 0);
    }

    // Entity dots (house colors). Buildings draw a 2px block; units 1px. Under fog, an
    // enemy/neutral dot is drawn only on a currently-visible cell (own dots always draw).
    for (const e of world.entities.valuesInOrder()) {
      if (e.state === 2) continue; // Dead
      const cx = Math.floor(e.posX / LEPTONS_PER_CELL);
      const cy = Math.floor(e.posY / LEPTONS_PER_CELL);
      // Gate an enemy dot on ANY footprint cell being visible (buildings span multiple
      // cells and the sim reveals from all of them), not just the origin cell — otherwise a
      // large building's dot flickers on the single anchor cell. Units are 1x1.
      const bdef = this.buildingDefOf(world, e.typeId);
      const fw = bdef?.foundation.w ?? 1;
      const fh = bdef?.foundation.h ?? 1;
      if (!shouldDrawDotFootprint(this.fog, e.owner === LOCAL_PLAYER, cx, cy, fw, fh)) continue;
      const px = this.layout.offsetX + cx * this.layout.scale;
      const py = this.layout.offsetY + cy * this.layout.scale;
      const hc = this.houseColorFor(e.owner);
      const [r, g, b] = hc.light as Rgb;
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      const s = Math.max(1, Math.round(this.layout.scale)) + (bdef ? 1 : 0);
      ctx.fillRect(Math.round(px), Math.round(py), s, s);
    }
  }

  /**
   * The building def for a type id, or undefined for a unit. Used both for the slightly
   * larger building dot and for the enemy-dot footprint fog gate (a large building shows on
   * the radar while ANY of its footprint cells is visible, matching the sim reveal).
   */
  private buildingDefOf(world: World, typeId: number): SimBuildingDef | undefined {
    const name = world.types.nameOf(typeId);
    if (name === undefined) return undefined;
    return world.rules.buildings.get(name.toUpperCase());
  }

  /**
   * The current camera viewport rect in minimap pixels (screen corners -> cells). The HUD
   * chrome occludes part of the game canvas — a {@link TOPBAR_H}px top bar and a
   * {@link SIDEBAR_W}px right rail — so the TRULY visible world region is the screen sub-rect
   * inset by those. We pick the four corners of that inset rect (not the whole window) so the
   * radar rectangle matches what the player actually sees, not the area hidden behind the HUD.
   */
  private currentViewportRect(): { x: number; y: number; w: number; h: number } | null {
    const left = 0;
    const top = TOPBAR_H;
    const right = Math.max(left + 1, window.innerWidth - SIDEBAR_W);
    const bottom = Math.max(top + 1, window.innerHeight);
    const corners = [
      this.renderer.pickCell(left, top),
      this.renderer.pickCell(right, top),
      this.renderer.pickCell(left, bottom),
      this.renderer.pickCell(right, bottom),
    ];
    return viewportRect(corners, this.layout);
  }

  /** Wire click + drag on the minimap to recenter the camera. */
  private installInput(): void {
    let dragging = false;
    const moveTo = (ev: MouseEvent): void => {
      // A dead radar (offline OR unpowered) shows only static — it must NOT navigate the camera.
      if (this.radarOffline) return;
      const rect = this.canvas.getBoundingClientRect();
      // Map CSS px on the canvas back to canvas backing pixels.
      const px = ((ev.clientX - rect.left) / rect.width) * this.sizeW;
      const py = ((ev.clientY - rect.top) / rect.height) * this.sizeH;
      const { cellX, cellY } = minimapToCell(px, py, this.layout, this.map.width, this.map.height);
      this.renderer.centerOnCell(cellX, cellY);
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      if(e.pointerType==='mouse'||this.radarOffline)return;
      e.preventDefault();this.canvas.setPointerCapture(e.pointerId);moveTo(e);
    });
    this.canvas.addEventListener('pointermove', (e)=>{
      if(e.pointerType!=='mouse'&&this.canvas.hasPointerCapture(e.pointerId))moveTo(e);
    });
    this.canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0 && !this.radarOffline) { dragging = true; moveTo(e); }
    });
    window.addEventListener('mousemove', (e) => { if (dragging) moveTo(e); });
    window.addEventListener('mouseup', () => { dragging = false; });
    // Ignore the right-click context menu over the radar.
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }
}
