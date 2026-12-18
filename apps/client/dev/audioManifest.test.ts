import { describe, expect, it } from 'vitest';
import { parseIni } from '@vanguard/formats';
import { buildAudioManifest, pickMusicTheme, expandVoiceVariants, EVA_EVENTS, EFFECT_CANDIDATES } from './audioManifest.js';
import type { AudioSource } from './audioSource.js';

/** Build a fake AudioSource over hand-written INIs + an `available` allow-set. */
function fakeSource(opts: {
  eva?: string;
  sound?: string;
  theme?: string;
  rules?: string;
  available: Set<string>;
}): AudioSource {
  const evaIni = parseIni(opts.eva ?? '');
  const soundIni = parseIni(opts.sound ?? '');
  const themeIni = parseIni(opts.theme ?? '');
  const rulesIni = parseIni(opts.rules ?? '');
  return {
    evaIni,
    soundIni,
    themeIni,
    rulesIni,
    available: (name: string) => opts.available.has(name),
  } as unknown as AudioSource;
}

const EVA_INI = `
[EVA_ConstructionComplete]
Russian=csof048
Allied=ceva048
[EVA_UnitReady]
Russian=csof062
[EVA_LowPower]
Russian=csof053
[EVA_UnitLost]
Russian=csof064
[EVA_OurBaseIsUnderAttack]
Russian=csof055
[EVA_YouAreVictorious]
Russian=csof001
[EVA_YouHaveLost]
Russian=csof002
[EVA_CannotDeployHere]
Russian=csof063
[EVA_UnitPromoted]
Russian=csof079
[EVA_InsufficientFunds]
Russian=csof050
[EVA_NewConstructionOptions]
Russian=csof049
[EVA_Training]
Russian=csof070
[EVA_Building]
Russian=csof071
[EVA_BattleControlOnline]
Russian=csof072
`;

const RULES_INI = `
[E2]
Primary=M1Carbine
VoiceSelect=ConscriptSelect
VoiceMove=ConscriptMove
[M1Carbine]
Report=ConscriptAttack
[HTNK]
Primary=120mm
VoiceSelect=GenSovVehicleSelect
VoiceMove=GenSovVehicleMove
[120mm]
Report=RhinoTankAttack
`;

describe('buildAudioManifest', () => {
  it('maps EVA events to the first available house speech stem', () => {
    const src = fakeSource({ eva: EVA_INI, available: new Set(['csof048', 'csof062', 'csof053', 'csof064', 'csof055']) });
    const m = buildAudioManifest(src);
    expect(m.eva['ConstructionComplete']).toBe('csof048');
    expect(m.eva['UnitReady']).toBe('csof062');
    expect(m.eva['LowPower']).toBe('csof053');
    expect(m.eva['UnitLost']).toBe('csof064');
    expect(m.eva['BaseUnderAttack']).toBe('csof055');
  });

  it('prefers the Russian house but falls back to Allied when Russian is unavailable', () => {
    const src = fakeSource({ eva: EVA_INI, available: new Set(['ceva048']) });
    const m = buildAudioManifest(src);
    expect(m.eva['ConstructionComplete']).toBe('ceva048');
  });

  it('drops an EVA event whose speech does not resolve', () => {
    const src = fakeSource({ eva: EVA_INI, available: new Set([]) });
    const m = buildAudioManifest(src);
    expect(m.eva['ConstructionComplete']).toBeUndefined();
  });

  it('maps techno select/move voices and weapon reports from the rules', () => {
    const src = fakeSource({
      rules: RULES_INI,
      available: new Set([
        'ConscriptSelect', 'ConscriptMove', 'ConscriptAttack',
        'GenSovVehicleSelect', 'GenSovVehicleMove', 'RhinoTankAttack',
      ]),
    });
    const m = buildAudioManifest(src);
    expect(m.units['E2']).toEqual({ select: 'ConscriptSelect', move: 'ConscriptMove' });
    expect(m.units['HTNK']).toEqual({ select: 'GenSovVehicleSelect', move: 'GenSovVehicleMove' });
    // Weapon reports are keyed UPPERCASE (the sim emits `w=<WEAPON>` in canonical upper form).
    expect(m.weapons['M1CARBINE']).toBe('ConscriptAttack');
    expect(m.weapons['120MM']).toBe('RhinoTankAttack');
  });

  it('picks the first available effect candidate for each key', () => {
    const src = fakeSource({ available: new Set(['Explosion01', 'Explosion11', 'Explosion15']) });
    const m = buildAudioManifest(src);
    expect(m.effects['impactSmall']).toBe(EFFECT_CANDIDATES['impactSmall']![0]);
    expect(m.effects['impactLarge']).toBe('Explosion11');
    expect(m.effects['explosionBig']).toBe('Explosion15');
  });

  it('emits every logical EVA event key it can resolve', () => {
    const src = fakeSource({ eva: EVA_INI, available: new Set(['csof048', 'csof062', 'csof053', 'csof064', 'csof055', 'csof001', 'csof002', 'csof063', 'csof079', 'csof050', 'csof049', 'csof070', 'csof071', 'csof072']) });
    const m = buildAudioManifest(src);
    for (const key of Object.keys(EVA_EVENTS)) expect(m.eva[key]).toBeDefined();
  });

  it('resolves the CannotDeploy / UnitPromoted / SilosNeeded cues the soundBridge wires', () => {
    const src = fakeSource({ eva: EVA_INI, available: new Set(['csof063', 'csof079', 'csof050']) });
    const m = buildAudioManifest(src);
    expect(m.eva['CannotDeploy']).toBe('csof063'); // EVA_CannotDeployHere
    expect(m.eva['UnitPromoted']).toBe('csof079'); // EVA_UnitPromoted
    expect(m.eva['SilosNeeded']).toBe('csof050'); // EVA_InsufficientFunds (no retail "Silos needed")
  });

  it('resolves the match-end victory/defeat EVA speech', () => {
    const src = fakeSource({ eva: EVA_INI, available: new Set(['csof001', 'csof002']) });
    const m = buildAudioManifest(src);
    expect(m.eva['Victory']).toBe('csof001');
    expect(m.eva['Defeat']).toBe('csof002');
  });

  it('expands a voice section Sounds= list into a comma-joined multi-variant name (ack rotation)', () => {
    // The retail layout: VoiceSelect points at a soundmd section whose Sounds= lists several bank
    // samples. Emitting the SECTION name would make every ack replay only the first sample (the bug);
    // we emit the resolvable sample names comma-joined so ack.ts rotate() cycles distinct variants.
    const src = fakeSource({
      rules: RULES_INI,
      sound: `
[ConscriptSelect]
Sounds=iconsea1 iconsea2 iconsea3
[ConscriptMove]
Sounds=iconmov1 iconmov2
`,
      available: new Set([
        'iconsea1', 'iconsea2', 'iconsea3', 'iconmov1', 'iconmov2',
        'GenSovVehicleSelect', 'GenSovVehicleMove', 'ConscriptAttack', 'RhinoTankAttack',
      ]),
    });
    const m = buildAudioManifest(src);
    // E2 select expands to 3 comma-joined variants; move to 2.
    expect(m.units['E2']!.select).toBe('iconsea1,iconsea2,iconsea3');
    expect(m.units['E2']!.select!.split(',').length).toBe(3);
    expect(m.units['E2']!.move).toBe('iconmov1,iconmov2');
    // HTNK has no soundmd section here -> falls back to the resolvable section name itself (single).
    expect(m.units['HTNK']!.select).toBe('GenSovVehicleSelect');
  });

  it('emits VoiceAttack as units[type].attack (expanded to variants)', () => {
    const src = fakeSource({
      rules: `
[E2]
Primary=M1Carbine
VoiceSelect=ConscriptSelect
VoiceMove=ConscriptMove
VoiceAttack=ConscriptAttackVoice
[M1Carbine]
Report=ConscriptAttack
`,
      sound: `
[ConscriptAttackVoice]
Sounds=icatk1 icatk2
`,
      available: new Set(['ConscriptSelect', 'ConscriptMove', 'ConscriptAttack', 'icatk1', 'icatk2']),
    });
    const m = buildAudioManifest(src);
    // Attack voice expands to its two resolvable variants (ack rotation), like select/move.
    expect(m.units['E2']!.attack).toBe('icatk1,icatk2');
  });

  it('omits attack when a unit has no VoiceAttack', () => {
    const src = fakeSource({
      rules: RULES_INI, // E2/HTNK have no VoiceAttack
      available: new Set(['ConscriptSelect', 'ConscriptMove', 'ConscriptAttack']),
    });
    const m = buildAudioManifest(src);
    expect(m.units['E2']!.attack).toBeUndefined();
  });

  it('registers ARMED-BUILDING weapon reports (NALASR Primary=Vulcan Report=SentryGunAttack), keyed UPPER', () => {
    // The whole-slice scan (rulesDb.allTechnos) must reach defensive STRUCTURES, not just units:
    // a base defense fires a Primary with a Report just like a unit. Uppercase-key both sides so
    // the sim's `w=VULCAN` shot detail resolves the report.
    const rulesDb = {
      allTechnos: () => [{ id: 'E2' }, { id: 'NALASR' }],
    };
    const src = {
      evaIni: parseIni(''),
      soundIni: parseIni(''),
      themeIni: parseIni(''),
      rulesIni: parseIni(`
[E2]
Primary=M1Carbine
[M1Carbine]
Report=ConscriptAttack
[NALASR]
Primary=Vulcan
[Vulcan]
Report=SentryGunAttack
`),
      rulesDb,
      available: (name: string) => new Set(['ConscriptAttack', 'SentryGunAttack']).has(name),
    } as unknown as AudioSource;
    const m = buildAudioManifest(src);
    expect(m.weapons['VULCAN']).toBe('SentryGunAttack'); // the armed building's report
    expect(m.weapons['M1CARBINE']).toBe('ConscriptAttack'); // still upper-keyed
  });

  it('emits the full Normal=yes thememd playlist (music = first track, backward-compat)', () => {
    const src = fakeSource({
      theme: `
[TrackA]
Sound=trackA
Normal=yes
[TrackNo]
Sound=trackNo
Normal=no
[TrackB]
Sound=trackB
Normal=yes
[TrackMissing]
Sound=notpresent
Normal=yes
`,
      available: new Set(['trackA', 'trackB']), // notpresent does not resolve; trackNo is Normal=no
    });
    const m = buildAudioManifest(src);
    // Only resolvable Normal=yes tracks, in file order.
    expect(m.playlist).toEqual(['trackA', 'trackB']);
    // Backward-compat single string is the playlist's first entry.
    expect(m.music).toBe('trackA');
  });

  it('omits the playlist entirely when no Normal=yes theme resolves (old single-string shape)', () => {
    const src = fakeSource({
      theme: '[SomeTheme]\nSound=grinder\nNormal=yes\n',
      // grinder is a MUSIC_CANDIDATES stem, but Normal-track does not resolve here.
      available: new Set([]),
    });
    const m = buildAudioManifest(src);
    expect(m.playlist).toBeUndefined();
    expect(m.music).toBe(''); // no resolvable theme at all
  });
});

describe('expandVoiceVariants', () => {
  const src = fakeSource({
    sound: `
[MultiSel]
Sounds=$sampA sampB ?sampC
[OneSel]
Sounds=only1
[PartialSel]
Sounds=present missing
`,
    available: new Set(['sampA', 'sampB', 'sampC', 'only1', 'present', 'LooseStem']),
  });

  it('joins all resolvable Sounds= samples with commas (control prefixes stripped)', () => {
    // $ / ? Westwood control prefixes are stripped by soundListOf, so sampA/sampC still resolve.
    expect(expandVoiceVariants(src, 'MultiSel')).toBe('sampA,sampB,sampC');
  });

  it('drops unavailable samples but keeps the present ones (partial bank)', () => {
    expect(expandVoiceVariants(src, 'PartialSel')).toBe('present');
  });

  it('a single-sample section yields one name (rotate passes it through)', () => {
    expect(expandVoiceVariants(src, 'OneSel')).toBe('only1');
  });

  it('a name with no section falls back to itself when directly resolvable', () => {
    expect(expandVoiceVariants(src, 'LooseStem')).toBe('LooseStem');
  });

  it("returns '' when nothing resolves", () => {
    expect(expandVoiceVariants(src, 'Nonexistent')).toBe('');
  });
});

describe('pickMusicTheme', () => {
  it('prefers grinder when available', () => {
    const src = fakeSource({ available: new Set(['grinder', 'drok']) });
    expect(pickMusicTheme(src)).toBe('grinder');
  });

  it('falls back to a thememd.ini Sound= stem when no known candidate exists', () => {
    const theme = '[SomeTheme]\nSound=customtrack\n';
    const src = fakeSource({ theme, available: new Set(['customtrack']) });
    expect(pickMusicTheme(src)).toBe('customtrack');
  });

  it('returns empty string when the install ships no usable theme', () => {
    const src = fakeSource({ available: new Set([]) });
    expect(pickMusicTheme(src)).toBe('');
  });
});
