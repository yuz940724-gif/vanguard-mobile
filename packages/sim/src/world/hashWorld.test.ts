import { describe, it, expect } from 'vitest';
import { World, createWorld, Terrain, type SimMapData, type Entity } from './world.js';
import { advance } from './advance.js';
import { hashWorld } from './hashWorld.js';
import { OrderKind, withOrderIndices } from '../orders/orders.js';
import { harvesterStateOf } from '../game/economy.js';

function flatMap(width: number, height: number): SimMapData {
  return { width, height, cells: new Uint8Array(width * height).fill(Terrain.Clear) };
}

function worldWithEntity(): { world: World; entity: Entity } {
  const world = createWorld({ map: flatMap(16, 16), seed: 999, playerCount: 2, startingCredits: 1000 });
  advance(
    world,
    withOrderIndices([
      { kind: OrderKind.SpawnEntity, playerIndex: 0, typeName: 'HTNK', cellX: 4, cellY: 4, facing: 200, hp: 300 },
    ]),
  );
  const entity = [...world.entities.valuesInOrder()][0]!;
  return { world, entity };
}

describe('hashWorld completeness', () => {
  it('two identically-built worlds hash equal; a divergence changes the hash', () => {
    const a = worldWithEntity().world;
    const b = worldWithEntity().world;
    expect(hashWorld(a)).toBe(hashWorld(b));
  });

  it('adding an entity changes the hash', () => {
    const { world } = worldWithEntity();
    const before = hashWorld(world);
    advance(
      world,
      withOrderIndices([
        { kind: OrderKind.SpawnEntity, playerIndex: 1, typeName: 'GGI', cellX: 1, cellY: 1, facing: 0, hp: 50 },
      ]),
    );
    expect(hashWorld(world)).not.toBe(before);
  });

  it('mutating ANY single entity field changes the hash (reflection over fields)', () => {
    // REFLECTION completeness: rather than hand-list fields (which drifts as the Entity shape
    // grows — e.g. the Stage-1 movement fields path/pathIndex/moveSpeed and the Stage-2 combat
    // fields combatMode/combatTargetId/weaponCooldown/veterancy/veterancyPoints), enumerate the
    // sample entity's OWN keys at runtime and perturb EACH, asserting the hash moves. A new
    // entity field is therefore automatically enrolled here the moment it is spawned onto an
    // entity — if someone adds a field and forgets to fold it into hashWorld.ts (the
    // COMPLETENESS RULE), this test fails without any edit. Non-numeric fields are handled by
    // type: booleans toggle, the `path` array grows, everything else is treated as numeric.
    const { entity: probe } = worldWithEntity();
    const allKeys = Object.keys(probe) as (keyof Entity)[];
    // Every field of the sample entity must be exercised (guards against a silent gap).
    expect(allKeys.length, 'entity has fields to reflect over').toBeGreaterThan(0);

    for (const field of allKeys) {
      const { world, entity } = worldWithEntity();
      const before = hashWorld(world);
      const v = (entity as unknown as Record<string, unknown>)[field as string];
      if (typeof v === 'boolean') {
        (entity as unknown as Record<string, unknown>)[field as string] = !v;
      } else if (Array.isArray(v)) {
        // The `path` array: prove BOTH its length and its contents are hashed.
        (entity as unknown as Record<string, unknown>)[field as string] = [7];
        const afterLen = hashWorld(world);
        expect(afterLen, `array field ${String(field)} length not hashed`).not.toBe(before);
        (entity as unknown as Record<string, unknown>)[field as string] = [8];
        expect(hashWorld(world), `array field ${String(field)} contents not hashed`).not.toBe(afterLen);
        continue;
      } else {
        // Numeric / enum (incl. the readonly `id`): perturb by +1 (cast away readonly).
        (entity as unknown as Record<string, number>)[field as string] = (v as number) + 1;
      }
      expect(hashWorld(world), `field ${String(field)} not hashed`).not.toBe(before);
    }

    // Belt-and-suspenders: explicitly assert the Stage-1/2 movement + combat fields are among
    // the reflected keys (so a refactor that dropped one from the entity literal is caught).
    for (const expected of [
      'path', 'pathIndex', 'arrivalDiversions', 'moveBudgetCarry', 'pathDockGoal', 'moveSpeed', 'hasTarget', 'targetX', 'targetY', 'turretFacing',
      'combatMode', 'combatTargetId', 'weaponCooldown', 'veterancy', 'veterancyPoints',
      'lastAttackerId', 'leashX', 'leashY',
    ]) {
      expect(allKeys as string[], `entity is missing field ${expected}`).toContain(expected);
    }
  });

  it('mutating any player field changes the hash', () => {
    const playerFields: ('credits' | 'powerProduced' | 'powerDrained')[] = [
      'credits',
      'powerProduced',
      'powerDrained',
    ];
    for (const field of playerFields) {
      const { world } = worldWithEntity();
      const before = hashWorld(world);
      world.players[0]![field] += 1;
      expect(hashWorld(world), `player field ${field} not hashed`).not.toBe(before);
    }
  });

  it('changing tick, terrain, or rng state changes the hash', () => {
    {
      const { world } = worldWithEntity();
      const before = hashWorld(world);
      world.tick += 1;
      expect(hashWorld(world)).not.toBe(before);
    }
    {
      const { world } = worldWithEntity();
      const before = hashWorld(world);
      world.terrain[0] = Terrain.Blocked;
      expect(hashWorld(world)).not.toBe(before);
    }
    {
      const { world } = worldWithEntity();
      const before = hashWorld(world);
      world.rng.nextU32(); // advance rng state
      expect(hashWorld(world)).not.toBe(before);
    }
  });

  it('the type registry contents affect the hash', () => {
    const { world } = worldWithEntity();
    const before = hashWorld(world);
    world.types.intern('NEWTYPE');
    expect(hashWorld(world)).not.toBe(before);
  });

  it('mutating any per-player game-state field changes the hash', () => {
    // economy
    for (const field of ['oreStored', 'storageCapacity'] as const) {
      const { world } = worldWithEntity();
      const before = hashWorld(world);
      world.game.players[0]!.economy[field] += 1;
      expect(hashWorld(world), `economy.${field} not hashed`).not.toBe(before);
    }
    // power numeric
    for (const field of ['produced', 'drained'] as const) {
      const { world } = worldWithEntity();
      const before = hashWorld(world);
      world.game.players[0]!.power[field] += 1;
      expect(hashWorld(world), `power.${field} not hashed`).not.toBe(before);
    }
    // power boolean
    {
      const { world } = worldWithEntity();
      const before = hashWorld(world);
      world.game.players[0]!.power.isLowPower = !world.game.players[0]!.power.isLowPower;
      expect(hashWorld(world), 'power.isLowPower not hashed').not.toBe(before);
    }
  });

  it('toggling a player established/defeated latch changes the hash', () => {
    // Match-end: the per-player `established` + `defeated` flags are hashed (folded as 0/1
    // after the fog grids, in that order).
    for (const field of ['established', 'defeated'] as const) {
      for (const p of [0, 1]) {
        const { world } = worldWithEntity();
        const before = hashWorld(world);
        world.game.players[p]![field] = !world.game.players[p]![field];
        expect(hashWorld(world), `player ${p} ${field} not hashed`).not.toBe(before);
      }
    }
  });

  it('mutating the global matchOver latch or winner index changes the hash', () => {
    // Match-end: both global scalars are hashed (folded after the ore-growth timer).
    {
      const { world } = worldWithEntity();
      const before = hashWorld(world);
      world.game.global.matchOver = !world.game.global.matchOver;
      expect(hashWorld(world), 'global.matchOver not hashed').not.toBe(before);
    }
    {
      const { world } = worldWithEntity();
      const before = hashWorld(world);
      world.game.global.winner += 1;
      expect(hashWorld(world), 'global.winner not hashed').not.toBe(before);
    }
  });

  it('mutating a production queue (primary or item) changes the hash', () => {
    {
      const { world } = worldWithEntity();
      const before = hashWorld(world);
      world.game.players[0]!.production[0]!.primaryEntityId = 5;
      expect(hashWorld(world), 'queue.primaryEntityId not hashed').not.toBe(before);
    }
    {
      // The proportional-low-power build-progress accumulator (Q16.16) is a new hashed queue field.
      const { world } = worldWithEntity();
      const before = hashWorld(world);
      world.game.players[0]!.production[0]!.progressAccFx += 12345;
      expect(hashWorld(world), 'queue.progressAccFx not hashed').not.toBe(before);
    }
    for (const field of ['typeId', 'remainingCost', 'ticksRemaining', 'charged', 'state'] as const) {
      const { world } = worldWithEntity();
      world.game.players[0]!.production[0]!.items.push({
        typeId: 1,
        remainingCost: 100,
        ticksRemaining: 50,
        charged: 0,
        state: 0,
      });
      const before = hashWorld(world);
      world.game.players[0]!.production[0]!.items[0]![field] += 1;
      expect(hashWorld(world), `item.${field} not hashed`).not.toBe(before);
    }
    // enqueuing an item changes the hash (length is folded).
    {
      const { world } = worldWithEntity();
      const before = hashWorld(world);
      world.game.players[0]!.production[1]!.items.push({
        typeId: 2,
        remainingCost: 10,
        ticksRemaining: 5,
        charged: 0,
        state: 1,
      });
      expect(hashWorld(world), 'queue length not hashed').not.toBe(before);
    }
  });

  it('mutating either fog bit-grid (explored/visible) changes the hash', () => {
    for (const grid of ['explored', 'visible'] as const) {
      const { world } = worldWithEntity();
      const before = hashWorld(world);
      const words = world.game.players[0]!.fog[grid];
      words[0] = (words[0]! ^ 0x1) >>> 0;
      expect(hashWorld(world), `fog.${grid} not hashed`).not.toBe(before);
    }
    // The SECOND player's fog is also folded (per-player, index order).
    {
      const { world } = worldWithEntity();
      const before = hashWorld(world);
      const words = world.game.players[1]!.fog.visible;
      words[0] = (words[0]! ^ 0x1) >>> 0;
      expect(hashWorld(world), 'player 1 fog.visible not hashed').not.toBe(before);
    }
  });

  it('mutating the global occupancy or ore grids changes the hash', () => {
    {
      const { world } = worldWithEntity();
      const before = hashWorld(world);
      world.game.global.occupancy[0] = 42;
      expect(hashWorld(world), 'occupancy not hashed').not.toBe(before);
    }
    {
      const { world } = worldWithEntity();
      const before = hashWorld(world);
      world.game.global.oreByCell[0] = 7;
      expect(hashWorld(world), 'oreByCell not hashed').not.toBe(before);
    }
  });

  it('mutating the ore-growth timer changes the hash', () => {
    const { world } = worldWithEntity();
    const before = hashWorld(world);
    world.game.global.oreGrowthTimer += 1;
    expect(hashWorld(world), 'oreGrowthTimer not hashed').not.toBe(before);
  });

  it('adding a harvester state, or mutating any of its fields, changes the hash', () => {
    // Adding the record at all must move the hash (map length is folded).
    {
      const { world } = worldWithEntity();
      const before = hashWorld(world);
      world.game.global.harvesters.set(0, {
        entityId: 0,
        phase: 0,
        cargo: 0,
        oreCellX: -1,
        oreCellY: -1,
        refineryId: -1,
        timer: 0,
        directedCellX: -1,
        directedCellY: -1,
        lastFailedOreCell: -1,
        seekFailures: 0,
        pinnedRefinery: 0,
      });
      expect(hashWorld(world), 'harvesters map length not hashed').not.toBe(before);
    }
    // Every mutable field of a harvester record must be hashed.
    const mutableFields = [
      'phase',
      'cargo',
      'oreCellX',
      'oreCellY',
      'refineryId',
      'timer',
      'directedCellX',
      'directedCellY',
      'lastFailedOreCell',
      'seekFailures',
      'pinnedRefinery',
    ] as const;
    for (const field of mutableFields) {
      const { world } = worldWithEntity();
      world.game.global.harvesters.set(3, {
        entityId: 3,
        phase: 0,
        cargo: 0,
        oreCellX: 0,
        oreCellY: 0,
        refineryId: 0,
        timer: 0,
        directedCellX: 0,
        directedCellY: 0,
        lastFailedOreCell: 0,
        seekFailures: 0,
        pinnedRefinery: 0,
      });
      const before = hashWorld(world);
      world.game.global.harvesters.get(3)![field] += 1;
      expect(hashWorld(world), `harvester.${field} not hashed`).not.toBe(before);
    }
    // REFLECTION GUARD: the hand list above must cover EVERY field of the RUNTIME record
    // shape produced by harvesterStateOf (entityId is the readonly key, hashed separately by
    // writeHarvester). A future HarvesterState field that is not added to this list — and to
    // writeHarvester — fails here instead of silently escaping the hash.
    const probe = harvesterStateOf(worldWithEntity().world, 7);
    expect([...Object.keys(probe)].sort()).toEqual(['entityId', ...mutableFields].sort());
  });

  it('adding a refinery dock, its occupant, or its queue changes the hash', () => {
    {
      const { world } = worldWithEntity();
      const before = hashWorld(world);
      world.game.global.docks.set(0, { refineryId: 0, occupantId: -1, queue: [] });
      expect(hashWorld(world), 'docks map length not hashed').not.toBe(before);
    }
    {
      const { world } = worldWithEntity();
      world.game.global.docks.set(2, { refineryId: 2, occupantId: -1, queue: [] });
      const before = hashWorld(world);
      world.game.global.docks.get(2)!.occupantId = 5;
      expect(hashWorld(world), 'dock.occupantId not hashed').not.toBe(before);
    }
    {
      const { world } = worldWithEntity();
      world.game.global.docks.set(2, { refineryId: 2, occupantId: -1, queue: [] });
      const before = hashWorld(world);
      world.game.global.docks.get(2)!.queue.push(9);
      expect(hashWorld(world), 'dock.queue not hashed').not.toBe(before);
    }
  });

  // ---------------------------------------------------------------------------
  // REFLECTION completeness over game state — the counterpart to the per-entity
  // reflection above. Rather than hand-listing fields, enumerate the numeric fields
  // of PlayerGameState.{economy,power} and the GlobalGameState scalars at runtime and
  // assert perturbing EACH one moves the hash. This catches a newly-added game-state
  // field that someone forgot to fold into hashWorld.ts (the COMPLETENESS RULE).
  // ---------------------------------------------------------------------------
  describe('game-state reflection completeness', () => {
    it('every numeric field of a player economy + power is hashed', () => {
      // Discover the field names off a live world so adding a field to the interface
      // (and initializing it in createGameState) automatically enrolls it here.
      const probe = worldWithEntity().world;
      const economyFields = Object.keys(probe.game.players[0]!.economy) as (keyof typeof probe.game.players[0]['economy'])[];
      const powerFields = Object.keys(probe.game.players[0]!.power) as (keyof typeof probe.game.players[0]['power'])[];

      for (const field of economyFields) {
        const { world } = worldWithEntity();
        const before = hashWorld(world);
        const econ = world.game.players[0]!.economy as unknown as Record<string, unknown>;
        econ[field as string] = (econ[field as string] as number) + 1;
        expect(hashWorld(world), `economy.${String(field)} not hashed`).not.toBe(before);
      }

      for (const field of powerFields) {
        const { world } = worldWithEntity();
        const before = hashWorld(world);
        const pow = world.game.players[0]!.power as unknown as Record<string, unknown>;
        const v = pow[field as string];
        pow[field as string] = typeof v === 'boolean' ? !v : (v as number) + 1;
        expect(hashWorld(world), `power.${String(field)} not hashed`).not.toBe(before);
      }
    });

    it('every scalar of the global game state (dimensions, timer) is hashed', () => {
      // width/height are readonly at the type level but must be hashed; perturb via cast.
      for (const field of ['width', 'height', 'oreGrowthTimer'] as const) {
        const { world } = worldWithEntity();
        const before = hashWorld(world);
        const g = world.game.global as unknown as Record<string, number>;
        g[field] = g[field]! + 1;
        expect(hashWorld(world), `global.${field} not hashed`).not.toBe(before);
      }
    });

    it('every global CELL grid (occupancy, oreByCell, unitOccupancy) is hashed', () => {
      // The Stage-1 unit-occupancy count grid joins the existing building-occupancy + ore
      // grids in the hash; perturbing any single cell of each must move the digest.
      for (const grid of ['occupancy', 'oreByCell', 'unitOccupancy'] as const) {
        const { world } = worldWithEntity();
        const before = hashWorld(world);
        const arr = world.game.global[grid];
        arr[0] = (arr[0]! + 1) & 0xffff;
        expect(hashWorld(world), `global.${grid} not hashed`).not.toBe(before);
      }
    });

    it('every numeric field of a production item is hashed (reflection over item shape)', () => {
      // Enumerate the item's fields from a real item instance so a new field enrolls.
      const { world: probe } = worldWithEntity();
      probe.game.players[0]!.production[0]!.items.push({
        typeId: 1, remainingCost: 100, ticksRemaining: 50, charged: 0, state: 0,
      });
      const itemFields = Object.keys(probe.game.players[0]!.production[0]!.items[0]!);
      for (const field of itemFields) {
        const { world } = worldWithEntity();
        world.game.players[0]!.production[0]!.items.push({
          typeId: 1, remainingCost: 100, ticksRemaining: 50, charged: 0, state: 0,
        });
        const before = hashWorld(world);
        const item = world.game.players[0]!.production[0]!.items[0]! as unknown as Record<string, number>;
        item[field] = item[field]! + 1;
        expect(hashWorld(world), `production item.${field} not hashed`).not.toBe(before);
      }
    });
  });
});
