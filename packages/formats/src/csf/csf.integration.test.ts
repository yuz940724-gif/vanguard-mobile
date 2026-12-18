import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MixFile } from '../mix/mixFile.js';
import { Vfs } from '../mix/vfs.js';
import { CsfFile, CsfLanguage } from './csfFile.js';

const RA2_DIR = process.env.RA2_DIR;

/** Load a MIX from the real install as a Uint8Array (never copied into the repo). */
function loadMix(name: string): Uint8Array {
  const buf = readFileSync(join(RA2_DIR!, name));
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

describe.skipIf(!RA2_DIR)('CSF integration (real RA2/YR install)', () => {
  it('parses ra2md.csf from langmd.mix and spot-checks known strings', () => {
    // langmd.mix holds ra2md.csf directly (no nested MIX). Mount it in the VFS
    // and resolve the string table by name.
    const vfs = new Vfs();
    vfs.mount(MixFile.parse(loadMix('langmd.mix')));
    const bytes = vfs.openFile('ra2md.csf');
    expect(bytes).toBeDefined();

    const csf = CsfFile.parse(bytes!);

    // A retail YR string table has thousands of labels, all US English.
    expect(csf.header.version).toBe(3);
    expect(csf.header.language).toBe(CsfLanguage.EnglishUS);
    expect(csf.labelCount).toBeGreaterThan(3000);
    // The header's declared count should agree with what we actually parsed.
    expect(csf.labelCount).toBe(csf.header.labelCount);

    // Spot-check well-known unit names. The values are what the real file
    // contains (verified against the install), not assumptions: in YR the
    // Allied basic infantry Name:E1 is "GI" and the Soviet Name:E2 is
    // "Conscript".
    const e1 = csf.get('Name:E1');
    const e2 = csf.get('Name:E2');
    expect(e1).toBeTruthy();
    expect(e2).toBeTruthy();
    expect(e2).toContain('Conscript');

    // Case-insensitive lookup must reach the same label.
    expect(csf.get('name:e2')).toBe(e2);
    expect(csf.get('NAME:E2')).toBe(e2);

    // A few UI strings should be present and non-empty.
    for (const label of ['GUI:OK', 'GUI:Cancel', 'GUI:Options']) {
      const value = csf.get(label);
      expect(value, `${label} should exist`).toBeTruthy();
    }

    // WRTS values (with trailing ASCII, used for EVA/VOX entries) must decode
    // both parts. Find one and assert both fields are populated.
    const withExtra = csf.labels
      .flatMap((l) => l.values.map((v) => ({ name: l.name, ...v })))
      .find((v) => v.extra !== undefined);
    expect(withExtra, 'expected at least one WRTS value in ra2md.csf').toBeDefined();
    expect(withExtra!.extra!.length).toBeGreaterThan(0);

    // Every parsed value must be a string (no undefined leaking through).
    for (const label of csf.labels) {
      for (const value of label.values) {
        expect(typeof value.value).toBe('string');
      }
    }

    // Log a handful of real strings for eyeballing.
    console.log('CSF sample:', {
      labelCount: csf.labelCount,
      'Name:E1': e1,
      'Name:E2': e2,
      'GUI:Options': csf.get('GUI:Options'),
      wrtsExample: withExtra ? { name: withExtra.name, value: withExtra.value, extra: withExtra.extra } : null,
    });
  });
});
