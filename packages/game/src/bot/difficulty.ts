// Difficulty presets — parameter bundles over the module constants.
//
// Each field maps a module tuning knob to a vanilla RA2 AI lever (documented
// inline). The three presets (easy / normal / hard) are frozen bundles the
// facade selects; a module reads its slice of this bundle rather than a global
// constant, so difficulty is data, not branching. All values are integers (or
// integer ratios) — the determinism contract forbids floats.
//
// VANILLA LEVER MAPPING (RA2 [AI] / [General] section and aimd behaviour):
//   * harvestersPerRefinery  <- retail AI keeps ~1-2 harvesters per refinery; the
//                               "harder AI expands its economy faster" behaviour.
//   * powerMargin            <- how much spare Power the AI keeps buffered before it
//                               is considered "needs another reactor" (retail AIs
//                               overbuild power; easy AI runs closer to the edge).
//   * creditReserve          <- the credits headroom the AI keeps before committing to
//                               army production, mirroring the retail AI's tendency to
//                               bank before teching (harder = less cautious, spends sooner).
//   * squadSizeMul (num/den) <- multiplier on the aimd TaskForce member counts. Retail
//                               easy/medium/hard scale team sizes (the AITriggerTypes
//                               easy/normal/hard weight columns); we approximate with a
//                               size multiplier since the trigger layer is deferred.
//   * attackCadenceTicks     <- how often squadManager re-evaluates launching a wave,
//                               mirroring the retail AI's team-recruit cadence (harder AI
//                               attacks in tighter waves).
//   * throttleK              <- global decision throttle (in ticks) for the heavy modules;
//                               mirrors the AI "think" interval — harder AIs react faster.
//   * retreatStrengthPct     <- squad retreat threshold: pull back below this % of the
//                               squad's launch strength. Harder AI is more aggressive
//                               (retreats later / at a lower threshold).
//   * defenseRadiusCells     <- how far from a base building the defender treats a hostile
//                               as a threat; harder AI defends a wider perimeter.
//   * defenseTarget          <- how many STATIC DEFENSE structures the AI aims to own; retail
//                               AIs build base defenses and harder AIs build more (easy 1,
//                               hard 4). 0 disables defense construction.
//   * maxFactoriesEach       <- cap on each production factory (barracks / war factory); retail
//                               AIs add a second factory to scale output (hard 2, else 1).

/** The tunable parameter bundle every module reads its slice of. */
export interface DifficultyParams {
  /** Human-readable preset id. */
  readonly name: 'easy' | 'normal' | 'hard';

  // -- unitBuilder --
  /** Target harvesters to keep per owned refinery. */
  readonly harvestersPerRefinery: number;

  // -- baseBuilder --
  /** Spare (produced - drained) power kept before building another reactor. */
  readonly powerMargin: number;

  // -- unitBuilder / squadManager --
  /** Credits kept in reserve before committing to army production. */
  readonly creditReserve: number;
  /** Army-composition size multiplier numerator (over squad targets). */
  readonly squadSizeMulNum: number;
  /** Army-composition size multiplier denominator. */
  readonly squadSizeMulDen: number;

  // -- squadManager --
  /** Ticks between attack-wave re-evaluations (decision cadence). */
  readonly attackCadenceTicks: number;
  /** Retreat when a launched squad drops below this % of its launch strength. */
  readonly retreatStrengthPct: number;

  // -- defender --
  /** Base-defense perimeter radius, in cells, around each owned building. */
  readonly defenseRadiusCells: number;

  // -- baseBuilder --
  /**
   * How many STATIC DEFENSE structures (sentry/flak/tesla — armed non-factory buildings)
   * the AI aims to own. Retail AIs build base defenses; harder AIs build more of them, so
   * this is a difficulty lever (easy few, hard many). 0 disables defense construction.
   */
  readonly defenseTarget: number;
  /**
   * Max count of each production factory (barracks / war factory) the AI builds. Retail/CD
   * AIs add a SECOND factory to scale army output; harder AIs field more factories. 1 = the
   * old single-factory behaviour.
   */
  readonly maxFactoriesEach: number;

  // -- global --
  /** Decision-throttle period K (ticks) shared by the heavy modules. */
  readonly throttleK: number;
}

/**
 * EASY — a slow, cautious AI: fewer harvesters, small over-cautious credit
 * reserve, smaller squads (half size), slow attack cadence, slow think loop,
 * retreats early, defends only a tight perimeter. Mirrors retail "Easy".
 */
export const EASY: DifficultyParams = {
  name: 'easy',
  harvestersPerRefinery: 1,
  powerMargin: 50,
  creditReserve: 1500,
  squadSizeMulNum: 1,
  squadSizeMulDen: 2,
  attackCadenceTicks: 120, // ~8s at 15 tps
  retreatStrengthPct: 60,
  defenseRadiusCells: 8,
  defenseTarget: 1, // token defense
  maxFactoriesEach: 1,
  throttleK: 30, // think every ~2s
};

/**
 * NORMAL — the baseline: two harvesters per refinery, moderate reserves,
 * full-size squads, medium cadence. Mirrors retail "Medium".
 */
export const NORMAL: DifficultyParams = {
  name: 'normal',
  harvestersPerRefinery: 2,
  powerMargin: 100,
  creditReserve: 1000,
  squadSizeMulNum: 1,
  squadSizeMulDen: 1,
  attackCadenceTicks: 75, // ~5s
  retreatStrengthPct: 45,
  defenseRadiusCells: 10,
  defenseTarget: 2,
  maxFactoriesEach: 1,
  throttleK: 15, // think every ~1s
};

/**
 * HARD — an aggressive, fast-reacting AI: more harvesters, thin power buffer,
 * spends sooner (low reserve), oversized squads (1.5x), tight attack cadence,
 * fast think loop, retreats late, defends a wide perimeter. Mirrors retail "Hard".
 */
export const HARD: DifficultyParams = {
  name: 'hard',
  harvestersPerRefinery: 3,
  powerMargin: 150,
  creditReserve: 500,
  squadSizeMulNum: 3,
  squadSizeMulDen: 2,
  attackCadenceTicks: 45, // ~3s
  retreatStrengthPct: 30,
  defenseRadiusCells: 14,
  defenseTarget: 4,
  maxFactoriesEach: 2,
  throttleK: 8, // think ~every 0.5s
};

/** All presets keyed by name (for a caller that selects by a config string). */
export const DIFFICULTY_PRESETS: Readonly<Record<DifficultyParams['name'], DifficultyParams>> = {
  easy: EASY,
  normal: NORMAL,
  hard: HARD,
};

/** Resolve a preset by name, defaulting to NORMAL for an unknown id. */
export function difficultyByName(name: string): DifficultyParams {
  switch (name.toLowerCase()) {
    case 'easy':
      return EASY;
    case 'hard':
      return HARD;
    case 'normal':
    default:
      return NORMAL;
  }
}
