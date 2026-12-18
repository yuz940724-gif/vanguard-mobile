// Generator for the FREE-MODE MUSIC tracks (apps/client/public/hd/audio/music/).
//
// A tiny but real COMPOSITION ENGINE: a note sequencer feeding band-limited-ish
// oscillators (saw / square / sine / noise) through ADSR envelopes and a one-pole
// low-pass, mixing authored chord progressions, basslines, drum patterns and lead
// motifs into canonical 22050 Hz mono PCM16 RIFF/WAVE loops — the exact format the
// /assets/audio route serves verbatim. Run with:
//
//   node apps/client/dev/genMusic.mjs
//
// EVERYTHING IS ORIGINAL BY CONSTRUCTION: two instrumental loops built entirely from
// hand-authored note data + deterministic seeded synthesis — no sampled/recorded audio,
// no EA data, no external API. Re-running reproduces byte-identical WAVs (pure + seeded).
//
//   1. iron_march   — a dark-industrial march: A-minor, driving eighth-note ostinato
//                     bass, four-on-the-floor kick + backbeat snare, brass-ish saw pads.
//   2. tension_rise — a tense ambient build: a slow drone + dissonant evolving pads with
//                     a rising filter sweep and sparse, intensifying percussion.
//
// WIRING: the tracks are keyed into the committed hd/audio/manifest.json under a `music`
// PLAYLIST (ordered served names) + the `files` allowlist. The dev asset server overlays
// that playlist onto the FREE audio manifest ONLY (see hdAudio.mergeHdMusic +
// assetPlugin sendAudioManifest); retail keeps its install-resolved thememd playlist, so
// RA2_DIR mode stays byte-identical. The client jukebox (sound.ts playPlaylist) rotates them.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CLIENT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const AUDIO_DIR = join(CLIENT_DIR, 'public', 'hd', 'audio');
const MUSIC_DIR = join(AUDIO_DIR, 'music');

/** Canonical output format the /assets/audio route serves: 22050 Hz mono PCM16. */
const RATE = 22050;

// ---------------------------------------------------------------------------
// Deterministic PRNG (mulberry32) — the only noise source (drums), seeded per
// track so the whole render is reproducible byte-for-byte.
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

// ---------------------------------------------------------------------------
// Pitch: MIDI note -> frequency (A4 = MIDI 69 = 440 Hz). Notes are authored as
// MIDI numbers so chords/melodies read like sheet music.
// ---------------------------------------------------------------------------
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

// ---------------------------------------------------------------------------
// Oscillators — naive waveforms are fine at this sample rate for a grungy,
// industrial timbre; the low-pass below tames the brightest aliasing.
// ---------------------------------------------------------------------------
function oscSample(kind, phase) {
  // phase in [0,1)
  switch (kind) {
    case 'sine':
      return Math.sin(2 * Math.PI * phase);
    case 'square':
      return phase < 0.5 ? 1 : -1;
    case 'saw':
      return 2 * phase - 1;
    case 'tri':
      return phase < 0.5 ? 4 * phase - 1 : 3 - 4 * phase;
    default:
      return 0;
  }
}

/** A linear ADSR envelope over `len` samples (attack/decay/release in seconds, sustain 0..1). */
function adsr(len, a, d, s, r) {
  const env = new Float32Array(len);
  const as = Math.max(1, Math.floor(a * RATE));
  const ds = Math.max(1, Math.floor(d * RATE));
  const rs = Math.max(1, Math.floor(r * RATE));
  const relStart = Math.max(as + ds, len - rs);
  for (let i = 0; i < len; i++) {
    let amp;
    if (i < as) amp = i / as;
    else if (i < as + ds) amp = 1 - (1 - s) * ((i - as) / ds);
    else if (i < relStart) amp = s;
    else amp = s * (1 - (i - relStart) / Math.max(1, len - relStart));
    env[i] = amp < 0 ? 0 : amp;
  }
  return env;
}

/**
 * Synthesize one tone: `voices` detuned copies of `kind` at `midi`, summed and enveloped.
 * Returns a Float32 of `durS` seconds. A tiny per-voice detune fattens pads/brass.
 */
function tone(midi, durS, { kind = 'saw', voices = 1, detune = 0, a = 0.01, d = 0.05, s = 0.7, r = 0.08, gain = 1 } = {}) {
  const len = Math.max(1, Math.floor(durS * RATE));
  const out = new Float32Array(len);
  const env = adsr(len, a, d, s, r);
  for (let v = 0; v < voices; v++) {
    // Symmetric detune spread in cents across the voices.
    const cents = voices === 1 ? 0 : (v / (voices - 1) - 0.5) * 2 * detune;
    const f = mtof(midi) * Math.pow(2, cents / 1200);
    const inc = f / RATE;
    let phase = (v * 0.11) % 1; // stagger start phases so voices don't perfectly align
    for (let i = 0; i < len; i++) {
      out[i] += oscSample(kind, phase) * env[i];
      phase += inc;
      if (phase >= 1) phase -= 1;
    }
  }
  const g = (gain / Math.max(1, voices)) * 0.9;
  for (let i = 0; i < len; i++) out[i] *= g;
  return out;
}

// ---------------------------------------------------------------------------
// Percussion — all synthesized, drums use the seeded noise source.
// ---------------------------------------------------------------------------
function kick(durS, rng) {
  const len = Math.floor(durS * RATE);
  const out = new Float32Array(len);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / len;
    const hz = 120 * Math.pow(0.25, t * 3); // pitch drop 120 -> ~sub
    phase += hz / RATE;
    const env = Math.pow(1 - t, 2.2);
    out[i] = Math.sin(2 * Math.PI * phase) * env;
  }
  // a hair of click for punch
  for (let i = 0; i < Math.min(len, 60); i++) out[i] += (rng() * 2 - 1) * (1 - i / 60) * 0.3;
  return out;
}

function snare(durS, rng) {
  const len = Math.floor(durS * RATE);
  const out = new Float32Array(len);
  let toneP = 0;
  for (let i = 0; i < len; i++) {
    const t = i / len;
    const env = Math.pow(1 - t, 2.8);
    toneP += 190 / RATE;
    const body = Math.sin(2 * Math.PI * toneP) * 0.4;
    const noise = (rng() * 2 - 1) * 0.9;
    out[i] = (body + noise) * env;
  }
  return highpass(out, 0.45);
}

function hat(durS, rng, open) {
  const len = Math.floor(durS * RATE);
  const out = new Float32Array(len);
  const decay = open ? 2.0 : 6.0;
  for (let i = 0; i < len; i++) {
    const t = i / len;
    out[i] = (rng() * 2 - 1) * Math.pow(1 - t, decay);
  }
  return highpass(out, 0.72);
}

// ---------------------------------------------------------------------------
// Filters (one-pole) — pure over Float arrays.
// ---------------------------------------------------------------------------
function lowpass(sig, coeff) {
  const out = new Float32Array(sig.length);
  let y = 0;
  for (let i = 0; i < sig.length; i++) {
    y += coeff * (sig[i] - y);
    out[i] = y;
  }
  return out;
}

function highpass(sig, coeff) {
  const lp = lowpass(sig, coeff);
  const out = new Float32Array(sig.length);
  for (let i = 0; i < sig.length; i++) out[i] = sig[i] - lp[i];
  return out;
}

/** Time-varying low-pass: `coeffAt(i)` returns the smoothing coeff for sample i (0..1). */
function lowpassVarying(sig, coeffAt) {
  const out = new Float32Array(sig.length);
  let y = 0;
  for (let i = 0; i < sig.length; i++) {
    const c = coeffAt(i);
    y += c * (sig[i] - y);
    out[i] = y;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Mix bus: add a layer at a sample offset (bounds-checked).
// ---------------------------------------------------------------------------
function addAt(buf, layer, offset, gain = 1) {
  const start = Math.max(0, offset);
  for (let i = 0; i < layer.length; i++) {
    const j = offset + i;
    if (j < 0 || j >= buf.length) continue;
    buf[j] += layer[i] * gain;
  }
  void start;
}

// ---------------------------------------------------------------------------
// Track 1: IRON MARCH — dark-industrial A-minor march.
// ---------------------------------------------------------------------------
function composeIronMarch(seed) {
  const rng = mulberry32(seed);
  const bpm = 104;
  const beat = 60 / bpm; // seconds per quarter note
  const eighth = beat / 2;
  const bar = beat * 4;
  const bars = 30; // ~69 s at 104 BPM
  const totalS = bar * bars + 0.6; // small tail so the release doesn't clip the loop point
  const len = Math.floor(totalS * RATE);
  const mix = new Float32Array(len);
  const sPos = (barI, beatF) => Math.floor((barI * bar + beatF * beat) * RATE);

  // Four-chord minor progression (roots + triads), one chord per bar, repeating.
  // Am(9) - F(5) - C(0) - G(7) in MIDI-ish scale degrees; author absolute MIDI triads.
  const PROG = [
    { root: 45, triad: [57, 60, 64] }, // Am : A2 bass, A3 C4 E4
    { root: 41, triad: [57, 60, 65] }, // F  : F2 bass, A3 C4 F4
    { root: 48, triad: [55, 60, 64] }, // C  : C3 bass, G3 C4 E4
    { root: 43, triad: [55, 59, 62] }, // G  : G2 bass, G3 B3 D4
  ];

  // A recurring minor lead motif (A natural minor), phrased over two bars, eighth notes.
  // Rests are null. Kept in the A-minor scale so it fits every chord above.
  const MOTIF = [
    69, 72, 71, 69, 67, 69, null, 64,
    65, 69, 67, 65, 64, 62, null, 60,
  ];

  for (let b = 0; b < bars; b++) {
    const chord = PROG[b % PROG.length];
    // --- Brass-ish saw pad: the triad sustained across the bar, low-passed. ---
    const pad = new Float32Array(Math.floor(bar * RATE) + 1);
    for (const n of chord.triad) {
      const t = tone(n, bar, { kind: 'saw', voices: 3, detune: 9, a: 0.06, d: 0.2, s: 0.75, r: 0.25, gain: 0.5 });
      for (let i = 0; i < t.length; i++) pad[i] += t[i];
    }
    const padLp = lowpass(pad, 0.16); // warm, brass-like
    addAt(mix, padLp, sPos(b, 0), 0.5);

    // --- Driving eighth-note bass ostinato on the chord root (square, punchy). ---
    for (let e = 0; e < 8; e++) {
      const accent = e % 2 === 0 ? 1.0 : 0.7;
      const bn = tone(chord.root - 12, eighth * 0.92, {
        kind: 'square', a: 0.004, d: 0.04, s: 0.6, r: 0.03, gain: 0.9 * accent,
      });
      const bnLp = lowpass(bn, 0.5);
      addAt(mix, bnLp, sPos(b, e * 0.5), 0.7);
    }

    // --- Lead motif every two bars, doubling into a saw for bite (skip first 2 bars: intro). ---
    if (b >= 2) {
      const phraseBar = (b - 2) % 2;
      for (let e = 0; e < 8; e++) {
        const n = MOTIF[phraseBar * 8 + e];
        if (n === null) continue;
        const note = tone(n, eighth * 0.9, { kind: 'saw', voices: 2, detune: 6, a: 0.006, d: 0.08, s: 0.5, r: 0.05, gain: 0.55 });
        addAt(mix, lowpass(note, 0.4), sPos(b, e * 0.5), 0.42);
      }
    }

    // --- Drums: four-on-the-floor kick, backbeat snare, offbeat hats. ---
    for (let beatI = 0; beatI < 4; beatI++) {
      addAt(mix, kick(0.22, rng), sPos(b, beatI), 0.95);
      if (beatI === 1 || beatI === 3) addAt(mix, snare(0.2, rng), sPos(b, beatI), 0.6);
    }
    for (let e = 0; e < 8; e++) {
      const open = e === 7;
      addAt(mix, hat(open ? 0.16 : 0.05, rng, open), sPos(b, e * 0.5), e % 2 === 0 ? 0.18 : 0.28);
    }
    // A crash-ish open hat + snare roll into the loop's turnaround bar.
    if (b === bars - 1) {
      for (let e = 0; e < 8; e++) addAt(mix, snare(0.09, rng), sPos(b, 2 + e * 0.25), 0.3 + e * 0.03);
    }
  }
  return mix;
}

// ---------------------------------------------------------------------------
// Track 2: TENSION RISE — tense ambient build (drone + evolving dissonant pads,
// rising filter sweep, sparse intensifying percussion).
// ---------------------------------------------------------------------------
function composeTensionRise(seed) {
  const rng = mulberry32(seed);
  const totalS = 72;
  const len = Math.floor(totalS * RATE);
  const mix = new Float32Array(len);

  // --- Sustained low drone on D (root), the whole track, slightly detuned pair. ---
  const drone = tone(38, totalS, { kind: 'saw', voices: 4, detune: 7, a: 2.0, d: 1.0, s: 0.85, r: 3.0, gain: 0.6 });
  const droneLp = lowpass(drone, 0.05);
  addAt(mix, droneLp, 0, 0.55);

  // --- A slow, rising filter sweep on a fifth+tritone pad stack: tension via the tritone. ---
  // Chords enter every 8 s and grow more dissonant / brighter as the track builds.
  const PADS = [
    [50, 57], //  D3 A3            (open fifth — calm)
    [50, 57, 60], // + C4          (add flat-7 colour)
    [50, 56, 60], //  D3 Ab3 C4    (tritone — unease)
    [50, 56, 62], //  D3 Ab3 D4    (wider tritone)
    [48, 56, 63], //  C3 Ab3 Eb4   (drifting, unresolved)
    [50, 57, 61, 64], // D3 A3 Db4 E4 (dense cluster — peak)
  ];
  PADS.forEach((chord, k) => {
    const startS = 6 + k * 10;
    const durS = Math.min(totalS - startS, 16);
    if (durS <= 0) return;
    const pad = new Float32Array(Math.floor(durS * RATE) + 1);
    for (const n of chord) {
      const t = tone(n, durS, { kind: 'saw', voices: 3, detune: 8, a: 2.5, d: 1.0, s: 0.7, r: 3.0, gain: 0.45 });
      for (let i = 0; i < t.length; i++) pad[i] += t[i];
    }
    // Rising sweep: low-pass cutoff opens from dark to bright across each pad's life,
    // and higher (brighter) for later pads — the overall build.
    const base = 0.03 + k * 0.02;
    const swept = lowpassVarying(pad, (i) => {
      const t = i / pad.length;
      return Math.min(0.6, base + t * (0.12 + k * 0.03));
    });
    addAt(mix, swept, Math.floor(startS * RATE), 0.4);
  });

  // --- Sparse percussion that intensifies: a distant tom/kick pulse whose rate and
  //     level ramp up over the build; a lone snare hit lands near the climax. ---
  let tS = 8;
  while (tS < totalS - 2) {
    const prog = tS / totalS; // 0..1 build amount
    const period = 2.4 - prog * 1.6; // pulses speed up: 2.4 s -> ~0.8 s
    const gain = 0.25 + prog * 0.5;
    addAt(mix, kick(0.3, rng), Math.floor(tS * RATE), gain);
    // Add an offbeat hat once the build is underway.
    if (prog > 0.4) addAt(mix, hat(0.05, rng, false), Math.floor((tS + period / 2) * RATE), 0.12 + prog * 0.1);
    tS += period;
  }
  // Climax snare hits in the final ~6 s.
  for (let i = 0; i < 6; i++) {
    addAt(mix, snare(0.18, rng), Math.floor((totalS - 6 + i) * RATE), 0.4 + i * 0.05);
  }

  return mix;
}

// ---------------------------------------------------------------------------
// Normalize to a target peak with a gentle soft-knee, then WAV-encode.
// ---------------------------------------------------------------------------
function normalize(sig, peak) {
  let max = 1e-9;
  for (let i = 0; i < sig.length; i++) max = Math.max(max, Math.abs(sig[i]));
  const g = peak / max;
  const out = new Float32Array(sig.length);
  for (let i = 0; i < sig.length; i++) out[i] = sig[i] * g;
  return out;
}

function encodeWav(signal) {
  const n = signal.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(RATE, 24);
  buf.writeUInt32LE(RATE * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    let s = signal[i];
    s = Math.tanh(s * 1.05); // gentle soft-clip
    if (s > 1) s = 1;
    else if (s < -1) s = -1;
    buf.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  return buf;
}

// ---------------------------------------------------------------------------
// The track set — each: served name, file (under music/), and its composed signal.
// ---------------------------------------------------------------------------
const TRACKS = [
  { name: 'mus_iron_march', file: 'music/mus_iron_march.wav', peak: 0.86, sig: () => composeIronMarch(0x1a2b3c) },
  { name: 'mus_tension_rise', file: 'music/mus_tension_rise.wav', peak: 0.8, sig: () => composeTensionRise(0x4d5e6f) },
];

// ---------------------------------------------------------------------------
// Emit: write the WAVs, then MERGE the `music` playlist + `files` into the manifest
// (additive — leaves eva/units/weapons/effects untouched).
// ---------------------------------------------------------------------------
mkdirSync(MUSIC_DIR, { recursive: true });

for (const track of TRACKS) {
  const sig = normalize(track.sig(), track.peak);
  writeFileSync(join(AUDIO_DIR, track.file), encodeWav(sig));
}

const manifestPath = join(AUDIO_DIR, 'manifest.json');
const manifest = existsSync(manifestPath)
  ? JSON.parse(readFileSync(manifestPath, 'utf8'))
  : { eva: {}, units: {}, files: {} };
manifest.files = { ...(manifest.files ?? {}) };
for (const track of TRACKS) manifest.files[track.name] = track.file;
// `music` is the ORDERED free-mode playlist (served names); the client rotates through it.
manifest.music = TRACKS.map((t) => t.name);
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

console.log(`wrote ${TRACKS.length} synth music track(s) + merged music playlist/files into`, manifestPath);
