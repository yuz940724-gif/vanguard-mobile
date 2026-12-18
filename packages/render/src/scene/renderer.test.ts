// Pure-helper tests for the renderer's HiDPI + zoom math (no WebGL context).

import * as THREE from 'three';
import { describe, it, expect } from 'vitest';
import {
  backingStoreSize,
  clampZoomStep,
  clampCameraToBounds,
  CAMERA_BOUNDS_MARGIN,
  effectivePixelRatio,
  appliedPanDelta,
  viewInsetCameraShift,
  pickEntityAt,
  VOID_CLEAR_COLOR,
  ZOOM_STEP,
  fogDirtySignature,
  type RenderableWorld,
} from './renderer.js';
import { ShroudLayer, FogCellState, NO_FOG, type FogView } from './fog.js';
import type { EntityTypeInfo, EntityView } from './entities.js';
import { leptonToScreen, LEPTONS_PER_CELL } from '../iso/transform.js';

describe('effectivePixelRatio', () => {
  it('passes through a normal DPR', () => {
    expect(effectivePixelRatio(2)).toBe(2);
    expect(effectivePixelRatio(1)).toBe(1);
  });

  it('clamps an extreme DPR to 3 (no runaway backing store)', () => {
    expect(effectivePixelRatio(4)).toBe(3);
  });

  it('falls back to 1 for missing/invalid values', () => {
    expect(effectivePixelRatio(undefined)).toBe(1);
    expect(effectivePixelRatio(0)).toBe(1);
    expect(effectivePixelRatio(NaN)).toBe(1);
    expect(effectivePixelRatio(-2)).toBe(1);
  });
});

describe('backingStoreSize — HiDPI invariant', () => {
  it('backing store = css * dpr on each axis', () => {
    // The core retina invariant the stage requires: a 1280x800 CSS canvas on a
    // 2x display has a 2560x1600 drawing buffer.
    expect(backingStoreSize(1280, 800, 2)).toEqual({ width: 2560, height: 1600 });
    expect(backingStoreSize(1280, 800, 1)).toEqual({ width: 1280, height: 800 });
  });

  it('rounds fractional DPR', () => {
    expect(backingStoreSize(100, 100, 1.5)).toEqual({ width: 150, height: 150 });
    expect(backingStoreSize(101, 101, 1.5)).toEqual({ width: 152, height: 152 }); // round(151.5)
  });
});

describe('clampZoomStep — wheel zoom notches', () => {
  it('snaps to 0.25 increments', () => {
    expect(ZOOM_STEP).toBe(0.25);
    expect(clampZoomStep(1.13)).toBe(1.25); // rounds to nearest quarter
    expect(clampZoomStep(1.0)).toBe(1.0);
  });

  it('clamps to [0.5, 3]', () => {
    expect(clampZoomStep(0.1)).toBe(0.5);
    expect(clampZoomStep(5)).toBe(3);
    expect(clampZoomStep(0.5)).toBe(0.5);
    expect(clampZoomStep(3)).toBe(3);
  });

  it('a full range of quarter steps stays within bounds', () => {
    let z = 1;
    for (let i = 0; i < 20; i++) z = clampZoomStep(z + 0.25);
    expect(z).toBe(3);
    for (let i = 0; i < 20; i++) z = clampZoomStep(z - 0.25);
    expect(z).toBe(0.5);
  });
});

describe('clampCameraToBounds — camera stays over the map diamond', () => {
  // A 10x10 cell map, margin 0: the iso-diamond bbox in SCREEN space (+Y down) is
  //   sx in [-(H-1)*30, (W-1)*30] = [-270, 270]
  //   sy in [0, (W-1+H-1)*15] = [0, 270].
  it('passes a center already inside the diamond through unchanged', () => {
    expect(clampCameraToBounds(10, 10, 100, 100, 0)).toEqual({ sx: 100, sy: 100 });
  });

  it('clamps a center that strays off each edge back to the bbox', () => {
    expect(clampCameraToBounds(10, 10, 9999, 9999, 0)).toEqual({ sx: 270, sy: 270 });
    expect(clampCameraToBounds(10, 10, -9999, -9999, 0)).toEqual({ sx: -270, sy: 0 });
  });

  it('expands the bbox by the margin so the map edge can sit inside the viewport', () => {
    const m = 240;
    // With margin, x may reach 270+m; without it (margin 0) it would clamp to 270.
    expect(clampCameraToBounds(10, 10, 270 + m, 0, m).sx).toBe(270 + m);
    expect(clampCameraToBounds(10, 10, 270 + m + 1, 0, m).sx).toBe(270 + m);
  });

  it('defaults to CAMERA_BOUNDS_MARGIN when margin is omitted', () => {
    expect(clampCameraToBounds(10, 10, 1e6, 0).sx).toBe(270 + CAMERA_BOUNDS_MARGIN);
  });

  it('collapses an axis to its center when the map is a single cell', () => {
    // 1x1 map, margin 0: sx range [0,0], sy range [0,0] -> everything clamps to 0.
    expect(clampCameraToBounds(1, 1, 500, 500, 0)).toEqual({ sx: 0, sy: 0 });
  });
});

describe('VOID_CLEAR_COLOR — void frame matches the shroud (no pale perimeter rim)', () => {
  it('is PURE BLACK (0x000000)', () => {
    // The void/clear colour (setClearColor + scene.background) must be pure black, NOT the
    // old near-black 0x0a0a0c: any lighter colour drew a faint pale rim where the map-edge
    // shroud (pure black) met the off-diamond void.
    expect(VOID_CLEAR_COLOR).toBe(0x000000);
  });

  it('equals the shroud overlay colour EXACTLY (the invariant the fix pins)', () => {
    // If either the void or the shroud drifts off pure black the perimeter seam reappears.
    // Asserting equality (not just each ===0) kills a mutant that tints only one of them.
    expect(VOID_CLEAR_COLOR).toBe(ShroudLayer.SHROUD_COLOR);
  });
});

describe('appliedPanDelta — the pan the bounds clamp actually keeps (anchor-freeze source)', () => {
  // 10x10 map, margin 0 -> screen bbox sx in [-270,270], sy in [0,270]; camera world
  // Y is -screenY, so worldY in [-270, 0].
  const M = 0;

  it('applies the FULL requested delta in the map interior (no clamping)', () => {
    // At the origin (well inside bounds) a small pan is unclamped: applied === requested.
    expect(appliedPanDelta(20, 12, 0, -100, 1, 10, 10, M)).toEqual({ dx: 20, dy: 12 });
  });

  it('scales screen px by zoom for the world move, then back — identity in the interior', () => {
    // At zoom 2 the world move is half the screen px, but scaling back yields the same
    // applied screen delta interior. Pins the zoom round-trip (kills a mutant dropping *zoom).
    expect(appliedPanDelta(30, -10, 0, -100, 2, 10, 10, M)).toEqual({ dx: 30, dy: -10 });
  });

  it('ABSORBS the pan past the +X edge: applied is only the remaining slack', () => {
    // Camera at worldX 260 (screen bbox max 270). A +40px request would push to 300 -> clamped
    // to 270. Only +10px world is realized, so applied.dx === 10 (NOT the requested 40).
    const r = appliedPanDelta(40, 0, 260, -100, 1, 10, 10, M);
    expect(r.dx).toBe(10);
    expect(r.dy).toBe(0);
  });

  it('returns ZERO applied delta when the camera is already pinned against the edge', () => {
    // Already at worldX 270 (the max); any further +X pan is fully absorbed -> applied 0.
    expect(appliedPanDelta(50, 0, 270, -100, 1, 10, 10, M).dx).toBe(0);
  });

  it('absorbs the Y axis independently (screen +Y down maps to world -Y)', () => {
    // Camera worldY -260 (near the bottom bound, screen sy 260; syMax 270). A +20px screen pan
    // moves the camera DOWN (worldY -280, screen sy 280) -> clamped to sy 270 (worldY -270). Only
    // 10px of world move is realized, so applied.dy === 10 (NOT the requested 20).
    expect(appliedPanDelta(0, 20, 0, -260, 1, 10, 10, M).dy).toBe(10);
  });
});

describe('viewInsetCameraShift — centerOnCell lands the cell at the VISIBLE sub-rect center', () => {
  // Model centerOnCell + cellToClient EXACTLY as renderer.ts does (no WebGL): an ortho pixel
  // camera at (camX, camY) with frustum half-extents viewW/2/zoom. centerOnCell sets the camera
  // to the cell's world screen point then adds viewInsetCameraShift; cellToClient projects a
  // world screen point back to canvas px. We assert the cell then projects to the visible center.
  const viewW = 1280;
  const viewH = 800;

  /** cellToClient for a world screen point (sx, sy) at camera (camX camWorldY) + zoom. Mirrors renderer.ts. */
  function cellToClient(sx: number, sy: number, camX: number, camWorldY: number, zoom: number): { px: number; py: number } {
    // World point of the cell (+Y up): (sx, -sy). Ortho NDC = (world - cam) / halfExtent.
    const halfW = viewW / 2 / zoom;
    const halfH = viewH / 2 / zoom;
    const ndcX = (sx - camX) / halfW;
    const ndcY = (-sy - camWorldY) / halfH;
    return { px: ((ndcX + 1) / 2) * viewW, py: ((1 - ndcY) / 2) * viewH };
  }

  /** Full centerOnCell result: camera world position after setting to the cell + inset shift. */
  function centeredCamera(
    cx: number, cy: number, zoom: number,
    top: number, right: number, bottom: number, left: number,
  ): { camX: number; camWorldY: number; sx: number; sy: number } {
    const sx = (cx - cy) * 30;
    const sy = (cx + cy) * 15;
    const shift = viewInsetCameraShift(top, right, bottom, left, zoom);
    return { camX: sx + shift.dx, camWorldY: -sy + shift.dy, sx, sy };
  }

  it('a NONZERO inset lands the cell at the visible-rect center (~1px)', () => {
    const top = 40, right = 208, bottom = 0, left = 0, zoom = 1;
    const c = centeredCamera(7, 3, zoom, top, right, bottom, left);
    const proj = cellToClient(c.sx, c.sy, c.camX, c.camWorldY, zoom);
    // Visible center: canvasW/2 - right/2 + left/2, canvasH/2 + top/2 - bottom/2.
    expect(proj.px).toBeCloseTo(viewW / 2 - right / 2 + left / 2, 1);
    expect(proj.py).toBeCloseTo(viewH / 2 + top / 2 - bottom / 2, 1);
  });

  it('holds at a non-unit zoom (px offset is inset-px, independent of zoom)', () => {
    const top = 40, right = 208, bottom = 0, left = 0, zoom = 2;
    const c = centeredCamera(4, 9, zoom, top, right, bottom, left);
    const proj = cellToClient(c.sx, c.sy, c.camX, c.camWorldY, zoom);
    // The on-screen px offset must be the SAME inset px at any zoom (the /zoom in the world
    // shift cancels the *zoom in projection) — this is why the visible center is zoom-stable.
    expect(proj.px).toBeCloseTo(viewW / 2 - right / 2 + left / 2, 1);
    expect(proj.py).toBeCloseTo(viewH / 2 + top / 2 - bottom / 2, 1);
  });

  it('ZERO inset keeps the cell at the FULL-canvas center (bit-identical to no shift)', () => {
    // MUTATION guard: reverting the shift (or a wrong-signed shift) breaks the nonzero cases
    // above; a zero inset must be a pure no-op landing at the exact canvas center.
    const c = centeredCamera(5, 5, 1, 0, 0, 0, 0);
    const shift = viewInsetCameraShift(0, 0, 0, 0, 1);
    expect(shift).toEqual({ dx: 0, dy: 0 });
    const proj = cellToClient(c.sx, c.sy, c.camX, c.camWorldY, 1);
    expect(proj.px).toBeCloseTo(viewW / 2, 6);
    expect(proj.py).toBeCloseTo(viewH / 2, 6);
  });

  it('a four-sided inset offsets both axes by the net half-inset', () => {
    const top = 30, right = 200, bottom = 10, left = 40, zoom = 1;
    const c = centeredCamera(2, 8, zoom, top, right, bottom, left);
    const proj = cellToClient(c.sx, c.sy, c.camX, c.camWorldY, zoom);
    expect(proj.px).toBeCloseTo(viewW / 2 - right / 2 + left / 2, 1);
    expect(proj.py).toBeCloseTo(viewH / 2 + top / 2 - bottom / 2, 1);
  });
});

describe('fogDirtySignature — shroud re-uploads only when the fog actually changes (P2 perf)', () => {
  function view(over: Partial<FogView>): FogView {
    return {
      width: 8, height: 8, enabled: true,
      cellState: () => FogCellState.Visible,
      ...over,
    };
  }

  it('is STABLE across static frames (same version -> same signature -> no re-upload)', () => {
    // The renderer only calls ShroudLayer.sync (the sole needsUpdate setter) when this signature
    // changes. A steady tick keeps `version` fixed, so the signature is identical frame-to-frame
    // and the shroud texture is NOT re-uploaded. If `version` were dropped from the key this could
    // still be stable, but a CHANGED version (next test) must flip it — the two together pin the key.
    const a = fogDirtySignature(view({ version: 7 }));
    const b = fogDirtySignature(view({ version: 7 }));
    expect(a).toBe(b);
  });

  it('CHANGES when the fog version bumps (new grids -> one re-upload)', () => {
    // The client bumps `version` when the fog grids change; the signature must then differ so the
    // shroud re-uploads exactly once for that change. Kills a mutant that ignores `version` (which
    // would make the shroud NEVER refresh after the first frame — stale fog).
    expect(fogDirtySignature(view({ version: 7 }))).not.toBe(fogDirtySignature(view({ version: 8 })));
  });

  it('CHANGES on enabled/dimension changes (resize / fog toggle) and folds a missing version to -1', () => {
    expect(fogDirtySignature(view({ enabled: true, version: 1 })))
      .not.toBe(fogDirtySignature(view({ enabled: false, version: 1 })));
    expect(fogDirtySignature(view({ width: 8, version: 1 })))
      .not.toBe(fogDirtySignature(view({ width: 9, version: 1 })));
    // A view with no version collapses to a stable `-1` (static test views still skip re-upload).
    const noVer = fogDirtySignature(view({}));
    expect(noVer).toBe(fogDirtySignature(view({})));
    expect(noVer.endsWith(':-1')).toBe(true);
  });
});

describe('pickEntityAt — fog-gated picking (no cursor/right-click intel leak)', () => {
  // Type ids: 1 = 'TANK' (a unit), 2 = 'FACT' (a 2x2 building). The pick gate must mirror
  // the entity-layer DRAW gate exactly: own entities always pickable; a non-owned entity
  // pickable only when its cell (any footprint cell for a building) is currently Visible;
  // fog disabled picks everything.
  const UNIT_INFO = { isBuilding: false } as EntityTypeInfo;
  const BLDG_INFO = { isBuilding: true, foundation: { w: 2, h: 2 } } as EntityTypeInfo;
  const typeInfo = (name: string): EntityTypeInfo | undefined =>
    name === 'FACT' ? BLDG_INFO : name === 'TANK' ? UNIT_INFO : undefined;

  function ent(over: Partial<EntityView> & { id: number }): EntityView {
    const cellX = over.cellX ?? 0;
    const cellY = over.cellY ?? 0;
    return {
      typeId: 1,
      owner: 0,
      facing: 0,
      turretFacing: 0,
      hp: 100,
      state: 0,
      cellX,
      cellY,
      // Default a unit's lepton position to its cell center.
      posX: cellX * LEPTONS_PER_CELL + LEPTONS_PER_CELL / 2,
      posY: cellY * LEPTONS_PER_CELL + LEPTONS_PER_CELL / 2,
      ...over,
    };
  }

  function worldOf(...ents: EntityView[]): RenderableWorld {
    return {
      entitiesInOrder: () => ents,
      typeName: (id) => (id === 2 ? 'FACT' : 'TANK'),
    };
  }

  /** Pick at the exact center of a cell (cellHit + world-screen point agree). */
  function pickAtCell(
    world: RenderableWorld,
    cx: number,
    cy: number,
    fog?: FogView,
    localPlayer = 0,
  ): number | undefined {
    const point = leptonToScreen(
      cx * LEPTONS_PER_CELL + LEPTONS_PER_CELL / 2,
      cy * LEPTONS_PER_CELL + LEPTONS_PER_CELL / 2,
    );
    return pickEntityAt(world, { x: cx, y: cy }, point, typeInfo, fog, localPlayer);
  }

  /** A fog view where exactly the listed cells are Visible; the rest are `hidden`. */
  function fogVisibleAt(
    cells: readonly (readonly [number, number])[],
    hidden: FogCellState = FogCellState.Explored,
  ): FogView {
    const set = new Set(cells.map(([x, y]) => `${x},${y}`));
    return {
      width: 20,
      height: 20,
      enabled: true,
      cellState: (x, y) => (set.has(`${x},${y}`) ? FogCellState.Visible : hidden),
    };
  }

  it('picks an enemy unit with no fog (baseline + NO_FOG/default arg)', () => {
    const world = worldOf(ent({ id: 7, owner: 1, cellX: 4, cellY: 4 }));
    expect(pickAtCell(world, 4, 4)).toBe(7); // fog omitted
    expect(pickAtCell(world, 4, 4, NO_FOG)).toBe(7);
  });

  it('returns undefined for an ENEMY unit on a fogged cell (the intel-leak fix)', () => {
    const world = worldOf(ent({ id: 7, owner: 1, cellX: 4, cellY: 4 }));
    // Explored (remembered, not in sight) AND Unexplored both hide the enemy — exactly
    // like the draw gate. Removing the fog gate in pickEntityAt fails BOTH asserts.
    expect(pickAtCell(world, 4, 4, fogVisibleAt([], FogCellState.Explored))).toBeUndefined();
    expect(pickAtCell(world, 4, 4, fogVisibleAt([], FogCellState.Unexplored))).toBeUndefined();
  });

  it('picks the same enemy unit when its cell is currently Visible', () => {
    const world = worldOf(ent({ id: 7, owner: 1, cellX: 4, cellY: 4 }));
    expect(pickAtCell(world, 4, 4, fogVisibleAt([[4, 4]]))).toBe(7);
  });

  it('ALWAYS picks the local player OWN unit, even on an Unexplored cell', () => {
    const world = worldOf(ent({ id: 3, owner: 0, cellX: 4, cellY: 4 }));
    expect(pickAtCell(world, 4, 4, fogVisibleAt([], FogCellState.Unexplored), 0)).toBe(3);
    // ... but the SAME entity is an enemy for localPlayer 1 and must be hidden (kills a
    // mutant that hardcodes ownership instead of comparing to localPlayer).
    expect(pickAtCell(world, 4, 4, fogVisibleAt([], FogCellState.Unexplored), 1)).toBeUndefined();
  });

  it('fog DISABLED (?fog=0) picks everything regardless of cell state', () => {
    const world = worldOf(ent({ id: 7, owner: 1, cellX: 4, cellY: 4 }));
    const off: FogView = {
      width: 20,
      height: 20,
      enabled: false,
      cellState: () => FogCellState.Unexplored,
    };
    expect(pickAtCell(world, 4, 4, off)).toBe(7);
  });

  it('gates an enemy BUILDING on its whole footprint, mirroring the draw gate', () => {
    // 2x2 FACT at (6,6): visible on a NON-ORIGIN footprint cell -> pickable (the sim
    // reveals from every footprint cell; the draw gate shows it, so pick must too).
    const world = worldOf(ent({ id: 9, typeId: 2, owner: 1, cellX: 6, cellY: 6 }));
    expect(pickAtCell(world, 6, 6, fogVisibleAt([[7, 7]]))).toBe(9);
    // No footprint cell visible -> hidden (clicking its cells picks nothing).
    expect(pickAtCell(world, 6, 6, fogVisibleAt([[8, 8]]))).toBeUndefined();
    // Fog gone -> foundation-rect pick still works anywhere on the footprint.
    expect(pickAtCell(world, 7, 7)).toBe(9);
  });

  it('a fogged enemy does not STEAL the pick from a visible one nearby', () => {
    // Fogged id 11 sits at (4,4)'s center (Explored); visible id 12 is in cell (5,4),
    // hugging its west edge so its screen position is still within the pick radius of
    // (4,4)'s center (adjacent cell CENTERS are ~33px apart — outside the 26px radius).
    // The pick point is (4,4)'s center, so id 11 is CLOSER and would win by distance if
    // the gate were missing — the gate must SKIP it entirely (not just null the result)
    // so the visible unit within the radius is returned instead. Without fog the nearer
    // (fogged) unit wins, proving the ordering premise.
    const world = worldOf(
      ent({ id: 11, owner: 1, cellX: 4, cellY: 4 }),
      ent({
        id: 12,
        owner: 1,
        cellX: 5,
        cellY: 4,
        posX: 5 * LEPTONS_PER_CELL + 10, // just inside cell (5,4), ~18px from the point
        posY: 4 * LEPTONS_PER_CELL + LEPTONS_PER_CELL / 2,
      }),
    );
    expect(pickAtCell(world, 4, 4)).toBe(11); // no fog: nearer unit wins
    expect(pickAtCell(world, 4, 4, fogVisibleAt([[5, 4]]))).toBe(12);
  });
});

describe('ShroudLayer — the re-upload cost lives ONLY in sync (gated by fogDirtySignature)', () => {
  it('a static render loop uploads the shroud ONCE, not every frame', () => {
    // Drive the EXACT renderer gating: call shroud.sync only when the signature changes, exactly
    // as renderer.render does. Count needsUpdate transitions on the shroud texture across many
    // static frames. Correct behaviour: one upload for the first (dirty) frame, none after — the
    // regression this pins is a re-upload on every frame (dirty flag keyed incorrectly).
    const shroud = new ShroudLayer();
    const fog: FogView = {
      width: 4, height: 4, enabled: true, version: 3,
      cellState: (x, y) => (x === 0 && y === 0 ? FogCellState.Visible : FogCellState.Unexplored),
    };
    let lastSig = '';
    let uploads = 0;
    // three.js `needsUpdate` is a WRITE-ONLY setter that bumps the texture's `version`; each
    // needsUpdate=true is one GPU re-upload. Track the version delta to COUNT actual uploads
    // (reading `.needsUpdate` back is undefined — the setter has no getter).
    let lastVersion = -1;
    const countFrame = () => {
      const sig = fogDirtySignature(fog);
      if (sig !== lastSig) {
        shroud.sync(fog);
        lastSig = sig;
      }
      const mesh = shroud.group.children[0] as THREE.Mesh | undefined;
      const tex = mesh ? (mesh.material as THREE.MeshBasicMaterial).map : undefined;
      if (tex && tex.version !== lastVersion) {
        uploads++;
        lastVersion = tex.version; // simulate three.js consuming the upload this frame
      }
    };
    for (let frame = 0; frame < 10; frame++) countFrame();
    // Exactly ONE upload across 10 static frames — the first (dirty) frame only. A per-frame
    // re-upload (dirty flag keyed incorrectly / sync called unconditionally) would give 10.
    expect(uploads).toBe(1);
    shroud.dispose();
  });
});
