// @vanguard/game/bot — the modular skirmish bot.
//
// A computer player that reads the World (read-only) and submits the SAME typed
// orders a human does, applied by the caller into the next advance(). It never
// mutates world/entity/game state. Deterministic given (world sequence, seed):
// it owns its own SimRng and consumes no world randomness.
//
// Entry point: createBot({ playerIndex, seed, rules, aiDb, aiProfile }) -> Bot.
// The Bot's onTick(world) returns the Order[] the caller feeds into advance().
//
// See bot.ts for the module pipeline and each module file for its contract and
// documented throttle cadence.

export * from './types.js';
export * from './difficulty.js';
export * from './bot.js';
export * from './baseBuilder.js';
export * from './unitBuilder.js';
export * from './squadManager.js';
export * from './defender.js';
export * from './scout.js';
