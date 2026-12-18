// scout — v1 PLACEHOLDER (no-op).
//
// In retail RA2 a computer player sends cheap units to reveal the map (fog of
// war) and locate the enemy before committing an attack. The v1 Vanguard slice
// does NOT model fog of war / shroud at all — the whole map is visible to every
// player — so there is nothing to reveal and scouting has no gameplay effect.
//
// We keep the MODULE INTERFACE in place (a real BotModule in the pipeline) so
// that when fog is added the scout can be fleshed out here WITHOUT touching the
// facade or the module ordering: it will read the shroud grid, pick idle cheap
// units, and MoveEntity them toward unexplored cells. Until then `onTick` returns
// no orders and consumes no rng, so it is inert and deterministic.

import type { OrderDraft } from '@vanguard/sim';

import { type BotModule } from './types.js';

/**
 * Build the scout module. v1: a documented no-op — the interface exists so the
 * pipeline slot is reserved, but it emits no orders (reveal is not modelled).
 */
export function createScout(): BotModule {
  return {
    name: 'scout',
    onTick(): OrderDraft[] {
      // No fog of war in v1 -> nothing to scout. Reserved for a future stage.
      return [];
    },
  };
}
