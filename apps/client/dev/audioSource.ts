// Node-side AUDIO source for the dev asset server. Mounts the user's real RA2/YR
// sound data once and decodes named sounds to PCM16 WAV on demand. DEV ONLY — never
// bundled; no audio is ever written into the repo.
//
// Where RA2/YR keeps its audio (discovered by probing the real install):
//   * SFX + unit voices: an IDX/BAG bank (audio.idx + audio.bag) stored INSIDE a
//     HEADERLESS (Tiberian-Dawn-layout) mix — audiomd.mix (YR, inside langmd.mix)
//     and audio.mix (base, inside language.mix). Most YR sounds live in audiomd.
//   * EVA speech lines: loose RIFF/WAVE (IMA-ADPCM) files in the SAME headerless
//     mixes (e.g. csof048.wav for the Russian "Construction complete").
//   * Music themes: loose RIFF/WAVE (IMA-ADPCM, stereo) files in THEME.MIX (base) /
//     thememd.mix (YR) — also headerless mixes (e.g. grinder.wav).
//
// Logical game events map to these via the INIs:
//   * evamd.ini [EVA_<Event>] Russian/Allied/Yuri = <speech wav stem> (by house).
//   * soundmd.ini [<SoundName>] Sounds = <bank entry names…>, referenced by a unit's
//     rulesmd VoiceSelect/VoiceMove or a weapon's Report, or a warhead effect.
//   * thememd.ini [<Theme>] Sound = <theme wav stem>.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  AudioBank,
  IniFile,
  MixFile,
  RulesDb,
  decodeWav,
  encodeWavPcm16,
  idFromName,
  looksLikeWav,
  parseIni,
  type DecodedAudio,
} from '@vanguard/formats';
import { AssetError } from './assetSource.js';

/** A headerless (unflagged) Westwood MIX: name-hash -> data slice. */
class HeaderlessMix {
  private readonly index: Map<number, { off: number; size: number }>;
  constructor(private readonly bytes: Uint8Array) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const cFiles = view.getUint16(0, true);
    const dataBase = 6 + cFiles * 12;
    this.index = new Map();
    let p = 6;
    for (let i = 0; i < cFiles; i++) {
      const id = view.getUint32(p, true) >>> 0;
      const off = view.getInt32(p + 4, true) + dataBase;
      const size = view.getInt32(p + 8, true);
      this.index.set(id, { off, size });
      p += 12;
    }
  }
  read(name: string): Uint8Array | undefined {
    const e = this.index.get(idFromName(name));
    return e ? this.bytes.subarray(e.off, e.off + e.size) : undefined;
  }
}

/** Mounted audio banks + loose-WAV mixes + resolution INIs. */
export class AudioSource {
  private constructor(
    private readonly banks: AudioBank[],
    private readonly looseMixes: HeaderlessMix[],
    readonly soundIni: IniFile,
    readonly evaIni: IniFile,
    readonly themeIni: IniFile,
    readonly rulesIni: IniFile,
    readonly rulesDb: RulesDb,
  ) {}

  /** Mount the audio data rooted at `ra2Dir`. Throws AssetError(500) on failure. */
  static open(ra2Dir: string | undefined, rulesIni: IniFile, rulesDb: RulesDb): AudioSource {
    if (!ra2Dir) {
      throw new AssetError('RA2_DIR is not set — cannot serve audio.', 500);
    }
    const readTop = (name: string): Uint8Array | undefined => {
      try {
        const buf = readFileSync(join(ra2Dir, name));
        return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      } catch {
        return undefined;
      }
    };

    const banks: AudioBank[] = [];
    const looseMixes: HeaderlessMix[] = [];

    // Audio banks + loose speech: audiomd.mix (in langmd.mix), audio.mix (in language.mix).
    const mountAudioBank = (parentName: string, childName: string): void => {
      const parentBytes = readTop(parentName);
      if (!parentBytes) return;
      let child: Uint8Array | undefined;
      try {
        child = MixFile.parse(parentBytes).read(childName);
      } catch {
        return;
      }
      if (!child) return;
      const mix = new HeaderlessMix(child);
      looseMixes.push(mix);
      const idx = mix.read('audio.idx');
      const bag = mix.read('audio.bag');
      if (idx && bag) {
        try {
          banks.push(AudioBank.parse(idx, bag));
        } catch {
          /* a bank that fails to parse is skipped; others still serve */
        }
      }
    };
    // YR bank first so it takes precedence in has()/decode() lookups.
    mountAudioBank('langmd.mix', 'audiomd.mix');
    mountAudioBank('language.mix', 'audio.mix');

    // Music themes: THEME.MIX + thememd.mix are themselves headerless top-level mixes.
    for (const themeName of ['thememd.mix', 'THEME.MIX']) {
      const bytes = readTop(themeName);
      if (bytes) looseMixes.push(new HeaderlessMix(bytes));
    }

    if (banks.length === 0 && looseMixes.length === 0) {
      throw new AssetError('No audio mixes found in RA2_DIR (audio/theme mixes missing).', 500);
    }

    // Resolution INIs (sound/eva/theme) live in the flagged localmd.mix.
    const parseFrom = (name: string): IniFile => {
      const ra2md = readTop('ra2md.mix');
      const ra2 = readTop('ra2.mix');
      for (const [parent, child] of [
        [ra2md, 'localmd.mix'],
        [ra2, 'local.mix'],
      ] as const) {
        if (!parent) continue;
        try {
          const inner = MixFile.parse(parent).read(child);
          if (!inner) continue;
          const bytes = MixFile.parse(inner).read(name);
          if (bytes) return parseIni(new TextDecoder('latin1').decode(bytes));
        } catch {
          /* try the next parent */
        }
      }
      return parseIni('');
    };

    return new AudioSource(
      banks,
      looseMixes,
      parseFrom('soundmd.ini'),
      parseFrom('evamd.ini'),
      parseFrom('thememd.ini'),
      rulesIni,
      rulesDb,
    );
  }

  /** True if any bank has a sample by name (control-prefix stripped). */
  private bankHas(name: string): boolean {
    const clean = stripSoundName(name);
    return this.banks.some((b) => b.has(clean));
  }

  /** Decode a bank sample by name, first bank wins. */
  private bankDecode(name: string): DecodedAudio | undefined {
    const clean = stripSoundName(name);
    for (const b of this.banks) {
      const d = b.decode(clean);
      if (d) return d;
    }
    return undefined;
  }

  /** Read + decode a loose WAV by stem (adds `.wav`), searching all loose mixes. */
  private looseWav(stem: string): DecodedAudio | undefined {
    const clean = stripSoundName(stem);
    for (const mix of this.looseMixes) {
      const bytes = mix.read(`${clean}.wav`);
      if (bytes && looksLikeWav(bytes)) return decodeWav(bytes);
    }
    return undefined;
  }

  /**
   * Resolve a sound NAME to decoded PCM. A name is one of:
   *   * a loose speech/theme WAV stem (e.g. `csof048`, `grinder`), OR
   *   * a bank sample name (e.g. `iconsea`), OR
   *   * a soundmd.ini [Section] whose `Sounds=` list names bank samples (the first
   *     resolvable one is used).
   * Returns undefined when nothing resolves.
   */
  resolve(name: string): DecodedAudio | undefined {
    // 1. Loose WAV (speech / theme) by stem.
    const wav = this.looseWav(name);
    if (wav) return wav;
    // 2. Direct bank sample.
    const direct = this.bankDecode(name);
    if (direct) return direct;
    // 3. A soundmd.ini section -> first resolvable bank sample.
    const sec = this.soundIni.getSection(name);
    if (sec) {
      for (const s of soundListOf(sec)) {
        const d = this.bankDecode(s);
        if (d) return d;
      }
    }
    return undefined;
  }

  /** True if a name resolves to anything (used to filter the manifest). */
  available(name: string): boolean {
    if (!name) return false;
    if (this.bankHas(name)) return true;
    for (const mix of this.looseMixes) {
      if (mix.read(`${stripSoundName(name)}.wav`)) return true;
    }
    const sec = this.soundIni.getSection(name);
    if (sec) return soundListOf(sec).some((s) => this.bankHas(s));
    return false;
  }

  /** Encode a resolved sound as a PCM16 WAV, or undefined if it does not resolve. */
  encodeWav(name: string): Uint8Array | undefined {
    const decoded = this.resolve(name);
    return decoded ? encodeWavPcm16(decoded) : undefined;
  }
}

/** Strip a leading Westwood control prefix ($ = loop, ? = ...) from a sound name. */
export function stripSoundName(name: string): string {
  return name.trim().replace(/^[$?]/, '');
}

/** The `Sounds=` list of a soundmd section (control-prefix stripped, whitespace split). */
export function soundListOf(sec: { getString(k: string, fallback?: string): string }): string[] {
  return sec
    .getString('Sounds')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(stripSoundName);
}
