// CLASSIC-PURE asset-mode locks.
//
// The asset slice is BINARY and decided by the mode selector ALONE:
//   * CLASSIC (install mounted, no ?assets=free): EVERY served asset comes from the
//     user's retail RA2 install. Committed art under apps/client/public/hd/* must
//     never be served or merged into a classic response — sprites, cameos, props,
//     effects, terrain, audio manifest, and WAVs alike.
//   * FREE (?assets=free, or no install): everything committed/original (unchanged).
//
// Two tiers:
//   1. PORTABLE (no RA2_DIR): a handler configured with a BOGUS install dir proves the
//      classic branch never falls back to committed art — a classic request for a
//      committed-only asset must ERROR (the install is unreadable) rather than serve
//      the committed bytes, while the same request with ?assets=free serves them.
//   2. RA2-GATED (real install): the retail responses are pure install conversions —
//      the audio manifest has zero committed overlays, the techno sprite is the
//      SHP-derived atlas (no renderScale), the cameo/effect/prop art differs from the
//      committed art, and `?freeground=1` no longer perturbs the terrain atlas.

import { describe, expect, it } from 'vitest';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAssetHandler } from './assetPlugin.js';
import { AssetSource } from './assetSource.js';
import { AudioSource } from './audioSource.js';
import { buildAudioManifest } from './audioManifest.js';

const RA2_DIR = process.env.RA2_DIR;
const CLIENT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');

/** A captured HTTP response: status, lowercased headers, and the raw body bytes. */
interface CapturedResponse {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}

/** Invoke a handler with a URL and resolve when it writes its response. */
function invoke(
  handler: (req: IncomingMessage, res: ServerResponse) => void,
  url: string,
): Promise<CapturedResponse> {
  return new Promise((resolve) => {
    const headers: Record<string, string> = {};
    const state = { statusCode: 200 };
    const res = {
      get statusCode() {
        return state.statusCode;
      },
      set statusCode(v: number) {
        state.statusCode = v;
      },
      setHeader(k: string, v: string) {
        headers[k.toLowerCase()] = v;
      },
      end(body?: Buffer | string) {
        const buf = body === undefined ? Buffer.alloc(0) : Buffer.isBuffer(body) ? body : Buffer.from(body);
        resolve({ status: state.statusCode, headers, body: buf });
      },
    } as unknown as ServerResponse;
    const rel = url.replace(/^\/assets/, '') || '/';
    handler({ url: rel, headers: {} } as unknown as IncomingMessage, res);
  });
}

/** Split the binary sprite/terrain transport into its JSON header + trailing bytes. */
function splitBinary(buf: Buffer): { header: Record<string, unknown>; body: Buffer } {
  const nl = buf.indexOf(0x0a);
  expect(nl).toBeGreaterThan(0);
  const header = JSON.parse(buf.subarray(0, nl).toString('utf8')) as Record<string, unknown>;
  return { header, body: buf.subarray(nl + 1) };
}

// ---------------------------------------------------------------------------
// Tier 1 — PORTABLE: classic NEVER falls back to committed art.
//
// The handler below has an install configured but UNREADABLE. Before classic-pure,
// several routes consulted committed art FIRST and would happily 200 with it on the
// classic branch; now every classic request for committed-only art must fail (the
// install is the only source), while ?assets=free still serves the committed art.
// ---------------------------------------------------------------------------

const brokenRetail = createAssetHandler('/definitely/not/an/ra2/install');

describe('classic never serves committed art (portable, broken-install handler)', () => {
  it('LOCK: /assets/sprite/hd/<type> is FREE-scoped — classic 404s, ?assets=free serves', async () => {
    const classic = await invoke(brokenRetail, '/assets/sprite/hd/NAPOWR');
    expect(classic.status).toBe(404);
    expect(classic.body.toString('utf8')).toContain('free-mode only');
    const free = await invoke(brokenRetail, '/assets/sprite/hd/NAPOWR?assets=free');
    expect(free.status).toBe(200);
    const { header } = splitBinary(free.body);
    expect(header['name']).toBe('hd:napowr');
  });

  it('LOCK: classic cameo never composes from the committed PNG (errors on a broken install)', async () => {
    // Before classic-pure this returned 200 with the committed-art cameo WITHOUT touching
    // the install. Now the classic branch must reach for the install (and fail here).
    const classic = await invoke(brokenRetail, '/assets/cameo/NAPOWR?theater=temperate');
    expect(classic.status).not.toBe(200);
    const free = await invoke(brokenRetail, '/assets/cameo/NAPOWR?theater=temperate&assets=free');
    expect(free.status).toBe(200);
  });

  it('LOCK: classic effect art never serves the committed sheet (errors on a broken install)', async () => {
    const classic = await invoke(brokenRetail, '/assets/sprite/effect/flash');
    expect(classic.status).not.toBe(200);
    const free = await invoke(brokenRetail, '/assets/sprite/effect/flash?assets=free');
    expect(free.status).toBe(200);
    const { header } = splitBinary(free.body);
    expect(header['name']).toBe('effect:flash');
  });

  it('LOCK: classic terrain-object art never serves the committed prop (errors on a broken install)', async () => {
    const classic = await invoke(brokenRetail, '/assets/terrainobj/TREE28?theater=temperate');
    expect(classic.status).not.toBe(200);
    const free = await invoke(brokenRetail, '/assets/terrainobj/TREE28?theater=temperate&assets=free');
    expect(free.status).toBe(200);
    const { header } = splitBinary(free.body);
    expect(header['name']).toBe('prop:tree28');
  });

  it('LOCK: classic audio never serves a committed voice-pack WAV (even after a free request cached it)', async () => {
    const committed = readFileSync(join(CLIENT_DIR, 'public', 'hd', 'audio', 'csof048.wav'));
    // 1. Free request serves the committed clip byte-for-byte…
    const free = await invoke(brokenRetail, '/assets/audio/csof048?assets=free');
    expect(free.status).toBe(200);
    expect(free.body.equals(committed)).toBe(true);
    // 2. …and the SAME name on the classic branch must NOT return the committed bytes
    // (broken install -> error). This also locks the free/retail WAV cache isolation.
    const classic = await invoke(brokenRetail, '/assets/audio/csof048');
    expect(classic.status).not.toBe(200);
    expect(classic.body.equals(committed)).toBe(false);
  });

  it('LOCK: the classic audio manifest is install-built only (errors on a broken install)', async () => {
    const classic = await invoke(brokenRetail, '/assets/audio/manifest');
    expect(classic.status).not.toBe(200);
    const free = await invoke(brokenRetail, '/assets/audio/manifest?assets=free');
    expect(free.status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// Tier 2 — RA2-GATED: the retail responses are PURE install conversions.
// ---------------------------------------------------------------------------

describe.skipIf(!RA2_DIR)('classic responses are pure retail (real install)', () => {
  const retail = createAssetHandler(RA2_DIR);

  it('LOCK: the retail audio manifest equals the PURE install-built manifest (zero committed overlays)', async () => {
    const r = await invoke(retail, '/assets/audio/manifest');
    expect(r.status).toBe(200);
    const served = JSON.parse(r.body.toString('utf8')) as Record<string, unknown>;
    const src = AssetSource.open(RA2_DIR);
    const audio = AudioSource.open(RA2_DIR, src.rulesIni(), src.rulesDb());
    const pure = JSON.parse(JSON.stringify(buildAudioManifest(audio))) as Record<string, unknown>;
    // Deep-equal to the UNMERGED install manifest: any committed voice-pack/combat/music
    // overlay on the retail branch makes this differ (RED assertion for the merge mutation).
    expect(served).toEqual(pure);
    // Belt-and-braces: no committed-only unit-ack names may appear (the committed pack maps
    // E2 select to the single served name 'iconsea'; the install expands a Sounds= list).
    const units = served['units'] as Record<string, { select?: string }>;
    expect(units['E2']?.select).not.toBe('iconsea');
  });

  it('LOCK: retail /assets/audio/<name> serves the INSTALL decode, not the committed clip', async () => {
    const committedPath = join(CLIENT_DIR, 'public', 'hd', 'audio', 'csof048.wav');
    expect(existsSync(committedPath)).toBe(true);
    const committed = readFileSync(committedPath);
    const r = await invoke(retail, '/assets/audio/csof048');
    expect(r.status).toBe(200);
    // The committed AI clip and the retail decode of the same stem must not be confused.
    expect(r.body.equals(committed)).toBe(false);
    const src = AssetSource.open(RA2_DIR);
    const audio = AudioSource.open(RA2_DIR, src.rulesIni(), src.rulesDb());
    const wav = audio.encodeWav('csof048');
    expect(wav).toBeDefined();
    expect(r.body.equals(Buffer.from(wav!))).toBe(true);
  });

  it('LOCK: the retail techno sprite is the SHP-derived atlas (multi-frame, no renderScale)', async () => {
    const r = await invoke(retail, '/assets/sprite/techno/NAPOWR?theater=temperate');
    expect(r.status).toBe(200);
    const { header } = splitBinary(r.body);
    // Committed HD art is a single-frame atlas named 'hd:<type>' carrying renderScale;
    // the retail SHP is multi-frame with no renderScale. Pin all three discriminators.
    expect(header['name']).not.toBe('hd:napowr');
    expect(header['renderScale']).toBeUndefined();
    expect(header['frameCount'] as number).toBeGreaterThan(1);
  });

  it('LOCK: the retail cameo differs from the committed-art cameo (?assets=free)', async () => {
    const classic = await invoke(retail, '/assets/cameo/NAPOWR?theater=temperate');
    const free = await invoke(retail, '/assets/cameo/NAPOWR?theater=temperate&assets=free');
    expect(classic.status).toBe(200);
    expect(free.status).toBe(200);
    // Same 60x48 panel, different source art: classic composes from the install's SHP,
    // free from the committed PNG. Identical bytes would mean classic served committed art.
    expect(classic.body.equals(free.body)).toBe(false);
  });

  it('LOCK: the retail effect atlas is the install SHP (gunfire.shp), not the committed sheet', async () => {
    const r = await invoke(retail, '/assets/sprite/effect/flash');
    expect(r.status).toBe(200);
    const { header } = splitBinary(r.body);
    expect(header['name']).toBe('gunfire.shp');
  });

  it('LOCK: retail terrain-object art is the install SHP, never the committed prop', async () => {
    const r = await invoke(retail, '/assets/terrainobj/TREE28?theater=temperate');
    // Some installs may not ship this decoration (tolerant 404 = classic skips it) — but a
    // 200 must be the theater SHP, never the committed 'prop:*' atlas.
    if (r.status === 200) {
      const { header } = splitBinary(r.body);
      expect(String(header['name']).startsWith('prop:')).toBe(false);
    } else {
      expect(r.status).toBe(404);
    }
  });

  it('LOCK: ?freeground=1 no longer perturbs the retail terrain atlas (byte-identical)', async () => {
    const plain = await invoke(retail, '/assets/terrain/temperate?map=Dustbowl');
    const flagged = await invoke(retail, '/assets/terrain/temperate?map=Dustbowl&freeground=1');
    expect(plain.status).toBe(200);
    expect(flagged.status).toBe(200);
    expect(flagged.body.equals(plain.body)).toBe(true);
  });
});
