// Builds the logical-event -> sound-name manifest the client SoundManager wires to.
// Pure resolution over the sound/eva/theme/rules INIs (+ an availability probe), so
// it is unit-tested without a live server. DEV ONLY.
//
// The manifest has four groups:
//   eva      logical EVA speech events -> a speech WAV stem (house-picked). Names:
//            ConstructionComplete / UnitReady / LowPower / UnitLost / BaseUnderAttack.
//   units    a techno id (E2/HTNK/SMCV/HARV) -> its VoiceSelect / VoiceMove sound
//            NAMES (soundmd section names the /assets/audio route resolves).
//   weapons  a weapon id -> its Report sound name (for ShotFired report SFX).
//   effects  logical effect keys -> a sound name: impactSmall / impactLarge /
//            explosionBig (projectile impacts + building destruction).
//   music    the chosen looping theme stem (a real theme WAV present in the install).
//
// Only names that ACTUALLY resolve in the mounted audio are emitted (a missing sound
// is dropped, never a broken reference), so the client can play everything it is given.

import type { IniFile } from '@vanguard/formats';
import type { AudioSource } from './audioSource.js';
import { stripSoundName, soundListOf } from './audioSource.js';

/** The logical EVA speech events the client announces, mapped to evamd section names. */
export const EVA_EVENTS: Readonly<Record<string, string>> = {
  ConstructionComplete: 'EVA_ConstructionComplete',
  UnitReady: 'EVA_UnitReady',
  LowPower: 'EVA_LowPower',
  UnitLost: 'EVA_UnitLost',
  BaseUnderAttack: 'EVA_OurBaseIsUnderAttack',
  // Match-end speech (the MatchOverlay victory/defeat banner). Retail evamd names.
  Victory: 'EVA_YouAreVictorious',
  Defeat: 'EVA_YouHaveLost',
  // Cues the soundBridge wires but that were previously unresolved (dead). Section names
  // verified present in the retail evamd.ini via the dev-server audio route:
  //   CannotDeploy -> EVA_CannotDeployHere (csof063), a deploy-rejection line.
  //   UnitPromoted -> EVA_UnitPromoted     (csof079), the veterancy line.
  CannotDeploy: 'EVA_CannotDeployHere',
  UnitPromoted: 'EVA_UnitPromoted',
  // NewConstructionOptions: fires once when a PREREQ unlock flips >=1 sidebar item from
  // greyed to available (a tech tier just opened). Verified present in the retail evamd.ini:
  //   [EVA_NewConstructionOptions] Text='New construction options.' Russian stem csof049.
  NewConstructionOptions: 'EVA_NewConstructionOptions',
  // SilosNeeded: retail RA2/YR ships NO "Silos needed" EVA section (ore overflow simply
  // wastes credits, silently). The correct retail stand-in for "credits are being lost"
  // is the InsufficientFunds line (csof050), the closest economy-warning speech present.
  SilosNeeded: 'EVA_InsufficientFunds',
  // Training / Building: the production-queued speech RA2 plays when an item STARTS building.
  //   Training -> EVA_Training      ("Training") for an infantry queue item.
  //   Building -> EVA_Building      ("Building") for a structure/defense queue item.
  // (Vehicles queue silently in retail — no EVA line — so no key here.)
  Training: 'EVA_Training',
  Building: 'EVA_Building',
  // InsufficientFunds: the production PAUSE line RA2 speaks when a build stalls for lack of
  // credits (ProductionPaused ... funds). Distinct wiring from SilosNeeded above (which also
  // maps to the same retail section) — the soundBridge cues this on a funds-stall edge.
  InsufficientFunds: 'EVA_InsufficientFunds',
  // BattleControlOnline: the match-start line ("Battle control online.") played once per match
  // after the audio context unlocks. Verified present in the retail evamd.ini.
  BattleControlOnline: 'EVA_BattleControlOnline',
};

/** The slice technos whose select/move acknowledgements the client plays. */
export const VOICE_TECHNOS: readonly string[] = ['E2', 'HTNK', 'SMCV', 'HARV'];

/**
 * Candidate soundmd section names for the combat effects, most-preferred first. The
 * builder emits the first one that resolves in the mounted audio.
 */
export const EFFECT_CANDIDATES: Readonly<Record<string, readonly string[]>> = {
  impactSmall: ['Explosion01', 'Explosion05', 'ExplosionBarrel'],
  impactLarge: ['Explosion11', 'Explosion12', 'Explosion15'],
  explosionBig: ['Explosion15', 'ExplosionApocalypse', 'Explosion14', 'Explosion11'],
};

/**
 * Music theme stems to try, in order. `grinder` is a classic RA2 combat track; the
 * builder falls through to whatever theme WAV the install actually ships.
 */
export const MUSIC_CANDIDATES: readonly string[] = [
  'grinder', 'hellmarch', 'hellmrch', 'drok', 'destroy', 'industro', 'bully', 'optionx',
];

/** House whose EVA voice to prefer (the v1 slice is Soviet -> Russian speech). */
export const EVA_HOUSE_KEYS: readonly string[] = ['Russian', 'Allied', 'Yuri'];

/** The resolved manifest shape sent to the client as JSON. */
export interface AudioManifest {
  /** EVA logical event -> speech WAV stem. */
  readonly eva: Record<string, string>;
  /**
   * Techno id -> { select, move, attack } sound NAMES (soundmd sections the route resolves).
   * `attack` is the unit's VoiceAttack (comma-joined variants), played on an AttackEntity order.
   */
  readonly units: Record<string, { select?: string; move?: string; attack?: string }>;
  /** Weapon id (UPPERCASE, matching the sim's `w=` shot detail) -> report sound name. */
  readonly weapons: Record<string, string>;
  /** Effect key -> sound name (impactSmall / impactLarge / explosionBig). */
  readonly effects: Record<string, string>;
  /**
   * The chosen looping music theme stem, or '' when none is available. Retained for
   * BACKWARD COMPAT with the single-track manifest a running server may still serve; when
   * {@link playlist} is present the client advances through it and wraps, using `music`
   * only as a fallback first track. Always the playlist's first entry when a playlist exists.
   */
  readonly music: string;
  /**
   * The full resolvable Normal=yes thememd playlist, in file order. Present on the new
   * manifest; ABSENT on the old single-string manifest (the client falls back to `music`).
   */
  readonly playlist?: string[];
}

/** Pick the first EVA house speech stem that resolves for `evaSection`, or ''. */
function pickEvaSpeech(evaIni: IniFile, src: AudioSource, evaSection: string): string {
  const sec = evaIni.getSection(evaSection);
  if (!sec) return '';
  for (const houseKey of EVA_HOUSE_KEYS) {
    const stem = stripSoundName(sec.getString(houseKey));
    if (stem && src.available(stem)) return stem;
  }
  return '';
}

/** Pick the first candidate sound NAME that resolves, or ''. */
function pickAvailable(src: AudioSource, candidates: readonly string[]): string {
  for (const c of candidates) if (src.available(c)) return c;
  return '';
}

/**
 * Expand a voice NAME into a COMMA-JOINED list of individually-resolvable variant names, so the
 * client's ack rotation (ack.ts rotate(), which splits on comma) plays a DIFFERENT sample each time
 * instead of forever replaying the section's first sample.
 *
 * A rules VoiceSelect/VoiceMove value is a soundmd.ini [Section] whose `Sounds=` list names several
 * bank samples (e.g. `[E2_Select] Sounds=iconsea1 iconsea2 …`). The `/assets/audio/<name>` route
 * resolves a BARE section name to only its FIRST sample (audioSource.resolve step 3), so a manifest
 * carrying just the section name makes every ack identical. But each bank SAMPLE name resolves
 * directly (resolve step 2 — bankDecode), so we emit the list of resolvable sample names joined by
 * commas: the route serves each variant, and rotate() cycles them.
 *
 * Returns:
 *   * the comma-joined resolvable sample names when the section has a `Sounds=` list with >=1
 *     resolvable sample (the multi-variant case — the whole point of this fix), else
 *   * the original `name` when it is itself directly resolvable but is not a multi-sample section
 *     (a loose stem, a single-sample section, or a bare bank sample), else
 *   * '' when nothing resolves (caller drops it).
 */
export function expandVoiceVariants(src: AudioSource, name: string): string {
  const sec = src.soundIni.getSection(name);
  if (sec) {
    // Keep only the samples that actually resolve on THIS install (a partial bank still rotates
    // over what's present rather than 404ing on a missing variant mid-cycle).
    const variants = soundListOf(sec).filter((s) => src.available(s));
    if (variants.length >= 1) return variants.join(',');
  }
  // Not a multi-sample section: fall back to the name itself if it resolves at all.
  return src.available(name) ? name : '';
}

/**
 * Build the audio manifest from the mounted audio source + rules. `rulesDb`/`rulesIni`
 * provide the per-techno VoiceSelect/VoiceMove and per-weapon Report names.
 */
export function buildAudioManifest(src: AudioSource): AudioManifest {
  const eva: Record<string, string> = {};
  for (const [event, section] of Object.entries(EVA_EVENTS)) {
    const stem = pickEvaSpeech(src.evaIni, src, section);
    if (stem) eva[event] = stem;
  }

  const units: Record<string, { select?: string; move?: string; attack?: string }> = {};
  for (const techno of VOICE_TECHNOS) {
    const sec = src.rulesIni.getSection(techno);
    if (!sec) continue;
    const rec: { select?: string; move?: string; attack?: string } = {};
    const select = sec.getString('VoiceSelect').trim();
    const move = sec.getString('VoiceMove').trim();
    const attack = sec.getString('VoiceAttack').trim();
    // Expand each voice section into a comma-joined list of individually-resolvable sample names so
    // ack.ts rotate() plays a DIFFERENT variant each ack instead of always the section's first sample.
    const selectVariants = select ? expandVoiceVariants(src, select) : '';
    const moveVariants = move ? expandVoiceVariants(src, move) : '';
    const attackVariants = attack ? expandVoiceVariants(src, attack) : '';
    if (selectVariants) rec.select = selectVariants;
    if (moveVariants) rec.move = moveVariants;
    if (attackVariants) rec.attack = attackVariants;
    if (rec.select || rec.move || rec.attack) units[techno] = rec;
  }

  const weapons = buildWeaponReports(src);

  const effects: Record<string, string> = {};
  for (const [key, candidates] of Object.entries(EFFECT_CANDIDATES)) {
    const name = pickAvailable(src, candidates);
    if (name) effects[key] = name;
  }

  const playlist = buildMusicPlaylist(src);
  // `music` stays a single string for BACKWARD COMPAT (old clients read only this field): the
  // playlist's first entry when one exists, else the single-theme fallback.
  const music = playlist[0] ?? pickMusicTheme(src);

  const manifest: AudioManifest = { eva, units, weapons, effects, music };
  return playlist.length > 0 ? { ...manifest, playlist } : manifest;
}

/**
 * Build the weapon-report map keyed by UPPERCASE weapon id. Iterates ALL slice technos
 * (buildings + units — a defensive structure like NALASR has a Primary too, e.g. Vulcan
 * with Report=SentryGunAttack), reads each techno's Primary weapon from the rules INI, and
 * registers its Report sound under the weapon's UPPERCASE name.
 *
 * The key is UPPERCASE because the sim's ShotFired detail emits `w=<WEAPON>` in the weapon's
 * canonical (upper) form; the client's soundBridge.onShot looks up `weapons[w.toUpperCase()]`.
 * Keeping the manifest keys upper on this side makes both ends agree (the verified bug: the
 * manifest keyed mixed-case while the sim emitted upper, so no report ever resolved).
 *
 * Technos are enumerated via the typed rules DB (`allTechnos()` = the whole slice) when it is
 * present; a fake source without a rulesDb (unit tests) falls back to the VOICE_TECHNOS ids so
 * the unit voices' primaries still register. A missing/unresolvable Report is simply dropped.
 */
export function buildWeaponReports(src: AudioSource): Record<string, string> {
  const weapons: Record<string, string> = {};
  const technoIds = technoIdsOf(src);
  for (const id of technoIds) {
    const sec = src.rulesIni.getSection(id);
    if (!sec) continue;
    const primary = sec.getString('Primary').trim();
    if (!primary) continue;
    const wsec = src.rulesIni.getSection(primary);
    const report = wsec?.getString('Report').trim();
    if (report && src.available(report)) weapons[primary.toUpperCase()] = report;
  }
  return weapons;
}

/**
 * The techno ids to scan for weapon reports: the whole slice via the typed rules DB when
 * available, else the VOICE_TECHNOS fallback (test sources without a rulesDb). Deduped,
 * original case preserved (the rules-INI lookup is case-insensitive anyway).
 */
function technoIdsOf(src: AudioSource): string[] {
  const db = (src as { rulesDb?: { allTechnos?: () => { id: string }[] } }).rulesDb;
  if (db?.allTechnos) {
    const ids = db.allTechnos().map((t) => t.id);
    return ids.length > 0 ? ids : [...VOICE_TECHNOS];
  }
  return [...VOICE_TECHNOS];
}

/**
 * The full playable music playlist: every thememd.ini `[Theme]` whose `Normal=yes` (the tracks
 * the retail jukebox rotates through in a normal skirmish) that also resolves in the mounted
 * audio, in file order. Returns [] when the install ships none (the client then falls back to
 * the single-theme {@link pickMusicTheme}).
 */
export function buildMusicPlaylist(src: AudioSource): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const name of src.themeIni.sectionNames()) {
    const sec = src.themeIni.getSection(name);
    if (!sec || !sec.getBool('Normal')) continue;
    const stem = stripSoundName(sec.getString('Sound'));
    if (stem && src.available(stem) && !seen.has(stem)) {
      seen.add(stem);
      out.push(stem);
    }
  }
  return out;
}



/**
 * Choose a looping music theme: try {@link MUSIC_CANDIDATES} by stem, else fall back
 * to the first `Sound=` stem in thememd.ini that resolves. Returns '' if none exist.
 */
export function pickMusicTheme(src: AudioSource): string {
  const direct = pickAvailable(src, MUSIC_CANDIDATES);
  if (direct) return direct;
  // Fall back to any theme the install ships (thememd.ini [<Theme>] Sound=<stem>).
  for (const name of src.themeIni.sectionNames()) {
    const sec = src.themeIni.getSection(name);
    const stem = sec ? stripSoundName(sec.getString('Sound')) : '';
    if (stem && src.available(stem)) return stem;
  }
  return '';
}
