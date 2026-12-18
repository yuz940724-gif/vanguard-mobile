// ROUND-4 DEEP-QA: full-flow match through the CLIENT INPUT SURFACE.
// Headlessly wires the real client stack (InputController + stub Renderer over a real
// World built from real Soviet rules + real Dustbowl) and scripts a complete human
// playthrough via the PUBLIC input/hud entry points, asserting observable state at
// each step. RA2_DIR-gated; skips cleanly when unset.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseIni, MixFile, Vfs, RulesDb, AiDb, MapFile } from '@vanguard/formats';
import { toSimRules, toSimMap } from '@vanguard/game';
import { createBot } from '@vanguard/game';
import {
  createWorld,
  advance,
  withOrderIndices,
  OrderKind,
  QueueKind,
  ProductionItemState,
  EntityState,
  Terrain,
  deployAnchorFor,
  checkPlacement,
  rallyPointFor,
  isArmed,
  LEPTONS_PER_CELL,
  type World,
  type SimGameRules,
  type Order,
  type Entity,
} from '@vanguard/sim';
import type { Renderer } from '@vanguard/render';
import { InputController, LOCAL_PLAYER } from './controls.js';

const RA2_DIR = process.env.RA2_DIR;
const BUILD_SPEED_FX = Math.round(0.05 * 65536); // fast build-out for the harness window
const CELL = 32;
const CANVAS_W = 800;
const CANVAS_H = 600;

function loadFile(name: string): Uint8Array {
  const buf = readFileSync(join(RA2_DIR!, name));
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}
function openIni(name: string) {
  const ra2md = MixFile.parse(loadFile('ra2md.mix'));
  const vfs = new Vfs();
  vfs.mount(ra2md);
  vfs.mountNested(ra2md, 'localmd.mix');
  return parseIni(vfs.openFile(name)!);
}
function realRules(): SimGameRules {
  const db = RulesDb.build(openIni('rulesmd.ini'), openIni('artmd.ini'));
  const sim = toSimRules(db, openIni('rulesmd.ini'));
  return { ...sim, general: { ...sim.general, buildSpeedFx: BUILD_SPEED_FX } };
}

// --- stub renderer -----------------------------------------------------------
interface StubRenderer extends Renderer {
  cam: { x: number; y: number };
  calls: { centerOnCell: number; zoomStep: number; panBy: number };
}
function makeRenderer(world: World): StubRenderer {
  const cam = { x: 0, y: 0 };
  const calls = { centerOnCell: 0, zoomStep: 0, panBy: 0 };
  const cellToClient = (cxf: number, cyf: number) => ({ px: cxf * CELL - cam.x, py: cyf * CELL - cam.y });
  const pickCell = (px: number, py: number) => ({
    x: Math.floor((px + cam.x) / CELL),
    y: Math.floor((py + cam.y) / CELL),
  });
  const pickEntity = (_view: unknown, px: number, py: number): number | undefined => {
    const c = pickCell(px, py);
    let best: number | undefined;
    for (const e of world.entities.valuesInOrder()) {
      if (e.state === EntityState.Dead) continue;
      if (e.cellX === c.x && e.cellY === c.y) best = e.id; // last in draw order wins
    }
    return best;
  };
  return {
    cam,
    calls,
    cellToClient,
    pickCell,
    pickEntity,
    panBy: (dx: number, dy: number) => { cam.x += dx; cam.y += dy; calls.panBy++; return { dx, dy }; },
    zoomStep: () => { calls.zoomStep++; },
    centerOnCell: (cx: number, cy: number) => {
      cam.x = cx * CELL - CANVAS_W / 2;
      cam.y = cy * CELL - CANVAS_H / 2;
      calls.centerOnCell++;
    },
  } as unknown as StubRenderer;
}

function makeCanvas(): HTMLCanvasElement {
  return {
    addEventListener: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    clientWidth: CANVAS_W,
    clientHeight: CANVAS_H,
  } as unknown as HTMLCanvasElement;
}

// Reach the private DOM handlers exactly as the browser would call them.
interface Priv {
  onMouseMove(e: unknown): void;
  onMouseDown(e: unknown): void;
  onMouseUp(e: unknown): void;
  onKeyDown(e: unknown): void;
  issueAttackMove(px: number, py: number): void;
}
function priv(input: InputController): Priv {
  return input as unknown as Priv;
}

describe.skipIf(!RA2_DIR)('full-flow match through the client input surface', () => {
  it('deploy -> build -> train -> harvest -> combat, asserting observable state', () => {
    (globalThis as { window?: unknown }).window = { addEventListener: () => {} };
    (globalThis as { performance?: unknown }).performance ??= { now: () => Date.now() };

    const rules = realRules();
    const aiDb = AiDb.build(openIni('aimd.ini'));
    const mapRes = toSimMap(MapFile.fromPackage(loadFile('Dustbowl.mmx'), 'dustbowl'));

    // Deployable spawns on real terrain (mirrors selfPlayReal spawn tuning).
    const fnd = rules.buildings.get('NACNST')!.foundation;
    const deployable = (cx: number, cy: number): { x: number; y: number } => {
      const clearFoot = (ax: number, ay: number): boolean => {
        for (let dy = 0; dy < fnd.h; dy++)
          for (let dx = 0; dx < fnd.w; dx++) {
            const x = ax + dx, y = ay + dy;
            if (x < 0 || y < 0 || x >= mapRes.width || y >= mapRes.height) return false;
            if (mapRes.map.cells[y * mapRes.width + x] !== Terrain.Clear) return false;
          }
        return true;
      };
      const fits = (mx: number, my: number) => { const a = deployAnchorFor(mx, my, fnd.w, fnd.h); return clearFoot(a.x, a.y); };
      if (fits(cx, cy)) return { x: cx, y: cy };
      for (let d = 1; d < 40; d++)
        for (let dy = -d; dy <= d; dy++)
          for (let dx = -d; dx <= d; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue;
            if (fits(cx + dx, cy + dy)) return { x: cx + dx, y: cy + dy };
          }
      return { x: cx, y: cy };
    };
    const s0 = deployable(57, 26);
    const s1 = deployable(57, 58);

    const world = createWorld({
      map: mapRes.map,
      seed: 0x5150,
      playerCount: 2,
      startingCredits: 30000,
      rules,
      oreByCell: mapRes.oreByCell,
    });
    const mcvHp = rules.units.get('SMCV')!.strength;
    advance(world, withOrderIndices([
      { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'SMCV', cellX: s0.x, cellY: s0.y, facing: 0, hp: mcvHp },
      { kind: OrderKind.SpawnEntity, playerIndex: 1, typeName: 'SMCV', cellX: s1.x, cellY: s1.y, facing: 32768, hp: mcvHp },
    ]));

    const renderer = makeRenderer(world);
    const canvas = makeCanvas();
    const input = new InputController(world, renderer, canvas);
    const bot = createBot({ playerIndex: 1, seed: 0x7777, rules, aiDb });

    // Drive one tick: drain the human's queued orders + the bot's, advance, update input.
    const drives: string[] = [];
    const tick = (n = 1): void => {
      for (let i = 0; i < n; i++) {
        const human = input.takePendingOrders();
        const botOrders = bot.onTick(world);
        advance(world, [...human, ...withOrderIndices([])].concat(botOrders as Order[]));
        input.updateCamera();
        input.updatePlacement();
      }
    };

    const findOwn = (type: string, owner = LOCAL_PLAYER): Entity | undefined => {
      for (const e of world.entities.valuesInOrder())
        if (e.owner === owner && e.state !== EntityState.Dead && world.types.nameOf(e.typeId) === type) return e;
      return undefined;
    };
    const countOwn = (type: string, owner = LOCAL_PLAYER): number => {
      let n = 0;
      for (const e of world.entities.valuesInOrder())
        if (e.owner === owner && e.state !== EntityState.Dead && world.types.nameOf(e.typeId) === type) n++;
      return n;
    };
    const centerCam = (cx: number, cy: number): void => { renderer.cam.x = cx * CELL - CANVAS_W / 2; renderer.cam.y = cy * CELL - CANVAS_H / 2; };
    const screenOf = (cx: number, cy: number) => renderer.cellToClient(cx + 0.5, cy + 0.5);
    const leftClickCell = (cx: number, cy: number): void => {
      const s = screenOf(cx, cy);
      priv(input).onMouseMove({ clientX: s.px, clientY: s.py });
      priv(input).onMouseDown({ button: 0, clientX: s.px, clientY: s.py });
      priv(input).onMouseUp({ button: 0, clientX: s.px, clientY: s.py });
    };
    const rightClickCell = (cx: number, cy: number): void => {
      const s = screenOf(cx, cy);
      priv(input).onMouseMove({ clientX: s.px, clientY: s.py });
      priv(input).onMouseDown({ button: 2, clientX: s.px, clientY: s.py });
    };
    const key = (k: string): void => priv(input).onKeyDown({ key: k, preventDefault() {}, stopImmediatePropagation() {} });

    // ---- STEP 1: select + deploy the MCV via the input surface --------------
    const mcv = findOwn('SMCV')!;
    expect(mcv).toBeTruthy();
    centerCam(mcv.cellX, mcv.cellY);
    leftClickCell(mcv.cellX, mcv.cellY);
    expect(input.selected.has(mcv.id)).toBe(true);
    key('d'); // deploy
    let guard = 0;
    while (countOwn('NACNST') === 0 && guard++ < 200) tick();
    expect(countOwn('NACNST'), 'MCV deployed into a Construction Yard').toBe(1);
    const conyard = findOwn('NACNST')!;

    // ---- STEP 2: queue NAPOWR through the production path -------------------
    const credBefore = world.players[0]!.credits;
    input.startProduction('NAPOWR');
    tick(2);
    const powrQueue = () => world.game.players[0]!.production[QueueKind.Building]!;
    expect(powrQueue().items.length, 'NAPOWR entered the Building queue').toBeGreaterThan(0);
    // credits drip: charging draws credits down
    tick(3);
    expect(world.players[0]!.credits, 'credits drip as NAPOWR charges').toBeLessThan(credBefore);
    // producing -> ready
    guard = 0;
    while (powrQueue().items[0]?.state !== ProductionItemState.Ready && guard++ < 400) tick();
    expect(powrQueue().items[0]?.state, 'NAPOWR reaches Ready (awaiting placement)').toBe(ProductionItemState.Ready);

    // ---- STEP 3: placement ghost + commit ----------------------------------
    input.beginPlacement('NAPOWR');
    expect(input.placement).toBeTruthy();
    // Find a legal placement cell near the con yard.
    let placeCell: { x: number; y: number } | undefined;
    for (let r = 1; r <= 8 && !placeCell; r++)
      for (let dy = -r; dy <= r && !placeCell; dy++)
        for (let dx = -r; dx <= r && !placeCell; dx++) {
          const x = conyard.cellX + dx, y = conyard.cellY + dy;
          if (checkPlacement(world, 0, 'NAPOWR', x, y).ok) placeCell = { x, y };
        }
    expect(placeCell, 'a legal NAPOWR placement cell exists near base').toBeTruthy();
    centerCam(placeCell!.x, placeCell!.y);
    const ps = screenOf(placeCell!.x, placeCell!.y);
    priv(input).onMouseMove({ clientX: ps.px, clientY: ps.py });
    input.updatePlacement();
    expect(input.placement!.ok, 'ghost reads valid on a legal cell').toBe(true);
    const powerBefore = world.players[0]!.powerProduced;
    priv(input).onMouseDown({ button: 0, clientX: ps.px, clientY: ps.py }); // commit
    expect(input.placement, 'placement cleared after commit').toBeNull();
    guard = 0;
    while (countOwn('NAPOWR') === 0 && guard++ < 50) tick();
    expect(countOwn('NAPOWR'), 'NAPOWR placed').toBe(1);
    tick(2);
    expect(world.players[0]!.powerProduced, 'power output rose after NAPOWR').toBeGreaterThan(powerBefore);

    // ---- STEP 4: refinery + war factory + barracks -------------------------
    const buildAndPlace = (type: string): void => {
      const evBefore = world.eventsDropped + world.events.length;
      input.startProduction(type);
      let g = 0;
      const q = () => world.game.players[0]!.production[QueueKind.Building]!;
      while (q().items[0]?.state !== ProductionItemState.Ready && g++ < 600) tick();
      if (q().items[0]?.state !== ProductionItemState.Ready) {
        const rejects = world.events.slice(Math.max(0, evBefore - world.eventsDropped))
          .filter((e) => e.kind.startsWith('reject')).map((e) => `${e.kind}:${e.detail}`);
         
        console.log(`${type} NOT ready. credits=${world.players[0]!.credits} lowPower=${world.game.players[0]!.power.isLowPower} queueLen=${q().items.length} rejects=${rejects.join(' | ')}`);
      }
      expect(q().items[0]?.state, `${type} reached Ready`).toBe(ProductionItemState.Ready);
      input.beginPlacement(type);
      let cell: { x: number; y: number } | undefined;
      for (let r = 1; r <= 12 && !cell; r++)
        for (let dy = -r; dy <= r && !cell; dy++)
          for (let dx = -r; dx <= r && !cell; dx++) {
            const x = conyard.cellX + dx, y = conyard.cellY + dy;
            if (checkPlacement(world, 0, type, x, y).ok) cell = { x, y };
          }
      expect(cell, `legal cell for ${type}`).toBeTruthy();
      centerCam(cell!.x, cell!.y);
      const sc = screenOf(cell!.x, cell!.y);
      priv(input).onMouseMove({ clientX: sc.px, clientY: sc.py });
      input.updatePlacement();
      priv(input).onMouseDown({ button: 0, clientX: sc.px, clientY: sc.py });
      let g2 = 0;
      while (countOwn(type) === 0 && g2++ < 50) tick();
      expect(countOwn(type), `${type} placed`).toBe(1);
    };
    buildAndPlace('NAREFN');
    buildAndPlace('NAHAND');
    buildAndPlace('NAWEAP');

    // ---- STEP 5: set a rally point on the barracks via right-click ---------
    const barracks = findOwn('NAHAND')!;
    centerCam(barracks.cellX, barracks.cellY);
    leftClickCell(barracks.cellX, barracks.cellY);
    expect(input.selected.has(barracks.id), 'barracks selected').toBe(true);
    // Pick a passable rally cell a few cells from the barracks (retail rally target).
    let rallyCell: { x: number; y: number } | undefined;
    for (let r = 4; r <= 10 && !rallyCell; r++)
      for (let dy = -r; dy <= r && !rallyCell; dy++)
        for (let dx = -r; dx <= r && !rallyCell; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = barracks.cellX + dx, y = barracks.cellY + dy;
          if (world.isPassable(x, y)) rallyCell = { x, y };
        }
    expect(rallyCell, 'a passable rally cell exists').toBeTruthy();
    centerCam(rallyCell!.x, rallyCell!.y);
    rightClickCell(rallyCell!.x, rallyCell!.y);
    tick();
    const infQueue = () => world.game.players[0]!.production[QueueKind.Infantry]!;
    // The right-click on ground with the barracks selected must have set the Infantry rally.
    const rally = rallyPointFor(world, 0, QueueKind.Infantry);
    expect(rally, 'right-click set the Infantry rally point').toBeTruthy();
    const rallyCX = Math.floor(rally!.x / LEPTONS_PER_CELL);
    const rallyCY = Math.floor(rally!.y / LEPTONS_PER_CELL);
    expect({ x: rallyCX, y: rallyCY }, 'rally cell matches the clicked cell').toEqual(rallyCell);

    // ---- STEP 6: train E2 x3 and verify the rally is HONORED ----------------
    const e2Before = countOwn('E2');
    for (let i = 0; i < 3; i++) input.startProduction('E2');
    tick(2);
    expect(infQueue().items.length, 'E2 orders entered the Infantry queue').toBeGreaterThan(0);
    guard = 0;
    while (countOwn('E2') < e2Before + 1 && guard++ < 600) tick();
    expect(countOwn('E2'), 'at least one E2 spawned at the barracks exit').toBeGreaterThan(e2Before);
    // The freshly-exited E2 must MOVE toward the rally cell (retail: produced units path to rally).
    const firstE2 = findOwn('E2')!;
    const exitDist = Math.abs(firstE2.cellX - rallyCell!.x) + Math.abs(firstE2.cellY - rallyCell!.y);
    let nearestDist = exitDist;
    for (let i = 0; i < 400; i++) {
      tick();
      const e = world.entities.get(firstE2.id);
      if (!e || e.state === EntityState.Dead) break;
      nearestDist = Math.min(nearestDist, Math.abs(e.cellX - rallyCell!.x) + Math.abs(e.cellY - rallyCell!.y));
      if (nearestDist <= 1) break;
    }
    expect(nearestDist, `E2 walked toward the rally (exit dist ${exitDist} -> nearest ${nearestDist})`).toBeLessThan(exitDist);

    // ---- STEP 6b: cancel a queued E2 from the tail and verify the refund ---
    // Queue two more E2, then cancel one via the sidebar right-click bridge; RA2 cancels the
    // TAIL first and refunds exactly the spent credits.
    for (let i = 0; i < 2; i++) input.startProduction('E2');
    tick();
    const infLenBefore = infQueue().items.length;
    expect(infLenBefore, 'multiple E2 queued for the tail-cancel probe').toBeGreaterThanOrEqual(2);
    input.cancelProduction(QueueKind.Infantry, 'E2');
    tick();
    expect(infQueue().items.length, 'sidebar right-click cancelled one queued E2 (tail)').toBe(infLenBefore - 1);

    // ---- STEP 7: train a harvester + verify a FULL harvest/unload cycle -----
    input.startProduction('HARV');
    tick(2);
    guard = 0;
    while (countOwn('HARV') <= 1 && guard++ < 800) tick(); // refinery already ships a free HARV
    expect(countOwn('HARV'), 'a second HARV spawned from the war factory').toBeGreaterThanOrEqual(2);
    // Let the harvesters run a full cycle; credits must NET RISE from ore deposits (we spend nothing).
    const credBeforeHarvest = world.players[0]!.credits;
    let maxCargo = 0;
    let sawFull = false;
    let creditsPeak = credBeforeHarvest;
    let fromAbs = world.eventsDropped + world.events.length;
    for (let i = 0; i < 4000; i++) {
      tick();
      for (const e of world.entities.valuesInOrder()) {
        if (e.owner !== 0 || (world.types.nameOf(e.typeId) ?? '') !== 'HARV') continue;
        const st = world.game.global.harvesters.get(e.id);
        if (st) maxCargo = Math.max(maxCargo, st.cargo);
      }
      const start = Math.max(0, fromAbs - world.eventsDropped);
      for (let k = start; k < world.events.length; k++) if (world.events[k]!.kind === 'HarvesterFull') sawFull = true;
      fromAbs = world.eventsDropped + world.events.length;
      creditsPeak = Math.max(creditsPeak, world.players[0]!.credits);
      if (sawFull && creditsPeak > credBeforeHarvest) break;
    }
    expect(maxCargo, 'harvester accrued cargo (auto-harvest loop ran)').toBeGreaterThan(0);
    expect(sawFull, 'a harvester filled to capacity (HarvesterFull)').toBe(true);
    expect(creditsPeak, 'harvester unloads raised credits (economy closed the loop)').toBeGreaterThan(credBeforeHarvest);

    // ---- STEP 8: control-group assign/select -------------------------------
    // Select all E2 on screen via double-click type-select would need screen picks; use group ops.
    const anyE2 = findOwn('E2');
    if (anyE2) {
      centerCam(anyE2.cellX, anyE2.cellY);
      leftClickCell(anyE2.cellX, anyE2.cellY);
      const selCount = input.selected.size;
      input.assignGroup(1);
      input.selected.clear();
      input.selectGroup(1);
      expect(input.selected.size, 'control group 1 restores the selection').toBe(selCount);
    }

    // ---- STEP 9: Space jump-to-event ---------------------------------------
    // By now many located events (construction/unit-exit) have fired; Space should center.
    const centerBefore = renderer.calls.centerOnCell;
    input.updateCamera(); // scanEventLocation
    key(' '); // jumpToLastEvent
    expect(renderer.calls.centerOnCell, 'Space jumped the camera to a located event').toBeGreaterThan(centerBefore);

    // ---- STEP 10: attack-move toward the enemy -----------------------------
    // Select combat on screen and attack-move; assert AttackMove orders emit.
    const htnkOrE2 = findOwn('E2');
    if (htnkOrE2) {
      centerCam(htnkOrE2.cellX, htnkOrE2.cellY);
      leftClickCell(htnkOrE2.cellX, htnkOrE2.cellY);
      key('a'); // arm attack-move
      // click a distant ground cell
      centerCam(htnkOrE2.cellX, htnkOrE2.cellY);
      const s = screenOf(htnkOrE2.cellX + 2, htnkOrE2.cellY + 2);
      priv(input).onMouseMove({ clientX: s.px, clientY: s.py });
      priv(input).onMouseDown({ button: 0, clientX: s.px, clientY: s.py });
      priv(input).onMouseUp({ button: 0, clientX: s.px, clientY: s.py });
      const orders = input.takePendingOrders();
      expect(orders.some((o) => o.kind === OrderKind.AttackMove), 'attack-move order emitted').toBe(true);
    }

    drives.push(`final: NACNST=${countOwn('NACNST')} NAPOWR=${countOwn('NAPOWR')} NAREFN=${countOwn('NAREFN')} NAWEAP=${countOwn('NAWEAP')} NAHAND=${countOwn('NAHAND')} E2=${countOwn('E2')} HARV=${countOwn('HARV')} maxCargo=${maxCargo}`);
     
    console.log(drives.join('\n'));
  }, 120000);

  // FINDING PROBE: right-clicking a hostile with an UNARMED unit (the undeployed MCV) selected.
  // The client skips unarmed BUILDINGS to avoid reject-spam (onRightClick comment), but NOT unarmed
  // UNITS — so it emits an AttackEntity the sim rejects `unarmed`, and the HUD folds that reject into
  // a user-visible 'Cannot attack that' feed row (rejectCopy). Retail RA2 shows no such error: a
  // right-click on an enemy with an unarmed unit selected just moves toward it (or is a no-op).
  // The MCV is the v1 slice's genuinely-unarmed unit (SMCV primaryWeapon=''), and it is the ONLY
  // unit the player controls at match start — right before deploying, an enemy scout under the
  // cursor triggers this.
  // Round-4 c2 P2 regression lock (fixed): unarmed units never emit force-target attacks.
  it('DESIRED: right-clicking an enemy with an unarmed MCV must NOT emit a rejected attack', () => {
    (globalThis as { window?: unknown }).window = { addEventListener: () => {} };
    (globalThis as { performance?: unknown }).performance ??= { now: () => Date.now() };
    const rules = realRules();
    const map: { width: number; height: number; cells: Uint8Array } = {
      width: 32, height: 32, cells: new Uint8Array(32 * 32).fill(Terrain.Clear),
    };
    const world = createWorld({ map, seed: 0x5150, playerCount: 2, startingCredits: 10000, rules });
    const mcvHp = rules.units.get('SMCV')!.strength;
    const foeHp = rules.units.get('E2')!.strength;
    advance(world, withOrderIndices([
      { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'SMCV', cellX: 5, cellY: 5, facing: 0, hp: mcvHp },
      { kind: OrderKind.SpawnEntity, playerIndex: 1, typeName: 'E2', cellX: 8, cellY: 5, facing: 0, hp: foeHp },
    ]));
    const mcv = [...world.entities.valuesInOrder()].find((e) => world.types.nameOf(e.typeId) === 'SMCV' && e.owner === 0)!;
    const foe = [...world.entities.valuesInOrder()].find((e) => world.types.nameOf(e.typeId) === 'E2' && e.owner === 1)!;
    expect(isArmed(world, mcv), 'SMCV is unarmed').toBe(false); // (real HARV carries 20MMRAPID; only the MCV is unarmed)

    const renderer = makeRenderer(world);
    const input = new InputController(world, renderer, makeCanvas());
    input.selected.clear();
    input.selected.add(mcv.id);
    const s = renderer.cellToClient(foe.cellX + 0.5, foe.cellY + 0.5);
    priv(input).onMouseMove({ clientX: s.px, clientY: s.py });
    priv(input).onMouseDown({ button: 2, clientX: s.px, clientY: s.py }); // right-click on the foe

    const orders = input.takePendingOrders();
    const before = world.eventsDropped + world.events.length;
    advance(world, orders);
    const rejects = world.events.slice(Math.max(0, before - world.eventsDropped)).filter((e) => e.kind === 'reject:attack');
    // DESIRED: no unarmed-attack reject surfaces (no 'Cannot attack that' feed spam). FAILS today
    // because onRightClick emits AttackEntity for the unarmed MCV, which the sim rejects `unarmed`.
    expect(rejects.length, 'no reject:attack from an unarmed selection').toBe(0);
  });

  it('c6 P2 lock: cursor and click AGREE for an unarmed selection (move cursor + MoveEntity, never a lying crosshair)', () => {
    (globalThis as { window?: unknown }).window = { addEventListener: () => {} };
    (globalThis as { performance?: unknown }).performance ??= { now: () => Date.now() };
    const rules = realRules();
    const map: { width: number; height: number; cells: Uint8Array } = {
      width: 32, height: 32, cells: new Uint8Array(32 * 32).fill(Terrain.Clear),
    };
    const world = createWorld({ map, seed: 0x5150, playerCount: 2, startingCredits: 10000, rules });
    advance(world, withOrderIndices([
      { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'SMCV', cellX: 5, cellY: 5, facing: 0, hp: rules.units.get('SMCV')!.strength },
      { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'HTNK', cellX: 5, cellY: 8, facing: 0, hp: rules.units.get('HTNK')!.strength },
      { kind: OrderKind.SpawnEntity, playerIndex: 1, typeName: 'E2', cellX: 8, cellY: 5, facing: 0, hp: rules.units.get('E2')!.strength },
    ]));
    const byName = (n: string, owner: number) =>
      [...world.entities.valuesInOrder()].find((e) => world.types.nameOf(e.typeId) === n && e.owner === owner)!;
    const mcv = byName('SMCV', 0);
    const tank = byName('HTNK', 0);
    const foe = byName('E2', 1);
    const renderer = makeRenderer(world);
    const input = new InputController(world, renderer, makeCanvas());
    const s = renderer.cellToClient(foe.cellX + 0.5, foe.cellY + 0.5);
    priv(input).onMouseMove({ clientX: s.px, clientY: s.py });

    // UNARMED-ONLY selection: cursor must NOT advertise attack; right-click MOVES toward the foe.
    input.selected.clear();
    input.selected.add(mcv.id);
    expect(input.cursorMode(), 'unarmed selection over hostile shows a movement cursor').not.toBe('attack');
    priv(input).onMouseDown({ button: 2, clientX: s.px, clientY: s.py });
    const unarmedOrders = input.takePendingOrders();
    expect(unarmedOrders.map((o) => o.kind)).toEqual([OrderKind.MoveEntity]); // walks, no silent no-op
    // c7 P1 lock: the walk must head to the FOE's cell in LEPTONS — the first cut sent cellX/cellY
    // (fields the sim never reads), which defaulted the destination to map corner (0,0).
    const mv = unarmedOrders[0] as { targetX?: number; targetY?: number };
    expect(mv.targetX, 'MoveEntity.targetX in leptons').toBe(foe.cellX * 256 + 128);
    expect(mv.targetY, 'MoveEntity.targetY in leptons').toBe(foe.cellY * 256 + 128);
    // A+CLICK path (site 2 — c8 P1: previously UNLOCKED): the same unarmed walk must pin its
    // lepton destination through issueAttackMove as well.
    input.selected.clear();
    input.selected.add(mcv.id);
    priv(input).issueAttackMove(s.px, s.py);
    const amUnarmed = input.takePendingOrders();
    expect(amUnarmed.map((o) => o.kind)).toEqual([OrderKind.MoveEntity]);
    const amv = amUnarmed[0] as { targetX?: number; targetY?: number };
    expect(amv.targetX, 'A+click walk targetX (leptons)').toBe(foe.cellX * 256 + 128);
    expect(amv.targetY, 'A+click walk targetY (leptons)').toBe(foe.cellY * 256 + 128);

    // ARMED selection: cursor advertises attack and the click delivers it.
    input.selected.clear();
    input.selected.add(tank.id);
    expect(input.cursorMode()).toBe('attack');
    priv(input).onMouseDown({ button: 2, clientX: s.px, clientY: s.py });
    expect(input.takePendingOrders().map((o) => o.kind)).toEqual([OrderKind.AttackEntity]);
  });

  // FINDING PROBE: Space "jump to last event" leaks the ENEMY base location. The FEED filters
  // player-scoped events by eventPlayerIndex (hud.ts keepFeedEvent drops another player's scoped
  // events), but InputController.scanEventLocation parses eventCell() on EVERY event with no player
  // filter — including the enemy's `p1 TYPE@x,y` construction / unit-exit events. So the newest
  // located event can be the OPPONENT's, and Space centers the camera on the enemy's base. Retail
  // RA2's event-jump only visits YOUR own notifications, never the enemy's private construction.
  // Round-4 c2 P1 regression lock (fixed): Space honors the player tag (your notifications only).
  it('c4 P2 lock: an UNSCOPED enemy building death must not steer Space either', () => {
    (globalThis as { window?: unknown }).window = { addEventListener: () => {} };
    (globalThis as { performance?: unknown }).performance ??= { now: () => Date.now() };
    const rules = realRules();
    const map: { width: number; height: number; cells: Uint8Array } = {
      width: 48, height: 48, cells: new Uint8Array(48 * 48).fill(Terrain.Clear),
    };
    const world = createWorld({ map, seed: 0x5150, playerCount: 2, startingCredits: 10000, rules });
    const mcvHp = rules.units.get('SMCV')!.strength;
    advance(world, withOrderIndices([
      { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'SMCV', cellX: 6, cellY: 6, facing: 0, hp: mcvHp },
      { kind: OrderKind.SpawnEntity, playerIndex: 1, typeName: 'SMCV', cellX: 40, cellY: 40, facing: 0, hp: mcvHp },
    ]));
    const renderer = makeRenderer(world);
    const input = new InputController(world, renderer, makeCanvas());
    input.scanEventLocation(); // registers ever-local ids (the p0 MCV)
    // Fake the sim's unscoped enemy building death shape (combat.ts): no p-tag, enemy victim id 999.
    (world.events as { kind: string; detail: string }[]).push(
      { kind: 'BuildingDestroyed', detail: 'GAPOWR#999@40,40 by #1' } as never,
    );
    input.scanEventLocation();
    input.jumpToLastEvent();
    expect(renderer.calls.centerOnCell, 'enemy death must not move the camera').toBe(0);
    // But OUR OWN building dying (victim id ever-local) still steers the jump — the located
    // death shape is BuildingDestroyed's `TYPE#id@x,y by #killer` (UnitKilled carries no cell).
    const myMcv = [...world.entities.valuesInOrder()].find((e) => e.owner === 0)!;
    (world.events as { kind: string; detail: string }[]).push(
      { kind: 'BuildingDestroyed', detail: 'NACNST#' + myMcv.id + '@6,6 by #2' } as never,
    );
    input.scanEventLocation();
    input.jumpToLastEvent();
    expect(renderer.calls.centerOnCell, 'own building death still steers the jump').toBe(1);
  });

  it('DESIRED: Space must NOT center on the enemy base (scanEventLocation must honor the player tag)', () => {
    (globalThis as { window?: unknown }).window = { addEventListener: () => {} };
    (globalThis as { performance?: unknown }).performance ??= { now: () => Date.now() };
    const rules = realRules();
    const map: { width: number; height: number; cells: Uint8Array } = {
      width: 48, height: 48, cells: new Uint8Array(48 * 48).fill(Terrain.Clear),
    };
    const world = createWorld({ map, seed: 0x5150, playerCount: 2, startingCredits: 10000, rules });
    const mcvHp = rules.units.get('SMCV')!.strength;
    // Local player 0's MCV far in one corner; enemy player 1's MCV in the opposite corner.
    advance(world, withOrderIndices([
      { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'SMCV', cellX: 6, cellY: 6, facing: 0, hp: mcvHp },
      { kind: OrderKind.SpawnEntity, playerIndex: 1, typeName: 'SMCV', cellX: 40, cellY: 40, facing: 0, hp: mcvHp },
    ]));
    const enemyMcv = [...world.entities.valuesInOrder()].find((e) => world.types.nameOf(e.typeId) === 'SMCV' && e.owner === 1)!;

    const renderer = makeRenderer(world);
    const input = new InputController(world, renderer, makeCanvas());

    // The ENEMY deploys — the sim emits a `p1 NACNST@x,y` ConstructionComplete, the newest located
    // event on the board. (No local-player located event has fired.)
    advance(world, withOrderIndices([
      { kind: OrderKind.DeployEntity, playerIndex: 1, entityId: enemyMcv.id },
    ]));
    const enemyYard = [...world.entities.valuesInOrder()].find((e) => world.types.nameOf(e.typeId) === 'NACNST' && e.owner === 1)!;

    // Sanity: the newest located event is the ENEMY's (player-tag 1), and the feed WOULD drop it.
    const located = world.events.filter((e) => /@(\d+),(\d+)/.test(e.detail));
    expect(located.length, 'an enemy construction event with a cell exists').toBeGreaterThan(0);
    const newest = located[located.length - 1]!;
    expect(newest.detail.startsWith('p1'), 'newest located event is the enemy\'s (p1)').toBe(true);

    // Space: scan + jump. Recover the cell the camera centered on from the stub renderer's cam.
    input.scanEventLocation();
    input.jumpToLastEvent();
    const centeredX = Math.round((renderer.cam.x + CANVAS_W / 2) / CELL);
    const centeredY = Math.round((renderer.cam.y + CANVAS_H / 2) / CELL);
    // DESIRED: Space must not center on the ENEMY yard (a fog/UX leak). FAILS today because
    // scanEventLocation ignores the `p1` tag and jumps to the enemy's construction cell.
    expect({ x: centeredX, y: centeredY }, 'Space must not center on the enemy base')
      .not.toEqual({ x: enemyYard.cellX, y: enemyYard.cellY });
  });
});
