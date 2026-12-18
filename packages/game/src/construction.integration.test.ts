import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseIni, MixFile, Vfs, RulesDb, type IniFile } from '@vanguard/formats';
import {
  createWorld,
  advance,
  Terrain,
  withOrderIndices,
  OrderKind,
  deployEntity,
  placeBuilding,
  markReadyToPlace,
  checkPlacement,
  validateOccupancy,
  revealDisc,
  buildingDefOfEntity,
  deployAnchorFor,
  CONSTRUCTION_EVENTS,
  type SimMapData,
  type World,
  type Entity,
} from '@vanguard/sim';
import { toSimRules } from './toSimRules.js';

const RA2_DIR = process.env.RA2_DIR;

function loadMix(name: string): Uint8Array {
  const buf = readFileSync(join(RA2_DIR!, name));
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

function buildRealRules(): { db: RulesDb; rules: IniFile } {
  const ra2md = MixFile.parse(loadMix('ra2md.mix'));
  const vfs = new Vfs();
  vfs.mount(ra2md);
  vfs.mountNested(ra2md, 'localmd.mix');
  const rules = parseIni(vfs.openFile('rulesmd.ini')!);
  const db = RulesDb.build(rules, parseIni(vfs.openFile('artmd.ini')!));
  return { db, rules };
}

function flatMap(w: number, h: number): SimMapData {
  return { width: w, height: h, cells: new Uint8Array(w * h).fill(Terrain.Clear) };
}

function spawn(world: World, typeName: string, cellX: number, cellY: number, hp: number): Entity {
  advance(world, withOrderIndices([
    { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName, cellX, cellY, facing: 0, hp },
  ]));
  const all = [...world.entities.valuesInOrder()];
  return all[all.length - 1]!;
}

describe.skipIf(!RA2_DIR)('construction integration (real Soviet rules)', () => {
  it('deploys a real SMCV into the real NACNST (4x4) centered on its cell', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    const cy = sim.buildings.get('NACNST')!;
    const mcvStrength = sim.units.get('SMCV')!.strength;
    expect(cy.foundation).toEqual({ w: 4, h: 4 });

    const w = createWorld({ map: flatMap(30, 30), seed: 1, playerCount: 1, rules: sim });
    const mcv = spawn(w, 'SMCV', 12, 12, mcvStrength);
    const res = deployEntity(w, 0, mcv.id);
    expect(res.ok).toBe(true);

    const b = w.entities.get(res.buildingId)!;
    expect(buildingDefOfEntity(w, b)!.typeName).toBe('NACNST');
    // 4x4 anchor for even dims: cell - floor((4-1)/2) = cell - 1.
    expect({ x: b.cellX, y: b.cellY }).toEqual(deployAnchorFor(12, 12, 4, 4));
    expect({ x: b.cellX, y: b.cellY }).toEqual({ x: 11, y: 11 });
    expect(b.hp).toBe(cy.strength); // full-health MCV -> full ConYard
    expect(validateOccupancy(w)).toEqual([]);
    expect(w.events.some((e) => e.kind === CONSTRUCTION_EVENTS.ConstructionComplete)).toBe(true);
  });

  it('places a real NAPOWR (3x2) adjacent to the deployed ConYard', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    const powr = sim.buildings.get('NAPOWR')!;
    expect(powr.foundation).toEqual({ w: 3, h: 2 });
    expect(powr.isBaseNormal).toBe(true);

    const w = createWorld({ map: flatMap(30, 30), seed: 1, playerCount: 1, rules: sim });
    const mcv = spawn(w, 'SMCV', 12, 12, sim.units.get('SMCV')!.strength);
    deployEntity(w, 0, mcv.id); // NACNST at (11,11)-(14,14)

    // Directly to the right of the ConYard (touches at x=15).
    const chk = checkPlacement(w, 0, 'NAPOWR', 15, 11);
    expect(chk.cellsOk).toBe(true);
    expect(chk.adjacencyOk).toBe(true);
    expect(chk.ok).toBe(true);

    markReadyToPlace(w, 0, 'NAPOWR');
    const res = placeBuilding(w, 0, 'NAPOWR', 15, 11);
    expect(res.ok).toBe(true);
    expect(w.entities.get(res.buildingId)!.hp).toBe(powr.strength);
    expect(validateOccupancy(w)).toEqual([]);

    // Far from base: still cell-valid but out of the NAPOWR Adjacent radius. (0,0) sits beyond
    // the base's Sight, so reveal it first — checkPlacement's retail fog gate (cycle-25 P1) marks
    // unexplored cells not-ok, and this assertion isolates the ADJACENCY dimension.
    revealDisc(w.game.players[0]!.fog, w.width, w.height, 1, 1, 4);
    const far = checkPlacement(w, 0, 'NAPOWR', 0, 0);
    expect(far.cellsOk).toBe(true);
    expect(far.adjacencyOk).toBe(false);
  });
});
