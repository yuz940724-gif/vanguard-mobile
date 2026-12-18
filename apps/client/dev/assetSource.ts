// Node-side asset source: mounts the user's real RA2/YR install once and caches
// parsed files in memory. Used only by the Vite dev plugin; never bundled.
//
// Mount chain (assembled once, lazily, on first request):
//   top-level: ra2.mix, ra2md.mix (both read from RA2_DIR)
//   nested (mounted onto one Vfs, later mounts shadow earlier):
//     ra2.mix   -> conquer.mix, cache.mix, local.mix, isotemp.mix, tem.mix,
//                  generic.mix
//     ra2md.mix -> conqmd.mix, cachemd.mix, localmd.mix, isotemmd.mix,
//                  genermd.mix
//   The MD (Yuri's Revenge) nested mixes are mounted last so YR data wins, and
//   the rules/art/theater INIs (rulesmd.ini, artmd.ini, temperatmd.ini) resolve
//   from localmd.mix. This mirrors the patterns in the formats integration tests.
//
// Everything is read straight out of RA2_DIR into memory — no file is ever
// copied into the repo or written to disk. Parsed artifacts (rules INIs, the
// RulesDb, palettes, SHPs) are memoized so repeated asset requests are cheap.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  IniFile,
  parseIni,
  MixFile,
  Palette,
  RulesDb,
  ShpFile,
  TmpFile,
  Vfs,
  VxlFile,
  HvaFile,
} from '@vanguard/formats';
import { parseSequenceSection, type SequenceTable } from './sequence.js';

/** Thrown when RA2_DIR is unset or a required file is missing; carries an HTTP status. */
export class AssetError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'AssetError';
  }
}

// Theater tile mixes carry the per-theater terrain templates (TMP files): the
// `iso<theater>*.mix` archives hold the .tem/.urb/.sno/... tiles a map draws.
// Temperate AND urban are mounted so maps in either theater (e.g. Dustbowl =
// temperate, Arena = urban) resolve their ground tiles; without the matching
// theater mix, every terrain cell silently fails to resolve and the map renders
// as black. (Other theaters — snow/lunar/newurban/desert — are added here as
// their maps come into scope.)
/** Nested mixes to mount from ra2.mix (base game), in load order. */
const BASE_NESTED = [
  'conquer.mix', 'cache.mix', 'local.mix',
  'isotemp.mix', 'tem.mix', // temperate theater tiles
  'isourb.mix', 'urb.mix', 'urban.mix', // urban theater tiles
  // Sidebar chrome + cameo strips (radar frame, tab buttons, per-unit cameo SHPs
  // when an install ships them here). Mounted so /assets/cameo can serve real art.
  'sidec01.mix', 'sidec02.mix',
  'generic.mix',
  // The retail build icons (…ICON.shp) live here — the sidebar's real cameo art.
  'cameo.mix',
];
/** Nested mixes to mount from ra2md.mix (Yuri's Revenge), mounted after the base. */
const MD_NESTED = [
  'conqmd.mix', 'cachemd.mix', 'localmd.mix',
  'isotemmd.mix', // temperate theater tiles (MD)
  'isourbmd.mix', // urban theater tiles (MD)
  'genermd.mix',
  'cameomd.mix', // YR cameo shadows/additions over the base cameo.mix
];

/**
 * A mounted, cached view of the user's install. Construct via {@link open}. Holds
 * the assembled Vfs and memoizes parsed rules/art/palettes/sprites.
 */
export class AssetSource {
  private constructor(
    readonly vfs: Vfs,
    readonly ra2Dir: string,
  ) {}

  private _rulesIni?: IniFile;
  private _artIni?: IniFile;
  private _db?: RulesDb;
  private readonly palettes = new Map<string, Palette>();
  private readonly shps = new Map<string, ShpFile>();
  private readonly tmps = new Map<string, TmpFile>();
  private readonly vxls = new Map<string, VxlFile>();
  private readonly hvas = new Map<string, HvaFile>();
  private readonly theaterInis = new Map<string, IniFile>();

  /**
   * Mount the install rooted at `ra2Dir`. Throws {@link AssetError} (500) if
   * `ra2Dir` is falsy or ra2.mix/ra2md.mix cannot be read.
   */
  static open(ra2Dir: string | undefined): AssetSource {
    if (!ra2Dir) {
      throw new AssetError(
        'RA2_DIR is not set. Point it at a real Red Alert 2 / Yuri\'s Revenge install to serve assets.',
        500,
      );
    }
    const readTop = (name: string): Uint8Array => {
      try {
        const buf = readFileSync(join(ra2Dir, name));
        return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      } catch {
        throw new AssetError(
          `Could not read ${name} from RA2_DIR (${ra2Dir}). Is this a valid RA2/YR install?`,
          500,
        );
      }
    };

    const ra2 = MixFile.parse(readTop('ra2.mix'));
    const ra2md = MixFile.parse(readTop('ra2md.mix'));
    const vfs = new Vfs();
    vfs.mount(ra2);
    vfs.mount(ra2md);
    for (const name of BASE_NESTED) vfs.mountNested(ra2, name);
    for (const name of MD_NESTED) vfs.mountNested(ra2md, name);

    return new AssetSource(vfs, ra2Dir);
  }

  /** Read a file from the mounted VFS, or throw {@link AssetError} (404). */
  private require(name: string): Uint8Array {
    const bytes = this.vfs.openFile(name);
    if (!bytes) throw new AssetError(`asset not found in install: ${name}`, 404);
    return bytes;
  }

  /** Parsed rulesmd.ini (memoized). */
  rulesIni(): IniFile {
    if (!this._rulesIni) this._rulesIni = parseIni(this.require('rulesmd.ini'));
    return this._rulesIni;
  }

  /** Parsed artmd.ini (memoized). */
  artIni(): IniFile {
    if (!this._artIni) this._artIni = parseIni(this.require('artmd.ini'));
    return this._artIni;
  }

  /**
   * The raw aimd.ini bytes from the install (the AI TaskForces / Scripts / TeamTypes
   * the skirmish bot draws its squad compositions from). Served verbatim to the
   * client, which rebuilds the AiDb with AiDb.build(parseIni(text)); we do not parse
   * it here to keep the wire a single plain-text blob (no bespoke AI serializer).
   */
  aimdText(): string {
    return new TextDecoder('latin1').decode(this.require('aimd.ini'));
  }

  /** The typed RulesDb built from rulesmd + artmd (memoized). */
  rulesDb(): RulesDb {
    if (!this._db) this._db = RulesDb.build(this.rulesIni(), this.artIni());
    return this._db;
  }

  /**
   * Resolve a techno's `Image=` stem: rulesmd `[id] Image=` first, then artmd
   * `[id] Image=`, else '' (caller falls back to the id / slice default).
   */
  imageStemFor(typeName: string): string {
    const fromRules = this.rulesIni().getSection(typeName)?.getString('Image').trim() ?? '';
    if (fromRules) return fromRules;
    return this.artIni().getSection(typeName)?.getString('Image').trim() ?? '';
  }

  /**
   * The artmd `Buildup=<image>` value for a building techno (the one-shot buildup
   * SHP image stem), or '' when unset. Read from the techno's own art section or
   * its image section. The caller applies NewTheater theater-substitution + the
   * `.shp` extension.
   */
  buildupImageFor(typeName: string): string {
    const art = this.artIni();
    const image = this.imageStemFor(typeName) || typeName;
    return (
      art.getSection(typeName)?.getString('Buildup').trim() ||
      art.getSection(image)?.getString('Buildup').trim() ||
      ''
    );
  }

  /**
   * The artmd `ActiveAnim=<image>` stem for a building techno — the PRIMARY looping
   * running-structure overlay SHP (power-plant hum, radar-dish sweep, refinery pumps),
   * or '' when the building declares no active anim. Read from the techno's own art
   * section or its image section.
   *
   * IMPORTANT: this stem is arbitrary art — it is NOT `<image>_A`. Real artmd names it
   * per-building: `[NAPOWR] ActiveAnim=NAPOWR_A` but `[NAREFN] ActiveAnim=NAREFNL1`. The
   * caller applies NewTheater theater-substitution + `.shp` (so NAREFNL1 -> ngrefnl1.shp).
   * RA2 also supports ActiveAnimTwo..Four + SpecialAnim (secondary overlays); the render
   * layer wires ONE overlay per building today, so we surface only the primary ActiveAnim.
   * TODO(cd-parity): wire the L2-L4 chain + SpecialAnim once the render layer composites
   * multiple active-anim overlays (see packages/render entities idleAnim path).
   */
  activeAnimImageFor(typeName: string): string {
    const art = this.artIni();
    const image = this.imageStemFor(typeName) || typeName;
    return (
      art.getSection(typeName)?.getString('ActiveAnim').trim() ||
      art.getSection(image)?.getString('ActiveAnim').trim() ||
      ''
    );
  }

  /**
   * The artmd `Cameo=<image>` stem for a techno (the sidebar icon SHP name, sans
   * extension), or '' when unset. RA2 stores a per-techno cameo name here (e.g.
   * `[NAPOWR] Cameo=NPWRICON`); the caller appends `.shp` and checks {@link has}.
   * Read from the techno's own art section or its image section.
   */
  cameoImageFor(typeName: string): string {
    const art = this.artIni();
    const image = this.imageStemFor(typeName) || typeName;
    return (
      art.getSection(typeName)?.getString('Cameo').trim() ||
      art.getSection(image)?.getString('Cameo').trim() ||
      ''
    );
  }

  /**
   * The parsed animation [Sequence] for an infantry techno, or undefined. Resolves
   * the techno's ART section (its `Image=` stem, else the id), reads its
   * `Sequence=<name>` key, and parses the named artmd `[<name>]` section (e.g.
   * E2 -> image CONS -> `[CONS] Sequence=ConSequence` -> `[ConSequence]`). Undefined
   * when the techno has no Sequence (buildings/vehicles) or the section is missing.
   */
  sequenceFor(typeName: string): SequenceTable | undefined {
    const art = this.artIni();
    const image = this.imageStemFor(typeName) || typeName;
    // The Sequence= key can live on the techno's own art section or its image section.
    const seqName =
      art.getSection(typeName)?.getString('Sequence').trim() ||
      art.getSection(image)?.getString('Sequence').trim() ||
      '';
    if (!seqName) return undefined;
    return parseSequenceSection(art, seqName);
  }

  /** A parsed palette by name (memoized). Throws 404 if absent. */
  palette(name: string): Palette {
    let pal = this.palettes.get(name);
    if (!pal) {
      pal = Palette.parse(this.require(name));
      this.palettes.set(name, pal);
    }
    return pal;
  }

  /** A parsed SHP by name (memoized). Throws 404 if absent. */
  shp(name: string): ShpFile {
    let shp = this.shps.get(name);
    if (!shp) {
      shp = ShpFile.parse(this.require(name));
      this.shps.set(name, shp);
    }
    return shp;
  }

  /** A parsed TMP tile file by name (memoized). Throws 404 if absent. */
  tmp(name: string): TmpFile {
    let tmp = this.tmps.get(name);
    if (!tmp) {
      tmp = TmpFile.parse(this.require(name));
      this.tmps.set(name, tmp);
    }
    return tmp;
  }

  /** Raw bytes of a VFS file if present, else undefined (no throw). */
  tryRead(name: string): Uint8Array | undefined {
    return this.vfs.openFile(name) ?? undefined;
  }

  /** A parsed VXL voxel model by name (memoized). Throws 404 if absent. */
  vxl(name: string): VxlFile {
    let vxl = this.vxls.get(name);
    if (!vxl) {
      vxl = VxlFile.parse(this.require(name));
      this.vxls.set(name, vxl);
    }
    return vxl;
  }

  /** A parsed HVA animation by name (memoized). Throws 404 if absent. */
  hva(name: string): HvaFile {
    let hva = this.hvas.get(name);
    if (!hva) {
      hva = HvaFile.parse(this.require(name));
      this.hvas.set(name, hva);
    }
    return hva;
  }

  /**
   * A parsed theater INI (memoized). Theater INIs are latin1-encoded and are
   * parsed as text; the caller passes the file name (e.g. `temperatmd.ini`).
   */
  iniLatin1(name: string): IniFile {
    let ini = this.theaterInis.get(name);
    if (!ini) {
      const text = new TextDecoder('latin1').decode(this.require(name));
      ini = parseIni(text);
      this.theaterInis.set(name, ini);
    }
    return ini;
  }

  /** True if a file exists in the mounted VFS. */
  has(name: string): boolean {
    return this.vfs.exists(name);
  }

  /** Raw file bytes, or throw 404. Exposed for map packages read from RA2_DIR. */
  read(name: string): Uint8Array {
    return this.require(name);
  }

  /** Read a top-level file directly from RA2_DIR (e.g. a `.mmx` map package). */
  readTopLevel(name: string): Uint8Array {
    try {
      const buf = readFileSync(join(this.ra2Dir, name));
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    } catch {
      throw new AssetError(`map package not found in RA2_DIR: ${name}`, 404);
    }
  }
}
