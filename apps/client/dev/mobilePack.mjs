// Build the mobile distribution entirely from Vanguard's Original content.
// Invoked at build time by vite-node. No installed game or server is used.
import { createAssetHandler } from './assetPlugin.ts';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const base = fileURLToPath(new URL('../public/', import.meta.url));
const dst = fileURLToPath(new URL('../site-static/', import.meta.url));
mkdirSync(join(dst, 'audio'), { recursive: true });
const handler = createAssetHandler(undefined);
const chunks = [],
  index = {};
let offset = 0;
async function add(name, path = name, optional = false) {
  let bytes = await new Promise((end, reject) => {
    handler(
      { url: '/' + path, headers: {} },
      {
        statusCode: 200,
        setHeader() {},
        end(data) {
          if (this.statusCode === 404 && optional) return end(null);
          if (this.statusCode !== 200)
            return reject(Error(path + ' ' + this.statusCode + ' ' + String(data).slice(0, 150)));
          end(Buffer.from(data));
        },
      }
    );
  });
  if (!bytes) return;
  // Apply the same pacing and initial line of sight to both sides.
  if (name === 'rules') {
    const rules = JSON.parse(bytes);
    rules.general.buildSpeedFx = 24576;
    rules.units.SMCV.sight = 13;
    rules.buildings.NACNST.sight = 13;
    bytes = Buffer.from(JSON.stringify(rules));
  }
  if (name.startsWith('map/')) {
    const m = JSON.parse(bytes),
      { width, height } = m;
    const wood = ['TREE01', 'TREE05', 'TREE10', 'TREE13', 'TREE28'];
    for (let y = 1; y < height - 1; y++)
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        if (m.tileNum[i] || m.cells[i] || m.oreByCell[i]) continue;
        const wave =
          Math.sin((x + 1) * 0.49 + y * 0.2) +
          Math.cos(y * 0.44 - x * 0.19) +
          Math.sin(y * 0.8 + x * 0.72) * 0.27;
        const nearBase = Math.min(...m.startWaypoints.map((p) => Math.hypot(x - p.x, y - p.y)));
        if (nearBase < 3.6) {
          m.tileNum[i] = 102;
          m.subTile[i] = 0;
        } else if (wave > (name.endsWith('plains') ? -0.61 : 0.69)) {
          m.tileNum[i] = 101;
          m.subTile[i] = 0;
          const seed = Math.abs(Math.sin(x * 392 + y * 738) * 52398) % 1;
          if (nearBase > 5.6 && wave > 1.39 && seed < 0.41)
            m.terrain.push({ type: wood[Math.floor(seed * 12)], x, y });
        } else if (wave < -1.11) {
          m.tileNum[i] = 100;
          m.subTile[i] = 0;
        }
      }
    bytes = Buffer.from(JSON.stringify(m));
  }
  // Encode the large RGBA sheets separately. Bodies with masks or turrets stay lossless.
  if (name.startsWith('sprite/') && bytes.length > 80000) {
    const nl = bytes.indexOf(10),
      meta = JSON.parse(bytes.subarray(0, nl));
    if (meta.colorBytes === bytes.length - nl - 1 && !meta.maskBytes && !meta.turret) {
      const pam = Buffer.from(
        [
          'P7',
          'WIDTH ' + meta.atlasWidth,
          'HEIGHT ' + meta.atlasHeight,
          'DEPTH 4',
          'MAXVAL 255',
          'TUPLTYPE RGB_ALPHA',
          'ENDHDR',
          '',
        ].join('\n')
      );
      const temp = mkdtempSync(join(tmpdir(), 'vg-pack-'));
      let webp;
      try {
        const tile = join(temp, 'atlas.pam');
        writeFileSync(tile, Buffer.concat([pam, bytes.subarray(nl + 1)]));
        webp = execFileSync('cwebp', ['-quiet', '-q', '92', tile, '-o', '-'], { maxBuffer: 10e6 });
      } finally {
        rmSync(temp, { recursive: true, force: true });
      }
      bytes = Buffer.concat([Buffer.from('W'), bytes.subarray(0, nl + 1), webp]);
    }
  }
  chunks.push(bytes);
  index[name] = [offset, bytes.length];
  offset += bytes.length;
  return bytes;
}
for (const key of ['rules', 'ai', 'maps', 'audio/manifest']) await add(key);
const rules = JSON.parse(readFileSync(base + 'free/rules.json'));
const theaters = new Set(),
  props = new Set();
for (const stem of JSON.parse(readFileSync(base + 'free/maps/manifest.json')).maps) {
  const map = JSON.parse(await add('map/' + stem));
  theaters.add(map.theater);
  for (const o of map.terrain) props.add(o.type.toUpperCase());
}
for (const t of theaters) await add('terrain/' + t);
for (const k of props) await add('terrainobj/' + k);
for (const name of [...Object.keys(rules.buildings), ...Object.keys(rules.units)]) {
  await add('sprite/techno/' + name);
  if (name !== 'NACNST') await add('cameo/' + name, 'cameo/' + name + '?format=img');
}
for (const key of ['flash', 'impactSmall', 'impactLarge', 'explosionBig'])
  await add('sprite/effect/' + key);
const header = Buffer.from(JSON.stringify(index) + '\n');
const pack = gzipSync(Buffer.concat([header, ...chunks]), { level: 9 });
writeFileSync(dst + 'field.bin', pack);
console.log('Packed', chunks.length, 'resources', offset, '→', pack.length, 'bytes.');
for (const sub of ['', 'music/'])
  for (const name of readdirSync(base + 'hd/audio/' + sub)) {
    if (name.endsWith('.wav')) copyFileSync(base + 'hd/audio/' + sub + name, dst + 'audio/' + name);
  }
copyFileSync(base + 'chrome/damage.png', dst + 'damage.png');
copyFileSync(base + 'favicon.png', dst + 'favicon.png');
execFileSync('cwebp', ['-quiet', '-q', '84', base + 'chrome/title.png', '-o', dst + 'cover.webp']);

// Compact tactical briefing thumbnails drawn from actual board and spawn positions.
import { encodePng } from './png.ts';
for (const [i, key] of ['provinggrounds', 'plains', 'straits'].entries()) {
  const m = JSON.parse(readFileSync(base + 'free/maps/' + key + '.json'));
  const size = 256,
    rgba = new Uint8Array(4 * size * size);
  const baseColor = [
    [147, 117, 76],
    [92, 119, 75],
    [103, 120, 91],
  ][i];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const ix = (y >> 2) * 64 + (x >> 2),
        w = m.cells[ix] === 2;
      const jitter = Math.sin(234.23 * x + 56.264 * y) * 53497;
      let delta =
        9 * Math.sin((x - y + i * 30) / 11) +
        10 * Math.cos(y / 19 + x / 13) +
        7 * Math.sin(x / 5) * Math.sin(y / 10) +
        (jitter % 1) * 24;
      if (x % 32 === 0 || y % 32 === 0) delta += 25;
      const t = m.oreByCell[ix]
        ? [239, 194, 60]
        : w
        ? [38, 100, 131]
        : m.cells[ix] === 1
        ? [47, 55, 42]
        : baseColor;
      let col = t.map((v) => Math.min(255, Math.max(0, v + delta)));
      for (const p of m.startWaypoints) {
        const d = Math.hypot(x - (p.x * 4 + 2), y - (p.y * 4 + 2));
        if (d < 16)
          col =
            d < 9
              ? p.number === 0
                ? [248, 62, 42]
                : [43, 157, 253]
              : d < 12
              ? [255, 239, 200]
              : [18, 24, 22];
      }
      rgba.set([...col, 255], 4 * (y * size + x));
    }
  writeFileSync(join(dst, key + '.png'), encodePng(rgba, size, size));
}
