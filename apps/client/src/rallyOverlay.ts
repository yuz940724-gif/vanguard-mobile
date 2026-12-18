// The RALLY-POINT marker overlay: an absolutely-positioned flag/diamond decal over
// the canvas, plus a thin line from the selected factory to its rally cell, shown
// only when the LOCAL player has a UNIT-producing factory selected and that
// factory's queue has a rally point set (SetRallyPoint via controls.ts).
//
// Why DOM, not scene geometry: like the placement GHOST (ghost.ts) this is transient
// selection UI, not sim state — a couple of positioned elements kept in sync each
// frame via the renderer's cellToClient projection, keeping the scene graph static.
//
// SIM ISOLATION: read-only over the sim. It reads the selection, the selected
// entity's factory kind, and the off-band rally map (rallyPointFor) — never mutates
// world state and never touches world.rng.

import {
  LEPTONS_PER_CELL,
  QueueKind,
  getBuildingDef,
  rallyPointFor,
  type World,
} from '@vanguard/sim';
import type { Renderer } from '@vanguard/render';
import type { InputController } from './controls.js';
import { LOCAL_PLAYER, rallyQueueKind } from './controls.js';

/**
 * The resolved rally marker for the current selection, or null when nothing should draw.
 * `queueKind` is the selected factory's rally queue; `factoryCell`/`rallyCell` are CELL
 * coordinates (fractional cell CENTERS, i.e. `+0.5`) for the factory anchor and the rally
 * target so the caller can project them straight through {@link Renderer.cellToClient}.
 */
export interface RallyMarker {
  readonly queueKind: QueueKind;
  /** The selected factory's foundation-center cell (fractional). */
  readonly factoryCell: { x: number; y: number };
  /** The rally target cell (fractional cell center). */
  readonly rallyCell: { x: number; y: number };
}

/**
 * The rally queue kind for a single entity id IF it is a live, local-owned UNIT-producing
 * factory (Barracks -> Infantry, War Factory -> Vehicle), else undefined. Mirrors the
 * controls.ts factory-selection rule: the Construction Yard (`building`) and non-factories
 * are excluded (they are not rallied). Read-only over the sim. Pure given the world.
 */
export function selectedFactoryRallyKind(world: World, id: number): QueueKind | undefined {
  const e = world.entities.get(id);
  if (!e || e.owner !== LOCAL_PLAYER || e.state === 2) return undefined;
  const name = world.types.nameOf(e.typeId);
  const def = name ? getBuildingDef(world.rules, name) : undefined;
  if (!def) return undefined;
  return rallyQueueKind(def.factoryKind);
}

/**
 * Resolve the rally marker to draw for a selection, or null. Draws ONLY for the PRIMARY
 * selected entity (selection[0], matching the HUD's primary-panel convention) when it is a
 * local UNIT-producing factory AND that factory's queue has a rally point set. Nothing for an
 * empty selection, a non-factory primary, a Construction Yard, or a factory whose queue has no
 * rally point. Cells are returned as fractional CELL CENTERS ready for cellToClient. Pure given
 * the world (reads selection + the off-band rally map only).
 */
export function resolveRallyMarker(
  world: World,
  selected: Iterable<number>,
): RallyMarker | null {
  // Primary selection is the FIRST id (mirrors hud.ts updateSelected keying on ids[0]).
  let primary: number | undefined;
  for (const id of selected) { primary = id; break; }
  if (primary === undefined) return null;
  const kind = selectedFactoryRallyKind(world, primary);
  if (kind === undefined) return null;
  const rally = rallyPointFor(world, LOCAL_PLAYER, kind);
  if (rally === undefined) return null;
  const e = world.entities.get(primary);
  if (!e) return null;
  const name = world.types.nameOf(e.typeId);
  const def = name ? getBuildingDef(world.rules, name) : undefined;
  const fw = def?.foundation.w ?? 1;
  const fh = def?.foundation.h ?? 1;
  // Factory anchor: the foundation CENTER cell, computed the SAME way the entity layer anchors a
  // building body — cellX + (fw-1)/2, cellY + (fh-1)/2 (entities.ts drawSprite). The old fw/2 form
  // was half a cell (+15px at zoom 1) too low, so the connector line hung below the building.
  const factoryCell = { x: e.cellX + (fw - 1) / 2, y: e.cellY + (fh - 1) / 2 };
  // Rally target: the leptons -> cell CENTER the rally was stored at. rally.{x,y} are the
  // exact leptons controls.ts pushed (cell center), so dividing by LEPTONS_PER_CELL yields
  // the fractional cell center directly.
  const rallyCell = { x: rally.x / LEPTONS_PER_CELL, y: rally.y / LEPTONS_PER_CELL };
  return { queueKind: kind, factoryCell, rallyCell };
}

/**
 * Manages the rally marker DOM: a flag decal at the rally cell + a connector line from the
 * factory to it, both positioned over the canvas via the renderer's cell->client projection.
 * Hidden entirely when {@link resolveRallyMarker} returns null (no factory selected / no rally).
 */
export class RallyOverlay {
  private readonly flag: HTMLElement;
  private readonly line: HTMLElement;

  constructor(
    private readonly container: HTMLElement,
    private readonly renderer: Renderer,
    private readonly input: InputController,
  ) {
    this.line = document.createElement('div');
    this.line.className = 'rally-line';
    this.line.style.display = 'none';
    this.container.appendChild(this.line);
    this.flag = document.createElement('div');
    this.flag.className = 'rally-flag';
    this.flag.style.display = 'none';
    this.container.appendChild(this.flag);
  }

  /** Redraw the rally marker for the current selection (call each rAF). */
  update(world: World): void {
    const marker = resolveRallyMarker(world, this.input.selected);
    if (!marker) {
      this.flag.style.display = 'none';
      this.line.style.display = 'none';
      return;
    }
    const rally = this.renderer.cellToClient(marker.rallyCell.x, marker.rallyCell.y);
    const factory = this.renderer.cellToClient(marker.factoryCell.x, marker.factoryCell.y);

    // Flag decal centered on the rally cell.
    this.flag.style.display = 'block';
    this.flag.style.left = `${rally.px}px`;
    this.flag.style.top = `${rally.py}px`;

    // Connector line from the factory to the rally cell: a 1px-tall bar rotated to the
    // angle between the two points, anchored at the factory end.
    const dx = rally.px - factory.px;
    const dy = rally.py - factory.py;
    const len = Math.sqrt(dx * dx + dy * dy);
    const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
    this.line.style.display = 'block';
    this.line.style.left = `${factory.px}px`;
    this.line.style.top = `${factory.py}px`;
    this.line.style.width = `${len}px`;
    this.line.style.transform = `rotate(${angleDeg}deg)`;
  }
}
