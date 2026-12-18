// Generator for the FREE-MODE combat SOUND EFFECTS (apps/client/public/hd/audio/).
//
// Procedurally SYNTHESIZES the weapon-report + impact/explosion sounds the free-mode
// soundBridge needs (there is no RA2 install to read them from), writing each as a
// canonical 22050 Hz mono PCM16 RIFF/WAVE — the exact format the /assets/audio route
// serves verbatim. Run with:
//
//   node apps/client/dev/genWeaponSfx.mjs
//
// EVERYTHING IS ORIGINAL BY CONSTRUCTION: each clip is built from a DETERMINISTIC
// seeded noise source shaped by hand-authored amplitude/pitch envelopes and one-pole
// filters — no sampled/recorded audio, no EA data, no external API. Re-running with the
// same seeds reproduces byte-identical WAVs (the generator is pure + deterministic).
//
// WIRING: the clips are keyed into the committed hd/audio/manifest.json under `weapons`
// (weapon-id -> report name) and `effects` (impactSmall/impactLarge/explosionBig -> boom
// name), plus the `files` allowlist. The dev asset server overlays those onto the FREE
// audio manifest ONLY (retail keeps its install-resolved reports — see hdAudio.ts
// mergeHdCombatAudio + assetPlugin sendAudioManifest), so RA2_DIR mode stays byte-identical.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CLIENT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const AUDIO_DIR = join(CLIENT_DIR, 'public', 'hd', 'audio');

/** Canonical output format the /assets/audio route serves: 22050 Hz mono PCM16. */
const RATE = 22050;

// ---------------------------------------------------------------------------
// Deterministic PRNG (mulberry32) — white noise source, seeded per clip so the
// output is reproducible byte-for-byte.
// ---------------------------------------------------------------------------
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Bipolar white noise in [-1, 1) from a seeded rng. */
const noise = (rng) => rng() * 2 - 1;

// ---------------------------------------------------------------------------
// Envelope + filter helpers (all pure over Float arrays).
// ---------------------------------------------------------------------------

/** Exponential decay factor per sample for a given -60dB time (seconds). */
function decayPerSample(seconds) {
  // amp(t) = exp(-t / tau); pick tau so amp reaches ~1e-3 at `seconds`.
  const tau = seconds / 6.9; // ln(1000) ~= 6.9
  return Math.exp(-1 / (RATE * Math.max(tau, 1e-4)));
}

/** A short exponential "attack then decay" percussive envelope, length in samples. */
function percEnvelope(len, attackFrac, decaySeconds) {
  const env = new Float32Array(len);
  const attack = Math.max(1, Math.floor(len * attackFrac));
  const dk = decayPerSample(decaySeconds);
  let amp = 0;
  for (let i = 0; i < len; i++) {
    if (i < attack) amp = i / attack;
    else amp *= dk;
    env[i] = amp;
  }
  return env;
}

/** One-pole low-pass over a signal (cutoff as a 0..1 smoothing coefficient). */
function lowpass(sig, coeff) {
  const out = new Float32Array(sig.length);
  let y = 0;
  for (let i = 0; i < sig.length; i++) {
    y += coeff * (sig[i] - y);
    out[i] = y;
  }
  return out;
}

/** One-pole high-pass (removes DC / low rumble to keep cracks sharp). */
function highpass(sig, coeff) {
  const lp = lowpass(sig, coeff);
  const out = new Float32Array(sig.length);
  for (let i = 0; i < sig.length; i++) out[i] = sig[i] - lp[i];
  return out;
}

/** Sum + hard-normalize a set of Float32 layers to a target peak. */
function mixNormalize(layers, len, peak) {
  const out = new Float32Array(len);
  for (const layer of layers) {
    for (let i = 0; i < layer.length && i < len; i++) out[i] += layer[i];
  }
  let max = 1e-9;
  for (let i = 0; i < len; i++) max = Math.max(max, Math.abs(out[i]));
  const g = peak / max;
  for (let i = 0; i < len; i++) out[i] *= g;
  return out;
}

const secs = (s) => Math.floor(RATE * s);

// ---------------------------------------------------------------------------
// Voices — each returns a mono Float32 signal in [-1, 1].
// ---------------------------------------------------------------------------

/** A single sharp gunshot: a filtered noise crack over a short low-freq body thump. */
function gunshot(seed, { len = secs(0.14), decay = 0.12, bright = 0.55, bodyHz = 150 } = {}) {
  const rng = mulberry32(seed);
  const env = percEnvelope(len, 0.004, decay);
  const raw = new Float32Array(len);
  for (let i = 0; i < len; i++) raw[i] = noise(rng);
  const crack = highpass(raw, bright);
  const body = new Float32Array(len);
  for (let i = 0; i < len; i++) body[i] = Math.sin((2 * Math.PI * bodyHz * i) / RATE);
  const shot = new Float32Array(len);
  for (let i = 0; i < len; i++) shot[i] = (crack[i] * 0.85 + body[i] * 0.5) * env[i];
  return shot;
}

/** A rapid machine-gun burst: several gunshot transients spaced a few tens of ms apart. */
function mgBurst(seed, rounds = 5, spacingS = 0.05) {
  const gap = secs(spacingS);
  const one = secs(0.09);
  const len = gap * (rounds - 1) + one;
  const out = new Float32Array(len);
  for (let r = 0; r < rounds; r++) {
    const shot = gunshot(seed + r * 1013, { len: one, decay: 0.06, bright: 0.6, bodyHz: 190 });
    const off = r * gap;
    for (let i = 0; i < shot.length; i++) out[off + i] += shot[i] * 0.8;
  }
  return out;
}

/** A tank cannon report: deep boom (falling sine sweep) + a sharp noise crack, long tail. */
function cannon(seed) {
  const len = secs(0.5);
  const rng = mulberry32(seed);
  const env = percEnvelope(len, 0.002, 0.42);
  const boom = new Float32Array(len);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / len;
    const hz = 120 - 65 * t; // sweep 120 -> 55 Hz
    phase += (2 * Math.PI * hz) / RATE;
    boom[i] = Math.sin(phase);
  }
  const raw = new Float32Array(len);
  for (let i = 0; i < len; i++) raw[i] = noise(rng);
  const crack = highpass(raw, 0.4);
  const crackEnv = percEnvelope(len, 0.001, 0.08);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) out[i] = boom[i] * env[i] * 0.9 + crack[i] * crackEnv[i] * 0.6;
  return out;
}

/** A small bullet-impact tick: very short, bright filtered-noise spit. */
function impactSmall(seed) {
  const len = secs(0.08);
  const rng = mulberry32(seed);
  const env = percEnvelope(len, 0.002, 0.06);
  const raw = new Float32Array(len);
  for (let i = 0; i < len; i++) raw[i] = noise(rng);
  const hp = highpass(raw, 0.5);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) out[i] = hp[i] * env[i];
  return out;
}

/** An explosion boom: low-passed noise (blast) + a deep sine rumble; `big` scales depth+length. */
function explosion(seed, big) {
  const len = big ? secs(0.9) : secs(0.5);
  const rng = mulberry32(seed);
  const raw = new Float32Array(len);
  for (let i = 0; i < len; i++) raw[i] = noise(rng);
  const blast = lowpass(raw, big ? 0.12 : 0.2);
  const blastEnv = percEnvelope(len, 0.003, big ? 0.7 : 0.4);
  const rumble = new Float32Array(len);
  let phase = 0;
  const baseHz = big ? 55 : 80;
  for (let i = 0; i < len; i++) {
    const t = i / len;
    const hz = baseHz - baseHz * 0.4 * t;
    phase += (2 * Math.PI * hz) / RATE;
    rumble[i] = Math.sin(phase);
  }
  const rumbleEnv = percEnvelope(len, 0.006, big ? 0.75 : 0.45);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) out[i] = blast[i] * blastEnv[i] * 1.0 + rumble[i] * rumbleEnv[i] * 0.7;
  return out;
}

// ---------------------------------------------------------------------------
// WAV encode (canonical 44-byte RIFF/WAVE header + PCM16 data).
// ---------------------------------------------------------------------------
function encodeWav(signal) {
  const n = signal.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16); // fmt chunk size
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(RATE, 24);
  buf.writeUInt32LE(RATE * 2, 28); // byte rate
  buf.writeUInt16LE(2, 32); // block align
  buf.writeUInt16LE(16, 34); // bits per sample
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    let s = Math.max(-1, Math.min(1, signal[i]));
    // Soft-clip a touch to avoid harsh digital clipping, then quantize.
    s = Math.tanh(s * 1.1);
    buf.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  return buf;
}

// ---------------------------------------------------------------------------
// The clip set — each entry: served name, file, and a normalized signal.
// ---------------------------------------------------------------------------
const CLIPS = [
  { name: 'wpn_rifle', file: 'wpn_rifle.wav', peak: 0.9, sig: () => gunshot(0x1111, { bodyHz: 160, decay: 0.11 }) },
  { name: 'wpn_sentry', file: 'wpn_sentry.wav', peak: 0.9, sig: () => mgBurst(0x2222, 5, 0.05) },
  { name: 'wpn_cannon', file: 'wpn_cannon.wav', peak: 0.95, sig: () => cannon(0x3333) },
  { name: 'fx_impact_small', file: 'fx_impact_small.wav', peak: 0.85, sig: () => impactSmall(0x4444) },
  { name: 'fx_impact_med', file: 'fx_impact_med.wav', peak: 0.92, sig: () => explosion(0x5555, false) },
  { name: 'fx_explode_big', file: 'fx_explode_big.wav', peak: 0.97, sig: () => explosion(0x6666, true) },
];

/** Weapon-id -> report served name (weapon ids are canonical UPPER, matching the free rules). */
const WEAPONS = {
  RIFLE: 'wpn_rifle',
  SENTRYGUN: 'wpn_sentry',
  TANKCANNON: 'wpn_cannon',
};

/** Effect key -> boom served name (soundBridge's impactSmall/impactLarge/explosionBig keys). */
const EFFECTS = {
  impactSmall: 'fx_impact_small',
  impactLarge: 'fx_impact_med',
  explosionBig: 'fx_explode_big',
};

// ---------------------------------------------------------------------------
// Emit: write the WAVs, then MERGE weapons/effects/files into the committed manifest
// (additive — leaves the voice-pack eva/units entries untouched).
// ---------------------------------------------------------------------------
mkdirSync(AUDIO_DIR, { recursive: true });

for (const clip of CLIPS) {
  const raw = clip.sig();
  const sig = mixNormalize([raw], raw.length, clip.peak);
  writeFileSync(join(AUDIO_DIR, clip.file), encodeWav(sig));
}

const manifestPath = join(AUDIO_DIR, 'manifest.json');
const manifest = existsSync(manifestPath)
  ? JSON.parse(readFileSync(manifestPath, 'utf8'))
  : { eva: {}, units: {}, files: {} };
manifest.weapons = { ...(manifest.weapons ?? {}), ...WEAPONS };
manifest.effects = { ...(manifest.effects ?? {}), ...EFFECTS };
manifest.files = { ...(manifest.files ?? {}) };
for (const clip of CLIPS) manifest.files[clip.name] = clip.file;
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

console.log(`wrote ${CLIPS.length} synth combat WAV(s) + merged weapons/effects/files into`, manifestPath);
