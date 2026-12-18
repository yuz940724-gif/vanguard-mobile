// Sim setup + the read-only World adapter the renderer draws from.
//
// SIM ISOLATION: the client only ever mutates the World through advance(order[]).
// Setup spawns the two starting MCVs by submitting SpawnEntity orders into the
// first tick's batch — no direct entity insertion. The adapter below is READ-ONLY
// (it exposes iteration + type-name lookup) so the renderer cannot reach sim state
// it might mutate.

import {
  createWorld,
  advance,
  OrderKind,
  Terrain,
  deployAnchorFor,
  type World,
  type Order,
  type OrderDraft,
  type SimGameRules,
  type Entity,
} from '@vanguard/sim';
import type { WorldView, EntityView } from '@vanguard/render';
import type { LoadedMap } from './net.js';

/** Player-count for the sandbox: two houses (Soviet vs. Soviet foe). */
export const PLAYER_COUNT = 2;
/** Starting credits each player gets (comfortable for the demo economy). */
export const STARTING_CREDITS = 10000;
/** The MCV type id for the Soviet slice. */
const MCV_TYPE = 'SMCV';

/** A spawn assignment: which player, which waypoint-derived cell. */
export interface SpawnPoint {
  readonly player: number;
  readonly cellX: number;
  readonly cellY: number;
}

/**
 * Find a passable cell at (or spiralling out from) the given cell. Deploy needs a
 * clear footprint, and retail spawn waypoints sit on clear ground, but a defensive
 * outward search keeps the demo robust on maps whose waypoint cell reads Blocked
 * under toSimMap's approximate passability. Bounded, deterministic ring scan.
 */
export function nearestPassableCell(map: LoadedMap, cx: number, cy: number): { x: number; y: number } {
  const { width, height, sim } = map;
  const isClear = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < width && y < height && sim.cells[y * width + x] === Terrain.Clear;
  if (isClear(cx, cy)) return { x: cx, y: cy };
  for (let d = 1; d < 24; d++) {
    for (let dy = -d; dy <= d; dy++) {
      for (let dx = -d; dx <= d; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue;
        if (isClear(cx + dx, cy + dy)) return { x: cx + dx, y: cy + dy };
      }
    }
  }
  return { x: cx, y: cy };
}

/** True iff every cell of a `w x h` footprint anchored at (ax,ay) is Clear + in-bounds. */
function footprintClear(map: LoadedMap, ax: number, ay: number, w: number, h: number): boolean {
  const { width, height, sim } = map;
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const x = ax + dx;
      const y = ay + dy;
      if (x < 0 || y < 0 || x >= width || y >= height) return false;
      if (sim.cells[y * width + x] !== Terrain.Clear) return false;
    }
  }
  return true;
}

/**
 * Find an MCV cell near (cx,cy) whose whole DEPLOY FOOTPRINT (the Con Yard's `w x h`
 * centered on the MCV via deployAnchorFor) is Clear — so the spawned MCV can actually
 * deploy. Spirals outward deterministically. Falls back to the nearest passable cell.
 */
export function deployableCellFor(
  map: LoadedMap,
  cx: number,
  cy: number,
  w: number,
  h: number,
): { x: number; y: number } {
  const fits = (mx: number, my: number): boolean => {
    const a = deployAnchorFor(mx, my, w, h);
    return footprintClear(map, a.x, a.y, w, h);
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
  return nearestPassableCell(map, cx, cy);
}

/**
 * Compute the two MCV spawn points from the map's waypoints. Waypoint 0 -> player 0,
 * waypoint 1 -> player 1. Each MCV is placed where its Con Yard deploy footprint fits
 * (so D actually works), spiralling out from the waypoint. Falls back to map
 * quarter/three-quarter centers if a waypoint is missing.
 */
export function spawnPointsFor(map: LoadedMap, rules: SimGameRules): SpawnPoint[] {
  const wp = (n: number): { x: number; y: number } => {
    const w = map.waypoints.find((p) => p.number === n);
    if (w) return { x: w.x, y: w.y };
    // Fallback: quarter points of the grid.
    const fx = n === 0 ? map.width * 0.33 : map.width * 0.66;
    const fy = n === 0 ? map.height * 0.66 : map.height * 0.33;
    return { x: Math.round(fx), y: Math.round(fy) };
  };
  const conYard = rules.units.get('SMCV')?.deploysInto;
  const fnd = conYard ? rules.buildings.get(conYard)?.foundation : undefined;
  const out: SpawnPoint[] = [];
  for (let p = 0; p < PLAYER_COUNT; p++) {
    const base = wp(p);
    const cell = fnd
      ? deployableCellFor(map, base.x, base.y, fnd.w, fnd.h)
      : nearestPassableCell(map, base.x, base.y);
    out.push({ player: p, cellX: cell.x, cellY: cell.y });
  }
  return out;
}

/** The built sandbox: the world plus the resolved spawn points (for the camera). */
export interface Sandbox {
  readonly world: World;
  readonly spawns: SpawnPoint[];
}

/**
 * Build the sandbox World and spawn both players' MCVs via a first-tick order batch.
 * The MCV hp is taken from the rules' SMCV strength. Returns the world already
 * advanced ONE tick (the spawn tick), so tick starts at 1 with both MCVs present.
 */
export function buildSandbox(map: LoadedMap, rules: SimGameRules): Sandbox {
  const world = createWorld({
    map: map.sim,
    seed: 0x5150,
    playerCount: PLAYER_COUNT,
    startingCredits: STARTING_CREDITS,
    rules,
    oreByCell: map.oreByCell,
  });

  const spawns = spawnPointsFor(map, rules);
  const mcvHp = rules.units.get(MCV_TYPE)?.strength ?? 1000;

  const drafts: OrderDraft[] = spawns.map((s) => ({
    kind: OrderKind.SpawnEntity as const,
    playerIndex: s.player,
    typeName: MCV_TYPE,
    cellX: s.cellX,
    cellY: s.cellY,
    facing: s.player === 0 ? 0 : 32768, // face roughly toward map center
    hp: mcvHp,
  }));

  advance(world, withOrderIndices(drafts));
  return { world, spawns };
}

/**
 * Assign sequential per-player orderIndex values to a draft batch. Mirrors the sim's
 * withOrderIndices but kept local so the client owns its submission ordering (the sim
 * exports one too; we re-implement the trivial grouping to avoid depending on its
 * exact export surface for this hot path).
 */
export function withOrderIndices(drafts: readonly OrderDraft[]): Order[] {
  const perPlayer = new Map<number, number>();
  const out: Order[] = [];
  for (const d of drafts) {
    const idx = perPlayer.get(d.playerIndex) ?? 0;
    perPlayer.set(d.playerIndex, idx + 1);
    out.push({ ...d, orderIndex: idx } as Order);
  }
  return out;
}

/**
 * A READ-ONLY WorldView over a sim World for the renderer. Exposes deterministic
 * entity iteration + type-name resolution and nothing that could mutate the sim.
 */
export function worldView(world: World): WorldView {
  return {
    *entitiesInOrder(): Iterable<EntityView> {
      for (const e of world.entities.valuesInOrder()) {
        yield e as unknown as EntityView;
      }
    },
    typeName(typeId: number): string | undefined {
      return world.types.nameOf(typeId);
    },
    // The RENDER clock for Stage-3 animation (walk cycle, buildup). Reading
    // world.tick is a READ — the renderer never writes the sim — so it is
    // deterministic-safe and adds no sim coupling.
    tick(): number {
      return world.tick;
    },
    // Cargo of a harvester entity id for the render layer's cargo-pip row (selected harvesters).
    // READ-ONLY: reads the existing economy harvester-state map directly rather than calling
    // harvesterStateOf (which would CREATE a zeroed record as a side effect — a sim mutation the
    // render view must never cause). A non-harvester id (no record) returns undefined -> no pips.
    harvesterCargo(entityId: number): number | undefined {
      return world.game.global.harvesters.get(entityId)?.cargo;
    },
    // The LIVE per-cell ore grid for the main-view ore decal (so mined-out / regrown fields
    // track the world instead of the frozen load-time snapshot the minimap already tracks).
    // READ-ONLY: returns the sim's grid by reference; the renderer only reads it to set vertex alpha.
    oreGrid(): Uint16Array | undefined {
      return world.game.global.oreByCell;
    },
  } as WorldView;
}

/** True if an entity is a live building of the given owner (for HUD/factory scan). */
export function isLiveOwned(e: Entity, owner: number): boolean {
  return e.owner === owner && e.state !== 2 /* Dead */;
}
