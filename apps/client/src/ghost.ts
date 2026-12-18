// The building-placement GHOST overlay: absolutely-positioned diamond decals over
// the canvas, one per footprint cell, painted green (valid) or red (invalid) using
// checkPlacement's PER-CELL validity. Purely presentational; it reads the world and
// enqueues nothing (the click that commits placement lives in controls.ts).
//
// Why DOM, not scene geometry: the ghost is transient cursor UI, not sim state; a
// handful of positioned diamonds is trivial to keep in sync each frame via the
// renderer's cellToClient projection, and keeps the scene graph static.

import {
  checkPlacement,
  foundationCells,
  getBuildingDef,
  type World,
} from '@vanguard/sim';
import type { Renderer } from '@vanguard/render';
import type { InputController } from './controls.js';
import { LOCAL_PLAYER } from './controls.js';

/**
 * Base (unzoomed, zoom == 1) iso-cell diamond footprint in CSS px — the retail one-cell decal is
 * 60 wide x 30 tall. The style.css `.ghost-cell` default matches this so an un-updated ghost still
 * looks right. Pure data.
 */
export const GHOST_BASE_W = 60;
export const GHOST_BASE_H = 30;

/**
 * The ghost diamond size (CSS px) for a given renderer zoom level: the base 60x30 iso-cell scaled
 * linearly by `zoom`, so the decal covers exactly one grid cell at every zoom. Pure — mirrors the
 * renderer's linear cell projection (cellToClient scales cell size by the same zoom). A
 * non-finite/<=0 zoom falls back to the base size (defensive; the renderer clamps zoom > 0).
 */
export function ghostCellSize(zoom: number): { w: number; h: number } {
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  return { w: GHOST_BASE_W * z, h: GHOST_BASE_H * z };
}

/**
 * Whether a single foundation cell's ghost diamond should paint GREEN (valid). A cell is green only
 * when the OVERALL placement is legal AND that specific cell is individually valid. Gating on
 * `overallOk` is the fix for the adjacency case: when the footprint is out of build radius
 * ('Too far from base') every cell is individually ok (`cellOk` true) but the placement fails, so
 * the ghost must be RED, not green. Pure — mirrors PlacementResult.ok / perCellValidity[i].ok.
 */
export function ghostCellOk(overallOk: boolean, cellOk: boolean): boolean {
  return overallOk && cellOk;
}

/** Manages a pool of diamond DIVs positioned over the footprint being placed. */
export class GhostOverlay {
  private readonly pool: HTMLElement[] = [];

  constructor(
    private readonly container: HTMLElement,
    private readonly renderer: Renderer,
    private readonly input: InputController,
  ) {}

  /** Redraw the ghost for the current placement state (call each rAF). */
  update(world: World): void {
    const p = this.input.placement;
    if (!p) {
      this.hideAll();
      return;
    }
    const def = getBuildingDef(world.rules, p.typeName);
    if (!def) {
      this.hideAll();
      return;
    }
    const result = checkPlacement(world, LOCAL_PLAYER, p.typeName, p.cellX, p.cellY);
    const cells = foundationCells(p.cellX, p.cellY, def.foundation.w, def.foundation.h);

    // Ensure the pool has enough diamonds.
    while (this.pool.length < cells.length) {
      const el = document.createElement('div');
      el.className = 'ghost-cell';
      this.container.appendChild(el);
      this.pool.push(el);
    }

    // The diamond must cover exactly ONE grid cell at the current zoom, so scale the base
    // (unzoomed) 60x30 iso-cell footprint by renderer.zoomLevel() each frame — a fixed CSS size
    // desyncs from the grid the moment the camera zooms.
    const size = ghostCellSize(this.renderer.zoomLevel());

    for (let i = 0; i < this.pool.length; i++) {
      const el = this.pool[i]!;
      const cell = cells[i];
      if (!cell) {
        el.style.display = 'none';
        continue;
      }
      // Center the diamond on the cell center (fractional cell + 0.5).
      const { px, py } = this.renderer.cellToClient(cell.x + 0.5, cell.y + 0.5);
      // A cell paints GREEN only when its own cell is valid AND the OVERALL placement is legal.
      // Adjacency ('Too far from base') fails placement while every individual cell is fine —
      // in that case result.ok is false but perCellValidity[i].ok is true, which used to leave
      // the ghost misleadingly green. Gate per-cell green on result.ok so any overall failure
      // (blocked cells OR out-of-radius) paints the whole footprint red.
      const validity = result.perCellValidity[i];
      const ok = ghostCellOk(result.ok, validity ? validity.ok : false);
      el.style.display = 'block';
      el.style.left = `${px}px`;
      el.style.top = `${py}px`;
      // Size + recenter (margin = -half) at this zoom so the diamond stays cell-locked.
      el.style.width = `${size.w}px`;
      el.style.height = `${size.h}px`;
      el.style.marginLeft = `${-size.w / 2}px`;
      el.style.marginTop = `${-size.h / 2}px`;
      el.classList.toggle('ok', ok);
      el.classList.toggle('bad', !ok);
    }
  }

  private hideAll(): void {
    for (const el of this.pool) el.style.display = 'none';
  }
}
