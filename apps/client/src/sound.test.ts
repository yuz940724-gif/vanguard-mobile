import { describe, expect, it } from 'vitest';
import { SoundManager, SFX_THROTTLE_MS, MUSIC_MUTE_KEY, EVA_QUEUE_CAP } from './sound.js';

// In the vitest (node) environment there is no AudioContext, so the SoundManager must
// degrade to a safe no-op. This is exactly the headless/selftest path — it MUST never
// throw, so the game runs silent instead of crashing.

describe('SoundManager (headless / no AudioContext)', () => {
  it('constructs without throwing and reports unavailable', () => {
    const sm = new SoundManager();
    expect(sm.available).toBe(false);
  });

  it('every playback method is a safe no-op', () => {
    const sm = new SoundManager();
    expect(() => sm.playEva('csof048')).not.toThrow();
    expect(() => sm.playSfx('iconsea')).not.toThrow();
    expect(() => sm.playMusic('grinder')).not.toThrow();
    expect(() => sm.stopMusic()).not.toThrow();
    expect(() => sm.unlockOnGesture()).not.toThrow();
  });

  it('ignores empty sound names', () => {
    const sm = new SoundManager();
    expect(() => sm.playEva('')).not.toThrow();
    expect(() => sm.playSfx('')).not.toThrow();
    expect(() => sm.playMusic('')).not.toThrow();
  });

  it('toggleMusicMute flips and persists the preference', () => {
    // A minimal localStorage shim so the persistence path is exercised in node.
    const store = new Map<string, string>();
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    } as Storage;
    try {
      const sm = new SoundManager();
      expect(sm.muted).toBe(false);
      expect(sm.toggleMusicMute()).toBe(true);
      expect(store.get(MUSIC_MUTE_KEY)).toBe('1');
      expect(sm.toggleMusicMute()).toBe(false);
      expect(store.get(MUSIC_MUTE_KEY)).toBe('0');
    } finally {
      delete (globalThis as unknown as { localStorage?: Storage }).localStorage;
    }
  });

  it('exposes a sane sfx throttle constant', () => {
    expect(SFX_THROTTLE_MS).toBeGreaterThan(0);
  });

  it('playPlaylist is a safe no-op headless', () => {
    const sm = new SoundManager();
    expect(() => sm.playPlaylist(['a', 'b'])).not.toThrow();
    expect(() => sm.playPlaylist([])).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// Music playlist (Feature 5): with a mocked AudioContext + fetch, the playlist
// plays tracks one at a time, advancing on end and wrapping at the tail.
// ---------------------------------------------------------------------------

/** A fake buffer source that records start/stop and lets a test fire its `onended`. */
class FakeSource {
  onended: (() => void) | null = null;
  buffer: unknown = undefined;
  loop = false;
  started = false;
  stopped = false;
  connect(): void {}
  start(): void { this.started = true; }
  stop(): void { this.stopped = true; }
  /** Simulate the track finishing (WebAudio fires onended). */
  end(): void { this.onended?.(); }
}

/**
 * Install a minimal AudioContext + fetch so SoundManager runs its real music state machine.
 * Every load resolves a distinct buffer; each playBuffer returns a FakeSource we capture so
 * the test can drive `onended`. Returns the captured sources + a restore fn.
 */
function installAudioMock(): { sources: FakeSource[]; restore: () => void } {
  const g = globalThis as Record<string, unknown>;
  const saved = { AC: g['AudioContext'], fetch: g['fetch'], perf: g['performance'] };
  const sources: FakeSource[] = [];
  class FakeGain { readonly gain = { value: 0 }; connect(): void {} }
  class FakeCtx {
    readonly destination = {};
    createGain(): FakeGain { return new FakeGain(); }
    createBufferSource(): FakeSource { const s = new FakeSource(); sources.push(s); return s; }
    decodeAudioData(): Promise<unknown> { return Promise.resolve({}); }
    resume(): Promise<void> { return Promise.resolve(); }
  }
  g['AudioContext'] = FakeCtx as unknown;
  g['fetch'] = (): Promise<unknown> =>
    Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) });
  if (!g['performance']) g['performance'] = { now: () => 0 };
  return {
    sources,
    restore: () => {
      g['AudioContext'] = saved.AC;
      g['fetch'] = saved.fetch;
      g['performance'] = saved.perf;
    },
  };
}

/** Flush pending microtasks (the async load promise chain). */
const flush = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

describe('SoundManager music playlist (mocked AudioContext)', () => {
  it('plays tracks one at a time (no per-track loop), advancing on end and WRAPPING', async () => {
    const mock = installAudioMock();
    try {
      const sm = new SoundManager();
      expect(sm.available).toBe(true);
      sm.playPlaylist(['t1', 't2', 't3']);
      await flush();
      // First track started, NOT looping (playlist advances instead of looping a single track).
      expect(mock.sources).toHaveLength(1);
      expect(mock.sources[0]!.started).toBe(true);
      expect(mock.sources[0]!.loop).toBe(false);
      // End track 1 -> track 2 starts.
      mock.sources[0]!.end();
      await flush();
      expect(mock.sources).toHaveLength(2);
      expect(mock.sources[1]!.started).toBe(true);
      // End track 2 -> track 3.
      mock.sources[1]!.end();
      await flush();
      expect(mock.sources).toHaveLength(3);
      // End track 3 -> WRAP back to track 1 (a fourth source, the jukebox loops forever).
      mock.sources[2]!.end();
      await flush();
      expect(mock.sources).toHaveLength(4);
      expect(mock.sources[3]!.started).toBe(true);
    } finally {
      mock.restore();
    }
  });

  it('a single-track playlist advances-and-wraps (replays itself)', async () => {
    const mock = installAudioMock();
    try {
      const sm = new SoundManager();
      sm.playPlaylist(['solo']);
      await flush();
      expect(mock.sources).toHaveLength(1);
      mock.sources[0]!.end();
      await flush();
      // The one track replays as a second source (mutation guard: not stuck after the first end).
      expect(mock.sources).toHaveLength(2);
    } finally {
      mock.restore();
    }
  });

  it('stopMusic halts the playlist: a stopped track ending does NOT advance', async () => {
    const mock = installAudioMock();
    try {
      const sm = new SoundManager();
      sm.playPlaylist(['t1', 't2']);
      await flush();
      const first = mock.sources[0]!;
      sm.stopMusic();
      expect(first.stopped).toBe(true);
      // A late onended from the stopped track must not spin up a new one (stale generation).
      first.end();
      await flush();
      expect(mock.sources).toHaveLength(1);
    } finally {
      mock.restore();
    }
  });
});

// ---------------------------------------------------------------------------
// cycle-5 P1-2: EVA queue hardening — the FIFO was unbounded, so an event storm
// (~40 SilosNeeded in one unload burst) queued minutes of identical speech.
// Duplicates of the playing/queued stem are skipped; distinct lines cap at
// EVA_QUEUE_CAP with drop-newest semantics.
// ---------------------------------------------------------------------------
describe('cycle-5 P1-2: EVA queue cap + duplicate skip (mocked AudioContext)', () => {
  /** Wrap the mock fetch to record the sound NAME of every load, in order. */
  function recordLoads(): string[] {
    const g = globalThis as Record<string, unknown>;
    const names: string[] = [];
    const inner = g['fetch'] as (url: string) => Promise<unknown>;
    g['fetch'] = (url: string): Promise<unknown> => {
      names.push(decodeURIComponent(String(url).split('/').pop() ?? ''));
      return inner(url);
    };
    return names;
  }

  it('a 40x burst of the SAME line plays it ONCE (dup of playing/queued is dropped)', async () => {
    const mock = installAudioMock();
    try {
      const sm = new SoundManager();
      for (let i = 0; i < 40; i++) sm.playEva('silos');
      await flush();
      expect(mock.sources).toHaveLength(1); // exactly one spoken line
      mock.sources[0]!.end();
      await flush();
      expect(mock.sources).toHaveLength(1); // and NOTHING queued behind it
    } finally {
      mock.restore();
    }
  });

  it('caps the queue at EVA_QUEUE_CAP distinct lines (drop-newest) and keeps FIFO order', async () => {
    const mock = installAudioMock();
    try {
      const loads = recordLoads();
      const sm = new SoundManager();
      sm.playEva('a'); // dequeued immediately (now "playing")
      sm.playEva('b');
      sm.playEva('c');
      sm.playEva('d'); // queue now holds b,c,d — at the cap (3)
      sm.playEva('e'); // full: dropped (drop-newest keeps older lines' order)
      sm.playEva('b'); // duplicate of a queued stem: dropped
      // Drain: end each line as it starts until the queue empties.
      for (let i = 0; i < 8; i++) {
        await flush();
        mock.sources[mock.sources.length - 1]?.end();
      }
      await flush();
      expect(mock.sources).toHaveLength(4); // a,b,c,d spoke; e and the dup never did
      expect(loads).toEqual(['a', 'b', 'c', 'd']); // strict FIFO, no displacement
      expect(EVA_QUEUE_CAP).toBe(3); // pin the cap (mutation guard)
    } finally {
      mock.restore();
    }
  });

  it('a NEW line is accepted again once the queue drains (cap is not a permanent latch)', async () => {
    const mock = installAudioMock();
    try {
      const sm = new SoundManager();
      sm.playEva('a');
      await flush();
      mock.sources[0]!.end(); // 'a' finishes; queue empty, evaCurrent cleared
      await flush();
      sm.playEva('a'); // the SAME stem plays again after it finished (dup gate is live-only)
      await flush();
      expect(mock.sources).toHaveLength(2);
    } finally {
      mock.restore();
    }
  });
});

// ---------------------------------------------------------------------------
// CD-parity cycle-6 P0: EVA priority tier — the routine queue cap could starve the
// match-end Victory/Defeat line (queued into the SAME SoundManager). A priority line
// is never dropped by the cap and preempts the queue (flush waiting + stop current).
// ---------------------------------------------------------------------------
describe('CD-parity cycle-6 P0: EVA priority tier (mocked AudioContext)', () => {
  /** Wrap the mock fetch to record the sound NAME of every load, in order. */
  function recordLoads(): string[] {
    const g = globalThis as Record<string, unknown>;
    const names: string[] = [];
    const inner = g['fetch'] as (url: string) => Promise<unknown>;
    g['fetch'] = (url: string): Promise<unknown> => {
      names.push(decodeURIComponent(String(url).split('/').pop() ?? ''));
      return inner(url);
    };
    return names;
  }

  it('a priority line plays even when the routine queue is FULL (never dropped by the cap)', async () => {
    const mock = installAudioMock();
    try {
      const loads = recordLoads();
      const sm = new SoundManager();
      // Fill: 'a' becomes current; b,c,d fill the queue to the cap (3).
      sm.playEva('a');
      sm.playEva('b');
      sm.playEva('c');
      sm.playEva('d');
      await flush();
      // Victory arrives at a full queue — the old (pre-fix) code dropped it here.
      sm.playEva('victory', { priority: true });
      await flush();
      // The current line was stopped and the priority line began immediately.
      expect(mock.sources[0]!.stopped).toBe(true);
      expect(loads).toContain('victory');
      // The routine queue was flushed: after victory ends, nothing else plays.
      const victorySrc = mock.sources[mock.sources.length - 1]!;
      victorySrc.end();
      await flush();
      // Only 'a' (stopped) and 'victory' ever produced sources; b,c,d were flushed unspoken.
      expect(loads).toEqual(['a', 'victory']);
    } finally {
      mock.restore();
    }
  });

  it('a priority line PREEMPTS a routine line mid-play (stops current, plays now)', async () => {
    const mock = installAudioMock();
    try {
      const sm = new SoundManager();
      sm.playEva('routine');
      await flush();
      expect(mock.sources).toHaveLength(1);
      expect(mock.sources[0]!.stopped).toBe(false);
      sm.playEva('victory', { priority: true });
      await flush();
      // Current routine line stopped; a new source (victory) started right away.
      expect(mock.sources[0]!.stopped).toBe(true);
      expect(mock.sources).toHaveLength(2);
      expect(mock.sources[1]!.started).toBe(true);
    } finally {
      mock.restore();
    }
  });

  it('the routine cap still applies to non-priority lines (priority tier does not lift it)', async () => {
    const mock = installAudioMock();
    try {
      const loads = recordLoads();
      const sm = new SoundManager();
      sm.playEva('a'); // current
      sm.playEva('b');
      sm.playEva('c');
      sm.playEva('d'); // queue at cap (3): b,c,d
      sm.playEva('e'); // routine, full: dropped
      for (let i = 0; i < 8; i++) {
        await flush();
        mock.sources[mock.sources.length - 1]?.end();
      }
      await flush();
      expect(loads).toEqual(['a', 'b', 'c', 'd']); // 'e' never spoke
    } finally {
      mock.restore();
    }
  });

  it('a priority line already playing is skipped (dedupe still applies to priority)', async () => {
    const mock = installAudioMock();
    try {
      const sm = new SoundManager();
      sm.playEva('victory', { priority: true });
      await flush();
      expect(mock.sources).toHaveLength(1);
      sm.playEva('victory', { priority: true }); // dup of the playing line: skipped
      await flush();
      expect(mock.sources).toHaveLength(1);
    } finally {
      mock.restore();
    }
  });
});

// ---------------------------------------------------------------------------
// CD-parity cycle-6 P2: clearEva() empties the queue + stops the current line, so
// EVA lines never carry across a hard match reset (SoundBridge.reset -> clearEva).
// ---------------------------------------------------------------------------
describe('CD-parity cycle-6 P2: clearEva (mocked AudioContext)', () => {
  /** Wrap the mock fetch to record the sound NAME of every load, in order. */
  function recordLoads(): string[] {
    const g = globalThis as Record<string, unknown>;
    const names: string[] = [];
    const inner = g['fetch'] as (url: string) => Promise<unknown>;
    g['fetch'] = (url: string): Promise<unknown> => {
      names.push(decodeURIComponent(String(url).split('/').pop() ?? ''));
      return inner(url);
    };
    return names;
  }

  it('clears the queue + stops current; a subsequent line plays alone', async () => {
    const mock = installAudioMock();
    try {
      const loads = recordLoads();
      const sm = new SoundManager();
      sm.playEva('a'); // current
      sm.playEva('b');
      sm.playEva('c'); // queue: b,c
      await flush();
      sm.clearEva();
      expect(mock.sources[0]!.stopped).toBe(true); // current line stopped
      sm.playEva('x');
      // Drain to be sure nothing stale (b/c) plays.
      for (let i = 0; i < 6; i++) {
        await flush();
        mock.sources[mock.sources.length - 1]?.end();
      }
      await flush();
      expect(loads).toEqual(['a', 'x']); // only a (stopped) and x; b,c never spoke
    } finally {
      mock.restore();
    }
  });

  it('is a safe no-op headless', () => {
    const sm = new SoundManager();
    expect(() => sm.clearEva()).not.toThrow();
  });
});
