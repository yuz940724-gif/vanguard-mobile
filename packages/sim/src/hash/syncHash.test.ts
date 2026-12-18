import { describe, it, expect } from 'vitest';
import { SyncHash, hashArrayI32 } from './syncHash.js';
import { fromInt, ONE } from '../fixed/fixed.js';

describe('syncHash: golden values', () => {
  it('empty digest is the FNV-1a 32-bit offset basis', () => {
    expect(SyncHash.create().digest()).toBe(2166136261);
  });

  it('writeI32(1) matches golden', () => {
    expect(SyncHash.create().writeI32(1).digest()).toBe(4218009092);
  });

  it('writeU32(0xdeadbeef) matches golden', () => {
    expect(SyncHash.create().writeU32(0xdeadbeef).digest()).toBe(2424807371);
  });

  it('writeStr("hello") matches golden', () => {
    expect(SyncHash.create().writeStr('hello').digest()).toBe(2205731214);
  });

  it('mixed sequence matches golden', () => {
    const d = SyncHash.create().writeI32(1).writeI32(-1).writeStr('abc').digest();
    expect(d).toBe(490220211);
  });

  it('writeFx(ONE) hashes the raw Int32 (65536)', () => {
    expect(SyncHash.create().writeFx(ONE).digest()).toBe(630422188);
    expect(SyncHash.create().writeFx(ONE).digest()).toBe(
      SyncHash.create().writeI32(65536).digest(),
    );
  });
});

describe('syncHash: hashArrayI32', () => {
  it('matches golden for [1,2,3]', () => {
    expect(hashArrayI32([1, 2, 3])).toBe(2034659765);
  });

  it('equals feeding elements one by one', () => {
    const arr = [10, -20, 30, 40];
    const manual = SyncHash.create();
    for (const v of arr) manual.writeI32(v);
    expect(hashArrayI32(arr)).toBe(manual.digest());
  });
});

describe('syncHash: order and stability', () => {
  it('is order-sensitive', () => {
    const ab = SyncHash.create().writeI32(1).writeI32(2).digest();
    const ba = SyncHash.create().writeI32(2).writeI32(1).digest();
    expect(ab).not.toBe(ba);
  });

  it('is deterministic across independent instances', () => {
    const mk = () => SyncHash.create().writeI32(7).writeFx(fromInt(3)).writeStr('unit').digest();
    expect(mk()).toBe(mk());
  });

  it('digest does not mutate accumulator', () => {
    const h = SyncHash.create().writeI32(5);
    const first = h.digest();
    const second = h.digest();
    expect(first).toBe(second);
  });

  it('string length guard prevents concatenation collisions', () => {
    const split = SyncHash.create().writeStr('ab').writeStr('c').digest();
    const joined = SyncHash.create().writeStr('abc').digest();
    expect(split).not.toBe(joined);
  });

  it('digest is always an unsigned 32-bit integer', () => {
    const d = SyncHash.create().writeI32(-1).digest();
    expect(d).toBeGreaterThanOrEqual(0);
    expect(d).toBeLessThanOrEqual(0xffffffff);
  });
});
