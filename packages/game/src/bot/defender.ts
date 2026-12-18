// defender — reacts to threats against the bot's own base.
//
// RESPONSIBILITIES
//   Detect hostiles threatening owned buildings and pull the nearest IDLE combat
//   units to intercept them (AttackEntity). "Threat" = an alive enemy unit within
//   `difficulty.defenseRadiusCells` of ANY owned building. Reacting to recent
//   damage events (UnitKilled / BuildingDestroyed) is folded in via the same
//   proximity scan: an attacker close enough to have caused those events is
//   exactly an attacker inside the defense radius, so the proximity test both
//   detects the raid and picks the target to intercept.
//
// THROTTLE. Defense is REACTIVE and cheap; it runs every tick so a raid is met
// without a K-tick delay. The scan is O(buildings * enemies) over small counts.
//
// TARGET SELECTION (deterministic). Threats are the enemy units in the radius,
// taken in ascending entity-id order. For each threat we assign the nearest idle
// combat unit (by squared lepton distance, ties broken by lower id). Each idle
// unit is assigned at most once per tick. Only idle units are pulled so we never
// override a unit already fighting (squadManager owns those).

import type { Entity, OrderDraft } from '@vanguard/sim';
import { OrderKind, EntityState, squaredEuclideanLeptons, LEPTONS_PER_CELL, isCellVisible } from '@vanguard/sim';

import {
  type BotContext,
  type BotModule,
  buildingDefOf,
  isAlive,
  ownedBuildings,
  ownedUnits,
  unitDefOf,
} from './types.js';

/**
 * Build the defender. Stateless across ticks (pure reaction to the current
 * world), so it holds no memory — determinism is trivial.
 */
export function createDefender(): BotModule {
  return {
    name: 'defender',
    onTick(ctx: BotContext): OrderDraft[] {
      return defendOrders(ctx);
    },
  };
}

/**
 * Compute intercept orders: for each hostile inside the base perimeter, send the
 * nearest unassigned idle combat unit to AttackEntity it. Deterministic in threat
 * order (ascending threat id) and defender choice (nearest, then lowest id).
 */
export function defendOrders(ctx: BotContext): OrderDraft[] {
  const { world, rules, playerIndex, difficulty } = ctx;

  const buildings = ownedBuildings(world, rules, playerIndex);
  if (buildings.length === 0) return [];

  const threats = threatsNearBase(ctx, buildings, difficulty.defenseRadiusCells);
  if (threats.length === 0) return [];

  const idle = idleDefenders(ctx);
  if (idle.length === 0) return [];

  const assigned = new Set<number>();
  const orders: OrderDraft[] = [];

  for (const threat of threats) {
    // Nearest unassigned idle defender to this threat.
    let best: Entity | undefined;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const u of idle) {
      if (assigned.has(u.id)) continue;
      const d = squaredEuclideanLeptons(
        { x: u.posX, y: u.posY },
        { x: threat.posX, y: threat.posY },
      );
      if (d < bestDist || (d === bestDist && (best === undefined || u.id < best.id))) {
        best = u;
        bestDist = d;
      }
    }
    if (best === undefined) break; // no defenders left this tick
    assigned.add(best.id);
    orders.push({
      kind: OrderKind.AttackEntity,
      playerIndex,
      entityId: best.id,
      targetId: threat.id,
    });
  }
  return orders;
}

/**
 * Alive enemy UNITS within `radiusCells` (Chebyshev-ish, via squared lepton
 * distance to the nearest owned building), in ascending entity-id order. Only
 * units are considered threats (enemy buildings are not "raiders"). An enemy is
 * any player other than the bot.
 *
 * SHARED helper (exported): the defender uses it to pick intercept targets and the
 * squadManager uses it (base-threat recall) to decide whether to pull an out-of-position
 * attack squad back home. Both must see the SAME threat set, so it lives here once.
 */
export function threatsNearBase(
  ctx: BotContext,
  buildings: readonly Entity[],
  radiusCells: number,
): Entity[] {
  const { world, rules, playerIndex } = ctx;
  const radiusLep = radiusCells * LEPTONS_PER_CELL;
  const radiusSq = radiusLep * radiusLep;

  const threats: Entity[] = [];
  for (const e of world.entities.valuesInOrder()) {
    if (!isAlive(e)) continue;
    if (e.owner === playerIndex || e.owner < 0) continue;
    // Buildings are not raiders.
    if (buildingDefOf(world, rules, e) !== undefined) continue;
    // FOG GATE (cycle-11): the sim REJECTS AttackEntity on a target the issuing player cannot
    // currently see (combat.ts 'fogged'). Picking a fogged raider as a threat therefore produces
    // an order the sim drops — reactive defense mostly failed (~84% of intercepts rejected). Only
    // count a threat the bot can actually SEE (in its `visible` grid this tick). With sentries +
    // building sight discs the base perimeter is mostly visible, so real raids inside sight are
    // still intercepted; a raider still outside all vision stays unengaged until it enters sight
    // (retail-plausible). Shared with squadManager base-threat recall — recall likewise ignores
    // what the bot can't see. Uses the entity's resting cell (cellX/cellY, the sight-grid unit).
    if (!isCellVisible(world, playerIndex, e.cellX, e.cellY)) continue;
    // Within radius of any owned building?
    let near = false;
    for (const b of buildings) {
      const d = squaredEuclideanLeptons({ x: e.posX, y: e.posY }, { x: b.posX, y: b.posY });
      if (d <= radiusSq) {
        near = true;
        break;
      }
    }
    if (near) threats.push(e);
  }
  return threats; // already ascending id (valuesInOrder is insertion/id order)
}

/**
 * The bot's idle combat units available to intercept: armed, non-harvester,
 * non-MCV, no standing combat task, not moving. Ascending id.
 *
 * SHARED helper (exported): the squadManager's base-threat recall counts these to decide
 * whether the home garrison is already strong enough to meet a raid without recalling a squad.
 */
export function idleDefenders(ctx: BotContext): Entity[] {
  const { world, rules, playerIndex } = ctx;
  const out: Entity[] = [];
  for (const e of ownedUnits(world, rules, playerIndex)) {
    const u = unitDefOf(world, rules, e);
    if (u === undefined) continue;
    if (u.isHarvester) continue;
    if (u.deploysInto !== undefined && u.deploysInto !== '') continue;
    if ((u.primaryWeapon ?? '') === '' && (u.secondaryWeapon ?? '') === '') continue;
    if (e.combatMode !== 0) continue;
    if (e.state === EntityState.Moving) continue;
    out.push(e);
  }
  return out;
}
