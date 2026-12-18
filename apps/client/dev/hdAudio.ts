// HD VOICE-PACK loader for the dev asset server (pure logic + tiny file I/O).
//
// genVoices.mjs writes ORIGINAL AI-spoken, canonical 22050 Hz mono PCM16 RIFF/WAVE clips
// for the audio manifest's EVA speech events + unit acknowledgements to
// apps/client/public/hd/audio/<servedName>.wav plus a manifest.json. This module lets the
// /assets/audio route PREFER a committed clip over the retail sound (portable — needs no
// RA2 install), and lets buildAudioManifest MERGE the committed EVA/unit overrides so the
// served manifest points those logical events/acks at the committed served names.
//
// KEY DIFFERENCE vs hdProps.ts: the served bytes are the committed WAV file verbatim (no
// decode/convert) — the file is already the exact format the route otherwise synthesizes.
// The manifest's `files` map (served-name -> file) is the route's allowlist, so only known
// committed clips are served off disk, never an arbitrary path.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Per-unit ack overrides: action -> committed served sample name. */
export interface HdAudioUnit {
  readonly select?: string;
  readonly move?: string;
  readonly attack?: string;
}

/** manifest.json shape (written by genVoices.mjs + genWeaponSfx.mjs). */
export interface HdAudioManifest {
  /** EVA event -> committed served stem (overlays the built manifest's `eva`). */
  readonly eva: Readonly<Record<string, string>>;
  /** UNIT id -> committed ack served names (overlays the built manifest's `units`). */
  readonly units: Readonly<Record<string, HdAudioUnit>>;
  /**
   * Weapon id (canonical UPPER) -> committed report served name (genWeaponSfx.mjs). Overlays
   * the manifest's `weapons` in FREE mode ONLY (retail keeps its install-resolved reports).
   */
  readonly weapons: Readonly<Record<string, string>>;
  /**
   * Effect key (impactSmall/impactLarge/explosionBig) -> committed boom served name
   * (genWeaponSfx.mjs). Overlays the manifest's `effects` in FREE mode ONLY.
   */
  readonly effects: Readonly<Record<string, string>>;
  /**
   * The ORDERED music PLAYLIST (committed synth track served names, genMusic.mjs). Overlays
   * the FREE manifest's `playlist`/`music` in FREE mode ONLY (retail keeps its install-resolved
   * thememd playlist). Empty when no music is committed.
   */
  readonly music: readonly string[];
  /** served-name (lowercased) -> committed WAV file: the route's portable lookup allowlist. */
  readonly files: Readonly<Record<string, string>>;
}

/** Absolute path to the HD audio dir under the client's public/. */
export function hdAudioDir(clientDir: string): string {
  return join(clientDir, 'public', 'hd', 'audio');
}

/** Read + parse the HD audio manifest, or undefined when no voice pack is committed. */
export function loadHdAudioManifest(clientDir: string): HdAudioManifest | undefined {
  const file = join(hdAudioDir(clientDir), 'manifest.json');
  if (!existsSync(file)) return undefined;
  try {
    const m = JSON.parse(readFileSync(file, 'utf8')) as Partial<HdAudioManifest>;
    // Tolerate a partial/hand-edited manifest — every field defaults to empty.
    return {
      eva: m.eva ?? {},
      units: m.units ?? {},
      weapons: m.weapons ?? {},
      effects: m.effects ?? {},
      music: Array.isArray(m.music) ? m.music.filter((s) => typeof s === 'string') : [],
      files: m.files ?? {},
    };
  } catch {
    return undefined;
  }
}

/**
 * The committed WAV bytes for a served sound NAME (case-insensitive), or undefined when no
 * committed clip covers it (the route then falls back to the retail AudioSource). Only names
 * present in the manifest's `files` allowlist resolve, and the backing file must exist.
 */
export function loadHdAudioWav(clientDir: string, name: string): Uint8Array | undefined {
  if (!name) return undefined;
  const manifest = loadHdAudioManifest(clientDir);
  if (!manifest) return undefined;
  const file = manifest.files[name.toLowerCase()];
  if (!file) return undefined;
  const path = join(hdAudioDir(clientDir), file);
  if (!existsSync(path)) return undefined;
  const buf = readFileSync(path);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

/** An EVA/units-bearing subset of the built audio manifest (structural typing keeps this decoupled). */
interface MergeableManifest {
  eva: Record<string, string>;
  units: Record<string, { select?: string; move?: string; attack?: string }>;
}

/**
 * Overlay the committed HD voice-pack's EVA + unit-ack overrides onto a built audio manifest
 * so the client requests the committed served names (the route then serves the committed WAV).
 * Pure over a shallow copy — the input manifest is not mutated. A no-op when no pack is
 * committed. Only fields the pack declares win; everything else stays as the install resolved it.
 */
export function mergeHdAudioManifest<T extends MergeableManifest>(base: T, clientDir: string): T {
  const hd = loadHdAudioManifest(clientDir);
  if (!hd) return base;
  const eva = { ...base.eva, ...hd.eva };
  const units: Record<string, { select?: string; move?: string; attack?: string }> = { ...base.units };
  for (const [unit, over] of Object.entries(hd.units)) {
    units[unit] = { ...units[unit], ...over };
  }
  return { ...base, eva, units };
}

/** A weapons/effects-bearing subset of the audio manifest (structural typing keeps this decoupled). */
interface CombatManifest {
  weapons: Record<string, string>;
  effects: Record<string, string>;
}

/**
 * Overlay the committed HD synth-SFX weapon reports + effect booms onto an audio manifest.
 *
 * FREE-MODE ONLY: this is called for the free audio manifest (which has no install to resolve
 * combat sounds from) so the client requests the committed synth WAVs for weapon fire + impacts.
 * It is DELIBERATELY NOT part of {@link mergeHdAudioManifest} (which the retail path also calls):
 * retail keeps its install-resolved weapon reports so RA2_DIR mode stays byte-identical. Pure over
 * a shallow copy; a no-op when no pack (or no combat entries) is committed.
 */
export function mergeHdCombatAudio<T extends CombatManifest>(base: T, clientDir: string): T {
  const hd = loadHdAudioManifest(clientDir);
  if (!hd) return base;
  return {
    ...base,
    weapons: { ...base.weapons, ...hd.weapons },
    effects: { ...base.effects, ...hd.effects },
  };
}

/** A music-bearing subset of the audio manifest (structural typing keeps this decoupled). */
interface MusicManifest {
  music: string;
  playlist?: string[];
}

/**
 * Overlay the committed synth MUSIC playlist onto an audio manifest.
 *
 * FREE-MODE ONLY: this is called for the free audio manifest (which has no install to resolve a
 * thememd playlist from) so the client jukebox (sound.ts playPlaylist) rotates the committed synth
 * tracks. It is DELIBERATELY NOT part of {@link mergeHdAudioManifest} (which the retail path also
 * calls): retail keeps its install-resolved theme playlist so RA2_DIR mode stays byte-identical.
 *
 * Sets `playlist` to the committed ordered track names and `music` to the first track (the
 * single-string BACKWARD-COMPAT field old clients read). Pure over a shallow copy; a no-op when no
 * pack (or no music) is committed.
 */
export function mergeHdMusic<T extends MusicManifest>(base: T, clientDir: string): T {
  const hd = loadHdAudioManifest(clientDir);
  if (!hd || hd.music.length === 0) return base;
  return { ...base, playlist: [...hd.music], music: hd.music[0] ?? base.music };
}
