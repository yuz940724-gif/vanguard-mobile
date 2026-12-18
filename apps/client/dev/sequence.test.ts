import { describe, expect, it } from 'vitest';
import { parseIni } from '@vanguard/formats';
import {
  parseSequenceEntry,
  parseSequenceSection,
  sequenceFrame,
  INFANTRY_FACINGS,
} from './sequence.js';

// The Conscript's real [ConSequence] (probed from the retail install), used as the
// fixture so the parser is exercised against the exact grammar it ships with.
const ART = `
[E2]
Image=CONS

[CONS]
Sequence=ConSequence

[ConSequence]
Ready=0,1,1
Guard=0,1,1
Walk=8,6,6
FireUp=164,6,6
Idle1=56,15,0,S
Die1=134,15,0
`;

describe('parseSequenceEntry', () => {
  it('parses a directional state (start,count,facingStride)', () => {
    expect(parseSequenceEntry('8,6,6')).toEqual({ start: 8, count: 6, facingStride: 6 });
  });

  it('parses a static pose (count 1, stride 1)', () => {
    expect(parseSequenceEntry('0,1,1')).toEqual({ start: 0, count: 1, facingStride: 1 });
  });

  it('parses a non-directional state (stride 0) with a fixed cardinal', () => {
    expect(parseSequenceEntry('56,15,0,S')).toEqual({ start: 56, count: 15, facingStride: 0, dir: 'S' });
  });

  it('tolerates surrounding whitespace', () => {
    expect(parseSequenceEntry(' 8 , 6 , 6 ')).toEqual({ start: 8, count: 6, facingStride: 6 });
  });

  it('rejects a value with fewer than three fields', () => {
    expect(parseSequenceEntry('8,6')).toBeUndefined();
    expect(parseSequenceEntry('8')).toBeUndefined();
    expect(parseSequenceEntry('')).toBeUndefined();
  });

  it('rejects a value with a non-integer field', () => {
    expect(parseSequenceEntry('a,6,6')).toBeUndefined();
    expect(parseSequenceEntry('8,x,6')).toBeUndefined();
  });
});

describe('parseSequenceSection', () => {
  it('parses the named [Sequence] section into lowercased state runs', () => {
    const art = parseIni(ART);
    const table = parseSequenceSection(art, 'ConSequence');
    expect(table).toBeDefined();
    expect(table!.facings).toBe(INFANTRY_FACINGS);
    expect(table!.states['ready']).toEqual({ start: 0, count: 1, facingStride: 1 });
    expect(table!.states['walk']).toEqual({ start: 8, count: 6, facingStride: 6 });
    expect(table!.states['idle1']).toEqual({ start: 56, count: 15, facingStride: 0, dir: 'S' });
  });

  it('returns undefined for an absent section', () => {
    const art = parseIni(ART);
    expect(parseSequenceSection(art, 'NopeSequence')).toBeUndefined();
  });
});

describe('sequenceFrame', () => {
  const walk = { start: 8, count: 6, facingStride: 6 };

  it('advances the walk cycle by animStep within a facing run', () => {
    // facing sector 0: frames 8..13 cycle with animStep.
    expect(sequenceFrame(walk, 0, 0)).toBe(8);
    expect(sequenceFrame(walk, 0, 1)).toBe(9);
    expect(sequenceFrame(walk, 0, 5)).toBe(13);
    expect(sequenceFrame(walk, 0, 6)).toBe(8); // wraps
  });

  it('strides by facing sector', () => {
    // facing sector 1: run starts at 8 + 1*6 = 14.
    expect(sequenceFrame(walk, 1, 0)).toBe(14);
    expect(sequenceFrame(walk, 2, 0)).toBe(20);
  });

  it('drops the facing term for a non-directional state (stride 0)', () => {
    const idle = { start: 56, count: 15, facingStride: 0 };
    expect(sequenceFrame(idle, 3, 0)).toBe(56); // facing ignored
    expect(sequenceFrame(idle, 3, 2)).toBe(58);
    expect(sequenceFrame(idle, 3, 15)).toBe(56); // wraps at count
  });

  it('holds the single frame for a static pose (count 1)', () => {
    const ready = { start: 0, count: 1, facingStride: 1 };
    expect(sequenceFrame(ready, 0, 0)).toBe(0);
    expect(sequenceFrame(ready, 5, 99)).toBe(5); // facing strides, anim held
  });
});
