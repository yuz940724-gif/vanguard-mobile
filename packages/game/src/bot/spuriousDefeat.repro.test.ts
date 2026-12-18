// spuriousDefeat.repro.test.ts — ROUND-4 headless repro of the live "spurious defeat".
// Mirrors the live client match: world seed 0x5150, playerCount 2, startingCredits 10000,
// UNMODIFIED real rules, real Dustbowl, MCVs at map waypoints 0/1. p0 is a human that idles
// N ticks, deploys its MCV via a DeployEntity order, then idles forever; p1 is the real
// skirmish bot (difficulty 'normal', seed 7 — same as ?bot=1&seed=7). We run 40k ticks and
// log the FIRST tick hasBaseOrSeed(world,0) goes false, dumping p0's entity set at that tick.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseIni, MixFile, Vfs, RulesDb, AiDb, MapFile } from '@vanguard/formats';
import {
  createWorld,
  advance,
  OrderKind,
  Terrain,
  deployAnchorFor,
  withOrderIndices,
  hasBaseOrSeed,
  buildingDefOfEntity,
  getUnitDef,
  type World,
  type SimGameRules,
} from '@vanguard/sim';

import { toSimRules } from '../toSimRules.js';
import { toSimMap, type SimMapResult } from '../toSimMap.js';
import { createBot, type Bot } from './bot.js';

const RA2_DIR = process.env.RA2_DIR;

// Client constants (apps/client/src/sim.ts).
const WORLD_SEED = 0x5150;
const STARTING_CREDITS = 10000;
const MCV_TYPE = 'SMCV';

function loadFile(name: string): Uint8Array {
  const buf = readFileSync(join(RA2_DIR!, name));
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

function openIni(name: string): ReturnType<typeof parseIni> {
  const ra2md = MixFile.parse(loadFile('ra2md.mix'));
  const vfs = new Vfs();
  vfs.mount(ra2md);
  vfs.mountNested(ra2md, 'localmd.mix');
  const bytes = vfs.openFile(name);
  expect(bytes, `missing ${name}`).toBeDefined();
  return parseIni(bytes!);
}

function realRules(): SimGameRules {
  const rules = openIni('rulesmd.ini');
  const art = openIni('artmd.ini');
  const db = RulesDb.build(rules, art);
  return toSimRules(db, rules); // UNMODIFIED — exactly as the client uses it.
}

function realAiDb(): AiDb {
  return AiDb.build(openIni('aimd.ini'));
}

const mapFileD = (): MapFile => MapFile.fromPackage(loadFile('Dustbowl.mmx'), 'dustbowl');
function realMap(): SimMapResult {
  return toSimMap(mapFileD());
}

/** Mirror the client's deployableCellFor: spiral out from (cx,cy) until the con-yard
 *  foundation, centered on the MCV via deployAnchorFor, is entirely Clear. */
function deployableCell(map: SimMapResult, w: number, h: number, cx: number, cy: number): { x: number; y: number } {
  const clearFoot = (ax: number, ay: number): boolean => {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const x = ax + dx;
        const y = ay + dy;
        if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false;
        if (map.map.cells[y * map.width + x] !== Terrain.Clear) return false;
      }
    }
    return true;
  };
  const fits = (mx: number, my: number): boolean => {
    const a = deployAnchorFor(mx, my, w, h);
    return clearFoot(a.x, a.y);
  };
  if (fits(cx, cy)) return { x: cx, y: cy };
  for (let d = 1; d < 40; d++) {
    for (let dy = -d; dy <= d; dy++) {
      for (let dx = -d; dx <= d; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue;
        if (fits(cx + dx, cy + dy)) return { x: cx + dx, y: cy + dy };
      }
    }
  }
  return { x: cx, y: cy };
}

interface Spawn { player: number; x: number; y: number }
function spawnPoints(map: SimMapResult, rules: SimGameRules): Spawn[] {
  const wps = mapFileD().waypoints;
  const conYard = rules.units.get('SMCV')?.deploysInto;
  const fnd = conYard ? rules.buildings.get(conYard)?.foundation : undefined;
  const w = fnd?.w ?? 4;
  const h = fnd?.h ?? 4;
  const out: Spawn[] = [];
  for (let p = 0; p < 2; p++) {
    const wp = wps.find((q) => q.number === p);
    const base = wp ? { x: wp.x, y: wp.y } : { x: Math.round(map.width * (p === 0 ? 0.33 : 0.66)), y: Math.round(map.height * (p === 0 ? 0.66 : 0.33)) };
    const cell = deployableCell(map, w, h, base.x, base.y);
    out.push({ player: p, x: cell.x, y: cell.y });
  }
  return out;
}

function p0Entities(world: World): { id: number; type: string | undefined; owner: number; state: number; hp: number; isBuilding: boolean; deploysInto: string | undefined }[] {
  const rows = [];
  for (const e of world.entities.valuesInOrder()) {
    if (e.owner !== 0) continue;
    const type = world.types.nameOf(e.typeId);
    const bd = buildingDefOfEntity(world, e);
    const ud = type !== undefined ? getUnitDef(world.rules, type) : undefined;
    rows.push({ id: e.id, type, owner: e.owner, state: e.state, hp: e.hp, isBuilding: bd !== undefined, deploysInto: ud?.deploysInto });
  }
  return rows;
}

// Return type inferred — the probe result carries every instrumented field the sweep logs.
function runMatch(deployAtTick: number, botSeed: number, maxTicks: number) {
  const rules = realRules();
  const aiDb = realAiDb();
  const map = realMap();
  const spawns = spawnPoints(map, rules);

  const world: World = createWorld({
    map: map.map,
    seed: WORLD_SEED,
    playerCount: 2,
    startingCredits: STARTING_CREDITS,
    rules,
    oreByCell: map.oreByCell,
  });

  const mcvHp = rules.units.get(MCV_TYPE)?.strength ?? 1000;
  advance(
    world,
    withOrderIndices(
      spawns.map((s) => ({ kind: OrderKind.SpawnEntity, playerIndex: s.player, typeName: MCV_TYPE, cellX: s.x, cellY: s.y, facing: s.player === 0 ? 0 : 32768, hp: mcvHp })),
    ),
  );

  // p0 MCV id (the sole p0 entity right after spawn).
  let mcvId = -1;
  for (const e of world.entities.valuesInOrder()) {
    if (e.owner === 0) { mcvId = e.id; break; }
  }

  const bot: Bot = createBot({ playerIndex: 1, seed: botSeed, rules, aiDb, aiProfile: 'normal' });

  let firstFalseTick = -1;
  let p0AtFalse: ReturnType<typeof p0Entities> = [];
  let p1CountAtFalse = 0;
  let matchOverTick = -1;
  let deployedTick = -1;
  const establishedFalseAfterDeploy = false;
  let everHadBuilding = false;
  let firstBuildingTick = -1;
  let spuriousTick = -1;
  let spuriousBuildingId = -1;
  let spuriousBuildingHp = 0;

  for (let t = 0; t < maxTicks; t++) {
    const o1 = bot.onTick(world);
    const humanOrders: Parameters<typeof withOrderIndices>[0][number][] = [];
    if (t === deployAtTick && mcvId >= 0) {
      humanOrders.push({ kind: OrderKind.DeployEntity, playerIndex: 0, entityId: mcvId });
      deployedTick = t;
    }
    advance(world, [...withOrderIndices(humanOrders), ...o1]);

    // Track whether p0 ever owns a live building (did the deploy land?).
    // Independently scan for a LIVE p0 building (hp>0, not Dead, resolves to a building def).
    let liveBuildingId = -1;
    let liveBuildingHp = 0;
    for (const e of world.entities.valuesInOrder()) {
      if (e.owner === 0 && e.hp > 0 && buildingDefOfEntity(world, e) !== undefined) {
        if (!everHadBuilding) { everHadBuilding = true; firstBuildingTick = world.tick; }
        liveBuildingId = e.id;
        liveBuildingHp = e.hp;
        break;
      }
    }
    // THE SPURIOUS CONDITION: predicate says "no base" while a live p0 building physically exists.
    const alivePred = hasBaseOrSeed(world, 0);
    if (!alivePred && liveBuildingId >= 0 && spuriousTick < 0) {
      spuriousTick = world.tick;
      spuriousBuildingId = liveBuildingId;
      spuriousBuildingHp = liveBuildingHp;
    }

    // Post-advance snapshot of the elimination predicate for p0.
    const alive = hasBaseOrSeed(world, 0);
    if (!alive && firstFalseTick < 0 && deployedTick >= 0) {
      // only meaningful once we've deployed (before deploy, MCV keeps it alive)
    }
    if (!alive && firstFalseTick < 0) {
      firstFalseTick = world.tick;
      p0AtFalse = p0Entities(world);
      let c1 = 0;
      for (const e of world.entities.valuesInOrder()) if (e.owner === 1) c1++;
      p1CountAtFalse = c1;
    }
    if (world.game.global.matchOver && matchOverTick < 0) matchOverTick = world.tick;
    if (matchOverTick >= 0 && firstFalseTick >= 0) break;
  }

  return { firstFalseTick, p0AtFalse, p1CountAtFalse, matchOverTick, winner: world.game.global.winner, deployedTick, establishedFalseAfterDeploy, everHadBuilding, firstBuildingTick, spuriousTick, spuriousBuildingId, spuriousBuildingHp };
}

describe.skipIf(!RA2_DIR)('spurious defeat repro (real RA2, Dustbowl, human p0 late-deploy vs normal bot)', () => {
  it('sweeps deploy timings and logs first tick hasBaseOrSeed(p0) goes false', () => {
    for (const deployAt of [6750, 5000, 100, 0]) {
      const r = runMatch(deployAt, 7, 40000);
       
      console.log(
        `REPRO deployAt=${deployAt} seed=7 -> firstFalseTick=${r.firstFalseTick} matchOverTick=${r.matchOverTick} winner=${r.winner} p1CountAtFalse=${r.p1CountAtFalse} deployedTick=${r.deployedTick} everHadBuilding=${r.everHadBuilding} firstBuildingTick=${r.firstBuildingTick}`,
      );
       
      console.log(`  p0 entities @firstFalse:`, JSON.stringify(r.p0AtFalse));
    }
    expect(true).toBe(true);
  }, 600000);

  // LONG-HORIZON STABILITY: p0 deploys a con-yard that SURVIVES (no bot aggression), exactly the
  // live scenario (full-HP con-yard alive at tick 24k-30k). Over 40k ticks the predicate and the
  // defeated latch must NEVER flip. If they do, we capture the first offending tick.
  it('a surviving p0 con-yard never spuriously defeats over 40k ticks', () => {
    const rules = realRules();
    const map = realMap();
    const spawns = spawnPoints(map, rules);
    const world: World = createWorld({ map: map.map, seed: WORLD_SEED, playerCount: 2, startingCredits: STARTING_CREDITS, rules, oreByCell: map.oreByCell });
    const mcvHp = rules.units.get(MCV_TYPE)?.strength ?? 1000;
    advance(world, withOrderIndices(spawns.map((s) => ({ kind: OrderKind.SpawnEntity, playerIndex: s.player, typeName: MCV_TYPE, cellX: s.x, cellY: s.y, facing: s.player === 0 ? 0 : 32768, hp: mcvHp }))));
    let mcvId = -1;
    for (const e of world.entities.valuesInOrder()) { if (e.owner === 0) { mcvId = e.id; break; } }

    const DEPLOY_AT = 50;
    let conyardId = -1;
    let conyardResolvesAsBuilding = false;
    let firstBadTick = -1;
    let badReason = '';
    const TICKS = 40000;
    for (let t = 0; t < TICKS; t++) {
      const orders: Parameters<typeof withOrderIndices>[0][number][] = [];
      if (t === DEPLOY_AT && mcvId >= 0) orders.push({ kind: OrderKind.DeployEntity, playerIndex: 0, entityId: mcvId });
      advance(world, withOrderIndices(orders)); // NO bot — p1 idles with its MCV, conyard is safe.
      if (t < DEPLOY_AT + 2) continue; // let the deploy settle
      // Locate p0's con-yard and confirm it resolves via buildingDefOfEntity (candidate 2).
      let bId = -1, bHp = 0, resolves = false;
      for (const e of world.entities.valuesInOrder()) {
        if (e.owner === 0 && buildingDefOfEntity(world, e) !== undefined) { bId = e.id; bHp = e.hp; resolves = true; break; }
      }
      if (resolves) { conyardId = bId; conyardResolvesAsBuilding = true; }
      const pred = hasBaseOrSeed(world, 0);
      const defeated = world.game.players[0]!.defeated === true;
      if (firstBadTick < 0) {
        if (bId >= 0 && bHp > 0 && !pred) { firstBadTick = world.tick; badReason = `live conyard id=${bId} hp=${bHp} but hasBaseOrSeed=false`; }
        else if (bId >= 0 && bHp > 0 && defeated) { firstBadTick = world.tick; badReason = `live conyard id=${bId} hp=${bHp} but players[0].defeated=true`; }
        else if (bId < 0) { firstBadTick = world.tick; badReason = `p0 con-yard vanished from sim (no p0 building entity)`; }
      }
    }
     
    console.log(`STABILITY: conyardId=${conyardId} resolvesAsBuilding=${conyardResolvesAsBuilding} firstBadTick=${firstBadTick} reason='${badReason}' p0Defeated=${world.game.players[0]!.defeated} matchOver=${world.game.global.matchOver}`);
    expect(conyardResolvesAsBuilding, 'deployed con-yard resolves via buildingDefOfEntity').toBe(true);
    expect(firstBadTick, `no spurious defeat over ${TICKS} ticks (reason: ${badReason})`).toBe(-1);
    expect(world.game.players[0]!.defeated, 'p0 is never defeated while its con-yard lives').toBe(false);
  }, 600000);
});
