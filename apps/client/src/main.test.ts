import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as path from 'node:path';
import { readBotConfig, installLoopTeardown } from './main.js';
import { MAX_SEED } from './menuParams.js';

// ---------------------------------------------------------------------------
// cycle-12 FIX 3: readBotConfig must run the deep-link seed through clampSeed, the
// SAME clamp menuParams applies on the encode side — so a hand-written deep link and
// a menu START navigation are indistinguishable (menuParams' documented contract).
// Pre-fix readBotConfig kept the raw parseInt result, so a huge seed booted a match
// the menu could never produce (and a negative seed passed through unclamped).
// The MISSING/non-numeric seed still defaults to 1 (the historical bot-rng default),
// which is NOT clampSeed(NaN)===0 — the default is applied only when parseInt is NaN.
// ---------------------------------------------------------------------------
describe('cycle-12 FIX 3: readBotConfig clamps the deep-link seed', () => {
  const cfg = (search: string) => readBotConfig(new URLSearchParams(search));

  it('huge seed (>= 2^31) clamps to MAX_SEED', () => {
    expect(cfg('seed=5000000000').seed).toBe(MAX_SEED);
    expect(MAX_SEED).toBe(2147483647);
  });

  it('negative seed floors to 0', () => {
    expect(cfg('seed=-1').seed).toBe(0);
  });

  it('missing seed defaults to 1 (NOT clampSeed(NaN)===0)', () => {
    expect(cfg('bot=1').seed).toBe(1);
  });

  it('non-numeric seed defaults to 1', () => {
    expect(cfg('seed=abc').seed).toBe(1);
  });

  it('an in-range seed is unchanged', () => {
    expect(cfg('seed=42').seed).toBe(42);
    expect(cfg('seed=0').seed).toBe(0);
    expect(cfg(`seed=${MAX_SEED}`).seed).toBe(MAX_SEED);
  });

  // MUTATION GUARD: if clampSeed is dropped from readBotConfig, the huge seed would parse to
  // 5000000000 (not MAX_SEED) and this assertion catches it. Distinguishes clamp from raw parse.
  it('MUTATION GUARD: huge seed does not pass through raw', () => {
    expect(cfg('seed=5000000000').seed).not.toBe(5000000000);
  });
});

// ---------------------------------------------------------------------------
// cycle-28 P1: WebGL context loss must surface a player-visible banner (three.js
// silently no-ops rendering on a lost context: frozen viewport, live minimap/sim,
// no message). Driven through hand-rolled canvas/document fakes — no jsdom needed.
// ---------------------------------------------------------------------------
import { installContextLossBanner } from './main.js';

describe('cycle-28: installContextLossBanner', () => {
  function fakes() {
    const listeners = new Map<string, Array<() => void>>();
    const canvas = {
      addEventListener(type: string, fn: () => void) {
        const arr = listeners.get(type) ?? [];
        arr.push(fn);
        listeners.set(type, arr);
      },
    } as unknown as HTMLCanvasElement;
    const appended: Array<Record<string, unknown>> = [];
    const doc = {
      createElement: () => ({ id: '', textContent: '', style: { cssText: '', display: '' } }),
      body: { appendChild: (el: Record<string, unknown>) => appended.push(el) },
    } as unknown as Document;
    const fire = (type: string) => (listeners.get(type) ?? []).forEach((fn) => fn());
    return { canvas, doc, appended, fire };
  }

  it('shows a reload-guidance banner on webglcontextlost and hides it on restore', () => {
    const { canvas, doc, appended, fire } = fakes();
    installContextLossBanner(canvas, doc);
    expect(appended.length).toBe(0); // nothing until a loss actually happens
    fire('webglcontextlost');
    expect(appended.length).toBe(1);
    const banner = appended[0] as { textContent: string; style: { display: string } };
    expect(banner.textContent).toMatch(/[Gg]raphics device lost/);
    expect(banner.textContent).toMatch(/reload/);
    expect(banner.style.display).toBe('block');
    fire('webglcontextrestored');
    expect(banner.style.display).toBe('none');
    // A second loss reuses the same element — no banner stacking.
    fire('webglcontextlost');
    expect(appended.length).toBe(1);
    expect(banner.style.display).toBe('block');
  });
});

// ---------------------------------------------------------------------------
// Round-4 c1: loop/worker lifecycle teardown. pagehide must stop the loop
// (terminate the heartbeat worker); a bfcache-restored page (pageshow with
// persisted=true) must hard-reload instead of thawing a frozen worker over a
// stale world next to the restored document ("two loops on one page").
// ---------------------------------------------------------------------------

describe('installLoopTeardown (round-4 c1: no frozen worker survives navigation)', () => {
  function fakeWin(): {
    win: Parameters<typeof installLoopTeardown>[1];
    fire: (type: string, e?: { persisted?: boolean }) => void;
    reloads: () => number;
  } {
    const listeners = new Map<string, ((e: { persisted?: boolean }) => void)[]>();
    let reloadCount = 0;
    const win = {
      addEventListener(type: string, fn: (e: { persisted?: boolean }) => void): void {
        listeners.set(type, [...(listeners.get(type) ?? []), fn]);
      },
      location: { reload: () => { reloadCount++; } },
    };
    return {
      win,
      fire: (type, e = {}) => (listeners.get(type) ?? []).forEach((f) => f(e)),
      reloads: () => reloadCount,
    };
  }

  it('pagehide stops the loop exactly once per event', () => {
    let stops = 0;
    const { win, fire } = fakeWin();
    installLoopTeardown({ stop: () => { stops++; } }, win);
    expect(stops).toBe(0); // installing must not stop a running loop
    fire('pagehide');
    expect(stops).toBe(1);
  });

  it('a bfcache RESTORE (pageshow persisted) hard-reloads into a clean boot', () => {
    const { win, fire, reloads } = fakeWin();
    installLoopTeardown({ stop: () => {} }, win);
    fire('pageshow', { persisted: false }); // normal first show: no reload loop!
    expect(reloads()).toBe(0);
    fire('pageshow', { persisted: true }); // thawed from bfcache: must reload
    expect(reloads()).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Round-4 c1 P1: the tick-cadence event-fold WIRING. The fix only works if the
// loop's onTick actually drives every stateful event consumer — a source-level
// lock (like the CSS/DOM locks) so the wiring cannot be silently dropped.
// ---------------------------------------------------------------------------

describe('loop onTick wiring (round-4 c1: stateful event consumers fold per tick)', () => {
  it('main.ts wires onTick to hud.foldEvents + matchOverlay.fold + input.scanEventLocation', () => {
    const src = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'main.ts'), 'utf8');
    const onTick = /onTick:\s*\(w: World\): void => \{([\s\S]*?)\}/.exec(src);
    expect(onTick, 'startLoop must receive an onTick hook').toBeTruthy();
    expect(onTick![1]).toContain('hud.foldEvents(w)');
    expect(onTick![1]).toContain('matchOverlay.fold(w)');
    expect(onTick![1]).toContain('input.scanEventLocation()');
    // Round-4 c10 P2: the radar-ping/EVA pump is stateful, not cosmetic — must fold per tick.
    expect(onTick![1]).toContain('soundBridge?.pump(');
  });
});
