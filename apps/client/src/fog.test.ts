// Client fog bridge tests: the FogView version must reflect fog CONTENT (a cheap FNV
// signature of the local player's explored+visible words), NOT the raw world.tick — so the
// renderer stops re-uploading the shroud DataTexture ~15x/s on a static scene (the idle-upload
// bug). A single flipped fog bit must still bump the version so a real reveal repaints.

import { describe, expect, it } from 'vitest';
import { createWorld, Terrain, type World } from '@vanguard/sim';
import { EXPLORED_ALPHA, FogCellState, shouldDrawEntity } from '@vanguard/render';
import { clientFogView, fogSignature, fnv1aWords } from './fog.js';
import { coerceFogMode } from './menuParams.js';

/** A flat all-Clear map of the given size. */
function flatWorld(w: number, h: number, players = 2): World {
  return createWorld({
    map: { width: w, height: h, cells: new Uint8Array(w * h).fill(Terrain.Clear) },
    seed: 1,
    playerCount: players,
  });
}

/** Raw fog grids for a player (the hashed Uint32 words the bridge signs). */
function fogOf(world: World, player: number) {
  return world.game.players[player]!.fog;
}

describe('fnv1aWords / fogSignature', () => {
  it('is stable for identical inputs and changes when a single word flips', () => {
    const a = new Uint32Array([1, 2, 3, 4]);
    const b = new Uint32Array([1, 2, 3, 4]);
    expect(fnv1aWords(a)).toBe(fnv1aWords(b));
    b[2] = 0x99;
    expect(fnv1aWords(a)).not.toBe(fnv1aWords(b));
  });

  it('changes when even one BIT of one word flips (mutation-sensitive)', () => {
    const base = new Uint32Array([0, 0, 0]);
    const s0 = fnv1aWords(base);
    const one = new Uint32Array([0, 0b1000, 0]); // flip a single interior bit
    expect(fnv1aWords(one)).not.toBe(s0);
  });

  it('fogSignature is sensitive to WHICH grid changed (explored vs visible not aliased)', () => {
    const A = new Uint32Array([5, 6]);
    const B = new Uint32Array([7, 8]);
    // Swapping the two grids' contents must NOT hash the same (the chaining is ordered).
    expect(fogSignature(A, B)).not.toBe(fogSignature(B, A));
  });

  it('folds length so a resize cannot alias (all-zero grids of different sizes differ)', () => {
    const short = new Uint32Array(2);
    const long = new Uint32Array(3);
    expect(fogSignature(short, short)).not.toBe(fogSignature(long, long));
  });
});

describe('clientFogView version (idle-upload fix)', () => {
  it('is STABLE across many ticks when the fog grids are byte-identical', () => {
    const world = flatWorld(8, 8);
    const view = clientFogView(world, 0, 'full');
    const v0 = view.version!;
    // Advance the tick WITHOUT changing fog — exactly the static-scene / spectate case that
    // used to re-upload every tick because version === world.tick.
    for (let t = 1; t <= 30; t++) {
      world.tick = t;
      expect(view.version).toBe(v0);
    }
  });

  it('bumps the version when a single fog bit flips, then holds again', () => {
    const world = flatWorld(8, 8);
    const view = clientFogView(world, 0, 'full');
    const v0 = view.version!;

    // Flip one explored bit for the LOCAL player (a reveal) on a new tick.
    world.tick = 1;
    fogOf(world, 0).explored[0]! |= 0b1;
    const v1 = view.version!;
    expect(v1).toBeGreaterThan(v0);

    // Static again for several ticks -> version holds at v1 (no re-upload).
    for (let t = 2; t <= 6; t++) {
      world.tick = t;
      expect(view.version).toBe(v1);
    }

    // Flip a VISIBLE bit -> NO bump (cycle-20 P2: the shroud texture is invariant to the
    // visible grid because EXPLORED_ALPHA is 0, so visible-only churn must not re-upload).
    world.tick = 7;
    fogOf(world, 0).visible[1]! |= 0b100;
    expect(view.version).toBe(v1);
  });

  it('c20 P2 lock: visible-only churn (units moving in explored ground) never re-uploads', () => {
    const world = flatWorld(8, 8);
    const view = clientFogView(world, 0, 'shroud');
    // Whole map explored once (the steady state of active play).
    fogOf(world, 0).explored.fill(0xffffffff);
    world.tick = 1;
    const v1 = view.version!;
    // Sight moves around inside explored ground every tick — the common per-tick case.
    for (let t = 2; t <= 10; t++) {
      world.tick = t;
      const vis = fogOf(world, 0).visible;
      vis.fill(0);
      vis[t % vis.length]! = 0xdeadbeef >>> (t % 8);
      expect(view.version, 'visible-only change must not dirty the shroud texture').toBe(v1);
    }
    // A genuine reveal still bumps.
    world.tick = 11;
    fogOf(world, 0).explored[0]! = 0xfffffffe;
    expect(view.version).toBeGreaterThan(v1);
  });

  it('c20 P2 guard: explored-only keying is valid ONLY while EXPLORED_ALPHA is 0', () => {
    // shroudSignature ignores the visible grid because Explored and Visible cells collapse to
    // the same shroud texel (alpha 0). If explored ground ever renders dim again, the texture
    // becomes visible-dependent and clientFogView must go back to signing both grids.
    expect(EXPLORED_ALPHA).toBe(0);
  });

  it('recomputes the signature at most once per tick (repeat reads within a tick are cheap+equal)', () => {
    const world = flatWorld(6, 6);
    const view = clientFogView(world, 0, 'full');
    world.tick = 5;
    const first = view.version!;
    // Mutate fog WITHIN the same tick: the cache is keyed on the tick, so the change is only
    // observed on the NEXT distinct tick — repeated same-tick reads stay equal.
    fogOf(world, 0).explored[0]! |= 0xff;
    expect(view.version).toBe(first);
    // On a new tick the change is picked up.
    world.tick = 6;
    expect(view.version).toBeGreaterThan(first);
  });

  it('tracks the LOCAL player only: an enemy reveal does not bump the local version', () => {
    const world = flatWorld(8, 8);
    const view = clientFogView(world, 0, 'full'); // local = player 0
    const v0 = view.version!;
    world.tick = 1;
    // Player 1 reveals — must not affect player 0's shroud upload.
    fogOf(world, 1).explored[0]! |= 0xffff;
    expect(view.version).toBe(v0);
    // Player 0 reveal DOES bump.
    world.tick = 2;
    fogOf(world, 0).explored[0]! |= 0b1;
    expect(view.version).toBeGreaterThan(v0);
  });

  it('with fog disabled the version is inert (no signature work, stable across ticks)', () => {
    const world = flatWorld(8, 8);
    const view = clientFogView(world, 0, 'off');
    const v0 = view.version!;
    world.tick = 1;
    fogOf(world, 0).explored[0]! |= 0xffff; // even a reveal cannot move the disabled version
    world.tick = 2;
    expect(view.version).toBe(v0);
  });

  it('still reports the correct per-cell state (full-mode view unchanged from the sim grids)', () => {
    const world = flatWorld(8, 8);
    const view = clientFogView(world, 0, 'full');
    // Nothing revealed yet -> unexplored.
    expect(view.cellState(0, 0)).toBe(FogCellState.Unexplored);
    // Reveal cell (0,0): visible + explored bit 0.
    fogOf(world, 0).explored[0]! |= 0b1;
    fogOf(world, 0).visible[0]! |= 0b1;
    expect(view.cellState(0, 0)).toBe(FogCellState.Visible);
    // Explored-but-not-visible cell reads Explored (full mode: enemies hidden on remembered ground).
    fogOf(world, 0).explored[0]! |= 0b10; // cell (1,0)
    expect(view.cellState(1, 0)).toBe(FogCellState.Explored);
  });
});

// ---------------------------------------------------------------------------
// FOG MODE (shroud vs full vs off): the retail-parity fix. The sim grids are
// identical across modes; only the adapter's cellState mapping (and thus which
// enemies the renderer draws on remembered ground) differs.
// ---------------------------------------------------------------------------

/** Reveal cell (cx,cy) as EXPLORED-but-not-currently-visible for the local player. */
function markExplored(world: World, player: number, cx: number, cy: number): void {
  const idx = cy * world.width + cx;
  fogOf(world, player).explored[idx >> 5]! |= 1 << (idx & 31);
  // (visible left clear — this is remembered ground, not in sight this tick)
}

describe('clientFogView fog mode', () => {
  it('shroud maps an explored-not-visible cell to Visible; full keeps it Explored; off is inert', () => {
    const world = flatWorld(8, 8);
    markExplored(world, 0, 1, 0); // cell (1,0): explored, not visible

    const shroud = clientFogView(world, 0, 'shroud');
    const full = clientFogView(world, 0, 'full');
    const off = clientFogView(world, 0, 'off');

    // SHROUD (retail default): remembered ground reads Visible so terrain is bright + enemies draw.
    expect(shroud.cellState(1, 0)).toBe(FogCellState.Visible);
    expect(shroud.enabled).toBe(true);
    // FULL (opt-in): the SAME cell reads Explored (enemies hidden until re-sighted).
    expect(full.cellState(1, 0)).toBe(FogCellState.Explored);
    expect(full.enabled).toBe(true);
    // OFF: enabled false (renderer reveals all regardless of cellState).
    expect(off.enabled).toBe(false);

    // Truly unexplored ground is Unexplored (shroud) in every enabled mode.
    expect(shroud.cellState(5, 5)).toBe(FogCellState.Unexplored);
    expect(full.cellState(5, 5)).toBe(FogCellState.Unexplored);
  });

  it('ENEMY-DRAW LOCK: by DEFAULT (absent ?fog) an enemy on explored ground DRAWS', () => {
    const world = flatWorld(8, 8);
    markExplored(world, 0, 2, 3); // enemy stands on remembered-but-not-visible ground

    // The default mode comes from the URL contract: absent ?fog -> shroud. If coerceFogMode's
    // default is mutated back to 'full', this view reports Explored and the enemy is HIDDEN -> RED.
    const view = clientFogView(world, 0, coerceFogMode(null));
    expect(view.cellState(2, 3)).toBe(FogCellState.Visible);
    // A non-owned (enemy) entity on that cell must be drawn by default (isLocalOwned=false).
    expect(shouldDrawEntity(view, false, 2, 3)).toBe(true);

    // Contrast: opting into full fog hides that same enemy until it is re-sighted.
    const fullView = clientFogView(world, 0, 'full');
    expect(shouldDrawEntity(fullView, false, 2, 3)).toBe(false);
  });
});
