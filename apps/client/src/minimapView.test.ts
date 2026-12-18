import { describe, expect, it, beforeEach } from 'vitest';
import { MinimapView } from './minimapView.js';
import { LOCAL_PLAYER } from './controls.js';
import { AttackPingQueue } from './attackPing.js';
import { cellToMinimap, minimapLayout } from './minimap.js';

// MinimapView DOM/behavior tests (Stage 3 fog + radar fidelity). The client test env is
// headless node (no jsdom/canvas), so we install a MINIMAL fake DOM: just the canvas +
// 2D-context surface MinimapView actually touches, plus a fake window. This lets us drive
// the class and assert the render-side behaviors that pure helpers can't cover:
//   * the viewport rect is picked from the HUD-INSET screen rect (topbar + sidebar occlusion);
//   * ore depletion/regrowth repaints the terrain tint on the throttle beat;
//   * a dead (offline) radar does NOT navigate the camera on click/drag.

// --- Fake DOM ---------------------------------------------------------------

interface RecCtx {
  fillStyle: string; strokeStyle: string; lineWidth: number;
  fillRects: Array<[number, number, number, number]>;
  arcs: Array<[number, number, number]>;
  createImageData(w: number, h: number): { data: Uint8ClampedArray; width: number; height: number };
  putImageData(): void; drawImage(): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  strokeRect(): void;
  beginPath(): void; arc(x: number, y: number, r: number): void; stroke(): void;
}

function makeCtx(): RecCtx {
  return {
    fillStyle: '', strokeStyle: '', lineWidth: 1,
    fillRects: [],
    arcs: [],
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    putImageData: () => {},
    drawImage: () => {},
    fillRect(x: number, y: number, w: number, h: number) { this.fillRects.push([x, y, w, h]); },
    strokeRect: () => {},
    beginPath: () => {},
    arc(x: number, y: number, r: number) { this.arcs.push([x, y, r]); },
    stroke: () => {},
  };
}

interface FakeCanvas {
  width: number; height: number; className: string; title: string;
  _ctx: RecCtx;
  getContext(): RecCtx;
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
  classList: { add(): void; remove(): void; toggle(): void };
  addEventListener(type: string, fn: (e: unknown) => void): void;
  _handlers: Record<string, Array<(e: unknown) => void>>;
}

function makeCanvas(): FakeCanvas {
  const ctx = makeCtx();
  return {
    width: 0, height: 0, className: '', title: '',
    _ctx: ctx,
    getContext: () => ctx,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 168, height: 120 }),
    classList: { add: () => {}, remove: () => {}, toggle: () => {} },
    _handlers: {},
    addEventListener(type: string, fn: (e: unknown) => void) {
      (this._handlers[type] ??= []).push(fn);
    },
  };
}

// The window fns the class registers (mousemove/mouseup) — captured so we can fire drags.
const winHandlers: Record<string, Array<(e: unknown) => void>> = {};

function installDom(canvases: FakeCanvas[]): void {
  let created = 0;
  (globalThis as Record<string, unknown>).document = {
    createElement: (tag: string) => {
      if (tag === 'canvas') return canvases[created++] ?? makeCanvas();
      return makeCanvas();
    },
  };
  (globalThis as Record<string, unknown>).window = {
    innerWidth: 1200,
    innerHeight: 800,
    addEventListener: (type: string, fn: (e: unknown) => void) => {
      (winHandlers[type] ??= []).push(fn);
    },
  };
}

// --- Fake sim/render collaborators -----------------------------------------

/** A structural fake World exposing only what MinimapView reads. */
function makeWorld(opts: {
  ownsRadar?: boolean; lowPower?: boolean; oreByCell: Uint16Array;
} = { oreByCell: new Uint16Array(0) }): unknown {
  const ownsRadar = opts.ownsRadar ?? true;
  const entities = ownsRadar
    ? [{ owner: LOCAL_PLAYER, state: 0, typeId: 1, posX: 0, posY: 0 }]
    : [];
  return {
    entities: { valuesInOrder: () => entities },
    types: { nameOf: (id: number) => (id === 1 ? 'NARADR' : undefined) },
    rules: { buildings: new Map() },
    game: {
      players: { [LOCAL_PLAYER]: { power: { isLowPower: opts.lowPower ?? false } } },
      global: { oreByCell: opts.oreByCell },
    },
  };
}

/** A renderer whose pickCell records the screen coords it was asked for. */
function makeRenderer(): { renderer: unknown; picks: Array<[number, number]>; centered: Array<[number, number]> } {
  const picks: Array<[number, number]> = [];
  const centered: Array<[number, number]> = [];
  const renderer = {
    pickCell: (px: number, py: number) => { picks.push([px, py]); return { x: 0, y: 0 }; },
    centerOnCell: (cx: number, cy: number) => { centered.push([cx, cy]); },
  };
  return { renderer, picks, centered };
}

const MAP_W = 8, MAP_H = 8;
function makeMap(ore: Uint16Array): unknown {
  return {
    sim: { cells: new Uint8Array(MAP_W * MAP_H) }, // all Clear
    oreByCell: ore,
    width: MAP_W, height: MAP_H,
  };
}

const houseColorFor = (): unknown => ({ light: [200, 40, 40] });

function newView(worldOre: Uint16Array): {
  view: MinimapView; canvases: FakeCanvas[]; picks: Array<[number, number]>; centered: Array<[number, number]>;
} {
  const canvases = [makeCanvas(), makeCanvas(), makeCanvas(), makeCanvas(), makeCanvas()];
  installDom(canvases);
  const { renderer, picks, centered } = makeRenderer();
  const container = { appendChild: () => {} } as unknown as HTMLElement;
  const view = new MinimapView(
    container,
    makeMap(worldOre) as never,
    renderer as never,
    houseColorFor as never,
  );
  return { view, canvases, picks, centered };
}

beforeEach(() => {
  for (const k of Object.keys(winHandlers)) delete winHandlers[k];
});

describe('MinimapView — viewport rect insets the HUD chrome (topbar + sidebar)', () => {
  it('picks the four corners of the visible world, inset by the 40px topbar and 208px sidebar', () => {
    const ore = new Uint16Array(MAP_W * MAP_H);
    const { view, picks } = newView(ore);
    picks.length = 0; // ignore any picks during construction
    view.update(makeWorld({ oreByCell: ore }) as never);
    // window is 1200x800; the visible world rect is [0, 40] .. [1200-208=992, 800].
    // Corner order: (left,top),(right,top),(left,bottom),(right,bottom).
    expect(picks).toContainEqual([0, 40]);
    expect(picks).toContainEqual([992, 40]);
    expect(picks).toContainEqual([0, 800]);
    expect(picks).toContainEqual([992, 800]);
    // Crucially, it must NOT pick the raw window corners (the pre-fix bug): top=0 or right=1200.
    expect(picks).not.toContainEqual([0, 0]);
    expect(picks).not.toContainEqual([1200, 0]);
    expect(picks).not.toContainEqual([1200, 800]);
  });
});

describe('MinimapView — ore depletion/regrowth repaints the terrain tint on the beat', () => {
  it('repaints only the cells whose live ore drifted from the initial snapshot', () => {
    // Start with cell (2,3) full of ore; the terrain buffer is painted for that.
    const initial = new Uint16Array(MAP_W * MAP_H);
    initial[3 * MAP_W + 2] = 40;
    const { view, canvases } = newView(initial);
    // canvases[0]=visible, [1]=terrainBuf, [2]=fogBuf, [3]=compositeBuf, [4]=noiseBuf.
    const terrainCtx = canvases[1]!._ctx;

    // Live ore: (2,3) mined to empty, (5,5) newly grown. Feed as the world's global ore.
    const live = Uint16Array.from(initial);
    live[3 * MAP_W + 2] = 0;   // depleted
    live[5 * MAP_W + 5] = 30;  // regrowth
    terrainCtx.fillRects.length = 0;
    view.update(makeWorld({ oreByCell: live }) as never); // frame 0 = beat

    // Two cells changed -> two terrain fillRect repaints (one per changed cell block).
    expect(terrainCtx.fillRects.length).toBe(2);

    // A second beat with NO further ore change repaints nothing (snapshot now matches live).
    terrainCtx.fillRects.length = 0;
    for (let i = 0; i < 4; i++) view.update(makeWorld({ oreByCell: live }) as never); // advance to next beat
    expect(terrainCtx.fillRects.length).toBe(0);
  });
});

describe('MinimapView — a dead radar does not navigate the camera', () => {
  it('ignores a click while offline (mousedown gate), but recenters once radar is live', () => {
    const ore = new Uint16Array(MAP_W * MAP_H);
    const { view, canvases, centered } = newView(ore);
    const canvas = canvases[0]!;

    // Radar OFFLINE (no NARADR owned).
    view.update(makeWorld({ ownsRadar: false, oreByCell: ore }) as never);
    const down = canvas._handlers['mousedown']?.[0];
    expect(down).toBeTruthy();
    down!({ button: 0, clientX: 40, clientY: 30 });
    expect(centered.length).toBe(0); // dead radar -> no navigation

    // Radar LIVE: the same click now recenters.
    view.update(makeWorld({ ownsRadar: true, oreByCell: ore }) as never);
    down!({ button: 0, clientX: 40, clientY: 30 });
    expect(centered.length).toBe(1);
  });

  it('ignores an in-flight DRAG the instant the radar goes offline (moveTo gate)', () => {
    const ore = new Uint16Array(MAP_W * MAP_H);
    const { view, canvases, centered } = newView(ore);
    const canvas = canvases[0]!;

    // Start LIVE and begin a drag (mousedown latches `dragging`, and recenters once).
    view.update(makeWorld({ ownsRadar: true, oreByCell: ore }) as never);
    const down = canvas._handlers['mousedown']![0]!;
    down({ button: 0, clientX: 40, clientY: 30 });
    expect(centered.length).toBe(1);

    // Radar dies mid-drag; a subsequent window mousemove must NOT navigate (moveTo gate).
    view.update(makeWorld({ ownsRadar: false, oreByCell: ore }) as never);
    const move = winHandlers['mousemove']![0]!;
    move({ clientX: 80, clientY: 60 });
    expect(centered.length).toBe(1); // still 1 — the drag was gated off by radarOffline
  });
});

describe('MinimapView — LOW POWER disables the radar exactly like offline (unpowered = dead)', () => {
  it('ignores a click while unpowered (owns a radar but under low power), then recenters when powered', () => {
    const ore = new Uint16Array(MAP_W * MAP_H);
    const { view, canvases, centered } = newView(ore);
    const canvas = canvases[0]!;

    // Owns NARADR but LOW POWER -> radar 'unpowered' -> non-navigable static.
    view.update(makeWorld({ ownsRadar: true, lowPower: true, oreByCell: ore }) as never);
    const down = canvas._handlers['mousedown']![0]!;
    down({ button: 0, clientX: 40, clientY: 30 });
    expect(centered.length).toBe(0); // low power -> no navigation, just like offline

    // Power restored: the same click now recenters.
    view.update(makeWorld({ ownsRadar: true, lowPower: false, oreByCell: ore }) as never);
    down({ button: 0, clientX: 40, clientY: 30 });
    expect(centered.length).toBe(1);
  });

  it('ignores an in-flight DRAG the instant the radar loses power (moveTo gate)', () => {
    const ore = new Uint16Array(MAP_W * MAP_H);
    const { view, canvases, centered } = newView(ore);
    const canvas = canvases[0]!;

    // Start LIVE + drag (recenters once).
    view.update(makeWorld({ ownsRadar: true, lowPower: false, oreByCell: ore }) as never);
    const down = canvas._handlers['mousedown']![0]!;
    down({ button: 0, clientX: 40, clientY: 30 });
    expect(centered.length).toBe(1);

    // Radar loses power mid-drag; a window mousemove must NOT navigate.
    view.update(makeWorld({ ownsRadar: true, lowPower: true, oreByCell: ore }) as never);
    const move = winHandlers['mousemove']![0]!;
    move({ clientX: 80, clientY: 60 });
    expect(centered.length).toBe(1); // still 1 — low power gated the drag off
  });

  it('draws frozen STATIC (no live composite) under low power — no viewport-rect corner picks', () => {
    const ore = new Uint16Array(MAP_W * MAP_H);
    const { view, picks } = newView(ore);

    // A LIVE radar strokes the viewport rect, which picks the four screen corners.
    view.update(makeWorld({ ownsRadar: true, lowPower: false, oreByCell: ore }) as never);
    expect(picks.length).toBeGreaterThan(0);

    // Under low power the update returns at the static branch BEFORE currentViewportRect, so it
    // makes NO corner picks — the frozen-static (dead) path, not the live composite path.
    picks.length = 0;
    view.update(makeWorld({ ownsRadar: true, lowPower: true, oreByCell: ore }) as never);
    expect(picks.length).toBe(0);

    // And the offline (no-radar) path is likewise static — no picks — confirming the two dead
    // states share the non-navigable static branch.
    picks.length = 0;
    view.update(makeWorld({ ownsRadar: false, oreByCell: ore }) as never);
    expect(picks.length).toBe(0);
  });
});

describe('MinimapView — attack-ping ring sits ON the entity dot (same projection, not +0.5 cell)', () => {
  it('centers the ring at cellToMinimap(cx,cy) — the dot top-left convention, not the cell CENTER', () => {
    const ore = new Uint16Array(MAP_W * MAP_H);
    const { view, canvases } = newView(ore);
    const ctx = canvases[0]!._ctx; // the visible canvas the ping ring strokes onto

    // Queue a LIVE ping at a specific cell and drive one live-radar frame so drawPings runs.
    // cycle-17 P1: the seed must be RELATIVE to the live clock. drawPings() reads
    // performance.now() (ms since PROCESS start), so a `nowMs=0` seed (expiry = absolute 3000ms)
    // silently expired whenever this test ran >3s into the worker's life — passing in an
    // apps/client-only run but intermittently failing the combined render+client suite.
    const queue = new AttackPingQueue();
    const cx = 5, cy = 2;
    queue.push({ x: cx, y: cy }, performance.now()); // TTL window starts NOW — order-independent
    view.setPingQueue(queue);

    ctx.arcs.length = 0;
    view.update(makeWorld({ ownsRadar: true, oreByCell: ore }) as never);

    // drawPings must have stroked exactly one ring, centered on the DOT projection.
    expect(ctx.arcs.length).toBe(1);
    const [ax, ay] = ctx.arcs[0]!;

    // The layout MinimapView computes for an 8x8 map on a 168x120 canvas.
    const layout = minimapLayout(MAP_W, MAP_H, 168, 120);
    const dot = cellToMinimap(cx, cy, layout);
    expect(ax).toBeCloseTo(dot.px, 6);
    expect(ay).toBeCloseTo(dot.py, 6);

    // MUTATION guard: the OLD (buggy) code centered at the cell CENTER (+0.5*scale) — the ring
    // must NOT sit half a cell down-right of the dot.
    expect(ax).not.toBeCloseTo(dot.px + layout.scale * 0.5, 3);
    expect(ay).not.toBeCloseTo(dot.py + layout.scale * 0.5, 3);
  });
});
