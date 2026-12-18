// bot.ts — the Bot FACADE.
//
// THE BOT IS A PLAYER. createBot() returns an object with a single method,
// `onTick(world) -> Order[]`. The caller (the skirmish harness / client) collects
// those orders and feeds them into the NEXT advance(); the bot never touches the
// world. This mirrors exactly how a human's input is collected and applied.
//
// PIPELINE. Each tick the facade runs its modules in a FIXED ORDER and concatenates
// their orders, then stamps sequential orderIndex values (via withOrderIndices) so
// the batch is a valid, deterministically-sortable submission. The fixed order is:
//
//   1. baseBuilder   — deploy MCV, place Ready buildings, drive the build order.
//   2. unitBuilder   — keep harvesters staffed, produce the army composition.
//   3. squadManager  — form + launch attack waves, manage retreats.
//   4. defender      — pull idle units to intercept base raids.
//   5. scout         — v1 no-op (fog not modelled).
//
// WHY THIS ORDER. Macro (build) before micro (fight); production modules
// (baseBuilder/unitBuilder) run before the consumers of what they produce
// (squadManager forms squads from finished units). defender runs after squadManager
// so a fresh unit squadManager did NOT commit this tick is still available to
// intercept a raid; scout is last (inert). Order only affects the orderIndex
// stamping within a tick — every order is applied by the sim in (playerIndex,
// orderIndex) order regardless — but a FIXED module order keeps the emitted stream
// byte-stable, which the determinism tests pin.
//
// DETERMINISM. The bot is seeded with its OWN SimRng (createRng(seed)), never
// world.rng. Modules that draw randomness (only squadManager, for composition
// choice) consume from this generator. Given the same (world sequence, seed) the
// emitted Order[] stream is byte-identical run to run.
//
// THROTTLING. Cheap reactions (MCV deploy, Ready-building placement, base defense)
// run every tick. Heavy decisions (build order, production, attack-wave forming)
// are throttled to every `difficulty.throttleK` (or attackCadenceTicks) ticks by
// the owning module — documented in each module file.

import type { World, Order, OrderDraft, SimGameRules } from '@vanguard/sim';
import { createRng, withOrderIndices, isPlayerDefeated } from '@vanguard/sim';
import type { AiDb } from '@vanguard/formats';

import { type BotContext, type BotModule } from './types.js';
import { type DifficultyParams, difficultyByName, NORMAL } from './difficulty.js';
import { createBaseBuilder } from './baseBuilder.js';
import { createUnitBuilder } from './unitBuilder.js';
import { createSquadManager } from './squadManager.js';
import { createDefender } from './defender.js';
import { createScout } from './scout.js';

/** Config for {@link createBot}. */
export interface BotConfig {
  /** The player index the bot controls. */
  readonly playerIndex: number;
  /** Seed for the bot's OWN rng (independent of world.rng). */
  readonly seed: number;
  /** The sim rules the game runs (same object the World holds). */
  readonly rules: SimGameRules;
  /** The resolved AI database (task forces) from aimd. */
  readonly aiDb: AiDb;
  /**
   * AI difficulty: a preset name ('easy' | 'normal' | 'hard') or a full
   * {@link DifficultyParams} bundle for fine control. Defaults to NORMAL.
   */
  readonly aiProfile?: DifficultyParams | string;
}

/** The bot handle the caller drives. */
export interface Bot {
  /** The controlled player index. */
  readonly playerIndex: number;
  /**
   * Produce this tick's orders from a READ-ONLY view of the world. The caller
   * feeds the returned orders into the next advance(). The world is NOT mutated.
   */
  onTick(world: World): Order[];
}

/**
 * Create a modular skirmish bot for one player. The returned bot owns its module
 * pipeline and its own rng; call `onTick(world)` once per tick and pass the result
 * to the next advance().
 */
export function createBot(config: BotConfig): Bot {
  const { playerIndex, seed, rules, aiDb } = config;
  const difficulty = resolveProfile(config.aiProfile);

  // The bot's OWN deterministic rng, seeded by the caller. Fork a stream keyed by
  // the player index so two bots created with the same seed but different indices
  // do not share an identical stream (a defensive, documented choice).
  const rng = createRng(seed, playerIndex);

  // Instantiate modules ONCE (they hold per-bot throttle/plan memory across ticks).
  const squadManager = createSquadManager();
  const modules: BotModule[] = [
    createBaseBuilder(),
    createUnitBuilder(squadManager),
    squadManager,
    createDefender(),
    createScout(),
  ];

  return {
    playerIndex,
    onTick(world: World): Order[] {
      // MATCH END: a DEFEATED bot is out of the game — it stops issuing orders entirely (the
      // sim would reject them anyway; this also skips the module pipeline so a defeated bot
      // burns no cycles and, crucially, does not consume its own rng, keeping a running bot's
      // stream identical to one that was never eliminated up to the defeat tick). The bot
      // checks its OWN hashed defeated flag — the same signal the client overlay reads.
      if (isPlayerDefeated(world, playerIndex)) return [];
      const ctx: BotContext = { world, playerIndex, rng, rules, aiDb, difficulty };
      const drafts: OrderDraft[] = [];
      for (const m of modules) {
        drafts.push(...m.onTick(ctx));
      }
      // Stamp sequential orderIndex per player so the batch is a valid submission.
      return withOrderIndices(drafts);
    },
  };
}

/** Resolve an aiProfile (name string, bundle, or undefined) to a DifficultyParams. */
function resolveProfile(profile: DifficultyParams | string | undefined): DifficultyParams {
  if (profile === undefined) return NORMAL;
  if (typeof profile === 'string') return difficultyByName(profile);
  return profile;
}
