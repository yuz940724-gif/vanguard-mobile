// @vanguard/sim — deterministic simulation core.
// DETERMINISM CONTRACT (enforced by eslint.config.js):
//   - No floating point in sim state or logic: fixed-point Q16.16 (Int32) / Q32.32 (BigInt) only.
//   - No Math.random / Date / Date.now / performance.now / wall-clock of any kind.
//   - No iteration over Map/Set insertion-order-sensitive state without an explicit sort.
//   - The sim is a pure function: advance(World, OrderedOrders[]) -> World.

export * from './fixed/fixed.js';
export * from './prng/prng.js';
export * from './hash/syncHash.js';
export * from './collections/deterministic.js';
export * from './world/coords.js';
export * from './game/rules.js';
export * from './game/state.js';
export * from './game/construction.js';
export * from './game/power.js';
export * from './game/production.js';
export * from './game/economy.js';
export * from './game/combat.js';
export * from './game/fog.js';
export * from './game/matchEnd.js';
export * from './world/world.js';
export * from './world/systems.js';
export * from './world/advance.js';
export * from './world/hashWorld.js';
export * from './orders/orders.js';
export * from './replay/replay.js';
export * from './path/astar.js';
export * from './path/movement.js';
