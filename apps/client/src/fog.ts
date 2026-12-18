// Client fog-of-war bridge: the LOCAL player's sim fog grids -> a render FogView.
//
// The sim owns the authoritative per-player fog bit-grids (explored + visible) and
// recomputes them each tick (game/fog.ts, SLOT_FOG). The renderer draws from a pure
// {@link FogView} query. This module adapts the sim World's grids for the LOCAL player
// into that view — READ-ONLY over the sim (it only reads the hashed grids), and versioned
// by a CONTENT SIGNATURE (not the raw tick) so the renderer rebuilds+re-uploads the shroud
// DataTexture ONLY when the fog bits actually change.
//
// WHY NOT world.tick: the sim recomputes fog every tick, but the local player's grids are
// byte-identical across most ticks (nothing new revealed, and ALWAYS identical after a match
// ends / during spectate). Keying the FogView version on world.tick made the renderer re-upload
// the shroud ~15x/s forever on a static scene (a real GPU cost for zero visual change). Instead
// we keep a tiny cached FNV signature of the local player's explored+visible Uint32 words,
// recomputed at most ONCE per world.tick, and bump our OWN monotonic version only when the
// signature changes. O(words) once per tick (~1-2k words) — uploads drop to zero on a static
// scene while still firing the frame any bit flips. Purely client-side: reads the hashed grids,
// never writes sim state, adds no hashed field.
//
// FOG MODE (client-only; the sim always computes + hashes BOTH grids):
//   * "shroud" (DEFAULT, retail parity): the adapter maps an explored-not-currently-visible cell
//     to FogCellState.Visible, so the renderer draws no shroud on explored ground AND draws enemy
//     units standing on it (shouldDrawEntity passes for Visible). Only never-seen cells stay Hidden.
//   * "full" (opt-in): the classic explored-memory view — explored cells report Explored, so enemy
//     units are drawn ONLY where currently visible (the pre-fix default behaviour).
//   * "off" (`?fog=0` debug): `enabled` is false, the renderer reveals everything / draws no shroud.

import { isCellVisible, isCellExplored, type World } from '@vanguard/sim';
import { FogCellState, type FogView } from '@vanguard/render';
import { type FogMode } from './menuParams.js';

/** FNV-1a 32-bit offset basis / prime — the standard constants. */
const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/**
 * FNV-1a over a Uint32Array, folding each word a byte at a time, seeded by `h`. Pure integer
 * math kept in uint32 via `Math.imul` + `>>> 0`. Chaining two arrays through one accumulator
 * (pass the first result as the seed of the second) makes the combined signature order- AND
 * content-sensitive: swapping a word between the two grids, or between positions, changes it.
 * Returns a uint32. Exported for the unit test's mutation coverage.
 */
export function fnv1aWords(words: Uint32Array, h: number = FNV_OFFSET): number {
  let acc = h >>> 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i]! >>> 0;
    acc = (Math.imul(acc ^ (w & 0xff), FNV_PRIME)) >>> 0;
    acc = (Math.imul(acc ^ ((w >>> 8) & 0xff), FNV_PRIME)) >>> 0;
    acc = (Math.imul(acc ^ ((w >>> 16) & 0xff), FNV_PRIME)) >>> 0;
    acc = (Math.imul(acc ^ ((w >>> 24) & 0xff), FNV_PRIME)) >>> 0;
  }
  return acc >>> 0;
}

/**
 * Content signature of the local player's fog: FNV-1a over `explored` then chained through
 * `visible`, so it changes iff EITHER grid changes (and is sensitive to which grid). The
 * length is folded in first so a resize (different word count) can't alias a shorter grid.
 * Reads the hashed grids only — no sim write.
 */
export function fogSignature(explored: Uint32Array, visible: Uint32Array): number {
  const lenSeed = (Math.imul(FNV_OFFSET ^ (explored.length & 0xffff), FNV_PRIME)) >>> 0;
  return fnv1aWords(visible, fnv1aWords(explored, lenSeed));
}

/**
 * Signature of ONLY the `explored` grid — the dirty key for the shroud DataTexture.
 *
 * WHY EXPLORED-ONLY (cycle-20 P2): the version's sole consumer is the renderer's shroud
 * re-upload check (fogDirtySignature), and the shroud texture is INVARIANT to the `visible`
 * grid: EXPLORED_ALPHA is 0, so Explored and Visible cells produce the same texel in every
 * mode. Signing `visible` too made any unit movement within explored ground (the common case
 * every tick of active play) re-upload a byte-identical map-sized texture at up to 45 tps.
 * The fog.test.ts guard pins EXPLORED_ALPHA === 0 next to this choice — if explored ever
 * renders dim again, the texture becomes visible-dependent and this key must widen back.
 */
export function shroudSignature(explored: Uint32Array): number {
  const lenSeed = (Math.imul(FNV_OFFSET ^ (explored.length & 0xffff), FNV_PRIME)) >>> 0;
  return fnv1aWords(explored, lenSeed);
}

/**
 * Build a {@link FogView} over `world` for `localPlayer` in the given {@link FogMode}. In `off`
 * the view is the fully-revealed no-fog view (`enabled` false; the renderer draws no shroud / hides
 * no enemy) and the version is inert. In `shroud` an explored-not-currently-visible cell reports
 * {@link FogCellState.Visible} (retail parity: bright explored terrain WITH enemies drawn on it); in
 * `full` that same cell reports {@link FogCellState.Explored} (enemies hidden until re-sighted). The
 * returned object holds a reference to `world` and reads it lazily, so it stays live as the sim
 * advances — build it ONCE and reuse it across frames.
 *
 * VERSIONING: `version` is a client-owned MONOTONIC counter that bumps only when the SHROUD
 * TEXTURE content can change — i.e. the local player's `explored` grid ({@link shroudSignature};
 * the texture is invariant to `visible` because EXPLORED_ALPHA is 0). Recomputed at most once per
 * `world.tick`; repeated reads within a tick reuse the cache. A static-or-merely-moving scene (or
 * a finished match) therefore reports a STABLE version, so the renderer's shroud dirty-check skips
 * the DataTexture re-upload entirely. A single flipped EXPLORED bit changes it and bumps.
 */
export function clientFogView(world: World, localPlayer: number, mode: FogMode): FogView {
  // `off` is the reveal-all debug path: the shroud mesh is empty and enemies are all drawn.
  const enabled = mode !== 'off';
  // Client-side dirty-tracking cache (NOT hashed sim state):
  //   sigTick   — the world.tick the cached signature was computed for (-1 = never).
  //   sig       — the cached FNV signature at that tick.
  //   version   — our own monotonic version, bumped only when sig changes.
  let sigTick = -1;
  let sig = 0;
  let version = 0;

  const grids = () => world.game.players[localPlayer]?.fog;

  return {
    width: world.width,
    height: world.height,
    enabled,
    get version(): number {
      // With fog disabled the shroud mesh is empty regardless, so a static version is fine —
      // AND avoids signature work when the view is inert.
      if (!enabled) return version;
      const tick = world.tick;
      // Recompute the signature at most once per tick (cache is keyed on the tick). Repeated
      // `version` reads within a frame are then a bare number return.
      if (tick !== sigTick) {
        sigTick = tick;
        const fog = grids();
        // Missing player (defensive): treat as an empty, stable scene — no upload churn.
        const next = fog ? shroudSignature(fog.explored) : 0;
        if (next !== sig) {
          sig = next;
          version++;
        }
      }
      return version;
    },
    cellState(x: number, y: number): FogCellState {
      if (isCellVisible(world, localPlayer, x, y)) return FogCellState.Visible;
      if (isCellExplored(world, localPlayer, x, y)) {
        // SHROUD MODE (retail default): remembered ground reads as Visible so the renderer draws it
        // full-bright AND draws enemy units on it (shouldDrawEntity/dots pass for Visible). FULL/OFF
        // keep the classic Explored state (enemies hidden on remembered ground until re-sighted).
        return mode === 'shroud' ? FogCellState.Visible : FogCellState.Explored;
      }
      return FogCellState.Unexplored;
    },
  };
}
