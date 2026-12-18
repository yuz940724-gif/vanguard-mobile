// HD VOICE-PACK generator for the Vanguard sandbox (DEV/BUILD TOOL — never bundled).
//
// Calls the OpenAI TTS API (gpt-4o-mini-tts) to speak ORIGINAL, trademark-free scripts
// for the audio manifest's 15 EVA speech events (14 distinct csof* stems — csof050 is
// shared by SilosNeeded + InsufficientFunds) plus 12 unit acknowledgements (select /
// move / attack for E2, HTNK, SMCV, HARV) in a small set of distinct voices, then
// resamples each clip to the CANONICAL 22050 Hz mono PCM16 RIFF/WAVE the /assets/audio
// route otherwise serves (via ffmpeg). The finals are ORIGINAL AI audio and ARE
// committed under apps/client/public/hd/audio/ + a manifest.json.
//
// The served NAME the client requests is the manifest stem/sample: an EVA event resolves
// to a csof* stem, a unit ack to a soundmd bank-sample name. Naming each committed WAV
// after that served name lets the /assets/audio/<name> route prefer the committed clip
// (hdAudio.ts + the route override) over the retail sound — portable, no install needed.
//
// The SCRIPT reads the OpenAI key from apps/client/.env.local at runtime (never hard-coded,
// printed, or committed).
//
//   node apps/client/dev/genVoices.mjs [all|eva|acks]   # generate + resample + manifest
//   node apps/client/dev/genVoices.mjs --list           # print the plan, no API calls
//
// Scratch (pre-resample) dir: $FREE_ASSETS_DIR/audio (default: the OS temp dir).

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLIENT_DIR = join(__dirname, '..');
const OUT_DIR = join(CLIENT_DIR, 'public', 'hd', 'audio');
const MANIFEST = join(OUT_DIR, 'manifest.json');
const ENV_FILE = join(CLIENT_DIR, '.env.local');
const SCRATCH_DIR =
  process.env.FREE_ASSETS_DIR
    ? join(process.env.FREE_ASSETS_DIR, 'audio')
    : join(tmpdir(), 'vanguard-free-assets', 'audio');

/** Canonical output format the /assets/audio route serves (c32 audit): 22050 Hz mono PCM16. */
const OUT_RATE = 22050;

function loadEnv(file) {
  if (!existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

const env = { ...loadEnv(ENV_FILE), ...process.env };
const KEY = env.OPENAI_API_KEY;
const MODEL = env.TTS_MODEL ?? 'gpt-4o-mini-tts';

// --- Scripts -----------------------------------------------------------------
// ORIGINAL phrasing (deliberately NOT the retail EVA lines verbatim), one consistent
// stern female dispatcher voice for every EVA stem. Each maps to its resolved csof*
// stem (see audioManifest EVA_EVENTS + the install's resolved manifest). csof050 is
// shared by SilosNeeded + InsufficientFunds, so 14 distinct EVA clips cover 15 events.

const EVA_VOICE = env.EVA_VOICE ?? 'sage';
const EVA_INSTRUCTIONS =
  'A stern, composed female military dispatcher over a command radio. Clipped, ' +
  'authoritative, and calm — no warmth, no excitement. Even pace, clear diction.';

/** stem -> { event(s), text }. The event list is documentation; the stem is the served name. */
const EVA = [
  { stem: 'csof048', events: ['ConstructionComplete'], text: 'Structure complete.' },
  { stem: 'csof062', events: ['UnitReady'], text: 'Reinforcements ready.' },
  { stem: 'csof053', events: ['LowPower'], text: 'Power levels critical.' },
  { stem: 'csof064', events: ['UnitLost'], text: 'Unit down.' },
  { stem: 'csof054', events: ['BaseUnderAttack'], text: 'Our base is under fire.' },
  { stem: 'csof022', events: ['Victory'], text: 'Victory is ours, commander.' },
  { stem: 'csof023', events: ['Defeat'], text: 'Our forces have been defeated.' },
  { stem: 'csof063', events: ['CannotDeploy'], text: 'Unable to deploy here.' },
  { stem: 'csof079', events: ['UnitPromoted'], text: 'Unit promoted to veteran.' },
  { stem: 'csof049', events: ['NewConstructionOptions'], text: 'Additional construction unlocked.' },
  { stem: 'csof050', events: ['SilosNeeded', 'InsufficientFunds'], text: 'Insufficient credits.' },
  { stem: 'csof066', events: ['Training'], text: 'Training in progress.' },
  { stem: 'csof052', events: ['Building'], text: 'Construction underway.' },
  { stem: 'csof143', events: ['BattleControlOnline'], text: 'Battle network online, commander.' },
];

// 12 unit acks: select/move/attack for each of the 4 slice technos, in 3 distinct
// voices (onyx = gruff infantry, echo = firm tank crew, ash = calm vehicle operator).
// The served `name` is the committed WAV stem the merged manifest points each ack at.
// (SMCV attack uses an HD-only `vmcsata` name so it is a DISTINCT clip from its move
// voice `vmcsmoa`, which retail shares.)
const ACK_VOICE = { E2: 'onyx', HTNK: 'echo', SMCV: 'ash', HARV: 'ash' };
const ACK_INSTRUCTIONS = {
  E2: 'A gruff, no-nonsense male foot-soldier answering over a field radio. Short and hard.',
  HTNK: 'A firm, disciplined male tank commander. Steady, confident, mechanical calm.',
  SMCV: 'A calm, procedural male vehicle operator. Flat, measured, technical.',
  HARV: 'A calm, procedural male vehicle operator. Flat, measured, workmanlike.',
};

const ACKS = [
  { unit: 'E2', action: 'select', name: 'iconsea', text: 'Reporting.' },
  { unit: 'E2', action: 'move', name: 'iconmoa', text: 'On my way.' },
  { unit: 'E2', action: 'attack', name: 'iconata', text: 'Opening fire!' },
  { unit: 'HTNK', action: 'select', name: 'vgrssea', text: 'Tank crew ready.' },
  { unit: 'HTNK', action: 'move', name: 'vgrsmoa', text: 'Rolling out.' },
  { unit: 'HTNK', action: 'attack', name: 'vgrsata', text: 'Target locked.' },
  { unit: 'SMCV', action: 'select', name: 'vmcssea', text: 'Awaiting orders.' },
  { unit: 'SMCV', action: 'move', name: 'vmcsmoa', text: 'Repositioning.' },
  { unit: 'SMCV', action: 'attack', name: 'vmcsata', text: 'Defensive systems online.' },
  { unit: 'HARV', action: 'select', name: 'vwarsea', text: 'Harvester standing by.' },
  { unit: 'HARV', action: 'move', name: 'vwarmoa', text: 'Moving to the ore field.' },
  { unit: 'HARV', action: 'attack', name: 'vwarata', text: 'Evading!' },
];

// --- OpenAI TTS --------------------------------------------------------------

/** One TTS call. Returns a Buffer of a 24 kHz WAV (response_format 'wav'). */
async function speak(text, voice, instructions) {
  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ model: MODEL, voice, input: text, instructions, response_format: 'wav' }),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => res.statusText);
    throw new Error(`OpenAI TTS ${res.status}: ${t.slice(0, 300)}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

/** Resample a source WAV buffer to canonical 22050 Hz mono PCM16 RIFF/WAVE via ffmpeg. */
function toCanonicalWav(srcWav, destPath) {
  const r = spawnSync(
    'ffmpeg',
    // -map_metadata -1 + bitexact suppress ffmpeg's LIST/INFO chunk so the output is the
    // canonical RIFF/WAVE/fmt/data 44-byte-header layout (data immediately after fmt) the
    // route's own encodeWavPcm16 produces — not a metadata-padded variant.
    ['-hide_banner', '-loglevel', 'error', '-y', '-i', 'pipe:0',
     '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact',
     '-ar', String(OUT_RATE), '-ac', '1', '-c:a', 'pcm_s16le', '-f', 'wav', destPath],
    { input: srcWav },
  );
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${(r.stderr || '').toString().slice(0, 300)}`);
}

async function generateOne(name, text, voice, instructions) {
  const raw = await speak(text, voice, instructions);
  const rawPath = join(SCRATCH_DIR, `${name}.src.wav`);
  writeFileSync(rawPath, raw);
  const out = join(OUT_DIR, `${name}.wav`);
  toCanonicalWav(raw, out);
  const bytes = readFileSync(out).length;
  console.log(`  [${name}] "${text}" (${voice}) -> ${out} (${bytes} bytes)`);
}

// --- Manifest ----------------------------------------------------------------

/**
 * The committed HD-audio manifest merged by buildAudioManifest + read by the route:
 *   eva:   EVA event -> committed served stem (overlays manifest.eva)
 *   units: UNIT -> { select|move|attack -> committed served sample name } (overlays manifest.units)
 *   files: served-name(lowercased) -> committed WAV file (the route's portable lookup set)
 */
// CAUTION: this rewrites manifest.json from the EVA+ACKS arrays ALONE — the committed
// manifest also carries the combat-SFX and music entries merged by genWeaponSfx.mjs /
// genMusic.mjs. After a partial regeneration, restore/re-merge those entries (or re-run
// the other generators) before committing, or their mappings are silently dropped.
function writeManifest() {
  const eva = {};
  const files = {};
  for (const e of EVA) {
    for (const ev of e.events) eva[ev] = e.stem;
    files[e.stem.toLowerCase()] = `${e.stem}.wav`;
  }
  const units = {};
  for (const a of ACKS) {
    (units[a.unit] ??= {})[a.action] = a.name;
    files[a.name.toLowerCase()] = `${a.name}.wav`;
  }
  writeFileSync(MANIFEST, JSON.stringify({ eva, units, files }, null, 2) + '\n');
  console.log(`Wrote ${MANIFEST}: ${EVA.length} EVA + ${ACKS.length} acks, ${Object.keys(files).length} files.`);
}

// --- CLI ---------------------------------------------------------------------

async function main() {
  const arg = (process.argv[2] ?? 'all').toLowerCase();

  if (arg === '--list') {
    console.log(`EVA (${EVA.length} distinct stems, voice=${EVA_VOICE}):`);
    for (const e of EVA) console.log(`  ${e.stem}  [${e.events.join(', ')}]  "${e.text}"`);
    console.log(`ACKS (${ACKS.length}):`);
    for (const a of ACKS) console.log(`  ${a.unit}.${a.action}  ${a.name} (${ACK_VOICE[a.unit]})  "${a.text}"`);
    return;
  }

  if (!KEY) { console.error(`No OPENAI_API_KEY found (looked in ${ENV_FILE} and process.env).`); process.exit(1); }
  mkdirSync(SCRATCH_DIR, { recursive: true });
  mkdirSync(OUT_DIR, { recursive: true });

  const doEva = arg === 'all' || arg === 'eva';
  const doAcks = arg === 'all' || arg === 'acks';
  if (!doEva && !doAcks) { console.error(`unknown arg '${arg}' (all|eva|acks|--list)`); process.exit(1); }

  if (doEva) {
    console.log(`Generating ${EVA.length} EVA stems (voice=${EVA_VOICE}) …`);
    for (const e of EVA) {
      try { await generateOne(e.stem, e.text, EVA_VOICE, EVA_INSTRUCTIONS); }
      catch (err) { console.error(`  [${e.stem}] FAILED: ${err.message}`); }
    }
  }
  if (doAcks) {
    console.log(`Generating ${ACKS.length} unit acks …`);
    for (const a of ACKS) {
      try { await generateOne(a.name, a.text, ACK_VOICE[a.unit], ACK_INSTRUCTIONS[a.unit]); }
      catch (err) { console.error(`  [${a.name}] FAILED: ${err.message}`); }
    }
  }
  writeManifest();
  console.log(`Done. Finals in ${OUT_DIR}.`);
}

if (process.argv[1] && process.argv[1].endsWith('genVoices.mjs')) {
  main().catch((err) => { console.error(`genVoices ERROR: ${err.message}`); process.exit(2); });
}

export { EVA, ACKS, ACK_VOICE };
