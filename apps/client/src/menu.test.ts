// MainMenu pre-fill/START contract, headless over a minimal DOM stub.
//
// LOCK (r5 cycle-4 P2): a deep link / ESC-to-menu URL carrying a FREE map stem must
// pre-select that exact map and START must boot it. searchToConfig's default retail
// allow-list clamps free stems to 'Dustbowl', which the constructor then snaps to the
// free DEFAULT — so plains/straits silently became provinggrounds. The menu now decodes
// the map against retail ∪ advertised free stems; these tests pin the user-observable
// outcome (the START URL), so they go RED if either the threading in menu.ts or the
// allow-list parameter in menuParams.ts regresses.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { MainMenu } from './menu.js';
import { MENU_MAPS } from './menuParams.js';

const FREE_MAPS = ['provinggrounds', 'plains', 'straits'];
const FREE_DEFAULT = 'provinggrounds';
const assetInfoBoth = { installAvailable: true, freeMaps: FREE_MAPS, freeDefault: FREE_DEFAULT };
const assetInfoNoInstall = { installAvailable: false, freeMaps: FREE_MAPS, freeDefault: FREE_DEFAULT };

// ---- minimal DOM stub (only the surface MainMenu touches) ----------------------------
type StubEl = Record<string, unknown> & { children: StubEl[] };
function makeEl(tag: string): StubEl {
  const el: StubEl = {
    tagName: tag,
    children: [],
    dataset: {},
    style: {},
    classList: { add: () => {}, remove: () => {}, toggle: () => {} },
  };
  el['append'] = (...k: StubEl[]) => el.children.push(...k);
  el['appendChild'] = (k: StubEl) => {
    el.children.push(k);
    return k;
  };
  el['addEventListener'] = () => {};
  el['remove'] = () => {};
  el['getContext'] = () => null; // renderThumb bails before fetching
  return el;
}

const savedGlobals: Record<string, unknown> = {};
function installDom(search: string): void {
  const g = globalThis as Record<string, unknown>;
  savedGlobals['document'] = g['document'];
  savedGlobals['location'] = g['location'];
  g['document'] = { createElement: (t: string) => makeEl(t) };
  g['location'] = { search };
}
function restoreDom(): void {
  const g = globalThis as Record<string, unknown>;
  g['document'] = savedGlobals['document'];
  g['location'] = savedGlobals['location'];
}

/** Construct the menu against `search` and return the URL its START button emits. */
function startUrlFor(search: string, assetInfo: typeof assetInfoBoth): URLSearchParams {
  installDom(search);
  const searches: string[] = [];
  const menu = new MainMenu(
    makeEl('div') as unknown as HTMLElement,
    (s) => searches.push(s),
    [...MENU_MAPS],
    assetInfo,
  );
  (menu as unknown as { start: () => void }).start();
  expect(searches).toHaveLength(1);
  return new URLSearchParams(searches[0]);
}

describe('menu pre-fill honours the map in the URL across BOTH asset modes', () => {
  beforeEach(() => installDom(''));
  afterEach(restoreDom);

  it('free stem survives ESC-to-menu round trip (straits stays straits)', () => {
    const p = startUrlFor('?menu=1&map=straits&assets=free&seed=5', assetInfoBoth);
    expect(p.get('map')).toBe('straits');
    expect(p.get('assets')).toBe('free');
  });

  it('free stem survives with no install mounted (plains stays plains)', () => {
    const p = startUrlFor('?menu=1&map=plains&assets=free&seed=5', assetInfoNoInstall);
    expect(p.get('map')).toBe('plains');
    expect(p.get('assets')).toBe('free');
  });

  it('retail control: Arena stays Arena', () => {
    const p = startUrlFor('?menu=1&map=Arena&seed=5', assetInfoBoth);
    expect(p.get('map')).toBe('Arena');
    expect(p.get('assets')).toBeNull();
  });

  it('unknown stems still clamp to the mode default (never boot an unservable map)', () => {
    const p = startUrlFor('?menu=1&map=NotAMap&assets=free&seed=5', assetInfoBoth);
    expect(p.get('map')).toBe(FREE_DEFAULT);
  });
});
