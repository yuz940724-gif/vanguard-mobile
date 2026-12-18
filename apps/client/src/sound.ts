// Client-side audio playback over WebAudio. Reads decoded PCM16 WAVs from the dev
// asset server's /assets/audio/<name> route and plays them on three logical channels:
//
//   EVA    speech lines (ConstructionComplete, UnitReady, …). QUEUED — one at a time,
//          so overlapping announcements don't talk over each other.
//   SFX    unit acknowledgements, weapon reports, explosions. POLYPHONIC with a
//          per-name throttle (~150ms) so a burst of identical events doesn't machine-gun.
//   MUSIC  a single looping theme at a lower gain, muteable (M key / HUD speaker).
//
// GRACEFUL DEGRADATION: when no AudioContext is available (headless selftest, SSR,
// a browser that blocks audio) every method is a safe no-op — construction never
// throws and the game runs silent. This keeps the selftest/visualProbe green.
//
// SIM ISOLATION: this module only PLAYS sound in reaction to events the caller passes
// it. It never touches the world and uses wall-clock time (render side), so it cannot
// affect determinism.

/** Per-channel default gains (music sits under the SFX/voice mix). */
const EVA_GAIN = 0.9;
const SFX_GAIN = 0.7;
const MUSIC_GAIN = 0.35;

/** Minimum ms between two plays of the SAME sfx name (anti machine-gun). */
export const SFX_THROTTLE_MS = 150;

/**
 * cycle-5 P1-2: maximum EVA lines waiting in the FIFO. The queue was unbounded — an event storm
 * (e.g. ~40 SilosNeeded in one unload burst before the bridge-side throttle) queued minutes of
 * back-to-back speech. New lines arriving at a full queue are DROPPED (drop-newest): the oldest
 * queued lines keep their order and the speaker never lags far behind the game.
 */
export const EVA_QUEUE_CAP = 3;

/** localStorage key persisting the music mute preference across reloads. */
export const MUSIC_MUTE_KEY = 'vanguard.music.muted';

/** The AudioContext constructor, or undefined in a headless/unsupported environment. */
function audioContextCtor(): typeof AudioContext | undefined {
  const g = globalThis as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return g.AudioContext ?? g.webkitAudioContext;
}

/**
 * WebAudio playback manager. Construct once; call {@link unlockOnGesture} to attach
 * the first-gesture unlock, then play sounds by name. All playback is a no-op until
 * the context exists and is running (browsers require a user gesture to start audio).
 */
export class SoundManager {
  private readonly ctx: AudioContext | undefined;
  private readonly evaGain: GainNode | undefined;
  private readonly sfxGain: GainNode | undefined;
  private readonly musicGain: GainNode | undefined;

  /** Decoded-buffer cache + in-flight fetches, keyed by sound name. */
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly pending = new Map<string, Promise<AudioBuffer | undefined>>();

  /** EVA queue: names waiting to play one-at-a-time, plus whether one is playing. */
  private readonly evaQueue: string[] = [];
  private evaPlaying = false;
  /** The EVA stem currently speaking ('' when idle) — for the duplicate-skip gate. */
  private evaCurrent = '';
  /**
   * Generation counter for the EVA queue. Bumped whenever a priority line preempts the queue,
   * so the in-flight drain loop (which may be awaiting a load or a currently-playing line) is
   * recognised as stale and yields to a freshly-started drain rather than continuing the old
   * FIFO.
   */
  private evaGen = 0;
  /** The WebAudio source of the line currently speaking (undefined when idle) — so a priority line can stop it. */
  private evaSource: AudioBufferSourceNode | undefined;

  /** Last wall-clock ms each sfx name played, for the per-name throttle. */
  private readonly lastSfxAt = new Map<string, number>();

  /** The currently-playing music source + its name (so we don't restart the same track). */
  private musicSource: AudioBufferSourceNode | undefined;
  private musicName = '';
  private musicMuted = false;

  /**
   * The active music PLAYLIST + a plain render-side cursor. When non-empty, tracks play
   * ONE AT A TIME (no per-track loop flag): each track's `onended` advances the cursor and
   * starts the next, wrapping at the end so the jukebox rotates forever. Empty when a single
   * looping track (playMusic) is used instead. The counter is a cosmetic client-side index —
   * never sim state.
   */
  private playlist: string[] = [];
  private playlistIndex = 0;
  /**
   * Monotonic music generation. Bumped every time music is (re)started or stopped so a
   * previous track's async load/onended (fired after we moved on) is recognised as stale
   * and ignored — it must not resurrect a stopped track or double-advance the playlist.
   */
  private musicGen = 0;

  /** Base URL for the audio route (dev server). */
  private readonly baseUrl: string;

  constructor(baseUrl = '') {
    this.baseUrl = baseUrl;
    const Ctor = audioContextCtor();
    if (!Ctor) {
      // Headless / unsupported: leave everything undefined; every method no-ops.
      this.ctx = undefined;
      this.evaGain = this.sfxGain = this.musicGain = undefined;
      return;
    }
    try {
      this.ctx = new Ctor();
      this.evaGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.evaGain.gain.value = EVA_GAIN;
      this.sfxGain.gain.value = SFX_GAIN;
      this.musicGain.gain.value = MUSIC_GAIN;
      this.evaGain.connect(this.ctx.destination);
      this.sfxGain.connect(this.ctx.destination);
      this.musicGain.connect(this.ctx.destination);
    } catch {
      this.ctx = undefined;
      this.evaGain = this.sfxGain = this.musicGain = undefined;
    }
    // Restore the persisted mute preference.
    this.musicMuted = readMutePref();
    if (this.musicGain) this.musicGain.gain.value = this.musicMuted ? 0 : MUSIC_GAIN;
  }

  /** True if a working audio context exists (audio can play). */
  active(yes:boolean):void{
    if(!this.ctx)return;
    if(yes)void this.ctx.resume().catch(()=>{});
    else void this.ctx.suspend().catch(()=>{});
  }

  get available(): boolean {
    return this.ctx !== undefined;
  }

  /** True if music is currently muted. */
  get muted(): boolean {
    return this.musicMuted;
  }

  /**
   * Attach a one-shot first-gesture handler that resumes the (suspended) context, so
   * the browser's autoplay policy is satisfied. Safe to call when audio is unavailable
   * (no-op). Listens on pointerdown + keydown; removes itself after the first.
   */
  unlockOnGesture(target: EventTarget = globalThis): void {
    if (!this.ctx) return;
    const unlock = (): void => {
      void this.ctx?.resume();
      target.removeEventListener('pointerdown', unlock);
      target.removeEventListener('keydown', unlock);
    };
    target.addEventListener('pointerdown', unlock);
    target.addEventListener('keydown', unlock);
  }

  /** Fetch + decode a sound by name (memoized). undefined on any failure. */
  private async load(name: string): Promise<AudioBuffer | undefined> {
    if (!this.ctx) return undefined;
    const cached = this.buffers.get(name);
    if (cached) return cached;
    const inflight = this.pending.get(name);
    if (inflight) return inflight;
    const p = (async (): Promise<AudioBuffer | undefined> => {
      try {
        const res = await fetch(this.baseUrl==='.'?'./audio/'+encodeURIComponent(name)+'.wav':`${this.baseUrl}/assets/audio/${encodeURIComponent(name)}`);
        if (!res.ok) return undefined;
        const bytes = await res.arrayBuffer();
        const buf = await this.ctx!.decodeAudioData(bytes);
        this.buffers.set(name, buf);
        return buf;
      } catch {
        return undefined;
      } finally {
        this.pending.delete(name);
      }
    })();
    this.pending.set(name, p);
    return p;
  }

  /** Play a decoded buffer on a gain node, returning the source (for looping/stop). */
  private playBuffer(buf: AudioBuffer, gain: GainNode, loop: boolean): AudioBufferSourceNode | undefined {
    if (!this.ctx) return undefined;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = loop;
    src.connect(gain);
    src.start();
    return src;
  }

  // --- EVA channel (queued, one at a time) ---------------------------------

  /**
   * Queue an EVA speech line by sound name. Lines play strictly one at a time in FIFO
   * order. No-op when audio is unavailable or `name` is empty.
   *
   * cycle-5 P1-2 hardening (drop-newest semantics, both gates are enqueue-time drops):
   *   * DUPLICATE SKIP — if the same stem is already queued or currently speaking, the new
   *     request is dropped (repeating the identical line back-to-back adds no information).
   *   * CAP — the queue never exceeds {@link EVA_QUEUE_CAP}; a distinct line arriving at a
   *     full queue is dropped rather than displacing older queued lines.
   *
   * CD-parity cycle-6 P0 — PRIORITY TIER: pass `{ priority: true }` for a line that must never
   * be starved by the routine cap (the match-end Victory/Defeat line). A priority line:
   *   (a) is NEVER dropped by {@link EVA_QUEUE_CAP};
   *   (b) PREEMPTS the queue — all waiting non-priority lines are flushed AND the currently
   *       speaking routine line is stopped, so the priority line begins promptly (retail cuts
   *       to the match-end line rather than waiting out a queued acknowledgement);
   *   (c) still respects the DUPLICATE gate (a priority line already playing/queued is skipped).
   */
  playEva(name: string, opts?: { priority?: boolean }): void {
    if (!this.ctx || !name) return;
    if (this.evaCurrent === name || this.evaQueue.includes(name)) return; // duplicate: skip
    if (opts?.priority) {
      // Preempt: drop every waiting line and stop the current one so this line plays now.
      this.evaQueue.length = 0;
      this.evaQueue.push(name);
      this.evaGen++; // invalidate the in-flight drain so it yields to the fresh one below
      this.stopEvaCurrent();
      this.evaPlaying = false;
      void this.drainEva();
      return;
    }
    if (this.evaQueue.length >= EVA_QUEUE_CAP) return; // full: drop newest
    this.evaQueue.push(name);
    if (!this.evaPlaying) void this.drainEva();
  }

  /** Play the next queued EVA line, chaining to the following one when it ends. */
  private async drainEva(): Promise<void> {
    if (!this.ctx || this.evaGain === undefined) return;
    const gen = this.evaGen;
    this.evaPlaying = true;
    while (this.evaQueue.length > 0 && gen === this.evaGen) {
      const name = this.evaQueue.shift()!;
      this.evaCurrent = name;
      const buf = await this.load(name);
      if (gen !== this.evaGen) return; // preempted while loading — the new drain owns playback
      if (!buf) continue;
      await new Promise<void>((resolve) => {
        this.evaSource = this.playBuffer(buf, this.evaGain!, false);
        if (!this.evaSource) return resolve();
        this.evaSource.onended = (): void => resolve();
      });
      if (gen !== this.evaGen) return; // preempted while this line played — yield to the new drain
    }
    this.evaCurrent = '';
    this.evaSource = undefined;
    this.evaPlaying = false;
  }

  /** Stop the currently-speaking EVA line (if any) without triggering its onended resolve chain. */
  private stopEvaCurrent(): void {
    if (this.evaSource) {
      this.evaSource.onended = null;
      try {
        this.evaSource.stop();
      } catch {
        /* already stopped */
      }
      this.evaSource = undefined;
    }
    this.evaCurrent = '';
  }

  /**
   * Clear the EVA queue and stop any line currently speaking. Bumps the generation so an
   * in-flight drain yields. Used on a hard match reset so stale lines don't carry across matches.
   */
  clearEva(): void {
    this.evaQueue.length = 0;
    this.evaGen++;
    this.stopEvaCurrent();
    this.evaPlaying = false;
  }

  // --- SFX channel (polyphonic, per-name throttled) ------------------------

  /**
   * Play a one-shot SFX by sound name. Polyphonic (overlapping sounds mix), but the
   * SAME name is throttled to at most one play per {@link SFX_THROTTLE_MS}. No-op when
   * audio is unavailable or `name` is empty.
   */
  playSfx(name: string): void {
    if (!this.ctx || this.sfxGain === undefined || !name) return;
    const now = this.now();
    const last = this.lastSfxAt.get(name) ?? -Infinity;
    if (now - last < SFX_THROTTLE_MS) return;
    this.lastSfxAt.set(name, now);
    void this.load(name).then((buf) => {
      if (buf) this.playBuffer(buf, this.sfxGain!, false);
    });
  }

  // --- MUSIC channel (single looping track OR a wrapping playlist) ---------

  /**
   * Start looping a SINGLE music theme by sound name (lower gain). If the same track is
   * already looping, does nothing. Switching tracks stops the previous one and clears any
   * active playlist. No-op when audio is unavailable or `name` is empty.
   */
  playMusic(name: string): void {
    if (!this.ctx || this.musicGain === undefined || !name) return;
    if (this.musicName === name && this.musicSource && this.playlist.length === 0) return;
    this.stopMusic();
    this.playlist = [];
    const gen = this.musicGen;
    this.musicName = name;
    void this.load(name).then((buf) => {
      // Guard against a race where the track was switched/stopped while loading.
      if (buf && gen === this.musicGen && this.musicName === name && !this.musicSource) {
        this.musicSource = this.playBuffer(buf, this.musicGain!, true);
      }
    });
  }

  /**
   * Start a music PLAYLIST: play each track once (no per-track loop), advancing to the next
   * on end and WRAPPING at the tail so the jukebox rotates forever. A single-entry playlist
   * still advances-and-wraps (i.e. replays that one track). Empty/absent input is a no-op.
   * Switching from a single looping track (or restarting) stops the previous one first.
   */
  playPlaylist(names: readonly string[]): void {
    if (!this.ctx || this.musicGain === undefined) return;
    const list = names.filter(Boolean);
    if (list.length === 0) return;
    this.stopMusic();
    this.playlist = [...list];
    this.playlistIndex = 0;
    this.startPlaylistTrack();
  }

  /** Load + play the current playlist track, chaining `onended` to the next (wrapping). */
  private startPlaylistTrack(): void {
    if (this.musicGain === undefined || this.playlist.length === 0) return;
    const gen = this.musicGen;
    const name = this.playlist[this.playlistIndex % this.playlist.length]!;
    this.musicName = name;
    void this.load(name).then((buf) => {
      // Stale (music was switched/stopped since we started loading): drop it.
      if (gen !== this.musicGen || this.musicSource) return;
      if (!buf) {
        // Unresolvable track: skip to the next so one bad stem can't stall the jukebox.
        this.advancePlaylist(gen);
        return;
      }
      const src = this.playBuffer(buf, this.musicGain!, false);
      this.musicSource = src;
      if (src) src.onended = (): void => this.advancePlaylist(gen);
    });
  }

  /** Advance the playlist cursor (wrapping) and start the next track, unless generation moved on. */
  private advancePlaylist(gen: number): void {
    if (gen !== this.musicGen) return; // a stop/switch happened; this ended track is stale
    this.musicSource = undefined;
    if (this.playlist.length === 0) return;
    this.playlistIndex = (this.playlistIndex + 1) % this.playlist.length;
    this.startPlaylistTrack();
  }

  /**
   * Stop the current music (loop or playlist) and clear the active playlist. Keeps the chosen
   * `musicName` for a later unmute/replay. Bumps the generation so any in-flight load/onended
   * for the stopped track is ignored.
   */
  stopMusic(): void {
    this.musicGen++;
    this.playlist = [];
    if (this.musicSource) {
      // Detach onended first so stop() cannot trigger a playlist advance.
      this.musicSource.onended = null;
      try {
        this.musicSource.stop();
      } catch {
        /* already stopped */
      }
      this.musicSource = undefined;
    }
  }

  /**
   * Toggle music mute, persisting the preference. Muting drops the music gain to 0
   * (the loop keeps running silently); unmuting restores it. Returns the new muted state.
   */
  toggleMusicMute(): boolean {
    this.musicMuted = !this.musicMuted;
    if (this.musicGain) this.musicGain.gain.value = this.musicMuted ? 0 : MUSIC_GAIN;
    writeMutePref(this.musicMuted);
    return this.musicMuted;
  }

  /** Wall-clock ms (render side, never sim time). */
  private now(): number {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }
}

/** Read the persisted music-mute preference (defaults to unmuted). */
function readMutePref(): boolean {
  try {
    return globalThis.localStorage?.getItem(MUSIC_MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Persist the music-mute preference. */
function writeMutePref(muted: boolean): void {
  try {
    globalThis.localStorage?.setItem(MUSIC_MUTE_KEY, muted ? '1' : '0');
  } catch {
    /* storage unavailable — preference just won't persist */
  }
}
