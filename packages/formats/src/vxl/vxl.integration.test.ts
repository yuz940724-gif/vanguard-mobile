import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MixFile } from '../mix/mixFile.js';
import { Vfs } from '../mix/vfs.js';
import { VxlFile } from './vxlFile.js';
import { HvaFile } from './hvaFile.js';

const RA2_DIR = process.env.RA2_DIR;

/** Load a top-level MIX from the real install (never copied into the repo). */
function loadMix(name: string): Uint8Array {
  const buf = readFileSync(join(RA2_DIR!, name));
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

/**
 * Mount enough of the real install to resolve vehicle voxel art. The vehicle
 * .vxl/.hva live in the base conquer/generic mixes (and their MD counterparts);
 * we mount both game + YR so any of the three probed vehicles resolves.
 */
function openVfs(): Vfs {
  const ra2 = MixFile.parse(loadMix('ra2.mix'));
  const ra2md = MixFile.parse(loadMix('ra2md.mix'));
  const vfs = new Vfs();
  vfs.mount(ra2);
  vfs.mount(ra2md);
  for (const n of ['conquer.mix', 'cache.mix', 'local.mix', 'generic.mix']) vfs.mountNested(ra2, n);
  for (const n of ['conqmd.mix', 'cachemd.mix', 'localmd.mix', 'genermd.mix']) vfs.mountNested(ra2md, n);
  return vfs;
}

/** Vehicles to probe, with a plausible-dimension sanity floor. */
const VEHICLES = ['htnk', 'harv', 'smcv'] as const;

describe.skipIf(!RA2_DIR)('VXL/HVA integration (real RA2/YR install)', () => {
  it('parses each vehicle .vxl: one body section, plausible dims, solid voxels', () => {
    const vfs = openVfs();
    for (const name of VEHICLES) {
      const bytes = vfs.openFile(`${name}.vxl`);
      expect(bytes, `${name}.vxl present in install`).toBeDefined();

      const vxl = VxlFile.parse(bytes!);
      expect(vxl.sectionCount, `${name} section count`).toBeGreaterThanOrEqual(1);

      const s = vxl.sections[0]!;
      // Retail vehicle bodies are on the order of a few dozen voxels per axis.
      expect(s.cx, `${name} cx`).toBeGreaterThan(8);
      expect(s.cy, `${name} cy`).toBeGreaterThan(8);
      expect(s.cz, `${name} cz`).toBeGreaterThan(4);
      expect(s.cx).toBeLessThan(256);

      // normalsMode is one of the four retail classes.
      expect([1, 2, 3, 4]).toContain(s.normalsMode);

      // The model has actual solid voxels, all inside the grid, with in-range
      // color and normal bytes, and at least one normal resolves to a unit vec.
      expect(s.voxels.length, `${name} voxel count`).toBeGreaterThan(50);
      for (const v of s.voxels) {
        expect(v.x).toBeGreaterThanOrEqual(0);
        expect(v.x).toBeLessThan(s.cx);
        expect(v.y).toBeLessThan(s.cy);
        expect(v.z).toBeLessThan(s.cz);
        expect(v.color).toBeGreaterThanOrEqual(0);
        expect(v.color).toBeLessThan(256);
      }
      const n = VxlFile.normalVec(s, s.voxels[0]!.normal);
      expect(Math.hypot(n[0], n[1], n[2])).toBeCloseTo(1, 3);

      // The embedded preview palette is a full 256 entries of 8-bit RGB.
      expect(vxl.palette.length).toBe(256);
      for (const c of vxl.palette) {
        expect(c.r).toBeGreaterThanOrEqual(0);
        expect(c.r).toBeLessThanOrEqual(255);
        expect(c.g).toBeLessThanOrEqual(255);
        expect(c.b).toBeLessThanOrEqual(255);
      }
    }
  });

  it('parses each vehicle .hva: section/frame counts match the .vxl sections', () => {
    const vfs = openVfs();
    for (const name of VEHICLES) {
      const vxlBytes = vfs.openFile(`${name}.vxl`)!;
      const hvaBytes = vfs.openFile(`${name}.hva`);
      expect(hvaBytes, `${name}.hva present in install`).toBeDefined();

      const vxl = VxlFile.parse(vxlBytes);
      const hva = HvaFile.parse(hvaBytes!);

      // One matrix per (section, frame); the HVA section count matches the VXL.
      expect(hva.sectionCount).toBe(vxl.sectionCount);
      expect(hva.frameCount).toBeGreaterThanOrEqual(1);

      // Frame-0 body matrix is a finite 3x4 (12 floats).
      const m = hva.matrix(0, 0);
      expect(m).toHaveLength(12);
      for (const v of m) expect(Number.isFinite(v)).toBe(true);
    }
  });
});
