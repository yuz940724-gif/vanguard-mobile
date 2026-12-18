// squadManager — forms attack squads from idle combat units and launches waves.
//
// RESPONSIBILITIES
//   1. CHOOSE a target TaskForce composition from the aimd task forces resolvable
//      against the buildable slice (resolveTaskForcesFor). Selection is SEEDED:
//      we draw from the usable list weighted by the referencing TeamType's
//      Priority when one is available, else uniformly — using the BOT'S OWN rng
//      (never world.rng), so the choice is deterministic per (world, seed).
//   2. Expose that composition as the ARMY-COMPOSITION TARGET (unitBuilder reads
//      it to decide what to produce). The target is scaled by the difficulty
//      squad-size multiplier.
//   3. When enough idle combat units exist to satisfy the composition, FORM a
//      squad (a deterministic membership: idle units in ascending entity-id order)
//      and LAUNCH an attack wave: AttackMove every member toward the enemy base
//      centroid.
//   4. RETREAT rule: while a squad is out, if its surviving strength drops below
//      difficulty.retreatStrengthPct of its launch strength, AttackMove the
//      survivors back to our own base centroid.
//
// THROTTLE. The composition CHOICE is re-evaluated only when there is no live
// squad, and launch/retreat checks run every `attackCadenceTicks` ticks (not
// every tick). All thresholds are named difficulty fields.

import type { Entity, OrderDraft, SimGameRules, SimRng, World } from '@vanguard/sim';
import { OrderKind, EntityState, firstFreeRingCell, reachableSet } from '@vanguard/sim';
import {
  resolveTaskForcesFor,
  type TaskForce,
  type TeamType,
} from '@vanguard/formats';

import {
  type BotContext,
  type BotModule,
  baseCentroid,
  buildingDefOf,
  conYardOf,
  ownedBuildings,
  ownedUnits,
  typeNameOf,
  unitDefOf,
} from './types.js';
import { threatsNearBase, idleDefenders } from './defender.js';

/** A per-type unit count target (uppercased type id -> desired count). */
export type Composition = ReadonlyMap<string, number>;

/**
 * The squadManager's live plan, exposed so unitBuilder can read the army target
 * and tests can assert launch behaviour. `squad` is the currently-launched squad
 * (member entity ids + its recorded launch strength), or null when none is out.
 */
export interface SquadPlan {
  /** The chosen (difficulty-scaled) composition target, or null if none resolvable. */
  readonly composition: Composition | null;
  /** The active launched squad, or null when idle. */
  readonly squad: ActiveSquad | null;
}

/** A launched attack squad: its members and the strength it launched with. */
export interface ActiveSquad {
  /** Member entity ids (ascending) chosen at launch. */
  readonly memberIds: readonly number[];
  /** Sum of member hp at launch (the "full strength" retreat baseline). */
  readonly launchStrength: number;
  /** The world tick the wave was launched. */
  readonly launchTick: number;
  /** The wave's destination cell (the enemyAttackCell captured at launch). */
  readonly targetCell: { readonly x: number; readonly y: number };
  /**
   * The best (minimum) member-to-target Chebyshev distance recorded so far, in
   * cells. Monotonically non-increasing; drives the progress keepalive below.
   */
  bestDistanceCells: number;
  /**
   * The tick of launch or of the last recorded distance IMPROVEMENT (any member
   * closed on the target by >= 1 cell). The no-progress timeout counts from here.
   */
  lastProgressTick: number;
  /** True once the squad has been ordered to retreat (so we do not re-issue). */
  retreating: boolean;
  /**
   * BASE-THREAT RECALL hysteresis: the tick a base threat was FIRST seen in an unbroken run,
   * or -1 when no threat is currently standing. A recall only fires once the threat has persisted
   * for at least one full attack cadence (world.tick - threatSeenTick >= cadence), so a lone
   * transient scout that flickers into and out of the base radius never yanks the squad home.
   * Reset to -1 the moment the threat clears.
   */
  threatSeenTick: number;
}

/**
 * A launched wave's NO-PROGRESS lifetime, in ticks (progress keepalive,
 * verifier-confirmed P1 fix). A squad that has neither been wiped out nor
 * retreated is dissolved only after this many ticks WITHOUT PROGRESS — where
 * progress means some member closed the squad's best recorded distance to the
 * wave target by at least one cell (see manageActiveSquad). While the wave keeps
 * closing, its lifetime keeps refreshing.
 *
 * WHY NOT A FIXED LIFETIME FROM LAUNCH: the old code compared against launchTick,
 * so any march longer than this constant dissolved MID-WALK — on real maps
 * (Dustbowl) crossing takes ~1291-1408 ticks, so every wave dissolved before
 * contact and the composition slot churned forever. ~40s at 15 tps of genuine
 * stall (fight over, path blocked, survivors parked) is still short enough that
 * the bot keeps attacking.
 */
export const WAVE_LIFETIME_TICKS = 600;

/** The squadManager module plus a read accessor for its current plan. */
export interface SquadManagerModule extends BotModule {
  /** The current army-composition target + active squad (read-only view). */
  plan(): SquadPlan;
}

/**
 * Build the squadManager. Holds per-bot memory: the chosen composition, the
 * active squad, and the last cadence tick. All mutated only inside the bot.
 */
export function createSquadManager(): SquadManagerModule {
  let composition: Composition | null = null;
  let squad: ActiveSquad | null = null;
  let lastCadenceTick = -1;

  const module: SquadManagerModule = {
    name: 'squadManager',
    plan(): SquadPlan {
      return { composition, squad };
    },
    onTick(ctx: BotContext): OrderDraft[] {
      const cadence = Math.max(1, ctx.difficulty.attackCadenceTicks);

      // Choose a composition when we do not yet have one and no squad is out.
      if (composition === null && squad === null) {
        composition = chooseComposition(ctx);
      }

      // Cadence gate for launch/retreat decisions.
      if (ctx.world.tick - lastCadenceTick < cadence) return [];
      lastCadenceTick = ctx.world.tick;

      // If a squad is out, manage it (retreat / cleanup) and stop.
      if (squad !== null) {
        const result = manageActiveSquad(ctx, squad);
        if (result.dissolved) {
          squad = null;
          composition = null; // pick a fresh composition next time
        }
        return result.orders;
      }

      // No squad out: try to form + launch one against the current composition.
      if (composition === null) return [];
      const formed = tryLaunch(ctx, composition);
      if (formed) {
        squad = formed.squad;
        return formed.orders;
      }
      return [];
    },
  };
  return module;
}

// ---------------------------------------------------------------------------
// Composition choice (seeded)
// ---------------------------------------------------------------------------

/**
 * Choose a difficulty-scaled composition from the aimd task forces usable in the
 * current slice. The buildable slice is the set of unit type ids the bot could
 * ever produce (all unit ids in the ruleset — prerequisite gating is unitBuilder's
 * job). Weighted-by-Priority selection draws from the bot's own rng; ties and the
 * no-Priority case fall back to uniform. Returns null when nothing is usable.
 */
export function chooseComposition(ctx: BotContext): Composition | null {
  const { aiDb, rng, rules, difficulty } = ctx;

  const sliceTypes = new Set<string>();
  for (const id of rules.units.keys()) sliceTypes.add(id);

  const { usable } = resolveTaskForcesFor(aiDb, sliceTypes);
  // Keep only task forces made purely of COMBAT units (no harvesters / MCVs) so
  // the attack composition is an army, not an economy team.
  const armies = usable.filter((tf) => isArmyTaskForce(tf, rules));
  if (armies.length === 0) return null;

  const chosen = weightedPick(armies, aiDb.allTeamTypes(), rng);
  if (chosen === undefined) return null;

  // Fold the TaskForce entries into a per-type count, then apply the difficulty
  // size multiplier (num/den), rounding each type up so a 1-unit entry never
  // vanishes on a fractional easy multiplier.
  const num = Math.max(1, difficulty.squadSizeMulNum);
  const den = Math.max(1, difficulty.squadSizeMulDen);
  const comp = new Map<string, number>();
  for (const entry of chosen.units) {
    const key = entry.typeId.toUpperCase();
    const scaled = Math.max(1, Math.ceil((entry.count * num) / den));
    comp.set(key, (comp.get(key) ?? 0) + scaled);
  }
  return comp.size > 0 ? comp : null;
}

/** A task force is an "army" iff every member is a non-harvester combat unit. */
function isArmyTaskForce(tf: TaskForce, rules: SimGameRules): boolean {
  if (tf.units.length === 0) return false;
  for (const entry of tf.units) {
    const u = rules.units.get(entry.typeId.toUpperCase());
    if (u === undefined) return false;
    if (u.isHarvester) return false;
    if (u.deploysInto !== undefined && u.deploysInto !== '') return false; // MCV-like
    // Must be armed to count as an attacker.
    if ((u.primaryWeapon ?? '') === '' && (u.secondaryWeapon ?? '') === '') return false;
  }
  return true;
}

/**
 * Weighted pick over the usable task forces. Weight of a task force is the max
 * Priority among TeamTypes that reference it (default 1 when none / all zero), so
 * higher-priority teams are preferred but every usable force is reachable. The
 * draw consumes exactly one rng value from the bot's own generator.
 */
function weightedPick(
  forces: readonly TaskForce[],
  teams: readonly TeamType[],
  rng: SimRng,
): TaskForce | undefined {
  if (forces.length === 0) return undefined;
  const weights = forces.map((tf) => taskForceWeight(tf, teams));
  let total = 0;
  for (const w of weights) total += w;
  if (total <= 0) {
    // All-zero weights: uniform pick.
    return forces[rng.nextInt(0, forces.length)];
  }
  let roll = rng.nextInt(0, total);
  for (let i = 0; i < forces.length; i++) {
    roll -= weights[i] as number;
    if (roll < 0) return forces[i];
  }
  return forces[forces.length - 1];
}

/** Weight for a task force: max referencing-team Priority, floored at 1. */
function taskForceWeight(tf: TaskForce, teams: readonly TeamType[]): number {
  let best = 0;
  for (const t of teams) {
    if (t.taskForce.toLowerCase() === tf.id.toLowerCase() && t.priority > best) {
      best = t.priority;
    }
  }
  return Math.max(1, best);
}

// ---------------------------------------------------------------------------
// Launch + management
// ---------------------------------------------------------------------------

/**
 * Minimum fraction of the target composition's TOTAL unit count that must be idle
 * and available before a wave launches — expressed as a rational (num/den) to stay
 * integer-only. A wave launches once assembled units reach ceil(totalTarget * num/den).
 *
 * WHY NOT 100% (difficulty-inversion fix): requiring EVERY composition member idle
 * simultaneously punished larger squads — HARD scales the composition up (squadSizeMul
 * 3/2), so a 6-tank target almost never had all six idle at once and HARD launched FEWER
 * waves than NORMAL, inverting difficulty. Launching at a high fraction (3/4) lets an
 * oversized squad go out with the units it has assembled (still a bigger wave than NORMAL's
 * full 2), while a small NORMAL 2-unit force still needs both (ceil(2*3/4)=2) so the
 * "incomplete army does not launch" contract holds. Per-type shape is preserved
 * best-effort: we still fill each composition type up to its want in id order, but no
 * single missing type blocks the launch once the overall threshold is met.
 */
export const LAUNCH_FRACTION_NUM = 3;
export const LAUNCH_FRACTION_DEN = 4;

/**
 * Try to form and launch a squad against `comp`. Succeeds when the bot's idle combat
 * units matching the composition's types reach at least ceil(totalTarget * fraction)
 * (see {@link LAUNCH_FRACTION_NUM}); this replaces the old all-or-nothing rule that made
 * HARD's oversized squads unlaunchable. Membership is the idle units matching the
 * composition, filled per type up to its want (ascending entity-id order, deterministic),
 * capped at the total target; every member is AttackMove'd toward the enemy base centroid.
 * Returns null if too few units are assembled or there is no enemy to attack.
 */
export function tryLaunch(
  ctx: BotContext,
  comp: Composition,
): { squad: ActiveSquad; orders: OrderDraft[] } | null {
  const { world, playerIndex } = ctx;

  const idle = idleCombatUnits(ctx);
  const byType = new Map<string, Entity[]>();
  for (const e of idle) {
    const key = typeNameOf(world, e).toUpperCase();
    const arr = byType.get(key);
    if (arr) arr.push(e);
    else byType.set(key, [e]);
  }

  // Total target size and the minimum assembled count needed to launch.
  let totalTarget = 0;
  for (const [, want] of sortedEntries(comp)) totalTarget += want;
  if (totalTarget <= 0) return null;
  const minLaunch = Math.max(
    1,
    Math.ceil((totalTarget * LAUNCH_FRACTION_NUM) / LAUNCH_FRACTION_DEN),
  );

  // Fill each composition type up to its want from idle units (ascending id), capping at
  // the total target. A missing type no longer blocks the launch; we launch with whatever
  // matching units are assembled once the overall threshold is reached.
  const members: Entity[] = [];
  for (const [type, want] of sortedEntries(comp)) {
    const have = byType.get(type) ?? [];
    const take = Math.min(want, have.length);
    for (let i = 0; i < take; i++) members.push(have[i] as Entity);
  }
  if (members.length < minLaunch) return null;

  const targetCell = enemyAttackCell(ctx);
  if (targetCell === null) return null;

  members.sort((a, b) => a.id - b.id);
  const orders: OrderDraft[] = members.map((e) => ({
    kind: OrderKind.AttackMove,
    playerIndex,
    entityId: e.id,
    targetX: targetCell.x,
    targetY: targetCell.y,
  }));

  let launchStrength = 0;
  for (const e of members) launchStrength += e.hp;

  return {
    squad: {
      memberIds: members.map((e) => e.id),
      launchStrength,
      launchTick: world.tick,
      targetCell,
      bestDistanceCells: minDistanceToCell(members, targetCell),
      lastProgressTick: world.tick,
      retreating: false,
      threatSeenTick: -1,
    },
    orders,
  };
}

/**
 * The minimum Chebyshev distance (cells) from any of `members` to `cell`. Cell-grained on
 * purpose: an improvement of the minimum is exactly "some member closed by >= 1 cell", the
 * progress unit the wave keepalive counts. Pure integer, deterministic.
 */
function minDistanceToCell(
  members: readonly Entity[],
  cell: { readonly x: number; readonly y: number },
): number {
  let best = Number.MAX_SAFE_INTEGER;
  for (const e of members) {
    const dx = Math.abs(e.cellX - cell.x);
    const dy = Math.abs(e.cellY - cell.y);
    const d = dx > dy ? dx : dy;
    if (d < best) best = d;
  }
  return best;
}

/**
 * Manage a launched squad: compute surviving strength; if it has dropped below
 * the retreat threshold, order the survivors home (once). When the squad is fully
 * dead (or has reached and cleared the fight and been retreated), report it
 * dissolved so the caller resets.
 */
function manageActiveSquad(
  ctx: BotContext,
  squad: ActiveSquad,
): { orders: OrderDraft[]; dissolved: boolean } {
  const { world, rules, playerIndex, difficulty } = ctx;

  const alive: Entity[] = [];
  let strength = 0;
  for (const id of squad.memberIds) {
    const e = world.entities.get(id);
    if (e !== undefined && e.owner === playerIndex && e.state !== EntityState.Dead) {
      alive.push(e);
      strength += e.hp;
    }
  }

  // All dead -> dissolved, no orders.
  if (alive.length === 0) return { orders: [], dissolved: true };

  // BASE-THREAT RECALL (verified design): if raiders are hitting our base while the out-of-
  // position attack squad is away, pull the squad HOME rather than trading bases. We recall only
  // when the home garrison is actually outnumbered — idle home defenders < standing threats — so a
  // raid the defender can already handle does not abort an attack. HYSTERESIS: the threat must
  // have stood for at least one full attack cadence before we react, so a lone scout that dips in
  // and out of the base radius for a tick never oscillates the squad home. On recall we reuse the
  // retreat mechanics exactly (AttackMove every survivor to our base centroid, mark retreating);
  // the squad then dissolves next block, its units go idle at home, and the (stateless) defender
  // re-acquires the raiders.
  const cadence = Math.max(1, difficulty.attackCadenceTicks);
  const homeBuildings = ownedBuildings(world, rules, playerIndex);
  const baseThreats = homeBuildings.length > 0
    ? threatsNearBase(ctx, homeBuildings, difficulty.defenseRadiusCells)
    : [];
  if (baseThreats.length === 0) {
    // No standing threat -> reset the hysteresis clock.
    squad.threatSeenTick = -1;
  } else {
    // First tick of an unbroken threat run: start the clock (do NOT recall yet).
    if (squad.threatSeenTick < 0) squad.threatSeenTick = world.tick;
    // Home garrison = idle mobile defenders NOT part of THIS away squad, PLUS the bot's live static
    // base defenses (NALASR-class armed buildings). A squad member that has gone idle far from home
    // (reverted to guard at the wave target) does not defend the base, so it is excluded — otherwise
    // the very squad we might recall would mask the shortfall it is meant to relieve. Static defenses
    // DO defend (a sentry gun holds the perimeter), so they count: a base with its own defenses does
    // not yank an attack home over a raid those defenses already cover — which is exactly why the bot
    // now builds NALASR on the Defense queue.
    const memberSet = new Set(squad.memberIds);
    const idleHome = idleDefenders(ctx).filter((e) => !memberSet.has(e.id)).length;
    const staticDefenses = countStaticDefenses(world, rules, playerIndex);
    // Recall ONLY in a genuine emergency: the base is DEFENSELESS (no idle mobile defender AND no
    // static base defense) while raiders stand in it. A base that keeps even ONE defender — a mobile
    // unit on guard or a single sentry gun — is trusted to hold (the defender module and the sentry
    // engage the raid) and the away squad stays committed to offense. This is the key guard that
    // stops the recall from trapping the bot in a defend-loop: once the bot has any base defense it
    // presses its attack rather than yanking the army home on every enemy poke, so a match still
    // decides. A truly undefended base (army fully committed, no sentry yet) still recalls — that IS
    // the case the recall exists for.
    const defenseless = idleHome + staticDefenses === 0;
    const outnumbered = defenseless && baseThreats.length >= 1;
    const persisted = world.tick - squad.threatSeenTick >= cadence;
    if (!squad.retreating && outnumbered && persisted) {
      const home = baseCentroid(world, rules, playerIndex);
      squad.retreating = true;
      if (home !== undefined) {
        const homeCell = { x: Math.trunc(home.x / 256), y: Math.trunc(home.y / 256) };
        return {
          orders: alive.map((e) => ({
            kind: OrderKind.AttackMove,
            playerIndex,
            entityId: e.id,
            targetX: homeCell.x,
            targetY: homeCell.y,
          })),
          dissolved: true, // units go idle at home; defender re-acquires the raiders
        };
      }
      // No base centroid (no buildings): fall through; nothing sensible to recall toward.
    }
  }

  const threshold = Math.trunc((squad.launchStrength * difficulty.retreatStrengthPct) / 100);
  if (!squad.retreating && strength < threshold) {
    // Retreat: AttackMove survivors back to our own base centroid.
    const home = baseCentroid(world, rules, playerIndex);
    squad.retreating = true;
    if (home !== null && home !== undefined) {
      const homeCell = { x: Math.trunc(home.x / 256), y: Math.trunc(home.y / 256) };
      return {
        orders: alive.map((e) => ({
          kind: OrderKind.AttackMove,
          playerIndex,
          entityId: e.id,
          targetX: homeCell.x,
          targetY: homeCell.y,
        })),
        dissolved: false,
      };
    }
  }

  // Once retreating and the survivors are safe (few remain), dissolve so a new
  // composition/squad can form. Keep it simple: dissolve when retreating.
  if (squad.retreating) return { orders: [], dissolved: true };

  // PROGRESS KEEPALIVE (verifier-confirmed P1 fix). Record the wave's best (minimum)
  // member-to-target distance; while the wave IMPROVES it (any member closed by >= 1 cell since
  // the last cadence check) the lifetime refreshes. The old code compared against launchTick —
  // a FIXED lifetime — so any march longer than WAVE_LIFETIME_TICKS (real maps: crossing takes
  // ~1291-1408 ticks) dissolved MID-WALK and the bot's waves never reached the enemy base.
  const dist = minDistanceToCell(alive, squad.targetCell);
  if (dist < squad.bestDistanceCells) {
    squad.bestDistanceCells = dist;
    squad.lastProgressTick = world.tick;
  }

  // WAVE SPENT (no-progress timeout): a launched wave that has neither been wiped out nor
  // retreated is dissolved once it has made NO progress toward its target for
  // WAVE_LIFETIME_TICKS ticks — its survivors have marched in, fought whatever was in range,
  // and (typically) reverted to guard with nothing left to reach (or are genuinely stuck) — so
  // we dissolve and let a FRESH composition + wave form next cadence (unitBuilder replaces
  // losses meanwhile). Without a timeout a partially-successful wave would pin its survivors
  // forever and the bot would launch only ONE attack for the whole match. The countdown is
  // tick-based (the hashed global tick) over integer cell distances, so it is deterministic;
  // counting from lastProgressTick (launch tick at first) also keeps a just-launched squad from
  // dissolving before it has moved out.
  if (world.tick - squad.lastProgressTick >= WAVE_LIFETIME_TICKS) {
    return { orders: [], dissolved: true };
  }

  return { orders: [], dissolved: false };
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/**
 * The bot's IDLE combat units: armed non-harvester, non-MCV units not currently
 * committed to a combat task (combatMode None) and not moving. Ascending id via
 * ownedUnits' insertion order + explicit id sort by callers.
 */
export function idleCombatUnits(ctx: BotContext): Entity[] {
  const { world, rules, playerIndex } = ctx;
  const out: Entity[] = [];
  for (const e of ownedUnits(world, rules, playerIndex)) {
    const u = unitDefOf(world, rules, e);
    if (u === undefined) continue;
    if (u.isHarvester) continue;
    if (u.deploysInto !== undefined && u.deploysInto !== '') continue;
    if ((u.primaryWeapon ?? '') === '' && (u.secondaryWeapon ?? '') === '') continue;
    // Idle: no standing combat task and not moving.
    if (e.combatMode !== 0) continue;
    if (e.state === EntityState.Moving) continue;
    out.push(e);
  }
  return out;
}

/**
 * The enemy base centroid (lepton) — the attack target. "Enemy" is any player
 * other than the bot that owns at least one building; we aim at the centroid of
 * the FIRST such enemy in player-index order (deterministic). Returns null when
 * no enemy base is known.
 */
export function enemyBaseCentroid(ctx: BotContext): { x: number; y: number } | null {
  const { world, rules, playerIndex } = ctx;
  for (const p of world.players) {
    if (p.index === playerIndex) continue;
    const c = baseCentroid(world, rules, p.index);
    if (c !== undefined) return c;
  }
  return null;
}

/**
 * The cell an attack wave should AttackMove toward: a REACHABLE staging cell
 * adjacent to the enemy's nearest building. Aiming at the raw base centroid lands
 * INSIDE an enemy footprint (occupied / impassable) and the attack-move silently
 * fails to path; instead we pick the enemy's con-yard (or first building in id
 * order) and return the first free ring cell just outside its footprint — a cell
 * ground units can actually reach, from which their weapons acquire the base
 * buildings as opportunity targets. "Enemy" is the first other player (index
 * order) that owns a building. Returns null when no enemy base is known or no free
 * approach cell exists. Deterministic (no rng; first-building + ring-scan order).
 */
export function enemyAttackCell(ctx: BotContext): { x: number; y: number } | null {
  const { world, rules, playerIndex } = ctx;
  // Origin for the reachability test: the bot's own base centroid cell (where a wave forms up).
  // baseCentroid returns leptons; convert to a cell. If we have no base, skip reachability
  // filtering (fall back to the plain nearest free ring cell) so a baseless bot still gets a
  // heading.
  const home = baseCentroid(world, rules, playerIndex);
  const origin = home !== undefined
    ? { x: Math.trunc(home.x / 256), y: Math.trunc(home.y / 256) }
    : undefined;
  // Reachability is a property of a FIXED origin (our base), so flood ONCE here and reuse the mask
  // for every enemy / every ring cell below — instead of the old per-ring-cell A* (O(rings) floods
  // per enemy). findPath(origin, C) non-null iff mask[C]==1, so the staging cell chosen is identical.
  const mask = origin !== undefined ? reachableSet(world, origin) : undefined;
  for (const p of world.players) {
    if (p.index === playerIndex) continue;
    const target = enemyTargetBuilding(ctx, p.index);
    if (target === undefined) continue;
    const def = buildingDefOf(world, rules, target.e);
    const w = def?.foundation.w ?? 1;
    const h = def?.foundation.h ?? 1;
    // Fix 3: the plain firstFreeRingCell returns the FIRST free cell in row-major order, which is a
    // NORTH-side cell behind the enemy footprint — frequently UNREACHABLE from the attacker's
    // approach, so A* fails and the whole wave stalls 6-7 cells short. Instead pick the first free
    // ring cell the wave can ACTUALLY path to from its own base, so units close to weapon range and
    // acquire the base buildings as opportunity targets.
    const reachable = mask !== undefined
      ? firstReachableRingCell(world, target.e.cellX, target.e.cellY, w, h, mask)
      : undefined;
    if (reachable !== undefined) return reachable;
    // No reachable ring cell found: fall back to the plain nearest free ring cell (still a heading,
    // opportunity acquisition does the rest), then to the building's own cell if even that is null.
    const cell = firstFreeRingCell(world, target.e.cellX, target.e.cellY, w, h);
    if (cell !== undefined) return cell;
    return { x: target.e.cellX, y: target.e.cellY };
  }
  return null;
}

/** Max ring distance searched for a reachable approach cell around an enemy footprint. */
const ATTACK_APPROACH_MAX_RING = 6;

/**
 * The first FREE cell ringing the (fx0,fy0)-(w x h) footprint — scanning outward ring by ring, and
 * within each ring in deterministic row-major order (the SAME d=1..MAX, row-major order the old
 * per-cell-A* version used) — whose bit is set in the precomputed reachability `mask`. Returns
 * undefined if no free ring cell within {@link ATTACK_APPROACH_MAX_RING} is reachable.
 *
 * The mask is a single flood from the wave's origin ({@link reachableSet}); mask[C]==1 iff
 * findPath(origin, C) is non-null, so this picks the IDENTICAL cell the old one-A*-per-ring-cell
 * scan did, but does the reachability work ONCE (one flood) rather than one A* per candidate cell.
 * Deterministic: fixed scan order over a pure mask lookup.
 */
function firstReachableRingCell(
  world: World,
  fx0: number,
  fy0: number,
  w: number,
  h: number,
  mask: Uint8Array,
): { x: number; y: number } | undefined {
  const fx1 = fx0 + w - 1;
  const fy1 = fy0 + h - 1;
  const gw = world.width;
  for (let d = 1; d <= ATTACK_APPROACH_MAX_RING; d++) {
    const x0 = fx0 - d, y0 = fy0 - d, x1 = fx1 + d, y1 = fy1 + d;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        // Border of THIS ring only (Chebyshev distance exactly d).
        if (x >= x0 + 1 && x <= x1 - 1 && y >= y0 + 1 && y <= y1 - 1) continue;
        if (!world.inBounds(x, y) || !world.isPassable(x, y)) continue;
        // A set mask bit means findPath(origin, {x,y}) would return a path (free + reachable).
        if (mask[y * gw + x] === 1) return { x, y };
      }
    }
  }
  return undefined;
}

/**
 * The enemy building to march on: the enemy building NEAREST the attacking bot's own base
 * (its front line), by squared lepton distance, ties broken by lower entity id for determinism.
 *
 * WHY NEAREST, NOT THE CON-YARD (cycle-2 repair): once the enemy builds STATIC DEFENSES (NALASR)
 * they ring the base on the approach side, WALLING the con-yard. Always aiming the wave at the
 * con-yard then made firstReachableRingCell pick a staging cell on the FAR (unwalled) side of the
 * base — so the wave was ordered to march AROUND the defensive wall, stalled short, and never
 * closed to weapon range of anything. The two bots then deadlocked (waves launched forever but
 * traded no more kills). Marching on the NEAREST building instead sends the wave HEAD-ON into the
 * front-line defense it must break through: it closes to weapon range, trades fire (mutual deaths),
 * and the match stays lethal/decisive. Falls back to the con-yard, then the first building in id
 * order, when the bot has no base centroid to measure from. Deterministic (no rng).
 */
function enemyTargetBuilding(ctx: BotContext, enemy: number): { e: Entity } | undefined {
  const { world, rules, playerIndex } = ctx;
  const home = baseCentroid(world, rules, playerIndex);
  if (home !== undefined) {
    let best: Entity | undefined;
    let bestD = Number.POSITIVE_INFINITY;
    for (const b of ownedBuildings(world, rules, enemy)) {
      const dx = b.posX - home.x;
      const dy = b.posY - home.y;
      const d = dx * dx + dy * dy;
      if (d < bestD || (d === bestD && (best === undefined || b.id < best.id))) {
        best = b;
        bestD = d;
      }
    }
    if (best !== undefined) return { e: best };
  }
  const cy = conYardOf(world, rules, enemy);
  if (cy !== undefined) return { e: cy };
  const buildings = ownedBuildings(world, rules, enemy);
  const first = buildings[0];
  return first !== undefined ? { e: first } : undefined;
}

/**
 * Count the bot's live STATIC BASE DEFENSES — armed, non-factory, non-conyard/refinery buildings
 * (Sentry Gun / Flak Cannon / Tesla Coil). These hold the perimeter, so the base-threat recall
 * counts them toward the home garrison. Structural test (no isDefense flag exists in the ruleset),
 * mirroring baseBuilder.countOwnedDefenses. Deterministic (ordered iteration, no rng).
 */
function countStaticDefenses(world: World, rules: SimGameRules, owner: number): number {
  let n = 0;
  for (const e of ownedBuildings(world, rules, owner)) {
    const def = buildingDefOf(world, rules, e);
    if (def === undefined) continue;
    if (def.isConYard || def.isRefinery) continue;
    if (def.factoryKind !== 'none') continue;
    if ((def.primaryWeapon ?? '') !== '' || (def.secondaryWeapon ?? '') !== '') n++;
  }
  return n;
}

/** Composition entries sorted by type id for deterministic iteration. */
function sortedEntries(comp: Composition): [string, number][] {
  return [...comp.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

export { sortedEntries };
