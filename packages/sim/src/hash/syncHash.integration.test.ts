import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { SyncHash } from './syncHash.js';

// Integration coverage for the sync hasher against REAL game bytes read from a
// live RA2/YR install (via RA2_DIR). We only READ the install and never copy
// any file into the repo. The goal is to prove the incremental hasher is
// deterministic and order-sensitive over large real-world byte streams — the
// exact property the multiplayer desync check relies on.
const RA2_DIR = process.env.RA2_DIR;

describe.skipIf(!RA2_DIR)('syncHash integration (RA2_DIR)', () => {
  const dir = RA2_DIR as string;

  const pickFile = (): string => {
    const names = readdirSync(dir).sort(); // deterministic pick
    for (const name of names) {
      if (name.startsWith('.')) continue; // skip .DS_Store and other metadata — hash a real game file
      const full = join(dir, name);
      try {
        const st = statSync(full);
        if (st.isFile() && st.size > 0 && st.size < 8 * 1024 * 1024) return full;
      } catch {
        // skip unreadable entries
      }
    }
    throw new Error('no suitable file found in RA2_DIR');
  };

  it('hashing the same real file twice yields the same digest', () => {
    const file = pickFile();
    const bytes = readFileSync(file);

    const hashOnce = (): number => {
      const h = SyncHash.create();
      for (let i = 0; i < bytes.length; i++) h.writeByte(bytes[i] as number);
      return h.digest();
    };

    expect(hashOnce()).toBe(hashOnce());
  });

  it('is order-sensitive: reversing byte order changes the digest', () => {
    const file = pickFile();
    const bytes = readFileSync(file);

    const forward = SyncHash.create();
    for (let i = 0; i < bytes.length; i++) forward.writeByte(bytes[i] as number);

    const backward = SyncHash.create();
    for (let i = bytes.length - 1; i >= 0; i--) backward.writeByte(bytes[i] as number);

    // For any file that isn't a byte-palindrome, order must matter.
    if (bytes.length > 1) {
      expect(forward.digest()).not.toBe(backward.digest());
    }
    expect(forward.digest()).toBeGreaterThanOrEqual(0);
  });
});
