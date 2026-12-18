import * as THREE from 'three';
import { describe, it, expect } from 'vitest';
import {
  hpFraction,
  hpBarColor,
  filledCargoPips,
  CARGO_PIP_COUNT,
  makeSpriteQuad,
  infantryFrame,
  turretPivotScreenOffset,
  damagedBuildingFrame,
  buildingBodyFrames,
  bodyUsesHdArt,
  damageDecalPlacements,
  walkTicksPerFrame,
  WALK_TICKS_PER_FRAME,
  WALK_LEPTONS_PER_STRIDE,
  SHADOW_OFFSET_X,
  SHADOW_OFFSET_Y,
  HP_DAMAGED_THRESHOLD,
  HP_HEAVY_THRESHOLD,
  hpBarWidth,
  drawnSpriteTop,
  drawnSpriteCenterX,
  revealSubFrame,
  selectionRingScale,
  HP_BAR_MIN_W,
  HP_BAR_MAX_W,
  HP_BAR_MARGIN,
  EntityLayer,
  type EntityView,
  type EntityAssets,
  type EntityTypeInfo,
  type WorldView,
} from './entities.js';
import { TextureCache } from './textures.js';
import { HALF_TILE_W, cellToScreen, leptonToScreen } from '../iso/transform.js';
import { FogCellState, type FogView } from './fog.js';
import type { SpriteAtlas } from '../assets/types.js';

/** A minimal sequenced infantry atlas fixture (only the fields infantryFrame reads). */
function seqAtlas(frameCount: number, states: Record<string, { start: number; count: number; facingStride: number }>): SpriteAtlas {
  return {
    name: 'test',
    frameCount,
    spriteWidth: 1,
    spriteHeight: 1,
    color: { format: 'rgba', width: 1, height: 1, bytes: new Uint8Array(4) },
    frames: Array.from({ length: frameCount }, () => ({ x: 0, y: 0, w: 1, h: 1, offsetX: 0, offsetY: 0 })),
    sequence: { facings: 8, states },
  };
}

describe('makeSpriteQuad UV orientation', () => {
  it('samples the atlas rect DIRECTLY (flipY=false): top vertices take v0, bottom v1', () => {
    // Same class of bug as the terrain UV fix: with flipY=false the atlas data
    // row 0 (frame top) is at V=0, so emitting 1-v samples the vertical MIRROR
    // of the atlas — frames read other frames' pixels or transparent gutter
    // and every building/unit renders invisible. Pin the exact values.
    const g = makeSpriteQuad(0.25, 0.125, 0.75, 0.5);
    const uv = g.getAttribute('uv');
    // Corners: bottom-left, bottom-right, top-right, top-left.
    expect([uv.getX(0), uv.getY(0)]).toEqual([0.25, 0.5]);
    expect([uv.getX(1), uv.getY(1)]).toEqual([0.75, 0.5]);
    expect([uv.getX(2), uv.getY(2)]).toEqual([0.75, 0.125]);
    expect([uv.getX(3), uv.getY(3)]).toEqual([0.25, 0.125]);
    g.dispose();
  });
});

describe('hpFraction', () => {
  it('is the clamped ratio', () => {
    expect(hpFraction(50, 100)).toBe(0.5);
    expect(hpFraction(100, 100)).toBe(1);
    expect(hpFraction(0, 100)).toBe(0);
  });

  it('clamps out-of-range hp', () => {
    expect(hpFraction(150, 100)).toBe(1); // overheal
    expect(hpFraction(-5, 100)).toBe(0); // negative
  });

  it('treats an unknown max as full (no phantom empty bar)', () => {
    expect(hpFraction(37, 0)).toBe(1);
    expect(hpFraction(37, -1)).toBe(1);
  });
});

describe('hpBarColor (DISCRETE three-tier, not a gradient)', () => {
  it('is green above the yellow threshold (frac > 0.5)', () => {
    expect(hpBarColor(1)).toEqual([0, 1, 0]);
    expect(hpBarColor(0.6)).toEqual([0, 1, 0]); // pin: 0.6 -> green
    expect(hpBarColor(0.51)).toEqual([0, 1, 0]);
  });

  it('is yellow in the damaged band (HEAVY < frac <= DAMAGED, i.e. 0.25 < frac <= 0.5)', () => {
    expect(hpBarColor(0.5)).toEqual([1, 1, 0]); // exactly at the damaged threshold -> yellow
    expect(hpBarColor(0.4)).toEqual([1, 1, 0]); // pin: 0.4 -> yellow
    expect(hpBarColor(0.26)).toEqual([1, 1, 0]);
  });

  it('is red at or below the heavy threshold (frac <= 0.25)', () => {
    expect(hpBarColor(0.25)).toEqual([1, 0, 0]); // exactly at the heavy threshold -> red
    expect(hpBarColor(0.2)).toEqual([1, 0, 0]); // pin: 0.2 -> red
    expect(hpBarColor(0)).toEqual([1, 0, 0]);
  });

  it('has NO intermediate gradient values (it is quantized to 3 colors)', () => {
    // The old gradient produced e.g. [0.5,1,0] at 0.75; the discrete version never does.
    for (const f of [0.75, 0.6, 0.4, 0.3, 0.1]) {
      const [r, g] = hpBarColor(f);
      expect(r === 0 || r === 1).toBe(true);
      expect(g === 0 || g === 1).toBe(true);
    }
  });
});

/** A minimal building atlas fixture (only the fields the damage helpers read). */
function bldAtlas(frameCount: number, shadowFrameBase?: number, renderScale?: number): SpriteAtlas {
  return {
    name: 'bld',
    frameCount,
    spriteWidth: 100,
    spriteHeight: 100,
    color: { format: 'rgba', width: 4, height: 4, bytes: new Uint8Array(64) },
    frames: Array.from({ length: frameCount }, () => ({ x: 0, y: 0, w: 100, h: 100, offsetX: 0, offsetY: 0 })),
    ...(shadowFrameBase !== undefined ? { shadowFrameBase } : {}),
    ...(renderScale !== undefined ? { renderScale } : {}),
  };
}

describe('buildingBodyFrames', () => {
  it('is the shadow-half base when a shadow half is present', () => {
    // A retail building SHP: 3 body frames + 3 shadow frames -> body half = 3.
    expect(buildingBodyFrames(bldAtlas(6, 3))).toBe(3);
  });
  it('is the whole frame count when there is no shadow half', () => {
    expect(buildingBodyFrames(bldAtlas(1))).toBe(1); // single-frame HD building
    expect(buildingBodyFrames(bldAtlas(4))).toBe(4);
  });
});

describe('damagedBuildingFrame', () => {
  it('shows the healthy frame 0 STRICTLY above the yellow threshold', () => {
    expect(damagedBuildingFrame(3, 1)).toBe(0);
    expect(damagedBuildingFrame(3, 0.51)).toBe(0); // just above threshold => healthy
    expect(damagedBuildingFrame(3, 0.75)).toBe(0);
  });

  it('swaps to the second-half damaged frame AT or below the yellow threshold (cycle-5 P2-7)', () => {
    // ModEnc ConditionYellow: damaged at-or-below 50%. Exactly 0.5 is DAMAGED — this is the
    // comparator the hp bar already used (yellow at 0.5); the frame swap now agrees.
    expect(damagedBuildingFrame(3, HP_DAMAGED_THRESHOLD)).toBe(1); // ==0.5 => damaged
    // 3 body frames -> damaged run starts at floor(3/2) = 1.
    expect(damagedBuildingFrame(3, 0.49)).toBe(1);
    expect(damagedBuildingFrame(3, HP_HEAVY_THRESHOLD)).toBe(1);
    expect(damagedBuildingFrame(3, 0.05)).toBe(1);
    // 4 body frames -> damaged run starts at floor(4/2) = 2.
    expect(damagedBuildingFrame(4, 0.4)).toBe(2);
  });

  it('cycle-5 P2-7: frame swap and hp-bar color flip at the IDENTICAL fraction (==0.5)', () => {
    // The verified mismatch: at exactly half hp the bar showed yellow while the art stayed
    // healthy. Cross-pin both reads at the boundary and one step either side.
    expect(damagedBuildingFrame(3, 0.5)).toBe(1); // art: damaged
    expect(hpBarColor(0.5)).toEqual([1, 1, 0]); // bar: yellow — agree
    expect(damagedBuildingFrame(3, 0.51)).toBe(0); // art: healthy
    expect(hpBarColor(0.51)).toEqual([0, 1, 0]); // bar: green — agree
  });

  it('never swaps for a single-frame (HD) building', () => {
    expect(damagedBuildingFrame(1, 1)).toBe(0);
    expect(damagedBuildingFrame(1, 0.1)).toBe(0);
    expect(damagedBuildingFrame(0, 0.1)).toBe(0);
  });

  it('keeps the damaged index in range', () => {
    for (let n = 1; n <= 12; n++) {
      const idx = damagedBuildingFrame(n, 0.1);
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThan(Math.max(1, n));
    }
  });
});

describe('damageDecalPlacements determinism', () => {
  it('is identical for the same entity id + tier (no per-frame sparkle)', () => {
    const a = damageDecalPlacements(42, 200, 300, 4, false);
    const b = damageDecalPlacements(42, 200, 300, 4, false);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(0);
  });

  it('differs between distinct entity ids', () => {
    const a = damageDecalPlacements(1, 200, 300, 4, false);
    const b = damageDecalPlacements(2, 200, 300, 4, false);
    expect(a).not.toEqual(b);
  });

  it('places MORE marks when damage is heavy', () => {
    const light = damageDecalPlacements(7, 200, 300, 4, false);
    const heavy = damageDecalPlacements(7, 200, 300, 4, true);
    expect(heavy.length).toBeGreaterThan(light.length);
    // Heavy layout is also deterministic for the same id.
    expect(damageDecalPlacements(7, 200, 300, 4, true)).toEqual(heavy);
  });

  it('picks valid mark indices and positive sizes within the footprint', () => {
    const p = damageDecalPlacements(999, 240, 360, 4, true);
    for (const d of p) {
      expect(d.mark).toBeGreaterThanOrEqual(0);
      expect(d.mark).toBeLessThan(4);
      expect(d.size).toBeGreaterThan(0);
      expect(Math.abs(d.dx)).toBeLessThanOrEqual(240); // within a sane footprint band
    }
  });

  it('is a no-op with no marks or a degenerate footprint', () => {
    expect(damageDecalPlacements(1, 200, 300, 0, false)).toEqual([]);
    expect(damageDecalPlacements(1, 0, 300, 4, false)).toEqual([]);
    expect(damageDecalPlacements(1, 200, 0, 4, false)).toEqual([]);
  });
});

describe('drawDamageDecals — HD building decals ride the DRAWN body, not the raw anchor (cycle-4 P1)', () => {
  // A large HD building atlas: a ~900px source frame trimmed with a POSITIVE offsetY inside an even
  // taller spriteHeight box, drawn at a small renderScale — exactly the geometry that made decals
  // float ABOVE the sprite when they were keyed off the raw foundation-center anchor.sy. One body
  // frame (buildingBodyFrames <= 1) so the decal path (not the retail damaged-frame swap) runs.
  const FRAME_H = 900;
  const FRAME_W = 800;
  const OFFSET_Y = 120; // trimmed down inside the box -> body drawn well ABOVE anchor.sy
  const SPRITE_H = 1000;
  const SCALE = 0.25;

  function decalAtlas(): SpriteAtlas {
    return {
      name: 'hd:body', frameCount: 1, spriteWidth: FRAME_W, spriteHeight: SPRITE_H, renderScale: SCALE,
      color: { format: 'rgba', width: FRAME_W, height: FRAME_H, bytes: new Uint8Array(0) },
      frames: [{ x: 0, y: 0, w: FRAME_W, h: FRAME_H, offsetX: 0, offsetY: OFFSET_Y }],
    };
  }
  // A 2x2-mark decal sheet (any small real atlas — spriteColor just needs a color plane).
  function decalSheet(): SpriteAtlas {
    return {
      name: 'decals', frameCount: 4, spriteWidth: 16, spriteHeight: 16,
      color: { format: 'rgba', width: 32, height: 32, bytes: new Uint8Array(32 * 32 * 4) },
      frames: [{ x: 0, y: 0, w: 16, h: 16, offsetX: 0, offsetY: 0 }],
    };
  }

  function decalYs(): { ys: number[]; bodyTop: number; drawnH: number } {
    const atlas = decalAtlas();
    const info: EntityTypeInfo = { atlas, isBuilding: true, foundation: { w: 1, h: 1 }, maxHp: 100 };
    const e: EntityView = {
      id: 4242, typeId: 1, owner: 0, cellX: 0, cellY: 0, posX: 0, posY: 0,
      facing: 0, turretFacing: 0, hp: 20, state: 0, // hp 20/100 -> heavily damaged: decals fire
    };
    const world: WorldView = { entitiesInOrder: () => [e], typeName: () => 'HDB' };
    const assets: EntityAssets = {
      typeInfo: () => info,
      houseColor: () => ({ base: 0xffffff, remap: [] } as never),
      damageDecals: { atlas: decalSheet(), markCount: 4 },
    };
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, { has: () => false });
    // Decal meshes are the mapped quads sitting at the decal zBias (0.52) — distinct from the body
    // (0.5) and the hp bar/pips (>= 0.6). Collect their +Y-up centers.
    // Decals sit at zBias 0.52 (body is 0.5, hp bar/pips >= 0.6). The renderOrder*1e-4 term is
    // < 0.01, so the fractional part after the integer is ~0.52x for decals and ~0.50x for the body.
    const ys: number[] = [];
    for (const o of layer.group.children) {
      if (o instanceof THREE.Mesh && (o.material as THREE.MeshBasicMaterial).map) {
        const frac = o.position.z - Math.floor(o.position.z);
        if (frac >= 0.515 && frac < 0.53) ys.push(o.position.y);
      }
    }
    layer.dispose();
    const anchor = cellToScreen(0, 0, 0);
    const bodyTop = drawnSpriteTop(anchor.sy, atlas.frames[0]!, atlas, SCALE);
    return { ys, bodyTop, drawnH: FRAME_H * SCALE };
  }

  it('every decal center falls WITHIN the drawn body band [bodyTop - drawnH .. bodyTop] (not above)', () => {
    const { ys, bodyTop, drawnH } = decalYs();
    expect(ys.length).toBeGreaterThan(0);
    const bodyBottom = bodyTop - drawnH;
    for (const y of ys) {
      // If decals were anchored off the raw anchor.sy (the bug), they land ABOVE bodyTop (the body
      // is drawn shifted up by the HD offsetY*scale) and this fails.
      expect(y, `decal y=${y} above bodyTop=${bodyTop}`).toBeLessThanOrEqual(bodyTop + 1e-6);
      expect(y, `decal y=${y} below bodyBottom=${bodyBottom}`).toBeGreaterThanOrEqual(bodyBottom - 1e-6);
    }
  });
});

describe('turretPivotScreenOffset', () => {
  // Reflected dimetric projection (matches voxelRender.projectFacing after the 180°
  // point-reflection fix): dx=(ry-rx)*1, dy=-(rx+ry)*0.5 - rz*1.7, with
  // (rx,ry)=rotateZ(x,y,angle), angle = facing/65536 * 2π clockwise. So the turret
  // sits over the hull FRONT (up-right) at facing 0, not point-reflected below it.

  it('projects a pure-Z pivot to a straight vertical screen lift, facing-independent', () => {
    // z lifts straight up (negative dy = up); PX_PER_UNIT_Z=1.7 gives the RA2 pitch.
    for (const facing of [0, 8192, 16384, 32768, 49152]) {
      const { dx, dy } = turretPivotScreenOffset([0, 0, 4], facing);
      expect(dx).toBeCloseTo(0, 10);
      expect(dy).toBeCloseTo(-6.8, 10);
    }
  });

  it('projects a forward (+Y) pivot at facing 0 over the hull front (up-right)', () => {
    // facing 0: no rotation. x=0,y=2,z=0 -> dx=(2-0)=2 (right), dy=-(0+2)*0.5=-1 (up).
    const { dx, dy } = turretPivotScreenOffset([0, 2, 0], 0);
    expect(dx).toBeCloseTo(2, 10);
    expect(dy).toBeCloseTo(-1, 10);
  });

  it('rotates the ground pivot with the BODY facing (quarter turn)', () => {
    // facing 16384 = 90° clockwise: rx = x*cos - y*sin, ry = x*sin + y*cos;
    // angle=π/2 -> cos=0,sin=1. rx = -2 ; ry = 0. dx=(ry-rx)=(0-(-2))=2,
    // dy=-(-2+0)*0.5=1.
    const { dx, dy } = turretPivotScreenOffset([0, 2, 0], 16384);
    expect(dx).toBeCloseTo(2, 10);
    expect(dy).toBeCloseTo(1, 10);
  });

  it('normalizes out-of-range / negative facings', () => {
    const a = turretPivotScreenOffset([1, 2, 3], 65536 + 100);
    const b = turretPivotScreenOffset([1, 2, 3], 100);
    expect(a.dx).toBeCloseTo(b.dx, 10);
    expect(a.dy).toBeCloseTo(b.dy, 10);
  });
});

describe('infantryFrame', () => {
  // ConSequence-shaped fixture: Ready static at 0, Walk directional run at 8.
  const atlas = seqAtlas(64, {
    ready: { start: 0, count: 1, facingStride: 1 },
    walk: { start: 8, count: 6, facingStride: 6 },
  });

  it('holds the Ready pose (facing 0) when not moving', () => {
    // facing 0 (north) -> sector 0 -> ready.start + 0.
    expect(infantryFrame(atlas, 0, false, 0)).toBe(0);
    expect(infantryFrame(atlas, 0, false, 999)).toBe(0); // clock ignored when idle
  });

  it('runs the Walk cycle when moving, advancing with the render clock', () => {
    // facing 0, moving: walk.start (8) + animStep. WALK_TICKS_PER_FRAME = 2, so
    // ticks 0,1 -> step 0; ticks 2,3 -> step 1.
    expect(infantryFrame(atlas, 0, true, 0)).toBe(8);
    expect(infantryFrame(atlas, 0, true, 1)).toBe(8);
    expect(infantryFrame(atlas, 0, true, 2)).toBe(9);
    expect(infantryFrame(atlas, 0, true, 12)).toBe(8); // 6 frames * 2 ticks wraps
  });

  it('strides the Walk run by facing sector', () => {
    // facing 16384 BAM = east = sector 2 (of 8): walk run starts at 8 + 2*6 = 20.
    expect(infantryFrame(atlas, 16384, true, 0)).toBe(20);
  });

  it('falls back to a bare facing frame when the atlas has no sequence', () => {
    const bareNoSeq: SpriteAtlas = {
      name: 'bare',
      frameCount: 8,
      spriteWidth: 1,
      spriteHeight: 1,
      color: { format: 'rgba', width: 1, height: 1, bytes: new Uint8Array(4) },
      frames: Array.from({ length: 8 }, () => ({ x: 0, y: 0, w: 1, h: 1, offsetX: 0, offsetY: 0 })),
    };
    // sector 0 -> frame 0; a valid in-range frame index.
    expect(infantryFrame(bareNoSeq, 0, true, 5)).toBe(0);
  });

  it('never indexes past the atlas (clamps to frame 0)', () => {
    // A sequence claiming frames past the atlas end clamps to 0.
    const bad = seqAtlas(4, { walk: { start: 100, count: 2, facingStride: 2 } });
    expect(infantryFrame(bad, 0, true, 0)).toBe(0);
  });
});

describe('walkTicksPerFrame — speed-timed walk cadence (Fix 7: foot-slide)', () => {
  it('falls back to the fixed default for a stopped/unknown speed', () => {
    expect(walkTicksPerFrame(0)).toBe(WALK_TICKS_PER_FRAME);
    expect(walkTicksPerFrame(-5)).toBe(WALK_TICKS_PER_FRAME);
    expect(walkTicksPerFrame(NaN)).toBe(WALK_TICKS_PER_FRAME);
  });

  it('flips walk frames sooner (fewer ticks/frame) for a FASTER unit', () => {
    // A slow unit holds each contact frame longer than a fast one — feet track ground.
    const slow = walkTicksPerFrame(8);
    const fast = walkTicksPerFrame(32);
    expect(slow).toBeGreaterThan(fast);
  });

  it('is deterministic integer ticks (ceil of half-stride / speed), clamped >= 1', () => {
    const half = WALK_LEPTONS_PER_STRIDE / 2; // 64
    expect(walkTicksPerFrame(8)).toBe(Math.ceil(half / 8)); // 8
    expect(walkTicksPerFrame(32)).toBe(Math.ceil(half / 32)); // 2
    expect(walkTicksPerFrame(half)).toBe(1); // exactly one tick per contact frame
    expect(walkTicksPerFrame(1000)).toBe(1); // very fast clamps to 1, never 0
    // Always an integer (the render clock is integer ticks).
    for (const spd of [1, 3, 7, 13, 40, 255]) expect(Number.isInteger(walkTicksPerFrame(spd))).toBe(true);
  });

  it('a moving unit with a move speed advances its walk frame on the DERIVED cadence', () => {
    // Wire the whole path: a moving sequenced unit whose type carries moveLeptonsPerTick
    // must use walkTicksPerFrame(speed), not the fixed default. With speed 64 the cadence
    // is 1 tick/frame, so consecutive ticks step the walk run; with the default (2) they
    // would not. This fails if drawEntity ignores moveLeptonsPerTick.
    function frameWidthAtTick(tick: number, speed?: number): number {
      // walk run frames encode index by WIDTH so the drawn mesh reveals the frame.
      const atlas: SpriteAtlas = {
        name: 'inf',
        frameCount: 32,
        spriteWidth: 40,
        spriteHeight: 40,
        color: { format: 'rgba', width: 40, height: 40, bytes: new Uint8Array(40 * 40 * 4) },
        frames: Array.from({ length: 32 }, (_, i) => ({ x: 0, y: 0, w: 10 + i, h: 40, offsetX: 0, offsetY: 0 })),
        sequence: { facings: 8, states: { walk: { start: 8, count: 6, facingStride: 6 } } },
      };
      const info: EntityTypeInfo = {
        atlas, isBuilding: false, maxHp: 100,
        ...(speed !== undefined ? { moveLeptonsPerTick: speed } : {}),
      };
      const e: EntityView = {
        id: 1, typeId: 1, owner: 0, cellX: 3, cellY: 3, posX: 0, posY: 0,
        facing: 0, turretFacing: 0, hp: 100, state: 1, // Moving
      };
      const world: WorldView = { entitiesInOrder: () => [e], typeName: () => 'INF', tick: () => tick };
      const assets: EntityAssets = {
        typeInfo: () => info,
        houseColor: () => ({ base: 0xffffff, remap: [] } as never),
      };
      const layer = new EntityLayer(new TextureCache());
      layer.sync(world, assets, { has: () => false });
      let w = -1;
      for (const o of layer.group.children) {
        if (o instanceof THREE.Mesh && (o.material as THREE.MeshBasicMaterial).map) { w = o.scale.x; break; }
      }
      layer.dispose();
      return w;
    }
    // speed 64 -> cadence 1: tick 0 = walk frame 0 (width 18), tick 1 = walk frame 1 (width 19).
    expect(frameWidthAtTick(1, 64)).not.toBe(frameWidthAtTick(0, 64));
    // Default cadence (no speed) is 2: ticks 0 and 1 share a frame (no advance).
    expect(frameWidthAtTick(1)).toBe(frameWidthAtTick(0));
  });
});

describe('blob shadow offset (Fix 8: units float when shadow is dead-centered)', () => {
  it('offsets the synthetic blob DOWN-RIGHT of the unit anchor (light from top-left)', () => {
    // A voxel vehicle (no sequence, no shadow half) draws a synthetic blob. Its screen
    // center must sit +x right / +y down of the anchor (three.js y up -> negative).
    const atlas: SpriteAtlas = {
      name: 'vxl',
      frameCount: 1,
      spriteWidth: 40,
      spriteHeight: 40,
      color: { format: 'rgba', width: 40, height: 40, bytes: new Uint8Array(40 * 40 * 4) },
      frames: [{ x: 0, y: 0, w: 40, h: 40, offsetX: 0, offsetY: 0 }],
    };
    const info: EntityTypeInfo = { atlas, isBuilding: false, maxHp: 100 };
    const e: EntityView = {
      id: 1, typeId: 1, owner: 0, cellX: 0, cellY: 0, posX: 0, posY: 0,
      facing: 0, turretFacing: 0, hp: 100, state: 0,
    };
    const world: WorldView = { entitiesInOrder: () => [e], typeName: () => 'VXL' };
    const assets: EntityAssets = {
      typeInfo: () => info,
      houseColor: () => ({ base: 0xffffff, remap: [] } as never),
    };
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, { has: () => false });
    // The blob shadow is the unmapped triangle-fan mesh (no map, many vertices).
    let blob: THREE.Mesh | undefined;
    for (const o of layer.group.children) {
      if (o instanceof THREE.Mesh && !(o.material as THREE.MeshBasicMaterial).map) {
        const pos = o.geometry.getAttribute('position');
        if (pos && pos.count > 4) { blob = o; break; }
      }
    }
    if (!blob) throw new Error('no blob shadow drawn');
    // Anchor is cell (0,0) -> screen (0,0). Offset is +x right, +y down (three y up).
    expect(blob.position.x).toBeCloseTo(SHADOW_OFFSET_X, 6);
    expect(blob.position.y).toBeCloseTo(-SHADOW_OFFSET_Y, 6);
    expect(SHADOW_OFFSET_X).toBeGreaterThan(0);
    expect(SHADOW_OFFSET_Y).toBeGreaterThan(0);
    layer.dispose();
  });

  it('a BUILDING never draws the synthetic blob at all (round-4 c1: dark circle under every building)', () => {
    // Round-4 QA cycle 1 (user-reported): every HD building sat on a giant dark ellipse — the
    // blob fallback fired because HD art has no baked shadow half. Retail RA2 draws NO synthetic
    // shadow under structures (their shadows are baked frames), and the HD art paints its own
    // grounding — so a building must NEVER take the blob fallback, whatever its atlas shape.
    const atlas: SpriteAtlas = {
      name: 'hd',
      frameCount: 1,
      spriteWidth: 960,
      spriteHeight: 960,
      renderScale: 0.25,
      color: { format: 'rgba', width: 960, height: 960, bytes: new Uint8Array(0) },
      frames: [{ x: 0, y: 0, w: 960, h: 960, offsetX: 0, offsetY: 0 }],
    };
    const info: EntityTypeInfo = { atlas, isBuilding: true, foundation: { w: 4, h: 4 }, maxHp: 100 };
    const e: EntityView = {
      id: 1, typeId: 1, owner: 0, cellX: 0, cellY: 0, posX: 0, posY: 0,
      facing: 0, turretFacing: 0, hp: 100, state: 0,
    };
    const world: WorldView = { entitiesInOrder: () => [e], typeName: () => 'HDB' };
    const assets: EntityAssets = {
      typeInfo: () => info,
      houseColor: () => ({ base: 0xffffff, remap: [] } as never),
    };
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, { has: () => false });
    let blob: THREE.Mesh | undefined;
    for (const o of layer.group.children) {
      if (o instanceof THREE.Mesh && !(o.material as THREE.MeshBasicMaterial).map && o.visible) {
        const pos = o.geometry.getAttribute('position');
        if (pos && pos.count > 4) { blob = o; break; }
      }
    }
    expect(blob, 'an HD building drew a synthetic blob shadow').toBeUndefined();
    layer.dispose();
  });

  it('a unit with an EMPTY shadow half still draws its blob (the fallback is units-only, not dead)', () => {
    // Guard the other side of the gate: killing building blobs must not kill unit blobs.
    const atlas: SpriteAtlas = {
      name: 'vxl:unit',
      frameCount: 1,
      spriteWidth: 60,
      spriteHeight: 60,
      color: { format: 'rgba', width: 60, height: 60, bytes: new Uint8Array(0) },
      frames: [{ x: 0, y: 0, w: 60, h: 60, offsetX: 0, offsetY: 0 }],
    };
    const info: EntityTypeInfo = { atlas, isBuilding: false, maxHp: 100 };
    const e: EntityView = {
      id: 2, typeId: 1, owner: 0, cellX: 0, cellY: 0, posX: 0, posY: 0,
      facing: 0, turretFacing: 0, hp: 100, state: 0,
    };
    const world: WorldView = { entitiesInOrder: () => [e], typeName: () => 'UNIT' };
    const assets: EntityAssets = {
      typeInfo: () => info,
      houseColor: () => ({ base: 0xffffff, remap: [] } as never),
    };
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, { has: () => false });
    let blob: THREE.Mesh | undefined;
    for (const o of layer.group.children) {
      if (o instanceof THREE.Mesh && !(o.material as THREE.MeshBasicMaterial).map && o.visible) {
        const pos = o.geometry.getAttribute('position');
        if (pos && pos.count > 4) { blob = o; break; }
      }
    }
    expect(blob, 'unit blob shadow must survive the buildings-never-blob gate').toBeDefined();
    layer.dispose();
  });
});

describe('EntityLayer buildup: HD reveal vs retail SHP (buildup-vs-HD pop fix)', () => {
  // The reported bug: in HD mode a building played the RETAIL *MK buildup SHP during construction
  // and then POPPED to the structurally-different HD body on completion. The fix reveals the HD
  // body bottom-up in HD mode (no retail art), and keeps the retail buildup one-shot in ?hd=0 mode.
  const HD_W = 800, HD_H = 600, HD_SCALE = 0.25; // HD idle body
  const hdIdle: SpriteAtlas = {
    name: 'hd:bu', frameCount: 1, spriteWidth: HD_W, spriteHeight: HD_H, renderScale: HD_SCALE,
    color: { format: 'rgba', width: HD_W, height: HD_H, bytes: new Uint8Array(0) },
    frames: [{ x: 0, y: 0, w: HD_W, h: HD_H, offsetX: 0, offsetY: 0 }],
  };
  // Retail buildup: 8 frames, 4 body + 4 shadow, distinct 100px width so it is tellable from HD.
  const retailBuildup = bldAtlas(8, 4); // buildingBodyFrames -> 4 body frames, no renderScale

  const e: EntityView = {
    id: 1, typeId: 1, owner: 0, cellX: 0, cellY: 0, posX: 0, posY: 0,
    facing: 0, turretFacing: 0, hp: 100, state: 0,
  };
  const world: WorldView = { entitiesInOrder: () => [e], typeName: () => 'HDB', tick: () => 0 };
  const bodyMesh = (idle: SpriteAtlas): THREE.Mesh => {
    const info: EntityTypeInfo = {
      atlas: idle, isBuilding: true, foundation: { w: 4, h: 4 }, maxHp: 100,
      buildup: { atlas: retailBuildup, ticksPerFrame: 1 },
    };
    const assets: EntityAssets = { typeInfo: () => info, houseColor: () => ({ base: 0xffffff, remap: [] } as never) };
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, { has: () => false }); // first appearance at tick 0 -> mid-buildup frame 0
    let body: THREE.Mesh | undefined;
    for (const o of layer.group.children) {
      if (o instanceof THREE.Mesh && (o.material as THREE.MeshBasicMaterial).map) { body = o; break; }
    }
    if (!body) throw new Error('no body mesh drawn');
    return body;
  };

  it('HD mode: mid-buildup draws the HD body (its width), clipped to the reveal fraction (no retail SHP)', () => {
    const body = bodyMesh(hdIdle);
    // Drawn from the HD atlas: width == HD frame width * renderScale (200), NOT the 100px retail buildup frame.
    expect(body.scale.x).toBeCloseTo(HD_W * HD_SCALE, 4);
    // Clipped bottom-up: frame 0 of a 4-body-frame buildup reveals 1/4 of the full HD height.
    expect(body.scale.y).toBeCloseTo(HD_H * HD_SCALE * (1 / 4), 4);
    expect(body.scale.y).toBeLessThan(HD_H * HD_SCALE); // strictly clipped, not the full body
  });

  it('retail mode (idle atlas has no renderScale): mid-buildup still draws the RETAIL buildup SHP full-height', () => {
    // A retail idle body has no renderScale, so the fix keeps the original buildup one-shot: the
    // drawn body is the 100px retail buildup frame at full (unclipped) height.
    const retailIdle = bldAtlas(8, 4); // retail idle (no renderScale)
    const body = bodyMesh(retailIdle);
    expect(body.scale.x).toBeCloseTo(100, 4); // retail buildup frame width, not an HD-scaled body
    expect(body.scale.y).toBeCloseTo(100, 4); // full height — the retail buildup is not clipped
  });
});

describe('EntityLayer HD building on-screen SIZE (regression: 3x-too-big sprites)', () => {
  // A single-frame HD building atlas whose whole trimmed image is one frame, carrying a
  // renderScale (as hdBuildings.ts produces). The render layer draws mesh.scale.x =
  // frame.w * renderScale, so the on-screen DRAWN width must equal the iso footprint width
  // (fw+fh)*HALF_TILE_W EXACTLY, independent of the source PNG resolution (trimmedW).
  function hdBuildingAtlas(trimmedW: number, trimmedH: number, renderScale: number): SpriteAtlas {
    return {
      name: `hd:test`,
      frameCount: 1,
      spriteWidth: trimmedW,
      spriteHeight: trimmedH,
      color: { format: 'rgba', width: trimmedW, height: trimmedH, bytes: new Uint8Array(trimmedW * trimmedH * 4) },
      frames: [{ x: 0, y: 0, w: trimmedW, h: trimmedH, offsetX: 0, offsetY: 0 }],
      renderScale,
    };
  }

  /** One-building world/asset harness that runs the REAL drawSprite path. */
  function drawnSize(fw: number, fh: number, trimmedW: number, trimmedH: number): { w: number; h: number } {
    // renderScale exactly as hdBuildings.hdRenderScale: (fw+fh)*HALF_TILE_W / trimmedW.
    const renderScale = ((fw + fh) * HALF_TILE_W) / trimmedW;
    const atlas = hdBuildingAtlas(trimmedW, trimmedH, renderScale);
    const info: EntityTypeInfo = { atlas, isBuilding: true, foundation: { w: fw, h: fh }, maxHp: 100 };
    const e: EntityView = {
      id: 1, typeId: 1, owner: 0, cellX: 5, cellY: 5, posX: 0, posY: 0,
      facing: 0, turretFacing: 0, hp: 100, state: 0,
    };
    const world: WorldView = {
      entitiesInOrder: () => [e],
      typeName: () => 'HDBLD',
    };
    const assets: EntityAssets = {
      typeInfo: () => info,
      houseColor: () => ({ base: 0xffffff, remap: [] } as never),
    };
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, { has: () => false });
    // Find the body mesh: the textured sprite quad (has a map on its material). The shadow
    // blob has no map; hp bar is absent at full hp. The one mapped mesh is the body.
    let body: THREE.Mesh | undefined;
    for (const o of layer.group.children) {
      if (o instanceof THREE.Mesh && (o.material as THREE.MeshBasicMaterial).map) { body = o; break; }
    }
    if (!body) throw new Error('no body mesh drawn');
    const size = { w: body.scale.x, h: body.scale.y };
    layer.dispose();
    return size;
  }

  it('ConYard 4x4 draws EXACTLY 240 CSS px wide at any source resolution', () => {
    // The real bug: a 4x4 at 962px source drew ~700px+. Pin 240 across resolutions.
    for (const src of [240, 700, 962, 1924]) {
      expect(drawnSize(4, 4, src, src).w).toBeCloseTo(240, 4);
    }
  });

  it('NAPOWR 3x2 draws EXACTLY 150 CSS px wide at any source resolution', () => {
    for (const src of [150, 500, 875, 1750]) {
      expect(drawnSize(3, 2, src, src).w).toBeCloseTo(150, 4);
    }
  });

  it('height keeps the source aspect ratio (art rises above the footprint)', () => {
    // A 962x918 ConYard: width pinned to 240, height scaled by the same factor.
    const { w, h } = drawnSize(4, 4, 962, 918);
    expect(w).toBeCloseTo(240, 4);
    expect(h).toBeCloseTo(240 * (918 / 962), 4);
  });

  it('HP bar sits just above the DRAWN sprite (not ~450px up in the sky)', () => {
    // Item-5a regression: the hp bar offset used the RAW frame height (~900px for HD art)
    // instead of the drawn height (frame.h * renderScale). A damaged HD ConYard's bar must
    // sit a few px above the scaled sprite top, NOT hundreds of px above it.
    const fw = 4, fh = 4, src = 962;
    const renderScale = ((fw + fh) * HALF_TILE_W) / src;
    const atlas = hdBuildingAtlas(src, src, renderScale);
    const info: EntityTypeInfo = { atlas, isBuilding: true, foundation: { w: fw, h: fh }, maxHp: 100 };
    const e: EntityView = {
      id: 1, typeId: 1, owner: 0, cellX: 5, cellY: 5, posX: 0, posY: 0,
      facing: 0, turretFacing: 0, hp: 50, state: 0, // damaged -> hp bar drawn
    };
    const world: WorldView = { entitiesInOrder: () => [e], typeName: () => 'HDBLD' };
    const assets: EntityAssets = {
      typeInfo: () => info,
      houseColor: () => ({ base: 0xffffff, remap: [] } as never),
    };
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, { has: () => false });

    // The body mesh (mapped) and the hp bar bg (unmapped small quad, barH=4 -> scale.y===4).
    // cycle-5 P2-8: a big HD building's bar is drawn-width scaled (240px * 0.5 clamps to the
    // 64px max), so the bg bar is the FULL-width (HP_BAR_MAX_W) 4px quad, not the old fixed 30.
    let body: THREE.Mesh | undefined;
    let hpBar: THREE.Mesh | undefined;
    for (const o of layer.group.children) {
      if (!(o instanceof THREE.Mesh)) continue;
      if ((o.material as THREE.MeshBasicMaterial).map) { body = body ?? o; continue; }
      if (Math.abs(o.scale.y - 4) < 1e-6 && Math.abs(o.scale.x - HP_BAR_MAX_W) < 1e-6) hpBar = hpBar ?? o;
    }
    if (!body || !hpBar) throw new Error('expected a body mesh and an hp bar');

    // three.js Y is +up; the body center is body.position.y, top edge at +scale.y/2.
    const spriteTopY = body.position.y + body.scale.y / 2;
    // The bar must be within a small margin (a few tens of px) of the sprite top — NOT
    // near the raw-frame-height offset (~src/2 = 481px) that the bug produced.
    const gap = hpBar.position.y - spriteTopY;
    expect(gap).toBeGreaterThan(0); // above the sprite
    expect(gap).toBeLessThan(40); // just above it, not in orbit
    layer.dispose();
  });
});

describe('selectionRingScale (building rings span the footprint; units keep the base ring)', () => {
  it('a unit / missing footprint keeps the base ring (scale 1)', () => {
    expect(selectionRingScale(undefined)).toBe(1);
  });
  it('a building scales to (w+h)*HALF_TILE_W / (2*base), matching the drawn body width', () => {
    // 4x4 con-yard draws (4+4)*30=240px wide -> ring half-width 120 -> scale 120/24 = 5.
    expect(selectionRingScale({ w: 4, h: 4 })).toBeCloseTo(5, 6);
    // 1x1 building fills one cell (30px half) -> scale 30/24 = 1.25 (bigger than a unit's ring).
    expect(selectionRingScale({ w: 1, h: 1 })).toBeCloseTo(1.25, 6);
    // Bigger footprint -> bigger ring (monotone), never the tiny fixed diamond.
    expect(selectionRingScale({ w: 3, h: 5 })).toBeGreaterThan(selectionRingScale({ w: 2, h: 2 }));
  });
});

describe('EntityLayer selection ring scales to a building footprint (cycle-7 P1)', () => {
  it('a selected 4x4 building draws its ring at the footprint scale, not the base diamond', () => {
    const atlas: SpriteAtlas = {
      name: 'b', frameCount: 1, spriteWidth: 100, spriteHeight: 100,
      color: { format: 'rgba', width: 4, height: 4, bytes: new Uint8Array(64) },
      frames: [{ x: 0, y: 0, w: 100, h: 100, offsetX: 0, offsetY: 0 }],
    };
    const info: EntityTypeInfo = { atlas, isBuilding: true, foundation: { w: 4, h: 4 }, maxHp: 100 };
    const e: EntityView = {
      id: 7, typeId: 1, owner: 0, cellX: 5, cellY: 5, posX: 0, posY: 0,
      facing: 0, turretFacing: 0, hp: 100, state: 0,
    };
    const world: WorldView = { entitiesInOrder: () => [e], typeName: () => 'B' };
    const assets: EntityAssets = { typeInfo: () => info, houseColor: () => ({ base: 0xffffff, remap: [] } as never) };
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, { has: (id) => id === 7 });
    // The ring is the LineSegments mesh; its scale must be the 4x4 footprint scale (5), not 1.
    let ring: THREE.LineSegments | undefined;
    for (const o of layer.group.children) {
      if (o instanceof THREE.LineSegments && o.visible) { ring = o; break; }
    }
    if (!ring) throw new Error('no selection ring drawn');
    expect(ring.scale.x).toBeCloseTo(selectionRingScale({ w: 4, h: 4 }), 6);
    expect(ring.scale.x).toBeGreaterThan(2); // not the base 1 (tiny) diamond
    layer.dispose();
  });
});

describe('drawnSpriteTop (shared body/overlay top-edge math)', () => {
  // The pure helper is the single source of truth for the drawn sprite's TOP edge in +Y-up screen
  // space. drawSprite places the frame CENTER at py = anchorSy + (offsetY + h/2 - spriteHeight/2)*s
  // (then flips to -py); the top edge is that center + (h*s)/2 in +Y-up. Overlays key off this so a
  // trimmed SHP frame (non-zero offsetY inside a larger spriteHeight box) can never mis-register.
  it('degenerate fixture (offsetY=0, h==spriteHeight, scale=1) tops out at +spriteHeight/2', () => {
    // anchorSy=0: py = 0 + (0 + 50 - 50) = 0 -> center at 0, top = h/2 = 50.
    expect(drawnSpriteTop(0, { h: 100, offsetY: 0 }, { spriteHeight: 100 }, 1)).toBeCloseTo(50, 6);
  });

  it('a top-trimmed frame (offsetY small) tops out BELOW spriteHeight/2, not at it', () => {
    // offsetY=5, h=40, spriteHeight=100, scale=1, anchorSy=0:
    //   py = 5 + 20 - 50 = -25 -> center at +25; top = 25 + 20 = 45 (well below the box's 50).
    expect(drawnSpriteTop(0, { h: 40, offsetY: 5 }, { spriteHeight: 100 }, 1)).toBeCloseTo(45, 6);
  });

  it('a bottom-trimmed frame (offsetY large) tops out LOW in the box', () => {
    // offsetY=60, h=40, spriteHeight=100: py = 60 + 20 - 50 = 30 -> center at -30; top = -30 + 20 = -10.
    expect(drawnSpriteTop(0, { h: 40, offsetY: 60 }, { spriteHeight: 100 }, 1)).toBeCloseTo(-10, 6);
  });

  it('scales offsetY, h AND spriteHeight by renderScale together (HD path)', () => {
    // Same geometry at scale 0.5: every term halves -> top halves (45 -> 22.5).
    expect(drawnSpriteTop(0, { h: 40, offsetY: 5 }, { spriteHeight: 100 }, 0.5)).toBeCloseTo(22.5, 6);
  });
});

describe('EntityLayer selection-ring pool resets scale per acquire (cycle-7 B2: stale building scale on a reused unit slot)', () => {
  // The ring pool reuses LineSegments slots by cursor ACROSS frames. Frame 1 selects a BUILDING
  // (4x4, ring scale ~5) that writes scale 5 into pool slot 0. Frame 2 selects only a UNIT (no
  // foundation, ring scale 1) which reuses slot 0. addSelectionRing runs `ring.scale.set(s,s,1)`
  // UNCONDITIONALLY per acquire, so the unit's ring must be reset to scale 1 — NOT the stale ~5
  // the building left in that slot.
  const bldAtlas: SpriteAtlas = {
    name: 'bld', frameCount: 1, spriteWidth: 100, spriteHeight: 100,
    color: { format: 'rgba', width: 4, height: 4, bytes: new Uint8Array(64) },
    frames: [{ x: 0, y: 0, w: 100, h: 100, offsetX: 0, offsetY: 0 }],
  };
  const unitAtlas: SpriteAtlas = {
    name: 'unit', frameCount: 1, spriteWidth: 20, spriteHeight: 20,
    color: { format: 'rgba', width: 4, height: 4, bytes: new Uint8Array(64) },
    frames: [{ x: 0, y: 0, w: 20, h: 20, offsetX: 0, offsetY: 0 }],
  };
  const bldInfo: EntityTypeInfo = { atlas: bldAtlas, isBuilding: true, foundation: { w: 4, h: 4 }, maxHp: 100 };
  const unitInfo: EntityTypeInfo = { atlas: unitAtlas, isBuilding: false, maxHp: 100 };
  const bld: EntityView = {
    id: 1, typeId: 1, owner: 0, cellX: 5, cellY: 5, posX: 0, posY: 0,
    facing: 0, turretFacing: 0, hp: 100, state: 0,
  };
  const unit: EntityView = {
    id: 2, typeId: 2, owner: 0, cellX: 10, cellY: 10, posX: 10 * 256, posY: 10 * 256,
    facing: 0, turretFacing: 0, hp: 100, state: 0,
  };
  const assets: EntityAssets = {
    typeInfo: (name) => (name === 'BLD' ? bldInfo : unitInfo),
    houseColor: () => ({ base: 0xffffff, remap: [] } as never),
  };

  function visibleRings(layer: EntityLayer): THREE.LineSegments[] {
    const rings: THREE.LineSegments[] = [];
    for (const o of layer.group.children) {
      if (o instanceof THREE.LineSegments && o.visible) rings.push(o);
    }
    return rings;
  }

  it('a unit reusing a building ring slot in a LATER frame draws at scale 1, not the stale building scale', () => {
    const layer = new EntityLayer(new TextureCache());
    // FRAME 1: only the building selected -> its ring is written into pool slot 0 at scale ~5.
    const frame1: WorldView = { entitiesInOrder: () => [bld], typeName: () => 'BLD' };
    layer.sync(frame1, assets, { has: (id) => id === 1 });
    const f1 = visibleRings(layer);
    expect(f1.length).toBe(1);
    expect(f1[0]!.scale.x).toBeCloseTo(selectionRingScale({ w: 4, h: 4 }), 6); // building ring ~5

    // FRAME 2: only the UNIT selected -> it reuses pool slot 0 (cursor reset to 0 each sync).
    const frame2: WorldView = { entitiesInOrder: () => [unit], typeName: () => 'UNIT' };
    layer.sync(frame2, assets, { has: (id) => id === 2 });
    const f2 = visibleRings(layer);
    expect(f2.length).toBe(1);
    // The unit's ring is the base diamond (scale 1) — NOT the stale ~5 the building left in slot 0.
    expect(f2[0]!.scale.x).toBeCloseTo(1, 6);
    layer.dispose();
  });
});

describe('drawnSpriteCenterX (shared body/overlay horizontal-center math — mirror of drawnSpriteTop for X)', () => {
  // drawSprite places the frame CENTER at px = anchorSx + (offsetX + w/2 - spriteWidth/2)*s.
  // Overlays (ring, hp bar, pips, decals) key off this so an HD building's offsetX-shifted body
  // never drifts from its overlays. A horizontally-CENTERED SHP frame gives correction 0.
  it('a horizontally-CENTERED frame (offsetX == (spriteWidth - w)/2) returns anchorSx (0 shift)', () => {
    // spriteWidth=100, w=40 -> centered offsetX = (100-40)/2 = 30; px = anchorSx + (30 + 20 - 50) = anchorSx.
    expect(drawnSpriteCenterX(7, { w: 40, offsetX: 30 }, { spriteWidth: 100 }, 1)).toBeCloseTo(7, 9);
  });

  it('a frame whose offsetX shifts the body RIGHT returns anchorSx + that shift', () => {
    // offsetX=60 (body baked to the right), w=40, spriteWidth=100, scale=1:
    //   shift = 60 + 20 - 50 = +30 -> px = anchorSx + 30.
    expect(drawnSpriteCenterX(0, { w: 40, offsetX: 60 }, { spriteWidth: 100 }, 1)).toBeCloseTo(30, 9);
  });

  it('a frame whose offsetX shifts the body LEFT returns anchorSx minus that shift', () => {
    // offsetX=0 (body baked to the left), w=40, spriteWidth=100: shift = 0 + 20 - 50 = -30.
    expect(drawnSpriteCenterX(0, { w: 40, offsetX: 0 }, { spriteWidth: 100 }, 1)).toBeCloseTo(-30, 9);
  });

  it('scales the correction by renderScale (HD path)', () => {
    // Same +30 raw shift at scale 0.5 -> +15.
    expect(drawnSpriteCenterX(0, { w: 40, offsetX: 60 }, { spriteWidth: 100 }, 0.5)).toBeCloseTo(15, 9);
  });
});

describe('EntityLayer overlays center on the DRAWN body X, not the raw anchor (Part A: HD offsetX overlay drift)', () => {
  // An HD building whose atlas frame carries an offsetX that bakes the body OFF the raw foundation-
  // center anchor.sx (the "retail anchor bake"). The selection ring and hp bar must land at the SAME
  // x as the drawn body mesh, NOT at the raw anchor.sx.
  const FRAME_W = 800;
  const FRAME_H = 700;
  const SPRITE_W = 1000; // spriteWidth > frame.w with a non-centered offsetX -> horizontal bake
  const SPRITE_H = 1000;
  const OFFSET_X = 350; // centered would be (1000-800)/2 = 100; 350 shifts the body RIGHT of anchor
  const SCALE = 0.25;

  function hdOffsetXAtlas(): SpriteAtlas {
    return {
      name: 'hd:offx', frameCount: 1, spriteWidth: SPRITE_W, spriteHeight: SPRITE_H, renderScale: SCALE,
      color: { format: 'rgba', width: FRAME_W, height: FRAME_H, bytes: new Uint8Array(FRAME_W * FRAME_H * 4) },
      frames: [{ x: 0, y: 0, w: FRAME_W, h: FRAME_H, offsetX: OFFSET_X, offsetY: 0 }],
    };
  }

  function layerFor(): { body: THREE.Mesh; ring: THREE.LineSegments; hpBar: THREE.Mesh; anchorSx: number; layer: EntityLayer } {
    const atlas = hdOffsetXAtlas();
    const info: EntityTypeInfo = { atlas, isBuilding: true, foundation: { w: 4, h: 4 }, maxHp: 100 };
    const e: EntityView = {
      id: 9, typeId: 1, owner: 0, cellX: 5, cellY: 5, posX: 0, posY: 0,
      facing: 0, turretFacing: 0, hp: 50, state: 0, // damaged + selected -> hp bar drawn
    };
    const world: WorldView = { entitiesInOrder: () => [e], typeName: () => 'HDOFFX' };
    const assets: EntityAssets = {
      typeInfo: () => info,
      houseColor: () => ({ base: 0xffffff, remap: [] } as never),
    };
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, { has: (id) => id === 9 });
    let body: THREE.Mesh | undefined;
    let ring: THREE.LineSegments | undefined;
    let hpBar: THREE.Mesh | undefined;
    for (const o of layer.group.children) {
      if (o instanceof THREE.LineSegments && o.visible) { ring = ring ?? o; continue; }
      if (o instanceof THREE.Mesh && (o.material as THREE.MeshBasicMaterial).map) { body = body ?? o; continue; }
      if (o instanceof THREE.Mesh && Math.abs(o.scale.y - 4) < 1e-6) hpBar = hpBar ?? o; // barH=4 bg
    }
    if (!body || !ring || !hpBar) throw new Error('expected body, ring, and hp bar');
    const anchorSx = cellToScreen(5 + (4 - 1) / 2, 5 + (4 - 1) / 2, 0).sx;
    return { body, ring, hpBar, anchorSx, layer };
  }

  it('the selection RING x equals the drawn BODY x (not the raw anchor.sx)', () => {
    const { body, ring, anchorSx, layer } = layerFor();
    // The body is drawn shifted by the offsetX bake, so its x differs from the raw anchor.
    expect(Math.abs(body.position.x - anchorSx)).toBeGreaterThan(1); // sanity: the bake actually shifts
    expect(ring.position.x).toBeCloseTo(body.position.x, 6);
    layer.dispose();
  });

  it('the HP bar x equals the drawn BODY x (not the raw anchor.sx)', () => {
    const { body, hpBar, layer } = layerFor();
    expect(hpBar.position.x).toBeCloseTo(body.position.x, 6);
    layer.dispose();
  });
});

describe('EntityLayer overlay X-recenter is GATED to HD art — a trimmed UNIT ring stays at its anchor (cycle-9)', () => {
  // A retail SHP UNIT with a per-frame trimmed offsetX (NO renderScale). The body draws shifted by
  // the trim, but the ring/hp-bar are GROUND markers that must stay pinned to the unit's logical
  // anchor — otherwise a walking unit's ring jitters as its facing/walk frame's trim changes.
  it('a trimmed-frame unit draws its ring at the RAW anchor.sx, not the trimmed body centroid', () => {
    const atlas: SpriteAtlas = {
      name: 'unit:trim', frameCount: 1, spriteWidth: 80, spriteHeight: 60, // NO renderScale -> retail SHP
      color: { format: 'rgba', width: 80, height: 60, bytes: new Uint8Array(80 * 60 * 4) },
      // offsetX 5 (centered would be (80-40)/2=20) -> body drawn LEFT of the anchor by (5+20-40)=-15px.
      frames: [{ x: 0, y: 0, w: 40, h: 40, offsetX: 5, offsetY: 10 }],
    };
    const info: EntityTypeInfo = { atlas, isBuilding: false, maxHp: 100 };
    const e: EntityView = {
      id: 3, typeId: 1, owner: 0, cellX: 4, cellY: 4, posX: 4 * 256 + 128, posY: 4 * 256 + 128,
      facing: 0, turretFacing: 0, hp: 100, state: 0,
    };
    const world: WorldView = { entitiesInOrder: () => [e], typeName: () => 'U' };
    const assets: EntityAssets = { typeInfo: () => info, houseColor: () => ({ base: 0xffffff, remap: [] } as never) };
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, { has: (id) => id === 3 });
    let body: THREE.Mesh | undefined; let ring: THREE.LineSegments | undefined;
    for (const o of layer.group.children) {
      if (o instanceof THREE.LineSegments && o.visible) { ring = ring ?? o; continue; }
      if (o instanceof THREE.Mesh && (o.material as THREE.MeshBasicMaterial).map) { body = body ?? o; }
    }
    if (!body || !ring) throw new Error('expected a body and a ring');
    const anchorSx = leptonToScreen(e.posX, e.posY, 0).sx;
    // The ring sits at the RAW anchor (the logical foot), NOT following the trimmed body.
    expect(ring.position.x).toBeCloseTo(anchorSx, 6);
    // And the body IS drawn shifted by the trim (proving the gate matters, not a no-op).
    expect(Math.abs(body.position.x - anchorSx)).toBeGreaterThan(1);
    expect(Math.abs(ring.position.x - body.position.x)).toBeGreaterThan(1); // ring != trimmed body x
    layer.dispose();
  });
});

describe('EntityLayer buildup keys off the SIM spawnTick, not first render sight (round-4 c2)', () => {
  const buAtlas: SpriteAtlas = {
    name: 'bu:mk2', frameCount: 4, spriteWidth: 200, spriteHeight: 200,
    color: { format: 'rgba', width: 800, height: 200, bytes: new Uint8Array(0) },
    frames: [0, 1, 2, 3].map((i) => ({ x: i * 200, y: 0, w: 200, h: 200, offsetX: 0, offsetY: 0 })),
  };
  const hdAtlas: SpriteAtlas = {
    name: 'hd:spawned', frameCount: 1, spriteWidth: 1000, spriteHeight: 1000, renderScale: 0.25,
    color: { format: 'rgba', width: 800, height: 700, bytes: new Uint8Array(0) },
    frames: [{ x: 0, y: 0, w: 800, h: 700, offsetX: 0, offsetY: 0 }],
  };
  const mk = (spawnTick: number | undefined, nowTick: number) => {
    const info: EntityTypeInfo = {
      atlas: hdAtlas, isBuilding: true, foundation: { w: 4, h: 4 }, maxHp: 100,
      buildup: { atlas: buAtlas, ticksPerFrame: 2 },
    };
    const e: EntityView = {
      id: 21, typeId: 1, owner: 0, cellX: 5, cellY: 5, posX: 0, posY: 0,
      facing: 0, turretFacing: 0, hp: 100, state: 0,
      ...(spawnTick !== undefined ? { spawnTick } : {}),
    };
    const world: WorldView = { entitiesInOrder: () => [e], typeName: () => 'HDB', tick: () => nowTick };
    const assets: EntityAssets = { typeInfo: () => info, houseColor: () => ({ base: 0xffffff, remap: [] } as never) };
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, { has: () => false });
    let body: THREE.Mesh | undefined;
    for (const o of layer.group.children) {
      if (o instanceof THREE.Mesh && (o.material as THREE.MeshBasicMaterial).map && o.visible) { body = o; break; }
    }
    const h = body ? body.scale.y : -1;
    layer.dispose();
    return h;
  };
  const FULL_H = 700 * 0.25;

  it('a building placed LONG AGO but first seen NOW draws its full idle body (no buildup replay)', () => {
    // spawnTick 0, first sync at tick 5000 — the reveal (8 ticks) is long over.
    expect(mk(0, 5000)).toBeCloseTo(FULL_H, 3);
  });

  it('a building spawned moments ago still plays the reveal (clipped body)', () => {
    // spawnTick 4999, now 5000 -> reveal step 0 of 4 -> fraction 0.25.
    expect(mk(4999, 5000)).toBeCloseTo(FULL_H * 0.25, 3);
  });

  it('fixtures WITHOUT spawnTick keep the legacy first-seen approximation (replay from now)', () => {
    // No spawnTick: placedTick registers at first sight (5000) -> mid-reveal clip.
    expect(mk(undefined, 5000)).toBeCloseTo(FULL_H * 0.25, 3);
  });
});

describe('EntityLayer buildings never blob — idle AND mid-buildup (round-4 c1)', () => {
  const SW = 1000, FW = 800, OX = 350, SCALE = 0.25;
  const hdAtlas: SpriteAtlas = {
    name: 'hd:noblob', frameCount: 1, spriteWidth: SW, spriteHeight: 1000, renderScale: SCALE,
    color: { format: 'rgba', width: FW, height: 700, bytes: new Uint8Array(0) },
    frames: [{ x: 0, y: 0, w: FW, h: 700, offsetX: OX, offsetY: 0 }],
  };
  const buAtlas: SpriteAtlas = {
    name: 'bu:mk', frameCount: 4, spriteWidth: 200, spriteHeight: 200,
    color: { format: 'rgba', width: 800, height: 200, bytes: new Uint8Array(0) },
    frames: [0, 1, 2, 3].map((i) => ({ x: i * 200, y: 0, w: 200, h: 200, offsetX: 0, offsetY: 0 })),
  };
  const mkWorld = (e: EntityView): WorldView => ({ entitiesInOrder: () => [e], typeName: () => 'HDB' });
  const findVisibleBlob = (layer: EntityLayer): THREE.Mesh | undefined => {
    for (const o of layer.group.children) {
      if (o instanceof THREE.Mesh && !(o.material as THREE.MeshBasicMaterial).map && o.visible) {
        const pos = o.geometry.getAttribute('position');
        if (pos && pos.count > 4) return o;
      }
    }
    return undefined;
  };

  it('idle HD building: body draws, NO blob accompanies it', () => {
    const info: EntityTypeInfo = { atlas: hdAtlas, isBuilding: true, foundation: { w: 4, h: 4 }, maxHp: 100 };
    const e: EntityView = {
      id: 8, typeId: 1, owner: 0, cellX: 5, cellY: 5, posX: 0, posY: 0,
      facing: 0, turretFacing: 0, hp: 100, state: 0,
    };
    const assets: EntityAssets = { typeInfo: () => info, houseColor: () => ({ base: 0xffffff, remap: [] } as never) };
    const layer = new EntityLayer(new TextureCache());
    layer.sync(mkWorld(e), assets, { has: () => false });
    let body: THREE.Mesh | undefined;
    for (const o of layer.group.children) {
      if (o instanceof THREE.Mesh && (o.material as THREE.MeshBasicMaterial).map && o.visible) { body = o; break; }
    }
    expect(body, 'the HD body must still draw').toBeDefined();
    expect(findVisibleBlob(layer), 'no synthetic blob under an idle HD building').toBeUndefined();
    layer.dispose();
  });

  it('mid-buildup HD reveal: NO blob renders before the building has risen (the tick-0 dark ellipse)', () => {
    // The worst read of the old bug: the blob rendered FULL-SIZE from the placement tick,
    // so a giant dark ellipse sat on open ground before any building pixels existed.
    const info: EntityTypeInfo = {
      atlas: hdAtlas, isBuilding: true, foundation: { w: 4, h: 4 }, maxHp: 100,
      buildup: { atlas: buAtlas, ticksPerFrame: 2 },
    };
    const e: EntityView = {
      id: 9, typeId: 1, owner: 0, cellX: 5, cellY: 5, posX: 0, posY: 0,
      facing: 0, turretFacing: 0, hp: 100, state: 0,
    };
    const assets: EntityAssets = { typeInfo: () => info, houseColor: () => ({ base: 0xffffff, remap: [] } as never) };
    // world.tick()=0: the first sync registers placedTick=0 AND draws reveal tick 0
    // (buildupReveal(0,0,...).building === true, fraction 0.25 — genuinely mid-reveal).
    const world: WorldView = { entitiesInOrder: () => [e], typeName: () => 'HDB', tick: () => 0 };
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, { has: () => false });
    // Prove the reveal branch actually ran: the body quad must be height-clipped (scale.y
    // is a quarter of the full drawn height), not the full idle body.
    let body: THREE.Mesh | undefined;
    for (const o of layer.group.children) {
      if (o instanceof THREE.Mesh && (o.material as THREE.MeshBasicMaterial).map && o.visible) { body = o; break; }
    }
    expect(body, 'reveal body must draw').toBeDefined();
    expect(body!.scale.y).toBeCloseTo(700 * SCALE * 0.25, 3); // clipped to fraction 0.25
    expect(findVisibleBlob(layer), 'no blob during the HD construction reveal').toBeUndefined();
    layer.dispose();
  });
});

describe('revealSubFrame (HD-body bottom-up construction clip)', () => {
  const f = { y: 10, h: 40, offsetY: 5 };
  const atlas = { spriteHeight: 100, color: { height: 512 } };

  it('reveal===1 reproduces the FULL-frame draw exactly (bit-identical non-reveal path)', () => {
    const r = revealSubFrame(f, atlas, 1, 0, 1);
    expect(r.scaleY).toBeCloseTo(40, 9); // f.h * scale
    expect(r.v0).toBeCloseTo(10 / 512, 9); // f.y / atlasHeight
    // Full-frame center per drawnSpriteTop - h*s/2.
    const fullCenter = drawnSpriteTop(0, f, atlas, 1) - (40 * 1) / 2;
    expect(r.centerYUp).toBeCloseTo(fullCenter, 9);
  });

  it('reveal===0.5 halves the drawn height, shows the BOTTOM half, and pins the base edge', () => {
    const full = revealSubFrame(f, atlas, 1, 0, 1);
    const half = revealSubFrame(f, atlas, 1, 0, 0.5);
    expect(half.scaleY).toBeCloseTo(20, 9); // half the height
    // Visible sub-rect starts halfway down the frame: v0 = (f.y + f.h*0.5)/atlasHeight.
    expect(half.v0).toBeCloseTo((10 + 40 * 0.5) / 512, 9);
    // BASE edge (center - height/2) is identical to the full frame's base edge — it does not move.
    const fullBase = full.centerYUp - full.scaleY / 2;
    const halfBase = half.centerYUp - half.scaleY / 2;
    expect(halfBase).toBeCloseTo(fullBase, 9);
  });

  it('clamps out-of-range reveal to [0,1]', () => {
    expect(revealSubFrame(f, atlas, 1, 0, 2).scaleY).toBeCloseTo(revealSubFrame(f, atlas, 1, 0, 1).scaleY, 9);
    expect(revealSubFrame(f, atlas, 1, 0, -1).scaleY).toBeCloseTo(0, 9);
  });
});

describe('EntityLayer hp bar / cargo pips register to TRIMMED SHP frames (cycle-8 FIX 1)', () => {
  // Repro: real RA2 SHP frames are trimmed to a non-zero offsetY inside a larger spriteHeight box.
  // The old overlay math keyed the bar off anchor.sy and the TRIMMED frame height alone, assuming
  // the anchor was the sprite's vertical CENTER — so the bar landed ON the sprite (offsetY small)
  // or floated in the sky (offsetY large). The fixed math routes both the body and the overlays
  // through drawnSpriteTop, so the bar always sits exactly HP_BAR_MARGIN above the DRAWN top edge.

  /** A single-frame trimmed-SHP atlas: frame h < spriteHeight, positioned by offsetY. */
  function trimmedAtlas(spriteHeight: number, h: number, offsetY: number): SpriteAtlas {
    return {
      name: 'trim',
      frameCount: 1,
      spriteWidth: 60,
      spriteHeight,
      color: { format: 'rgba', width: 60, height: spriteHeight, bytes: new Uint8Array(60 * spriteHeight * 4) },
      frames: [{ x: 0, y: 0, w: 60, h, offsetX: 0, offsetY }],
    };
  }

  /** Draw one damaged unit and return {body, hpBar} meshes (bar bg = unmapped 4px-tall quad). */
  function drawBodyAndBar(atlas: SpriteAtlas): { body: THREE.Mesh; hpBar: THREE.Mesh } {
    const info: EntityTypeInfo = { atlas, isBuilding: false, maxHp: 100 };
    const e: EntityView = {
      id: 1, typeId: 1, owner: 0, cellX: 3, cellY: 3, posX: 0, posY: 0,
      facing: 0, turretFacing: 0, hp: 50, state: 0, // damaged -> hp bar drawn
    };
    const world: WorldView = { entitiesInOrder: () => [e], typeName: () => 'TRIM' };
    const assets: EntityAssets = {
      typeInfo: () => info,
      houseColor: () => ({ base: 0xffffff, remap: [] } as never),
    };
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, { has: () => false });
    let body: THREE.Mesh | undefined;
    let hpBar: THREE.Mesh | undefined;
    for (const o of layer.group.children) {
      if (!(o instanceof THREE.Mesh)) continue;
      if ((o.material as THREE.MeshBasicMaterial).map) { body = body ?? o; continue; }
      // hp bar background: the 4px-tall quad at HP_BAR_MIN_W width (60px frame -> 30px min bar).
      if (Math.abs(o.scale.y - 4) < 1e-6 && Math.abs(o.scale.x - HP_BAR_MIN_W) < 1e-6) hpBar = hpBar ?? o;
    }
    if (!body || !hpBar) throw new Error('expected a body mesh and an hp bar');
    layer.dispose();
    return { body, hpBar };
  }

  it('top-trimmed frame (offsetY=5): bar sits HP_BAR_MARGIN above the drawn top, NOT inside the sprite', () => {
    const { body, hpBar } = drawBodyAndBar(trimmedAtlas(100, 40, 5));
    const spriteTopY = body.position.y + body.scale.y / 2; // +Y-up top edge of the DRAWN frame
    const gap = hpBar.position.y - spriteTopY;
    // Old bug: bar keyed off frameH/2 alone -> ~17px INSIDE the sprite (gap negative). Now exactly
    // the margin above the drawn top.
    expect(gap).toBeCloseTo(HP_BAR_MARGIN, 6);
    expect(gap).toBeGreaterThan(0); // never on/inside the art
  });

  it('bottom-trimmed frame (offsetY=60): bar sits HP_BAR_MARGIN above the drawn top, NOT floating', () => {
    const { body, hpBar } = drawBodyAndBar(trimmedAtlas(100, 40, 60));
    const spriteTopY = body.position.y + body.scale.y / 2;
    const gap = hpBar.position.y - spriteTopY;
    // Old bug: bar floated ~38px above the drawn top (keyed off the box, not the frame). Now margin.
    expect(gap).toBeCloseTo(HP_BAR_MARGIN, 6);
  });
});

describe('EntityLayer idle structure animation (loopFrame overlay)', () => {
  /** A tiny building body atlas: 2 body frames + 2 shadow frames (shadowFrameBase=2). */
  function bodyAtlas(): SpriteAtlas {
    return {
      name: 'bld',
      frameCount: 4,
      spriteWidth: 20,
      spriteHeight: 20,
      color: { format: 'rgba', width: 80, height: 20, bytes: new Uint8Array(80 * 20 * 4) },
      frames: Array.from({ length: 4 }, () => ({ x: 0, y: 0, w: 20, h: 20, offsetX: 0, offsetY: 0 })),
      shadowFrameBase: 2,
    };
  }
  /**
   * An active-anim overlay atlas with 3 color frames whose WIDTHS encode the frame index
   * (frame i is (30+i) px wide) so a drawn overlay mesh reveals WHICH loop frame it used.
   * shadowFrameBase=3 -> 3 colour frames (no shadow half here).
   */
  function animAtlas(): SpriteAtlas {
    return {
      name: 'bld_a',
      frameCount: 3,
      spriteWidth: 20,
      spriteHeight: 20,
      color: { format: 'rgba', width: 96, height: 20, bytes: new Uint8Array(96 * 20 * 4) },
      frames: [
        { x: 0, y: 0, w: 30, h: 20, offsetX: 0, offsetY: 0 },
        { x: 32, y: 0, w: 31, h: 20, offsetX: 0, offsetY: 0 },
        { x: 64, y: 0, w: 32, h: 20, offsetX: 0, offsetY: 0 },
      ],
      shadowFrameBase: 3,
    };
  }

  /**
   * A single-frame HD body atlas (carries a renderScale, as hdBuildings.ts produces): a large
   * source frame the render layer shrinks to the SHP footprint. Its DRAWN width is
   * trimmedW * renderScale, decoupled from the retail body's 20px box.
   */
  function hdBodyAtlas(): SpriteAtlas {
    const trimmedW = 900, trimmedH = 900, renderScale = 240 / trimmedW; // 4x4-ish -> 240px
    return {
      name: 'hdbld',
      frameCount: 1,
      spriteWidth: trimmedW,
      spriteHeight: trimmedH,
      color: { format: 'rgba', width: trimmedW, height: trimmedH, bytes: new Uint8Array(trimmedW * trimmedH * 4) },
      frames: [{ x: 0, y: 0, w: trimmedW, h: trimmedH, offsetX: 0, offsetY: 0 }],
      renderScale,
    };
  }

  /** Draw one building (retail or HD body) with an idleAnim overlay; return mapped-mesh widths. */
  function overlayWidthsAt(tick: number, hdBody = false): number[] {
    const info: EntityTypeInfo = {
      atlas: hdBody ? hdBodyAtlas() : bodyAtlas(),
      isBuilding: true,
      foundation: { w: 1, h: 1 },
      maxHp: 100,
      idleAnim: { atlas: animAtlas(), ticksPerFrame: 2 },
    };
    const e: EntityView = {
      id: 1, typeId: 1, owner: 0, cellX: 3, cellY: 3, posX: 0, posY: 0,
      facing: 0, turretFacing: 0, hp: 100, state: 0,
    };
    const world: WorldView = {
      entitiesInOrder: () => [e],
      typeName: () => 'BLD',
      tick: () => tick,
    };
    const assets: EntityAssets = {
      typeInfo: () => info,
      houseColor: () => ({ base: 0xffffff, remap: [] } as never),
    };
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, { has: () => false });
    const widths: number[] = [];
    for (const o of layer.group.children) {
      if (o instanceof THREE.Mesh && (o.material as THREE.MeshBasicMaterial).map) widths.push(o.scale.x);
    }
    layer.dispose();
    return widths;
  }

  it('draws the overlay in addition to the body (running structure animates)', () => {
    // Mapped meshes include the 20px body (+ its baked shadow frame) AND one of the
    // 30/31/32px overlay frames — the overlay is present, so the structure is not static.
    const widths = overlayWidthsAt(0);
    expect(widths).toContain(20); // body (and shadow, both 20px)
    expect(widths.some((w) => w >= 30)).toBe(true); // an overlay frame
    // Exactly one overlay-width mesh (the single anim overlay), atop the body/shadow.
    expect(widths.filter((w) => w >= 30).length).toBe(1);
  });

  it('advances the overlay loop frame on the render clock (loopFrame wired, not dead)', () => {
    // ticksPerFrame=2, 3 frames: tick 0->frame0(30px), tick 2->frame1(31px), tick 4->frame2(32px),
    // tick 6->frame0 (wraps). The overlay width tracks the loop -> loopFrame is live.
    const overlay = (t: number) => overlayWidthsAt(t).find((w) => w >= 30);
    expect(overlay(0)).toBe(30);
    expect(overlay(2)).toBe(31);
    expect(overlay(4)).toBe(32);
    expect(overlay(6)).toBe(30); // wrapped
  });

  it('SUPPRESSES the retail _A overlay over an HD body (P1: misaligned floating anim)', () => {
    // The RETAIL _A overlay (renderScale absent, ~20-32px box) aligns only to the RETAIL body
    // box; over an HD body (renderScale-mapped ~240px box) it shares only the ground anchor and
    // floats detached. With no HD-corresponding feature to pin it, the overlay is suppressed.
    // A retail body (control) still draws exactly one overlay frame (>=30px); the HD body draws
    // NONE. If the suppression guard is removed (mutation), the HD case regains an overlay and
    // this fails.
    // The overlay frames are 30/31/32px (scale-1 SHP). Isolate that band so the HD body's own
    // 240px sprite is NOT mistaken for an overlay.
    const isOverlay = (w: number) => w >= 30 && w < 40;
    const retailOverlays = overlayWidthsAt(0, false).filter(isOverlay);
    const hdOverlays = overlayWidthsAt(0, true).filter(isOverlay);
    expect(retailOverlays.length).toBe(1); // retail: overlay drawn (unchanged behaviour)
    expect(hdOverlays.length).toBe(0); // HD: overlay suppressed (no floating anim)
    // The HD body itself still draws (its 240px sprite is present) — only the overlay is gone.
    expect(overlayWidthsAt(0, true).some((w) => Math.abs(w - 240) < 1e-3)).toBe(true);
  });

  it('overlay box, when drawn (retail body), matches the body box scale (ratio ~1, not HD-mismatched)', () => {
    // Pin the overlay's drawn box vs the body box: on a RETAIL body the overlay draws at the
    // SAME box scale as the body (both scale-1 SHP), so overlay/body drawn-width ratio is order-1
    // (here 30..32 / 20). It is NOT the ~240/20 = 12x mismatch an HD body would impose — which is
    // exactly why the HD case is suppressed above rather than drawn at a wrong scale.
    const widths = overlayWidthsAt(0, false);
    const bodyW = widths.find((w) => Math.abs(w - 20) < 1e-6);
    const overlayW = widths.find((w) => w >= 30);
    expect(bodyW).toBeDefined();
    expect(overlayW).toBeDefined();
    const ratio = (overlayW as number) / (bodyW as number);
    expect(ratio).toBeGreaterThan(0.5);
    expect(ratio).toBeLessThan(2); // order-1 alignment, not a 12x HD-box mismatch
  });
});

describe('bodyUsesHdArt (HD-vs-retail body discriminator)', () => {
  function atlasWith(renderScale?: number): SpriteAtlas {
    return {
      name: 'x', frameCount: 1, spriteWidth: 10, spriteHeight: 10,
      color: { format: 'rgba', width: 10, height: 10, bytes: new Uint8Array(400) },
      frames: [{ x: 0, y: 0, w: 10, h: 10, offsetX: 0, offsetY: 0 }],
      ...(renderScale !== undefined ? { renderScale } : {}),
    };
  }
  it('is true only when a real (non-1) renderScale is present', () => {
    expect(bodyUsesHdArt(atlasWith(0.25))).toBe(true); // HD art shrunk to footprint
    expect(bodyUsesHdArt(atlasWith(2))).toBe(true);
  });
  it('is false for a retail SHP (no renderScale) or an explicit 1', () => {
    expect(bodyUsesHdArt(atlasWith())).toBe(false); // retail SHP: draws 1:1
    expect(bodyUsesHdArt(atlasWith(1))).toBe(false); // explicit no-op scale
  });
});

describe('EntityLayer mesh pooling (no per-frame geometry/material churn)', () => {
  /** A static two-entity world: a full-hp building + a selected damaged unit. */
  function staticWorld(): { world: WorldView; assets: EntityAssets; selection: { has: (id: number) => boolean } } {
    const bld: SpriteAtlas = {
      name: 'bld', frameCount: 2, spriteWidth: 40, spriteHeight: 40,
      color: { format: 'rgba', width: 80, height: 40, bytes: new Uint8Array(80 * 40 * 4) },
      frames: Array.from({ length: 2 }, () => ({ x: 0, y: 0, w: 40, h: 40, offsetX: 0, offsetY: 0 })),
    };
    const unit: SpriteAtlas = {
      name: 'unit', frameCount: 1, spriteWidth: 20, spriteHeight: 20,
      color: { format: 'rgba', width: 20, height: 20, bytes: new Uint8Array(20 * 20 * 4) },
      frames: [{ x: 0, y: 0, w: 20, h: 20, offsetX: 0, offsetY: 0 }],
    };
    const eBld: EntityView = { id: 1, typeId: 1, owner: 0, cellX: 3, cellY: 3, posX: 0, posY: 0, facing: 0, turretFacing: 0, hp: 100, state: 0 };
    const eUnit: EntityView = { id: 2, typeId: 2, owner: 0, cellX: 6, cellY: 6, posX: 6 * 256, posY: 6 * 256, facing: 0, turretFacing: 0, hp: 40, state: 0 };
    const world: WorldView = { entitiesInOrder: () => [eBld, eUnit], typeName: (t) => (t === 1 ? 'BLD' : 'UNIT'), tick: () => 0 };
    const assets: EntityAssets = {
      typeInfo: (n) => (n === 'BLD'
        ? { atlas: bld, isBuilding: true, foundation: { w: 1, h: 1 }, maxHp: 100 }
        : { atlas: unit, isBuilding: false, maxHp: 100 }),
      houseColor: () => ({ base: 0xffffff, remap: [] } as never),
    };
    return { world, assets, selection: { has: (id: number) => id === 2 } };
  }

  it('reuses the SAME mesh/geometry/material objects across two syncs of a static world', () => {
    const { world, assets, selection } = staticWorld();
    const layer = new EntityLayer(new TextureCache());

    layer.sync(world, assets, selection);
    const snap1 = layer.group.children.map((o) => ({
      obj: o,
      geom: (o as THREE.Mesh).geometry,
      mat: (o as THREE.Mesh).material,
    }));
    const count1 = layer.group.children.length;

    layer.sync(world, assets, selection);
    const count2 = layer.group.children.length;

    // Same number of scene objects, and every object/geometry/material is IDENTITY-stable
    // (pooled + mutated in place, not disposed + recreated). If the fix is reverted to
    // per-frame allocation this fails: the child list is rebuilt with fresh objects.
    expect(count2).toBe(count1);
    for (const s of snap1) {
      expect(layer.group.children.includes(s.obj)).toBe(true);
      expect((s.obj as THREE.Mesh).geometry).toBe(s.geom);
      expect((s.obj as THREE.Mesh).material).toBe(s.mat);
    }
    layer.dispose();
  });

  it('hides surplus meshes (visible=false) instead of disposing when the world shrinks', () => {
    const { world, assets, selection } = staticWorld();
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, selection);
    const busyChildren = layer.group.children.slice();

    // Empty world: no entities to draw. Pooled meshes must remain (identity kept) but hidden.
    const empty: WorldView = { entitiesInOrder: () => [], typeName: () => undefined, tick: () => 0 };
    layer.sync(empty, assets, selection);
    expect(layer.group.children.length).toBe(busyChildren.length); // pool not torn down
    for (const o of busyChildren) expect((o as THREE.Object3D).visible).toBe(false);
    layer.dispose();
  });
});

// ---------------------------------------------------------------------------
// Buildup one-shot vs fog re-scout: an enemy building that fogs OUT of view and is
// re-scouted later must show its idle BODY, not replay the buildup from frame 0.
// The placement tick is keyed on the building EXISTING (recorded even while fogged,
// forgotten only on death), never on visibility.
// ---------------------------------------------------------------------------

describe('EntityLayer buildup one-shot across fog re-scout (replay regression)', () => {
  // Distinguish which atlas was drawn by the DRAWN WIDTH (mesh.scale.x = frame.w):
  // buildup frames are 50 wide, the idle body frame is 30 wide.
  const BUILDUP_W = 50;
  const BODY_W = 30;

  function atlasOfWidth(name: string, frameCount: number, w: number): SpriteAtlas {
    return {
      name, frameCount, spriteWidth: w, spriteHeight: 40,
      color: { format: 'rgba', width: w, height: 40, bytes: new Uint8Array(w * 40 * 4) },
      frames: Array.from({ length: frameCount }, () => ({ x: 0, y: 0, w, h: 40, offsetX: 0, offsetY: 0 })),
    };
  }

  /** Widths of the VISIBLE textured sprite meshes drawn by the last sync. */
  function drawnWidths(layer: EntityLayer): number[] {
    const ws: number[] = [];
    for (const o of layer.group.children) {
      if (o instanceof THREE.Mesh && o.visible && (o.material as THREE.MeshBasicMaterial).map) {
        ws.push(o.scale.x);
      }
    }
    return ws;
  }

  function makeFixture() {
    const info: EntityTypeInfo = {
      atlas: atlasOfWidth('body', 1, BODY_W),
      isBuilding: true,
      foundation: { w: 1, h: 1 },
      maxHp: 100,
      buildup: { atlas: atlasOfWidth('mk', 4, BUILDUP_W), ticksPerFrame: 1 }, // plays ticks 0..3
    };
    // An ENEMY building (owner 1, local player 0) so the fog gate applies to it.
    const e: EntityView = {
      id: 7, typeId: 1, owner: 1, cellX: 4, cellY: 4, posX: 0, posY: 0,
      facing: 0, turretFacing: 0, hp: 100, state: 0,
    };
    let tick = 0;
    const world: WorldView = { entitiesInOrder: () => [e], typeName: () => 'BLD', tick: () => tick };
    const assets: EntityAssets = {
      typeInfo: () => info,
      houseColor: () => ({ base: 0xffffff, remap: [] } as never),
    };
    let cell = FogCellState.Visible;
    const fog: FogView = { width: 32, height: 32, enabled: true, cellState: () => cell };
    return {
      world, assets, fog,
      setTick: (t: number) => { tick = t; },
      setCell: (s: FogCellState) => { cell = s; },
    };
  }

  it('re-scouted building shows its BODY frame, not buildup frame 0 (one-shot never replays)', () => {
    const { world, assets, fog, setTick, setCell } = makeFixture();
    const layer = new EntityLayer(new TextureCache());
    const none = { has: () => false };

    // Tick 0, in sight at placement: the buildup one-shot plays (frame 0 of the MK atlas).
    layer.sync(world, assets, none, fog, 0);
    expect(drawnWidths(layer), 'freshly-placed building plays its buildup').toEqual([BUILDUP_W]);

    // Tick 10, still in sight: buildup (4 frames @ 1 tick) is long over -> idle body.
    setTick(10);
    layer.sync(world, assets, none, fog, 0);
    expect(drawnWidths(layer), 'buildup finished -> body').toEqual([BODY_W]);

    // Tick 12: the building FOGS OUT of view (explored, not visible) -> not drawn at all.
    setCell(FogCellState.Explored);
    setTick(12);
    layer.sync(world, assets, none, fog, 0);
    expect(drawnWidths(layer), 'fogged-out enemy building is hidden').toEqual([]);

    // Tick 20: RE-SCOUTED. It must render its idle BODY immediately. MUTATION-QUALITY:
    // revert the fix (prune placedTick from the liveBuildings set built AFTER the fog gate,
    // so a merely-fogged building loses its tick and re-seeds to "now" on re-sight) and this
    // draws BUILDUP_W (the one-shot replays from frame 0) — failing here.
    setCell(FogCellState.Visible);
    setTick(20);
    layer.sync(world, assets, none, fog, 0);
    expect(drawnWidths(layer), 're-scout shows the body, never a buildup replay').toEqual([BODY_W]);

    layer.dispose();
  });

  it('a building first scouted LONG after placement never plays a late buildup', () => {
    const { world, assets, fog, setTick, setCell } = makeFixture();
    const layer = new EntityLayer(new TextureCache());
    const none = { has: () => false };

    // Ticks 0..8: the building exists but has never been in sight (unexplored shroud).
    setCell(FogCellState.Unexplored);
    for (const t of [0, 4, 8]) {
      setTick(t);
      layer.sync(world, assets, none, fog, 0);
    }
    expect(drawnWidths(layer)).toEqual([]);

    // Tick 30: first sighted, well past the buildup window (placed at render-tick 0) ->
    // the body draws, not a from-scratch buildup (RA2: you never see an old enemy
    // structure "construct itself" when you first scout it).
    setCell(FogCellState.Visible);
    setTick(30);
    layer.sync(world, assets, none, fog, 0);
    expect(drawnWidths(layer)).toEqual([BODY_W]);

    // A dead building IS forgotten: kill it, sync (prunes), and confirm no draw.
    const deadWorld: WorldView = {
      entitiesInOrder: () => [{ ...([...world.entitiesInOrder()][0]!), state: 2 } as EntityView],
      typeName: () => 'BLD',
      tick: () => 31,
    };
    layer.sync(deadWorld, assets, none, fog, 0);
    expect(drawnWidths(layer)).toEqual([]);

    layer.dispose();
  });
});

// ---------------------------------------------------------------------------
// BUILDUP shadow-half clamp: a real *MK buildup atlas packs shadow silhouettes in its
// second half (shadowFrameBase = frameCount/2). The one-shot must play ONLY the body
// frames [0..base) — playing over the full frameCount would render the shadow frames as
// flat full-opacity ghost bodies for the back half of the buildup.
// ---------------------------------------------------------------------------

describe('EntityLayer buildup clamps the one-shot to the body frames (no ghost-shadow bodies)', () => {
  const BODY_FRAMES = 31; // shadowFrameBase
  const TOTAL = 62; // frameCount (body + shadow half)
  const BODY_FRAME_W = 50; // body frames 0..30
  const SHADOW_FRAME_W = 99; // shadow frames 31..61 — a value that must NEVER appear as a body
  const IDLE_W = 30;

  /** A buildup atlas with a POPULATED shadow half: frames 0..30 are BODY_FRAME_W wide,
   *  frames 31..61 are SHADOW_FRAME_W wide, so the drawn body width tells which half played. */
  function shadowHalfBuildup(): SpriteAtlas {
    return {
      name: 'mk', frameCount: TOTAL, spriteWidth: 100, spriteHeight: 40, shadowFrameBase: BODY_FRAMES,
      color: { format: 'rgba', width: 100, height: 40, bytes: new Uint8Array(100 * 40 * 4) },
      frames: Array.from({ length: TOTAL }, (_, i) => ({
        x: 0, y: 0, w: i < BODY_FRAMES ? BODY_FRAME_W : SHADOW_FRAME_W, h: 20, offsetX: 0, offsetY: 0,
      })),
    };
  }

  function idleAtlas(): SpriteAtlas {
    return {
      name: 'body', frameCount: 1, spriteWidth: IDLE_W, spriteHeight: 40,
      color: { format: 'rgba', width: IDLE_W, height: 40, bytes: new Uint8Array(IDLE_W * 40 * 4) },
      frames: [{ x: 0, y: 0, w: IDLE_W, h: 40, offsetX: 0, offsetY: 0 }],
    };
  }

  function fixture() {
    const info: EntityTypeInfo = {
      atlas: idleAtlas(),
      isBuilding: true,
      foundation: { w: 1, h: 1 },
      maxHp: 100,
      buildup: { atlas: shadowHalfBuildup(), ticksPerFrame: 1 },
    };
    const e: EntityView = {
      id: 9, typeId: 1, owner: 0, cellX: 4, cellY: 4, posX: 0, posY: 0,
      facing: 0, turretFacing: 0, hp: 100, state: 0,
    };
    const assets: EntityAssets = {
      typeInfo: () => info,
      houseColor: () => ({ base: 0xffffff, remap: [] } as never),
    };
    return { assets, e };
  }

  /** Widths of the opacity-1 (BODY, not shadow) mapped meshes drawn this sync. */
  function bodyWidths(layer: EntityLayer): number[] {
    const ws: number[] = [];
    for (const o of layer.group.children) {
      if (!(o instanceof THREE.Mesh) || !o.visible) continue;
      const m = o.material as THREE.MeshBasicMaterial;
      if (m.map && m.opacity === 1) ws.push(o.scale.x);
    }
    return ws;
  }

  it('never draws a shadow-half frame as a body during the buildup, and runs BODY_FRAMES frames', () => {
    const { assets, e } = fixture();
    const layer = new EntityLayer(new TextureCache());
    const none = { has: () => false };

    // Every tick of the buildup window: the drawn BODY frame width is always a body-frame
    // width, NEVER the shadow-frame width. MUTATION-QUALITY: reverting the fix (playing over
    // atlas.frameCount instead of buildingBodyFrames) plays frames 31..61 for ticks 31..61 —
    // those are SHADOW_FRAME_W wide, so this assertion fails at tick 31.
    for (let t = 0; t < BODY_FRAMES; t++) {
      const world: WorldView = { entitiesInOrder: () => [e], typeName: () => 'BLD', tick: () => t };
      layer.sync(world, assets, none, undefined, 0);
      const bodies = bodyWidths(layer);
      expect(bodies, `tick ${t}: exactly one buildup body drawn`).toEqual([BODY_FRAME_W]);
      expect(bodies).not.toContain(SHADOW_FRAME_W);
    }

    // The one-shot spans exactly BODY_FRAMES frames at ticksPerFrame=1: at tick === BODY_FRAMES
    // it is finished and the IDLE body draws. MUTATION guard: with the full-frameCount duration
    // the buildup would still be playing here (a 99-wide shadow ghost), not the idle body.
    const doneWorld: WorldView = { entitiesInOrder: () => [e], typeName: () => 'BLD', tick: () => BODY_FRAMES };
    layer.sync(doneWorld, assets, none, undefined, 0);
    expect(bodyWidths(layer), 'buildup over -> idle body draws').toEqual([IDLE_W]);

    layer.dispose();
  });

  it('draws the buildup shadow half as a translucent pass (shadow, not a body)', () => {
    const { assets, e } = fixture();
    const layer = new EntityLayer(new TextureCache());
    const none = { has: () => false };

    // Tick 0 plays body frame 0 (shadow frame 0+31=31). A translucent black-tinted mapped mesh
    // (opacity < 1) is the shadow pass; its width is the SHADOW frame width. This asserts the
    // buildup casts a shadow like the idle body rather than drawing nothing under it.
    const world: WorldView = { entitiesInOrder: () => [e], typeName: () => 'BLD', tick: () => 0 };
    layer.sync(world, assets, none, undefined, 0);
    let shadowMeshes = 0;
    for (const o of layer.group.children) {
      if (!(o instanceof THREE.Mesh) || !o.visible) continue;
      const m = o.material as THREE.MeshBasicMaterial;
      if (m.map && m.opacity < 1 && m.color.getHex() === 0x000000 && o.scale.x === SHADOW_FRAME_W) shadowMeshes++;
    }
    expect(shadowMeshes, 'buildup draws its baked shadow-half frame as a shadow pass').toBe(1);

    layer.dispose();
  });
});

// ---------------------------------------------------------------------------
// HP bar gate: damaged OR selected draws a bar; a full-hp UNSELECTED entity draws none.
// The bar is the small unmapped quad with scale.y === barH (4) and scale.x in the 30px bar band.
// ---------------------------------------------------------------------------

describe('EntityLayer HP bar gate (damaged OR selected)', () => {
  function unitAtlas(): SpriteAtlas {
    return {
      name: 'u', frameCount: 1, spriteWidth: 20, spriteHeight: 20,
      color: { format: 'rgba', width: 20, height: 20, bytes: new Uint8Array(20 * 20 * 4) },
      frames: [{ x: 0, y: 0, w: 20, h: 20, offsetX: 0, offsetY: 0 }],
    };
  }
  /** Count the hp-bar meshes (unmapped quads sized ~30x4) drawn for one unit at (hp, selected). */
  function hpBarCount(hp: number, selected: boolean): number {
    const atlas = unitAtlas();
    const info: EntityTypeInfo = { atlas, isBuilding: false, maxHp: 100 };
    const e: EntityView = {
      id: 5, typeId: 1, owner: 0, cellX: 2, cellY: 2, posX: 512, posY: 512,
      facing: 0, turretFacing: 0, hp, state: 0,
    };
    const world: WorldView = { entitiesInOrder: () => [e], typeName: () => 'U' };
    const assets: EntityAssets = {
      typeInfo: () => info,
      houseColor: () => ({ base: 0xffffff, remap: [] } as never),
    };
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, { has: (id) => selected && id === 5 });
    let bars = 0;
    for (const o of layer.group.children) {
      if (!(o instanceof THREE.Mesh) || !o.visible) continue;
      if ((o.material as THREE.MeshBasicMaterial).map) continue; // skip body/shadow-with-map
      if (Math.abs(o.scale.y - 4) < 1e-6 && o.scale.x > 0 && o.scale.x <= 30) bars++;
    }
    layer.dispose();
    return bars;
  }

  it('draws the bar (bg + fg) for a DAMAGED unit even when unselected', () => {
    expect(hpBarCount(40, false)).toBe(2); // background + colored fill
  });

  it('draws the bar for a FULL-HP unit when it is SELECTED (regression: bar only on damage)', () => {
    // The gate is frac<1 || selected. A full-hp selected unit gets a bar so you can read the
    // health of everything you've selected. Mutation: drop the `|| selected` term -> 0 bars here.
    expect(hpBarCount(100, true)).toBe(2);
  });

  it('draws NO bar for a full-hp UNSELECTED unit', () => {
    expect(hpBarCount(100, false)).toBe(0);
  });
});

describe('filledCargoPips (cycle-4 P2-7: honest load boundaries)', () => {
  it('lights >=1 pip for ANY non-zero cargo, and the LAST pip only when truly full', () => {
    const N = CARGO_PIP_COUNT; // 5
    expect(filledCargoPips(0, 40, N)).toBe(0); // empty -> empty row
    expect(filledCargoPips(40, 40, N)).toBe(N); // truly full -> every pip
    // Partial: floor(cargo/cap * N), clamped to [1, N-1].
    expect(filledCargoPips(20, 40, N)).toBe(2); // floor(2.5) = 2
    expect(filledCargoPips(16, 40, N)).toBe(2); // floor(2.0) = 2
    expect(filledCargoPips(8, 40, N)).toBe(1); // floor(1.0) = 1
  });

  it('a SINGLE bail lights exactly one pip (was 0 under round — the bug)', () => {
    // 1/40 * 5 = 0.125 -> round would give 0 (empty row while carrying ore). Must be >= 1.
    expect(filledCargoPips(1, 40, CARGO_PIP_COUNT)).toBe(1);
    expect(filledCargoPips(3, 40, CARGO_PIP_COUNT)).toBe(1); // 0.375 -> 1
    expect(filledCargoPips(4, 40, CARGO_PIP_COUNT)).toBe(1); // 0.5 -> 1
  });

  it('a capacity-1 load lights N-1 pips, NOT the full row (was N under round — the bug)', () => {
    // 39/40 * 5 = 4.875 -> round would give 5 (looks full before it is). Must cap at N-1 = 4.
    expect(filledCargoPips(39, 40, CARGO_PIP_COUNT)).toBe(4);
    // Even one bail short of full stays below full for any capacity.
    expect(filledCargoPips(99, 100, CARGO_PIP_COUNT)).toBe(4);
  });

  it('full exactly at capacity fills every pip', () => {
    expect(filledCargoPips(40, 40, CARGO_PIP_COUNT)).toBe(CARGO_PIP_COUNT);
  });

  it('never exceeds N even for an overfull load', () => {
    expect(filledCargoPips(80, 40, CARGO_PIP_COUNT)).toBe(CARGO_PIP_COUNT);
  });

  it('is 0 for a degenerate capacity or non-positive/non-finite cargo', () => {
    expect(filledCargoPips(10, 0, CARGO_PIP_COUNT)).toBe(0);
    expect(filledCargoPips(10, -5, CARGO_PIP_COUNT)).toBe(0);
    expect(filledCargoPips(-1, 40, CARGO_PIP_COUNT)).toBe(0);
    expect(filledCargoPips(NaN, 40, CARGO_PIP_COUNT)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Cargo pips: a SELECTED harvester shows a CARGO_PIP_COUNT-pip row (filled amber by load).
// Pips are the small unmapped quads with scale.y === 3 (distinct from the 4px hp bar).
// ---------------------------------------------------------------------------

describe('EntityLayer cargo pips (selected harvester)', () => {
  function harvAtlas(): SpriteAtlas {
    return {
      name: 'harv', frameCount: 1, spriteWidth: 24, spriteHeight: 24,
      color: { format: 'rgba', width: 24, height: 24, bytes: new Uint8Array(24 * 24 * 4) },
      frames: [{ x: 0, y: 0, w: 24, h: 24, offsetX: 0, offsetY: 0 }],
    };
  }
  /** Draw one harvester and return its pip meshes (scale.y===3) with a captured color hex.
   *  cycle-5 P1-1: `owner`/`localPlayer` (default 0/0 = own) let the enemy-pip gate be probed. */
  function pipMeshes(opts: {
    selected: boolean;
    isHarvester: boolean;
    cargo: number | undefined;
    capacity: number;
    withAccessor?: boolean;
    owner?: number;
    localPlayer?: number;
  }): { hex: number }[] {
    const atlas = harvAtlas();
    const info: EntityTypeInfo = {
      atlas, isBuilding: false, maxHp: 100,
      ...(opts.isHarvester ? { isHarvester: true, harvesterCapacity: opts.capacity } : {}),
    };
    const e: EntityView = {
      id: 9, typeId: 1, owner: opts.owner ?? 0, cellX: 2, cellY: 2, posX: 512, posY: 512,
      facing: 0, turretFacing: 0, hp: 100, state: 0,
    };
    const world: WorldView = {
      entitiesInOrder: () => [e],
      typeName: () => 'HARV',
      ...(opts.withAccessor === false ? {} : { harvesterCargo: (id: number) => (id === 9 ? opts.cargo : undefined) }),
    };
    const assets: EntityAssets = {
      typeInfo: () => info,
      houseColor: () => ({ base: 0xffffff, remap: [] } as never),
    };
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, { has: (id) => opts.selected && id === 9 }, undefined, opts.localPlayer ?? 0);
    const out: { hex: number }[] = [];
    for (const o of layer.group.children) {
      if (!(o instanceof THREE.Mesh) || !o.visible) continue;
      if ((o.material as THREE.MeshBasicMaterial).map) continue;
      if (Math.abs(o.scale.y - 3) < 1e-6) out.push({ hex: (o.material as THREE.MeshBasicMaterial).color.getHex() });
    }
    layer.dispose();
    return out;
  }

  it('draws a full row of CARGO_PIP_COUNT pips for a selected harvester', () => {
    expect(pipMeshes({ selected: true, isHarvester: true, cargo: 20, capacity: 40 }).length).toBe(CARGO_PIP_COUNT);
  });

  it('lights filledCargoPips(cargo,capacity,N) pips amber, the rest dim', () => {
    // cargo 20 / cap 40 * 5 = 2.5 -> floor = 2 filled (amber 0xffc04a), 3 dim (P2-7 honest boundaries).
    const pips = pipMeshes({ selected: true, isHarvester: true, cargo: 20, capacity: 40 });
    expect(pips.filter((p) => p.hex === 0xffc04a).length).toBe(2);
  });

  it('a single-bail harvester lights exactly ONE amber pip (P2-7)', () => {
    const pips = pipMeshes({ selected: true, isHarvester: true, cargo: 1, capacity: 40 });
    expect(pips.filter((p) => p.hex === 0xffc04a).length).toBe(1);
  });

  it('a one-short-of-full harvester lights N-1 amber pips, not the full row (P2-7)', () => {
    const pips = pipMeshes({ selected: true, isHarvester: true, cargo: 39, capacity: 40 });
    expect(pips.filter((p) => p.hex === 0xffc04a).length).toBe(CARGO_PIP_COUNT - 1);
  });

  it('draws NO pips for an UNSELECTED harvester', () => {
    expect(pipMeshes({ selected: false, isHarvester: true, cargo: 40, capacity: 40 }).length).toBe(0);
  });

  it('draws NO pips for a selected NON-harvester', () => {
    expect(pipMeshes({ selected: true, isHarvester: false, cargo: 40, capacity: 40 }).length).toBe(0);
  });

  it('draws NO pips when the world adapter omits the cargo accessor (pre-cargo build)', () => {
    expect(pipMeshes({ selected: true, isHarvester: true, cargo: 40, capacity: 40, withAccessor: false }).length).toBe(0);
  });

  it('draws an empty (all-dim) row when the harvester carries nothing', () => {
    const pips = pipMeshes({ selected: true, isHarvester: true, cargo: 0, capacity: 40 });
    expect(pips.length).toBe(CARGO_PIP_COUNT);
    expect(pips.filter((p) => p.hex === 0xffc04a).length).toBe(0);
  });

  it('cycle-5 P1-1: an INSPECTED ENEMY harvester in the selection set draws NO pips (intel leak)', () => {
    // The render "selection" also carries the inspected enemy id (read-only highlight). Gating
    // pips on selection alone rendered a visible enemy harvester's live ore load — retail load
    // pips are own-unit UI. owner=1 vs localPlayer=0 must draw nothing.
    const pips = pipMeshes({ selected: true, isHarvester: true, cargo: 20, capacity: 40, owner: 1, localPlayer: 0 });
    expect(pips.length).toBe(0);
  });

  it('cycle-5 P1-1: the OWN harvester still draws its pips under a non-zero localPlayer', () => {
    // Mutation guard: the gate must be `owner === localPlayer`, not `owner === 0`.
    const pips = pipMeshes({ selected: true, isHarvester: true, cargo: 20, capacity: 40, owner: 1, localPlayer: 1 });
    expect(pips.length).toBe(CARGO_PIP_COUNT);
  });
});

// ---------------------------------------------------------------------------
// cycle-5 P2-8: hp-bar width scales with the DRAWN sprite width.
// ---------------------------------------------------------------------------

describe('hpBarWidth (cycle-5 P2-8: drawn-width scaled bar)', () => {
  it('keeps small unit sprites at the classic minimum width', () => {
    expect(hpBarWidth(20)).toBe(HP_BAR_MIN_W); // 20px unit frame -> 10 -> clamped up to 30
    expect(hpBarWidth(50)).toBe(HP_BAR_MIN_W); // typical unit -> 25 -> still 30
    expect(hpBarWidth(60)).toBe(HP_BAR_MIN_W); // exactly 2*min stays at the min boundary
  });

  it('scales as half the drawn width between the clamps', () => {
    expect(hpBarWidth(100)).toBe(50);
    expect(hpBarWidth(120)).toBe(60);
  });

  it('caps at the maximum for huge HD buildings', () => {
    expect(hpBarWidth(240)).toBe(HP_BAR_MAX_W); // 4x4 ConYard draws 240px -> 120 -> capped 64
    expect(hpBarWidth(10000)).toBe(HP_BAR_MAX_W);
  });

  it('falls back to the minimum for degenerate input', () => {
    expect(hpBarWidth(0)).toBe(HP_BAR_MIN_W);
    expect(hpBarWidth(-5)).toBe(HP_BAR_MIN_W);
    expect(hpBarWidth(NaN)).toBe(HP_BAR_MIN_W);
  });
});

describe('EntityLayer bar/pip width integration (cycle-5 P2-8)', () => {
  /** A wide-framed (200px) harvester so the drawn-width bar (100 -> capped 64) diverges from 30. */
  function wideHarvWorld(): { world: WorldView; assets: EntityAssets } {
    const atlas: SpriteAtlas = {
      name: 'wide', frameCount: 1, spriteWidth: 200, spriteHeight: 24,
      color: { format: 'rgba', width: 200, height: 24, bytes: new Uint8Array(200 * 24 * 4) },
      frames: [{ x: 0, y: 0, w: 200, h: 24, offsetX: 0, offsetY: 0 }],
    };
    const info: EntityTypeInfo = { atlas, isBuilding: false, maxHp: 100, isHarvester: true, harvesterCapacity: 30 };
    const e: EntityView = {
      id: 9, typeId: 1, owner: 0, cellX: 2, cellY: 2, posX: 512, posY: 512,
      facing: 0, turretFacing: 0, hp: 100, state: 0,
    };
    return {
      world: { entitiesInOrder: () => [e], typeName: () => 'HARV', harvesterCargo: () => 15 },
      assets: { typeInfo: () => info, houseColor: () => ({ base: 0xffffff, remap: [] } as never) },
    };
  }

  it('a wide sprite gets a wide bar and the PIP ROW spans/centers under it', () => {
    const { world, assets } = wideHarvWorld();
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, { has: (id) => id === 9 });
    let barBg: THREE.Mesh | undefined;
    const pips: THREE.Mesh[] = [];
    for (const o of layer.group.children) {
      if (!(o instanceof THREE.Mesh) || !o.visible) continue;
      if ((o.material as THREE.MeshBasicMaterial).map) continue;
      // bg bar: 4px tall at FULL bar width (the fg is width*frac; frac=1 here, so take the
      // first 4px quad — bg and fg share width at full hp, either works for the width pin).
      if (Math.abs(o.scale.y - 4) < 1e-6) barBg = barBg ?? o;
      if (Math.abs(o.scale.y - 3) < 1e-6) pips.push(o);
    }
    if (!barBg) throw new Error('expected an hp bar');
    expect(barBg.scale.x).toBe(hpBarWidth(200)); // 200*0.5=100 -> capped at 64, NOT the old fixed 30
    expect(pips).toHaveLength(CARGO_PIP_COUNT);
    // The pip row spans the same width as the bar (edge-to-edge) and centers under it —
    // kills a mutant that leaves the row hardcoded at 30 while the bar scales.
    const xs = pips.map((p) => p.position.x).sort((a, b) => a - b);
    const pipW = pips[0]!.scale.x;
    const rowSpan = xs[xs.length - 1]! - xs[0]! + pipW;
    expect(rowSpan).toBeCloseTo(barBg.scale.x, 6);
    const rowCenter = (xs[0]! + xs[xs.length - 1]!) / 2;
    expect(rowCenter).toBeCloseTo(barBg.position.x, 6);
    layer.dispose();
  });
});

// ---------------------------------------------------------------------------
// cycle-5 P2-9: pip POOL reuse — steady-state frames must not grow the pool,
// and a deselect hides (not disposes) the pips.
// ---------------------------------------------------------------------------

describe('EntityLayer pip pooling (cycle-5 P2-9)', () => {
  function harvFleet(): { world: WorldView; assets: EntityAssets; selection: { has(id: number): boolean } } {
    const atlas: SpriteAtlas = {
      name: 'harv', frameCount: 1, spriteWidth: 24, spriteHeight: 24,
      color: { format: 'rgba', width: 24, height: 24, bytes: new Uint8Array(24 * 24 * 4) },
      frames: [{ x: 0, y: 0, w: 24, h: 24, offsetX: 0, offsetY: 0 }],
    };
    const info: EntityTypeInfo = { atlas, isBuilding: false, maxHp: 100, isHarvester: true, harvesterCapacity: 30 };
    const es: EntityView[] = [1, 2, 3].map((id) => ({
      id, typeId: 1, owner: 0, cellX: id, cellY: 2, posX: id * 256, posY: 512,
      facing: 0, turretFacing: 0, hp: 100, state: 0,
    }));
    return {
      world: { entitiesInOrder: () => es, typeName: () => 'HARV', harvesterCargo: (id) => id * 10 },
      assets: { typeInfo: () => info, houseColor: () => ({ base: 0xffffff, remap: [] } as never) },
      selection: { has: (id: number) => id >= 1 && id <= 3 },
    };
  }

  const pipMeshesOf = (layer: EntityLayer, visibleOnly: boolean): THREE.Mesh[] => {
    const out: THREE.Mesh[] = [];
    for (const o of layer.group.children) {
      if (!(o instanceof THREE.Mesh)) continue;
      if (visibleOnly && !o.visible) continue;
      if ((o.material as THREE.MeshBasicMaterial).map) continue;
      if (Math.abs(o.scale.y - 3) < 1e-6) out.push(o);
    }
    return out;
  };

  it('reuses the SAME pip meshes across steady-state frames (no pool growth)', () => {
    const { world, assets, selection } = harvFleet();
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, selection);
    const frame1 = pipMeshesOf(layer, true);
    expect(frame1).toHaveLength(3 * CARGO_PIP_COUNT); // 3 selected harvesters x 5 pips
    layer.sync(world, assets, selection);
    layer.sync(world, assets, selection);
    const frame3 = pipMeshesOf(layer, true);
    expect(frame3).toHaveLength(3 * CARGO_PIP_COUNT);
    // Identity (reference equality, not deep-equal): the pool handed back the very same Mesh
    // objects — zero allocation growth on a steady-state frame.
    const first = new Set(frame1);
    expect(frame3.every((m) => first.has(m))).toBe(true);
    // And the group holds NO surplus pip meshes beyond the pool (hidden or not).
    expect(pipMeshesOf(layer, false)).toHaveLength(3 * CARGO_PIP_COUNT);
    layer.dispose();
  });

  it('hides (does not dispose) every pip on deselect, and revives them on re-select', () => {
    const { world, assets, selection } = harvFleet();
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, selection);
    const pooled = pipMeshesOf(layer, false);
    expect(pooled).toHaveLength(3 * CARGO_PIP_COUNT);
    layer.sync(world, assets, { has: () => false }); // deselect all
    expect(pipMeshesOf(layer, true)).toHaveLength(0); // nothing visible…
    const after = pipMeshesOf(layer, false);
    expect(after).toHaveLength(3 * CARGO_PIP_COUNT); // …but the pool is intact (hidden, not freed)
    const pooledSet = new Set(pooled);
    expect(after.every((m) => pooledSet.has(m))).toBe(true); // reference equality
    layer.sync(world, assets, selection); // re-select: the same meshes come back
    const revived = pipMeshesOf(layer, true);
    expect(revived).toHaveLength(3 * CARGO_PIP_COUNT);
    expect(revived.every((m) => pooledSet.has(m))).toBe(true);
    layer.dispose();
  });
});

// ---------------------------------------------------------------------------
// cycle-5 P2-7: the HD damage-DECAL overlay flips at exactly the 0.5 boundary
// (same comparator as the frame swap + the bar's yellow tier).
// ---------------------------------------------------------------------------

describe('EntityLayer HD damage decals at the ==0.5 boundary (cycle-5 P2-7)', () => {
  /** Mapped-mesh count for a single-frame HD building at `hp`/100 with decal art wired. */
  function mappedCount(hp: number): number {
    const atlas: SpriteAtlas = {
      name: 'hd:test', frameCount: 1, spriteWidth: 480, spriteHeight: 480,
      color: { format: 'rgba', width: 480, height: 480, bytes: new Uint8Array(480 * 480 * 4) },
      frames: [{ x: 0, y: 0, w: 480, h: 480, offsetX: 0, offsetY: 0 }],
      renderScale: 0.5,
    };
    const decalAtlas: SpriteAtlas = {
      name: 'decals', frameCount: 1, spriteWidth: 64, spriteHeight: 64,
      color: { format: 'rgba', width: 64, height: 64, bytes: new Uint8Array(64 * 64 * 4) },
      frames: [{ x: 0, y: 0, w: 64, h: 64, offsetX: 0, offsetY: 0 }],
    };
    const info: EntityTypeInfo = { atlas, isBuilding: true, foundation: { w: 2, h: 2 }, maxHp: 100 };
    const e: EntityView = {
      id: 3, typeId: 1, owner: 0, cellX: 5, cellY: 5, posX: 0, posY: 0,
      facing: 0, turretFacing: 0, hp, state: 0,
    };
    const world: WorldView = { entitiesInOrder: () => [e], typeName: () => 'HDBLD' };
    const assets: EntityAssets = {
      typeInfo: () => info,
      houseColor: () => ({ base: 0xffffff, remap: [] } as never),
      damageDecals: { atlas: decalAtlas, markCount: 4 },
    };
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, { has: () => false });
    let mapped = 0;
    for (const o of layer.group.children) {
      if (o instanceof THREE.Mesh && o.visible && (o.material as THREE.MeshBasicMaterial).map) mapped++;
    }
    layer.dispose();
    return mapped;
  }

  it('draws decals AT exactly half hp (was: healthy at 0.5 while the bar showed yellow)', () => {
    expect(mappedCount(50)).toBeGreaterThan(1); // body + decal marks at frac == 0.5
  });

  it('draws NO decals just above the threshold', () => {
    expect(mappedCount(51)).toBe(1); // the body only
  });
});

// ---------------------------------------------------------------------------
// cycle-10 P1: a SELECTED/damaged MOVING retail unit's hp-bar (and cargo pips)
// must NOT bob vertically or pulse in width as its walk/facing frame animates.
// The bar keys its Y (`top`) and WIDTH off a STABLE reference frame (frame 0) for
// non-HD art — the vertical/width analogue of the cycle-9 X-recenter gate. Real
// cons.shp walk poses trim to differing offsetY (~21..27) and widths; keying the
// bar off the LIVE frame made it jitter while the selection ring stayed put.
// ---------------------------------------------------------------------------

describe('EntityLayer moving-unit hp-bar stability (cycle-10 P1: no walk-frame jitter)', () => {
  const SPRITE_W = 140;
  const SPRITE_H = 80;
  // Reference (ready/facing-0) pose at frame 0, then a 6-frame walk run at 8 whose poses trim to
  // DELIBERATELY different offsetY and width — so live-frame keying would bob/pulse the bar.
  function movingAtlas(): SpriteAtlas {
    const frames = Array.from({ length: 32 }, () => ({
      x: 0, y: 0, w: 30, h: 30, offsetX: 55, offsetY: 25, // default (unused facings)
    }));
    // Frame 0: the stable reference pose (w 100 -> unclamped bar width 50; offsetY 20).
    frames[0] = { x: 0, y: 0, w: 100, h: 30, offsetX: 20, offsetY: 20 };
    // Walk run 8..13: varying offsetY (8,16,24) and width (80,90,110) across consecutive poses.
    const oY = [8, 16, 24, 8, 16, 24];
    const wW = [80, 90, 110, 80, 90, 110];
    for (let k = 0; k < 6; k++) {
      frames[8 + k] = { x: 0, y: 0, w: wW[k]!, h: 30, offsetX: (SPRITE_W - wW[k]!) / 2, offsetY: oY[k]! };
    }
    return {
      name: 'inf', frameCount: 32, spriteWidth: SPRITE_W, spriteHeight: SPRITE_H,
      color: { format: 'rgba', width: SPRITE_W, height: SPRITE_H, bytes: new Uint8Array(SPRITE_W * SPRITE_H * 4) },
      frames,
      sequence: { facings: 8, states: { walk: { start: 8, count: 6, facingStride: 6 } } },
    };
  }

  /** Drive a damaged (frac 0.5) MOVING unit at `tick`; return the hp-bar bg quad + body-frame width. */
  function sample(tick: number): { barY: number; barW: number; bodyW: number } {
    const atlas = movingAtlas();
    const info: EntityTypeInfo = { atlas, isBuilding: false, maxHp: 100, moveLeptonsPerTick: 64 };
    const e: EntityView = {
      id: 1, typeId: 1, owner: 0, cellX: 3, cellY: 3, posX: 0, posY: 0,
      facing: 0, turretFacing: 0, hp: 50, state: 1, // Moving + damaged -> bar draws
    };
    const world: WorldView = { entitiesInOrder: () => [e], typeName: () => 'INF', tick: () => tick };
    const assets: EntityAssets = {
      typeInfo: () => info,
      houseColor: () => ({ base: 0xffffff, remap: [] } as never),
    };
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, { has: () => false });
    // hp-bar quads: unmapped 4-vert meshes with scale.y === barH(4). bg is the WIDER of the two.
    let barY = NaN, barW = -1, bodyW = -1;
    for (const o of layer.group.children) {
      if (!(o instanceof THREE.Mesh) || !o.visible) continue;
      const mat = o.material as THREE.MeshBasicMaterial;
      if (mat.map) { bodyW = Math.max(bodyW, o.scale.x); continue; } // body sprite (mapped)
      if (Math.abs(o.scale.y - 4) < 1e-6 && o.scale.x > barW) { barW = o.scale.x; barY = o.position.y; }
    }
    layer.dispose();
    return { barY, barW, bodyW };
  }

  it('the hp-bar Y and width stay CONSTANT across walk frames while the body frame animates', () => {
    // speed 64 -> cadence 1 tick/frame, so ticks 0,1,2 show DIFFERENT walk poses (frames 8,9,10).
    const s0 = sample(0), s1 = sample(1), s2 = sample(2);
    // Guard against a vacuous test: the body frame really does change (differing widths) tick to
    // tick — so any live-frame keying WOULD move the bar. This is the mutation the fix prevents.
    expect(s0.bodyW).not.toBe(s1.bodyW);
    expect(s1.bodyW).not.toBe(s2.bodyW);
    // The bar Y is rock-steady across the animating body (would bob ~8px if keyed off the live frame).
    expect(s1.barY).toBeCloseTo(s0.barY, 9);
    expect(s2.barY).toBeCloseTo(s0.barY, 9);
    // The bar WIDTH is rock-steady (would pulse 40/45/55 if keyed off the live frame width).
    expect(s1.barW).toBeCloseTo(s0.barW, 9);
    expect(s2.barW).toBeCloseTo(s0.barW, 9);
  });

  it('the steady bar sits at the frame-0 reference top + margin (not the box top, not a live frame)', () => {
    const anchor = leptonToScreen(0, 0); // the unit anchors at its posX/posY (0,0), not its cell
    const atlas = movingAtlas();
    const expectedY = drawnSpriteTop(anchor.sy, atlas.frames[0]!, atlas, 1) + HP_BAR_MARGIN;
    const expectedW = hpBarWidth(atlas.frames[0]!.w * 1); // frame-0 width 100 -> 50 (unclamped)
    const s = sample(1); // a walk pose whose own trim (offsetY 16, w 90) differs from frame 0
    expect(s.barY).toBeCloseTo(expectedY, 6);
    expect(s.barW).toBeCloseTo(expectedW, 6);
    expect(expectedW).toBe(50); // proves the width is unclamped -> a genuine width assertion
  });
});

// ---------------------------------------------------------------------------
// cycle-11 P1: the cycle-10 frame-0 pin is UNIT-ONLY. A retail multi-frame
// BUILDING's bar must FOLLOW its healthy->damaged frame swap (whose art trims
// lower), not stay pinned to frame 0 floating above the damaged sprite.
// ---------------------------------------------------------------------------

describe('EntityLayer building hp-bar follows the damage frame swap (cycle-11 P1: not stranded at frame 0)', () => {
  // 4 body frames (buildingBodyFrames=4 -> damaged frame = index 2), NO shadow half, NO renderScale
  // (retail). Healthy frame 0 trims HIGH (offsetY 10); damaged frame 2 trims LOWER (offsetY 30) so its
  // drawn top sits 20px below frame 0's — the bar must ride the live frame down to stay glued (8px).
  function retailBuildingAtlas(): SpriteAtlas {
    const mk = (offsetY: number) => ({ x: 0, y: 0, w: 60, h: 40, offsetX: 10, offsetY });
    return {
      name: 'bld', frameCount: 4, spriteWidth: 80, spriteHeight: 80,
      color: { format: 'rgba', width: 80, height: 80, bytes: new Uint8Array(80 * 80 * 4) },
      frames: [mk(10), mk(12), mk(30), mk(32)],
    };
  }
  function buildingBarY(hp: number, selected: boolean): number {
    const atlas = retailBuildingAtlas();
    const info: EntityTypeInfo = { atlas, isBuilding: true, foundation: { w: 2, h: 2 }, maxHp: 100 };
    const e: EntityView = {
      id: 1, typeId: 1, owner: 0, cellX: 4, cellY: 4, posX: 0, posY: 0,
      facing: 0, turretFacing: 0, hp, state: 0,
    };
    const world: WorldView = { entitiesInOrder: () => [e], typeName: () => 'BLD' };
    const assets: EntityAssets = {
      typeInfo: () => info,
      houseColor: () => ({ base: 0xffffff, remap: [] } as never),
    };
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, { has: () => selected });
    let barY = NaN, barW = -1;
    for (const o of layer.group.children) {
      if (!(o instanceof THREE.Mesh) || !o.visible) continue;
      const mat = o.material as THREE.MeshBasicMaterial;
      if (mat.map) continue; // body sprite
      if (Math.abs(o.scale.y - 4) < 1e-6 && o.scale.x > barW) { barW = o.scale.x; barY = o.position.y; } // hp-bar bg
    }
    layer.dispose();
    return barY;
  }

  it('the damaged-building bar drops with the damaged frame (frame-0 pin would strand it ~20px above)', () => {
    const healthy = buildingBarY(100, true); // frac 1, selected -> body frame 0 (offsetY 10)
    const damaged = buildingBarY(40, false); // frac 0.4 -> body frame 2 (offsetY 30, art 20px lower)
    // The bar must follow the damaged art DOWN. If keyed off frame 0 (the cycle-10 regression) both
    // Ys are IDENTICAL and this fails — the mutation the cycle-11 fix reverts.
    expect(damaged).toBeLessThan(healthy - 15);
    // And it stays GLUED to the live damaged frame (drawnSpriteTop(frame 2) + margin), not floating.
    const atlas = retailBuildingAtlas();
    const anchor = cellToScreen(4 + (2 - 1) / 2, 4 + (2 - 1) / 2, 0); // 2x2 building center
    const expected = drawnSpriteTop(anchor.sy, atlas.frames[2]!, atlas, 1) + HP_BAR_MARGIN;
    expect(damaged).toBeCloseTo(expected, 6);
  });
});

// ---------------------------------------------------------------------------
// cycle-11 P2: the synthetic blob shadow must size off a STABLE reference frame
// (frame 0), not the live walk frame, so a sequenced infantry's ground shadow
// does not PULSE in diameter as its per-frame trim width changes.
// ---------------------------------------------------------------------------

describe('EntityLayer blob shadow width is steady across walk frames (cycle-11 P2: no pulse)', () => {
  // Reuse a moving sequenced-infantry shape: walk run 8..13 with DIFFERENT widths per pose. The blob
  // path fires because there is no shadow half. Frame 0 width 100 -> stable blob rx = 100*0.42 = 42.
  function movingInfAtlas(): SpriteAtlas {
    const frames = Array.from({ length: 32 }, () => ({ x: 0, y: 0, w: 30, h: 30, offsetX: 55, offsetY: 25 }));
    frames[0] = { x: 0, y: 0, w: 100, h: 30, offsetX: 20, offsetY: 20 };
    const wW = [80, 90, 110, 80, 90, 110];
    for (let k = 0; k < 6; k++) frames[8 + k] = { x: 0, y: 0, w: wW[k]!, h: 30, offsetX: (140 - wW[k]!) / 2, offsetY: 20 };
    return {
      name: 'inf', frameCount: 32, spriteWidth: 140, spriteHeight: 80,
      color: { format: 'rgba', width: 140, height: 80, bytes: new Uint8Array(140 * 80 * 4) },
      frames,
      sequence: { facings: 8, states: { walk: { start: 8, count: 6, facingStride: 6 } } },
    };
  }
  function blobRx(tick: number): number {
    const atlas = movingInfAtlas();
    const info: EntityTypeInfo = { atlas, isBuilding: false, maxHp: 100, moveLeptonsPerTick: 64 };
    const e: EntityView = {
      id: 1, typeId: 1, owner: 0, cellX: 3, cellY: 3, posX: 0, posY: 0,
      facing: 0, turretFacing: 0, hp: 100, state: 1, // Moving
    };
    const world: WorldView = { entitiesInOrder: () => [e], typeName: () => 'INF', tick: () => tick };
    const assets: EntityAssets = {
      typeInfo: () => info,
      houseColor: () => ({ base: 0xffffff, remap: [] } as never),
    };
    const layer = new EntityLayer(new TextureCache());
    layer.sync(world, assets, { has: () => false });
    // The blob is the unmapped triangle-fan mesh (unitCircle, >4 verts).
    let rx = -1;
    for (const o of layer.group.children) {
      if (o instanceof THREE.Mesh && !(o.material as THREE.MeshBasicMaterial).map) {
        const pos = o.geometry.getAttribute('position');
        if (pos && pos.count > 4) { rx = o.scale.x; break; }
      }
    }
    layer.dispose();
    return rx;
  }

  it('the blob radius stays CONSTANT across walk frames (would pulse ~34/38/46 if keyed off the live frame)', () => {
    const r0 = blobRx(0), r1 = blobRx(1), r2 = blobRx(2); // walk frames 8,9,10 (widths 80,90,110)
    expect(r0).toBeCloseTo(100 * 0.42, 6); // frame-0-sized, steady
    expect(r1).toBeCloseTo(r0, 9);
    expect(r2).toBeCloseTo(r0, 9);
  });
});
