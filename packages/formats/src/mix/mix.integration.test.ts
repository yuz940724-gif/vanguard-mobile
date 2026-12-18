import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { idFromName } from './crc.js';
import { MixFile } from './mixFile.js';
import { Vfs } from './vfs.js';

const RA2_DIR = process.env.RA2_DIR;

/** Load a MIX from the real install as a Uint8Array (never copied into the repo). */
function loadMix(name: string): Uint8Array {
  const buf = readFileSync(join(RA2_DIR!, name));
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

const looksLikeIni = (data: Uint8Array): boolean => {
  const head = new TextDecoder('latin1').decode(data.subarray(0, 64));
  // RA2 ini files begin with a comment (';') or a section header ('[').
  return /^[;\[]/.test(head.trimStart());
};

describe.skipIf(!RA2_DIR)('MIX integration (real RA2/YR install)', () => {
  it('opens the encrypted ra2md.mix and reads its index', () => {
    const mix = MixFile.parse(loadMix('ra2md.mix'));
    expect(mix.encrypted).toBe(true);
    expect(mix.count).toBeGreaterThan(0);
    // ra2md.mix packs its content into nested MIXes; localmd.mix must be present.
    const localmd = mix.getEntry('localmd.mix');
    expect(localmd).toBeDefined();
    expect(localmd!.size).toBeGreaterThan(1000);
    // The id-hashing rule must match the real index entry exactly.
    expect(mix.getEntryById(idFromName('localmd.mix'))).toBeDefined();
  });

  it('opens ra2.mix (the non-MD base archive)', () => {
    const mix = MixFile.parse(loadMix('ra2.mix'));
    expect(mix.encrypted).toBe(true);
    expect(mix.count).toBeGreaterThan(0);
  });

  it('resolves rulesmd.ini and artmd.ini through nested MIX mounting', () => {
    const ra2md = MixFile.parse(loadMix('ra2md.mix'));
    const vfs = new Vfs();
    vfs.mount(ra2md);
    // rulesmd.ini/artmd.ini live inside the nested (also encrypted) localmd.mix.
    const localmd = vfs.mountNested(ra2md, 'localmd.mix');
    expect(localmd).toBeDefined();
    expect(localmd!.encrypted).toBe(true);

    const rules = vfs.openFile('rulesmd.ini');
    const art = vfs.openFile('artmd.ini');
    expect(rules).toBeDefined();
    expect(art).toBeDefined();

    // Plausible sizes (rulesmd.ini is hundreds of KB in retail YR).
    expect(rules!.length).toBeGreaterThan(100_000);
    expect(art!.length).toBeGreaterThan(50_000);

    // Extracted purely in-memory; assert they start with INI-looking text.
    expect(looksLikeIni(rules!)).toBe(true);
    expect(looksLikeIni(art!)).toBe(true);
  });

  it('finds the local mix database if present', () => {
    const ra2md = MixFile.parse(loadMix('ra2md.mix'));
    // The XCC TS-marker id 0x763c81dd (local mix database) is expected in ra2md.
    const lmd = ra2md.getEntryById(0x763c81dd);
    if (lmd) {
      expect(lmd.size).toBeGreaterThan(0);
    }
    // Regardless, opening the archive must not have thrown.
    expect(ra2md.count).toBeGreaterThan(0);
  });
});
