import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseIni, MixFile, Vfs, RulesDb, type IniFile } from '@vanguard/formats';
import {
  createWorld,
  advance,
  Terrain,
  OrderKind,
  withOrderIndices,
  ECONOMY_EVENTS,
  getUnitDef,
  buildingDefOfEntity,
  markReadyToPlace,
  type World,
  type Entity,
  type SimMapData,
} from '@vanguard/sim';
import { toSimRules } from './toSimRules.js';

// Real-rules smoke test for the ore economy: the ACTUAL toSimRules projection (not the
// offline fixture) must drive the economy — the refinery's real FreeUnit=HARV spawns a
// harvester, which auto-harvests real-valued ore and banks credits. Gated on RA2_DIR.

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

const W = 40, H = 40;
function flatMap(): SimMapData {
  return { width: W, height: H, cells: new Uint8Array(W * H).fill(Terrain.Clear) };
}
function ore(): Uint16Array {
  const g = new Uint16Array(W * H);
  for (let y = 3; y < 9; y++) for (let x = 3; x < 9; x++) g[y * W + x] = 60;
  return g;
}
function findByType(world: World, typeName: string): Entity[] {
  return [...world.entities.valuesInOrder()].filter((e) => world.types.nameOf(e.typeId) === typeName);
}

describe.skipIf(!RA2_DIR)('ore economy on REAL Soviet rules (end-to-end)', () => {
  it('real NAREFN spawns a real HARV that harvests real ore and banks credits', () => {
    const { db, rules } = buildRealRules();
    const sim = toSimRules(db, rules);
    // Real ore value: [Riparius] Value=25.
    expect(sim.general.oreValuePerBail).toBe(25);
    expect(sim.buildings.get('NAREFN')!.freeUnit).toBe('HARV');

    const world = createWorld({
      map: flatMap(), seed: 42, playerCount: 1, startingCredits: 0, rules: sim, oreByCell: ore(),
    });

    // Deploy the real SMCV -> NACNST, place a real NAPOWR (power) + NAREFN (refinery).
    advance(world, withOrderIndices([
      { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'SMCV', cellX: 16, cellY: 16, facing: 0, hp: sim.units.get('SMCV')!.strength },
    ]));
    const mcv = findByType(world, 'SMCV')[0]!;
    advance(world, withOrderIndices([{ kind: OrderKind.DeployEntity, playerIndex: 0, entityId: mcv.id }]));
    const cy = findByType(world, 'NACNST')[0]!;
    expect(cy).toBeDefined();

    markReadyToPlace(world, 0, 'NAPOWR');
    advance(world, withOrderIndices([
      { kind: OrderKind.PlaceBuilding, playerIndex: 0, typeName: 'NAPOWR', cellX: cy.cellX + 4, cellY: cy.cellY },
    ]));
    markReadyToPlace(world, 0, 'NAREFN');
    advance(world, withOrderIndices([
      { kind: OrderKind.PlaceBuilding, playerIndex: 0, typeName: 'NAREFN', cellX: cy.cellX, cellY: cy.cellY + 4 },
    ]));

    // Real FreeUnit=HARV spawned exactly one harvester, registered for auto-harvest.
    const harvs = findByType(world, 'HARV');
    expect(harvs).toHaveLength(1);
    expect(getUnitDef(world.rules, 'HARV')!.isHarvester).toBe(true);
    expect(buildingDefOfEntity(world, findByType(world, 'NAREFN')[0]!)!.freeUnit).toBe('HARV');
    expect(world.game.global.harvesters.has(harvs[0]!.id)).toBe(true);

    // Run: the harvester auto-seeks the patch, fills, returns, unloads -> credits rise.
    let banked = 0;
    for (let t = 0; t < 8000 && banked === 0; t++) {
      advance(world, []);
      banked = world.players[0]!.credits;
    }
    expect(banked).toBeGreaterThan(0);
    // Credits arrive in whole-bail multiples of the real ore value (25).
    expect(banked % 25).toBe(0);
    expect(world.events.some((e) => e.kind === ECONOMY_EVENTS.CreditsChanged)).toBe(true);
  });
});
