// unitBuilder — keeps the economy staffed and fills the army composition target.
//
// RESPONSIBILITIES
//   1. HARVESTERS FIRST: keep `harvestersPerRefinery` harvesters per owned
//      refinery (queue the harvester unit on the appropriate queue). Harvesters
//      self-manage once spawned (the sim's economy runs the full cycle), so the
//      bot's only job is to maintain the headcount.
//   2. ARMY: once harvesters are staffed, produce toward the army-composition
//      target supplied by squadManager — for each type the target is short of
//      (target minus owned minus in-queue), StartProduction on the correct queue,
//      respecting a CREDIT-RESERVE headroom margin (difficulty.creditReserve) so
//      the bot does not spend the economy dry.
//
// THROTTLE. Production DECISIONS run every `difficulty.throttleK` ticks (the same
// cheap decision cadence baseBuilder uses); on off-ticks the module emits nothing.
// One StartProduction is emitted per decision tick (the queue charges pay-as-you-
// build; flooding gains nothing), so the bot paces production smoothly.
//
// CREDIT HEADROOM. A unit is only queued when the player's credits exceed
// `creditReserve` — a documented headroom the bot keeps liquid. Harvester upkeep
// bypasses the reserve (a starved economy must recover its harvesters), matching
// the retail AI's harvester-replacement priority.

import type { World, OrderDraft, SimGameRules, SimUnitDef } from '@vanguard/sim';
import {
  OrderKind,
  getUnitDef,
  ownedBuildingTypes,
  prerequisitesSatisfied,
  queueKindForType,
  QueueKind,
} from '@vanguard/sim';

import { type BotContext, type BotModule, ownedEntities } from './types.js';
import { countHarvesters, countOwnedBuildingsOfType } from './baseBuilder.js';
import type { SquadManagerModule } from './squadManager.js';

/**
 * Build the unitBuilder. It reads the live composition target from the shared
 * squadManager module (passed in) so production and squad-forming agree on the
 * army goal. Holds per-bot memory: the last decision tick.
 */
export function createUnitBuilder(squadManager: SquadManagerModule): BotModule {
  let lastDecisionTick = -1;

  return {
    name: 'unitBuilder',
    onTick(ctx: BotContext): OrderDraft[] {
      const K = Math.max(1, ctx.difficulty.throttleK);
      if (ctx.world.tick - lastDecisionTick < K) return [];
      lastDecisionTick = ctx.world.tick;

      // (1) Harvester upkeep takes priority and bypasses the credit reserve.
      const harv = harvesterUpkeepOrder(ctx);
      if (harv) return [harv];

      // (2) Army composition — only above the credit reserve.
      const army = armyProductionOrder(ctx, squadManager);
      if (army) return [army];

      return [];
    },
  };
}

// ---------------------------------------------------------------------------
// (1) Harvester upkeep
// ---------------------------------------------------------------------------

/**
 * If we own fewer harvesters than (refineries * harvestersPerRefinery), queue one
 * harvester (the ruleset harvesterUnit). Returns undefined when staffed or when
 * the harvester is unbuildable right now (no refinery prereq / wrong factory).
 * Only ONE is queued per decision tick; the count re-checks next tick, and an item
 * already in the harvester queue is counted so we do not over-queue.
 */
export function harvesterUpkeepOrder(ctx: BotContext): OrderDraft | undefined {
  const { world, rules, playerIndex, difficulty } = ctx;
  const harvType = rules.general.harvesterUnit;
  if (harvType === '') return undefined;
  const hdef = getUnitDef(rules, harvType);
  if (hdef === undefined) return undefined;

  const refineries = countOwnedBuildingsOfType(world, rules, playerIndex, 'refinery');
  if (refineries === 0) return undefined; // nowhere to unload — no point

  const want = refineries * Math.max(1, difficulty.harvestersPerRefinery);
  const have = countHarvesters(world, rules, playerIndex) + queuedCountOfType(world, rules, playerIndex, harvType);
  if (have >= want) return undefined;

  if (!buildable(ctx, hdef)) return undefined;
  return { kind: OrderKind.StartProduction, playerIndex, typeName: hdef.typeName };
}

// ---------------------------------------------------------------------------
// (2) Army composition
// ---------------------------------------------------------------------------

/**
 * Queue toward the squadManager's composition target. For each type the target
 * is short (want - owned - in-queue > 0), in deterministic type order, queue ONE
 * unit — but only if credits exceed the reserve headroom AND the type is buildable
 * (prereqs met, a matching factory exists). Returns undefined when no army unit is
 * wanted / affordable.
 */
export function armyProductionOrder(
  ctx: BotContext,
  squadManager: SquadManagerModule,
): OrderDraft | undefined {
  const { world, rules, playerIndex, difficulty } = ctx;

  const comp = squadManager.plan().composition;
  if (comp === null) return undefined;

  const credits = world.players[playerIndex]?.credits ?? 0;
  if (credits <= difficulty.creditReserve) return undefined;

  // Deterministic type order.
  const types = [...comp.keys()].sort();
  for (const type of types) {
    const want = comp.get(type) ?? 0;
    const udef = getUnitDef(rules, type);
    if (udef === undefined) continue;
    const owned = countOwnedUnitType(world, playerIndex, type);
    const queued = queuedCountOfType(world, rules, playerIndex, type);
    if (owned + queued >= want) continue;
    if (!buildable(ctx, udef)) continue;
    // Affordability: keep the reserve intact after paying for this unit.
    if (credits - udef.cost < difficulty.creditReserve) continue;
    return { kind: OrderKind.StartProduction, playerIndex, typeName: udef.typeName };
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/** Whether a unit can be produced right now: prereqs met AND it routes to a queue. */
function buildable(ctx: BotContext, udef: SimUnitDef): boolean {
  const { world, rules, playerIndex } = ctx;
  const owned = ownedBuildingTypes(world, playerIndex);
  if (!prerequisitesSatisfied(udef.prerequisites, owned)) return false;
  const kind = queueKindForType(rules, udef.typeName);
  if (kind === undefined) return false;
  // A factory of the matching kind must exist (else the order would be rejected).
  return hasFactoryForQueue(world, rules, playerIndex, kind);
}

/** True iff the player owns a live factory that drives the given queue kind. */
function hasFactoryForQueue(
  world: World,
  rules: SimGameRules,
  owner: number,
  kind: QueueKind,
): boolean {
  const wantKind =
    kind === QueueKind.Building || kind === QueueKind.Defense
      ? 'building' // both structure queues (economy/tech + static defenses) are con-yard driven
      : kind === QueueKind.Infantry
        ? 'infantry'
        : 'vehicle';
  for (const e of ownedEntities(world, owner)) {
    const name = world.types.nameOf(e.typeId) ?? '';
    const b = rules.buildings.get(name.toUpperCase());
    if (b !== undefined && b.factoryKind === wantKind) return true;
  }
  return false;
}

/** Count owned ALIVE units of an exact type. */
function countOwnedUnitType(world: World, owner: number, type: string): number {
  const want = type.toUpperCase();
  let n = 0;
  for (const e of ownedEntities(world, owner)) {
    if ((world.types.nameOf(e.typeId) ?? '').toUpperCase() === want) n++;
  }
  return n;
}

/**
 * Count items of `type` currently queued (any non-finished state) across the
 * player's production queues. Prevents over-queuing between decision ticks.
 */
function queuedCountOfType(
  world: World,
  rules: SimGameRules,
  owner: number,
  type: string,
): number {
  const p = world.game.players[owner];
  if (p === undefined) return 0;
  const wantId = internedId(world, type);
  if (wantId === undefined) return 0;
  let n = 0;
  for (const q of p.production) {
    for (const item of q.items) {
      if (item.typeId === wantId) n++;
    }
  }
  return n;
}

/** The interned type id for a type string if the World has seen it, else undefined. */
function internedId(world: World, type: string): number | undefined {
  // TypeRegistry interns on first spawn; a type never produced has no id, and
  // therefore cannot be in any queue item — return undefined (count 0).
  const want = type.toUpperCase();
  for (const e of world.entities.valuesInOrder()) {
    if ((world.types.nameOf(e.typeId) ?? '').toUpperCase() === want) return e.typeId;
  }
  // Fall back: scan the registry entries (id === index).
  const names = world.types.entries();
  for (let id = 0; id < names.length; id++) {
    if ((names[id] ?? '').toUpperCase() === want) return id;
  }
  return undefined;
}

export { queuedCountOfType, countOwnedUnitType };
