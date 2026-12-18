// The MINIMAP ATTACK PING queue: a tiny render-side buffer of "base under attack"
// locations that the radar flashes as decaying red blips.
//
// The SoundBridge already detects local base-under-attack (a local-owned UnitKilled /
// BuildingDestroyed, fog-gated) and rate-limits the EVA line. On that same edge it
// enqueues a ping {cell, expiresAtMs} here; the MinimapView drains the LIVE pings each
// frame and paints a blip per active ping over its dot pass, purging expired ones.
//
// CLOCKS: everything here is WALL-CLOCK ms (the render-side clock the SoundManager /
// MinimapView use), NEVER the sim tick — this queue is pure presentation and touches
// no sim state, so it can never affect determinism.

/** One live radar ping: the map CELL to flash and the wall-clock ms it expires at. */
export interface AttackPing {
  readonly cell: { x: number; y: number };
  /** Wall-clock ms after which the ping is dead (purged). */
  readonly expiresAtMs: number;
}

/** How long (ms) a single attack ping flashes on the radar before it decays away. */
export const PING_TTL_MS = 3000;

/**
 * A bounded FIFO of live attack pings. {@link push} adds one (throttled by the caller,
 * which shares the EVA base-under-attack rate limit); {@link live} returns the pings not
 * yet expired at `nowMs`, purging the dead ones. Capped so a long siege can't grow it
 * unbounded — the oldest ping is dropped past the cap.
 */
export class AttackPingQueue {
  private pings: AttackPing[] = [];
  /** Max simultaneous live pings kept (older ones are dropped past this). */
  private static readonly CAP = 8;

  /** Enqueue a ping at `cell`, expiring `ttlMs` after `nowMs`. */
  push(cell: { x: number; y: number }, nowMs: number, ttlMs: number = PING_TTL_MS): void {
    this.pings.push({ cell: { x: cell.x, y: cell.y }, expiresAtMs: nowMs + ttlMs });
    if (this.pings.length > AttackPingQueue.CAP) {
      this.pings.splice(0, this.pings.length - AttackPingQueue.CAP);
    }
  }

  /**
   * The pings still alive at `nowMs` (expiresAtMs > nowMs), after purging the expired ones
   * in place. Returns the live list (a fresh array) newest-last. An empty result means the
   * radar draws no blips this frame.
   */
  live(nowMs: number): AttackPing[] {
    if (this.pings.length > 0) {
      this.pings = this.pings.filter((p) => p.expiresAtMs > nowMs);
    }
    return this.pings.slice();
  }

  /** True iff any ping is still alive at `nowMs` (purges expired). */
  hasLive(nowMs: number): boolean {
    return this.live(nowMs).length > 0;
  }

  /** Drop all pings (hard match restart). */
  reset(): void {
    this.pings = [];
  }
}

/**
 * The 0..1 INTENSITY of a ping at `nowMs`: 1 at spawn, linearly decaying to 0 at
 * expiry, clamped. Drives the blip's alpha/size flash so a fresh hit reads brightest.
 * Pure — unit tested. `ttlMs` is the ping's full lifetime (expiresAtMs - spawnMs).
 */
export function pingIntensity(expiresAtMs: number, nowMs: number, ttlMs: number = PING_TTL_MS): number {
  if (ttlMs <= 0) return 0;
  const remain = expiresAtMs - nowMs;
  if (remain <= 0) return 0;
  if (remain >= ttlMs) return 1;
  return remain / ttlMs;
}
