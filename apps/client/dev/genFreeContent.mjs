// Generator for the committed FREE-MODE game data (apps/client/public/free/).
//
// Writes the ORIGINAL-AUTHORED rules, AI, and starter map the dev server serves when
// no Red Alert 2 install is mounted (free mode). Run with:
//
//   node apps/client/dev/genFreeContent.mjs
//
// Everything here is authored for this project: the numbers are chosen to give a
// balanced, playable Soviet-style slice, NOT copied from EA's rulesmd/aimd/maps. The
// slice techno ids (NAPOWR, HTNK, E2, ...) are used only as stable identifiers, matching
// the ids the sim + client already register. Re-run after editing to refresh the files.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CLIENT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const FREE_DIR = join(CLIENT_DIR, 'public', 'free');
const MAPS_DIR = join(FREE_DIR, 'maps');
const WATER_MANIFEST = join(CLIENT_DIR, 'public', 'hd', 'ground', 'water.json');

// Free WATER family tileNum convention — MUST match freeContent.ts FREE_WATER_TILE_NUM /
// FREE_SHORE_TILE_BASE (deep water at 10; the 8 shore diamonds at 20+i in water.json order).
const FREE_WATER_TILE_NUM = 10;
const FREE_SHORE_TILE_BASE = 20;
const TERRAIN_WATER = 2; // @vanguard/sim Terrain.Water — impassable to ground, no sim change.

/**
 * Read the committed water.json to map a shore DIRECTION name to its tileNum. The order of the
 * `shores` array is the single source of truth (freeContent.ts assigns tileNum = base + index in
 * the same order). Returns {} when no water art is committed (Straits then renders water cells via
 * the clear fallback, but they stay Terrain.Water so passability is identical).
 */
function shoreTileNums(theater) {
  if (!existsSync(WATER_MANIFEST)) return {};
  try {
    const m = JSON.parse(readFileSync(WATER_MANIFEST, 'utf8'));
    const entry = m[theater];
    if (!entry || !Array.isArray(entry.shores)) return {};
    const out = {};
    entry.shores.forEach((s, i) => {
      out[s.dir] = FREE_SHORE_TILE_BASE + i;
    });
    return out;
  } catch {
    return {};
  }
}

// Q16.16 fixed-point helper (value * 65536, rounded) for the fractional rules fields.
const fx = (v) => Math.round(v * 65536);

// The sim resolves weapon/warhead/projectile refs through canonType (UPPERCASE) — see
// @vanguard/sim getWeaponDef/getWarheadDef/getProjectileDef. So EVERY combat name AND the
// refs to it MUST be canonical uppercase, exactly as retail's toSimRules(canonType) emits;
// otherwise the lookup misses at runtime and the unit reads as "unarmed" (no combat). We
// author the ids uppercase and canon() every cross-reference so the served rules resolve.
const canon = (s) => (s ? String(s).toUpperCase() : s);

// Armor class indices (mirrors @vanguard/sim ARMOR_CLASSES): 0 none, 3 light, 5 heavy,
// 6 wood, 8 concrete. versesByArmor rows are integer percents, length 11.
const VERSES_LEN = 11;
const verses = (obj) => {
  const row = new Array(VERSES_LEN).fill(obj.default ?? 100);
  for (const [k, v] of Object.entries(obj)) {
    if (k === 'default') continue;
    row[Number(k)] = v;
  }
  return row;
};

// ---------------------------------------------------------------------------
// RULES (WireRules shape: general + record maps the client rebuilds into Maps)
// ---------------------------------------------------------------------------

const NO_PREREQ = [];
const building = (o) => ({
  typeName: o.typeName,
  cost: o.cost,
  strength: o.strength,
  power: o.power ?? 0,
  powered: o.powered ?? false,
  storage: o.storage ?? 0,
  foundation: o.foundation,
  buildCat: o.buildCat ?? '',
  adjacentRange: o.adjacentRange ?? 2,
  factoryKind: o.factoryKind ?? 'none',
  sight: o.sight ?? 5,
  isBaseNormal: o.isBaseNormal ?? true,
  isConYard: o.isConYard ?? false,
  isRefinery: o.isRefinery ?? false,
  freeUnit: o.freeUnit ?? '',
  techLevel: o.techLevel,
  prerequisites: o.prerequisites ?? NO_PREREQ,
  buildTimeMultiplierFx: fx(o.buildTime ?? 1),
  armor: o.armor ?? 8,
  primaryWeapon: canon(o.primaryWeapon ?? ''),
  secondaryWeapon: canon(o.secondaryWeapon ?? ''),
});

const unit = (o) => ({
  typeName: o.typeName,
  cost: o.cost,
  strength: o.strength,
  speed: o.speed,
  sight: o.sight ?? 5,
  techLevel: o.techLevel,
  prerequisites: o.prerequisites ?? NO_PREREQ,
  buildTimeMultiplierFx: fx(o.buildTime ?? 1),
  isInfantry: o.isInfantry ?? false,
  hasTurret: o.hasTurret ?? false,
  ...(o.rot !== undefined ? { rot: o.rot } : {}),
  ...(o.deploysInto ? { deploysInto: o.deploysInto } : {}),
  isHarvester: o.isHarvester ?? false,
  ...(o.harvesterCapacity !== undefined ? { harvesterCapacity: o.harvesterCapacity } : {}),
  armor: o.armor ?? 5,
  primaryWeapon: canon(o.primaryWeapon ?? ''),
  secondaryWeapon: canon(o.secondaryWeapon ?? ''),
  guardRangeLeptons: o.guardRange ? o.guardRange * 256 : 0,
  vetHasRof: o.vetHasRof ?? false,
  eliteHasRof: o.eliteHasRof ?? false,
  vetHasStronger: o.vetHasStronger ?? false,
  eliteHasStronger: o.eliteHasStronger ?? false,
  vetHasFirepower: o.vetHasFirepower ?? false,
  eliteHasFirepower: o.eliteHasFirepower ?? false,
  vetHasFaster: o.vetHasFaster ?? false,
  eliteHasFaster: o.eliteHasFaster ?? false,
});

const weapon = (o) => ({
  name: canon(o.name),
  damage: o.damage,
  rof: o.rof,
  rangeLeptons: o.range * 256,
  minRangeLeptons: 0,
  burst: o.burst ?? 1,
  warhead: canon(o.warhead),
  projectile: canon(o.projectile),
});

// Buildings — a compact Soviet-style base slice with original economy numbers.
const buildings = [
  building({ typeName: 'NACNST', cost: 2500, strength: 1200, foundation: { w: 3, h: 3 }, factoryKind: 'building', isConYard: true, techLevel: -1, buildCat: 'Tech', sight: 6, adjacentRange: 3 }),
  building({ typeName: 'NAPOWR', cost: 750, strength: 700, power: 160, foundation: { w: 2, h: 2 }, techLevel: 1, buildCat: 'Power', prerequisites: [['NACNST']] }),
  building({ typeName: 'NAREFN', cost: 2000, strength: 950, power: -40, storage: 1600, foundation: { w: 3, h: 2 }, isRefinery: true, freeUnit: 'HARV', techLevel: 1, buildCat: 'Resource', prerequisites: [['NAPOWR']] }),
  building({ typeName: 'NAHAND', cost: 550, strength: 800, power: -20, foundation: { w: 2, h: 2 }, factoryKind: 'infantry', techLevel: 2, buildCat: 'Infantry', prerequisites: [['NAPOWR']] }),
  building({ typeName: 'NAWEAP', cost: 2000, strength: 1000, power: -50, foundation: { w: 3, h: 3 }, factoryKind: 'vehicle', techLevel: 2, buildCat: 'Vehicle', prerequisites: [['NAREFN']] }),
  building({ typeName: 'NARADR', cost: 1000, strength: 750, power: -50, foundation: { w: 2, h: 2 }, techLevel: 3, buildCat: 'Tech', prerequisites: [['NAREFN']] }),
  building({ typeName: 'NALASR', cost: 700, strength: 600, power: -30, powered: true, foundation: { w: 1, h: 1 }, techLevel: 2, buildCat: 'Combat', primaryWeapon: 'SentryGun', armor: 8, prerequisites: [['NAPOWR']] }),
];

// Units — one infantry, the MCV, a harvester, and a turreted battle tank.
const units = [
  unit({ typeName: 'E2', cost: 120, strength: 110, speed: 5, isInfantry: true, techLevel: 2, sight: 4, armor: 6, primaryWeapon: 'Rifle', guardRange: 5, prerequisites: [['NAHAND']], rot: 20 }),
  unit({ typeName: 'SMCV', cost: 2500, strength: 800, speed: 4, deploysInto: 'NACNST', techLevel: 2, sight: 5, armor: 5, prerequisites: [['NAWEAP']], rot: 5 }),
  unit({ typeName: 'HARV', cost: 1300, strength: 1000, speed: 5, isHarvester: true, harvesterCapacity: 40, techLevel: 1, sight: 4, armor: 5, hasTurret: true, prerequisites: [['NAREFN']], rot: 5 }),
  unit({ typeName: 'HTNK', cost: 850, strength: 420, speed: 6, hasTurret: true, techLevel: 2, sight: 5, armor: 5, primaryWeapon: 'TankCannon', guardRange: 6, buildTime: 1.2, prerequisites: [['NAWEAP']], rot: 5, vetHasFirepower: true, vetHasRof: true, eliteHasFaster: true }),
];

const weapons = [
  weapon({ name: 'Rifle', damage: 18, rof: 18, range: 4, warhead: 'SmallArms', projectile: 'Bullet' }),
  weapon({ name: 'SentryGun', damage: 28, rof: 14, range: 5, warhead: 'ArmorPiercing', projectile: 'Bullet' }),
  weapon({ name: 'TankCannon', damage: 55, rof: 42, range: 5, warhead: 'ArmorPiercing', projectile: 'Shell' }),
];

const warheads = [
  // Armor 8 (buildings) is 8%, NOT 5: the sim floors damage with no minimum-1 clamp, so
  // Rifle(18) x 5% = floor(0.9) = 0 made every structure LITERALLY IMMUNE to the slice's only
  // infantry (r5 cycle-2 P1: a conscript force could siege a base forever with zero progress,
  // and the NALASR sentry could never be killed by infantry). 18 x 8% = 1 damage per shot keeps
  // buildings extremely rifle-resistant (NACNST 1200 hp = 1200 shots) without the degenerate
  // immunity. Every free shooter-vs-building pair must deal >= 1 damage; locked in freeBoot.
  { name: 'SMALLARMS', versesByArmor: verses({ default: 90, 3: 45, 5: 12, 6: 100, 8: 8 }), spreadLeptons: 0, cellSpreadLeptons: 0 },
  { name: 'ARMORPIERCING', versesByArmor: verses({ default: 100, 0: 70, 5: 85, 6: 60, 8: 55 }), spreadLeptons: 128, cellSpreadLeptons: 64 },
];

const projectiles = [
  { name: 'BULLET', inviso: true, arcing: false, rot: 0 },
  { name: 'SHELL', inviso: false, arcing: false, rot: 0 },
];

const general = {
  buildSpeedFx: fx(0.9),
  refundPercent: 50,
  growthRateFx: fx(2),
  tiberiumGrows: true,
  oreValuePerBail: 22,
  baseUnit: 'SMCV',
  harvesterUnit: 'HARV',
  veteranRatioFx: fx(3),
  veteranCombatFx: fx(1.1),
  veteranSpeedFx: fx(1.2),
  veteranArmorFx: fx(1.5),
  veteranRofFx: fx(0.75),
  lowPowerPenaltyModifierFx: fx(1),
  minLowPowerProductionSpeedFx: fx(0.5),
  maxLowPowerProductionSpeedFx: fx(0.8),
  multipleFactoryFx: fx(0.8),
};

const toRecord = (list) => Object.fromEntries(list.map((d) => [d.typeName ?? d.name, d]));

const rules = {
  general,
  buildings: toRecord(buildings),
  units: toRecord(units),
  weapons: toRecord(weapons),
  warheads: toRecord(warheads),
  projectiles: toRecord(projectiles),
};

// ---------------------------------------------------------------------------
// AI (original TaskForces / ScriptTypes / TeamTypes over the buildable slice)
// ---------------------------------------------------------------------------

const AI_INI = `; ORIGINAL free-mode AI data (authored for this project — not an EA aimd.ini copy).
; The skirmish bot filters these TaskForces to the buildable slice and produces them.

[TaskForces]
0=RushTanks
1=GuardPair
2=ScoutInf

[RushTanks]
Name=Rhino Rush
Group=-1
0=3,HTNK

[GuardPair]
Name=Base Guard
Group=-1
0=2,HTNK
1=2,E2

[ScoutInf]
Name=Conscript Scout
Group=-1
0=4,E2

[ScriptTypes]
0=AttackScript
1=GuardScript

[AttackScript]
Name=Attack Enemy Base
0=0,50
1=3,1

[GuardScript]
Name=Hold Position
0=1,10

[TeamTypes]
0=AttackTeam
1=GuardTeam
2=ScoutTeam

[AttackTeam]
Name=Armored Assault
TaskForce=RushTanks
Script=AttackScript
Priority=7
Max=3
TechLevel=2
House=<none>

[GuardTeam]
Name=Base Defense
TaskForce=GuardPair
Script=GuardScript
Priority=5
Max=2
TechLevel=2
IsBaseDefense=yes
House=<none>

[ScoutTeam]
Name=Recon
TaskForce=ScoutInf
Script=AttackScript
Priority=3
Max=2
TechLevel=1
House=<none>
`;

// ---------------------------------------------------------------------------
// MAP (SerializedMap shape: a flat 64x64 temperate arena over the free clear ground)
// ---------------------------------------------------------------------------

const FREE_CLEAR_TILE_NUM = 0; // must match freeContent.ts FREE_CLEAR_TILE_NUM

function makeMap() {
  const W = 64;
  const H = 64;
  const n = W * H;
  const cells = new Array(n).fill(0); // 0 = Clear (walkable)
  const oreByCell = new Array(n).fill(0);
  const tileNum = new Array(n).fill(FREE_CLEAR_TILE_NUM);
  const subTile = new Array(n).fill(0);
  const heightLevel = new Array(n).fill(0);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      // Solid 1-cell blocked border so units stay on the arena.
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) cells[i] = 1;
      // Clear ground everywhere: vary the sub-tile like the retail clear substitution.
      subTile[i] = (x & 3) + ((y & 3) << 2);
    }
  }

  // Two ore fields, one near each start, so both economies can run.
  const orePatch = (cx, cy, r, amount) => {
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) {
        if (x <= 0 || y <= 0 || x >= W - 1 || y >= H - 1) continue;
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy > r * r) continue;
        oreByCell[y * W + x] = amount;
      }
    }
  };
  orePatch(24, 20, 4, 60);
  orePatch(40, 44, 4, 60);

  const startWaypoints = [
    { number: 0, x: 14, y: 14 },
    { number: 1, x: 50, y: 50 },
  ];

  // A scatter of neutral tree decorations (types with committed HD prop art).
  const treeTypes = ['TREE01', 'TREE05', 'TREE10', 'TREE28'];
  const treeCells = [
    [10, 32], [20, 40], [32, 10], [32, 54], [44, 24], [54, 34], [28, 30], [38, 34],
  ];
  const terrain = treeCells.map(([x, y], i) => ({ type: treeTypes[i % treeTypes.length], x, y }));
  clearOreUnderTerrain(oreByCell, terrain, W);

  return { width: W, height: H, cells, oreByCell, theater: 'temperate', tileNum, subTile, heightLevel, startWaypoints, terrain };
}

// Terrain objects (trees, rocks) block their cell via the client's passability pipeline, so
// ore authored under one can never be harvested: the sim keeps nominating the cell to
// harvesters, they blacklist it and idle, and the minimap tints it gold forever (r5 cycle-3
// P3: provinggrounds' contested patch overlapped its centre tree pair — the map's only
// late-game regrowth fed two permanently dead cells). Every map maker must strip ore from
// object cells before returning; locked by the no-ore-under-terrain census in freeMode.test.ts.
function clearOreUnderTerrain(oreByCell, terrain, W) {
  for (const t of terrain) oreByCell[t.y * W + t.x] = 0;
}

// ---------------------------------------------------------------------------
// MAP: "Proving Grounds" — a POINT-SYMMETRIC 64x64 temperate 2-player arena.
//
// The flagship free skirmish map. Everything is placed under a 180-degree rotation about
// the map centre so the two starts are perfectly mirror-fair: each player gets an identical
// corner base pocket, a mirrored ore field beside it, a shared neutral ore field on the
// centre diagonal, and a symmetric tree line framing the middle. Flat clear ground (free
// clear tile 0) with a blocked border — no cliffs/slopes/water, so the committed HD ground
// families fully cover it. Original layout (no retail map copied). Starts sit ~34 cells
// apart on the main diagonal — close enough for decisive bot-vs-bot clashes in a short window.
// ---------------------------------------------------------------------------

function makeProvingGrounds() {
  const W = 64;
  const H = 64;
  const n = W * H;
  const cells = new Array(n).fill(0);
  const oreByCell = new Array(n).fill(0);
  const tileNum = new Array(n).fill(FREE_CLEAR_TILE_NUM);
  const subTile = new Array(n).fill(0);
  const heightLevel = new Array(n).fill(0);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) cells[i] = 1;
      subTile[i] = (x & 3) + ((y & 3) << 2);
    }
  }

  // Point-symmetric mirror of a cell about the centre (W-1-x, H-1-y).
  const mir = (x, y) => [W - 1 - x, H - 1 - y];

  const orePatch = (cx, cy, r, amount) => {
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) {
        if (x <= 0 || y <= 0 || x >= W - 1 || y >= H - 1) continue;
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy > r * r) continue;
        oreByCell[y * W + x] = amount;
      }
    }
  };
  // Base-side ore beside each start (mirrored), plus a contested field straddling the centre.
  const baseOre = [24, 24];
  orePatch(baseOre[0], baseOre[1], 4, 70);
  orePatch(...mir(baseOre[0], baseOre[1]), 4, 70);
  // Central field: drawn as a patch AND its point-mirror so the union is exactly symmetric
  // (W/H are even, so no single cell is the true centre).
  orePatch(32, 32, 4, 45);
  orePatch(...mir(32, 32), 4, 45);

  // Diagonal starts ~38 cells apart, each with room for a base in its corner pocket.
  const startWaypoints = [
    { number: 0, x: 18, y: 18 },
    { number: 1, x: 45, y: 45 },
  ];

  // A point-symmetric tree line framing the middle (types with committed HD prop art).
  const treeTypes = ['TREE01', 'TREE05', 'TREE10', 'TREE28', 'TREE13'];
  const half = [
    [26, 12], [12, 26], [30, 22], [22, 30], [8, 40], [40, 8], [34, 34],
  ];
  const terrain = [];
  half.forEach(([x, y], i) => {
    const type = treeTypes[i % treeTypes.length];
    terrain.push({ type, x, y });
    const [mx, my] = mir(x, y);
    terrain.push({ type, x: mx, y: my });
  });
  clearOreUnderTerrain(oreByCell, terrain, W);

  return { width: W, height: H, cells, oreByCell, theater: 'temperate', tileNum, subTile, heightLevel, startWaypoints, terrain };
}

// ---------------------------------------------------------------------------
// MAP: "Straits" — a POINT-SYMMETRIC 64x64 temperate 2-player map split by a vertical
// WATER CHANNEL, crossed by exactly TWO land bridges.
//
// Exercises the free WATER family: the channel cells are Terrain.Water (impassable to ground
// — the sim already treats code 2 as blocked, no sim change) rendered with the committed deep-
// water diamond; the two horizontal land bridges are the ONLY crossings, so the sim must path
// around the water to the bridges. A sand-beach SHORE ring (the 8-direction transition diamonds)
// frames every water/land boundary. Each player starts on their own bank with a mirrored ore
// field. Original layout. Point-symmetric under 180-degree rotation about the map centre.
// ---------------------------------------------------------------------------

// Channel geometry (shared by the generator + the boot test's expectations).
const STRAITS = {
  W: 64,
  H: 64,
  channelLeft: 30, // inclusive
  channelRight: 33, // inclusive (4-wide channel)
  bridges: [
    { top: 18, bottom: 20 }, // 3-row land bridge
    { top: 43, bottom: 45 }, // its point-mirror (H-1-r)
  ],
};

function makeStraits() {
  const { W, H, channelLeft, channelRight } = STRAITS;
  const n = W * H;
  const cells = new Array(n).fill(0);
  const oreByCell = new Array(n).fill(0);
  const tileNum = new Array(n).fill(FREE_CLEAR_TILE_NUM);
  const subTile = new Array(n).fill(0);
  const heightLevel = new Array(n).fill(0);
  const shore = shoreTileNums('temperate');

  const inChannelCol = (x) => x >= channelLeft && x <= channelRight;
  const onBridge = (y) => STRAITS.bridges.some((b) => y >= b.top && y <= b.bottom);

  // Pass 1: border + water channel (minus the bridge rows).
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) {
        cells[i] = 1; // blocked border
        continue;
      }
      if (inChannelCol(x) && !onBridge(y)) {
        cells[i] = TERRAIN_WATER;
        tileNum[i] = FREE_WATER_TILE_NUM;
        subTile[i] = 0;
      } else {
        // Plain clear land: vary the sub-tile like the retail clear substitution.
        subTile[i] = (x & 3) + ((y & 3) << 2);
      }
    }
  }

  // Pass 2: assign the SHORE transition diamond to each Clear land cell touching water. The
  // dir names the side/vertex the water is on. Orthogonal water wins (a full diamond edge:
  // E/W/N/S); else a diagonal-only water neighbour floods one vertex (NE/SE/SW/NW).
  const isWater = (x, y) => x >= 0 && y >= 0 && x < W && y < H && cells[y * W + x] === TERRAIN_WATER;
  const setShore = (i, dir) => {
    const tn = shore[dir];
    if (tn !== undefined) {
      tileNum[i] = tn;
      subTile[i] = 0;
    }
  };
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (cells[i] !== 0) continue; // only clear land gets a beach
      const E = isWater(x + 1, y), Wt = isWater(x - 1, y), S = isWater(x, y + 1), N = isWater(x, y - 1);
      if (E) setShore(i, 'E');
      else if (Wt) setShore(i, 'W');
      else if (N) setShore(i, 'N');
      else if (S) setShore(i, 'S');
      else if (isWater(x + 1, y - 1)) setShore(i, 'NE');
      else if (isWater(x + 1, y + 1)) setShore(i, 'SE');
      else if (isWater(x - 1, y + 1)) setShore(i, 'SW');
      else if (isWater(x - 1, y - 1)) setShore(i, 'NW');
    }
  }

  // Mirrored base ore beside each start bank (well clear of the water).
  const mir = (x, y) => [W - 1 - x, H - 1 - y];
  const orePatch = (cx, cy, r, amount) => {
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) {
        if (x <= 0 || y <= 0 || x >= W - 1 || y >= H - 1) continue;
        if (cells[y * W + x] !== 0) continue; // never place ore on water/border
        const dx = x - cx, dy = y - cy;
        if (dx * dx + dy * dy > r * r) continue;
        oreByCell[y * W + x] = amount;
      }
    }
  };
  orePatch(16, 20, 4, 70);
  orePatch(...mir(16, 20), 4, 70);

  // Starts: one per bank (west / east), near a bridge so the bots can reach each other.
  const startWaypoints = [
    { number: 0, x: 12, y: 24 },
    { number: 1, x: 51, y: 39 },
  ];

  // A point-symmetric tree line on the banks (types with committed HD prop art), kept off water.
  const treeTypes = ['TREE01', 'TREE05', 'TREE10', 'TREE28'];
  const half = [
    [10, 40], [20, 12], [22, 50], [8, 54],
  ];
  const terrain = [];
  half.forEach(([x, y], k) => {
    if (cells[y * W + x] !== 0) return;
    const type = treeTypes[k % treeTypes.length];
    terrain.push({ type, x, y });
    const [mx, my] = mir(x, y);
    if (cells[my * W + mx] === 0) terrain.push({ type, x: mx, y: my });
  });
  clearOreUnderTerrain(oreByCell, terrain, W);

  return { width: W, height: H, cells, oreByCell, theater: 'temperate', tileNum, subTile, heightLevel, startWaypoints, terrain };
}

// ---------------------------------------------------------------------------
// Emit
// ---------------------------------------------------------------------------

mkdirSync(MAPS_DIR, { recursive: true });
writeFileSync(join(FREE_DIR, 'rules.json'), JSON.stringify(rules, null, 2) + '\n');
writeFileSync(join(FREE_DIR, 'ai.ini'), AI_INI);
writeFileSync(join(MAPS_DIR, 'plains.json'), JSON.stringify(makeMap()) + '\n');
writeFileSync(join(MAPS_DIR, 'provinggrounds.json'), JSON.stringify(makeProvingGrounds()) + '\n');
writeFileSync(join(MAPS_DIR, 'straits.json'), JSON.stringify(makeStraits()) + '\n');
// Proving Grounds is the flagship (default fallback) map; plains + straits are the alternatives.
writeFileSync(
  join(MAPS_DIR, 'manifest.json'),
  JSON.stringify({ default: 'provinggrounds', maps: ['provinggrounds', 'plains', 'straits'] }, null, 2) + '\n',
);

console.log('wrote free rules.json, ai.ini, maps/{plains,provinggrounds,straits}.json, maps/manifest.json to', FREE_DIR);
