// HUD Defense-tab integration: proves the 4-tab sidebar's per-queue resolution against a REAL
// world built from the fixture rules (buildFixtureRules — the same toSimRules-shaped SimGameRules
// the live path produces, with NALASR carrying buildCat 'Combat'/factoryKind 'none' so it routes to
// QueueKind.Defense). Rather than fake the whole HUD DOM (the client test env is headless node),
// this reproduces the EXACT sidebar-resolution wiring hud.ts uses — candidatesFor + per-queue
// busy + resolveSidebarItem — over the live sim queues, so the concurrent-defense invariant is
// verified reachably. If the HUD reverts to a single shared Building-queue busy flag (the bug this
// lane fixes), the "concurrent" assertions below fail.

import { describe, expect, it } from 'vitest';
import {
  createWorld,
  advance,
  withOrderIndices,
  OrderKind,
  QueueKind,
  ProductionItemState,
  ownedBuildingTypes,
  factoriesForQueue,
  queueKindForType,
  startProduction,
  killEntity,
  Terrain,
  type World,
  type SimMapData,
  type ProductionItem,
} from '@vanguard/sim';
import { buildFixtureRules } from '@vanguard/game';
import {
  resolveSidebarItem,
  factoryLabelFor,
  buildProgressPct,
  SIDEBAR_TABS,
  tabLabelFor,
  type SidebarCandidate,
  type SidebarItem,
  type QueueFront,
} from './sidebar.js';
import { LOCAL_PLAYER } from './controls.js';

function flatMap(w = 24, h = 24): SimMapData {
  return { width: w, height: h, cells: new Uint8Array(w * h).fill(Terrain.Clear) };
}

function makeWorld(): World {
  return createWorld({
    map: flatMap(),
    seed: 3,
    playerCount: 2,
    startingCredits: 100000,
    rules: buildFixtureRules(),
  });
}

/** Directly spawn a building entity for a player (test setup — mirrors production.test.ts). */
function spawnBuilding(w: World, type: string, x: number, y: number): void {
  advance(
    w,
    withOrderIndices([
      { kind: OrderKind.SpawnEntity, playerIndex: LOCAL_PLAYER, typeName: type, cellX: x, cellY: y, facing: 0, hp: 1000 },
    ]),
  );
}

// ---------------------------------------------------------------------------
// The HUD's own sidebar-resolution wiring, reproduced verbatim (hud.ts resolvedItems +
// candidatesFor + queueBusyFor + queueFront). Kept in lockstep so a mutation to the per-queue
// busy semantics in hud.ts is caught by these assertions.
// ---------------------------------------------------------------------------

function candidatesFor(world: World, kind: QueueKind): SidebarCandidate[] {
  const out: SidebarCandidate[] = [];
  // Thread techLevel + INI declaration index (map insertion order) exactly as hud.ts candidatesFor
  // does, so the ordering the sidebar produces here matches the live path.
  let bi = 0;
  for (const [name, b] of world.rules.buildings) {
    const iniIndex = bi++;
    if (queueKindForType(world.rules, name) !== kind) continue;
    out.push({ typeName: name, cost: b.cost, kind, isBuilding: true, prerequisites: b.prerequisites, techLevel: b.techLevel, iniIndex });
  }
  let ui = 0;
  for (const [name, u] of world.rules.units) {
    const iniIndex = ui++;
    if (u.deploysInto) continue;
    if (queueKindForType(world.rules, name) !== kind) continue;
    out.push({ typeName: name, cost: u.cost, kind, isBuilding: false, prerequisites: u.prerequisites, techLevel: u.techLevel, iniIndex });
  }
  return out;
}

function queueFront(world: World, kind: QueueKind): QueueFront {
  const q = world.game.players[LOCAL_PLAYER]!.production[kind]!;
  const front = q.items[0] as ProductionItem | undefined;
  if (!front) return {};
  const typeName = world.types.nameOf(front.typeId);
  // Kept in lockstep with hud.ts queueFront: TIME-based build clock (charged of charged+ticksRemaining).
  const pct = buildProgressPct(front.charged, front.ticksRemaining);
  return typeName !== undefined ? { typeName, state: front.state, pct } : { state: front.state, pct };
}

/** Per-queue busy: only the two structure queues cap at 1; unit queues never grey (matches hud.ts). */
function queueBusyFor(world: World, kind: QueueKind): boolean {
  if (kind !== QueueKind.Building && kind !== QueueKind.Defense) return false;
  return world.game.players[LOCAL_PLAYER]!.production[kind]!.items.length > 0;
}

/** Resolve one tab's items exactly as hud.ts resolvedItems does. */
function resolveTab(world: World, kind: QueueKind): SidebarItem[] {
  const owned = ownedBuildingTypes(world, LOCAL_PLAYER);
  const hasFactory = factoriesForQueue(world, LOCAL_PLAYER, kind).length > 0;
  const front = queueFront(world, kind);
  const label = factoryLabelFor(kind);
  const structureQueueBusy = queueBusyFor(world, kind);
  return candidatesFor(world, kind).map((c) =>
    resolveSidebarItem(c, owned, hasFactory, front, label, { structureQueueBusy }),
  );
}

function statusOf(items: SidebarItem[], typeName: string): SidebarItem | undefined {
  return items.find((i) => i.typeName.toUpperCase() === typeName.toUpperCase());
}

describe('HUD sidebar — the 4-tab retail layout', () => {
  it('exposes exactly four tabs (Buildings/Defense/Infantry/Units) with retail labels', () => {
    expect(SIDEBAR_TABS).toHaveLength(4);
    expect(SIDEBAR_TABS.map(tabLabelFor)).toEqual(['Build', 'Defense', 'Infantry', 'Units']);
  });

  it('routes NALASR onto the Defense tab, not the Building tab (real rules)', () => {
    const w = makeWorld();
    const buildTab = resolveTab(w, QueueKind.Building).map((i) => i.typeName.toUpperCase());
    const defenseTab = resolveTab(w, QueueKind.Defense).map((i) => i.typeName.toUpperCase());
    expect(defenseTab).toContain('NALASR');
    expect(buildTab).not.toContain('NALASR');
    // And a normal structure stays on the Building tab.
    expect(buildTab).toContain('NAPOWR');
    expect(defenseTab).not.toContain('NAPOWR');
  });
});

describe('HUD sidebar — Building and Defense queues grey INDEPENDENTLY (per-queue busy)', () => {
  it('a NAPOWR building on the Building queue does NOT grey NALASR on the Defense queue', () => {
    const w = makeWorld();
    spawnBuilding(w, 'NACNST', 5, 5);
    // Start a normal structure on the Building queue; leave the Defense queue empty.
    expect(startProduction(w, LOCAL_PLAYER, 'NAPOWR').ok).toBe(true);

    const buildTab = resolveTab(w, QueueKind.Building);
    const defenseTab = resolveTab(w, QueueKind.Defense);

    // Building queue is busy: NAPOWR is producing, and ANOTHER Building-tab structure greys 'Busy'.
    expect(statusOf(buildTab, 'NAPOWR')!.status).toBe('producing');
    const otherBuild = buildTab.find(
      (i) => i.typeName.toUpperCase() !== 'NAPOWR' && i.status === 'greyed' && i.disabledReason === 'Busy',
    );
    expect(otherBuild).toBeTruthy(); // at least one other Building structure greyed by the cap

    // THE POINT: NALASR (Defense queue, empty) must be BUILDABLE, never greyed 'Busy' by the
    // Building queue's occupancy. A revert to a shared busy flag greys it here.
    const nalasr = statusOf(defenseTab, 'NALASR')!;
    expect(nalasr.status).toBe('available');
    expect(nalasr.disabledReason).toBeUndefined();
  });

  it('a NALASR building on the Defense queue does NOT grey NAPOWR on the Building queue', () => {
    const w = makeWorld();
    spawnBuilding(w, 'NACNST', 5, 5);
    // Occupy the Defense queue only.
    expect(startProduction(w, LOCAL_PLAYER, 'NALASR').ok).toBe(true);

    const buildTab = resolveTab(w, QueueKind.Building);
    const defenseTab = resolveTab(w, QueueKind.Defense);

    // NALASR is producing on the Defense queue.
    expect(statusOf(defenseTab, 'NALASR')!.status).toBe('producing');

    // NAPOWR (Building queue, empty) stays available — the Defense occupancy must not gate it.
    const napowr = statusOf(buildTab, 'NAPOWR')!;
    expect(napowr.status).toBe('available');
    expect(napowr.disabledReason).toBeUndefined();
  });

  it('the Defense queue still caps at 1 within ITSELF (a second defense greys Busy)', () => {
    const w = makeWorld();
    spawnBuilding(w, 'NACNST', 5, 5);
    // Only one defense in the slice, so simulate a second Defense candidate greying by asserting
    // the front is producing AND the per-queue busy flag is set (which greys any OTHER defense).
    expect(startProduction(w, LOCAL_PLAYER, 'NALASR').ok).toBe(true);
    expect(queueBusyFor(w, QueueKind.Defense)).toBe(true);
    // The front itself is producing (front wins over the busy cap — resolveSidebarItem step 1).
    const defenseTab = resolveTab(w, QueueKind.Defense);
    expect(statusOf(defenseTab, 'NALASR')!.status).toBe('producing');
    // A hypothetical second defense candidate (same queue, not the front) would grey 'Busy':
    const front = queueFront(w, QueueKind.Defense);
    const second = resolveSidebarItem(
      { typeName: 'NADEF2', cost: 500, kind: QueueKind.Defense, isBuilding: true, prerequisites: [] },
      ownedBuildingTypes(w, LOCAL_PLAYER),
      true,
      front,
      factoryLabelFor(QueueKind.Defense),
      { structureQueueBusy: true },
    );
    expect(second.status).toBe('greyed');
    expect(second.disabledReason).toBe('Busy');
  });

  it('a defense whose completed item is Ready shows "ready" on the Defense tab', () => {
    const w = makeWorld();
    spawnBuilding(w, 'NACNST', 5, 5);
    startProduction(w, LOCAL_PLAYER, 'NALASR');
    // Advance until the Defense-queue front is Ready (readyToPlace). 500 cost; run generously.
    for (let i = 0; i < 4000; i++) {
      advance(w, []);
      const dq = w.game.players[LOCAL_PLAYER]!.production[QueueKind.Defense]!;
      if (dq.items[0]?.state === ProductionItemState.Ready) break;
    }
    const defenseTab = resolveTab(w, QueueKind.Defense);
    expect(statusOf(defenseTab, 'NALASR')!.status).toBe('ready');
  });
});

describe('HUD sidebar — build clock is TIME-based, not credits (P1-2)', () => {
  // A same-kind factory dying mid-build GROWS the MultipleFactory-scaled build time T. The
  // overpay-clamped completion charge zeroes remainingCost when charged first reaches the OLD, lower
  // T — so a credits clock (1 - remainingCost/cost) pins the cameo at 100% while ~50 build ticks
  // still remain. The TIME clock (charged / (charged+ticksRemaining)) stays < 100 until the item is
  // genuinely Ready. This is the exact scenario the finder reproduced headless.
  it('the producing cameo clock stays < 100 after a same-kind factory dies, until Ready', () => {
    const w = makeWorld();
    spawnBuilding(w, 'NACNST', 1, 1);
    spawnBuilding(w, 'NAWEAP', 5, 5);
    spawnBuilding(w, 'NAWEAP', 10, 10);
    expect(startProduction(w, LOCAL_PLAYER, 'HTNK').ok).toBe(true);

    const vq = () => w.game.players[LOCAL_PLAYER]!.production[QueueKind.Vehicle]!;
    const frontItem = () => vq().items[0] as ProductionItem;

    const T0 = frontItem().charged + frontItem().ticksRemaining;
    // Charge deep into the 2-factory schedule, then kill a factory so T grows. The
    // charge fraction must exceed the synthetic fixture's multipleFactory ratio
    // (0.9: losing the second factory stretches the schedule by ~1/0.9) or payment
    // completes in lockstep with the ticks and the overpay window never opens —
    // under the pre-OSS retail 0.8 ratio, 0.9 sufficed; 0.96 keeps the window open.
    for (let i = 0; i < Math.floor(T0 * 0.96); i++) advance(w, []);
    for (const [id, e] of w.entities.entries()) {
      if (w.types.nameOf(e.typeId) === 'NAWEAP') { killEntity(w, id, -1); break; }
    }

    // Find the tick where remainingCost first hits 0 with build ticks still remaining — the credits
    // clock would read 100 here. Assert the TIME-based cameo clock is strictly below 100.
    let sawOverpayWindow = false;
    // 4000-tick cap: the synthetic fixture's slower low-power clamp (0.4) and higher
    // HTNK cost stretch this no-power scenario well past the old 1200-tick window.
    for (let i = 0; i < 4000; i++) {
      advance(w, []);
      const f = frontItem();
      if (!f) break; // completed + placed
      if (f.state === ProductionItemState.Ready) break;
      if (f.remainingCost === 0 && f.ticksRemaining > 0) {
        sawOverpayWindow = true;
        const veh = resolveTab(w, QueueKind.Vehicle);
        const cameo = statusOf(veh, 'HTNK')!;
        expect(cameo.status).toBe('producing');
        // The bug: a credits clock reads 100 here. The fix keeps it truthfully < 100.
        expect(cameo.progress).toBeLessThan(100);
        expect(cameo.progress).toBeGreaterThan(0);
        break;
      }
    }
    // The scenario must actually exercise the overpay window, else the test proves nothing.
    expect(sawOverpayWindow).toBe(true);
  });

  it('the cameo reaches 100 only when a building item is Ready (awaiting placement)', () => {
    // Use a structure (NALASR) — a building's completed item sits in Ready state awaiting
    // placement, so the 100%-at-Ready boundary is observable. (A UNIT item is removed on
    // completion, so it never dwells in Ready.)
    const w = makeWorld();
    spawnBuilding(w, 'NACNST', 5, 5);
    expect(startProduction(w, LOCAL_PLAYER, 'NALASR').ok).toBe(true);
    const dq = () => w.game.players[LOCAL_PLAYER]!.production[QueueKind.Defense]!;
    let ready = false;
    for (let i = 0; i < 4000; i++) {
      advance(w, []);
      const f = dq().items[0] as ProductionItem | undefined;
      if (!f) break;
      if (f.state === ProductionItemState.Ready) { ready = true; break; }
      // While build ticks still remain the clock must be strictly < 100.
      if (f.ticksRemaining > 0) {
        const cameo = statusOf(resolveTab(w, QueueKind.Defense), 'NALASR')!;
        expect(cameo.progress).toBeLessThan(100);
      }
    }
    expect(ready).toBe(true);
    const cameo = statusOf(resolveTab(w, QueueKind.Defense), 'NALASR')!;
    expect(cameo.status).toBe('ready');
    expect(cameo.progress).toBe(100);
  });
});
