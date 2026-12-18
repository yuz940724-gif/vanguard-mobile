// Mouse + keyboard input -> typed sim orders. The ONLY writer into the sim is the
// order queue this module fills; it never touches world state.
//
// CONTROL SCHEME (RA2 "modern"/left-select-right-act):
//   * Left-click empty ground  : clear selection.
//   * Left-click own unit       : select it (replaces selection).
//   * Left-drag on ground       : band-box; selects all OWN units inside the box.
//   * Right-click ground        : MoveEntity for each selected unit, to STAGGERED
//                                 adjacent cells around the target (so a group does
//                                 not stack on one cell).
//   * Right-click hostile       : AttackEntity for each selected (armed) unit.
//   * D                         : DeployEntity on the selected MCV (SMCV -> Con Yard).
//   * A then left-click         : AttackMove selected units to the clicked cell.
//   * Arrow keys / screen-edge  : pan camera.  Mouse wheel: zoom.
//   * Sidebar item click        : StartProduction; a ready building enters PLACEMENT
//                                 mode (ghost follows cursor, left-click = PlaceBuilding).
//
// Placement mode is driven by checkPlacement (a pure world query) per cursor cell so
// the ghost paints green/red; the actual placement is a PlaceBuilding order.

import {
  OrderKind,
  QueueKind,
  LEPTONS_PER_CELL,
  checkPlacement,
  getBuildingDef,
  getUnitDef,
  type World,
  type Entity,
  type Order,
  type OrderDraft,
} from '@vanguard/sim';
import type { Renderer } from '@vanguard/render';
import { withOrderIndices } from './sim.js';
import { eventPlayerIndex, feedVictimId } from './hud.js';

/** The local human player index this client controls. */
export const LOCAL_PLAYER = 0;

/** Screen-edge scroll band (px from a canvas edge that triggers panning). */
const EDGE_MARGIN = 28;
/** Right-edge dead zone (px) matching the sidebar rail so HUD hover never scrolls. */
const SIDEBAR_DEADZONE = 208;
/** Camera pan speed in SCREEN px per SECOND (delta-time based; 60/144Hz feel alike). */
const PAN_SPEED = 720;
/** Diagonal pan normalization: scale each axis so |velocity| stays PAN_SPEED. */
const DIAG_SCALE = Math.SQRT1_2;
/** Max rAF dt (ms) fed to the pan integrator, so a stall can't teleport the camera. */
const MAX_PAN_DT_MS = 50;
/** Extra top inset (px) so hovering the top bar does not scroll the view up. */
const TOPBAR_DEADZONE = 40;
/**
 * Height (px) of the pointer-events:none top HUD bar (credits/power readout). Keep IN SYNC with
 * style.css `#topbar { height: 40px }` (and the minimap inset / edge-scroll deadzone, both 40).
 * A pointer above this band is over the HUD chrome, so the world cursor must read `default` there
 * instead of showing move/attack/harvest glyphs through the bar.
 */
const TOPBAR_H = 40;
/**
 * Off-canvas sentinel the stored pointer parks at when it leaves the window/canvas mid-drag or on
 * blur. Any negative value satisfies edgeScrollDir's off-canvas guard (mx<0 -> no scroll), so the
 * camera stops panning until the next real mousemove. Exported for the pointer-neutralize test.
 */
export const OFFSCREEN_POINTER = -1;

/** Placement mode state: the building type awaiting a click, or null. */
export interface PlacementState {
  readonly typeName: string;
  /** Current hovered anchor cell (top-left of footprint). */
  cellX: number;
  cellY: number;
  /** Whether the current cell is a legal placement (drives ghost color). */
  ok: boolean;
  /** Footprint size (cells). */
  readonly w: number;
  readonly h: number;
}

/** A minimal cell type. */
interface Cell {
  x: number;
  y: number;
}

/**
 * The narrow fog query the InputController needs: has the LOCAL player ever EXPLORED a cell?
 * The client's {@link clientFogView} (apps/client/src/fog.ts) already satisfies this via its
 * `cellState`, but the controller only needs the explored predicate — a tiny interface keeps the
 * dependency minimal and the test fakes trivial. When no gate is supplied (older call sites /
 * tests) every cell is treated as explored, preserving the pre-fog behavior. Explored (not merely
 * currently-visible) is the correct gate for ore: in RA2 ore you have SCOUTED but is now under fog
 * is still player knowledge you may command a harvester onto; ore under never-lifted shroud is not.
 */
export interface InputFogGate {
  isCellExplored(x: number, y: number): boolean;
}

/**
 * Owns selection, the pending-order queue, camera pan intent, and placement mode.
 * The loop calls {@link takePendingOrders} each tick; input handlers push drafts.
 */
export class InputController {
  /** Currently-selected OWN entity ids. */
  readonly selected = new Set<number>();
  /**
   * INSPECTED enemy entity id (a left-click on a hostile unit/building), or undefined. This is a
   * READ-ONLY inspect: it never enters an order loop (`this.selected` is the only order source), so
   * no command is ever issued to an enemy. It is unioned into the RENDER-facing selection so the
   * enemy highlights, and surfaced to the HUD name readout via {@link renderSelection}. Any own
   * select / band-select / empty-click clears it (see {@link clearInspect} callers).
   */
  inspected: number | undefined = undefined;
  /** Drafts accumulated since the last tick (drained by the loop). */
  private pending: OrderDraft[] = [];
  /** Set while the A key primes an attack-move for the next left-click. */
  private attackMoveArmed = false;
  /** Active building-placement ghost, or null. */
  placement: PlacementState | null = null;
  /** Keyboard pan intent, in screen px/frame (updated by key handlers). */
  private readonly panKeys = { up: false, down: false, left: false, right: false };
  /** Latest mouse position relative to the canvas (for edge-scroll + ghost). */
  private mouseX = 0;
  private mouseY = 0;
  /** Band-box drag anchor (client px) while a left-drag is in progress, or null. */
  private dragStart: { x: number; y: number } | null = null;
  /** True once a drag has moved far enough to count as a band-box (not a click). */
  private dragging = false;

  /**
   * Control groups 1..9 (index 0 unused). Each holds the assigned entity ids; dead/foreign ids
   * are pruned lazily on use. Client-side only — never enters the sim.
   */
  readonly groups: number[][] = Array.from({ length: 10 }, () => []);
  /** Wall-clock ms of the last press of each group hotkey (for double-tap-to-center). */
  private readonly groupLastTap: number[] = Array.from({ length: 10 }, () => 0);
  /** Camera bookmarks for F5..F8 (keyed 5..8), each a world cell or null. */
  private readonly bookmarks: ({ x: number; y: number } | null)[] = Array.from({ length: 9 }, () => null);
  /** Last event location parsed from the feed (for Space), or null. */
  private lastEventCell: { x: number; y: number } | null = null;
  /** How far into world.events we have scanned for a parseable location. */
  private eventScanIdx = 0;
  /** Ids ever owned by the local player (grows-only) — victim attribution for Space (c4 P2). */
  private readonly everLocalIds = new Set<number>();
  /** Whether the '?' keymap overlay is visible (read by the HUD). */
  helpOpen = false;
  /**
   * Whether the match-over VICTORY!/DEFEAT banner is currently on screen (wired by main.ts to
   * MatchOverlay.visible()). cycle-18 P2: while the banner shows, '?' must NOT open the help
   * modal — help would render invisibly UNDER the banner (z 240 < 245) while still modally
   * swallowing every game hotkey, reading as "keyboard died". Unset (menu-less harnesses,
   * tests) it defaults to not-visible.
   */
  matchOverVisible?: () => boolean;
  /**
   * Optional sidebar tab-focus callback the HUD wires after construction (main.ts). The tab
   * hotkeys (Q/W/R -> Build/Defense/Units) call this; left unset it is a no-op, so the hotkeys
   * simply do nothing until the HUD attaches it. Client-only UI — never touches the sim.
   */
  onFocusTab: ((kind: QueueKind) => void) | undefined = undefined;
  /** Wall-clock ms of the previous updateCamera call, for delta-time panning, or null. */
  private lastCameraMs: number | null = null;

  constructor(
    private readonly world: World,
    private readonly renderer: Renderer,
    private readonly canvas: HTMLCanvasElement,
    /**
     * The LOCAL player's fog gate (explored predicate). Optional: when omitted, {@link oreExplored}
     * treats every cell as explored, so callers/tests that predate fog keep their behavior. main.ts
     * wires the real {@link clientFogView} here so the harvest cursor and Harvest order never leak
     * ore under never-scouted shroud.
     */
    private readonly fogGate: InputFogGate | undefined = undefined,
  ) {
    this.install();
  }

  /** Drain the queued drafts into a tick's Order[] and clear the queue. */
  takePendingOrders(): Order[] {
    // Prune the selection here too (not only in updateCamera): input handlers run BETWEEN frames
    // and may push AttackEntity/Stop/etc. for an id the sim deleted this tick. Draining stale
    // orders would spam the sim with rejects for corpses; pruning first drops them at the source.
    this.pruneDeadSelection();
    if (this.pending.length === 0) return [];
    const orders = withOrderIndices(this.pending);
    this.pending = [];
    return orders;
  }

  /**
   * Drop selected ids whose entity no longer exists in the world (killed/removed since last frame).
   * The SOURCE-level fix for stale selection: the HUD "(+N more)" count, the primary-panel keying
   * off `ids[0]`, and every order loop (AttackEntity/Stop/Move over `this.selected`) all read this
   * set, so pruning it once keeps corpses out of all of them. Control groups keep their own lazy
   * pruning (pruneGroup on use). Called from updateCamera (per rAF) and takePendingOrders.
   */
  private pruneDeadSelection(): void {
    for (const id of this.selected) {
      if (this.world.entities.get(id) === undefined) this.selected.delete(id);
    }
  }

  /** Queue an order draft for the next tick. */
  private push(d: OrderDraft): void {
    this.pending.push(d);
  }

  /** The current pointer cell (map coordinate) under the mouse. */
  pointerCell(): Cell {
    return this.renderer.pickCell(this.mouseX, this.mouseY);
  }

  /** The active band-box rectangle in canvas pixels, or null when not dragging. */
  get bandBox(): ScreenRect | null {
    // Neutralized pointer (mouseleave/blur parks it at the off-screen sentinel): a
    // rect against {-1,-1} would corner-snap to the canvas top-left. Hide the box
    // until the pointer re-enters — same guard the placement ghost uses.
    if (this.mouseX < 0 || this.mouseY < 0) return null;
    return selectionRectOf(this.dragStart, { x: this.mouseX, y: this.mouseY }, this.dragging);
  }

  /**
   * The cursor visual mode for the current input state. Reads the entity + cell under the
   * cursor (only when a selection exists and no placement ghost is up, to avoid a pick every
   * frame with nothing selected). Cheap: a single pickEntity + one cell lookup per frame.
   * Render-side only — never issues an order or mutates the sim.
   */
  cursorMode(): CursorMode {
    // Over the top HUD bar (pointer-events:none) the world cursor must stay the plain arrow — the
    // move/attack/harvest glyphs must not bleed through the credits/power readout. The bar owns the
    // top TOPBAR_H px band; below it the world cursor is computed as usual.
    if (this.mouseY < TOPBAR_H) return 'default';
    const hasSelection = this.selected.size > 0;
    let hostile = false;
    let harvest = false;
    let refinery = false;
    let deploy = false;
    let impassable = false;
    if (hasSelection && !this.placement) {
      const id = this.renderer.pickEntity(this.worldView(), this.mouseX, this.mouseY);
      const t = id !== undefined ? this.world.entities.get(id) : undefined;
      // Round-4 c6 P2: the attack cursor must AGREE with what the click will do. The c2-P2
      // guard makes unarmed units (the MCV) skip force-target orders, so an unarmed-only
      // selection over a hostile shows the MOVE cursor (retail: unarmed units just walk),
      // never a lying crosshair. Buildings are skipped for the same reason as the order loop.
      hostile = !!t && t.owner !== LOCAL_PLAYER && t.state !== 2 && this.selectionHasArmedUnit();
      // Economy cursors only matter when a HARVESTER is selected. Compute once.
      const haveHarvester = this.selectionHasHarvester();
      if (haveHarvester && t && t.owner === LOCAL_PLAYER && t.state !== 2 && this.isRefineryEntity(t)) {
        refinery = true;
      }
      // A deployable unit UNDER the cursor and IN the selection shows the deploy cursor.
      if (t && this.selected.has(t.id) && this.isDeployableEntity(t)) deploy = true;
      const cell = this.pointerCell();
      if (haveHarvester && !refinery && this.oreExplored(cell.x, cell.y)) harvest = true;
      // cycle-24 P2: gate the no-entry cursor on EXPLORED exactly like the harvest cue above —
      // hovering never-scouted shroud must read as plain `move` for every cell, or the X/move
      // cursor pair maps hidden terrain passability (water/cliffs) before scouting.
      if (
        !this.world.isPassable(cell.x, cell.y) &&
        (this.fogGate === undefined || this.fogGate.isCellExplored(cell.x, cell.y))
      ) {
        impassable = true;
      }
    }
    return cursorModeFor({
      placing: this.placement !== null,
      attackArmed: this.attackMoveArmed,
      hostileUnderCursor: hostile,
      hasSelection,
      harvestUnderCursor: harvest,
      refineryUnderCursor: refinery,
      deployUnderCursor: deploy,
      impassableUnderCursor: impassable,
    });
  }

  /** True iff any selected entity is a harvester (def.isHarvester). */
  private selectionHasHarvester(): boolean {
    for (const id of this.selected) {
      const e = this.world.entities.get(id);
      if (e && this.isHarvesterEntity(e)) return true;
    }
    return false;
  }

  /** True iff `e` is a harvester unit (def.isHarvester). */
  private isHarvesterEntity(e: Entity): boolean {
    const def = getUnitDef(this.world.rules, this.typeNameOf(e.typeId) ?? '');
    return def?.isHarvester === true;
  }

  /** True iff `e` is an ore refinery building (def.isRefinery). */
  private isRefineryEntity(e: Entity): boolean {
    const def = getBuildingDef(this.world.rules, this.typeNameOf(e.typeId) ?? '');
    return def?.isRefinery === true;
  }

  /**
   * True iff `e` is a BUILDING (has a building def) — the inverse of {@link isOwnUnit}'s
   * unit test, using the same `getBuildingDef` predicate that bandSelect/isOwnUnit use.
   * Buildings are selectable but never receive move/attack-move/scatter orders (retail: a
   * move order on a building is a silent no-op, not a reject); the order-emission loops filter
   * on this so a selected building never spams a 'Cannot move there' feed row.
   */
  /**
   * True when the entity's def carries any weapon. Round-4 c2 P2: order loops skip UNARMED
   * units (the MCV) when force-targeting a hostile — emitting AttackEntity for them is a
   * guaranteed sim 'unarmed' reject that surfaced as a spurious "Cannot attack that" feed
   * row (the unarmed-BUILDING skip below already existed for exactly this reason; retail
   * shows no error — an unarmed unit simply doesn't attack).
   */
  private isArmedEntity(e: Entity): boolean {
    const def = getUnitDef(this.world.rules, this.typeNameOf(e.typeId) ?? '');
    if (!def) return false;
    return def.primaryWeapon !== '' || def.secondaryWeapon !== '';
  }

  /** True when ANY selected entity is an armed non-building unit (drives the attack cursor). */
  private selectionHasArmedUnit(): boolean {
    for (const id of this.selected) {
      const e = this.world.entities.get(id);
      if (e && !this.isBuildingEntity(e) && this.isArmedEntity(e)) return true;
    }
    return false;
  }

  private isBuildingEntity(e: Entity): boolean {
    return getBuildingDef(this.world.rules, this.typeNameOf(e.typeId) ?? '') !== undefined;
  }

  /** True iff `e` is a deployable unit (def.deploysInto set, e.g. the SMCV). */
  private isDeployableEntity(e: Entity): boolean {
    const def = getUnitDef(this.world.rules, this.typeNameOf(e.typeId) ?? '');
    return def?.deploysInto !== undefined && def.deploysInto !== '';
  }

  /** Ore bail count at a cell (0 out of bounds or off the ore grid). Read-only over the sim. */
  private oreAt(cx: number, cy: number): number {
    if (cx < 0 || cy < 0 || cx >= this.world.width || cy >= this.world.height) return 0;
    return this.world.game.global.oreByCell[cy * this.world.width + cx] ?? 0;
  }

  /**
   * True iff the cell holds ore the LOCAL player is ALLOWED to see/command onto: ore bails present
   * AND the cell has been explored (never-scouted shroud hides ore entirely). With no fog gate
   * (older/test call sites) the explored check is skipped, so this reduces to a plain ore check.
   * This is the single gate for BOTH the harvest cursor and the ore-branch of the Harvest order,
   * so unexplored ore behaves exactly as if no ore were there (plain move cursor + MoveEntity).
   */
  private oreExplored(cx: number, cy: number): boolean {
    if (this.oreAt(cx, cy) <= 0) return false;
    if (this.fogGate === undefined) return true;
    return this.fogGate.isCellExplored(cx, cy);
  }

  /** Per-frame camera update from held keys + screen-edge scroll. Call each rAF. */
  updateCamera(): void {
    // Prune corpses out of the selection once per frame (the per-rAF hook). Deleting from
    // this.selected while iterating a Set is safe (delete of the current key does not skip).
    this.pruneDeadSelection();
    this.scanEventLocation();
    // DELTA-TIME PAN: measure the wall-clock interval since the last frame (clamped to
    // MAX_PAN_DT_MS) and move PAN_SPEED px/second, so 60Hz and 144Hz displays pan at the
    // same on-screen speed. The first call establishes the baseline and pans nothing.
    const now = this.nowMs();
    const last = this.lastCameraMs;
    this.lastCameraMs = now;
    if (last === null) return;
    const dtMs = Math.min(MAX_PAN_DT_MS, Math.max(0, now - last));

    // Accumulate a per-axis direction in {-1,0,1} from held keys + screen edges.
    let dirX = 0;
    let dirY = 0;
    if (this.panKeys.left) dirX -= 1;
    if (this.panKeys.right) dirX += 1;
    if (this.panKeys.up) dirY -= 1;
    if (this.panKeys.down) dirY += 1;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const edge = this.mobileInput ? {dx:0,dy:0} : edgeScrollDir(this.mouseX, this.mouseY, w, h);
    dirX += edge.dx;
    dirY += edge.dy;
    const v = panVelocity(dirX, dirY, dtMs);
    if (v.dx !== 0 || v.dy !== 0) {
      // Use the APPLIED delta (post map-bounds clamp) returned by panBy, NOT the requested
      // velocity: at the map edge the clamp absorbs part of the pan, so freezing the anchor by
      // the requested delta would drift it off its world point. The applied delta is what the
      // camera actually moved, so the anchor cancels it exactly.
      const applied = this.renderer.panBy(v.dx, v.dy);
      // BAND-BOX ANCHOR FREEZE: while a band-box drag is in progress the anchor is stored in
      // CLIENT px, but panning the camera slides every world point across the screen. Shift the
      // stored anchor by the SAME screen delta the pan applied so it stays pinned to its original
      // world point (a panBy(dx,dy) moves a fixed world point by (-dx,-dy) client px). Without this
      // the box's anchor corner drifts as the camera moves mid-drag.
      if (this.dragStart) this.dragStart = freezeAnchor(this.dragStart, applied.dx, applied.dy);
    }
  }

  /** Refresh the placement ghost's hovered cell + validity (call each frame). */
  updatePlacement(): void {
    if (!this.placement) return;
    // NEUTRALIZED-POINTER GUARD: when the pointer left the canvas/window (mouseleave/blur
    // parks the stored pointer at OFFSCREEN_POINTER), re-picking would call pickCell(-1,-1)
    // and snap the ghost to a corner cell. Keep the PREVIOUS hovered cell (and validity)
    // unchanged — the ghost stays put until the next real mousemove restores the pointer.
    if (this.mouseX < 0 || this.mouseY < 0) return;
    const c = this.mobileInput ? {x:this.placement.cellX,y:this.placement.cellY}:this.pointerCell();
    this.placement.cellX = c.x;
    this.placement.cellY = c.y;
    const r = checkPlacement(this.world, LOCAL_PLAYER, this.placement.typeName, c.x, c.y);
    this.placement.ok = r.ok;
  }

  /** Enter placement mode for a ready building type. */
  beginPlacement(typeName: string): void {
    const def = getBuildingDef(this.world.rules, typeName);
    if (!def) return;
    // Disarm any pending attack-move: entering placement (via a READY cameo click) must not
    // leave the A-arm live, or the NEXT plain left-click after placing fires a stray AttackMove.
    // ESC does the same; beginPlacement/commitPlacement mirror it.
    this.attackMoveArmed = false;
    this.placement = {
      typeName: typeName.toUpperCase(),
      cellX: 0,
      cellY: 0,
      ok: false,
      w: def.foundation.w,
      h: def.foundation.h,
    };
  }

  /** Cancel any active placement ghost. Also disarms a primed attack-move: every
   * placement exit path (begin/commit/ESC/right-click-cancel) must clear the arm,
   * or the NEXT left-click silently issues an attack-move. */
  cancelPlacement(): void {
    this.placement = null;
    this.attackMoveArmed = false;
  }

  /** Queue a StartProduction order for a type (sidebar click). */
  startProduction(typeName: string): void {
    this.push({ kind: OrderKind.StartProduction, playerIndex: LOCAL_PLAYER, typeName });
  }

  /** Queue a SetCredits cheat (dev sandbox convenience; used by selftest too). */
  setCredits(credits: number): void {
    this.push({ kind: OrderKind.SetCredits, playerIndex: LOCAL_PLAYER, credits });
  }

  /**
   * Cancel one queued item of a type on a production line (sidebar right-click;
   * the HUD's CancelProductionBridge). RA2 cancels from the TAIL first — repeated
   * right-clicks unwind a stack of queued units before touching the active item;
   * the sim refunds exactly the spent credits. No-op when nothing of the type is
   * queued (nameOf comparison — the type may not be interned yet).
   */
  cancelProduction(queueKind: number, typeName: string): void {
    const queue = this.world.game.players[LOCAL_PLAYER]?.production[queueKind];
    if (!queue) return;
    const i = cancelIndexFor(queue.items, (id) => this.world.types.nameOf(id), typeName);
    if (i >= 0) {
      this.push({ kind: OrderKind.CancelProduction, playerIndex: LOCAL_PLAYER, queueKind, itemIndex: i });
    }
  }

  // --- event wiring -------------------------------------------------------

  // Pocket controls share the order queue and the same fog-aware pickers as the mouse.
  mobileInput=false;
  boxArmed=false;
  get advancing(){return this.attackMoveArmed}
  armAdvance(){
    this.boxArmed=false;
    this.attackMoveArmed=!this.attackMoveArmed;
  }
  selectArmy(){
    this.inspected=undefined;this.selected.clear();
    for(const e of this.world.entities.valuesInOrder()){
      if(e.owner===0 && e.state!==2 && !this.isBuildingEntity(e) && !this.isHarvesterEntity(e) && this.isArmedEntity(e))this.selected.add(e.id);
    }
  }
  halt(){
    for(const id of this.selected)this.push({kind:OrderKind.Stop,playerIndex:0,entityId:id});
    this.attackMoveArmed=false;
  }
  confirm(){
    if(!this.placement)return;
    const {cellX,cellY,typeName}=this.placement;
    if(!checkPlacement(this.world,0,typeName,cellX,cellY).ok)return;
    this.push({ kind:OrderKind.PlaceBuilding,playerIndex:0,typeName,cellX,cellY });
    this.cancelPlacement()
  }
  preview(type:string) {
    this.boxArmed=false;
    this.beginPlacement(type);
    const p=this.placement;
    if(!p)return;
    this.mobileInput=true;
    this.mouseX=this.canvas.clientWidth*.5;this.mouseY=this.canvas.clientHeight*.5;
    const center=this.pointerCell();
    let best=Infinity;
    for(const b of this.world.entities.valuesInOrder()){
      if(b.owner!==0||!this.isBuildingEntity(b))continue;
      for(let y=b.cellY-7;y<=b.cellY+7;y++)for(let x=b.cellX-7;x<=b.cellX+7;x++){
        let d=(center.x-x-p.w/2)**2+(center.y-y-p.h/2)**2;
        if(d>=best)continue;
        // Leave lanes between structures, especially in front of production exits.
        for(const f of this.world.entities.valuesInOrder()){
          if(f.owner!==0||!this.isBuildingEntity(f))continue;
          const foot=getBuildingDef(this.world.rules,this.typeNameOf(f.typeId)!)!.foundation;
          const gapX=Math.max(0,x-f.cellX-foot.w,f.cellX-x-p.w);
          const gapY=Math.max(0,y-f.cellY-foot.h,f.cellY-y-p.h);
          const margin=Math.max(gapX,gapY);
          d+=margin===0?55:margin===1?12:0;
          if(Math.abs(x-y-f.cellX+f.cellY)<p.w+foot.w-1&&Math.abs(x+y-f.cellX-f.cellY)<8)d+=24;
        }
        for(let j=0;j<p.h;j++)for(let i=0;i<p.w;i++)if(this.oreAt(x+i,y+j)>0)d+=80;
        const pos=this.renderer.cellToClient(x+p.w/2,y+p.h/2);
        if(pos.px<45||pos.py<80||pos.px>innerWidth-45||pos.py>innerHeight-95)d+=32;
        if(d>=best||!checkPlacement(this.world,0,type,x,y).ok)continue;
        best=d;p.cellX=x;p.cellY=y;p.ok=true;
      }
    }
    if(!Number.isFinite(best)){p.cellX=center.x;p.cellY=center.y}
    const pos=this.renderer.cellToClient(p.cellX+p.w/2,p.cellY+p.h/2);
    if(pos.px<55||pos.py<106||pos.px>innerWidth-55||pos.py>innerHeight-108)
      this.renderer.centerOnCell(p.cellX,p.cellY);
  }
  private touchTap(x:number,y:number){
    this.mouseX=x;this.mouseY=y;
    this.boxArmed=false;
    if(this.placement){
      const c=this.pointerCell(),p=this.placement;
      p.cellX=c.x-Math.floor(p.w/2);p.cellY=c.y-Math.floor(p.h/2);
      this.updatePlacement();return
    }
    if(this.attackMoveArmed){this.issueAttackMove(x,y);this.attackMoveArmed=false;return}
    let id=this.renderer.pickEntity(this.worldView(),x,y);
    if(id===undefined){
      // A slightly wider hit area for tiny soldiers. Never query through fog.
      for(const [dx,dy] of [[0,8],[0,-8],[9,0],[-9,0],[0,14]] as const){
        const test=this.renderer.pickEntity(this.worldView(),x+dx,y+dy);
        if(test!==undefined){id=test;x+=dx;y+=dy;break}
      }
    }
    const hit=id!==undefined?this.world.entities.get(id):undefined;
    if(hit?.owner===0 && !(this.isRefineryEntity(hit)&&this.selectionHasHarvester())){
      this.leftClickOrDouble(x,y);
    }else if(this.selected.size>0)this.onRightClick(x,y);
    else this.leftClickSelect(x,y)
  }
  enableTouch(){
    const c=this.canvas;
    const pts=new Map<number,Cell>();
    let multi=false,slid=false;
    let first={x:0,y:0};
    const stop=()=>{
      pts.clear();multi=false;slid=false;this.dragging=false;this.dragStart=null;
    };
    window.addEventListener('resize',stop);
    window.addEventListener('blur',stop);
    c.addEventListener('pointerdown',e=>{
      if(e.pointerType==='mouse')return;
      e.preventDefault();this.mobileInput=true;
      c.setPointerCapture(e.pointerId);const pos=this.localPos(e);pts.set(e.pointerId,pos);
      if(pts.size!==1||multi){multi=true;this.dragStart=null;return}
      first=pos;slid=false;
      if(this.boxArmed)this.dragStart=first;
    });
    c.addEventListener('pointermove',e=>{
      const old=pts.get(e.pointerId);if(!old)return;
      e.preventDefault();const now=this.localPos(e);pts.set(e.pointerId,now);
      if(multi){
        if(pts.size!==2)return;
        const other=[...pts.entries()].find(([n])=>n!==e.pointerId)![1];
        const before=Math.hypot(old.x-other.x,old.y-other.y),after=Math.hypot(now.x-other.x,now.y-other.y);
        this.renderer.panBy((old.x-now.x)/2,(old.y-now.y)/2);
        if(before>14&&after>14)this.renderer.zoomStep(this.renderer.zoomLevel()*(after/before-1),(now.x+other.x)/2,(now.y+other.y)/2,true);
        return
      }
      if(!slid&&Math.hypot(now.x-first.x,now.y-first.y)<7)return;
      const from=slid?old:first;slid=true;
      if(this.boxArmed){this.dragging=true;this.mouseX=now.x;this.mouseY=now.y}
      else this.renderer.panBy(from.x-now.x,from.y-now.y)
    });
    c.addEventListener('pointerup',e=>{
      if(!pts.delete(e.pointerId))return;
      const pos=this.localPos(e);
      if(!multi){
        if(slid&&this.boxArmed){this.bandSelect(first,pos);this.boxArmed=false}
        else if(!slid)this.touchTap(pos.x,pos.y)
      }
      if(!pts.size)stop()
    });
    c.addEventListener('pointercancel',stop);
    c.addEventListener('lostpointercapture',e=>{if(pts.has(e.pointerId))stop()});
  }


  private install(): void {
    const c = this.canvas;
    c.addEventListener('mousemove', (e) => this.onMouseMove(e));
    c.addEventListener('mousedown', (e) => this.onMouseDown(e));
    // MOUSEUP ON WINDOW (not canvas): a band-box drag that ENDS outside the canvas would never
    // receive a canvas mouseup, leaving the drag state stuck (the box freezes on-screen and the
    // next click mis-fires). Listening on the window catches the release wherever it lands.
    window.addEventListener('mouseup', (e) => this.onMouseUp(e));
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    // RUNAWAY EDGE-SCROLL GUARD: if the pointer leaves the window/canvas mid-edge-scroll the last
    // mousemove leaves mouseX/mouseY stale INSIDE a scroll band, so the camera pans forever. Blur
    // and mouseleave neutralize the stored pointer to an off-canvas sentinel that edgeScrollDir
    // treats as no-scroll.
    c.addEventListener('mouseleave', () => this.neutralizePointer());
    window.addEventListener('blur', () => this.onFocusLost());
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => this.onKeyUp(e));
  }

  /**
   * Park the stored pointer OFF the canvas (an off-screen sentinel {@link edgeScrollDir} reads as
   * no-scroll) so a pointer that left the window mid-edge-scroll stops panning the camera. Called
   * on canvas mouseleave and window blur.
   */
  private neutralizePointer(): void {
    this.mouseX = OFFSCREEN_POINTER;
    this.mouseY = OFFSCREEN_POINTER;
  }

  /**
   * Full input reset on window blur. Beyond parking the pointer: a key or button
   * RELEASED while another window holds focus delivers its keyup/mouseup to THAT
   * window, so held state would stick on return — an arrow-pan that never stops,
   * a band-box that stays live. Alt-tab drops all held input, matching retail.
   */
  private onFocusLost(): void {
    this.neutralizePointer();
    this.panKeys.up = this.panKeys.down = this.panKeys.left = this.panKeys.right = false;
    this.dragStart = null;
    this.dragging = false;
  }

  private localPos(e: MouseEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private onMouseMove(e: MouseEvent): void {
    this.mobileInput=false;
    const p = this.localPos(e);
    this.mouseX = p.x;
    this.mouseY = p.y;
    if (this.dragStart) {
      const dx = p.x - this.dragStart.x;
      const dy = p.y - this.dragStart.y;
      if (dx * dx + dy * dy > 36) this.dragging = true;
    }
  }

  private onMouseDown(e: MouseEvent): void {
    const p = this.localPos(e);
    if (e.button === 0) {
      // Placement click takes priority.
      if (this.placement) {
        this.mobileInput=false;
        this.mouseX=p.x;this.mouseY=p.y;
        this.commitPlacement();
        return;
      }
      this.dragStart = { x: p.x, y: p.y };
      this.dragging = false;
    } else if (e.button === 2) {
      // Right-click: cancel placement or a primed attack-move, else issue move/attack.
      if (this.placement) {
        this.cancelPlacement();
        return;
      }
      // RA2: right-click while the attack-move cursor is ARMED (A pressed) CANCELS the arm
      // and CONSUMES the click — it does NOT also issue a move/attack. Mirrors the
      // placement-cancel path above; without this the arm survived the right-click and the
      // NEXT plain left-click fired a stray AttackMove.
      if (this.attackMoveArmed) {
        this.attackMoveArmed = false;
        return;
      }
      this.onRightClick(p.x, p.y);
    }
  }

  private onMouseUp(e: MouseEvent): void {
    if (e.button !== 0 || !this.dragStart) return;
    const p = this.localPos(e);
    if (this.dragging) {
      this.bandSelect(this.dragStart, p);
    } else if (this.attackMoveArmed) {
      this.issueAttackMove(p.x, p.y);
    } else {
      this.leftClickOrDouble(p.x, p.y);
    }
    // Attack-move is a ONE-SHOT arm: consume it on ANY left-release (a plain click fires it, a
    // band-box drag or placement cancels it) so a later plain click never fires a stray AttackMove.
    this.attackMoveArmed = false;
    this.dragStart = null;
    this.dragging = false;
  }

  /** Wall-clock ms of the last left-click on a unit, and its type, for double-click detection. */
  private lastClickMs = 0;
  private lastClickType: number | undefined = undefined;

  /**
   * A single left-click selects the clicked unit; a SECOND click on a unit of the SAME type
   * within {@link DOUBLE_TAP_MS} selects all own units of that type on screen (RA2 double-click).
   */
  private leftClickOrDouble(px: number, py: number): void {
    const id = this.renderer.pickEntity(this.worldView(), px, py);
    const ent = id !== undefined ? this.world.entities.get(id) : undefined;
    const now = this.nowMs();
    // DEPLOY-ON-CLICK (retail): left-click on the ALREADY-SELECTED deployable (the MCV) DEPLOYS it —
    // matching the deploy cursor the frame shows over it (same predicate as deployUnderCursor). This
    // is the mouse equivalent of the D key. Only fires when that deployable is the pick AND is in the
    // selection, so clicking a DIFFERENT unit still selects normally. Non-deployables are unaffected,
    // so double-click type-select for tanks below is preserved.
    if (ent && this.selected.has(ent.id) && this.isDeployableEntity(ent)) {
      this.push({ kind: OrderKind.DeployEntity, playerIndex: LOCAL_PLAYER, entityId: ent.id });
      // Consume any pending double-click state so a follow-up click doesn't type-select.
      this.lastClickMs = 0;
      this.lastClickType = undefined;
      return;
    }
    if (this.isOwnUnit(ent) && this.lastClickType === ent.typeId && now - this.lastClickMs <= DOUBLE_TAP_MS) {
      this.selectSameTypeOnScreen(ent.typeId);
      this.lastClickMs = 0; // consume so a triple-click doesn't re-fire
      this.lastClickType = undefined;
      return;
    }
    this.leftClickSelect(px, py);
    this.lastClickMs = now;
    this.lastClickType = this.isOwnUnit(ent) ? ent.typeId : undefined;
  }

  /**
   * Left-click selection: pick an OWN entity (replaces selection), else INSPECT a hostile
   * unit/building (selection stays empty; the inspected id highlights + names in the HUD), else
   * clear both. An own-select or an empty click always clears any prior inspect — only a click that
   * lands on a live enemy sets it.
   */
  private leftClickSelect(px: number, py: number): void {
    const id = this.renderer.pickEntity(this.worldView(), px, py);
    this.selected.clear();
    this.inspected = undefined;
    if (id !== undefined) {
      const e = this.world.entities.get(id);
      if (!e || e.state === 2) return;
      if (e.owner === LOCAL_PLAYER) this.selected.add(id);
      else this.inspected = id;
    }
  }

  /**
   * The RENDER-facing selection: own selected ids, PLUS the inspected enemy id (so it highlights
   * and the HUD names it). Order paths deliberately read {@link selected} only, never this union, so
   * an inspected enemy never receives a command. Returns `selected` unchanged when nothing is
   * inspected (no extra allocation on the common path). Read-only.
   *
   * TODO(lane B / hud.ts): the HUD's selected-panel (hud.ts updateSelected) reads `input.selected`
   * DIRECTLY, so an inspected-only enemy currently shows NO name readout — only the render
   * highlight surfaces it. To name the inspected enemy in the HUD panel, hud.ts should read
   * `input.renderSelection()` (or a dedicated `input.inspected`) for its primary-name lookup. Kept
   * out of this lane since hud.ts is lane-B owned; the render highlight is wired here.
   */
  renderSelection(): ReadonlySet<number> {
    if (this.inspected === undefined) return this.selected;
    // Only surface a LIVE inspected id; a corpse/removed id is dropped so a stale highlight never
    // lingers (the sim may have deleted it since the click).
    if (this.world.entities.get(this.inspected) === undefined) {
      this.inspected = undefined;
      return this.selected;
    }
    const union = new Set(this.selected);
    union.add(this.inspected);
    return union;
  }

  /** Band-box: select all own, live units whose DRAWN screen position is inside the drawn box. */
  private bandSelect(a: { x: number; y: number }, b: { x: number; y: number }): void {
    // Test each unit's SCREEN position (projected via cellToClient — the same forward projection
    // the entity layer draws with) against the drawn axis-aligned rectangle. The old code took the
    // cell-space bbox of the four screen corners, which is an ISO DIAMOND, not the drawn box — so a
    // wide/short drag grabbed units well outside the rectangle and missed units in its corners.
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
    const y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
    this.selected.clear();
    this.inspected = undefined; // a band-box is an own-select; it clears any enemy inspect
    for (const e of this.world.entities.valuesInOrder()) {
      if (e.owner !== LOCAL_PLAYER || e.state === 2) continue;
      // Buildings are not band-selectable (units only, RA2 behavior).
      if (getBuildingDef(this.world.rules, this.typeNameOf(e.typeId) ?? '')) continue;
      const p = this.renderer.cellToClient(e.posX / LEPTONS_PER_CELL, e.posY / LEPTONS_PER_CELL);
      if (p.px >= x0 && p.px <= x1 && p.py >= y0 && p.py <= y1) this.selected.add(e.id);
    }
  }

  /** Right-click: attack a hostile under the cursor, else route harvest / spread-move / set rally. */
  private onRightClick(px: number, py: number): void {
    // A right-click issues no command to an inspected enemy: with only an inspect active (no own
    // selection) it simply CLEARS the inspect and does nothing else.
    if (this.selected.size === 0) {
      this.inspected = undefined;
      return;
    }
    const targetId = this.renderer.pickEntity(this.worldView(), px, py);
    if (targetId !== undefined) {
      const t = this.world.entities.get(targetId);
      if (t && t.owner !== LOCAL_PLAYER && t.state !== 2) {
        for (const id of this.selected) {
          // BUILDINGS never force-target: a selected building (even an ARMED defense like NALASR,
          // whose sim attackEntity is accepted) is skipped for consistency with the other order
          // loops — player force-target of defenses is out-of-slice (defenses auto-acquire on their
          // own; there is no force-fire in v1). Emitting AttackEntity for an UNARMED building the
          // sim rejects as 'unarmed' produced a spurious 'Cannot attack that' feed row.
          const e = this.world.entities.get(id);
          if (e && this.isBuildingEntity(e)) continue;
          // Round-4 c2 P2 + c6 P2: an unarmed UNIT (the MCV) cannot attack — retail walks it
          // toward the target instead of erroring, so issue a plain move to the target's cell.
          if (e && !this.isArmedEntity(e)) {
            // MoveEntity carries LEPTON targetX/targetY (orders.ts) — c7 P1: the first cut sent
            // cellX/cellY, which the sim never reads, defaulting the walk to map cell (0,0).
            const wx = t.cellX * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1);
            const wy = t.cellY * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1);
            this.push({ kind: OrderKind.MoveEntity, playerIndex: LOCAL_PLAYER, entityId: id, targetX: wx, targetY: wy });
            continue;
          }
          this.push({ kind: OrderKind.AttackEntity, playerIndex: LOCAL_PLAYER, entityId: id, targetId });
        }
        return;
      }
      // OWN REFINERY under the cursor: selected harvesters DOCK there (Harvest with refineryId);
      // any non-harvesters in the same selection fall through to a plain move to the refinery cell
      // (today's behavior — a tank right-clicking a refinery just moves near it).
      if (t && t.owner === LOCAL_PLAYER && t.state !== 2 && this.isRefineryEntity(t)) {
        const harvesters: number[] = [];
        const others: number[] = [];
        for (const id of this.selected) {
          const e = this.world.entities.get(id);
          if (!e) continue;
          (this.isHarvesterEntity(e) ? harvesters : others).push(id);
        }
        if (harvesters.length > 0) {
          for (const id of harvesters) {
            this.push({
              kind: OrderKind.Harvest,
              playerIndex: LOCAL_PLAYER,
              entityId: id,
              cellX: t.cellX,
              cellY: t.cellY,
              refineryId: targetId,
            });
          }
          if (others.length > 0) this.spreadMove(t.cellX, t.cellY, others);
          return;
        }
        // No harvesters selected -> plain move to the refinery cell (fall through below).
      }
    }
    const cell = this.renderer.pickCell(px, py);
    // NO-ENTRY (retail): the X cursor over IMPASSABLE terrain SUPPRESSES the plain MOVE — no
    // MoveEntity, no reject spam. This is the same predicate cursorMode() uses for the no-entry
    // cursor, so the cursor and the click agree. Group moves whose CLICKED cell is impassable are
    // suppressed too — retail does not "move near". BUT rally-point sets are NOT a movement: retail
    // lets you rally a factory onto ANY cell (impassable included — the sim leaves a unit produced
    // onto an impassable rally Idle, production.ts). So the guard gates ONLY the mover spread-move
    // below, never the rally/harvest branches, which emit regardless of passability.
    const passable = this.world.isPassable(cell.x, cell.y);
    // ORE under the cursor with HARVESTER(s) selected: issue a Harvest order per harvester to that
    // ore cell (auto-nearest refinery on return). Non-harvesters in the same selection still
    // spread-move to the cell, so a mixed band stays useful.
    const oreHere = this.oreExplored(cell.x, cell.y);
    // A right-click on ground with FACTORIES in the selection sets their production
    // rally point (leptons at the clicked cell center); movable units in the same
    // selection still spread-move. Buildings never move, so they get no MoveEntity.
    const leptonX = cell.x * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1);
    const leptonY = cell.y * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1);
    const movers: number[] = [];
    for (const id of this.selected) {
      const e = this.world.entities.get(id);
      if (!e) continue;
      if (oreHere && this.isHarvesterEntity(e)) {
        this.push({ kind: OrderKind.Harvest, playerIndex: LOCAL_PLAYER, entityId: id, cellX: cell.x, cellY: cell.y });
        continue;
      }
      const kind = this.factoryQueueKind(e);
      if (kind !== undefined) {
        this.push({ kind: OrderKind.SetRallyPoint, playerIndex: LOCAL_PLAYER, queueKind: kind, leptonX, leptonY });
        continue;
      }
      // BUILDINGS are selectable but NEVER move: a non-factory building (or the con yard, whose
      // rally kind is undefined) in the selection must not receive a MoveEntity — retail treats a
      // move order on a building as a silent no-op, not a 'Cannot move there' reject. Skip it.
      if (this.isBuildingEntity(e)) continue;
      movers.push(id);
    }
    // Impassable clicked cell suppresses the plain move (rally/harvest already emitted above).
    if (passable && movers.length > 0) this.spreadMove(cell.x, cell.y, movers);
  }

  /**
   * The QueueKind a selected entity's rally point targets when it is a UNIT-producing
   * factory (Barracks -> Infantry, War Factory -> Vehicle), or undefined otherwise. The
   * Construction Yard (factoryKind 'building') is excluded: buildings are placed by the
   * player, not rallied. Read-only over the sim.
   */
  private factoryQueueKind(e: Entity): QueueKind | undefined {
    const name = this.typeNameOf(e.typeId);
    const def = name ? getBuildingDef(this.world.rules, name) : undefined;
    return def ? rallyQueueKind(def.factoryKind) : undefined;
  }

  /**
   * Attack-move all selected to a clicked cell. If the click lands ON a hostile entity,
   * issue a DIRECT AttackEntity against it instead (RA2: A+click on a target focuses fire
   * on that unit rather than attack-moving to its cell).
   */
  private issueAttackMove(px: number, py: number): void {
    const targetId = this.renderer.pickEntity(this.worldView(), px, py);
    if (targetId !== undefined) {
      const t = this.world.entities.get(targetId);
      if (t && t.owner !== LOCAL_PLAYER && t.state !== 2) {
        for (const id of this.selected) {
          // BUILDINGS never force-target (see onRightClick): a selected building — armed or not —
          // is skipped, matching the plain-move / attack-move / scatter loops. Player force-target
          // of defenses is out-of-slice; the sim rejects an unarmed building as a feed-spam reject.
          const e = this.world.entities.get(id);
          if (e && this.isBuildingEntity(e)) continue;
          // Round-4 c2 P2 + c6 P2: unarmed units walk to the target instead of a silent no-op.
          if (e && !this.isArmedEntity(e)) {
            // MoveEntity carries LEPTON targetX/targetY (orders.ts) — c7 P1: the first cut sent
            // cellX/cellY, which the sim never reads, defaulting the walk to map cell (0,0).
            const wx = t.cellX * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1);
            const wy = t.cellY * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1);
            this.push({ kind: OrderKind.MoveEntity, playerIndex: LOCAL_PLAYER, entityId: id, targetX: wx, targetY: wy });
            continue;
          }
          this.push({ kind: OrderKind.AttackEntity, playerIndex: LOCAL_PLAYER, entityId: id, targetId });
        }
        return;
      }
    }
    const cell = this.renderer.pickCell(px, py);
    for (const id of this.selected) {
      // BUILDINGS are selectable but never attack-move (retail: silent no-op). Skip them so a
      // selected building in a mixed band never emits an order the sim rejects as a feed row.
      const e = this.world.entities.get(id);
      if (e && this.isBuildingEntity(e)) continue;
      this.push({ kind: OrderKind.AttackMove, playerIndex: LOCAL_PLAYER, entityId: id, targetX: cell.x, targetY: cell.y });
    }
  }

  /**
   * MoveEntity for each selected unit toward STAGGERED cells around the target so a
   * group spreads instead of stacking. The offsets walk an expanding ring in a fixed
   * (deterministic) order; the sim clamps to the nearest reachable cell if a target
   * is blocked. Move targets are given in LEPTONS (cell center).
   */
  private spreadMove(cx: number, cy: number, ids: Iterable<number> = this.selected): void {
    const list = ids === this.selected ? [...this.selected] : [...ids];
    const offsets = spreadOffsets(list.length);
    let i = 0;
    for (const id of list) {
      const off = offsets[i++] ?? { dx: 0, dy: 0 };
      const tx = (cx + off.dx) * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1);
      const ty = (cy + off.dy) * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1);
      this.push({ kind: OrderKind.MoveEntity, playerIndex: LOCAL_PLAYER, entityId: id, targetX: tx, targetY: ty });
    }
  }

  /** Deploy the (first) selected MCV, if any is deployable. */
  deploySelected(): void {
    for (const id of this.selected) {
      const e = this.world.entities.get(id);
      if (!e) continue;
      const name = this.typeNameOf(e.typeId);
      const def = name ? this.world.rules.units.get(name.toUpperCase()) : undefined;
      if (def?.deploysInto) {
        this.push({ kind: OrderKind.DeployEntity, playerIndex: LOCAL_PLAYER, entityId: id });
        return;
      }
    }
  }

  // --- selection QoL ------------------------------------------------------

  /** True iff `e` is a live, local-player unit (not a building). */
  private isOwnUnit(e: Entity | undefined): e is Entity {
    if (!e || e.owner !== LOCAL_PLAYER || e.state === 2) return false;
    return !getBuildingDef(this.world.rules, this.typeNameOf(e.typeId) ?? '');
  }

  /** The set of cells currently visible on screen (client viewport), as a bbox in cells. */
  private screenBounds(): { minX: number; maxX: number; minY: number; maxY: number } {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const corners = [
      this.renderer.pickCell(0, 0),
      this.renderer.pickCell(w, 0),
      this.renderer.pickCell(0, h),
      this.renderer.pickCell(w, h),
    ];
    return {
      minX: Math.min(...corners.map((c) => c.x)),
      maxX: Math.max(...corners.map((c) => c.x)),
      minY: Math.min(...corners.map((c) => c.y)),
      maxY: Math.max(...corners.map((c) => c.y)),
    };
  }

  /** True iff the entity's cell lies within the on-screen bbox. */
  private onScreen(e: Entity, b: { minX: number; maxX: number; minY: number; maxY: number }): boolean {
    const cx = Math.floor(e.posX / LEPTONS_PER_CELL);
    const cy = Math.floor(e.posY / LEPTONS_PER_CELL);
    return cx >= b.minX && cx <= b.maxX && cy >= b.minY && cy <= b.maxY;
  }

  /**
   * Select all OWN units of a given type that are visible on screen. `typeId` defaults to the
   * primary selected unit's type. RA2 E / double-click behavior. No-op if nothing is selected.
   */
  selectSameTypeOnScreen(typeId?: number): void {
    const wantType = typeId ?? this.primaryType();
    if (wantType === undefined) return;
    const b = this.screenBounds();
    this.selected.clear();
    this.inspected = undefined; // own-select clears any enemy inspect
    for (const e of this.world.entities.valuesInOrder()) {
      if (!this.isOwnUnit(e) || e.typeId !== wantType) continue;
      if (this.onScreen(e, b)) this.selected.add(e.id);
    }
  }

  /** The typeId of the primary (first) selected entity, or undefined. */
  private primaryType(): number | undefined {
    for (const id of this.selected) return this.world.entities.get(id)?.typeId;
    return undefined;
  }

  /**
   * Select all OWN COMBAT units on screen (Ctrl+A). "Combat" = armed units, DELIBERATELY
   * EXCLUDING harvesters and the MCV (deploysInto): these are economy/base pieces you rarely
   * want in an attack move. A unit counts as combat when its def is armed (a non-empty primary
   * or secondary weapon) OR — as a fallback for unarmed-but-offensive slice units — any unit
   * that is neither a harvester nor an MCV. We keep the stricter armed test primary and use the
   * fallback only when the def is missing, so the documented exclusions always hold.
   */
  selectCombatOnScreen(): void {
    const b = this.screenBounds();
    this.selected.clear();
    this.inspected = undefined; // own-select clears any enemy inspect
    for (const e of this.world.entities.valuesInOrder()) {
      if (!this.isOwnUnit(e) || !this.onScreen(e, b)) continue;
      const def = getUnitDef(this.world.rules, this.typeNameOf(e.typeId) ?? '');
      if (!def) continue;
      if (def.isHarvester || def.deploysInto) continue; // exclude harvesters + MCV
      const armed = def.primaryWeapon !== '' || def.secondaryWeapon !== '';
      if (armed) this.selected.add(e.id);
    }
  }

  // --- control groups -----------------------------------------------------

  /** Assign the current selection to control group n (1..9). Ctrl+n. */
  assignGroup(n: number): void {
    if (n < 1 || n > 9) return;
    this.groups[n] = [...this.selected];
  }

  /**
   * Select control group n (bare n key). Prunes dead/foreign ids first. A double-tap within
   * {@link DOUBLE_TAP_MS} also centers the camera on the group's centroid. `now` is injectable
   * for tests; defaults to the render-side wall clock.
   */
  selectGroup(n: number, now: number = this.nowMs()): void {
    if (n < 1 || n > 9) return;
    const live = pruneGroup(this.groups[n]!, (id) => this.isOwnUnit(this.world.entities.get(id)));
    this.groups[n] = live;
    // An empty/never-assigned group press is a NO-OP that keeps the current selection (RA2 /
    // Chrono Divide behavior), NOT a deselect-all — so bare `5` with no group 5 changes nothing.
    if (live.length === 0) return;
    const action = groupTapAction(now, this.groupLastTap[n] || undefined);
    this.groupLastTap[n] = action.lastTapMs;
    this.selected.clear();
    this.inspected = undefined; // selecting a control group is an own-select; clears any inspect
    for (const id of live) this.selected.add(id);
    if (action.center) this.centerOnSelection();
  }

  /** Center the camera on the centroid of the current selection (if any). */
  private centerOnSelection(): void {
    const cells: { x: number; y: number }[] = [];
    for (const id of this.selected) {
      const e = this.world.entities.get(id);
      if (e) cells.push({ x: Math.floor(e.posX / LEPTONS_PER_CELL), y: Math.floor(e.posY / LEPTONS_PER_CELL) });
    }
    const c = centroidCell(cells);
    if (c) this.renderer.centerOnCell(c.x, c.y);
  }

  /** Non-empty groups as {n, count} for the HUD chips (ascending n). Prunes on read. */
  groupChips(): { n: number; count: number }[] {
    const out: { n: number; count: number }[] = [];
    for (let n = 1; n <= 9; n++) {
      const live = pruneGroup(this.groups[n]!, (id) => this.isOwnUnit(this.world.entities.get(id)));
      this.groups[n] = live;
      if (live.length > 0) out.push({ n, count: live.length });
    }
    return out;
  }

  // --- camera bookmarks + jumps -------------------------------------------

  /** Center on the local player's Construction Yard, or an MCV if none exists (H key). */
  centerOnBase(): void {
    let mcv: Entity | undefined;
    for (const e of this.world.entities.valuesInOrder()) {
      if (e.owner !== LOCAL_PLAYER || e.state === 2) continue;
      const name = this.typeNameOf(e.typeId);
      if (!name) continue;
      const bdef = getBuildingDef(this.world.rules, name);
      if (bdef && this.isConYard(name)) {
        this.renderer.centerOnCell(e.cellX, e.cellY);
        return;
      }
      if (getUnitDef(this.world.rules, name)?.deploysInto) mcv ??= e;
    }
    if (mcv) this.renderer.centerOnCell(mcv.cellX, mcv.cellY);
  }

  /** True iff `name` is a Construction Yard: the type some MCV deploys into. */
  private isConYard(name: string): boolean {
    const up = name.toUpperCase();
    for (const u of this.world.rules.units.values()) {
      if (u.deploysInto && u.deploysInto.toUpperCase() === up) return true;
    }
    return false;
  }

  /** Set camera bookmark k (5..8) to the current view center (Ctrl+F5..F8). */
  setBookmark(k: number): void {
    if (k < 5 || k > 8) return;
    const c = this.renderer.pickCell(this.canvas.clientWidth / 2, this.canvas.clientHeight / 2);
    this.bookmarks[k] = { x: c.x, y: c.y };
  }

  /** Jump to camera bookmark k (5..8), if set (F5..F8). */
  jumpBookmark(k: number): void {
    if (k < 5 || k > 8) return;
    const b = this.bookmarks[k];
    if (b) this.renderer.centerOnCell(b.x, b.y);
  }

  /**
   * Scan newly-appended world events for a parseable location and remember the newest, so Space
   * can jump to it. Called each frame from the loop (via {@link updateCamera}). Read-only over
   * the sim (reads world.events, never mutates).
   */
  scanEventLocation(): void {
    const events = this.world.events;
    // The sim front-prunes events past MAX_EVENTS; eventScanIdx is an ABSOLUTE index
    // (dropped + array offset), so resume at (abs - dropped) clamped into the array.
    const dropped = (this.world as { eventsDropped?: number }).eventsDropped ?? 0;
    const start = Math.min(Math.max(this.eventScanIdx - dropped, 0), events.length);
    for (let i = start; i < events.length; i++) {
      // Round-4 c2 P1: Space is YOUR-notifications only (retail). A `p<N>`-scoped event from
      // another player (the bot's construction/unit-exit stream) must never steer the jump —
      // it centered the camera on the ENEMY base (a fog/position leak through a core hotkey).
      // Unscoped located events (e.g. `NACNST#4@x,y by #17` — your building dying) still count.
      const p = eventPlayerIndex(events[i]!.detail);
      if (p !== -1 && p !== LOCAL_PLAYER) continue;
      // Round-4 c4 P2: death events are UNSCOPED (`TYPE#id@x,y by #killer`, no p-tag), so the
      // player-tag guard alone let an ENEMY building death steer the jump to the enemy base.
      // Mirror the feed's victim rule: a death only counts when the victim was ever OURS.
      const kind = events[i]!.kind;
      if ((kind === 'UnitKilled' || kind === 'BuildingDestroyed') && !this.everLocalIds.has(feedVictimId(events[i]!.detail))) continue;
      const c = eventCell(events[i]!.detail);
      if (c) this.lastEventCell = c;
    }
    // Track every id that has ever been local-owned (grows-only), AFTER the scan so a victim
    // deleted this tick was still registered by the previous tick's pass.
    for (const e of this.world.entities.valuesInOrder()) {
      if (e.owner === LOCAL_PLAYER) this.everLocalIds.add(e.id);
    }
    this.eventScanIdx = dropped + events.length;
  }

  /** Jump the camera to the last event location, if one has been seen (Space). */
  jumpToLastEvent(): void {
    if (this.lastEventCell) this.renderer.centerOnCell(this.lastEventCell.x, this.lastEventCell.y);
  }

  // --- scatter ------------------------------------------------------------

  /**
   * SCATTER (X): move each selected unit to a deterministic adjacent FREE cell via a normal
   * MoveEntity order (sim untouched). "Free" = in-bounds and not currently occupied by another
   * entity's cell (a cheap client-side occupancy from live entity cells). Each unit picks the
   * first free ring cell around ITS OWN current cell; if none is free within the ring it stays
   * put (move to its own cell). Deterministic given the selection iteration order.
   */
  scatterSelection(): void {
    if (this.selected.size === 0) return;
    const occupied = new Set<number>();
    const W = this.world.width;
    for (const e of this.world.entities.valuesInOrder()) {
      if (e.state === 2) continue;
      occupied.add(e.cellY * W + e.cellX);
    }
    const free = (x: number, y: number): boolean =>
      x >= 0 && y >= 0 && x < this.world.width && y < this.world.height && !occupied.has(y * W + x);
    for (const id of this.selected) {
      const e = this.world.entities.get(id);
      if (!e) continue;
      // BUILDINGS are selectable but never scatter (retail: silent no-op). Skip them so a selected
      // building doesn't emit a MoveEntity the sim rejects as a 'Cannot move there' feed row.
      if (this.isBuildingEntity(e)) continue;
      const cx = Math.floor(e.posX / LEPTONS_PER_CELL);
      const cy = Math.floor(e.posY / LEPTONS_PER_CELL);
      const t = scatterTarget(cx, cy, free);
      // Claim the chosen cell so two scattering units don't pick the same one.
      occupied.add(t.y * W + t.x);
      const tx = t.x * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1);
      const ty = t.y * LEPTONS_PER_CELL + (LEPTONS_PER_CELL >> 1);
      this.push({ kind: OrderKind.MoveEntity, playerIndex: LOCAL_PLAYER, entityId: id, targetX: tx, targetY: ty });
    }
  }

  /** Wall-clock ms (render-side; NOT sim time). Injectable via callers for tests. */
  private nowMs(): number {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  /** Commit the active placement ghost as a PlaceBuilding order (if legal). */
  private commitPlacement(): void {
    const p = this.placement;
    if (!p) return;
    this.updatePlacement();
    if (!p.ok) return; // ignore illegal clicks; keep the ghost up
    this.push({ kind: OrderKind.PlaceBuilding, playerIndex: LOCAL_PLAYER, typeName: p.typeName, cellX: p.cellX, cellY: p.cellY });
    this.placement = null;
    // Belt-and-suspenders: also disarm attack-move on commit so a placing click can never leave
    // the arm live for the following left-click (beginPlacement clears it too).
    this.attackMoveArmed = false;
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    // Linear 0.25 notches, clamped to [0.5, 3] by the renderer (zoomStep). Scroll
    // up (deltaY<0) zooms in. Anchor the zoom to the cursor so the world point under
    // the pointer stays fixed (pass canvas-relative px from the wheel event).
    const p = this.localPos(e);
    this.renderer.zoomStep(e.deltaY < 0 ? 0.25 : -0.25, p.x, p.y);
  }

  private onKeyDown(e: KeyboardEvent): void {
    // IME COMPOSITION: keydowns fired while an input method is composing (a CJK IME
    // left on by an OS toggle) are text entry, not game input — acting on them would
    // issue stray orders AND preventDefault would swallow the candidate commit.
    if (e.isComposing) return;
    // HELP MODAL CAPTURE: while the '?' keymap overlay is open it is a MODAL — it must swallow
    // ALL game hotkeys so a key pressed "through" it never issues an order or a group op. Only
    // '?' and Escape act, and both simply CLOSE the panel; every other key is a no-op that is
    // preventDefault()'d + stopped so it neither reaches the game bindings below nor the browser.
    if (this.helpOpen) {
      if (e.key === '?' || e.key === 'Escape') {
        this.helpOpen = false;
        // Escape closing the help must not also trip the window-level quit-confirm (main.ts).
        e.stopImmediatePropagation();
      }
      e.preventDefault();
      return;
    }
    // Control-group digits 1..9 (Ctrl assigns, bare selects). Handled first so the digit
    // never falls through to another binding.
    if (e.key >= '1' && e.key <= '9') {
      const n = Number.parseInt(e.key, 10);
      // Ctrl assigns; bare selects. Deliberately NOT metaKey: Cmd+digit switches
      // browser tabs on macOS, so binding assign to it fought the OS.
      if (e.ctrlKey) this.assignGroup(n);
      else this.selectGroup(n);
      e.preventDefault();
      return;
    }
    // Camera bookmarks F5..F8 (Ctrl sets, bare jumps).
    if (e.key === 'F5' || e.key === 'F6' || e.key === 'F7' || e.key === 'F8') {
      const k = Number.parseInt(e.key.slice(1), 10);
      if (e.ctrlKey || e.metaKey) this.setBookmark(k);
      else this.jumpBookmark(k);
      e.preventDefault();
      return;
    }
    // Plain-letter game hotkeys must not swallow (or double as) browser chords:
    // Ctrl/Cmd+S (save dialog) and Ctrl/Cmd+D (bookmark) would otherwise ALSO issue
    // Stop/Deploy. Ctrl+A is the one letter chord we own (select combat on screen).
    if ((e.ctrlKey || e.metaKey) && e.key !== 'a' && e.key !== 'A' && !/^[1-9]$/.test(e.key)) return;
    switch (e.key) {
      // Arrows preventDefault: a focused sidebar <button> (the user just clicked a
      // cameo) would otherwise ALSO scroll the overflow-y rail under the camera pan.
      case 'ArrowUp': this.panKeys.up = true; e.preventDefault(); break;
      case 'ArrowDown': this.panKeys.down = true; e.preventDefault(); break;
      case 'ArrowLeft': this.panKeys.left = true; e.preventDefault(); break;
      case 'ArrowRight': this.panKeys.right = true; e.preventDefault(); break;
      case 'd': case 'D': this.deploySelected(); break;
      case 'a': case 'A':
        if (e.ctrlKey || e.metaKey) { this.selectCombatOnScreen(); e.preventDefault(); }
        // cycle-5 P2-5: ignore A while a placement ghost is up (mirrors the cursor priority —
        // placement owns the pointer). Without the guard both modes armed at once: the latent
        // attack-move survived the placement commit and the next plain click fired a stray
        // AttackMove. Ignore (not cancel-placement-first) so a stray A can't eat the ghost.
        else if (this.placement === null) this.attackMoveArmed = true;
        break;
      case 's': case 'S':
        for (const id of this.selected) this.push({ kind: OrderKind.Stop, playerIndex: LOCAL_PLAYER, entityId: id });
        break;
      case 'e': case 'E': this.selectSameTypeOnScreen(); break;
      // Sidebar tab hotkeys (retail Q/W/E/R). E already selects-same-type, so we ship Q/W/R for
      // Build/Defense/Units and leave the Infantry tab click-only (documented — see KEYMAP). The
      // guard above already blocks Ctrl/Cmd+Q|W|R so a browser chord never trips a tab switch.
      case 'q': case 'Q': this.onFocusTab?.(QueueKind.Building); break;
      case 'w': case 'W': this.onFocusTab?.(QueueKind.Defense); break;
      case 'r': case 'R': this.onFocusTab?.(QueueKind.Vehicle); break;
      case 'x': case 'X': this.scatterSelection(); break;
      case 'h': case 'H': this.centerOnBase(); break;
      case ' ': this.jumpToLastEvent(); e.preventDefault(); break;
      // cycle-18 P2: '?' is a no-op while the match-over banner is visible (the terminal result
      // is the modal focus; help would open invisibly beneath it and swallow hotkeys).
      case '?': if (!this.matchOverVisible?.()) this.helpOpen = !this.helpOpen; break;
      case 'Escape': {
        // Escape is the RA2 cancel key: it dismisses an in-flight placement ghost, disarms
        // attack-move, closes the help overlay, and (cycle-5 P1-4) clears an enemy INSPECT
        // highlight. If it consumed ANY of those in-match UI states, swallow the event
        // (stopImmediatePropagation) so it does NOT also reach the window-level "Return to main
        // menu?" confirm (main.ts). Previously an ESC with only an inspect active neither
        // cleared it nor consumed the event — the quit-confirm popped while an enemy stayed
        // highlighted. Only a bare Escape with nothing to cancel falls through to quit-confirm.
        const consumed =
          this.placement !== null || this.attackMoveArmed || this.helpOpen ||
          this.inspected !== undefined;
        this.cancelPlacement();
        this.attackMoveArmed = false;
        this.helpOpen = false;
        this.inspected = undefined;
        if (consumed) e.stopImmediatePropagation();
        break;
      }
      default: return;
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    switch (e.key) {
      case 'ArrowUp': this.panKeys.up = false; break;
      case 'ArrowDown': this.panKeys.down = false; break;
      case 'ArrowLeft': this.panKeys.left = false; break;
      case 'ArrowRight': this.panKeys.right = false; break;
      default: return;
    }
  }

  // --- small helpers ------------------------------------------------------

  private typeNameOf(typeId: number): string | undefined {
    return this.world.types.nameOf(typeId);
  }

  /** A minimal WorldView for the renderer's pickEntity (read-only). */
  private worldView(): Parameters<Renderer['pickEntity']>[0] {
    const world = this.world;
    return {
      *entitiesInOrder() {
        for (const e of world.entities.valuesInOrder()) yield e as never;
      },
      typeName(id: number) {
        return world.types.nameOf(id);
      },
    } as Parameters<Renderer['pickEntity']>[0];
  }
}

/** A screen-space rectangle in canvas pixels (band-box overlay). */
export interface ScreenRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/**
 * The normalized band-box rectangle from a drag anchor + current mouse, or null
 * when no drag is active. `dragging` gates whether the drag has passed the click
 * threshold (a bare click yields no box). Coordinates are canvas-local pixels;
 * the returned rect always has non-negative w/h (corners normalized). Pure.
 */
export function selectionRectOf(
  dragStart: { x: number; y: number } | null,
  mouse: { x: number; y: number },
  dragging: boolean,
): ScreenRect | null {
  if (!dragStart || !dragging) return null;
  const x = Math.min(dragStart.x, mouse.x);
  const y = Math.min(dragStart.y, mouse.y);
  const w = Math.abs(mouse.x - dragStart.x);
  const h = Math.abs(mouse.y - dragStart.y);
  return { x, y, w, h };
}

/** The cursor visual mode, driving a CSS class on the game canvas. */
export type CursorMode =
  | 'default'
  | 'move'
  | 'attack'
  | 'placement'
  | 'no-entry'
  | 'deploy'
  | 'harvest'
  | 'enter';

/**
 * Decide the cursor mode from input state (pure — unit tested). Precedence, high to low:
 *   * placement — a building ghost is active (placing) — beats everything.
 *   * attack     — A is armed (attack-move) OR a hostile is under the cursor.
 *   * harvest     — a selected harvester hovers an ore cell (right-click would harvest).
 *   * enter        — a selected harvester hovers an OWN refinery (right-click would dock).
 *   * deploy       — the cursor is over a selected, deployable unit (SMCV -> Con Yard).
 *   * no-entry    — a selection exists and the hovered cell is impassable (can't move there).
 *   * move          — units are selected and the cursor is over open, passable ground.
 *   * default        — nothing selected / neutral.
 *
 * `attackArmed`/`hostileUnderCursor` (an offensive intent) outrank the economy/no-entry cues so
 * an A-armed harvester over ore still shows the attack cursor. The economy cues (harvest/enter/
 * deploy) sit above no-entry so hovering a valid harvest/dock target on otherwise-impassable
 * terrain (a refinery footprint IS impassable) reads as the action, not a blocked move.
 */
export function cursorModeFor(state: {
  placing: boolean;
  attackArmed: boolean;
  hostileUnderCursor: boolean;
  hasSelection: boolean;
  /** A selected harvester is hovering an ore cell. */
  harvestUnderCursor?: boolean;
  /** A selected harvester is hovering an OWN refinery. */
  refineryUnderCursor?: boolean;
  /** The cursor is over a selected, deployable unit. */
  deployUnderCursor?: boolean;
  /** The hovered cell is impassable (a move there is illegal). */
  impassableUnderCursor?: boolean;
}): CursorMode {
  if (state.placing) return 'placement';
  if (state.attackArmed || state.hostileUnderCursor) return 'attack';
  if (!state.hasSelection) return 'default';
  if (state.harvestUnderCursor) return 'harvest';
  if (state.refineryUnderCursor) return 'enter';
  if (state.deployUnderCursor) return 'deploy';
  if (state.impassableUnderCursor) return 'no-entry';
  return 'move';
}

/**
 * Deterministic adjacent-cell pick for SCATTER: the first cell in a fixed 8-neighbour ring
 * (starting due-east, going clockwise) that passes `free`, expanding the ring radius until one
 * is found. Falls back to the origin cell if nothing within `maxRadius` is free. Pure: `free`
 * is the caller's occupancy predicate; no world access here. Unit tested.
 */
export function scatterTarget(
  cx: number,
  cy: number,
  free: (x: number, y: number) => boolean,
  maxRadius = 4,
): { x: number; y: number } {
  // Clockwise from due-east: E, SE, S, SW, W, NW, N, NE (deterministic order).
  const dirs = [
    { dx: 1, dy: 0 }, { dx: 1, dy: 1 }, { dx: 0, dy: 1 }, { dx: -1, dy: 1 },
    { dx: -1, dy: 0 }, { dx: -1, dy: -1 }, { dx: 0, dy: -1 }, { dx: 1, dy: -1 },
  ];
  for (let r = 1; r <= maxRadius; r++) {
    for (const d of dirs) {
      const x = cx + d.dx * r;
      const y = cy + d.dy * r;
      if (free(x, y)) return { x, y };
    }
  }
  return { x: cx, y: cy };
}

// ---------------------------------------------------------------------------
// Control-group logic (pure — unit tested in controls.test.ts)
// ---------------------------------------------------------------------------

/**
 * Prune a stored id set down to ids that are still LIVE and OWNED. `liveOwned` is the
 * membership predicate (an entity exists, is not dead, and belongs to the local player).
 * Returns a fresh array in the input's iteration order. Pure — no world access.
 */
export function pruneGroup(ids: Iterable<number>, liveOwned: (id: number) => boolean): number[] {
  const out: number[] = [];
  for (const id of ids) if (liveOwned(id)) out.push(id);
  return out;
}

/**
 * Decide what a control-group hotkey press does, given the wall-clock `now` (ms) and the
 * `lastTapMs` for that same group (or 0/undefined if never). A press always SELECTS the group;
 * if the previous press of the SAME group was within {@link DOUBLE_TAP_MS}, it ALSO centers the
 * camera on the group's centroid. Returns the new lastTap timestamp to store. Pure.
 */
export function groupTapAction(
  now: number,
  lastTapMs: number | undefined,
): { select: true; center: boolean; lastTapMs: number } {
  const center = lastTapMs !== undefined && now - lastTapMs <= DOUBLE_TAP_MS;
  return { select: true, center, lastTapMs: now };
}

/** Double-tap window (ms) for a control-group hotkey to also recenter the camera. */
export const DOUBLE_TAP_MS = 400;

/**
 * Integer centroid CELL of a set of entity cells (floored average). Returns null for an
 * empty input. Deterministic integer math (no float drift in the result). Pure.
 */
export function centroidCell(cells: readonly { x: number; y: number }[]): { x: number; y: number } | null {
  if (cells.length === 0) return null;
  let sx = 0;
  let sy = 0;
  for (const c of cells) {
    sx += c.x;
    sy += c.y;
  }
  return { x: Math.floor(sx / cells.length), y: Math.floor(sy / cells.length) };
}

/**
 * Parse a CELL from a sim event detail string (best effort). Sim events encode locations two
 * ways (see packages/sim): `TYPE@x,y` / `#id@x,y` (construction, unit-exit) and a bare leading
 * `x,y` (ore depletion). We match an `@x,y` first, else a leading `x,y`. Returns null when the
 * detail carries no parseable cell (combat/power/economy details are id- or player-scoped).
 * Pure string parse — no world access. Unit tested.
 */
export function eventCell(detail: string): { x: number; y: number } | null {
  const at = /@(\d+),(\d+)/.exec(detail);
  if (at) return { x: Number.parseInt(at[1]!, 10), y: Number.parseInt(at[2]!, 10) };
  const lead = /^(\d+),(\d+)(?:\s|$)/.exec(detail);
  if (lead) return { x: Number.parseInt(lead[1]!, 10), y: Number.parseInt(lead[2]!, 10) };
  return null;
}

/**
 * The full keymap shown in the '?' overlay and summarized in the topbar hint. A single source
 * of truth so the two never drift. Each row is [keys, description]. Pure data.
 */
export const KEYMAP: readonly (readonly [string, string])[] = [
  ['Left-click', 'select unit / clear'],
  ['Left-drag', 'band-box select'],
  ['Right-click', 'move / attack'],
  ['Q / W / R', 'sidebar tabs: Build / Defense / Units (Infantry tab: click)'],
  ['E / dbl-click', 'select same type on screen'],
  ['Ctrl+A', 'select combat units on screen'],
  ['Ctrl+1..9', 'assign control group'],
  ['1..9', 'select group (dbl-tap: center)'],
  ['A + click', 'attack-move'],
  ['S', 'stop'],
  ['X', 'scatter'],
  ['D', 'deploy MCV'],
  ['H', 'center on base'],
  ['F5..F8', 'camera bookmark (Ctrl+Fn: set)'],
  ['Space', 'jump to last event'],
  ['M', 'mute music'],
  ['Wheel', 'zoom'],
  ['?', 'toggle this help'],
];

/**
 * The screen-edge scroll direction {dx,dy} in {-1,0,1} for a cursor at (mx,my) over a
 * w x h canvas. A cursor OFF the canvas contributes nothing. The RIGHT band hugs the
 * sidebar rail: it is the {@link EDGE_MARGIN}-wide strip immediately LEFT of the
 * {@link SIDEBAR_DEADZONE}, so hovering the HUD rail never scrolls but the strip beside
 * it does (the old `> w-EDGE_MARGIN && < w-SIDEBAR_DEADZONE` band was empty because
 * EDGE_MARGIN < SIDEBAR_DEADZONE). The top band is inset past the top bar. Pure.
 */
export function edgeScrollDir(mx: number, my: number, w: number, h: number): { dx: number; dy: number } {
  if (mx < 0 || mx > w || my < 0 || my > h) return { dx: 0, dy: 0 };
  let dx = 0;
  let dy = 0;
  if (mx < EDGE_MARGIN) dx -= 1;
  else if (mx > w - SIDEBAR_DEADZONE - EDGE_MARGIN && mx < w - SIDEBAR_DEADZONE) dx += 1;
  if (my < EDGE_MARGIN + TOPBAR_DEADZONE) dy -= 1;
  else if (my > h - EDGE_MARGIN) dy += 1;
  return { dx, dy };
}

/**
 * Re-pin a band-box drag anchor (client px) after the camera panned by (panDx, panDy) screen px
 * this frame. A panBy(dx,dy) slides every fixed world point by (-dx,-dy) client px, so the anchor
 * — which must stay glued to the world point it was dropped on — moves the SAME way. Returns a
 * FRESH point (never mutates the input) subtracting the pan delta. Pure — unit tested; the freeze
 * is what stops the box's anchor corner from drifting when the camera scrolls mid-drag.
 */
export function freezeAnchor(
  anchor: { x: number; y: number },
  panDx: number,
  panDy: number,
): { x: number; y: number } {
  return { x: anchor.x - panDx, y: anchor.y - panDy };
}

/**
 * The screen-pixel pan delta for a frame: each axis direction is clamped to unit
 * magnitude (a held key + an edge on the same axis must not double the speed), a
 * diagonal is normalized by {@link DIAG_SCALE} so |velocity| stays {@link PAN_SPEED}
 * (not PAN_SPEED*sqrt(2)), and the whole thing scales by PAN_SPEED px/second over
 * `dtMs`. Returns {0,0} when idle. Pure — the delta-time makes 60/144Hz feel identical.
 */
export function panVelocity(dirX: number, dirY: number, dtMs: number): { dx: number; dy: number } {
  const sx = Math.sign(dirX);
  const sy = Math.sign(dirY);
  if (sx === 0 && sy === 0) return { dx: 0, dy: 0 };
  const diag = sx !== 0 && sy !== 0 ? DIAG_SCALE : 1;
  const dist = (PAN_SPEED * dtMs) / 1000;
  return { dx: sx * dist * diag, dy: sy * dist * diag };
}

/**
 * The rally-point {@link QueueKind} a factory building drives from its `factoryKind`, or
 * undefined for a non-unit factory. Barracks (`infantry`) rally the Infantry queue and
 * War Factories (`vehicle`) the Vehicle queue; the Construction Yard (`building`) and
 * non-factories (`none`) have no unit rally. Pure — unit tested.
 */
export function rallyQueueKind(factoryKind: string): QueueKind | undefined {
  if (factoryKind === 'infantry') return QueueKind.Infantry;
  if (factoryKind === 'vehicle') return QueueKind.Vehicle;
  return undefined;
}

/**
 * Index of the queue item a sidebar right-click should cancel: the LAST (tail)
 * item of the given type, so repeated cancels unwind a stack of queued units
 * before touching the actively-building front item (RA2 behavior). -1 when the
 * type has nothing queued. Pure — unit tested.
 */
export function cancelIndexFor(
  items: readonly { typeId: number }[],
  nameOf: (id: number) => string | undefined,
  typeName: string,
): number {
  const want = typeName.toUpperCase();
  for (let i = items.length - 1; i >= 0; i--) {
    const name = nameOf(items[i]!.typeId);
    if (name !== undefined && name.toUpperCase() === want) return i;
  }
  return -1;
}

/**
 * Deterministic staggered offset ring for spreading N move targets. Offset 0 is the
 * exact target cell; the rest spiral out in a fixed order. Pure — unit tested.
 */
export function spreadOffsets(n: number): { dx: number; dy: number }[] {
  const out: { dx: number; dy: number }[] = [];
  const ring = [
    { dx: 0, dy: 0 },
    { dx: 1, dy: 0 }, { dx: -1, dy: 0 }, { dx: 0, dy: 1 }, { dx: 0, dy: -1 },
    { dx: 1, dy: 1 }, { dx: -1, dy: -1 }, { dx: 1, dy: -1 }, { dx: -1, dy: 1 },
  ];
  let r = 0;
  while (out.length < n) {
    if (r < ring.length) {
      out.push(ring[r]!);
    } else {
      // Beyond the fixed ring, expand outward on a widening square lattice.
      const d = 2 + Math.floor((r - ring.length) / 8);
      const k = (r - ring.length) % 8;
      const table = [
        { dx: d, dy: 0 }, { dx: -d, dy: 0 }, { dx: 0, dy: d }, { dx: 0, dy: -d },
        { dx: d, dy: d }, { dx: -d, dy: -d }, { dx: d, dy: -d }, { dx: -d, dy: d },
      ];
      out.push(table[k]!);
    }
    r++;
  }
  return out;
}
