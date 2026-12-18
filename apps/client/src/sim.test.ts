import { describe, expect, it } from 'vitest';
import { Terrain } from '@vanguard/sim';
import { buildFixtureRules } from '@vanguard/game';
import { deployableCellFor, spawnPointsFor, nearestPassableCell } from './sim.js';
import type { LoadedMap } from './net.js';

/** A fully-clear NxN LoadedMap with the given waypoints. */
function clearMap(
  size: number,
  waypoints: { number: number; x: number; y: number }[],
): LoadedMap {
  const cells = new Uint8Array(size * size).fill(Terrain.Clear);
  return {
    sim: { width: size, height: size, cells },
    terrainObjects: [],
    oreByCell: new Uint16Array(size * size),
    width: size,
    height: size,
    theater: 'temperate',
    tileNum: new Uint16Array(size * size),
    subTile: new Uint8Array(size * size),
    heightLevel: new Uint8Array(size * size),
    waypoints,
  };
}

describe('nearestPassableCell', () => {
  it('returns the cell itself when already clear', () => {
    const map = clearMap(10, []);
    expect(nearestPassableCell(map, 5, 5)).toEqual({ x: 5, y: 5 });
  });

  it('spirals out to the nearest clear cell when the target is blocked', () => {
    const map = clearMap(10, []);
    map.sim.cells[5 * 10 + 5] = Terrain.Blocked;
    const c = nearestPassableCell(map, 5, 5);
    expect(map.sim.cells[c.y * 10 + c.x]).toBe(Terrain.Clear);
    expect(Math.max(Math.abs(c.x - 5), Math.abs(c.y - 5))).toBe(1);
  });
});

describe('deployableCellFor', () => {
  it('keeps the cell when the whole deploy footprint is clear', () => {
    const map = clearMap(20, []);
    expect(deployableCellFor(map, 10, 10, 4, 4)).toEqual({ x: 10, y: 10 });
  });

  it('moves the MCV so a 4x4 con-yard footprint clears a blocked patch', () => {
    const map = clearMap(20, []);
    // Block the anchor cell of the 4x4 footprint centered at (10,10): anchor (9,9).
    map.sim.cells[9 * 20 + 9] = Terrain.Blocked;
    const cell = deployableCellFor(map, 10, 10, 4, 4);
    // The chosen cell's deploy footprint (anchor = cell - 1) must be fully clear.
    const ax = cell.x - 1;
    const ay = cell.y - 1;
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        expect(map.sim.cells[(ay + dy) * 20 + (ax + dx)]).toBe(Terrain.Clear);
      }
    }
  });
});

describe('spawnPointsFor', () => {
  it('maps waypoint 0 -> player 0 and waypoint 1 -> player 1', () => {
    const rules = buildFixtureRules();
    const map = clearMap(40, [
      { number: 0, x: 8, y: 30 },
      { number: 1, x: 30, y: 8 },
    ]);
    const spawns = spawnPointsFor(map, rules);
    expect(spawns).toHaveLength(2);
    expect(spawns[0]!.player).toBe(0);
    expect(spawns[1]!.player).toBe(1);
    // On a fully clear map the spawn cell is the waypoint cell itself.
    expect(spawns[0]).toMatchObject({ cellX: 8, cellY: 30 });
    expect(spawns[1]).toMatchObject({ cellX: 30, cellY: 8 });
  });

  it('falls back to quarter points when a waypoint is missing', () => {
    const rules = buildFixtureRules();
    const map = clearMap(40, []); // no waypoints
    const spawns = spawnPointsFor(map, rules);
    expect(spawns).toHaveLength(2);
    // Distinct fallback positions for the two players.
    expect(spawns[0]).not.toEqual(spawns[1]);
  });
});
