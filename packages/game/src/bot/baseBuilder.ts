// baseBuilder — the macro construction module.
//
// RESPONSIBILITIES
//   1. Deploy the starting MCV (the base unit, def.deploysInto -> ConYard) the
//      moment it exists and nothing is deployed yet.
//   2. Drive a fixed BUILD ORDER of structures off the Construction Yard's
//      Building queue: power when the ledger is tight, a refinery when there is
//      none / the economy is harvester-starved, then barracks -> war factory ->
//      radar, per the documented table below.
//   3. Place finished (Ready) buildings via checkPlacement + a deterministic
//      OUTWARD RING scan around the ConYard (reusing firstFreeRingCell's scan
//      shape), so the same world always yields the same anchor cell.
//   4. Rebuild destroyed essentials (if an essential type drops to zero it is
//      re-queued by the same table).
//
// THROTTLE. Deploy + placement are CHEAP and run EVERY tick (a Ready building
// must be placed promptly and an idle MCV deployed at once). The build-order
// DECISION (what to queue next) is throttled to every `difficulty.throttleK`
// ticks — it only matters occasionally and reading the whole economy each tick
// is wasteful. K is difficulty.throttleK (easy 30 / normal 15 / hard 8 ticks).
//
// PLACEMENT DETERMINISM. We scan candidate anchor cells outward from the ConYard
// in the SAME row-major, ring-by-ring order firstFreeRingCell uses, and take the
// first anchor whose full footprint passes checkPlacement (cells valid AND build
// radius). Two bots on the same world pick the identical cell — no rng in
// placement at all.

import type { World, OrderDraft, SimBuildingDef, SimGameRules } from '@vanguard/sim';
import {
  OrderKind,
  getBuildingDef,
  getUnitDef,
  checkPlacement,
  dockCellFor,
  readyToPlaceOf,
  ownedBuildingTypes,
  prerequisitesSatisfied,
  queueKindForType,
  QueueKind,
  ProductionItemState,
} from '@vanguard/sim';

import {
  type BotContext,
  type BotModule,
  buildingDefOf,
  conYardOf,
  countOwnedType,
  ownedEntities,
  ownedBuildings,
} from './types.js';

/**
 * The BUILD ORDER TABLE. Each step names a structure type and the buildable
 * intent; the module walks the table top-down each decision tick and queues the
 * FIRST step whose condition fires and whose prerequisites are met. Types are the
 * Soviet-slice ids (see game/fixture.ts / toSimRules SOVIET_SLICE); a step whose
 * type is not in the ruleset is silently skipped (slice-tolerant).
 *
 *   #  type      role         condition (why it fires)
 *   -  --------  -----------  -----------------------------------------------
 *   0  NAPOWR    power        (produced - drained) < powerMargin
 *   1  NAREFN    refinery     own 0 refineries, OR harvester-starved (see below)
 *   2  NAHAND    barracks     own < maxFactoriesEach barracks (Soviet infantry factory)
 *   3  NAWEAP    war factory  own < maxFactoriesEach war factories
 *   4  NARADR    radar        own 0 radar (tech; skipped if not in slice)
 *   5  NALASR    defense      own < difficulty.defenseTarget static defenses (once a
 *                             war factory exists, so army production is not starved)
 *
 * After the essentials exist, extra POWER is inserted on demand (step 0 fires
 * again whenever the margin dips), extra REFINERIES when harvester-starved, a
 * SECOND factory on harder difficulties (maxFactoriesEach), and STATIC DEFENSES up
 * to the difficulty target — so the build order is self-sustaining and scales with
 * difficulty rather than being a fixed finite list.
 */
export const BUILD_ORDER: readonly BuildStep[] = [
  { type: 'NAPOWR', role: 'power' },
  { type: 'NAREFN', role: 'refinery' },
  { type: 'NAHAND', role: 'barracks' },
  { type: 'NAWEAP', role: 'warfactory' },
  { type: 'NARADR', role: 'radar' },
  { type: 'NALASR', role: 'defense' },
];

/** A single build-order step: the structure to build and its strategic role. */
export interface BuildStep {
  /** Structure type id (Soviet slice). */
  readonly type: string;
  /** Strategic role — selects the firing condition. */
  readonly role: 'power' | 'refinery' | 'barracks' | 'warfactory' | 'radar' | 'defense';
}

/** Max ring distance the placement scan searches outward from the ConYard. */
export const PLACEMENT_MAX_RING = 12;

/**
 * baseBuilder holds a tiny bit of memory: the last decision tick (for throttling).
 * It is per-bot, mutated only inside the bot (never world state), and does not
 * affect determinism as long as the bot is stepped once per tick from tick 0.
 */
export function createBaseBuilder(): BotModule {
  let lastDecisionTick = -1;

  return {
    name: 'baseBuilder',
    onTick(ctx: BotContext): OrderDraft[] {
      const orders: OrderDraft[] = [];

      // (1) CHEAP, every tick: deploy the MCV if we have no ConYard yet.
      const deploy = deployMcvOrder(ctx);
      if (deploy) orders.push(deploy);

      // (2) CHEAP, every tick: place any Ready building at a deterministic anchor.
      orders.push(...placeReadyBuildings(ctx));

      // (3) THROTTLED: decide what to queue next, at most once per K ticks.
      const K = Math.max(1, ctx.difficulty.throttleK);
      if (ctx.world.tick - lastDecisionTick >= K) {
        lastDecisionTick = ctx.world.tick;
        const queued = decideNextBuild(ctx);
        if (queued) orders.push(queued);
      }

      return orders;
    },
  };
}

// ---------------------------------------------------------------------------
// (1) MCV deploy
// ---------------------------------------------------------------------------

/**
 * If the bot owns no Construction Yard but DOES own its deployable base unit
 * (SMCV), emit a DeployEntity for the first such unit. Returns undefined once a
 * ConYard exists (nothing to do). Deterministic: first SMCV in insertion order.
 */
function deployMcvOrder(ctx: BotContext): OrderDraft | undefined {
  const { world, rules, playerIndex } = ctx;
  if (conYardOf(world, rules, playerIndex) !== undefined) return undefined;

  for (const e of ownedEntities(world, playerIndex)) {
    const udef = getUnitDef(rules, world.types.nameOf(e.typeId) ?? '');
    if (udef?.deploysInto !== undefined && udef.deploysInto !== '') {
      // Only deploy when the target building is a real ConYard in the slice.
      const bdef = getBuildingDef(rules, udef.deploysInto);
      if (bdef?.isConYard === true) {
        return { kind: OrderKind.DeployEntity, playerIndex, entityId: e.id };
      }
    }
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// (2) Place Ready buildings
// ---------------------------------------------------------------------------

/**
 * For every building type the production system holds Ready-to-place for this
 * player, find the first valid anchor via the outward ring scan and emit a
 * PlaceBuilding order. Ready types are read from the sim's readyToPlaceOf index
 * (the authoritative Ready queue mirror), sorted for a stable order so multiple
 * simultaneous Ready types are placed deterministically.
 */
function placeReadyBuildings(ctx: BotContext): OrderDraft[] {
  const { world, rules, playerIndex } = ctx;
  const readySet = readyToPlaceOf(world, playerIndex);
  if (readySet.size === 0) return [];

  const orders: OrderDraft[] = [];
  const types = [...readySet].sort(); // deterministic order over the Set
  for (const type of types) {
    const def = getBuildingDef(rules, type);
    if (def === undefined) continue;
    const anchor = findPlacementAnchor(ctx, def);
    if (anchor) {
      orders.push({
        kind: OrderKind.PlaceBuilding,
        playerIndex,
        typeName: def.typeName,
        cellX: anchor.x,
        cellY: anchor.y,
      });
    }
  }
  return orders;
}

/**
 * The first anchor cell (foundation TOP-LEFT) whose full footprint passes
 * checkPlacement, searched OUTWARD from the ConYard in ring-by-ring, row-major
 * order (the same deterministic scan shape as firstFreeRingCell). Rings start at
 * distance 1 so the building hugs the base and grows outward. Returns undefined
 * if nothing within PLACEMENT_MAX_RING is valid.
 *
 * We anchor the search on the ConYard footprint's top-left so the scan is a pure
 * function of base geometry. When there is no ConYard yet (should not happen — we
 * only place buildings the ConYard produced) we fall back to any owned building.
 */
export function findPlacementAnchor(
  ctx: BotContext,
  def: SimBuildingDef,
): { x: number; y: number } | undefined {
  const { world, rules, playerIndex } = ctx;
  const cy = conYardOf(world, rules, playerIndex) ?? ownedBuildings(world, rules, playerIndex)[0];
  if (cy === undefined) return undefined;
  const cyDef = buildingDefOf(world, rules, cy);
  const cyW = cyDef?.foundation.w ?? 1;
  const cyH = cyDef?.foundation.h ?? 1;
  const fx0 = cy.cellX;
  const fy0 = cy.cellY;
  const fx1 = fx0 + cyW - 1;
  const fy1 = fy0 + cyH - 1;

  for (let d = 1; d <= PLACEMENT_MAX_RING; d++) {
    const x0 = fx0 - d;
    const y0 = fy0 - d;
    const x1 = fx1 + d;
    const y1 = fy1 + d;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        // Only the border of THIS ring (Chebyshev distance exactly d).
        const insidePrev = x >= x0 + 1 && x <= x1 - 1 && y >= y0 + 1 && y <= y1 - 1;
        if (insidePrev) continue;
        // Never wall in an own refinery's dock (verifier-reproduced P1): see
        // blocksRefineryDockApproach.
        if (blocksRefineryDockApproach(ctx, def, x, y)) continue;
        // Cycle-3 (earlier-defenses interaction): when the building being placed IS a refinery, also
        // reject an anchor whose OWN dock approach ring is already blocked by existing footprints —
        // otherwise a defense placed earlier (defenses now begin at barracks) can pre-occupy the
        // cells that would become this refinery's dock approach, trapping its harvester the instant
        // it is built. blocksRefineryDockApproach only protects docks of refineries that ALREADY
        // exist; this is the complementary check for the new refinery's own dock.
        if (def.isRefinery && refineryDockApproachBlocked(ctx, def, x, y)) continue;
        const res = checkPlacement(world, playerIndex, def.typeName, x, y);
        if (res.ok) return { x, y };
      }
    }
  }
  return undefined;
}

/**
 * DOCK-APPROACH GUARD (verifier-reproduced P1 fix): true iff placing `def`'s footprint at
 * anchor (ax, ay) would cover any cell of the DOCK APPROACH RING of one of the bot's OWN
 * refineries — the cells within Chebyshev distance 1 of the refinery's dock cell
 * (sim economy convention: dockCellFor == the bottom-left foundation cell).
 *
 * WHY. The plain ring scan packs buildings so tightly that a placement could remove the LAST
 * reachable approach to a refinery dock (probe: seed 0x5150 hard bot — a refinery dock ended
 * fully enclosed by adjacent footprints; a docked harvester was permanently trapped and, with
 * a single refinery, the whole economy collapsed). Keeping the 8 cells around the dock
 * footprint-free is a cheap, fully deterministic invariant that guarantees the dock always
 * keeps its adjacent approach cells open (the ring cells overlapping the refinery's own
 * footprint are already occupied by the refinery itself — this guard protects the OUTSIDE
 * cells a harvester actually drives through). Pure rectangle-overlap test per own refinery;
 * bounded (owned buildings), no rng.
 */
export function blocksRefineryDockApproach(
  ctx: BotContext,
  def: SimBuildingDef,
  ax: number,
  ay: number,
): boolean {
  const { world, rules, playerIndex } = ctx;
  const w = def.foundation.w;
  const h = def.foundation.h;
  for (const e of ownedBuildings(world, rules, playerIndex)) {
    const bdef = buildingDefOf(world, rules, e);
    if (bdef === undefined || !bdef.isRefinery) continue;
    const dock = dockCellFor(bdef, e.cellX, e.cellY);
    // Candidate footprint rect [ax, ax+w-1] x [ay, ay+h-1] vs the dock's Chebyshev-1 ring
    // rect [dock.x-1, dock.x+1] x [dock.y-1, dock.y+1]: any overlap is a rejection.
    if (ax <= dock.x + 1 && ax + w - 1 >= dock.x - 1 && ay <= dock.y + 1 && ay + h - 1 >= dock.y - 1) {
      return true;
    }
  }
  return false;
}

/**
 * Cycle-3 companion to {@link blocksRefineryDockApproach}: true iff placing a REFINERY `def` at
 * anchor (ax, ay) would give it a dock whose approach ring is ALREADY fully blocked — i.e. no cell
 * adjacent to the dock (Chebyshev-1, outside the refinery's own footprint) is in-bounds, passable
 * AND free of building occupancy. Such an anchor traps the refinery's harvester the moment it spawns.
 *
 * This is the mirror of blocksRefineryDockApproach: that guard stops a NEW building from walling in
 * an EXISTING refinery's dock; this stops a new REFINERY from being placed onto an ALREADY-walled
 * dock (which the earlier-defense build order can create by pre-occupying those cells). Pure
 * rectangle/grid test; deterministic, no rng.
 */
function refineryDockApproachBlocked(
  ctx: BotContext,
  def: SimBuildingDef,
  ax: number,
  ay: number,
): boolean {
  const { world } = ctx;
  const occ = world.game.global.occupancy;
  const gw = world.width;
  const dock = dockCellFor(def, ax, ay);
  const fx1 = ax + def.foundation.w - 1;
  const fy1 = ay + def.foundation.h - 1;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const x = dock.x + dx;
      const y = dock.y + dy;
      // Cells inside the refinery's own footprint carry its occupancy — not an external approach.
      if (x >= ax && x <= fx1 && y >= ay && y <= fy1) continue;
      if (!world.inBounds(x, y) || !world.isPassable(x, y)) continue;
      if ((occ[y * gw + x] as number) !== 0) continue;
      return false; // found a free approach cell -> not blocked
    }
  }
  return true; // no free approach cell around the dock
}

// ---------------------------------------------------------------------------
// (3) Build-order decision
// ---------------------------------------------------------------------------

/**
 * Walk the BUILD_ORDER table and queue the first step that should fire. Returns a
 * StartProduction order (Building queue) or undefined if nothing is needed / the
 * queue is busy. We do NOT queue a second building while one is already building
 * or Ready (the ConYard builds one structure at a time in this slice), so the bot
 * paces itself and never floods the queue.
 */
export function decideNextBuild(ctx: BotContext): OrderDraft | undefined {
  const { world, rules, playerIndex } = ctx;

  // No ConYard -> cannot build anything; deploy step handles that.
  if (conYardOf(world, rules, playerIndex) === undefined) return undefined;

  const owned = ownedBuildingTypes(world, playerIndex);

  for (const step of BUILD_ORDER) {
    const def = getBuildingDef(rules, step.type);
    if (def === undefined) continue; // type not in slice — skip
    if (!stepShouldFire(ctx, step, owned)) continue;
    // Prerequisites must be met to avoid a rejected order.
    if (!prerequisitesSatisfied(def.prerequisites, owned)) continue;
    // Route to the queue this structure actually uses: static defenses (BuildCat=Combat) build
    // on the concurrent DEFENSE queue, every other structure on the Building queue. The two run
    // independently, so a defense decision checks (and blocks on) ONLY the Defense queue and an
    // economy/tech decision ONLY the Building queue — defenses no longer starve or get starved by
    // economy structures.
    const kind = queueKindForType(rules, def.typeName);
    if (kind !== QueueKind.Building && kind !== QueueKind.Defense) continue;
    if (structureQueueBusy(world, playerIndex, kind)) continue;
    return { kind: OrderKind.StartProduction, playerIndex, typeName: def.typeName };
  }
  return undefined;
}

/** True iff the given structure queue currently has any in-flight item (busy). */
function structureQueueBusy(world: World, playerIndex: number, kind: QueueKind): boolean {
  const q = world.game.players[playerIndex]?.production[kind];
  if (q === undefined) return false;
  return q.items.some(
    (i) =>
      i.state === ProductionItemState.Building ||
      i.state === ProductionItemState.Ready ||
      i.state === ProductionItemState.OnHold ||
      i.state === ProductionItemState.Queued,
  );
}

/** Whether a build step's strategic condition fires given current ownership. */
function stepShouldFire(
  ctx: BotContext,
  step: BuildStep,
  owned: ReadonlySet<string>,
): boolean {
  const { world, rules, playerIndex, difficulty } = ctx;
  const maxFactories = Math.max(1, difficulty.maxFactoriesEach);
  switch (step.role) {
    case 'power':
      return powerNeeded(world, playerIndex, difficulty.powerMargin);
    case 'refinery':
      return refineryNeeded(ctx);
    case 'barracks':
      return countOwnedBuildingsOfType(world, rules, playerIndex, 'barracks') < maxFactories;
    case 'warfactory':
      return countOwnedBuildingsOfType(world, rules, playerIndex, 'warfactory') < maxFactories;
    case 'radar':
      // Only build radar if the type exists and we own none yet.
      return !owned.has(step.type.toUpperCase()) && getBuildingDef(rules, step.type) !== undefined
        ? countOwnedType(world, playerIndex, step.type) === 0
        : false;
    case 'defense':
      return defenseNeeded(ctx, step.type);
  }
}

/**
 * A static defense is wanted once we have a BARRACKS (early army production is under way) and own
 * fewer defense structures than difficulty.defenseTarget. Guarded on the type existing in the slice
 * so a ruleset without this defense simply builds none.
 *
 * WHY BARRACKS, NOT WAR FACTORY (P2 batch): gating defenses on the war factory delayed them until
 * late in the build, leaving the bot's base soft during the barracks->war-factory window. Defenses
 * run on the separate Defense production queue (they never block the economy/Building queue), so
 * starting them as soon as a barracks exists hardens the base earlier without starving army
 * production. The barracks is the first army-production structure, so its presence is the right
 * "the base is committing to combat" signal to begin perimeter defense.
 */
function defenseNeeded(ctx: BotContext, defenseType: string): boolean {
  const { world, rules, playerIndex, difficulty } = ctx;
  const target = difficulty.defenseTarget | 0;
  if (target <= 0) return false;
  if (getBuildingDef(rules, defenseType) === undefined) return false;
  // Defenses begin once a barracks exists; the concurrent Defense queue keeps the economy unblocked.
  if (countOwnedBuildingsOfType(world, rules, playerIndex, 'barracks') === 0) return false;
  return countOwnedDefenses(world, rules, playerIndex) < target;
}

/**
 * Count owned STATIC DEFENSE structures: armed, non-factory, non-conyard/refinery buildings
 * (e.g. Sentry Gun / Flak Cannon / Tesla Coil). A defense is a building with a primary or
 * secondary weapon whose factoryKind is 'none' and which is neither a con yard nor a
 * refinery — a slice-tolerant structural test (no isDefense flag exists in the ruleset).
 */
function countOwnedDefenses(world: World, rules: SimGameRules, owner: number): number {
  let n = 0;
  for (const e of ownedBuildings(world, rules, owner)) {
    const def = buildingDefOf(world, rules, e);
    if (def === undefined) continue;
    if (def.isConYard || def.isRefinery) continue;
    if (def.factoryKind !== 'none') continue;
    const armed = (def.primaryWeapon ?? '') !== '' || (def.secondaryWeapon ?? '') !== '';
    if (armed) n++;
  }
  return n;
}

/** (produced - drained) below the configured margin -> we want more power. */
function powerNeeded(world: World, playerIndex: number, margin: number): boolean {
  const p = world.game.players[playerIndex]?.power;
  if (p === undefined) return false;
  return p.produced - p.drained < margin;
}

/**
 * A refinery is needed when we own none, OR when the economy is harvester-starved
 * — i.e. we own refineries but the harvester-to-refinery ratio is below the
 * difficulty target (so more refineries would let us field more harvesters).
 * (unitBuilder builds the harvesters; baseBuilder builds the refineries that host
 * them.) We only add a refinery here when we own fewer refineries than we could
 * "staff" — a simple proxy: refineries < ceil(harvesters / harvestersPerRefinery)
 * would be pointless, so instead we add a refinery when harvesters are at/over
 * capacity for the current refinery count.
 */
function refineryNeeded(ctx: BotContext): boolean {
  const { world, rules, playerIndex, difficulty } = ctx;
  const refineries = countOwnedBuildingsOfType(world, rules, playerIndex, 'refinery');
  if (refineries === 0) return true;
  const harvesters = countHarvesters(world, rules, playerIndex);
  const perRef = Math.max(1, difficulty.harvestersPerRefinery);
  // If existing refineries are "full" of harvesters, another refinery expands the
  // economy. Cap growth at a small number so the bot does not build forever.
  const MAX_REFINERIES = 3;
  return refineries < MAX_REFINERIES && harvesters >= refineries * perRef;
}

/** Count owned refineries. */
function countHarvesters(world: World, rules: SimGameRules, owner: number): number {
  let n = 0;
  for (const e of ownedEntities(world, owner)) {
    const u = getUnitDef(rules, world.types.nameOf(e.typeId) ?? '');
    if (u?.isHarvester === true) n++;
  }
  return n;
}

/**
 * Count owned buildings matching a coarse strategic role, by structural def
 * flags where possible (refinery/conyard) and by factoryKind for the factories.
 */
function countOwnedBuildingsOfType(
  world: World,
  rules: SimGameRules,
  owner: number,
  role: 'refinery' | 'barracks' | 'warfactory',
): number {
  let n = 0;
  for (const e of ownedBuildings(world, rules, owner)) {
    const def = buildingDefOf(world, rules, e);
    if (def === undefined) continue;
    if (role === 'refinery' && def.isRefinery) n++;
    else if (role === 'barracks' && def.factoryKind === 'infantry') n++;
    else if (role === 'warfactory' && def.factoryKind === 'vehicle') n++;
  }
  return n;
}

// Re-export a couple of helpers the unit builder / tests reuse.
export { countHarvesters, countOwnedBuildingsOfType };
