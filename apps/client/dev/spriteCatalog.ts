// Sprite-selection knowledge for the Soviet v1 slice.
//
// Which SHP the sandbox needs for each techno, and how to resolve a techno id to
// its on-disk art name. RA2 art naming (verified against the real install):
//
//   * A techno's drawn art comes from its `Image=` key. In retail YR this key is
//     on the techno's RULESMD section (e.g. `[E2] Image=CONS`), NOT artmd; the
//     resolver therefore prefers rulesmd `Image=`, then artmd `Image=`, then the
//     techno id itself.
//   * Buildings are drawn per THEATER via `NewTheater=yes`: the engine replaces
//     the SECOND character of the image stem with the theater letter. For the
//     temperate theater that letter is 'G' — so `NAPOWR` -> `NGPOWR.SHP`,
//     `NACNST` -> `NGCNST.SHP`, etc. (verified: those files exist and decode as
//     6-frame buildup SHPs; the un-substituted names do NOT exist in the mixes).
//   * Infantry/units keep their stem verbatim (E2's image `CONS` -> `CONS.SHP`,
//     a 602-frame all-facings sprite).
//
// FIDELITY — SHP vs VXL for the slice:
//   Buildings are SHP with buildup animations:
//     NACNST, NAPOWR, NAREFN, NAWEAP, NAHAND, NARADR, NALASR -> real SHP art
//     (theater-substituted, see resolveShpName).
//   Infantry is SHP:
//     E2 (Conscript) -> real SHP art (rulesmd Image=CONS -> cons.shp).
//   Vehicles are VXL (voxel) in retail:
//     SMCV, HARV, HTNK -> NO SHP body art (harv.shp/htnk.shp/smcv.shp are absent
//     from the mixes — confirmed). The dev server PRERENDERS the real .vxl/.hva
//     voxel model server-side into a 32-facing sprite atlas (see voxelRender.ts /
//     voxelCache.ts) and serves that, so vehicles show real voxel art. If the
//     .vxl/.hva are missing from an install, the server falls back to the
//     procedural colored-diamond placeholder (sprite.ts makeVehiclePlaceholder).
//     v1 renders BODY facing only; turret/barrel sections are posed at HVA frame 0
//     (turret articulation deferred — see voxelRender.ts).
//
// This table is the source of truth the assetPlugin consults to decide, per
// techno, whether to load a real SHP (and which name) or emit a placeholder.

/**
 * NewTheater theater letters keyed by theater name. RA2 replaces the 2nd char of
 * a NewTheater image stem with this letter. Only temperate is wired for the v1
 * slice; the others are recorded for completeness/forward compatibility.
 */
export const THEATER_LETTER: Readonly<Record<string, string>> = {
  temperate: 'g',
  snow: 'a',
  urban: 'u',
  newurban: 'n',
  lunar: 'l',
  desert: 'd',
};

/** True if the techno's art uses per-theater NewTheater name substitution. */
function isNewTheaterBuilding(typeName: string): boolean {
  const rec = sliceArtFor(typeName);
  return rec !== undefined && rec.kind === 'shp' && typeName.toUpperCase().startsWith('N') && !isInfantry(typeName);
}

/** Slice infantry ids (SHP but NOT theater-substituted). */
function isInfantry(typeName: string): boolean {
  return typeName.toUpperCase() === 'E2';
}

/**
 * Apply the NewTheater substitution to an image stem: replace the 2nd character
 * with the theater letter. Falls back to the stem unchanged for 1-char stems.
 */
export function applyNewTheater(stem: string, theater: string): string {
  const letter = THEATER_LETTER[theater.toLowerCase()] ?? THEATER_LETTER['temperate']!;
  const s = stem.toLowerCase();
  if (s.length < 2) return s;
  return s[0]! + letter + s.slice(2);
}

/**
 * How a techno's art is served.
 *   * `shp`   — a real SHP sprite (buildings, infantry).
 *   * `vxl`   — a prerendered VXL voxel model (retail vehicles), with a
 *               placeholder fallback if the .vxl/.hva are absent from the install.
 *   * `vxl-placeholder` — force the procedural placeholder (no voxel render).
 */
export type ArtKind = 'shp' | 'vxl' | 'vxl-placeholder';

/** One techno's art-selection record. */
export interface SliceArt {
  /** Techno id from the Soviet slice (rulesmd id). */
  readonly typeName: string;
  /** Whether real SHP art exists or a placeholder is substituted. */
  readonly kind: ArtKind;
  /**
   * Default art stem when artmd.ini has no `Image=` for this techno. For SHP
   * technos this is usually the techno id lowercased; the plugin still prefers
   * artmd `Image=` when present.
   */
  readonly defaultStem: string;
}

/**
 * The Soviet slice art table. Mirrors @vanguard/game SOVIET_SLICE. Buildings and
 * E2 have real SHP art; the three vehicles are VXL and get placeholders.
 */
export const SOVIET_SLICE_ART: readonly SliceArt[] = [
  // Buildings — SHP with buildup anims.
  { typeName: 'NACNST', kind: 'shp', defaultStem: 'nacnst' },
  { typeName: 'NAPOWR', kind: 'shp', defaultStem: 'napowr' },
  { typeName: 'NAREFN', kind: 'shp', defaultStem: 'narefn' },
  { typeName: 'NAWEAP', kind: 'shp', defaultStem: 'naweap' },
  { typeName: 'NAHAND', kind: 'shp', defaultStem: 'nahand' },
  { typeName: 'NARADR', kind: 'shp', defaultStem: 'naradr' },
  { typeName: 'NALASR', kind: 'shp', defaultStem: 'nalasr' },
  // Infantry — SHP.
  { typeName: 'E2', kind: 'shp', defaultStem: 'e2' },
  // Vehicles — real VXL voxel art, prerendered to 32-facing sprite atlases.
  { typeName: 'SMCV', kind: 'vxl', defaultStem: 'smcv' },
  { typeName: 'HARV', kind: 'vxl', defaultStem: 'harv' },
  { typeName: 'HTNK', kind: 'vxl', defaultStem: 'htnk' },
];

/** Look up a slice art record by techno id (case-insensitive). */
export function sliceArtFor(typeName: string): SliceArt | undefined {
  const upper = typeName.toUpperCase();
  return SOVIET_SLICE_ART.find((a) => a.typeName === upper);
}

/**
 * Resolve a techno id to its SHP file name for a given theater.
 *
 * Precedence for the art STEM: the resolved `Image=` (caller passes what it read
 * from rulesmd, falling back to artmd, else ''), then the slice default stem,
 * then the id itself. For NewTheater buildings the stem's 2nd char is then
 * replaced with the theater letter. Always returns a lowercase `<stem>.shp`.
 *
 * @param typeName techno id (e.g. `NAPOWR`).
 * @param image the resolved `Image=` value (rulesmd-preferred), or '' if none.
 * @param theater theater name (e.g. `temperate`) for NewTheater substitution.
 */
export function resolveShpName(typeName: string, image: string, theater = 'temperate'): string {
  const rec = sliceArtFor(typeName);
  let stem = image.trim().toLowerCase();
  if (!stem) stem = rec ? rec.defaultStem : typeName.toLowerCase();
  if (isNewTheaterBuilding(typeName)) {
    stem = applyNewTheater(stem, theater);
  }
  return `${stem}.shp`;
}

/**
 * Theater order for building/infantry SHP fallback. A NewTheater building's art name is
 * theater-substituted (NAPOWR -> nupowr.shp in urban, ngpowr.shp in temperate), but a given
 * install may ship the TILES for a theater without that theater's BUILDING SHPs — e.g. a YR-centric
 * install serving an urban (Arena) map has urban ground but no nupowr.shp/nucnst.shp, so every
 * Soviet building would 404 and render invisible. Temperate leads because its `*g*` building SHPs
 * are the ones the probed install actually ships; the rest round it out for completeness.
 */
export const TECHNO_FALLBACK_THEATERS: readonly string[] = [
  'temperate', 'snow', 'urban', 'newurban', 'desert', 'lunar',
];

/**
 * Resolve a techno's SHP file name with a CROSS-THEATER fallback. Tries the requested theater's
 * NewTheater-substituted name first (so a complete install is byte-identical to {@link resolveShpName}),
 * then, only for a NewTheater building whose theater-specific SHP is ABSENT, falls back to the same
 * building in a theater whose SHP IS present (`has` probes the VFS). Non-NewTheater technos (infantry,
 * verbatim stems) never vary by theater, so they resolve exactly as {@link resolveShpName}. When
 * nothing resolves the requested-theater name is returned unchanged, preserving the caller's 404 path.
 *
 * @param has predicate: does the mounted install contain this lowercase `<stem>.shp`?
 */
export function resolveShpNameWithFallback(
  typeName: string,
  image: string,
  theater: string,
  has: (shpName: string) => boolean,
): string {
  const primary = resolveShpName(typeName, image, theater);
  if (has(primary)) return primary;
  // Only NewTheater buildings vary by theater; anything else has no alternative to try.
  if (!isNewTheaterBuilding(typeName)) return primary;
  for (const th of TECHNO_FALLBACK_THEATERS) {
    if (th === theater.toLowerCase()) continue;
    const candidate = resolveShpName(typeName, image, th);
    if (has(candidate)) return candidate;
  }
  return primary; // nothing shipped — let the caller's src.shp() surface the 404
}
