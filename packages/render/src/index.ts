// @vanguard/render — browser presentation layer.
// Reads sim state each frame; NEVER mutates it (orders go through the order
// queue). Floats are fine here — this package is outside the determinism wall.

// Runtime asset format: the browser-consumable shapes the renderer draws from,
// emitted by the BYO dev asset server (and, later, an original-art pipeline).
export * from './assets/types.js';
// Browser-side loaders that fetch + decode the dev asset server's transport.
export * from './assets/loader.js';

// PURE isometric math (no three.js): screen<->world projection + picking.
export * from './iso/transform.js';
// SHP facing -> frame quantization (the single place that mapping lives).
export * from './iso/facing.js';
// three.js texture builders + per-player team-color tint cache.
export * from './scene/textures.js';
// Terrain floor + ore overlay mesh builder.
export * from './scene/terrain.js';
// Static props layer (trees/rocks/signs from a map's [Terrain] section).
export * from './scene/props.js';
// Render-clock animation math (walk cycle, buildup, looping structure anims).
export * from './scene/anim.js';
// Per-frame entity sprite layer (buildings, units, hp bars, selection rings).
export * from './scene/entities.js';
// Combat VFX effects layer (muzzle flashes, tracers, impact/death explosions).
export * from './scene/effects.js';
// Fog-of-war shroud overlay + the pure per-cell/entity fog rules.
export * from './scene/fog.js';
// The renderer façade: create(canvas, assets) -> { render, pickCell, ... }.
export * from './scene/renderer.js';
