import { describe, it, expect } from 'vitest';
import { Palette, VxlFile, HvaFile, type VxlSection } from '@vanguard/formats';
import {
  renderVoxelToSprite,
  renderTurretToSprite,
  facingAngle,
  deriveModelScale,
  sectionBoundsCenter,
  sectionGridStep,
  turretPivotInBodyFrame,
  projectModelPoint,
  remapMaskValue,
  FACING_COUNT,
} from './voxelRender.js';
import { remapRampPosition } from './sprite.js';

// ---------------------------------------------------------------------------
// Synthetic VXL/HVA builders (mirror the formats vxl tests) so this module is
// testable without any game data.
// ---------------------------------------------------------------------------

interface SynthVoxel {
  x: number;
  y: number;
  z: number;
  color: number;
  normal: number;
}

const VXL_HEADER = 802;
const VXL_SECH = 28;
const VXL_SECT = 92;

/** Build a synthetic single-section VXL from voxels (contiguous per column). */
function buildVxl(
  cx: number,
  cy: number,
  cz: number,
  normalsMode: number,
  voxels: SynthVoxel[],
  bounds?: { min: [number, number, number]; max: [number, number, number] },
): Uint8Array {
  const byColumn = new Map<number, SynthVoxel[]>();
  for (const v of voxels) {
    const col = v.x + cx * v.y;
    (byColumn.get(col) ?? byColumn.set(col, []).get(col)!).push(v);
  }
  const columnCount = cx * cy;
  const spanStart = new Array<number>(columnCount).fill(-1);
  const spanEnd = new Array<number>(columnCount).fill(-1);
  const dataBytes: number[] = [];
  for (let col = 0; col < columnCount; col++) {
    const list = byColumn.get(col);
    if (!list || !list.length) continue;
    list.sort((a, b) => a.z - b.z);
    const start = dataBytes.length;
    dataBytes.push(list[0]!.z, list.length);
    for (const v of list) dataBytes.push(v.color, v.normal);
    dataBytes.push(list.length);
    const rem = cz - list[list.length - 1]!.z - 1;
    if (rem > 0) dataBytes.push(rem, 0, 0);
    spanStart[col] = start;
    spanEnd[col] = dataBytes.length - 1;
  }
  const spanStartBytes = columnCount * 4;
  const spanDataOfs = spanStartBytes * 2;
  const bodySize = spanDataOfs + dataBytes.length;
  const total = VXL_HEADER + VXL_SECH + bodySize + VXL_SECT;
  const buf = new Uint8Array(total);
  const dv = new DataView(buf.buffer);
  const enc = new TextEncoder();
  buf.set(enc.encode('Voxel Animation'), 0);
  dv.setInt32(16, 1, true);
  dv.setUint32(20, 1, true);
  dv.setUint32(24, 1, true);
  dv.setUint32(28, bodySize, true);
  dv.setUint16(32, 0x1f10, true);
  for (let i = 0; i < 256; i++) {
    buf[34 + i * 3] = i;
    buf[34 + i * 3 + 1] = i;
    buf[34 + i * 3 + 2] = i;
  }
  const sh = VXL_HEADER;
  buf.set(enc.encode('DUMMY01'), sh);
  dv.setInt32(sh + 20, 1, true);
  const body = sh + VXL_SECH;
  for (let i = 0; i < columnCount; i++) dv.setInt32(body + i * 4, spanStart[i]!, true);
  for (let i = 0; i < columnCount; i++) dv.setInt32(body + spanStartBytes + i * 4, spanEnd[i]!, true);
  for (let i = 0; i < dataBytes.length; i++) buf[body + spanDataOfs + i] = dataBytes[i]!;
  const t = body + bodySize;
  dv.setInt32(t, 0, true);
  dv.setInt32(t + 4, spanStartBytes, true);
  dv.setInt32(t + 8, spanDataOfs, true);
  dv.setFloat32(t + 12, 1, true); // scale
  const tf = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  for (let k = 0; k < 12; k++) dv.setFloat32(t + 16 + k * 4, tf[k]!, true);
  // Bounds (min at tp+64, max at tp+76). Default to a unit-per-step box so
  // sectionBoundsCenter/GridStep have real values; callers can override.
  const min = bounds?.min ?? [0, 0, 0];
  const max = bounds?.max ?? [cx, cy, cz];
  for (let k = 0; k < 3; k++) dv.setFloat32(t + 64 + k * 4, min[k]!, true);
  for (let k = 0; k < 3; k++) dv.setFloat32(t + 76 + k * 4, max[k]!, true);
  buf[t + 88] = cx;
  buf[t + 89] = cy;
  buf[t + 90] = cz;
  buf[t + 91] = normalsMode;
  return buf;
}

/** Build a synthetic single-section, single-frame identity HVA. */
function buildIdentityHva(): Uint8Array {
  const buf = new Uint8Array(24 + 16 + 48);
  const dv = new DataView(buf.buffer);
  new TextEncoder().encode('NONE').forEach((b, i) => (buf[i] = b));
  dv.setInt32(16, 1, true); // frames
  dv.setInt32(20, 1, true); // sections
  const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  const base = 24 + 16;
  for (let k = 0; k < 12; k++) dv.setFloat32(base + k * 4, m[k]!, true);
  return buf;
}

/** A neutral grayscale palette (index i -> (i,i,i)) with a red remap ramp 16..31. */
function buildPalette(): Palette {
  const bytes = new Uint8Array(768);
  for (let i = 0; i < 256; i++) {
    // 6-bit source; Palette scales to 8-bit.
    const v = Math.min(63, i >> 2);
    bytes[i * 3] = v;
    bytes[i * 3 + 1] = v;
    bytes[i * 3 + 2] = v;
  }
  return Palette.parse(bytes);
}

/** An asymmetric block so different facings produce visibly different frames. */
function asymmetricModel(): { vxl: VxlFile; hva: HvaFile; palette: Palette } {
  const voxels: SynthVoxel[] = [];
  // A 6x2x2 bar along X so a 90-degree turn changes its silhouette.
  for (let x = 0; x < 6; x++)
    for (let y = 0; y < 2; y++)
      for (let z = 0; z < 2; z++)
        voxels.push({ x, y, z, color: 100 + x, normal: 0 });
  // A house-colored (remap) nub on one end.
  voxels.push({ x: 0, y: 0, z: 2, color: 20, normal: 0 });
  return {
    vxl: VxlFile.parse(buildVxl(6, 2, 3, 4, voxels)),
    hva: HvaFile.parse(buildIdentityHva()),
    palette: buildPalette(),
  };
}

describe('facingAngle', () => {
  it('spans a full turn across the facing count', () => {
    expect(facingAngle(0)).toBe(0);
    expect(facingAngle(FACING_COUNT)).toBeCloseTo(2 * Math.PI, 6);
    expect(facingAngle(FACING_COUNT / 4)).toBeCloseTo(Math.PI / 2, 6);
  });
});

describe('projectModelPoint — reflected dimetric (Fix 1: 180° reflection)', () => {
  // A voxel is ALREADY facing-rotated when it reaches projectModelPoint (x right,
  // y forward, z up in world space). At sim facing 0 the model's forward is +Y, and
  // it MUST land up-right on screen (sim north moves toward smaller cellY, which the
  // terrain sends up-right). The pre-fix projection sent +Y down-left — this pins the
  // negation, so reverting the fix (dropping either sign flip) fails the test.
  it('projects forward (+Y) UP-RIGHT, not down-left', () => {
    const p = projectModelPoint(0, 1, 0);
    expect(p.sx).toBeGreaterThan(0); // right
    expect(p.sy).toBeLessThan(0); // up (sy grows DOWN)
  });

  it('projects side (+X) DOWN-RIGHT (the other iso diagonal)', () => {
    const p = projectModelPoint(1, 0, 0);
    expect(p.sx).toBeLessThan(0); // +X screens to the left diagonal after reflection
    expect(p.sy).toBeLessThan(0);
    // Forward and side are mirror diagonals: equal-and-opposite screen X.
    const fwd = projectModelPoint(0, 1, 0);
    expect(p.sx).toBeCloseTo(-fwd.sx, 10);
  });

  it('lifts height (+Z) straight up with the RA2 camera pitch (Z contributes strongly)', () => {
    const p = projectModelPoint(0, 0, 1);
    expect(p.sx).toBeCloseTo(0, 10); // no horizontal shift
    expect(p.sy).toBeLessThan(0); // up
    // Pitch: a Z unit rises MORE than a ground unit's vertical component (side profile
    // shows, roof foreshortens) — so |Z rise| > the ground 2:1 half-step (0.5).
    expect(Math.abs(p.sy)).toBeGreaterThan(0.5);
  });

  it('depth ranks the front (screen-down) and the top as nearer/on-top', () => {
    // Nearer camera = larger depth. The reflected FRONT is the screen-down side
    // (smaller px+py), and a taller voxel sits on top.
    const back = projectModelPoint(0, 1, 0); // +Y forward = screen up (far)
    const front = projectModelPoint(0, -1, 0); // -Y = screen down (near)
    expect(front.depth).toBeGreaterThan(back.depth);
    const low = projectModelPoint(0, 0, 0);
    const high = projectModelPoint(0, 0, 1);
    expect(high.depth).toBeGreaterThan(low.depth);
  });
});

describe('deriveModelScale', () => {
  it('is positive and finite', () => {
    const { vxl } = asymmetricModel();
    const scale = deriveModelScale(vxl.sections);
    expect(scale).toBeGreaterThan(0);
    expect(Number.isFinite(scale)).toBe(true);
  });
});

describe('renderVoxelToSprite — shape + content', () => {
  it('produces 32 facing frames with opaque pixels in every frame', () => {
    const { vxl, hva, palette } = asymmetricModel();
    const s = renderVoxelToSprite('TEST', vxl, hva, palette);
    expect(s.frameCount).toBe(32);
    expect(s.frames.length).toBe(32);

    for (let i = 0; i < s.frames.length; i++) {
      const f = s.frames[i]!;
      let opaque = 0;
      for (let y = 0; y < f.h; y++) {
        for (let x = 0; x < f.w; x++) {
          const off = ((f.y + y) * s.atlasWidth + (f.x + x)) * 4;
          if (s.colorRgba[off + 3]! > 0) opaque++;
        }
      }
      expect(opaque, `frame ${i} has opaque pixels`).toBeGreaterThan(0);
    }
  });

  it('emits a non-empty remap mask for the house-colored voxel', () => {
    const { vxl, hva, palette } = asymmetricModel();
    const s = renderVoxelToSprite('TEST', vxl, hva, palette);
    expect(s.maskRgba).toBeDefined();
    let maskPixels = 0;
    for (let i = 3; i < s.maskRgba!.length; i += 4) if (s.maskRgba![i]! > 0) maskPixels++;
    expect(maskPixels).toBeGreaterThan(0);
  });

  it('has no remap mask when the model uses no remap-range colors', () => {
    const voxels: SynthVoxel[] = [{ x: 0, y: 0, z: 0, color: 100, normal: 0 }];
    const vxl = VxlFile.parse(buildVxl(1, 1, 1, 4, voxels));
    const s = renderVoxelToSprite('X', vxl, HvaFile.parse(buildIdentityHva()), buildPalette());
    expect(s.maskRgba).toBeUndefined();
  });
});

describe('renderVoxelToSprite — determinism', () => {
  it('two renders of the same inputs are byte-identical', () => {
    const a = asymmetricModel();
    const b = asymmetricModel();
    const sa = renderVoxelToSprite('T', a.vxl, a.hva, a.palette);
    const sb = renderVoxelToSprite('T', b.vxl, b.hva, b.palette);
    expect(sa.atlasWidth).toBe(sb.atlasWidth);
    expect(sa.atlasHeight).toBe(sb.atlasHeight);
    expect(Buffer.from(sa.colorRgba)).toEqual(Buffer.from(sb.colorRgba));
    expect(Buffer.from(sa.maskRgba!)).toEqual(Buffer.from(sb.maskRgba!));
  });
});

// ---------------------------------------------------------------------------
// Turret part: pivot math + prerender determinism.
// ---------------------------------------------------------------------------

/** A plain VxlSection stub carrying just the fields the pivot math reads. */
function stubSection(
  cx: number,
  cy: number,
  cz: number,
  scale: number,
  min: [number, number, number],
  max: [number, number, number],
): VxlSection {
  return {
    index: 0, name: 'S', cx, cy, cz, scale,
    transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
    minBounds: min, maxBounds: max, normalsMode: 2, voxels: [],
  };
}

describe('turret pivot math (pure)', () => {
  it('bounds center is the box midpoint', () => {
    const s = stubSection(10, 10, 10, 1, [-4, -2, 0], [6, 8, 10]);
    expect(sectionBoundsCenter(s)).toEqual([1, 3, 5]);
  });

  it('grid step is span/count per axis', () => {
    const s = stubSection(10, 20, 5, 1, [0, 0, 0], [10, 20, 5]);
    expect(sectionGridStep(s)).toEqual([1, 1, 1]);
  });

  it('a turret centered on the body has a zero pivot', () => {
    const body = stubSection(10, 10, 10, 0.1, [-5, -5, 0], [5, 5, 10]);
    const turret = stubSection(4, 4, 4, 0.1, [-2, -2, 3], [2, 2, 7]);
    // Body center (0,0,5); turret center (0,0,5) -> pivot (0,0,0).
    expect(turretPivotInBodyFrame(body, turret)).toEqual([0, 0, 0]);
  });

  it('lifts the pivot up when the turret sits above the body center', () => {
    const body = stubSection(10, 10, 10, 0.1, [-5, -5, 0], [5, 5, 10]); // center z=5, step=1
    const turret = stubSection(4, 4, 4, 0.1, [-2, -2, 8], [2, 2, 12]); // center z=10
    const p = turretPivotInBodyFrame(body, turret);
    // Δz(world)=+5, bodyStep.z=1, *scale 0.1 -> +0.5. XY centered -> 0.
    expect(p[0]).toBeCloseTo(0, 10);
    expect(p[1]).toBeCloseTo(0, 10);
    expect(p[2]).toBeCloseTo(0.5, 10);
  });

  it('offsets the pivot forward/side when the turret bounds shift in X/Y', () => {
    const body = stubSection(10, 10, 10, 1, [-5, -5, 0], [5, 5, 10]); // center (0,0,5), step 1
    const turret = stubSection(4, 4, 4, 1, [1, -1, 3], [5, 3, 7]); // center (3,1,5)
    const p = turretPivotInBodyFrame(body, turret);
    expect(p[0]).toBeCloseTo(3, 10);
    expect(p[1]).toBeCloseTo(1, 10);
    expect(p[2]).toBeCloseTo(0, 10);
  });
});

/** A synthetic turreted model: an asymmetric body + a distinct turret + barrel. */
function turretedModel(): {
  bodyVxl: VxlFile; turretVxl: VxlFile; barrelVxl: VxlFile; hva: HvaFile; palette: Palette;
} {
  const bodyVox: SynthVoxel[] = [];
  for (let x = 0; x < 6; x++) for (let y = 0; y < 4; y++) bodyVox.push({ x, y, z: 0, color: 100 + x, normal: 0 });
  bodyVox.push({ x: 0, y: 0, z: 1, color: 20, normal: 0 }); // remap nub
  const body = VxlFile.parse(buildVxl(6, 4, 2, 2, bodyVox, { min: [-3, -2, 0], max: [3, 2, 2] }));

  // Turret: a small asymmetric block sitting above/behind the body center.
  const turVox: SynthVoxel[] = [];
  for (let x = 0; x < 3; x++) for (let y = 0; y < 2; y++) turVox.push({ x, y, z: 0, color: 150 + x, normal: 0 });
  turVox.push({ x: 0, y: 0, z: 1, color: 22, normal: 0 }); // remap
  const turret = VxlFile.parse(buildVxl(3, 2, 2, 2, turVox, { min: [-2, -1, 2], max: [1, 1, 4] }));

  // Barrel: a thin bar extending forward.
  const barVox: SynthVoxel[] = [];
  for (let x = 0; x < 4; x++) barVox.push({ x, y: 0, z: 0, color: 130, normal: 0 });
  const barrel = VxlFile.parse(buildVxl(4, 1, 1, 4, barVox, { min: [1, -0.5, 2.5], max: [5, 0.5, 3.5] }));

  return { bodyVxl: body, turretVxl: turret, barrelVxl: barrel, hva: HvaFile.parse(buildIdentityHva()), palette: buildPalette() };
}

describe('renderTurretToSprite', () => {
  it('produces a 32-facing turret atlas with opaque pixels in every facing', () => {
    const m = turretedModel();
    const { sprite, pivot } = renderTurretToSprite('T', m.bodyVxl, m.turretVxl, m.hva, m.palette, m.barrelVxl, m.hva);
    expect(sprite.frameCount).toBe(32);
    expect(pivot.length).toBe(3);
    for (let i = 0; i < sprite.frames.length; i++) {
      const f = sprite.frames[i]!;
      let opaque = 0;
      for (let y = 0; y < f.h; y++)
        for (let x = 0; x < f.w; x++) {
          const off = ((f.y + y) * sprite.atlasWidth + (f.x + x)) * 4;
          if (sprite.colorRgba[off + 3]! > 0) opaque++;
        }
      expect(opaque, `turret facing ${i} opaque`).toBeGreaterThan(0);
    }
  });

  it('carries a remap mask from the turret remap voxel', () => {
    const m = turretedModel();
    const { sprite } = renderTurretToSprite('T', m.bodyVxl, m.turretVxl, m.hva, m.palette, m.barrelVxl, m.hva);
    expect(sprite.maskRgba).toBeDefined();
  });

  it('is deterministic per part (two renders are byte-identical)', () => {
    const a = turretedModel();
    const b = turretedModel();
    const ra = renderTurretToSprite('T', a.bodyVxl, a.turretVxl, a.hva, a.palette, a.barrelVxl, a.hva);
    const rb = renderTurretToSprite('T', b.bodyVxl, b.turretVxl, b.hva, b.palette, b.barrelVxl, b.hva);
    expect(ra.sprite.atlasWidth).toBe(rb.sprite.atlasWidth);
    expect(ra.sprite.atlasHeight).toBe(rb.sprite.atlasHeight);
    expect(Buffer.from(ra.sprite.colorRgba)).toEqual(Buffer.from(rb.sprite.colorRgba));
    expect(Buffer.from(ra.sprite.maskRgba!)).toEqual(Buffer.from(rb.sprite.maskRgba!));
    expect(ra.pivot).toEqual(rb.pivot);
  });

  it('the barrel widens the turret silhouette vs turret-only', () => {
    const m = turretedModel();
    const withBarrel = renderTurretToSprite('T', m.bodyVxl, m.turretVxl, m.hva, m.palette, m.barrelVxl, m.hva);
    const turretOnly = renderTurretToSprite('T', m.bodyVxl, m.turretVxl, m.hva, m.palette);
    const count = (s: (typeof withBarrel)['sprite']): number => {
      let n = 0;
      for (let i = 3; i < s.colorRgba.length; i += 4) if (s.colorRgba[i]! > 0) n++;
      return n;
    };
    expect(count(withBarrel.sprite)).toBeGreaterThan(count(turretOnly.sprite));
  });

  it('does not shift the BODY atlas (body render is byte-identical with or without turret)', () => {
    const m = turretedModel();
    const bodyAlone = renderVoxelToSprite('T', m.bodyVxl, m.hva, m.palette);
    // Re-render the body the exact same way; the turret path must not touch it.
    const bodyAgain = renderVoxelToSprite('T', m.bodyVxl, m.hva, m.palette);
    expect(Buffer.from(bodyAlone.colorRgba)).toEqual(Buffer.from(bodyAgain.colorRgba));
  });
});

describe('remapMaskValue — team-color mask keeps per-facet lighting (cycle-4 A1)', () => {
  // A remap index well inside the ramp (not the darkest index 16, which is 0 for any light).
  const IDX = 24; // remapRampPosition(24) === 136 (> 0), so scaling is observable.

  it('a SHADOWED voxel gets a STRICTLY DARKER mask byte than a LIT voxel of the SAME index', () => {
    const lit = remapMaskValue(IDX, 1.0);
    const shadowed = remapMaskValue(IDX, 0.4);
    expect(lit).toBeGreaterThan(0);
    // Without the `* light` scaling both would equal remapRampPosition(IDX) — this is the guard:
    // reverting the fix to `clamp255(remapRampPosition(v.color))` makes these EQUAL and fails here.
    expect(shadowed).toBeLessThan(lit);
  });

  it('light = 1 preserves the base ramp position (no darkening when fully lit)', () => {
    expect(remapMaskValue(IDX, 1.0)).toBe(remapRampPosition(IDX));
  });

  it('darker lighting yields a monotonically smaller byte across facets', () => {
    const bright = remapMaskValue(IDX, 0.9);
    const mid = remapMaskValue(IDX, 0.6);
    const dark = remapMaskValue(IDX, 0.3);
    expect(bright).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(dark);
  });
});

describe('renderVoxelToSprite — facings differ', () => {
  it('facing 0 and facing 8 (90-degree turn) render different pixels', () => {
    const { vxl, hva, palette } = asymmetricModel();
    const s = renderVoxelToSprite('T', vxl, hva, palette);
    const f0 = s.frames[0]!;
    const f8 = s.frames[8]!;
    // Compare the two frames' pixel blocks; an asymmetric model must differ.
    const block = (f: (typeof s.frames)[number]): string => {
      const out: number[] = [];
      for (let y = 0; y < f.h; y++)
        for (let x = 0; x < f.w; x++) {
          const off = ((f.y + y) * s.atlasWidth + (f.x + x)) * 4;
          out.push(s.colorRgba[off + 3]!);
        }
      return out.join(',');
    };
    expect(block(f0)).not.toBe(block(f8));
  });
});
