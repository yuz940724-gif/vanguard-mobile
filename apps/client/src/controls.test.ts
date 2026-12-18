import { describe, expect, it } from 'vitest';
import { OrderKind, QueueKind } from '@vanguard/sim';
import {
  InputController,
  LOCAL_PLAYER,
  spreadOffsets,
  selectionRectOf,
  cursorModeFor,
  pruneGroup,
  groupTapAction,
  centroidCell,
  eventCell,
  scatterTarget,
  edgeScrollDir,
  panVelocity,
  rallyQueueKind,
  cancelIndexFor,
  freezeAnchor,
  OFFSCREEN_POINTER,
  DOUBLE_TAP_MS,
  KEYMAP,
} from './controls.js';
import type { World } from '@vanguard/sim';
import type { Renderer } from '@vanguard/render';

describe('spreadOffsets', () => {
  it('returns exactly n offsets', () => {
    for (const n of [0, 1, 4, 9, 20, 33]) {
      expect(spreadOffsets(n)).toHaveLength(n);
    }
  });

  it('places the first unit on the exact target cell', () => {
    expect(spreadOffsets(5)[0]).toEqual({ dx: 0, dy: 0 });
  });

  it('produces distinct offsets so units do not stack', () => {
    const offs = spreadOffsets(9);
    const keys = new Set(offs.map((o) => `${o.dx},${o.dy}`));
    expect(keys.size).toBe(9);
  });

  it('is deterministic (same input -> same output)', () => {
    expect(spreadOffsets(12)).toEqual(spreadOffsets(12));
  });

  it('keeps distinctness even beyond the fixed inner ring', () => {
    const offs = spreadOffsets(30);
    const keys = new Set(offs.map((o) => `${o.dx},${o.dy}`));
    expect(keys.size).toBe(30);
  });
});

describe('selectionRectOf', () => {
  it('returns null when there is no drag anchor', () => {
    expect(selectionRectOf(null, { x: 10, y: 10 }, true)).toBeNull();
  });

  it('returns null while the drag has not passed the click threshold', () => {
    expect(selectionRectOf({ x: 5, y: 5 }, { x: 6, y: 6 }, false)).toBeNull();
  });

  it('normalizes corners so w/h are always non-negative', () => {
    // Drag up-left: mouse is above-left of the anchor.
    const r = selectionRectOf({ x: 100, y: 100 }, { x: 40, y: 30 }, true);
    expect(r).toEqual({ x: 40, y: 30, w: 60, h: 70 });
  });

  it('handles a down-right drag', () => {
    const r = selectionRectOf({ x: 10, y: 20 }, { x: 60, y: 90 }, true);
    expect(r).toEqual({ x: 10, y: 20, w: 50, h: 70 });
  });
});

describe('cursorModeFor', () => {
  it('placement overrides everything', () => {
    expect(cursorModeFor({ placing: true, attackArmed: true, hostileUnderCursor: true, hasSelection: true })).toBe('placement');
  });

  it('attack when A is armed or a hostile is under the cursor', () => {
    expect(cursorModeFor({ placing: false, attackArmed: true, hostileUnderCursor: false, hasSelection: true })).toBe('attack');
    expect(cursorModeFor({ placing: false, attackArmed: false, hostileUnderCursor: true, hasSelection: true })).toBe('attack');
  });

  it('move when units are selected over open ground', () => {
    expect(cursorModeFor({ placing: false, attackArmed: false, hostileUnderCursor: false, hasSelection: true })).toBe('move');
  });

  it('default when nothing is selected', () => {
    expect(cursorModeFor({ placing: false, attackArmed: false, hostileUnderCursor: false, hasSelection: false })).toBe('default');
  });

  it('harvest when a harvester hovers ore (below attack, above enter/deploy/no-entry)', () => {
    expect(cursorModeFor({
      placing: false, attackArmed: false, hostileUnderCursor: false, hasSelection: true,
      harvestUnderCursor: true, refineryUnderCursor: true, deployUnderCursor: true, impassableUnderCursor: true,
    })).toBe('harvest');
  });

  it('enter when a harvester hovers an own refinery (above deploy/no-entry)', () => {
    expect(cursorModeFor({
      placing: false, attackArmed: false, hostileUnderCursor: false, hasSelection: true,
      refineryUnderCursor: true, deployUnderCursor: true, impassableUnderCursor: true,
    })).toBe('enter');
  });

  it('deploy over a selected deployable unit (above no-entry)', () => {
    expect(cursorModeFor({
      placing: false, attackArmed: false, hostileUnderCursor: false, hasSelection: true,
      deployUnderCursor: true, impassableUnderCursor: true,
    })).toBe('deploy');
  });

  it('no-entry when the hovered cell is impassable (selection present, no better cue)', () => {
    expect(cursorModeFor({
      placing: false, attackArmed: false, hostileUnderCursor: false, hasSelection: true,
      impassableUnderCursor: true,
    })).toBe('no-entry');
  });

  it('attack outranks every economy/no-entry cue (offensive intent wins)', () => {
    expect(cursorModeFor({
      placing: false, attackArmed: true, hostileUnderCursor: false, hasSelection: true,
      harvestUnderCursor: true, refineryUnderCursor: true, deployUnderCursor: true, impassableUnderCursor: true,
    })).toBe('attack');
  });

  it('no economy cue fires without a selection (default beats harvest/deploy flags)', () => {
    expect(cursorModeFor({
      placing: false, attackArmed: false, hostileUnderCursor: false, hasSelection: false,
      harvestUnderCursor: true, deployUnderCursor: true, impassableUnderCursor: true,
    })).toBe('default');
  });
});

describe('pruneGroup', () => {
  it('keeps only ids the predicate accepts, in order', () => {
    const alive = new Set([2, 4, 6]);
    expect(pruneGroup([1, 2, 3, 4, 5, 6], (id) => alive.has(id))).toEqual([2, 4, 6]);
  });

  it('returns empty when all ids are dead/foreign', () => {
    expect(pruneGroup([1, 2, 3], () => false)).toEqual([]);
  });

  it('handles an already-empty group', () => {
    expect(pruneGroup([], () => true)).toEqual([]);
  });
});

describe('groupTapAction (double-tap timing)', () => {
  it('a first press selects but does not center (no prior tap)', () => {
    const a = groupTapAction(1000, undefined);
    expect(a.select).toBe(true);
    expect(a.center).toBe(false);
    expect(a.lastTapMs).toBe(1000);
  });

  it('a second press within the window also centers', () => {
    const a = groupTapAction(1000 + DOUBLE_TAP_MS, 1000);
    expect(a.center).toBe(true);
  });

  it('a second press just past the window does NOT center', () => {
    const a = groupTapAction(1000 + DOUBLE_TAP_MS + 1, 1000);
    expect(a.center).toBe(false);
    expect(a.lastTapMs).toBe(1000 + DOUBLE_TAP_MS + 1);
  });

  it('with a fake clock: three quick taps center on the 2nd and 3rd', () => {
    let last: number | undefined;
    const clock = [0, 100, 200]; // all within the 400ms window
    const results = clock.map((t) => {
      const a = groupTapAction(t, last);
      last = a.lastTapMs;
      return a.center;
    });
    expect(results).toEqual([false, true, true]);
  });
});

describe('centroidCell', () => {
  it('returns null for an empty set', () => {
    expect(centroidCell([])).toBeNull();
  });

  it('floors the average of the cells', () => {
    expect(centroidCell([{ x: 0, y: 0 }, { x: 3, y: 5 }])).toEqual({ x: 1, y: 2 });
  });

  it('is a single-cell identity', () => {
    expect(centroidCell([{ x: 7, y: 9 }])).toEqual({ x: 7, y: 9 });
  });
});

describe('eventCell', () => {
  it('parses an @x,y location (BuildingPlaced / unit exit)', () => {
    expect(eventCell('NACNST@12,34')).toEqual({ x: 12, y: 34 });
    expect(eventCell('p0 GI #7@40,8')).toEqual({ x: 40, y: 8 });
  });

  it('parses a bare leading x,y (ore depleted)', () => {
    expect(eventCell('55,60')).toEqual({ x: 55, y: 60 });
  });

  it('returns null for id/player-scoped details with no cell', () => {
    expect(eventCell('#3 by #9')).toBeNull();
    expect(eventCell('p1')).toBeNull();
    expect(eventCell('p0 #12 -> veteran')).toBeNull(); // p-tagged UnitPromoted has no cell
  });
});

describe('scatterTarget (determinism)', () => {
  it('picks the first free ring cell (due-east) when all are free', () => {
    expect(scatterTarget(10, 10, () => true)).toEqual({ x: 11, y: 10 });
  });

  it('skips occupied cells deterministically to the next ring direction', () => {
    // East + SE blocked -> next clockwise is South.
    const blocked = new Set(['11,10', '11,11']);
    expect(scatterTarget(10, 10, (x, y) => !blocked.has(`${x},${y}`))).toEqual({ x: 10, y: 11 });
  });

  it('expands the radius when the inner ring is full', () => {
    // Everything at radius 1 blocked; radius 2 east is free.
    const free = (x: number, y: number): boolean => Math.abs(x - 10) > 1 || Math.abs(y - 10) > 1;
    expect(scatterTarget(10, 10, free)).toEqual({ x: 12, y: 10 });
  });

  it('falls back to the origin cell when nothing is free within maxRadius', () => {
    expect(scatterTarget(10, 10, () => false, 3)).toEqual({ x: 10, y: 10 });
  });

  it('is deterministic (same inputs -> same output)', () => {
    const free = (x: number): boolean => x !== 11;
    expect(scatterTarget(10, 10, free)).toEqual(scatterTarget(10, 10, free));
  });
});

describe('edgeScrollDir (right-band regression)', () => {
  const W = 1200;
  const H = 800;

  it('scrolls RIGHT in the band just left of the sidebar rail', () => {
    // The right scroll band is (W-236, W-208). A cursor there must scroll right (+1).
    // REGRESSION: the old condition (mx > W-28 && mx < W-208) was empty and never fired.
    expect(edgeScrollDir(W - 220, 400, W, H).dx).toBe(1);
  });

  it('does NOT scroll while hovering the sidebar deadzone', () => {
    // Inside the 208px sidebar rail: no horizontal scroll.
    expect(edgeScrollDir(W - 100, 400, W, H).dx).toBe(0);
    // The far right edge (past the rail) is dead too.
    expect(edgeScrollDir(W - 4, 400, W, H).dx).toBe(0);
  });

  it('scrolls LEFT / UP / DOWN at the respective edges', () => {
    expect(edgeScrollDir(4, 400, W, H).dx).toBe(-1);
    expect(edgeScrollDir(600, 4, W, H).dy).toBe(-1); // top band (inset past top bar)
    expect(edgeScrollDir(600, H - 4, W, H).dy).toBe(1);
  });

  it('contributes nothing when the cursor is off the canvas', () => {
    expect(edgeScrollDir(-5, 400, W, H)).toEqual({ dx: 0, dy: 0 });
    expect(edgeScrollDir(600, H + 10, W, H)).toEqual({ dx: 0, dy: 0 });
  });
});

describe('freezeAnchor (band-box anchor stays pinned while the camera pans)', () => {
  it('subtracts the pan delta so the anchor tracks its world point (panBy(dx,dy) moves it -dx,-dy)', () => {
    expect(freezeAnchor({ x: 100, y: 80 }, 12, -5)).toEqual({ x: 88, y: 85 });
  });

  it('is a no-op for a zero pan (idle frame)', () => {
    expect(freezeAnchor({ x: 40, y: 60 }, 0, 0)).toEqual({ x: 40, y: 60 });
  });

  it('does NOT mutate the input point (returns a fresh object)', () => {
    const a = { x: 10, y: 20 };
    const out = freezeAnchor(a, 3, 4);
    expect(a).toEqual({ x: 10, y: 20 });
    expect(out).not.toBe(a);
  });

  it('composes across frames so the anchor cancels the total camera pan', () => {
    // Anchor dropped at client (200,150); camera pans +7,+3 then +4,-9 over two frames.
    // The anchor must have shifted by exactly the negated cumulative pan, keeping it on
    // the same world point the drag started on.
    let a = { x: 200, y: 150 };
    a = freezeAnchor(a, 7, 3);
    a = freezeAnchor(a, 4, -9);
    expect(a).toEqual({ x: 200 - 11, y: 150 - (-6) });
  });
});

describe('OFFSCREEN_POINTER sentinel (runaway edge-scroll guard)', () => {
  it('is off-canvas so edgeScrollDir reads it as no-scroll on every edge', () => {
    // neutralizePointer parks mouseX/mouseY here on mouseleave/blur; edgeScrollDir must then
    // contribute nothing so the camera stops panning instead of scrolling forever.
    expect(OFFSCREEN_POINTER).toBeLessThan(0);
    expect(edgeScrollDir(OFFSCREEN_POINTER, OFFSCREEN_POINTER, 1200, 800)).toEqual({ dx: 0, dy: 0 });
    // Even if only ONE axis is parked while the other sits deep in a scroll band, the
    // off-canvas guard still zeroes BOTH axes (a single stale axis can't drive a pan).
    expect(edgeScrollDir(OFFSCREEN_POINTER, 400, 1200, 800)).toEqual({ dx: 0, dy: 0 });
  });
});

describe('panVelocity (delta-time + diagonal normalization)', () => {
  it('is idle when no direction is set', () => {
    expect(panVelocity(0, 0, 16)).toEqual({ dx: 0, dy: 0 });
  });

  it('scales speed by elapsed time (720 px/s), so 60/144Hz feel identical', () => {
    // 720 px/s over 1000ms == 720px; over 500ms == 360px. Same on-screen speed.
    expect(panVelocity(1, 0, 1000).dx).toBeCloseTo(720);
    expect(panVelocity(1, 0, 500).dx).toBeCloseTo(360);
  });

  it('normalizes a diagonal so |velocity| stays PAN_SPEED (not *sqrt2)', () => {
    const d = panVelocity(1, 1, 1000);
    const mag = Math.hypot(d.dx, d.dy);
    expect(mag).toBeCloseTo(720); // NOT 720*sqrt(2) ~= 1018
    expect(d.dx).toBeCloseTo(720 * Math.SQRT1_2);
  });

  it('clamps a key+edge stack on one axis to unit magnitude', () => {
    // dirX=2 (key + edge) must not double the speed.
    expect(panVelocity(2, 0, 1000).dx).toBeCloseTo(720);
  });
});

describe('rallyQueueKind (factory -> rally queue)', () => {
  it('maps unit factories to their queue', () => {
    expect(rallyQueueKind('infantry')).toBe(QueueKind.Infantry);
    expect(rallyQueueKind('vehicle')).toBe(QueueKind.Vehicle);
  });

  it('has no unit rally for the con-yard or non-factories', () => {
    expect(rallyQueueKind('building')).toBeUndefined();
    expect(rallyQueueKind('none')).toBeUndefined();
  });
});

describe('cancelIndexFor (sidebar right-click cancel)', () => {
  const nameOf = (id: number): string | undefined => ({ 1: 'HTNK', 2: 'E1', 3: 'HARV' } as Record<number, string>)[id];

  it('picks the LAST queued item of the type (tail-first, RA2 unwind order)', () => {
    const items = [{ typeId: 1 }, { typeId: 2 }, { typeId: 1 }, { typeId: 3 }];
    expect(cancelIndexFor(items, nameOf, 'HTNK')).toBe(2);
  });

  it('cancels the active front item when it is the only one of its type', () => {
    expect(cancelIndexFor([{ typeId: 1 }, { typeId: 2 }], nameOf, 'htnk')).toBe(0);
  });

  it('returns -1 when the type has nothing queued (incl. un-interned types)', () => {
    expect(cancelIndexFor([{ typeId: 2 }], nameOf, 'HTNK')).toBe(-1);
    expect(cancelIndexFor([{ typeId: 99 }], nameOf, 'HTNK')).toBe(-1);
    expect(cancelIndexFor([], nameOf, 'HTNK')).toBe(-1);
  });
});

// ---------------------------------------------------------------------------
// Stale-selection pruning (InputController integration, minimal fakes)
// ---------------------------------------------------------------------------

/** A minimal live entity for the fake world's entity store. */
interface FakeEntity {
  id: number;
  owner: number;
  state: number;
  typeId: number;
  posX: number;
  posY: number;
  cellX: number;
  cellY: number;
}

/** Build an InputController over a hand-rolled world/renderer/canvas sufficient for the prune path.
 * `pickCell` is injectable so pointer-position-sensitive paths (the placement ghost) can use a
 * coordinate-dependent pick; the default is the constant (5,5) the prune-path tests expect. */
function makeController(
  entities: FakeEntity[],
  pickCell: (px: number, py: number) => { x: number; y: number } = () => ({ x: 5, y: 5 }),
): {
  input: InputController;
  store: Map<number, FakeEntity>;
  orders: number[];
} {
  const store = new Map<number, FakeEntity>(entities.map((e) => [e.id, e]));
  const world = {
    entities: {
      get: (id: number) => store.get(id),
      *valuesInOrder() {
        yield* store.values();
      },
    },
    events: [] as unknown[],
    // rules: no buildings/units defined -> getBuildingDef/getUnitDef return undefined (treated as
    // movable units), which is all the order-loop path needs here.
    rules: { buildings: new Map(), units: new Map() },
    types: { nameOf: (_id: number) => undefined },
    width: 64,
    height: 64,
    // The real World always carries an ore grid + passability query; the minimal prune-path fake
    // needs them now that right-click routing (ore lookup) and the cursor (passability) read them.
    // All-zero ore + everything-passable keeps these fakes on the plain move/spread-move paths.
    game: { global: { oreByCell: new Uint16Array(64 * 64) } },
    isPassable: (x: number, y: number) => x >= 0 && y >= 0 && x < 64 && y < 64,
  } as unknown as World;
  const renderer = {
    // No entity under the cursor -> right-click takes the ground (spread-move) path.
    pickEntity: () => undefined,
    pickCell,
    panBy: (dx: number, dy: number) => ({ dx, dy }),
  } as unknown as Renderer;
  const canvas = {
    addEventListener: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    clientWidth: 800,
    clientHeight: 600,
  } as unknown as HTMLCanvasElement;
  // The constructor wires window-level listeners (mouseup/blur/keys). The default vitest node
  // env has no `window`; stub a no-op addEventListener so construction succeeds. The prune paths
  // under test never touch window otherwise.
  (globalThis as { window?: unknown }).window = { addEventListener: () => {} };
  const input = new InputController(world, renderer, canvas);
  return { input, store, orders: [] };
}

const liveUnit = (id: number): FakeEntity => ({
  id,
  owner: LOCAL_PLAYER,
  state: 0,
  typeId: 100,
  posX: 0,
  posY: 0,
  cellX: 0,
  cellY: 0,
});

describe('InputController stale-selection pruning', () => {
  it('drops ids deleted from world.entities on the per-frame hook (updateCamera)', () => {
    const { input, store } = makeController([liveUnit(1), liveUnit(2), liveUnit(3)]);
    input.selected.add(1);
    input.selected.add(2);
    input.selected.add(3);
    // Kill entity 2 (removed from the world as a corpse would be).
    store.delete(2);
    input.updateCamera();
    expect([...input.selected].sort((a, b) => a - b)).toEqual([1, 3]);
  });

  it('prunes dead ids before draining orders too (takePendingOrders hook)', () => {
    const { input, store } = makeController([liveUnit(1), liveUnit(2)]);
    input.selected.add(1);
    input.selected.add(2);
    store.delete(1);
    input.takePendingOrders();
    expect([...input.selected]).toEqual([2]);
  });

  it('order loops never emit MoveEntity for a dead selected id', () => {
    const { input, store } = makeController([liveUnit(1), liveUnit(2), liveUnit(3)]);
    input.selected.add(1);
    input.selected.add(2);
    input.selected.add(3);
    store.delete(2); // 2 is a corpse
    input.updateCamera(); // prunes 2 out of the selection
    // Right-click on ground: spreadMove issues one MoveEntity per LIVE selected unit.
    (input as unknown as { onRightClick(px: number, py: number): void }).onRightClick(10, 10);
    const orders = input.takePendingOrders();
    const moves = orders.filter((o) => o.kind === OrderKind.MoveEntity) as { entityId: number }[];
    expect(moves.map((o) => o.entityId).sort((a, b) => a - b)).toEqual([1, 3]);
    // The dead id never appears in any emitted order.
    expect(moves.some((o) => o.entityId === 2)).toBe(false);
  });
});

// --- Placement ghost vs neutralized pointer -----------------------------------

describe('placement ghost with a neutralized pointer (corner-snap regression)', () => {
  /** Renderer-like pick: 32px cells, clamped to the map origin like the real pickCell clamps
   * off-map picks — so a neutralized (-1,-1) pointer picks the CORNER cell (0,0), the exact
   * snap the guard must prevent. */
  const gridPick = (px: number, py: number): { x: number; y: number } => ({
    x: Math.max(0, Math.floor(px / 32)),
    y: Math.max(0, Math.floor(py / 32)),
  });

  /** Drive a mousemove / the private neutralizer through the controller. */
  const move = (input: InputController, x: number, y: number): void =>
    (input as unknown as { onMouseMove(e: unknown): void }).onMouseMove({ clientX: x, clientY: y });
  const neutralize = (input: InputController): void =>
    (input as unknown as { neutralizePointer(): void }).neutralizePointer();

  it('keeps the PREVIOUS hovered cell when the pointer parks at OFFSCREEN_POINTER', () => {
    const { input } = makeController([], gridPick);
    input.placement = { typeName: 'NAPOWR', cellX: 0, cellY: 0, ok: false, w: 2, h: 2 };
    // A real mousemove hovers cell (5,3) — updatePlacement re-picks and tracks it.
    move(input, 5 * 32 + 4, 3 * 32 + 4);
    input.updatePlacement();
    expect(input.placement).toMatchObject({ cellX: 5, cellY: 3 });
    // Pointer leaves the canvas (sidebar hover / window blur): neutralizePointer parks the
    // stored pointer at OFFSCREEN_POINTER. The ghost must STAY on (5,3), not re-pick
    // pickCell(-1,-1) and snap to the corner cell (0,0).
    neutralize(input);
    input.updatePlacement();
    expect(input.placement).toMatchObject({ cellX: 5, cellY: 3 });
    // The next real mousemove resumes tracking (the guard is not a permanent freeze).
    move(input, 7 * 32 + 4, 2 * 32 + 4);
    input.updatePlacement();
    expect(input.placement).toMatchObject({ cellX: 7, cellY: 2 });
  });
});

// --- Band-box vs neutralized pointer (cycle-26 corner-snap regression) ---------

describe('band-box with a neutralized pointer', () => {
  const move = (input: InputController, x: number, y: number): void =>
    (input as unknown as { onMouseMove(e: unknown): void }).onMouseMove({ clientX: x, clientY: y });
  const neutralize = (input: InputController): void =>
    (input as unknown as { neutralizePointer(): void }).neutralizePointer();
  const down = (input: InputController, x: number, y: number): void =>
    (input as unknown as { onMouseDown(e: unknown): void }).onMouseDown({ button: 0, clientX: x, clientY: y });

  it('hides the box instead of corner-snapping to (-1,-1) when the pointer leaves', () => {
    const { input } = makeController([liveUnit(1)]);
    down(input, 400, 300);
    move(input, 500, 400);
    expect(input.bandBox).toMatchObject({ x: 400, y: 300, w: 100, h: 100 });
    // Pointer leaves the canvas/window mid-drag: the rect must vanish, not become
    // a {x:-1, y:-1, w:401, h:301} box anchored at the canvas corner.
    neutralize(input);
    expect(input.bandBox).toBeNull();
    // Re-entering resumes the same drag (mouseleave alone does not cancel it).
    move(input, 450, 350);
    expect(input.bandBox).toMatchObject({ x: 400, y: 300, w: 50, h: 50 });
  });
});

// --- Focus loss drops held input (cycle-26 stuck arrow-pan regression) ---------

describe('window blur drops held input state', () => {
  const down = (input: InputController, x: number, y: number): void =>
    (input as unknown as { onMouseDown(e: unknown): void }).onMouseDown({ button: 0, clientX: x, clientY: y });
  const move = (input: InputController, x: number, y: number): void =>
    (input as unknown as { onMouseMove(e: unknown): void }).onMouseMove({ clientX: x, clientY: y });
  const focusLost = (input: InputController): void =>
    (input as unknown as { onFocusLost(): void }).onFocusLost();
  const panKeysOf = (input: InputController): { up: boolean; down: boolean; left: boolean; right: boolean } =>
    (input as unknown as { panKeys: { up: boolean; down: boolean; left: boolean; right: boolean } }).panKeys;

  it('clears held arrow-key pan (keyup is delivered to the OTHER window on alt-tab)', () => {
    const { input } = makeController([]);
    press(input, fakeKey('ArrowRight'));
    press(input, fakeKey('ArrowDown'));
    expect(panKeysOf(input)).toMatchObject({ right: true, down: true });
    focusLost(input);
    expect(panKeysOf(input)).toEqual({ up: false, down: false, left: false, right: false });
  });

  it('arrow pan preventDefaults so a focused sidebar button cannot also scroll its rail', () => {
    // cycle-27 P1: after clicking a cameo the <button> keeps focus; without
    // preventDefault the arrows BOTH pan the camera and scroll #sidebar-items.
    const { input } = makeController([]);
    for (const k of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
      const ev = fakeKey(k);
      press(input, ev);
      expect(ev.prevented).toBe(true);
    }
  });

  it('ignores keydowns fired during IME composition (cycle-28: no stray orders, no swallowed commit)', () => {
    const { input } = makeController([liveUnit(1)]);
    input.selected.add(1);
    // A composing Space must neither jump the camera nor preventDefault the IME
    // candidate-confirm; a composing 's' must not issue Stop.
    const space = { ...fakeKey(' '), isComposing: true };
    press(input, space);
    expect(space.prevented).toBe(false);
    const s = { ...fakeKey('s'), isComposing: true };
    press(input, s);
    expect(input.takePendingOrders()).toEqual([]);
  });

  it('cancels a live band-drag whose mouseup will never arrive', () => {
    const { input } = makeController([liveUnit(1)]);
    down(input, 100, 100);
    move(input, 200, 200);
    expect(input.bandBox).not.toBeNull();
    focusLost(input);
    expect(input.bandBox).toBeNull();
    // A fresh mousemove alone must NOT resurrect the cancelled drag.
    move(input, 250, 250);
    expect(input.bandBox).toBeNull();
  });
});

// --- Help-modal hotkey capture ------------------------------------------------

/** A minimal fake KeyboardEvent that records preventDefault / stopImmediatePropagation. */
function fakeKey(key: string, mods: { ctrlKey?: boolean; metaKey?: boolean } = {}) {
  return {
    key,
    ctrlKey: mods.ctrlKey ?? false,
    metaKey: mods.metaKey ?? false,
    prevented: false,
    stopped: false,
    preventDefault() { this.prevented = true; },
    stopImmediatePropagation() { this.stopped = true; },
  };
}

/** Drive a key through the (private) onKeyDown handler. */
function press(input: InputController, ev: ReturnType<typeof fakeKey>): void {
  (input as unknown as { onKeyDown(e: unknown): void }).onKeyDown(ev);
}

describe('InputController help-modal captures all hotkeys', () => {
  it('swallows game hotkeys (d/s/digits) while helpOpen — no orders, no group ops', () => {
    const { input } = makeController([liveUnit(1), liveUnit(2)]);
    input.selected.add(1);
    input.selected.add(2);
    input.helpOpen = true;
    // 'd' (deploy), 's' (stop) must all be swallowed (preventDefault) with no side effects.
    for (const k of ['d', 's', 'D', 'S']) {
      const ev = fakeKey(k);
      press(input, ev);
      expect(ev.prevented).toBe(true);
    }
    // A control-group digit must NOT assign/select a group while help is open.
    const digit = fakeKey('1', { ctrlKey: true });
    press(input, digit);
    expect(input.groups[1]).toEqual([]); // no assignment happened
    // No orders were queued by ANY of those presses.
    expect(input.takePendingOrders()).toEqual([]);
    // Selection is untouched, help still open (only ?/Esc close it).
    expect([...input.selected].sort((a, b) => a - b)).toEqual([1, 2]);
    expect(input.helpOpen).toBe(true);
  });

  it("'?' and Escape close the panel (and only those)", () => {
    const { input } = makeController([liveUnit(1)]);
    input.helpOpen = true;
    const q = fakeKey('?');
    press(input, q);
    expect(input.helpOpen).toBe(false);
    expect(q.prevented).toBe(true);

    input.helpOpen = true;
    const esc = fakeKey('Escape');
    press(input, esc);
    expect(input.helpOpen).toBe(false);
    // Escape closing help stops propagation so it doesn't also hit the quit-confirm.
    expect(esc.stopped).toBe(true);
  });

  it("'?' is a NO-OP while the match-over banner is visible (cycle-18 P2: banner is the modal focus)", () => {
    const { input } = makeController([liveUnit(1)]);
    // Banner on screen: '?' must not open help (it would render invisibly UNDER the banner at
    // z 240 < 245 while modally swallowing every game hotkey — reads as \"keyboard died\").
    input.matchOverVisible = () => true;
    press(input, fakeKey('?'));
    expect(input.helpOpen).toBe(false);
    // Banner dismissed (spectate): the same key opens help normally.
    input.matchOverVisible = () => false;
    press(input, fakeKey('?'));
    expect(input.helpOpen).toBe(true);
  });

  it("a stop 's' while help is CLOSED still issues Stop (guard is scoped to helpOpen)", () => {
    const { input } = makeController([liveUnit(1)]);
    input.selected.add(1);
    input.helpOpen = false;
    press(input, fakeKey('s'));
    const orders = input.takePendingOrders();
    expect(orders.some((o) => o.kind === OrderKind.Stop)).toBe(true);
  });
});

// --- Right-click cancels a primed attack-move (RA2 cancel gesture) -------------

/** Drive the private mouse handlers with a minimal MouseEvent-alike. */
function mouseDown(input: InputController, button: number, x = 10, y = 10): void {
  (input as unknown as { onMouseDown(e: unknown): void }).onMouseDown({ button, clientX: x, clientY: y });
}
function mouseUp(input: InputController, button: number, x = 10, y = 10): void {
  (input as unknown as { onMouseUp(e: unknown): void }).onMouseUp({ button, clientX: x, clientY: y });
}

describe('right-click disarms a primed attack-move (stray-AttackMove regression)', () => {
  it('A then right-click: disarmed, click consumed (no move), and the NEXT left-click fires no AttackMove', () => {
    const { input } = makeController([liveUnit(1)]);
    input.selected.add(1);
    // Move the pointer into the playfield (below the 40px topbar band) so cursorMode reflects the
    // world cursor rather than the topbar 'default' guard.
    (input as unknown as { onMouseMove(e: unknown): void }).onMouseMove({ clientX: 100, clientY: 200 });
    // Arm attack-move with 'A' — the cursor reads 'attack' while armed.
    press(input, fakeKey('a'));
    expect(input.cursorMode()).toBe('attack');

    // Right-click while armed. RA2: this CANCELS the arm and CONSUMES the click — it must
    // NOT also issue the ground move/attack (mirrors the right-click-cancels-placement path).
    mouseDown(input, 2);
    expect(input.cursorMode(), 'right-click disarmed the attack-move cursor').toBe('move');
    expect(input.takePendingOrders(), 'the cancelling right-click issued no orders').toEqual([]);

    // A subsequent PLAIN left-click must be an ordinary select, never a stray AttackMove.
    mouseDown(input, 0);
    mouseUp(input, 0);
    const orders = input.takePendingOrders();
    // MUTATION-QUALITY: drop the disarm in onMouseDown's right-click branch and the arm
    // survives — this left-click then emits AttackMove for the selected unit and both
    // assertions below fail (and the consume assertion above fails if the branch disarms
    // but still falls through to onRightClick, which would emit MoveEntity).
    expect(orders.some((o) => o.kind === OrderKind.AttackMove)).toBe(false);
    expect(orders).toEqual([]);
  });

  it('a right-click with nothing armed still issues the normal ground order', () => {
    const { input } = makeController([liveUnit(1)]);
    input.selected.add(1);
    mouseDown(input, 2);
    const orders = input.takePendingOrders();
    expect(orders.some((o) => o.kind === OrderKind.MoveEntity)).toBe(true);
  });

  it('an armed left-click (not right) still fires the attack-move (arm not over-cancelled)', () => {
    const { input } = makeController([liveUnit(1)]);
    input.selected.add(1);
    // Pointer below the topbar band so cursorMode reads the world cursor, not the topbar guard.
    (input as unknown as { onMouseMove(e: unknown): void }).onMouseMove({ clientX: 100, clientY: 200 });
    press(input, fakeKey('a'));
    mouseDown(input, 0);
    mouseUp(input, 0);
    const orders = input.takePendingOrders();
    expect(orders.some((o) => o.kind === OrderKind.AttackMove)).toBe(true);
    // The arm is one-shot: consumed by the release.
    expect(input.cursorMode()).toBe('move');
  });
});

// ---------------------------------------------------------------------------
// FEATURE 1/2/3: harvester routing, contextual cursors, enemy inspect-select
// ---------------------------------------------------------------------------

/** A richer entity for the feature fakes (adds hp for HUD parity; unused fields default). */
interface RichEntity extends FakeEntity {
  hp?: number;
}

/** Minimal unit/building def shapes the controls paths read. */
interface UnitDefStub { isHarvester?: boolean; deploysInto?: string; primaryWeapon?: string; secondaryWeapon?: string; }
interface BuildingDefStub { isRefinery?: boolean; foundation?: { w: number; h: number }; factoryKind?: string; }

/**
 * Build an InputController over a fuller fake world: named rules (units/buildings), an ore grid,
 * per-cell passability, and a CONFIGURABLE pickEntity (so we can put a specific entity under the
 * cursor). pickEntity returns `pickId` (settable on the returned handle). pickCell maps px->cell
 * as (floor(px/32), floor(py/32)) so a click at (x*32, y*32) lands on cell (x,y).
 */
function makeFeatureController(opts: {
  entities: RichEntity[];
  units?: Record<string, UnitDefStub>;
  buildings?: Record<string, BuildingDefStub>;
  typeNames?: Record<number, string>;
  ore?: Record<string, number>; // "x,y" -> bails
  impassable?: Set<string>; // "x,y" cells that are NOT passable
  width?: number;
  height?: number;
  // Fog gate: cells the LOCAL player has EXPLORED. When omitted, EVERY cell is explored (the
  // pre-fog behavior the existing harvest tests rely on). When provided, only the listed "x,y"
  // cells are explored, so tests can put ore under never-scouted shroud.
  explored?: Set<string>;
  // Projection: 'grid' (default) uses the trivial 32px axis grid pickCell/cellToClient are exact
  // linear inverses of — fine for pointer-cell tests, but the iso-diamond and screen-rect band
  // selections COINCIDE under it (a mutation survivor). 'iso' uses a realistic isometric projection
  // (cellToClient(cx,cy) = {(cx-cy)*30+OX, (cx+cy)*15+OY}) with a proper inverse pickCell, so the
  // two band-select strategies DIVERGE and a screen-rect test can tell them apart.
  iso?: boolean;
}): {
  input: InputController;
  store: Map<number, RichEntity>;
  setPick: (id: number | undefined) => void;
} {
  const width = opts.width ?? 64;
  const height = opts.height ?? 64;
  const store = new Map<number, RichEntity>(opts.entities.map((e) => [e.id, e]));
  const typeNames = opts.typeNames ?? {};
  const oreByCell = new Uint16Array(width * height);
  for (const [k, v] of Object.entries(opts.ore ?? {})) {
    const [x, y] = k.split(',').map(Number);
    oreByCell[y! * width + x!] = v;
  }
  const units = new Map<string, UnitDefStub>(Object.entries(opts.units ?? {}).map(([k, v]) => [k.toUpperCase(), v]));
  const buildings = new Map<string, BuildingDefStub>(Object.entries(opts.buildings ?? {}).map(([k, v]) => [k.toUpperCase(), v]));
  // Bitset for the stub sim fog grids (cycle-25 P1 gate): explored-cell bits in fogBit layout
  // (index y*width+x; word idx>>>5, bit idx&31). Omitted opts.explored -> all-ones (all explored).
  const exploredBits = new Uint32Array(Math.ceil((width * height) / 32));
  if (opts.explored === undefined) {
    exploredBits.fill(0xffffffff);
  } else {
    for (const key of opts.explored) {
      const [ex, ey] = key.split(',').map(Number);
      const idx = ey! * width + ex!;
      exploredBits[idx >>> 5] = (exploredBits[idx >>> 5]! | (1 << (idx & 31))) >>> 0;
    }
  }
  let pickId: number | undefined = undefined;
  const world = {
    entities: {
      get: (id: number) => store.get(id),
      *valuesInOrder() { yield* store.values(); },
    },
    events: [] as unknown[],
    rules: { units, buildings },
    types: { nameOf: (id: number) => typeNames[id] },
    // occupancy/unitOccupancy + player(): the checkPlacement path (placement ghost validity /
    // commitPlacement) reads these; all-zero grids + a bare player object keep it side-effect free.
    // players[].fog: checkPlacement's retail fog gate (cycle-25 P1) reads isCellExplored — mirror
    // the harness `explored` option (omitted -> every cell explored, the pre-fog behavior).
    game: {
      global: { oreByCell, occupancy: new Uint16Array(width * height), unitOccupancy: new Uint16Array(width * height) },
      players: [{ fog: { explored: exploredBits, visible: exploredBits } }],
    },
    player: (i: number) => (i === LOCAL_PLAYER ? {} : undefined),
    width,
    height,
    inBounds: (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height,
    isPassable: (x: number, y: number) =>
      x >= 0 && y >= 0 && x < width && y < height && !(opts.impassable?.has(`${x},${y}`)),
  } as unknown as World;
  // ISO projection (opts.iso): a realistic isometric forward map + its exact inverse. OX/OY keep
  // screen coords positive for the small cells these tests use.
  const OX = 300, OY = 100;
  const isoCellToClient = (cx: number, cy: number): { px: number; py: number } => ({
    px: (cx - cy) * 30 + OX,
    py: (cx + cy) * 15 + OY,
  });
  const isoPickCell = (px: number, py: number): { x: number; y: number } => {
    const u = (px - OX) / 30; // cx - cy
    const w = (py - OY) / 15; // cx + cy
    return { x: Math.floor((u + w) / 2), y: Math.floor((w - u) / 2) };
  };
  const renderer = {
    pickEntity: () => pickId,
    pickCell: opts.iso
      ? isoPickCell
      : (px: number, py: number) => ({ x: Math.floor(px / 32), y: Math.floor(py / 32) }),
    // Forward projection used by bandSelect to test a unit's drawn screen position against the drag
    // rectangle. In 'grid' mode it is the 32px/cell inverse of pickCell; in 'iso' mode it is the
    // isometric map whose proper inverse is isoPickCell (so the diamond-bbox vs screen-rect diverge).
    cellToClient: opts.iso
      ? isoCellToClient
      : (cx: number, cy: number) => ({ px: cx * 32, py: cy * 32 }),
    panBy: (dx: number, dy: number) => ({ dx, dy }),
    centerOnCell: () => {},
  } as unknown as Renderer;
  const canvas = {
    addEventListener: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    clientWidth: 800,
    clientHeight: 600,
  } as unknown as HTMLCanvasElement;
  (globalThis as { window?: unknown }).window = { addEventListener: () => {} };
  // Default all-explored (no `explored` set) so the pre-fog harvest tests stay valid; when a set
  // is given only those cells read explored, letting a test hide ore under never-scouted shroud.
  const fogGate = {
    isCellExplored: (x: number, y: number): boolean =>
      opts.explored === undefined || opts.explored.has(`${x},${y}`),
  };
  const input = new InputController(world, renderer, canvas, fogGate);
  return { input, store, setPick: (id) => { pickId = id; } };
}

const ent = (id: number, over: Partial<RichEntity> = {}): RichEntity => ({
  id, owner: LOCAL_PLAYER, state: 0, typeId: id, posX: 0, posY: 0, cellX: 0, cellY: 0, ...over,
});

describe('FEATURE 1: harvester right-click routing', () => {
  const rc = (input: InputController, x: number, y: number): void =>
    (input as unknown as { onRightClick(px: number, py: number): void }).onRightClick(x, y);

  it('right-click on an ore cell with a harvester selected => Harvest order (no refineryId)', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 })],
      typeNames: { 1: 'HARV' },
      units: { HARV: { isHarvester: true } },
      ore: { '3,4': 500 },
    });
    input.selected.add(1);
    setPick(undefined); // no entity under the cursor -> ground path
    rc(input, 3 * 32 + 4, 4 * 32 + 4); // cell (3,4)
    const orders = input.takePendingOrders();
    expect(orders).toHaveLength(1);
    const o = orders[0] as { kind: OrderKind; entityId: number; cellX: number; cellY: number; refineryId?: number };
    expect(o.kind).toBe(OrderKind.Harvest);
    expect(o.entityId).toBe(1);
    expect(o.cellX).toBe(3);
    expect(o.cellY).toBe(4);
    expect(o.refineryId).toBeUndefined();
  });

  it('right-click on OWN refinery with a harvester selected => Harvest with refineryId + refinery cell', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 }), ent(9, { typeId: 9, cellX: 20, cellY: 22 })],
      typeNames: { 1: 'HARV', 9: 'PROC' },
      units: { HARV: { isHarvester: true } },
      buildings: { PROC: { isRefinery: true } },
    });
    input.selected.add(1);
    setPick(9); // refinery under the cursor
    rc(input, 0, 0);
    const orders = input.takePendingOrders();
    expect(orders).toHaveLength(1);
    const o = orders[0] as { kind: OrderKind; entityId: number; cellX: number; cellY: number; refineryId?: number };
    expect(o.kind).toBe(OrderKind.Harvest);
    expect(o.refineryId).toBe(9);
    expect(o.cellX).toBe(20);
    expect(o.cellY).toBe(22);
  });

  it('right-click on ground (non-ore) with a harvester => plain MoveEntity (not Harvest)', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 })],
      typeNames: { 1: 'HARV' },
      units: { HARV: { isHarvester: true } },
      // no ore anywhere
    });
    input.selected.add(1);
    setPick(undefined);
    rc(input, 5 * 32, 5 * 32);
    const orders = input.takePendingOrders();
    expect(orders).toHaveLength(1);
    expect(orders[0]!.kind).toBe(OrderKind.MoveEntity);
  });

  it('right-click on ore with a NON-harvester (tank) selected => MoveEntity, never Harvest', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 })],
      typeNames: { 1: 'HTNK' },
      units: { HTNK: { primaryWeapon: '105mm' } },
      ore: { '3,4': 500 },
    });
    input.selected.add(1);
    setPick(undefined);
    rc(input, 3 * 32, 4 * 32);
    const orders = input.takePendingOrders();
    expect(orders).toHaveLength(1);
    expect(orders[0]!.kind).toBe(OrderKind.MoveEntity);
  });

  it('MIXED selection on ore: harvester Harvests, tank spread-Moves (one order each)', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 }), ent(2, { typeId: 2 })],
      typeNames: { 1: 'HARV', 2: 'HTNK' },
      units: { HARV: { isHarvester: true }, HTNK: { primaryWeapon: '105mm' } },
      ore: { '3,4': 500 },
    });
    input.selected.add(1);
    input.selected.add(2);
    setPick(undefined);
    rc(input, 3 * 32, 4 * 32);
    const orders = input.takePendingOrders();
    const harvest = orders.filter((o) => o.kind === OrderKind.Harvest) as { entityId: number }[];
    const moves = orders.filter((o) => o.kind === OrderKind.MoveEntity) as { entityId: number }[];
    expect(harvest.map((o) => o.entityId)).toEqual([1]);
    expect(moves.map((o) => o.entityId)).toEqual([2]);
  });

  it('right-click on OWN refinery with a NON-harvester (tank) selected => plain move (today behavior)', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 }), ent(9, { typeId: 9, cellX: 20, cellY: 22 })],
      typeNames: { 1: 'HTNK', 9: 'PROC' },
      units: { HTNK: { primaryWeapon: '105mm' } },
      buildings: { PROC: { isRefinery: true } },
    });
    input.selected.add(1);
    setPick(9);
    rc(input, 0, 0);
    const orders = input.takePendingOrders();
    expect(orders).toHaveLength(1);
    expect(orders[0]!.kind).toBe(OrderKind.MoveEntity);
    // MUTATION-QUALITY: no Harvest is emitted for a tank clicking a refinery.
    expect(orders.some((o) => o.kind === OrderKind.Harvest)).toBe(false);
  });

  it('mixed selection on OWN refinery: harvester docks (refineryId), tank moves', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 }), ent(2, { typeId: 2 }), ent(9, { typeId: 9, cellX: 20, cellY: 22 })],
      typeNames: { 1: 'HARV', 2: 'HTNK', 9: 'PROC' },
      units: { HARV: { isHarvester: true }, HTNK: { primaryWeapon: '105mm' } },
      buildings: { PROC: { isRefinery: true } },
    });
    input.selected.add(1);
    input.selected.add(2);
    setPick(9);
    rc(input, 0, 0);
    const orders = input.takePendingOrders();
    const harvest = orders.filter((o) => o.kind === OrderKind.Harvest) as { entityId: number; refineryId?: number }[];
    const moves = orders.filter((o) => o.kind === OrderKind.MoveEntity) as { entityId: number }[];
    expect(harvest).toHaveLength(1);
    expect(harvest[0]!.entityId).toBe(1);
    expect(harvest[0]!.refineryId).toBe(9);
    expect(moves.map((o) => o.entityId)).toEqual([2]);
  });

  it('right-click on an ENEMY still attacks (harvester routing does not shadow attack)', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 }), ent(5, { typeId: 5, owner: 1 })],
      typeNames: { 1: 'HARV', 5: 'HTNK' },
      units: { HARV: { isHarvester: true }, HTNK: { primaryWeapon: '105mm' } },
    });
    input.selected.add(1);
    setPick(5); // enemy under cursor
    rc(input, 0, 0);
    const orders = input.takePendingOrders();
    expect(orders).toHaveLength(1);
    expect(orders[0]!.kind).toBe(OrderKind.AttackEntity);
  });

  // FOG GATE (cycle-7 FIX 1): the ore-branch of the Harvest order must not fire over ore the local
  // player has never scouted — that leaks intel (both the cursor and a real Harvest order).
  it('right-click on UNEXPLORED ore with a harvester => plain MoveEntity, never Harvest', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 })],
      typeNames: { 1: 'HARV' },
      units: { HARV: { isHarvester: true } },
      ore: { '3,4': 500 },
      explored: new Set<string>(), // NOTHING explored -> ore at (3,4) is under never-lifted shroud
    });
    input.selected.add(1);
    setPick(undefined);
    rc(input, 3 * 32 + 4, 4 * 32 + 4); // cell (3,4)
    const orders = input.takePendingOrders();
    expect(orders).toHaveLength(1);
    expect(orders[0]!.kind).toBe(OrderKind.MoveEntity);
    // MUTATION-QUALITY: drop the gate and this becomes a Harvest — assert none leaks.
    expect(orders.some((o) => o.kind === OrderKind.Harvest)).toBe(false);
  });

  it('right-click on EXPLORED-but-now-fogged ore with a harvester => Harvest (player knowledge)', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 })],
      typeNames: { 1: 'HARV' },
      units: { HARV: { isHarvester: true } },
      ore: { '3,4': 500 },
      explored: new Set<string>(['3,4']), // scouted before -> still commandable even under fog
    });
    input.selected.add(1);
    setPick(undefined);
    rc(input, 3 * 32 + 4, 4 * 32 + 4);
    const orders = input.takePendingOrders();
    expect(orders).toHaveLength(1);
    expect(orders[0]!.kind).toBe(OrderKind.Harvest);
  });
});

describe('FEATURE 2: contextual cursors (live controller)', () => {
  const setMouse = (input: InputController, x: number, y: number): void =>
    (input as unknown as { onMouseMove(e: unknown): void }).onMouseMove({ clientX: x, clientY: y });

  it('harvest cursor when a harvester is selected over an ore cell', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 })],
      typeNames: { 1: 'HARV' },
      units: { HARV: { isHarvester: true } },
      ore: { '2,2': 300 },
    });
    input.selected.add(1);
    setPick(undefined);
    setMouse(input, 2 * 32 + 4, 2 * 32 + 4);
    expect(input.cursorMode()).toBe('harvest');
  });

  // FOG GATE (cycle-7 FIX 1): the harvest cursor must not show over never-scouted ore.
  it('NO harvest cursor over UNEXPLORED ore (falls back to a non-harvest cursor)', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 })],
      typeNames: { 1: 'HARV' },
      units: { HARV: { isHarvester: true } },
      ore: { '2,2': 300 },
      explored: new Set<string>(), // (2,2) under never-lifted shroud
    });
    input.selected.add(1);
    setPick(undefined);
    setMouse(input, 2 * 32 + 4, 2 * 32 + 4);
    expect(input.cursorMode()).not.toBe('harvest');
  });

  // FOG GATE (cycle-24 P2): the no-entry cursor must not read passability under never-scouted
  // shroud — the X/move cursor pair would map hidden water/cliffs before scouting (same intel
  // class as the ore gate above).
  it('c24 P2 lock: NO no-entry cursor over UNEXPLORED impassable terrain (reads as plain move)', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 })],
      typeNames: { 1: 'HTNK' },
      units: { HTNK: {} },
      impassable: new Set(['2,2']),
      explored: new Set<string>(), // (2,2) under never-lifted shroud
    });
    input.selected.add(1);
    setPick(undefined);
    setMouse(input, 2 * 32 + 4, 2 * 32 + 4);
    expect(input.cursorMode(), 'unexplored impassable cell must not leak an X cursor').toBe('move');
  });

  it('c24 P2 lock: no-entry cursor STILL shows over EXPLORED impassable terrain', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 })],
      typeNames: { 1: 'HTNK' },
      units: { HTNK: {} },
      impassable: new Set(['2,2']),
      explored: new Set(['2,2']),
    });
    input.selected.add(1);
    setPick(undefined);
    setMouse(input, 2 * 32 + 4, 2 * 32 + 4);
    expect(input.cursorMode()).toBe('no-entry');
  });

  it('harvest cursor over EXPLORED-but-fogged ore (scouted knowledge still shows)', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 })],
      typeNames: { 1: 'HARV' },
      units: { HARV: { isHarvester: true } },
      ore: { '2,2': 300 },
      explored: new Set<string>(['2,2']),
    });
    input.selected.add(1);
    setPick(undefined);
    setMouse(input, 2 * 32 + 4, 2 * 32 + 4);
    expect(input.cursorMode()).toBe('harvest');
  });

  it('enter cursor when a harvester is selected over an OWN refinery', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 }), ent(9, { typeId: 9, cellX: 4, cellY: 4 })],
      typeNames: { 1: 'HARV', 9: 'PROC' },
      units: { HARV: { isHarvester: true } },
      buildings: { PROC: { isRefinery: true } },
    });
    input.selected.add(1);
    setPick(9); // refinery under cursor
    setMouse(input, 4 * 32, 4 * 32);
    expect(input.cursorMode()).toBe('enter');
  });

  it('deploy cursor when hovering a selected deployable SMCV', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 })],
      typeNames: { 1: 'SMCV' },
      units: { SMCV: { deploysInto: 'GACNST' } },
    });
    input.selected.add(1);
    setPick(1); // the SMCV itself under the cursor
    setMouse(input, 0, 48); // below the 40px topbar band
    expect(input.cursorMode()).toBe('deploy');
  });

  it('no-entry cursor when a selection hovers an impassable cell', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 })],
      typeNames: { 1: 'HTNK' },
      units: { HTNK: { primaryWeapon: '105mm' } },
      impassable: new Set(['6,6']),
    });
    input.selected.add(1);
    setPick(undefined);
    setMouse(input, 6 * 32 + 2, 6 * 32 + 2);
    expect(input.cursorMode()).toBe('no-entry');
  });

  it('move cursor over open passable ground with a plain unit selected', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 })],
      typeNames: { 1: 'HTNK' },
      units: { HTNK: { primaryWeapon: '105mm' } },
    });
    input.selected.add(1);
    setPick(undefined);
    setMouse(input, 5 * 32, 5 * 32);
    expect(input.cursorMode()).toBe('move');
  });

  // cycle-4 P2: the world cursor must not bleed move/attack/harvest glyphs through the
  // pointer-events:none top HUD bar (top 40px). Over the bar band cursorMode returns 'default'.
  it('returns DEFAULT over the top HUD bar even with a selection over an impassable cell', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 })],
      typeNames: { 1: 'HTNK' },
      units: { HTNK: { primaryWeapon: '105mm' } },
      impassable: new Set(['0,0', '0,1']),
    });
    input.selected.add(1);
    setPick(undefined);
    // Pointer INSIDE the topbar band [0,40): would otherwise read no-entry (impassable cell), but
    // the topbar guard forces 'default'. Removing the guard makes this 'no-entry' and fails.
    setMouse(input, 10, 20);
    expect(input.cursorMode()).toBe('default');
    // Just BELOW the band (y=40): the normal world cursor is computed again.
    setMouse(input, 0 * 32 + 2, 40);
    expect(input.cursorMode()).toBe('no-entry');
  });

  it('a harvester over ore that is ALSO a refinery footprint reads harvest/enter, never no-entry', () => {
    // Refinery footprint cell is impassable; the enter cue must win over no-entry.
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 }), ent(9, { typeId: 9, cellX: 4, cellY: 4 })],
      typeNames: { 1: 'HARV', 9: 'PROC' },
      units: { HARV: { isHarvester: true } },
      buildings: { PROC: { isRefinery: true } },
      impassable: new Set(['4,4']),
    });
    input.selected.add(1);
    setPick(9);
    setMouse(input, 4 * 32, 4 * 32);
    expect(input.cursorMode()).toBe('enter');
  });
});

describe('FEATURE 3: enemy inspect-select', () => {
  const leftClick = (input: InputController): void => {
    mouseDown(input, 0);
    mouseUp(input, 0);
  };

  it('left-click on an enemy sets inspected (selection stays empty) and unions into renderSelection', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(5, { typeId: 5, owner: 1 })],
      typeNames: { 5: 'HTNK' },
      units: { HTNK: { primaryWeapon: '105mm' } },
    });
    setPick(5);
    leftClick(input);
    expect(input.inspected).toBe(5);
    expect(input.selected.size).toBe(0);
    expect([...input.renderSelection()]).toEqual([5]);
    // No order is issued to the inspected enemy on the click.
    expect(input.takePendingOrders()).toEqual([]);
  });

  it('left-click on OWN unit selects it and CLEARS a prior inspect', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 }), ent(5, { typeId: 5, owner: 1 })],
      typeNames: { 1: 'HTNK', 5: 'HTNK' },
      units: { HTNK: { primaryWeapon: '105mm' } },
    });
    setPick(5); leftClick(input); // inspect enemy 5
    expect(input.inspected).toBe(5);
    setPick(1); leftClick(input); // select own 1
    expect(input.inspected).toBeUndefined();
    expect([...input.selected]).toEqual([1]);
    expect([...input.renderSelection()]).toEqual([1]);
  });

  it('empty-click clears both selection and inspect', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(5, { typeId: 5, owner: 1 })],
      typeNames: { 5: 'HTNK' },
      units: { HTNK: { primaryWeapon: '105mm' } },
    });
    setPick(5); leftClick(input);
    expect(input.inspected).toBe(5);
    setPick(undefined); leftClick(input); // empty ground
    expect(input.inspected).toBeUndefined();
  });

  it('right-click with ONLY an inspect active clears it and issues no order', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(5, { typeId: 5, owner: 1 })],
      typeNames: { 5: 'HTNK' },
      units: { HTNK: { primaryWeapon: '105mm' } },
    });
    setPick(5); leftClick(input);
    expect(input.inspected).toBe(5);
    setPick(undefined);
    mouseDown(input, 2); // right-click ground
    expect(input.inspected).toBeUndefined();
    expect(input.takePendingOrders()).toEqual([]);
  });

  it('a band-select (own-select) clears any inspect', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1, cellX: 1, cellY: 1, posX: 32, posY: 32 }), ent(5, { typeId: 5, owner: 1 })],
      typeNames: { 1: 'HTNK', 5: 'HTNK' },
      units: { HTNK: { primaryWeapon: '105mm' } },
    });
    setPick(5); leftClick(input);
    expect(input.inspected).toBe(5);
    // Band-select over a region covering own unit 1.
    (input as unknown as { bandSelect(a: unknown, b: unknown): void }).bandSelect(
      { x: 0, y: 0 }, { x: 3 * 32, y: 3 * 32 },
    );
    expect(input.inspected).toBeUndefined();
    expect([...input.selected]).toEqual([1]);
  });

  it('band-select tests the DRAWN screen rectangle, not the iso-diamond cell bbox (cycle-4)', () => {
    // Under a REALISTIC iso projection (iso mode), the old four-corner pickCell cell-bbox is a
    // DIAMOND that covers cells the drawn screen rectangle does NOT — so the two strategies diverge.
    //   * A at cell (1,1) -> cellToClient (300,130): INSIDE the drag box [220..400] x [130..160].
    //   * B at cell (3,3) -> cellToClient (300,190): screen py 190 is BELOW the box (excluded by the
    //     screen-rect test), yet its CELL (3,3) lies inside the corner-cell bbox
    //     ([-1..3] x [-1..3]) — so the OLD diamond-bbox band-select WRONGLY grabs it.
    // The screen-rect fix must select ONLY A. Reverting bandSelect to the corner pickCell-bbox
    // includes B and turns this RED.
    const { input } = makeFeatureController({
      iso: true,
      entities: [
        ent(1, { typeId: 1, posX: 1 * 256, posY: 1 * 256 }), // cell (1,1)
        ent(2, { typeId: 2, posX: 3 * 256, posY: 3 * 256 }), // cell (3,3)
      ],
      typeNames: { 1: 'HTNK', 2: 'HTNK' },
      units: { HTNK: { primaryWeapon: '105mm' } },
    });
    // A wide, SHORT drag box in screen px.
    (input as unknown as { bandSelect(a: unknown, b: unknown): void }).bandSelect(
      { x: 220, y: 130 }, { x: 400, y: 160 },
    );
    expect([...input.selected]).toEqual([1]); // B excluded — outside the drawn screen rectangle
  });

  it('renderSelection drops a dead inspected id (no stale highlight)', () => {
    const { input, setPick, store } = makeFeatureController({
      entities: [ent(5, { typeId: 5, owner: 1 })],
      typeNames: { 5: 'HTNK' },
      units: { HTNK: { primaryWeapon: '105mm' } },
    });
    setPick(5); leftClick(input);
    expect([...input.renderSelection()]).toEqual([5]);
    store.delete(5); // the enemy dies
    expect([...input.renderSelection()]).toEqual([]);
    expect(input.inspected).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// cycle-5 P1-4: ESC clears an enemy inspect (and consumes the event) so the
// quit-confirm never pops while an enemy is highlighted.
// ---------------------------------------------------------------------------
describe('cycle-5 P1-4: Escape clears an enemy inspect', () => {
  const leftClick = (input: InputController): void => {
    mouseDown(input, 0);
    mouseUp(input, 0);
  };

  it('ESC with ONLY an inspect active clears it AND consumes the event (no quit-confirm)', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(5, { typeId: 5, owner: 1 })],
      typeNames: { 5: 'HTNK' },
      units: { HTNK: { primaryWeapon: '105mm' } },
    });
    setPick(5); leftClick(input); // inspect enemy 5 (selection stays empty)
    expect(input.inspected).toBe(5);
    const esc = fakeKey('Escape');
    press(input, esc);
    // The inspect is cleared and the event swallowed — before the fix NEITHER happened, so
    // the window-level "Return to main menu?" confirm popped over a live enemy highlight.
    expect(input.inspected).toBeUndefined();
    expect(esc.stopped).toBe(true);
  });

  it('a SECOND ESC (nothing left to cancel) falls through to the quit-confirm', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(5, { typeId: 5, owner: 1 })],
      typeNames: { 5: 'HTNK' },
      units: { HTNK: { primaryWeapon: '105mm' } },
    });
    setPick(5); leftClick(input);
    press(input, fakeKey('Escape')); // clears the inspect (consumed)
    const esc2 = fakeKey('Escape');
    press(input, esc2);
    expect(esc2.stopped).toBe(false); // bare ESC: not consumed -> menu confirm may open
  });
});

// ---------------------------------------------------------------------------
// cycle-5 P2-5: A during placement must NOT arm attack-move (dual-armed latent
// state — the arm survived the placement commit and the next plain click fired
// a stray AttackMove).
// ---------------------------------------------------------------------------
describe('cycle-5 P2-5: A during placement does not arm attack-move', () => {
  /** Private-arm accessor (the field is intentionally not public API). */
  const armed = (input: InputController): boolean =>
    (input as unknown as { attackMoveArmed: boolean }).attackMoveArmed;

  it('beginPlacement + A -> attackMoveArmed stays false and the ghost survives', () => {
    const { input } = makeFeatureController({
      entities: [ent(1, { typeId: 1 })],
      typeNames: { 1: 'HTNK' },
      units: { HTNK: { primaryWeapon: '105mm' } },
      buildings: { NAPOWR: { foundation: { w: 2, h: 2 } } },
    });
    input.selected.add(1);
    input.beginPlacement('NAPOWR');
    expect(input.placement).not.toBeNull();
    press(input, fakeKey('a'));
    expect(armed(input)).toBe(false); // ignored, matching the cursor priority
    expect(input.placement).not.toBeNull(); // and A did not eat the ghost
    // After the placement ends, A arms normally again (guard is scoped to the ghost).
    input.cancelPlacement();
    press(input, fakeKey('a'));
    expect(armed(input)).toBe(true);
  });

  it('FUZZ invariant: 200 seed-fixed random events never reach (placement && armed), never select non-own, never inspect own', () => {
    const { input, setPick, store } = makeFeatureController({
      entities: [ent(1, { typeId: 1 }), ent(2, { typeId: 1, cellX: 2, cellY: 2, posX: 64, posY: 64 }), ent(5, { typeId: 5, owner: 1, cellX: 8, cellY: 8, posX: 256, posY: 256 })],
      typeNames: { 1: 'HTNK', 5: 'HTNK' },
      units: { HTNK: { primaryWeapon: '105mm' } },
      buildings: { NAPOWR: { foundation: { w: 2, h: 2 } } },
    });
    // Deterministic LCG (Numerical Recipes constants), seed fixed — failures reproduce exactly.
    let s = 0xC0FFEE >>> 0;
    const rnd = (): number => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 0x100000000;
    };
    const moveMouse = (x: number, y: number): void =>
      (input as unknown as { onMouseMove(e: unknown): void }).onMouseMove({ clientX: x, clientY: y });
    const actions: (() => void)[] = [
      () => press(input, fakeKey('a')),
      () => press(input, fakeKey('Escape')),
      () => press(input, fakeKey('d')),
      () => press(input, fakeKey('s')),
      () => input.beginPlacement('NAPOWR'),
      () => input.cancelPlacement(),
      () => { mouseDown(input, 0); mouseUp(input, 0); }, // left click (current pick)
      () => mouseDown(input, 2), // right click
      () => setPick(1), // own unit under cursor
      () => setPick(5), // enemy under cursor
      () => setPick(undefined), // bare ground
      () => moveMouse(Math.floor(rnd() * 800), Math.floor(rnd() * 600)),
      () => input.updateCamera(), // per-frame prune hook
      () => void input.takePendingOrders(),
    ];
    const armedNow = (): boolean => (input as unknown as { attackMoveArmed: boolean }).attackMoveArmed;
    for (let i = 0; i < 200; i++) {
      actions[Math.floor(rnd() * actions.length)]!();
      // INVARIANT 1: placement mode and a primed attack-move are mutually exclusive.
      expect(input.placement !== null && armedNow()).toBe(false);
      // INVARIANT 2: the command selection only ever holds OWN, LIVE entities.
      for (const id of input.selected) {
        const e = store.get(id);
        expect(e).toBeDefined();
        expect(e!.owner).toBe(LOCAL_PLAYER);
      }
      // INVARIANT 3: an own entity is never `inspected` (inspect is enemy-only intel).
      if (input.inspected !== undefined) {
        expect(store.get(input.inspected)?.owner).not.toBe(LOCAL_PLAYER);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// cycle-10 FIX 2: left-click on the SELECTED deployable (MCV) DEPLOYS it — the
// mouse equivalent of the D key, matching the deploy cursor shown over it.
// ---------------------------------------------------------------------------
describe('FIX 2: left-click deploys the selected deployable', () => {
  const leftClick = (input: InputController): void => { mouseDown(input, 0); mouseUp(input, 0); };

  it('click the already-SELECTED MCV => DeployEntity (not a re-select)', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 })],
      typeNames: { 1: 'SMCV' },
      units: { SMCV: { deploysInto: 'GACNST' } },
    });
    input.selected.add(1);
    setPick(1); // the selected MCV is under the cursor
    leftClick(input);
    const orders = input.takePendingOrders();
    expect(orders).toHaveLength(1);
    const o = orders[0] as { kind: OrderKind; entityId: number };
    expect(o.kind).toBe(OrderKind.DeployEntity);
    expect(o.entityId).toBe(1);
    // MUTATION-QUALITY: the click did not fall through to select-only (which emits no order but
    // would leave selection intact and issue nothing) — the DeployEntity is the proof it deployed.
  });

  it('click a DIFFERENT own unit selects it normally (no deploy order)', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 }), ent(2, { typeId: 2 })],
      typeNames: { 1: 'SMCV', 2: 'HTNK' },
      units: { SMCV: { deploysInto: 'GACNST' }, HTNK: { primaryWeapon: '105mm' } },
    });
    input.selected.add(1); // MCV selected
    setPick(2); // click the OTHER unit (a tank)
    leftClick(input);
    expect(input.takePendingOrders()).toEqual([]); // no deploy
    expect([...input.selected]).toEqual([2]); // tank now selected
  });

  it('a plain tank click is unaffected (no deploy, ordinary select)', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 })],
      typeNames: { 1: 'HTNK' },
      units: { HTNK: { primaryWeapon: '105mm' } },
    });
    input.selected.add(1);
    setPick(1); // selected tank under cursor
    leftClick(input);
    expect(input.takePendingOrders().some((o) => o.kind === OrderKind.DeployEntity)).toBe(false);
    expect([...input.selected]).toEqual([1]);
  });

  it('clicking an UNSELECTED MCV selects it (does not deploy on first click)', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 })],
      typeNames: { 1: 'SMCV' },
      units: { SMCV: { deploysInto: 'GACNST' } },
    });
    // Nothing selected yet.
    setPick(1);
    leftClick(input);
    expect(input.takePendingOrders()).toEqual([]); // first click just selects
    expect([...input.selected]).toEqual([1]);
  });
});

// ---------------------------------------------------------------------------
// cycle-10 FIX 3: right-click on IMPASSABLE terrain suppresses the order (the
// X cursor lies no more) — zero orders, no reject spam.
// ---------------------------------------------------------------------------
describe('FIX 3: right-click on impassable terrain issues no order', () => {
  const rc = (input: InputController, x: number, y: number): void =>
    (input as unknown as { onRightClick(px: number, py: number): void }).onRightClick(x, y);

  it('right-click water (impassable) => zero orders', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 })],
      typeNames: { 1: 'HTNK' },
      units: { HTNK: { primaryWeapon: '105mm' } },
      impassable: new Set(['5,5']),
    });
    input.selected.add(1);
    setPick(undefined); // no entity under cursor -> ground path
    rc(input, 5 * 32, 5 * 32); // cell (5,5) is impassable
    expect(input.takePendingOrders()).toEqual([]);
  });

  it('right-click clear ground => MoveEntity as before (guard does not over-suppress)', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 })],
      typeNames: { 1: 'HTNK' },
      units: { HTNK: { primaryWeapon: '105mm' } },
      // no impassable cells
    });
    input.selected.add(1);
    setPick(undefined);
    rc(input, 5 * 32, 5 * 32);
    const orders = input.takePendingOrders();
    expect(orders).toHaveLength(1);
    expect(orders[0]!.kind).toBe(OrderKind.MoveEntity);
  });

  it('a GROUP whose clicked cell is impassable is suppressed entirely (retail: no move-near)', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 }), ent(2, { typeId: 2 })],
      typeNames: { 1: 'HTNK', 2: 'HTNK' },
      units: { HTNK: { primaryWeapon: '105mm' } },
      impassable: new Set(['7,7']),
    });
    input.selected.add(1);
    input.selected.add(2);
    setPick(undefined);
    rc(input, 7 * 32, 7 * 32);
    expect(input.takePendingOrders()).toEqual([]);
  });

  it('attack on an enemy standing on an otherwise-impassable-adjacent cell still fires (attack branch is above the guard)', () => {
    // The enemy pick returns before the impassable check; picking the enemy issues AttackEntity.
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 }), ent(9, { typeId: 9, owner: 1 })],
      typeNames: { 1: 'HTNK', 9: 'HTNK' },
      units: { HTNK: { primaryWeapon: '105mm' } },
      impassable: new Set(['0,0']),
    });
    input.selected.add(1);
    setPick(9); // enemy under cursor
    rc(input, 0, 0);
    const orders = input.takePendingOrders();
    expect(orders).toHaveLength(1);
    expect(orders[0]!.kind).toBe(OrderKind.AttackEntity);
  });
});

// ---------------------------------------------------------------------------
// cycle-11 FIX 1: rally-point sets must NOT be suppressed by the impassable
// guard. Retail lets a factory rally onto ANY cell (impassable included); the
// sim leaves a unit produced onto an impassable rally Idle. Only plain MOVES
// are suppressed on impassable ground.
// ---------------------------------------------------------------------------
describe('cycle-11 FIX 1: rally survives the impassable guard', () => {
  const rc = (input: InputController, x: number, y: number): void =>
    (input as unknown as { onRightClick(px: number, py: number): void }).onRightClick(x, y);

  it('factory selected + right-click IMPASSABLE ground => SetRallyPoint still emitted', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1, cellX: 2, cellY: 2 })],
      typeNames: { 1: 'NAWEAP' },
      buildings: { NAWEAP: { factoryKind: 'vehicle' } },
      impassable: new Set(['5,5']),
    });
    input.selected.add(1);
    setPick(undefined); // ground path
    rc(input, 5 * 32, 5 * 32); // cell (5,5) is impassable
    const orders = input.takePendingOrders();
    expect(orders).toHaveLength(1);
    const o = orders[0] as { kind: OrderKind; queueKind: QueueKind };
    expect(o.kind).toBe(OrderKind.SetRallyPoint);
    expect(o.queueKind).toBe(QueueKind.Vehicle);
    // MUTATION-QUALITY: if the impassable guard sat above the rally branch (the cycle-10 bug), this
    // would be [] — the SetRallyPoint proves the guard now gates only the plain-move fallthrough.
  });

  it('factory selected + right-click CLEAR ground => SetRallyPoint (unchanged happy path)', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1, cellX: 2, cellY: 2 })],
      typeNames: { 1: 'NAWEAP' },
      buildings: { NAWEAP: { factoryKind: 'vehicle' } },
    });
    input.selected.add(1);
    setPick(undefined);
    rc(input, 5 * 32, 5 * 32);
    const orders = input.takePendingOrders();
    expect(orders).toHaveLength(1);
    expect(orders[0]!.kind).toBe(OrderKind.SetRallyPoint);
  });

  it('plain UNIT selected + right-click IMPASSABLE => still zero orders (move stays suppressed)', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1 })],
      typeNames: { 1: 'HTNK' },
      units: { HTNK: { primaryWeapon: '105mm' } },
      impassable: new Set(['5,5']),
    });
    input.selected.add(1);
    setPick(undefined);
    rc(input, 5 * 32, 5 * 32);
    expect(input.takePendingOrders()).toEqual([]);
    // MUTATION-QUALITY: guards against "rally fix leaks moves onto impassable" — a plain unit must
    // still be suppressed, so the guard did not simply get deleted.
  });

  it('MIXED band (factory + tank) on IMPASSABLE => rally emits, tank move suppressed', () => {
    const { input, setPick } = makeFeatureController({
      entities: [ent(1, { typeId: 1, cellX: 2, cellY: 2 }), ent(2, { typeId: 2 })],
      typeNames: { 1: 'NAWEAP', 2: 'HTNK' },
      buildings: { NAWEAP: { factoryKind: 'vehicle' } },
      units: { HTNK: { primaryWeapon: '105mm' } },
      impassable: new Set(['5,5']),
    });
    input.selected.add(1);
    input.selected.add(2);
    setPick(undefined);
    rc(input, 5 * 32, 5 * 32);
    const orders = input.takePendingOrders();
    expect(orders).toHaveLength(1);
    expect(orders[0]!.kind).toBe(OrderKind.SetRallyPoint);
    expect(orders.some((o) => o.kind === OrderKind.MoveEntity)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// cycle-11 FIX 2: a SELECTED building must never receive a move / attack-move /
// scatter order (retail: silent no-op). Previously the order-emission loops
// iterated `selected` with no building filter, emitting MoveEntity/AttackMove
// on the building; the sim rejected them and the reject rendered as a spurious
// 'Cannot move there' feed row. Buildings stay SELECTABLE; they just get no order.
// ---------------------------------------------------------------------------
describe('cycle-11 FIX 2: selected building emits no move/attack/scatter order', () => {
  const rc = (input: InputController, x: number, y: number): void =>
    (input as unknown as { onRightClick(px: number, py: number): void }).onRightClick(x, y);
  const attackMove = (input: InputController, x: number, y: number): void =>
    (input as unknown as { issueAttackMove(px: number, py: number): void }).issueAttackMove(x, y);
  const scatter = (input: InputController): void =>
    (input as unknown as { scatterSelection(): void }).scatterSelection();

  // A plain (non-factory) building: getBuildingDef returns a def, so isBuildingEntity is true.
  const buildingCtrl = (extra: Partial<Parameters<typeof makeFeatureController>[0]> = {}) =>
    makeFeatureController({
      entities: [ent(1, { typeId: 1, cellX: 8, cellY: 8, posX: 8 * 32, posY: 8 * 32 })],
      typeNames: { 1: 'NAPOWR' },
      buildings: { NAPOWR: {} }, // no factoryKind -> not a factory, just a building
      ...extra,
    });

  it('right-click CLEAR ground with a building selected => zero orders (no MoveEntity)', () => {
    const { input, setPick } = buildingCtrl();
    input.selected.add(1);
    setPick(undefined);
    rc(input, 20 * 32, 20 * 32); // clear ground, would have emitted MoveEntity pre-fix
    expect(input.takePendingOrders()).toEqual([]);
  });

  it('attack-move (A + click ground) with a building selected => zero orders (no AttackMove)', () => {
    const { input, setPick } = buildingCtrl();
    input.selected.add(1);
    setPick(undefined);
    attackMove(input, 20 * 32, 20 * 32);
    expect(input.takePendingOrders()).toEqual([]);
  });

  it('scatter (X) with a building selected => zero orders (no MoveEntity)', () => {
    const { input } = buildingCtrl();
    input.selected.add(1);
    scatter(input);
    expect(input.takePendingOrders()).toEqual([]);
  });

  it('MIXED selection: the tank still gets its order; the building gets none', () => {
    const { input, setPick } = makeFeatureController({
      entities: [
        ent(1, { typeId: 1, cellX: 8, cellY: 8, posX: 8 * 32, posY: 8 * 32 }),
        ent(2, { typeId: 2, cellX: 9, cellY: 9, posX: 9 * 32, posY: 9 * 32 }),
      ],
      typeNames: { 1: 'NAPOWR', 2: 'HTNK' },
      buildings: { NAPOWR: {} },
      units: { HTNK: { primaryWeapon: '105mm' } },
    });
    input.selected.add(1); // building
    input.selected.add(2); // tank

    // right-click move: exactly one MoveEntity, and it is the tank's.
    setPick(undefined);
    rc(input, 20 * 32, 20 * 32);
    const moveOrders = input.takePendingOrders();
    expect(moveOrders).toHaveLength(1);
    expect((moveOrders[0] as { kind: OrderKind; entityId: number }).kind).toBe(OrderKind.MoveEntity);
    expect((moveOrders[0] as { entityId: number }).entityId).toBe(2);

    // attack-move: exactly one AttackMove, the tank's.
    attackMove(input, 20 * 32, 20 * 32);
    const amOrders = input.takePendingOrders();
    expect(amOrders).toHaveLength(1);
    expect((amOrders[0] as { kind: OrderKind; entityId: number }).kind).toBe(OrderKind.AttackMove);
    expect((amOrders[0] as { entityId: number }).entityId).toBe(2);
    // Round-4 c8 P2 (c7-disease): pin the DESTINATION, not just the kind — AttackMove carries
    // CELL coordinates (orders.ts); a corrupted destination (e.g. 0,0) must go RED here.
    expect((amOrders[0] as { targetX: number }).targetX).toBe(Math.floor((20 * 32) / 32));
    expect((amOrders[0] as { targetY: number }).targetY).toBe(Math.floor((20 * 32) / 32));

    // scatter: exactly one MoveEntity, the tank's.
    scatter(input);
    const scOrders = input.takePendingOrders();
    expect(scOrders).toHaveLength(1);
    expect((scOrders[0] as { kind: OrderKind; entityId: number }).kind).toBe(OrderKind.MoveEntity);
    expect((scOrders[0] as { entityId: number }).entityId).toBe(2);
  });

  it('buildings remain SELECTABLE (fix filters orders, not selection)', () => {
    const { input, setPick } = buildingCtrl();
    setPick(1); // building under cursor
    (input as unknown as { leftClickSelect(px: number, py: number): void }).leftClickSelect(0, 0);
    expect([...input.selected]).toEqual([1]); // still selected
  });
});

// ---------------------------------------------------------------------------
// cycle-12 FIX 1: a SELECTED building must never emit AttackEntity when the player
// right-clicks (or A+clicks) an ENEMY under a mixed selection. The two enemy-target
// loops previously iterated `selected` with NO building filter, so an unarmed
// building (con yard, power plant) produced an AttackEntity the sim rejects as
// 'unarmed' -> a spurious 'Cannot attack that' feed row. Armed defenses (NALASR)
// are filtered too, for consistency: player force-target of defenses is out-of-slice
// (defenses auto-acquire; no force-fire in v1). Buildings stay SELECTABLE.
// ---------------------------------------------------------------------------
describe('cycle-12 FIX 1: selected building emits no AttackEntity on enemy right-click / A+click', () => {
  const rc = (input: InputController, x: number, y: number): void =>
    (input as unknown as { onRightClick(px: number, py: number): void }).onRightClick(x, y);
  const attackMove = (input: InputController, x: number, y: number): void =>
    (input as unknown as { issueAttackMove(px: number, py: number): void }).issueAttackMove(x, y);

  // Mixed selection: an UNARMED building (NAPOWR) + a tank, with an ENEMY under the cursor.
  const mixedCtrl = (extraBuildings: Record<string, BuildingDefStub> = {}) =>
    makeFeatureController({
      entities: [
        ent(1, { typeId: 1, cellX: 8, cellY: 8, posX: 8 * 32, posY: 8 * 32 }), // own building
        ent(2, { typeId: 2, cellX: 9, cellY: 9, posX: 9 * 32, posY: 9 * 32 }), // own tank
        ent(5, { typeId: 5, owner: 1, cellX: 20, cellY: 20 }), // enemy
      ],
      typeNames: { 1: 'NAPOWR', 2: 'HTNK', 5: 'HTNK' },
      buildings: { NAPOWR: {}, ...extraBuildings },
      units: { HTNK: { primaryWeapon: '105mm' } },
    });

  it('right-click ENEMY with a building+tank selected => only the tank AttackEntity', () => {
    const { input, setPick } = mixedCtrl();
    input.selected.add(1); // building
    input.selected.add(2); // tank
    setPick(5); // enemy under cursor
    rc(input, 20 * 32, 20 * 32);
    const orders = input.takePendingOrders();
    expect(orders).toHaveLength(1);
    expect((orders[0] as { kind: OrderKind; entityId: number }).kind).toBe(OrderKind.AttackEntity);
    expect((orders[0] as { entityId: number }).entityId).toBe(2);
  });

  it('A+click ENEMY with a building+tank selected => only the tank AttackEntity', () => {
    const { input, setPick } = mixedCtrl();
    input.selected.add(1);
    input.selected.add(2);
    setPick(5);
    attackMove(input, 20 * 32, 20 * 32);
    const orders = input.takePendingOrders();
    expect(orders).toHaveLength(1);
    expect((orders[0] as { kind: OrderKind; entityId: number }).kind).toBe(OrderKind.AttackEntity);
    expect((orders[0] as { entityId: number }).entityId).toBe(2);
  });

  // Documented decision: an ARMED defense (NALASR) is ALSO filtered — even though the sim would
  // accept an attackEntity FROM it, player force-target of a selected defense is out-of-slice.
  it('ARMED defense (NALASR) + tank right-click ENEMY => only the tank AttackEntity (documented)', () => {
    const { input, setPick } = makeFeatureController({
      entities: [
        ent(1, { typeId: 1, cellX: 8, cellY: 8, posX: 8 * 32, posY: 8 * 32 }), // own defense
        ent(2, { typeId: 2, cellX: 9, cellY: 9, posX: 9 * 32, posY: 9 * 32 }), // own tank
        ent(5, { typeId: 5, owner: 1, cellX: 20, cellY: 20 }), // enemy
      ],
      typeNames: { 1: 'NALASR', 2: 'HTNK', 5: 'HTNK' },
      buildings: { NALASR: {} }, // getBuildingDef -> def, so isBuildingEntity is true regardless of weapon
      units: { HTNK: { primaryWeapon: '105mm' } },
    });
    input.selected.add(1);
    input.selected.add(2);
    setPick(5);
    rc(input, 20 * 32, 20 * 32);
    const orders = input.takePendingOrders();
    expect(orders).toHaveLength(1);
    expect((orders[0] as { entityId: number }).entityId).toBe(2);
  });

  // Mutation guard: a building-ONLY selection right-clicking an enemy emits ZERO orders (the
  // pre-fix code emitted one AttackEntity for the building). If the filter is removed, this fails.
  it('MUTATION GUARD: building-only selection right-click ENEMY => zero orders', () => {
    const { input, setPick } = mixedCtrl();
    input.selected.add(1); // building ONLY
    setPick(5);
    rc(input, 20 * 32, 20 * 32);
    expect(input.takePendingOrders()).toEqual([]);
    // Same for A+click.
    attackMove(input, 20 * 32, 20 * 32);
    expect(input.takePendingOrders()).toEqual([]);
  });
});

// cycle-20 FIX 3: the KEYMAP row for the sidebar-tab hotkeys must name all FOUR tabs and flag the
// Infantry tab as click-only. Q/W/R hotkey-switch Build/Defense/Units; the Infantry tab has no
// hotkey (E is taken by select-same-type) and is reachable only by clicking. The prior row omitted
// Infantry entirely, so the help overlay under-documented the sidebar. Pin the corrected copy.
describe('KEYMAP sidebar-tab row (cycle-20 FIX 3)', () => {
  it('names all four tabs and marks Infantry as click-only', () => {
    const row = KEYMAP.find(([keys]) => keys === 'Q / W / R');
    expect(row).toBeDefined();
    expect(row![1]).toBe('sidebar tabs: Build / Defense / Units (Infantry tab: click)');
  });
});

// ---------------------------------------------------------------------------
// Round-4 c13 P1: PORTABLE locks for the c4/c6/c7 fixes. Their only guards
// lived in fullFlow.repro.test.ts behind describe.skipIf(!RA2_DIR), so the
// default gate (no game install) could not see those fixes being reverted —
// mutation survivors in the fast gate. These synthetic-world versions run
// everywhere.
// ---------------------------------------------------------------------------

describe('round-4 portable locks: unarmed walk / armed cursor / Space death filter', () => {
  const CELL = 256;
  function armedWorldController(): { input: InputController; centered: Array<[number, number]> } {
    const mk = (id: number, owner: number, typeId: number, cx: number, cy: number): FakeEntity => ({
      id, owner, state: 0, typeId, posX: cx * CELL + 128, posY: cy * CELL + 128, cellX: cx, cellY: cy,
    });
    const store = new Map<number, FakeEntity>([
      [1, mk(1, 0, 1, 5, 5)], // SMCV — unarmed
      [2, mk(2, 0, 2, 6, 5)], // HTNK — armed
      [9, mk(9, 1, 2, 12, 12)], // hostile
    ]);
    const world = {
      entities: { get: (id: number) => store.get(id), *valuesInOrder() { yield* store.values(); } },
      events: [] as unknown[],
      rules: {
        buildings: new Map(),
        units: new Map([
          ['SMCV', { typeName: 'SMCV', primaryWeapon: '', secondaryWeapon: '' }],
          ['HTNK', { typeName: 'HTNK', primaryWeapon: '120MM', secondaryWeapon: '' }],
        ]),
      },
      types: { nameOf: (id: number) => (id === 1 ? 'SMCV' : id === 2 ? 'HTNK' : undefined) },
      width: 64, height: 64,
      game: { global: { oreByCell: new Uint16Array(64 * 64) } },
      isPassable: () => true,
    } as unknown as World;
    const centered: Array<[number, number]> = [];
    const renderer = {
      pickEntity: () => 9, // the hostile is always under the cursor
      pickCell: () => ({ x: 12, y: 12 }),
      panBy: (dx: number, dy: number) => ({ dx, dy }),
      centerOnCell: (cx: number, cy: number) => { centered.push([cx, cy]); },
    } as unknown as Renderer;
    const canvas = {
      addEventListener: () => {},
      getBoundingClientRect: () => ({ left: 0, top: 0 }),
      clientWidth: 800, clientHeight: 600,
    } as unknown as HTMLCanvasElement;
    (globalThis as { window?: unknown }).window = { addEventListener: () => {} };
    return { input: new InputController(world, renderer, canvas), centered };
  }

  it('c7 lock: unarmed right-click AND A+click walk in LEPTONS to the hostile cell, never (0,0)', () => {
    const { input } = armedWorldController();
    input.selected.add(1);
    (input as unknown as { onMouseMove(e: unknown): void }).onMouseMove({ clientX: 100, clientY: 100 });
    (input as unknown as { onMouseDown(e: unknown): void }).onMouseDown({ button: 2, clientX: 100, clientY: 100 });
    const rc = input.takePendingOrders() as Array<{ kind: OrderKind; targetX?: number; targetY?: number }>;
    expect(rc.map((o) => o.kind)).toEqual([OrderKind.MoveEntity]);
    expect(rc[0]!.targetX).toBe(12 * CELL + 128);
    expect(rc[0]!.targetY).toBe(12 * CELL + 128);
    (input as unknown as { issueAttackMove(px: number, py: number): void }).issueAttackMove(100, 100);
    const am = input.takePendingOrders() as Array<{ kind: OrderKind; targetX?: number; targetY?: number }>;
    expect(am.map((o) => o.kind)).toEqual([OrderKind.MoveEntity]);
    expect(am[0]!.targetX).toBe(12 * CELL + 128);
    expect(am[0]!.targetY).toBe(12 * CELL + 128);
  });

  it('c6 lock: the attack cursor requires an ARMED unit in the selection', () => {
    const { input } = armedWorldController();
    (input as unknown as { onMouseMove(e: unknown): void }).onMouseMove({ clientX: 100, clientY: 100 });
    input.selected.add(1); // unarmed only
    expect(input.cursorMode()).not.toBe('attack');
    input.selected.add(2); // armed joins
    expect(input.cursorMode()).toBe('attack');
  });

  it('c2-P1 lock: Space skips another player p<N>-scoped located event (no enemy-base leak)', () => {
    const { input, centered } = armedWorldController();
    const w = (input as unknown as { world: { events: unknown[] } }).world;
    // The enemy's scoped construction stream is the newest located event on the board.
    w.events.push({ tick: 4, kind: 'ConstructionComplete', detail: 'p1 NACNST@40,40' });
    input.scanEventLocation();
    input.jumpToLastEvent();
    expect(centered, 'enemy p1-scoped event must not steer the jump').toHaveLength(0);
    // Your OWN scoped event still steers it.
    w.events.push({ tick: 5, kind: 'ConstructionComplete', detail: 'p0 NAPOWR@7,8' });
    input.scanEventLocation();
    input.jumpToLastEvent();
    expect(centered).toEqual([[7, 8]]);
  });

  it('c4 lock: Space ignores an UNSCOPED enemy death but jumps to an own-building death', () => {
    const { input, centered } = armedWorldController();
    input.scanEventLocation(); // registers ever-local ids (1, 2)
    const w = (input as unknown as { world: { events: unknown[] } }).world;
    w.events.push({ tick: 5, kind: 'BuildingDestroyed', detail: 'GAPOWR#999@40,40 by #1' });
    input.scanEventLocation();
    input.jumpToLastEvent();
    expect(centered, 'enemy death must not steer the jump').toHaveLength(0);
    w.events.push({ tick: 6, kind: 'BuildingDestroyed', detail: 'NACNST#1@6,6 by #9' });
    input.scanEventLocation();
    input.jumpToLastEvent();
    expect(centered).toEqual([[6, 6]]);
  });
});
