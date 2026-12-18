// Sidebar production — per-player build queues that charge credits over time and
// emit finished buildings (held for placement) and units (spawned at a factory exit).
//
// SCOPE (Stage 3 of the game layer, part 2)
// -----------------------------------------
// This module owns the SLOT_PRODUCTION per-tick behavior plus the orders that drive
// it. It reuses, never reimplements:
//   * state.ts   — ProductionQueue / ProductionItem / QueueKind / ProductionItemState
//                  are the hashed containers; this module only mutates their values.
//   * rules.ts   — costs, prerequisites (DNF), factoryKind, buildSpeed.
//   * power.ts   — isLowPower gates the build rate.
//   * construction.ts — completed buildings flow into readyToPlaceOf(); PlaceBuilding
//                  (construction.ts) consumes them. Units spawn directly here.
//
// ============================================================================
// VANILLA BUILD-TIME FORMULA (derived honestly from ModEnc `BuildSpeed`)
// ============================================================================
// ModEnc: production time in MINUTES = (Cost / 1000) * BuildSpeed. BuildSpeed is the
// global `[General] BuildSpeed=` multiplier (Q16.16 here as buildSpeedFx). At the
// fixed game speed of {@link TICKS_PER_SECOND} ticks/second:
//
//   T_seconds = (Cost / 1000) * BuildSpeed * 60
//   T_ticks   = (Cost / 1000) * BuildSpeed * 60 * TICKS_PER_SECOND
//             = Cost * BuildSpeed * (60 * TICKS_PER_SECOND) / 1000
//
// With TICKS_PER_SECOND = 15 that is `Cost * BuildSpeed * 900 / 1000`. Worked
// example (tested): HTNK Cost=900, BuildSpeed=0.7  ->  900 * 0.7 * 900 / 1000 = 567
// ticks. The computation is done in exact BigInt (buildSpeedFx is Q16.16) with
// round-half-up to a whole tick count; see {@link buildTicks}. T is clamped to >= 1
// so nothing ever completes in zero ticks.
//
// ============================================================================
// PAY-AS-YOU-BUILD (RA2-style, integer-exact)
// ============================================================================
// RA2 draws credits gradually as an item builds rather than charging the full cost
// up front. We drain EVENLY across the T build ticks using a cumulative-floor
// schedule so the arithmetic is integer-exact and never drifts:
//
//   spentTarget(k) = floor(Cost * k / T)          // credits that SHOULD be spent
//                                                  // after k charged ticks
//   charge(k)      = spentTarget(k) - spentTarget(k-1)
//
// remainingCost starts at Cost and is decremented by charge(k) each charged tick, so
// after T charged ticks spentTarget(T) = Cost exactly and remainingCost hits 0. The
// player pays exactly `charge(k)` credits that tick; `spent = Cost - remainingCost`
// is therefore always an exact integer, which makes {@link cancelProduction}'s refund
// exact with no separate fractional bookkeeping (the `spentFx` the brief mentions is
// unnecessary once charging is integer cumulative-floor). ticksRemaining counts the
// build ticks left; it and remainingCost reach 0 together on a fully-funded build.
//
// CREDIT EXHAUSTION: if the player cannot afford this tick's charge, the item PAUSES
// (state -> OnHold, a ProductionPaused event fires once on the pause edge) and no
// credits/time are consumed; it resumes automatically when credits return.
//
// ============================================================================
// LOW POWER SLOWDOWN (retail PROPORTIONAL penalty — IMPLEMENTED)
// ============================================================================
// Retail [General] LowPowerPenaltyModifier / MinLowPowerProductionSpeed /
// MaxLowPowerProductionSpeed slow production PROPORTIONALLY to the power shortfall:
//   buildSpeed = clamp( 1 - shortFrac * LowPowerPenaltyModifier, Min, Max )
// with shortFrac = (drained - produced) / drained (power.ts carries it as the Q16.16
// powerShortFx). We accrue this per-tick SPEED into a per-queue Q16.16 progress
// accumulator (q.progressAccFx) and charge ONE build tick each time it crosses 1.0
// (65536). At adequate power speed == 1.0 so the accumulator crosses every tick —
// behaviour identical to the prior every-tick charge. Under low power the speed is
// clamped in [Min(.5), Max(.8)] and the accumulator crosses less often, slowing the
// build in proportion to the shortfall. The accumulator is a new HASHED sim field.
//
// ============================================================================
// QUEUE MODEL
// ============================================================================
// UNIT queues (Infantry/Vehicle): one active item + a FIFO waiting list, capped at
// {@link MAX_QUEUE_LEN} total (vanilla holds up to ~30). items[0] is the active/charging
// item; items[1..] wait in submission order. StartProduction appends; when the front
// completes it is removed (units spawned) and the next item begins charging.
//
// BUILDING queue (Construction Yard): capped at {@link MAX_BUILDING_QUEUE_LEN} == 1 — VANILLA
// FIDELITY: RA2 has no structure build backlog. Only ONE building may be in the structure
// queue at a time (active only, no waiting list); the sidebar starts the next building only
// after the current one is placed (which removes its Ready item, freeing the slot) or
// cancelled. A StartProduction on the building line while it already holds an item is a
// deterministic `queue-full` reject. The HUD greys the sidebar building cameos with that
// reason while a structure builds (the client reads the same producibles logic — see the
// game adapter's producibles surface).
//
// ============================================================================
// MULTIPLE FACTORIES (IMPLEMENTED)
// ============================================================================
// Retail [General] MultipleFactory (0.8) makes each EXTRA live same-kind factory a
// cumulative multiplier on build TIME: with n live same-kind factories owned by the
// player, T_eff = round( T_base * MultipleFactory^(n-1) ) (n=1 unchanged, n=2 -> 0.8T,
// n=3 -> 0.64T, ...). Applied in {@link buildTicks} via a single exact BigInt divide, and
// recomputed EVERY tick from the live same-kind factory count. A factory built or destroyed
// mid-build therefore RESCALES the remaining time on the very next tick: chargeFrontItem sets
// ticksRemaining = max(0, T_current - charged) and completes the item once charged >= T_current,
// so a grown T (factory lost) defers completion and a shrunk T (factory added) can finish early —
// while the overpay-clamped completion charge keeps the total spend exactly equal to cost either
// way. Applies to building/infantry/vehicle queues alike (each counts its own factory kind).
//
// DETERMINISM: integer-only, no float/Date/random, ordered iteration only.

import type { World, Entity } from '../world/world.js';
import { EntityState, newCombatFields } from '../world/world.js';
import { LEPTONS_PER_CELL, leptonToCell } from '../world/coords.js';
import { startMoveToCell, cellEnterable } from '../path/movement.js';
import { addUnitCell } from '../world/unitGrid.js';
import {
  QueueKind,
  ProductionItemState,
  type ProductionItem,
  type ProductionQueue,
} from './state.js';
import {
  canonType,
  getBuildingDef,
  getUnitDef,
  type SimGameRules,
  type Prerequisites,
  type FactoryKind,
} from './rules.js';
import {
  buildingDefOfEntity,
  markReadyToPlace,
  readyToPlaceOf,
  frontFreeRingCell,
  firstFreeRingCell,
  FREE_CELL_MAX_RING,
} from './construction.js';
import { recomputePower } from './power.js';
import { harvesterStateOf } from './economy.js';

/**
 * Fixed game speed: simulation ticks per second. Defined in ONE place; all
 * time-to-tick conversions (build times, future timers) reference it. RA2 runs its
 * logic at 15 fps at the default game speed, which this matches.
 */
export const TICKS_PER_SECOND = 15;

/** Seconds per build-time minute (the BuildSpeed formula is in minutes). */
const SECONDS_PER_MINUTE = 60;

/** Ticks per build-time minute = SECONDS_PER_MINUTE * TICKS_PER_SECOND. */
const TICKS_PER_MINUTE = SECONDS_PER_MINUTE * TICKS_PER_SECOND;

/** Q16.16 scale (buildSpeedFx is Q16.16). Local copy to avoid a fixed/ import cycle. */
const Q16_16_ONE = 65536;

/**
 * Max total items per UNIT queue (active + waiting). Vanilla holds ~30 for infantry/vehicles.
 */
export const MAX_QUEUE_LEN = 30;

/**
 * Max items in the BUILDING (structure) queue. VANILLA FIDELITY: RA2's Construction Yard has
 * NO structure build backlog — you may have exactly ONE building under construction at a time
 * (the sidebar starts the next only after the current one is placed or cancelled). We model
 * that as a hard cap of 1 on {@link QueueKind.Building}: a StartProduction on the building line
 * while an item is already present (Building/OnHold/Ready) is a deterministic `queue-full`
 * reject. Unit queues are unaffected (they keep {@link MAX_QUEUE_LEN} FIFO). See
 * {@link maxQueueLenFor}.
 */
export const MAX_BUILDING_QUEUE_LEN = 1;

/**
 * The item cap for a queue kind: 1 for EITHER structure queue (Building and Defense — RA2 builds
 * one economy/tech structure and one static defense at a time, but the two queues run
 * concurrently), {@link MAX_QUEUE_LEN} for the FIFO unit queues.
 */
export function maxQueueLenFor(kind: QueueKind): number {
  return kind === QueueKind.Building || kind === QueueKind.Defense
    ? MAX_BUILDING_QUEUE_LEN
    : MAX_QUEUE_LEN;
}

/** SimEvent kind strings emitted by production (EVA / UI hooks). Stable. */
export const PRODUCTION_EVENTS = {
  /** A StartProduction order was accepted and queued/began. */
  ProductionStarted: 'ProductionStarted',
  /** The active item paused because the player could not afford this tick's charge. */
  ProductionPaused: 'ProductionPaused',
  /** A building finished and is now held ready-to-place. */
  ProductionComplete: 'ProductionComplete',
  /** A unit finished and spawned at its factory exit cell. */
  UnitReady: 'UnitReady',
} as const;

/** Machine-readable rejection reasons for StartProduction (for tests/observability). */
export type StartRejectReason =
  | 'bad-player'
  | 'unknown-type'
  | 'wrong-kind'
  | 'no-factory'
  | 'prereq'
  | 'queue-full';

/** Result of a StartProduction attempt. */
export interface StartResult {
  readonly ok: boolean;
  /** Reason when not ok, else ''. */
  readonly reason: StartRejectReason | '';
}

// ---------------------------------------------------------------------------
// Build-time formula
// ---------------------------------------------------------------------------

/**
 * Whole build-tick count T for an item of `cost` credits under the global
 * `buildSpeedFx` (Q16.16), scaled by the per-type BuildTimeMultiplier AND the
 * MULTIPLE-FACTORY bonus.
 *
 * T_base = round( cost * BuildSpeed * TICKS_PER_MINUTE / 1000 * BuildTimeMultiplier ), and with
 * `factoryCount` (n) live same-kind factories owned by the player, T_eff = round-half-up( T_base *
 * MultipleFactory^(n-1) ). `buildTimeMultiplierFx` is the per-type multiplier as Q16.16 (retail
 * HTNK 1.5 -> 98304; 65536 == no scaling). `multipleFactoryFx` is Q16.16 (retail 0.8 -> 52429;
 * 65536 == no bonus). The whole thing is one exact BigInt expression with a SINGLE final divide so
 * neither the per-type multiplier nor the cumulative factory power accumulates rounding error: the
 * btm is folded into the numer/denom as a Q16.16 factor (numer *= btm, denom *= 2^16) and the
 * fx^(n-1) product is built as a numerator/denominator pair (fx^k over (2^16)^k), both folded in
 * before the one round-half-up. Clamped to >= 1 so nothing completes in zero ticks. `factoryCount`
 * defaults to 1 (no bonus) and clamps to >= 1; `buildTimeMultiplierFx` defaults to 1.0.
 *
 * WORKED EXAMPLE (tested): HTNK Cost=900, BuildSpeed=0.7 (buildSpeedFx=45875), btm=1.5
 * (buildTimeMultiplierFx=98304), n=1: round(900*45875*900/1000/65536 * 98304/65536) = 850 ticks
 * (56.7s @ 15fps) vs 567 (37.8s) at btm=1.0 — the Rhino builds 1.5x slower, per retail.
 *
 * DETERMINISM: pure integer BigInt; the exponent is a bounded loop over (n-1). Recompute is
 * stable given the same (cost, buildSpeedFx, buildTimeMultiplierFx, factoryCount, multipleFactoryFx).
 */
export function buildTicks(
  cost: number,
  buildSpeedFx: number,
  factoryCount = 1,
  multipleFactoryFx: number = Q16_16_ONE,
  buildTimeMultiplierFx: number = Q16_16_ONE,
): number {
  const c = BigInt(cost | 0);
  const bs = BigInt(buildSpeedFx | 0); // Q16.16
  const btm = BigInt(buildTimeMultiplierFx | 0); // Q16.16 per-type multiplier
  const ONE = BigInt(Q16_16_ONE);
  // Base numerator = cost * buildSpeedFx * TICKS_PER_MINUTE * BuildTimeMultiplier ; base denom =
  // 1000 * 2^16 (for buildSpeedFx) * 2^16 (for the btm Q16.16 factor). One final divide keeps the
  // per-type multiplier exact — no intermediate rounding of T_base before the factory bonus.
  let numer = c * bs * BigInt(TICKS_PER_MINUTE) * btm;
  let denom = 1000n * ONE * ONE;
  // MultipleFactory^(n-1): multiply numer by fx^(n-1) and denom by (2^16)^(n-1). One divide at
  // the end keeps this exact. n<=1 or fx==2^16 leaves it unchanged.
  const n = factoryCount < 1 ? 1 : factoryCount | 0;
  const mff = BigInt(multipleFactoryFx | 0);
  for (let k = 0; k < n - 1; k++) {
    numer *= mff;
    denom *= ONE;
  }
  // round-half-up on a non-negative quotient: (numer + denom/2) / denom
  const t = (numer + denom / 2n) / denom;
  const ti = Number(t);
  return ti < 1 ? 1 : ti | 0;
}

/**
 * Cumulative credits that SHOULD be spent after `k` of `T` charged ticks, for an
 * item of total `cost`: floor(cost * k / T). Exact integer; spentTarget(T) === cost.
 */
function spentTarget(cost: number, k: number, T: number): number {
  if (T <= 0) return cost | 0;
  return Math.trunc((cost * k) / T);
}

/**
 * The per-tick build SPEED as Q16.16 for a player's queue this tick. At adequate power the
 * speed is 1.0 (65536) — the item advances one build tick every tick, identical to the prior
 * every-tick charge. When LOW power, retail applies a PROPORTIONAL penalty:
 *
 *   speed = clamp( 1 - shortFrac * LowPowerPenaltyModifier, Min..., Max... )
 *
 * with shortFrac = (drained - produced) / drained (carried as the Q16.16 `powerShortFx`),
 * LowPowerPenaltyModifier / Min / Max from [General]. All Q16.16, integer-only. A bigger
 * shortfall lowers the speed toward Min; a tiny shortfall keeps it near Max. When not low
 * power (or shortFrac 0) the result is 65536 (full speed).
 */
export function lowPowerBuildSpeedFx(rules: SimGameRules, powerShortFx: number, isLowPower: boolean): number {
  if (!isLowPower || powerShortFx <= 0) return Q16_16_ONE;
  const modFx = rules.general.lowPowerPenaltyModifierFx;
  // penalty = shortFrac * modifier (Q16.16 * Q16.16 >> 16).
  const penalty = Math.trunc((powerShortFx * modFx) / Q16_16_ONE) | 0;
  let speed = (Q16_16_ONE - penalty) | 0;
  const minFx = rules.general.minLowPowerProductionSpeedFx;
  const maxFx = rules.general.maxLowPowerProductionSpeedFx;
  if (speed < minFx) speed = minFx;
  if (speed > maxFx) speed = maxFx;
  return speed;
}

/**
 * The per-type BuildTimeMultiplier for a producible type (building or unit), Q16.16. Defaults to
 * 1.0 (65536 — no scaling) for an unknown type. Read from the type's SimUnitDef/SimBuildingDef.
 */
function buildTimeMultiplierFxOf(rules: SimGameRules, typeName: string): number {
  const b = getBuildingDef(rules, typeName);
  if (b !== undefined) return b.buildTimeMultiplierFx;
  const u = getUnitDef(rules, typeName);
  if (u !== undefined) return u.buildTimeMultiplierFx;
  return Q16_16_ONE;
}

/**
 * The BuildTimeMultiplier- AND MultipleFactory-scaled build-tick count for `typeName` (cost
 * `cost`) on `kind`'s queue, owned by `playerIndex`: folds the type's per-type BuildTimeMultiplier
 * and scales T by MultipleFactory^(n-1) over the player's live same-kind factory count (n). Used at
 * BOTH the queue-time and per-tick recompute so the two agree. Counting uses the ordered entity
 * iteration in {@link factoriesForQueue} (deterministic).
 */
function buildTicksFor(
  world: World,
  playerIndex: number,
  kind: QueueKind,
  cost: number,
  typeName: string,
): number {
  const n = factoriesForQueue(world, playerIndex, kind).length;
  const btm = buildTimeMultiplierFxOf(world.rules, typeName);
  return buildTicks(cost, world.rules.general.buildSpeedFx, n, world.rules.general.multipleFactoryFx, btm);
}

// ---------------------------------------------------------------------------
// Prerequisites (DNF) against owned buildings
// ---------------------------------------------------------------------------

/** The canonical typeNames of the buildings a player currently owns (live only). */
export function ownedBuildingTypes(world: World, playerIndex: number): Set<string> {
  const owned = new Set<string>();
  for (const e of world.entities.valuesInOrder()) {
    if (e.owner !== playerIndex) continue;
    if (e.state === EntityState.Dead) continue;
    const def = buildingDefOfEntity(world, e);
    if (def !== undefined) owned.add(canonType(def.typeName));
  }
  return owned;
}

/**
 * True iff `owned` satisfies the DNF prerequisites: for EVERY AND-term, the player
 * owns at least one building whose type is in that term's OR-alternatives. An empty
 * prerequisite list is always satisfied. (See rules.ts {@link Prerequisites}.)
 */
export function prerequisitesSatisfied(prereq: Prerequisites, owned: ReadonlySet<string>): boolean {
  for (const term of prereq) {
    let anyOwned = false;
    for (const alt of term) {
      if (owned.has(canonType(alt))) {
        anyOwned = true;
        break;
      }
    }
    if (!anyOwned) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Factory lookup
// ---------------------------------------------------------------------------

/** The FactoryKind a given QueueKind requires a factory of. */
function factoryKindForQueue(kind: QueueKind): FactoryKind {
  switch (kind) {
    case QueueKind.Building:
    case QueueKind.Defense:
      // Both structure queues (economy/tech AND static defenses) are gated by the Construction
      // Yard — a defense needs the same 'building' factory presence as any other structure.
      return 'building';
    case QueueKind.Infantry:
      return 'infantry';
    case QueueKind.Vehicle:
      return 'vehicle';
    default:
      return 'none';
  }
}

/**
 * True iff a building def routes to the DEFENSE queue — a STATIC base defense.
 *
 * The retail sidebar Combat tab (BuildCat=Combat) holds BOTH static defenses (Sentry Gun / Flak
 * Cannon / Tesla Coil) AND the production factories (War Factory / Barracks carry BuildCat=Combat
 * in the real rules — verified against toSimRules over the shipped INI and the fixture: NAWEAP has
 * buildCat 'Combat' with factoryKind 'vehicle'). Only the NON-factory Combat buildings are the
 * concurrent-defense-queue structures; a factory (factoryKind !== 'none') stays on the Building
 * queue exactly as before. Keying solely on buildCat (as first drafted) mis-routed the War Factory
 * into the Defense queue and broke the golden skirmish — this factoryKind guard is the fix.
 */
function isDefenseBuilding(b: { buildCat: string; factoryKind: FactoryKind }): boolean {
  return b.buildCat === 'Combat' && b.factoryKind === 'none';
}

/** Which QueueKind produces a given techno type, or undefined if it is not producible. */
export function queueKindForType(rules: SimGameRules, typeName: string): QueueKind | undefined {
  const b = getBuildingDef(rules, typeName);
  // Static defenses (BuildCat=Combat) get their own concurrent queue; other structures the
  // Building queue. Both are driven by the Construction Yard (see factoryKindForQueue).
  if (b !== undefined) return isDefenseBuilding(b) ? QueueKind.Defense : QueueKind.Building;
  const u = getUnitDef(rules, typeName);
  if (u !== undefined) return u.isInfantry ? QueueKind.Infantry : QueueKind.Vehicle;
  return undefined;
}

/**
 * All live factory entities of the kind a queue needs, owned by the player, in
 * entity insertion order. The Construction Yard (isConYard / factoryKind 'building')
 * drives the Building queue.
 */
export function factoriesForQueue(world: World, playerIndex: number, kind: QueueKind): Entity[] {
  const want = factoryKindForQueue(kind);
  const out: Entity[] = [];
  for (const e of world.entities.valuesInOrder()) {
    if (e.owner !== playerIndex) continue;
    if (e.state === EntityState.Dead) continue;
    const def = buildingDefOfEntity(world, e);
    if (def !== undefined && def.factoryKind === want) out.push(e);
  }
  return out;
}

/**
 * The factory a produced unit exits from for a queue: the queue's primary factory
 * (by entity id) if set and still valid, else the first eligible factory in entity
 * insertion order (deterministic). undefined if the player owns no such factory.
 */
export function exitFactoryFor(world: World, playerIndex: number, q: ProductionQueue): Entity | undefined {
  const factories = factoriesForQueue(world, playerIndex, q.kind);
  if (factories.length === 0) return undefined;
  if (q.primaryEntityId >= 0) {
    for (const f of factories) if (f.id === q.primaryEntityId) return f;
  }
  return factories[0];
}

// ---------------------------------------------------------------------------
// Costs / def lookup
// ---------------------------------------------------------------------------

/** The build cost of a producible type (building or unit), or undefined if unknown. */
function costOfType(rules: SimGameRules, typeName: string): number | undefined {
  const b = getBuildingDef(rules, typeName);
  if (b !== undefined) return b.cost;
  const u = getUnitDef(rules, typeName);
  if (u !== undefined) return u.cost;
  return undefined;
}

/** DNF prerequisites of a producible type, or undefined if unknown. */
function prereqOfType(rules: SimGameRules, typeName: string): Prerequisites | undefined {
  const b = getBuildingDef(rules, typeName);
  if (b !== undefined) return b.prerequisites;
  const u = getUnitDef(rules, typeName);
  if (u !== undefined) return u.prerequisites;
  return undefined;
}

// ---------------------------------------------------------------------------
// Orders: StartProduction, CancelProduction, SetRallyPoint, SetPrimary
// ---------------------------------------------------------------------------

/**
 * Validate and enqueue a StartProduction request for `typeName` on the queue its
 * kind implies. Validation (all deterministic):
 *   1. player exists,
 *   2. type is a known producible (building or unit),
 *   3. a factory of the matching kind is owned and live,
 *   4. DNF prerequisites satisfied against currently-owned buildings,
 *   5. queue not full (< MAX_QUEUE_LEN total items).
 * On success the item is appended (state Queued; if it becomes items[0] it starts
 * charging next tick) and a ProductionStarted event fires. On failure nothing changes
 * and `reason` is set (no event).
 *
 * NOTE: credits are NOT checked here — vanilla lets you queue with no money and the
 * build simply pauses when it runs out (see the tick charger).
 */
export function startProduction(world: World, playerIndex: number, typeName: string): StartResult {
  if (world.player(playerIndex) === undefined) return { ok: false, reason: 'bad-player' };
  const rules = world.rules;
  const kind = queueKindForType(rules, typeName);
  if (kind === undefined) return { ok: false, reason: 'unknown-type' };

  const factories = factoriesForQueue(world, playerIndex, kind);
  if (factories.length === 0) return { ok: false, reason: 'no-factory' };

  const prereq = prereqOfType(rules, typeName)!;
  const owned = ownedBuildingTypes(world, playerIndex);
  if (!prerequisitesSatisfied(prereq, owned)) return { ok: false, reason: 'prereq' };

  const q = world.game.players[playerIndex]!.production[kind]!;
  // Structure queue caps at 1 (no building backlog — vanilla); unit queues at MAX_QUEUE_LEN.
  if (q.items.length >= maxQueueLenFor(kind)) return { ok: false, reason: 'queue-full' };

  const cost = costOfType(rules, typeName)!;
  const T = buildTicksFor(world, playerIndex, kind, cost, canonType(typeName));
  const item: ProductionItem = {
    typeId: world.types.intern(canonType(typeName)),
    remainingCost: cost | 0,
    ticksRemaining: T,
    charged: 0,
    state: ProductionItemState.Queued,
  };
  q.items.push(item);
  world.pushEvent({
    tick: world.tick,
    kind: PRODUCTION_EVENTS.ProductionStarted,
    detail: `p${playerIndex} ${canonType(typeName)}`,
  });
  return { ok: true, reason: '' };
}

/** Result of a CancelProduction attempt. */
export interface CancelResult {
  readonly ok: boolean;
  /** Credits refunded (exactly the credits already spent on the item), 0 if none. */
  readonly refunded: number;
  /** Reason when not ok, else ''. */
  readonly reason: 'bad-player' | 'empty-queue' | 'bad-index' | '';
}

/**
 * Cancel the queue item at `itemIndex` (default 0 == the active item) on `kind`'s
 * queue. Refunds EXACTLY the credits already spent on that item
 * (spent = cost - remainingCost, an exact integer under cumulative-floor charging)
 * back to the player, then removes the item. Cancelling a Queued item that never
 * charged refunds 0. Property held by tests: start+cancel at ANY tick is credit-
 * neutral (never creates or destroys credits).
 */
export function cancelProduction(
  world: World,
  playerIndex: number,
  kind: QueueKind,
  itemIndex = 0,
): CancelResult {
  const player = world.player(playerIndex);
  if (player === undefined) return { ok: false, refunded: 0, reason: 'bad-player' };
  const q = world.game.players[playerIndex]!.production[kind]!;
  if (q.items.length === 0) return { ok: false, refunded: 0, reason: 'empty-queue' };
  if (itemIndex < 0 || itemIndex >= q.items.length) {
    return { ok: false, refunded: 0, reason: 'bad-index' };
  }
  const item = q.items[itemIndex]!;
  const name = world.types.nameOf(item.typeId);
  const cost = name !== undefined ? costOfType(world.rules, name) ?? 0 : 0;
  const refunded = (cost - item.remainingCost) | 0; // exact spent-so-far
  if (refunded > 0) player.credits = (player.credits + refunded) | 0;
  // A completed (Ready) building item is being cancelled while it sits ready-to-place: the
  // refund above returns its full cost, so we MUST also retract the placement grant. Otherwise
  // the type stays in readyToPlaceOf() and the player can still PlaceBuilding it for free (the
  // placement path validates against readyToPlace, not the queue). Mirror consumeReadyBuilding's
  // teardown exactly: drop the readyToPlace entry and clear the one-shot completion announcement
  // so a later rebuild announces again. (No-op for units and for un-Ready building items.)
  if (
    name !== undefined &&
    item.state === ProductionItemState.Ready &&
    (kind === QueueKind.Building || kind === QueueKind.Defense)
  ) {
    readyToPlaceOf(world, playerIndex).delete(canonType(name));
    clearBuildingAnnouncement(world, playerIndex, canonType(name));
  }
  q.items.splice(itemIndex, 1);
  // Cancelling the ACTIVE (front) item makes items[1] the new front: reset the progress
  // accumulator so the newly-fronted item starts a clean build clock (it inherited none of the
  // cancelled item's partial progress). Cancelling a waiting item leaves the front untouched.
  if (itemIndex === 0) q.progressAccFx = 0;
  return { ok: true, refunded: refunded < 0 ? 0 : refunded, reason: '' };
}

/**
 * Set the rally point (in leptons) for a factory's production queue. Newly produced
 * units of that queue are ordered to move toward this point after spawning. Stored
 * off-band (WeakMap keyed by world) — it is a player CONTROL setting, not simulated
 * state that can desync (both peers apply the same SetRallyPoint order), so it is not
 * hashed, mirroring the readyToPlace bridge convention in construction.ts.
 */
export function setRallyPoint(
  world: World,
  playerIndex: number,
  kind: QueueKind,
  leptonX: number,
  leptonY: number,
): boolean {
  if (world.player(playerIndex) === undefined) return false;
  rallyMapFor(world).set(rallyKey(playerIndex, kind), { x: leptonX | 0, y: leptonY | 0 });
  return true;
}

/**
 * Set the primary factory (by entity id) for a queue: produced units of that kind
 * exit from this factory (and its rally applies). Validates the entity is a live,
 * owned factory of the right kind. Writes the HASHED q.primaryEntityId.
 */
export function setPrimary(world: World, playerIndex: number, entityId: number): boolean {
  const e = world.entities.get(entityId);
  if (e === undefined || e.owner !== playerIndex || e.state === EntityState.Dead) return false;
  const def = buildingDefOfEntity(world, e);
  if (def === undefined || def.factoryKind === 'none') return false;
  const kind = factoryKindToQueue(def.factoryKind);
  if (kind === undefined) return false;
  world.game.players[playerIndex]!.production[kind]!.primaryEntityId = entityId | 0;
  return true;
}

/** Map a building's FactoryKind back to the QueueKind it feeds. */
function factoryKindToQueue(fk: FactoryKind): QueueKind | undefined {
  switch (fk) {
    case 'building':
      return QueueKind.Building;
    case 'infantry':
      return QueueKind.Infantry;
    case 'vehicle':
      return QueueKind.Vehicle;
    default:
      return undefined;
  }
}

// ---------------------------------------------------------------------------
// Rally points (off-band, per world/player/queue) — see setRallyPoint rationale
// ---------------------------------------------------------------------------

interface RallyPoint {
  readonly x: number;
  readonly y: number;
}
const RALLY = new WeakMap<World, Map<string, RallyPoint>>();
function rallyMapFor(world: World): Map<string, RallyPoint> {
  let m = RALLY.get(world);
  if (m === undefined) {
    m = new Map();
    RALLY.set(world, m);
  }
  return m;
}
function rallyKey(playerIndex: number, kind: QueueKind): string {
  return `${playerIndex}:${kind}`;
}
/** Read the rally point for a queue, or undefined if none set. */
export function rallyPointFor(world: World, playerIndex: number, kind: QueueKind): RallyPoint | undefined {
  return rallyMapFor(world).get(rallyKey(playerIndex, kind));
}

// ---------------------------------------------------------------------------
// Unit exit-cell scan (deterministic)
// ---------------------------------------------------------------------------

/**
 * The exit cell a unit spawns into for a factory: the first free cell in the shared
 * deterministic FRONT-FIRST outward RING scan ({@link frontFreeRingCell}) around the
 * factory's foundation. See that helper for the exact scan order and free-cell definition.
 * Front-first (screen-south, (x+y) descending) so produced units exit at the building's
 * FRONT rather than behind its sprite art where they would be visually hidden. Units do not
 * reserve occupancy in this slice, so multiple units can share the same first-free cell in
 * the same tick — acceptable pre-collision and deterministic.
 */
export const EXIT_SCAN_MAX_RING = FREE_CELL_MAX_RING;

export function exitCellFor(world: World, factory: Entity): { x: number; y: number } | undefined {
  const def = buildingDefOfEntity(world, factory);
  const fw = def?.foundation.w ?? 1;
  const fh = def?.foundation.h ?? 1;
  return frontFreeRingCell(world, factory.cellX, factory.cellY, fw, fh);
}

// ---------------------------------------------------------------------------
// Unit spawning
// ---------------------------------------------------------------------------

/**
 * Spawn a finished unit entity at `cell` for `playerIndex`, owned & full-health, and
 * (if the queue has a rally point) give it a MoveEntity-equivalent step toward it.
 * Returns the new entity.
 */
function spawnUnit(
  world: World,
  playerIndex: number,
  typeName: string,
  cellX: number,
  cellY: number,
  kind: QueueKind,
): Entity {
  const rules = world.rules;
  const def = getUnitDef(rules, typeName)!;
  const half = LEPTONS_PER_CELL >> 1;
  const id = world.allocEntityId();
  const e: Entity = {
    id,
    typeId: world.types.intern(canonType(typeName)),
    owner: playerIndex,
    cellX: cellX | 0,
    cellY: cellY | 0,
    posX: (cellX | 0) * LEPTONS_PER_CELL + half,
    posY: (cellY | 0) * LEPTONS_PER_CELL + half,
    facing: 0,
    turretFacing: 0,
    hp: def.strength | 0,
    state: EntityState.Idle,
    spawnTick: world.tick,
    hasTarget: false,
    targetX: 0,
    targetY: 0,
    path: [],
    pathIndex: 0,
    arrivalDiversions: 0,
    moveBudgetCarry: 0,
    pathDockGoal: false,
    moveSpeed: 0,
    ...newCombatFields(),
  };
  world.entities.set(id, e);
  // Stage-1 unit occupancy: reserve the exit cell so the NEXT same-tick factory exit / free-
  // unit spawn scan (frontFreeRingCell, whose "free" now excludes resting units) skips it and
  // picks a different cell — freshly-produced units no longer stack on one exit cell.
  addUnitCell(world, e.cellX, e.cellY);

  // Register a HARVESTER produced from the factory queue in the economy's harvester registry —
  // EXACTLY as spawnFreeUnit (economy.ts) does for a refinery's FreeUnit harvester. Without this a
  // player-PURCHASED HARV never enters world.game.global.harvesters, so the economy state machine
  // (stepHarvesters) never steps it and it idles forever instead of seeking ore. harvesterStateOf
  // creates the zeroed HarvesterState (phase Idle), from which beginSeek drives it into SeekOre.
  if (def.isHarvester) harvesterStateOf(world, id);

  // Rally support: a fresh unit with a rally point on its queue launches already moving
  // toward it, via real A* pathfinding (path/movement.ts startMoveToCell) at the unit's
  // def-derived speed — the same path movement a MoveEntity order produces. The rally
  // lepton's containing cell is the goal; if unreachable the unit simply stays put (Idle),
  // deterministically. `def` is unused here now that speed is derived inside movement.
  const rally = rallyPointFor(world, playerIndex, kind);
  if (rally !== undefined) {
    const goalCell = leptonToCell({ x: rally.x, y: rally.y });
    // RALLY-TO-UNENTERABLE clamp (retail/CD parity): a rally point set on a cell a unit can never
    // path onto — IMPASSABLE terrain (water, cliff) OR a PASSABLE cell that later gained a BUILDING
    // footprint (occupancy !== 0) — has no path: startMoveToCell's findPath rejects the occupied/
    // impassable goal and the produced unit would sit Idle on the exit forever. Retail clamps the
    // rally to the nearest reachable cell, so we do too: divert the goal to the first free (in-bounds
    // + PASSABLE + unoccupied) ring cell around the rally cell, via the SAME bounded outward scan the
    // factory-exit / attack-approach diversions use (firstFreeRingCell, 1x1 footprint). Deterministic,
    // no rng. cellEnterable is the exact path-goal predicate (isPassable AND occupancy 0), so a truly
    // enterable rally is untouched — the goal stays exactly the rally cell, keeping enterable-rally
    // goldens byte-identical; only the previously-stranding building/impassable cases are clamped.
    let gx = goalCell.x;
    let gy = goalCell.y;
    if (!cellEnterable(world, gx, gy)) {
      const free = firstFreeRingCell(world, gx, gy, 1, 1);
      if (free !== undefined) {
        gx = free.x;
        gy = free.y;
      }
      // No passable cell within the ring: fall through with the original goal (best-effort — the
      // unit still gets a MoveEntity attempt rather than a silent divergence in behavior).
    }
    startMoveToCell(world, e, gx, gy);
  }
  return e;
}

// ---------------------------------------------------------------------------
// Per-tick production system (SLOT_PRODUCTION body)
// ---------------------------------------------------------------------------

/**
 * Charge the front (active) item of one queue by one build tick if possible.
 * Handles: activation of a Queued front item, the proportional low-power slowdown (a
 * per-queue Q16.16 progress accumulator advances by lowPowerBuildSpeedFx each tick and
 * charges a build tick only when it crosses 1.0), credit exhaustion pause/resume, and
 * completion (building -> readyToPlace; unit -> spawn).
 * Deterministic; mutates the queue, player credits, and (on completion) the world.
 */
function chargeFrontItem(
  world: World,
  playerIndex: number,
  q: ProductionQueue,
  isLowPower: boolean,
  powerShortFx: number,
): void {
  if (q.items.length === 0) return;
  const item = q.items[0]!;
  const player = world.player(playerIndex)!;
  const rules = world.rules;
  const name = world.types.nameOf(item.typeId);
  if (name === undefined) return; // defensive; should never happen
  const cost = costOfType(rules, name) ?? 0;
  const T = buildTicksFor(world, playerIndex, q.kind, cost, name);

  // A Ready item is awaiting placement/spawn handling below; don't re-charge it.
  if (item.state === ProductionItemState.Ready) {
    handleReady(world, playerIndex, q, name);
    return;
  }
  const wasOnHold = item.state === ProductionItemState.OnHold;

  // FACTORY-PRESENCE GATE (RA2 fidelity): production for a queue PAUSES while the player
  // owns NO live factory of the queue's kind (war factory / barracks / con yard destroyed
  // mid-build). Without this the item kept draining credits every tick and, on completion,
  // handleReady found no exit factory — the player paid full cost for nothing. Pause is the
  // same OnHold mechanism as credit exhaustion (state -> OnHold, ProductionPaused once on
  // the pause edge); it resumes automatically on a later tick when a factory exists again,
  // because this gate simply stops firing and the normal charge path re-activates the item.
  if (factoriesForQueue(world, playerIndex, q.kind).length === 0) {
    if (!wasOnHold) {
      item.state = ProductionItemState.OnHold;
      world.pushEvent({
        tick: world.tick,
        kind: PRODUCTION_EVENTS.ProductionPaused,
        detail: `p${playerIndex} ${name} factory`,
      });
    }
    return; // no time/credit consumed while no factory exists
  }

  // LOW POWER SLOWDOWN (retail PROPORTIONAL penalty): advance a per-queue Q16.16 build-progress
  // accumulator by this tick's build SPEED and charge a build tick ONLY when it crosses 1.0
  // (65536). At full power speed == 65536, so the accumulator crosses every tick (identical to
  // the prior every-tick charge). When LOW power the speed is clamped in [Min,Max] proportional
  // to the shortfall (lowPowerBuildSpeedFx), so the accumulator crosses less often and the build
  // slows proportionally. We only ADVANCE while the accumulator has not yet crossed (< 65536) so
  // a stalled charge (credit exhaustion below) does not over-accumulate progress; once it has
  // crossed we hold it there and retry the charge. A non-crossing tick makes no state change.
  const speedFx = lowPowerBuildSpeedFx(rules, powerShortFx, isLowPower);
  if (q.progressAccFx < Q16_16_ONE) {
    q.progressAccFx = (q.progressAccFx + speedFx) | 0;
  }
  if (q.progressAccFx < Q16_16_ONE) {
    return; // not enough build progress accrued this tick to charge; no state change, no spend
  }

  // Compute this tick's charge from the cumulative-floor schedule, keyed off the item's
  // DIRECTLY-tracked charged-tick count (not T - ticksRemaining). Under MultipleFactory T can
  // change mid-build; clamping both endpoints to the CURRENT T keeps the running spent total
  // equal to spentTarget(min(charged,T), T) no matter how T shifted, so the item always pays
  // exactly its cost. kPrev/kAfter are clamped so charge is never negative even if T shrank
  // below charged (extra factories cut T mid-build): once charged >= T the schedule owes 0 and
  // the item completes this tick.
  const kPrev = item.charged < T ? item.charged : T;
  const kAfter = item.charged + 1 < T ? item.charged + 1 : T;
  const spentBefore = spentTarget(cost, kPrev, T);
  const spentAfter = spentTarget(cost, kAfter, T);
  let charge = (spentAfter - spentBefore) | 0;
  // COMPLETION EDGE: key completion off the AUTHORITATIVE charged-tick counter against the CURRENT
  // build-tick target T (not the ticksRemaining decrement), so a T that GREW mid-build (a same-kind
  // factory destroyed -> MultipleFactory bonus lost -> longer build) correctly defers completion
  // instead of finishing early. `willComplete` is the single source of truth used both here and in
  // the completion branch below.
  const willComplete = item.charged + 1 >= T;
  if (willComplete) {
    // Finishing this tick: fold the ENTIRE unpaid remainder into this tick's charge so completion is
    // NEVER silently free. If T shrank mid-build the cumulative schedule under-charged and
    // remainingCost still holds the unpaid balance; charging it here routes through the credit-
    // exhaustion guard below (pauses OnHold when unaffordable, resuming when funded).
    charge = item.remainingCost | 0;
  }
  // OVERPAY CLAMP (REQUIRED, applied EVERY tick): a T that GREW mid-build (a same-kind factory was
  // destroyed) makes the current cumulative-floor schedule target a LOWER cumulative spend than was
  // already paid under the old shorter schedule, so the per-tick delta this tick can exceed the
  // remaining balance and drive remainingCost negative — overspending the item (the -77 => 977/900
  // bug). Clamp the charge to [0, remainingCost] so remainingCost never crosses 0: the item pays
  // EXACTLY its cost across the whole build regardless of how T shifted. Integer-only, deterministic.
  if (charge > item.remainingCost) charge = item.remainingCost | 0;
  if (charge < 0) charge = 0;

  // Credit exhaustion: pause if we cannot afford this tick's charge. Emit
  // ProductionPaused only on the PAUSE EDGE (not already OnHold) so EVA fires once.
  if (charge > 0 && player.credits < charge) {
    if (!wasOnHold) {
      item.state = ProductionItemState.OnHold;
      world.pushEvent({
        tick: world.tick,
        kind: PRODUCTION_EVENTS.ProductionPaused,
        detail: `p${playerIndex} ${name} funds`,
      });
    }
    return; // no time/credit consumed
  }

  // We can afford (or owe nothing): (re)activate and pay. Consume ONE build-tick's worth of
  // accumulated progress now that the charge is committed (the accumulator crossed 65536 above;
  // subtract it here — NOT on the credit-exhaustion return — so a stalled build never loses or
  // double-spends progress).
  q.progressAccFx = (q.progressAccFx - Q16_16_ONE) | 0;
  item.state = ProductionItemState.Building;
  if (charge > 0) player.credits = (player.credits - charge) | 0;
  item.remainingCost = (item.remainingCost - charge) | 0;
  // Advance the AUTHORITATIVE charged-tick counter first (how many build ticks have been paid); it
  // is NOT reset by a mid-build T change and is what the cumulative-floor schedule + `willComplete`
  // key off.
  item.charged = (item.charged + 1) | 0;
  // Recompute ticksRemaining from the CURRENT T and the new charged count rather than blindly
  // decrementing: a T that grew mid-build (factory destroyed) must ADD build ticks back, and a T
  // that shrank must not drive ticksRemaining negative. Clamp at 0.
  item.ticksRemaining = (T - item.charged) > 0 ? (T - item.charged) | 0 : 0;

  if (willComplete) {
    item.ticksRemaining = 0;
    // remainingCost is now 0: the completion-edge charge above folded any unpaid remainder into
    // this tick's charge (routed through the credit guard, overpay-clamped), so it was actually
    // PAID — never force-zeroed. Assert-by-construction: item.remainingCost === 0 here.
    item.remainingCost = 0;
    item.charged = 0;
    item.state = ProductionItemState.Ready;
    // Front item completed: reset the progress accumulator so the NEXT item starts clean.
    q.progressAccFx = 0;
    handleReady(world, playerIndex, q, name);
  }
}

/**
 * Handle a Ready front item: buildings are held for placement (added to the player's
 * readyToPlace set) and REMAIN in the queue at state Ready until PlaceBuilding
 * consumes them (so the sidebar can show the "ready" pip and a second item does not
 * start charging on the building line prematurely); units spawn immediately at the
 * factory exit and are removed from the queue.
 */
function handleReady(world: World, playerIndex: number, q: ProductionQueue, name: string): void {
  // A BUILDING (from either the Building or the Defense structure queue) holds for placement;
  // key on the type being a building, NOT the queue kind, so a defense (Defense queue) follows the
  // identical ready-to-place path as an economy structure. Units (Infantry/Vehicle) spawn below.
  if (getBuildingDef(world.rules, name) !== undefined) {
    // Building: hold for placement. Idempotent add; item stays Ready in queue.
    markReadyToPlace(world, playerIndex, name);
    // Emit once on the completion edge only (item just transitioned to Ready). We
    // detect "just completed" by remainingCost/ticksRemaining both 0 AND not yet
    // announced — but to stay stateless we announce here and rely on the fact that
    // handleReady for a building is reached exactly once per tick; guard with a set.
    announceBuildingComplete(world, playerIndex, name);
    return;
  }
  // Unit: spawn at the exit cell of the queue's exit factory, then dequeue.
  const factory = exitFactoryFor(world, playerIndex, q);
  if (factory === undefined) {
    // No factory to exit from (the last one was destroyed after the item finished):
    // KEEP the item Ready and retry next tick, exactly like the no-free-exit-cell case
    // below. The player already paid the full cost — dropping the item here silently
    // destroyed those credits (verified bug). The unit exits as soon as a factory of
    // this kind is rebuilt; the player may also cancel for a full refund meanwhile.
    return;
  }
  const exit = exitCellFor(world, factory);
  if (exit === undefined) {
    // No free exit cell this tick: keep the item Ready and retry next tick (vanilla
    // holds the unit at the factory until an exit clears).
    return;
  }
  const e = spawnUnit(world, playerIndex, name, exit.x, exit.y, q.kind);
  q.items.shift();
  world.pushEvent({
    tick: world.tick,
    kind: PRODUCTION_EVENTS.UnitReady,
    detail: `p${playerIndex} ${name} #${e.id}@${exit.x},${exit.y}`,
  });
}

// Building-complete announcement dedupe: a building item stays Ready in the queue
// across ticks, but ProductionComplete should fire once. Track announced (world,
// player, typeName) off-band; cleared when the item is placed/removed. This is
// observability only (events are not hashed), so off-band storage is correct.
const ANNOUNCED = new WeakMap<World, Set<string>>();
function announceBuildingComplete(world: World, playerIndex: number, name: string): void {
  let set = ANNOUNCED.get(world);
  if (set === undefined) {
    set = new Set();
    ANNOUNCED.set(world, set);
  }
  const key = `${playerIndex}:${canonType(name)}`;
  if (set.has(key)) return;
  set.add(key);
  world.pushEvent({
    tick: world.tick,
    kind: PRODUCTION_EVENTS.ProductionComplete,
    detail: `p${playerIndex} ${canonType(name)}`,
  });
}

/**
 * SLOT_PRODUCTION body: recompute the power ledger from live buildings (so the low-
 * power gate reflects THIS tick's buildings — including any placed in the earlier
 * SLOT_CONSTRUCTION phase), then, for every player in index order, charge the front
 * item of each of their queues (Building, Defense, Infantry, Vehicle) in QueueKind order.
 *
 * WHY POWER IS RECOMPUTED HERE (not only in SLOT_ECONOMY): production's build-rate
 * gate depends on the current power balance, and recomputePower is a PURE function of
 * the live building set (idempotent — running it again in a later economy phase yields
 * the identical result). Recomputing at the top of production removes any one-tick lag
 * between a power change and its effect on build speed, with no determinism cost.
 */
export function productionSystem(world: World): void {
  recomputePower(world);
  for (let p = 0; p < world.players.length; p++) {
    const g = world.game.players[p]!;
    const isLowPower = g.power.isLowPower;
    const powerShortFx = g.power.powerShortFx;
    for (let k = 0; k < g.production.length; k++) {
      chargeFrontItem(world, p, g.production[k]!, isLowPower, powerShortFx);
    }
  }
}

/**
 * Clear the ProductionComplete announcement for a placed/removed building so a future
 * rebuild of the same type announces again. Called by the placement path.
 */
export function clearBuildingAnnouncement(world: World, playerIndex: number, name: string): void {
  const set = ANNOUNCED.get(world);
  if (set !== undefined) set.delete(`${playerIndex}:${canonType(name)}`);
}

/**
 * Remove a completed (Ready) building item from the Building queue after it has been
 * placed. Called by the placement flow so the sidebar slot frees up. Returns true if
 * a matching Ready item was removed. Also clears the completion announcement.
 */
export function consumeReadyBuilding(world: World, playerIndex: number, typeName: string): boolean {
  // A defense (BuildCat=Combat) sits Ready on the Defense queue; every other structure on the
  // Building queue. Route the removal to the SAME queue queueKindForType chose at enqueue so a
  // placed defense frees its Defense slot (and a placed structure frees the Building slot).
  const kind = queueKindForType(world.rules, typeName);
  const structureKind = kind === QueueKind.Defense ? QueueKind.Defense : QueueKind.Building;
  const q = world.game.players[playerIndex]!.production[structureKind]!;
  const canon = canonType(typeName);
  for (let i = 0; i < q.items.length; i++) {
    const it = q.items[i]!;
    if (it.state === ProductionItemState.Ready && world.types.nameOf(it.typeId) === canon) {
      q.items.splice(i, 1);
      clearBuildingAnnouncement(world, playerIndex, canon);
      return true;
    }
  }
  return false;
}
