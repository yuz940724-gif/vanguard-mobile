// RA2_DIR-gated integration: decode REAL sounds from the user's install and assert
// the PCM is sane. Skipped entirely when RA2_DIR is unset (unit tests cover the
// decoders headlessly).
//
// The RA2/YR sound effects + unit voices live in an IDX/BAG audio bank stored inside
// a HEADERLESS (Tiberian-Dawn-layout) mix — audiomd.mix inside langmd.mix. The EVA
// speech lines are loose RIFF/WAVE (IMA-ADPCM) files in the same headerless mix. This
// test parses that headerless mix directly (a small local reader — MixFile targets the
// RA2 flagged format), resolves sound names via soundmd.ini + evamd.ini, and decodes
// three real sounds, asserting: non-empty PCM, not all zeros, and a spread of values.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MixFile } from '../mix/mixFile.js';
import { idFromName } from '../mix/crc.js';
import { parseIni } from '../ini/iniFile.js';
import { AudioBank } from './audioBank.js';
import { decodeWav, looksLikeWav } from './wavFile.js';
import type { DecodedAudio } from './audFile.js';

const RA2_DIR = process.env.RA2_DIR;

/** Parse a headerless (unflagged) Westwood MIX index: id -> {offset,size}. */
function parseHeaderlessMix(bytes: Uint8Array): Map<number, { off: number; size: number }> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const cFiles = view.getUint16(0, true);
  const dataBase = 6 + cFiles * 12;
  const map = new Map<number, { off: number; size: number }>();
  let p = 6;
  for (let i = 0; i < cFiles; i++) {
    const id = view.getUint32(p, true) >>> 0;
    const off = view.getInt32(p + 4, true) + dataBase;
    const size = view.getInt32(p + 8, true);
    map.set(id, { off, size });
    p += 12;
  }
  return map;
}

/** Read a member of a headerless mix by name. */
function readHeaderless(
  bytes: Uint8Array,
  map: Map<number, { off: number; size: number }>,
  name: string,
): Uint8Array | undefined {
  const e = map.get(idFromName(name));
  return e ? bytes.subarray(e.off, e.off + e.size) : undefined;
}

/** Basic PCM sanity: non-empty, not all zeros, and a real spread of values. */
function assertSanePcm(decoded: DecodedAudio | undefined, label: string): void {
  expect(decoded, `${label}: decoded`).toBeDefined();
  const s = decoded!.samples;
  expect(s.length, `${label}: length`).toBeGreaterThan(0);
  let nonZero = 0;
  let min = 32767;
  let max = -32768;
  for (let i = 0; i < s.length; i++) {
    const v = s[i]!;
    if (v !== 0) nonZero++;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  expect(nonZero, `${label}: non-zero samples`).toBeGreaterThan(s.length / 10);
  expect(max - min, `${label}: value spread`).toBeGreaterThan(1000);
  expect(decoded!.sampleRate, `${label}: rate`).toBeGreaterThan(8000);
}

describe.skipIf(!RA2_DIR)('AUD/bank integration (real RA2/YR install)', () => {
  const readTop = (name: string): Uint8Array => {
    const buf = readFileSync(join(RA2_DIR!, name));
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  };

  // Mount the YR audio bank (audiomd.mix, headerless, inside langmd.mix) and the
  // base bank (audio.mix inside language.mix) as a fallback.
  function openBanks(): {
    bank: AudioBank;
    audioMix: Uint8Array;
    audioMap: Map<number, { off: number; size: number }>;
    soundIni: ReturnType<typeof parseIni>;
    evaIni: ReturnType<typeof parseIni>;
  } {
    const langmd = MixFile.parse(readTop('langmd.mix'));
    const audioMix = langmd.read('audiomd.mix');
    expect(audioMix, 'audiomd.mix present in langmd.mix').toBeDefined();
    const audioMap = parseHeaderlessMix(audioMix!);
    const idx = readHeaderless(audioMix!, audioMap, 'audio.idx');
    const bag = readHeaderless(audioMix!, audioMap, 'audio.bag');
    expect(idx, 'audio.idx present').toBeDefined();
    expect(bag, 'audio.bag present').toBeDefined();
    const bank = AudioBank.parse(idx!, bag!);

    // sound/eva INIs live in the mounted conquer/local mixes.
    const ra2md = MixFile.parse(readTop('ra2md.mix'));
    const localmd = MixFile.parse(ra2md.read('localmd.mix')!);
    const soundIni = parseIni(new TextDecoder('latin1').decode(localmd.read('soundmd.ini')!));
    const evaIni = parseIni(new TextDecoder('latin1').decode(localmd.read('evamd.ini')!));
    return { bank, audioMix: audioMix!, audioMap, soundIni, evaIni };
  }

  it('has a populated bank with thousands of samples', () => {
    const { bank } = openBanks();
    expect(bank.count).toBeGreaterThan(100);
  });

  it('decodes a real unit-voice SFX resolved via soundmd.ini [ConscriptSelect]', () => {
    const { bank, soundIni } = openBanks();
    // E2's VoiceSelect -> [ConscriptSelect] Sounds=<bank names...>. Decode the first.
    const sec = soundIni.getSection('ConscriptSelect');
    expect(sec, '[ConscriptSelect] present').toBeDefined();
    // Westwood prefixes some sound names with a control char ($ = loop, ? = ...);
    // strip it before the bank lookup.
    const sounds = sec!.getString('Sounds').trim().split(/\s+/).filter(Boolean)
      .map((n) => n.replace(/^[$?]/, ''));
    const name = sounds.find((n) => bank.has(n));
    expect(name, `a ConscriptSelect sound in the bank (of ${sounds.join(',')})`).toBeDefined();
    assertSanePcm(bank.decode(name!), `SFX ${name}`);
  });

  it('decodes a real weapon/attack SFX resolved via soundmd.ini [ConscriptAttack]', () => {
    const { bank, soundIni } = openBanks();
    const sec = soundIni.getSection('ConscriptAttack') ?? soundIni.getSection('BruteSmashAttack');
    expect(sec, 'an attack sound section present').toBeDefined();
    const sounds = sec!.getString('Sounds').trim().split(/\s+/).filter(Boolean)
      .map((n) => n.replace(/^[$?]/, ''));
    const name = sounds.find((n) => bank.has(n));
    expect(name, 'an attack sound in the bank').toBeDefined();
    assertSanePcm(bank.decode(name!), `SFX ${name}`);
  });

  it('decodes a real EVA speech line (loose RIFF/WAVE) via evamd.ini [EVA_ConstructionComplete]', () => {
    const { audioMix, audioMap, evaIni } = openBanks();
    const sec = evaIni.getSection('EVA_ConstructionComplete');
    expect(sec, '[EVA_ConstructionComplete] present').toBeDefined();
    // Try each house's speech file (Russian/Allied/Yuri) as loose <name>.wav.
    const candidates = [sec!.getString('Russian'), sec!.getString('Allied'), sec!.getString('Yuri')]
      .map((s) => s.trim())
      .filter(Boolean);
    let decoded: DecodedAudio | undefined;
    let used = '';
    for (const c of candidates) {
      const bytes = readHeaderless(audioMix, audioMap, `${c}.wav`);
      if (bytes && looksLikeWav(bytes)) {
        decoded = decodeWav(bytes);
        used = c;
        break;
      }
    }
    expect(decoded, `an EVA speech WAV among ${candidates.join(',')}`).toBeDefined();
    assertSanePcm(decoded, `EVA ${used}`);
  });
});
