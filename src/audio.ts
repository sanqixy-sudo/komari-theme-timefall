export type BgmState = "playing" | "waiting" | "paused" | "disabled";
export type BgmSourceMode = "cdn" | "local";

export interface BgmTrack {
  title: string;
  url: string;
  builtin?: boolean;
}

const KEY_MUTED = "timefall.bgm.muted";
const KEY_VOL = "timefall.bgm.volume";
const KEY_SHUFFLE = "timefall.bgm.shuffle";
const DEFAULT_VOL = 0.45;
const DEFAULT_TIMEOUT_SEC = 6;
const FADE_MS = 1400;
const CDN_BASE = "https://cdn.jsdelivr.net/gh/sanqixy-sudo/komari-theme-timefall@main/assets/bgm/";

const DEFAULT_CDN_TRACKS: BgmTrack[] = [
  { title: "Don't Be So Serious (27s)", url: `${CDN_BASE}dont-be-so-serious-27s.mp3` },
  { title: "Bones", url: `${CDN_BASE}bones.mp3` },
  { title: "Poznań", url: `${CDN_BASE}poznan.mp3` },
  { title: "Don't Be So Serious", url: `${CDN_BASE}dont-be-so-serious.mp3` },
];

function localFallbackTrack(): BgmTrack {
  return {
    title: "Don't Be So Serious",
    url: `${import.meta.env.BASE_URL}audio/theme-27s.mp3`,
    builtin: true,
  };
}

function readStorage(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

function writeStorage(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* ignore private mode */ }
}

function canSeekTo(audio: HTMLAudioElement, target: number): boolean {
  try {
    for (let i = 0; i < audio.seekable.length; i++) {
      if (audio.seekable.start(i) <= target && target <= audio.seekable.end(i)) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

function titleFromUrl(url: string, index: number): string {
  try {
    const u = new URL(url, location.href);
    const seg = decodeURIComponent(u.pathname.split("/").pop() || "").replace(/\.[a-z0-9]{2,5}$/i, "").trim();
    if (seg) return seg;
  } catch {
    /* ignore */
  }
  return `Track ${index + 1}`;
}

function parsePlaylist(raw: string, sourceMode: BgmSourceMode): BgmTrack[] {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
  const out: BgmTrack[] = [];
  for (const line of lines) {
    const sep = line.search(/\s*[|｜]\s*https?:\/\/|\s*[|｜]\s*\//i);
    if (sep > 0) {
      const title = line.slice(0, sep).trim();
      const url = line.slice(sep).replace(/^\s*[|｜]\s*/, "").trim();
      if (url) out.push({ title: title || titleFromUrl(url, out.length), url });
    } else {
      out.push({ title: titleFromUrl(line, out.length), url: line });
    }
  }
  if (out.length) return out;
  if (sourceMode === "local") return [localFallbackTrack()];
  return DEFAULT_CDN_TRACKS.map((t) => ({ ...t }));
}

export class BgmController {
  private audio: HTMLAudioElement | null = null;
  private state: BgmState = "paused";
  private volume = DEFAULT_VOL;
  private hasStoredVolume = false;
  private userMuted: boolean | null = null;
  private enabled = true;
  private sourceMode: BgmSourceMode = "cdn";
  private localFallback = true;
  private fallbackTimeoutMs = DEFAULT_TIMEOUT_SEC * 1000;
  private usingLocalFallback = false;
  private rawPlaylist = "";
  private tracks: BgmTrack[] = parsePlaylist("", "cdn");
  private trackIndex = 0;
  private shuffle = false;
  private hasStoredShuffle = false;
  private shuffleBag: number[] = [];
  private history: number[] = [];
  private startTime = 0;
  private activeSrc = "";
  private seekAttempted = false;
  private started = false;
  private fadeRaf = 0;
  private fallbackTimer = 0;
  private unlockBound = false;
  private listeners = new Set<() => void>();

  constructor() {
    const rawVol = readStorage(KEY_VOL);
    if (rawVol !== null && rawVol.trim() !== "") {
      const savedVol = Number(rawVol);
      if (Number.isFinite(savedVol) && savedVol >= 0 && savedVol <= 1) {
        this.volume = savedVol;
        this.hasStoredVolume = true;
      }
    }
    const savedMuted = readStorage(KEY_MUTED);
    if (savedMuted === "1") this.userMuted = true;
    else if (savedMuted === "0") this.userMuted = false;
    const savedShuffle = readStorage(KEY_SHUFFLE);
    if (savedShuffle === "1" || savedShuffle === "0") {
      this.shuffle = savedShuffle === "1";
      this.hasStoredShuffle = true;
    }
  }

  get currentState(): BgmState {
    return this.state;
  }

  get currentVolume(): number {
    return this.volume;
  }

  get trackCount(): number {
    return this.usingLocalFallback ? 1 : this.tracks.length;
  }

  get currentTrackIndex(): number {
    return this.usingLocalFallback ? 0 : this.trackIndex;
  }

  get currentTrackTitle(): string {
    return this.currentTrack().title || "Timefall";
  }

  get isLocalFallbackActive(): boolean {
    return this.usingLocalFallback;
  }

  get isShuffle(): boolean {
    return this.shuffle;
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  private setState(next: BgmState) {
    if (this.state === next) return;
    this.state = next;
    this.emit();
  }

  private currentTrack(): BgmTrack {
    if (this.usingLocalFallback) return localFallbackTrack();
    return this.tracks[this.trackIndex] ?? this.tracks[0];
  }

  private effectiveStartTime(): number {
    const tr = this.currentTrack();
    if (tr.builtin || this.usingLocalFallback) return 0;
    // Default CDN tracks already include the trimmed 27s version first; only apply custom start when user entered custom URLs.
    return this.rawPlaylist.trim() && this.startTime > 0 ? this.startTime : 0;
  }

  private shouldUseNativeLoop(): boolean {
    return this.trackCount === 1 && this.effectiveStartTime() <= 0;
  }

  private clearFallbackTimer() {
    if (this.fallbackTimer) {
      window.clearTimeout(this.fallbackTimer);
      this.fallbackTimer = 0;
    }
  }

  private armFallbackTimer(audio: HTMLAudioElement) {
    this.clearFallbackTimer();
    const tr = this.currentTrack();
    if (!this.localFallback || tr.builtin || this.usingLocalFallback) return;
    const expectedSrc = tr.url;
    this.fallbackTimer = window.setTimeout(() => {
      this.fallbackTimer = 0;
      if (this.activeSrc !== expectedSrc || this.usingLocalFallback) return;
      if (this.state === "paused" || this.state === "disabled" || this.state === "waiting") return;
      if (audio.readyState < 3 && audio.currentTime < 0.2) {
        this.activateLocalFallback();
      }
    }, this.fallbackTimeoutMs);
  }

  private activateLocalFallback() {
    if (!this.localFallback || this.usingLocalFallback) return;
    this.clearFallbackTimer();
    this.usingLocalFallback = true;
    this.ensureAudio();
    this.emit();
    if (this.userMuted !== true && this.state !== "disabled" && this.state !== "waiting") {
      void this.tryPlay(true);
    }
  }

  private tryInitialSeekOnce(audio: HTMLAudioElement) {
    if (this.seekAttempted) return;
    const offset = this.effectiveStartTime();
    if (offset <= 0) {
      this.seekAttempted = true;
      return;
    }
    if (audio.readyState < 1) return;
    this.seekAttempted = true;
    const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : Infinity;
    const target = dur < Infinity ? Math.min(offset, Math.max(0, dur - 1)) : offset;
    if (target <= 0 || !canSeekTo(audio, target)) return;
    try {
      audio.currentTime = target;
    } catch {
      /* server does not support seeking; play cleanly from 0 */
    }
  }

  private ensureAudio(): HTMLAudioElement {
    const src = this.currentTrack().url;
    if (!this.audio) {
      const a = new Audio();
      a.loop = this.shouldUseNativeLoop();
      a.preload = "auto";
      a.volume = this.volume;
      a.addEventListener("loadedmetadata", () => this.tryInitialSeekOnce(a));
      a.addEventListener("canplay", () => this.clearFallbackTimer());
      a.addEventListener("playing", () => this.clearFallbackTimer());
      a.addEventListener("error", () => {
        if (!this.currentTrack().builtin && this.localFallback && !this.usingLocalFallback && this.started && this.userMuted !== true) {
          this.activateLocalFallback();
        }
      });
      a.addEventListener("ended", () => {
        if (this.state !== "playing") return;
        if (this.trackCount > 1) {
          this.switchTrack(1, false);
          return;
        }
        const curOffset = this.effectiveStartTime();
        if (curOffset > 0) {
          const dur = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : Infinity;
          const target = dur < Infinity ? Math.min(curOffset, Math.max(0, dur - 1)) : curOffset;
          if (canSeekTo(a, target)) {
            try { a.currentTime = target; } catch { /* ignore */ }
          } else {
            try { a.currentTime = 0; } catch { /* ignore */ }
          }
          void a.play().catch(() => {});
        }
      });
      a.addEventListener("play", () => this.setState("playing"));
      a.addEventListener("pause", () => {
        if (a.ended && !this.shouldUseNativeLoop()) return;
        if (this.state === "playing") this.setState(this.userMuted === true ? "paused" : this.enabled ? "paused" : "disabled");
      });
      this.audio = a;
    }
    this.audio.loop = this.shouldUseNativeLoop();
    if (this.activeSrc !== src) {
      this.activeSrc = src;
      this.seekAttempted = false;
      this.audio.src = src;
    }
    return this.audio;
  }

  private cancelFade() {
    if (this.fadeRaf) {
      cancelAnimationFrame(this.fadeRaf);
      this.fadeRaf = 0;
    }
  }

  private fadeIn(audio: HTMLAudioElement) {
    this.cancelFade();
    const target = this.volume;
    if (target <= 0) {
      audio.volume = 0;
      return;
    }
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      audio.volume = target;
      return;
    }
    audio.volume = 0;
    const t0 = performance.now();
    const step = (ts: number) => {
      const p = Math.min(1, Math.max(0, (ts - t0) / FADE_MS));
      audio.volume = Math.min(1, Math.max(0, target * (1 - Math.pow(1 - p, 2))));
      if (p < 1 && !audio.paused) this.fadeRaf = requestAnimationFrame(step);
      else this.fadeRaf = 0;
    };
    this.fadeRaf = requestAnimationFrame(step);
  }

  private bindUnlock() {
    if (this.unlockBound) return;
    this.unlockBound = true;
    const wake = (ev: Event) => {
      if (ev.target instanceof Element && ev.target.closest(".sd-bgm-menu")) return;
      this.unbindUnlock();
      if (this.state !== "waiting") return;
      void this.tryPlay(true);
    };
    this.wakeHandler = wake;
    for (const ev of ["pointerdown", "keydown", "touchstart"] as const) {
      window.addEventListener(ev, wake, { capture: true, passive: true });
    }
  }

  private wakeHandler: ((ev: Event) => void) | null = null;

  private unbindUnlock() {
    if (!this.unlockBound || !this.wakeHandler) return;
    this.unlockBound = false;
    for (const ev of ["pointerdown", "keydown", "touchstart"] as const) {
      window.removeEventListener(ev, this.wakeHandler, { capture: true });
    }
    this.wakeHandler = null;
  }

  private async tryPlay(fade: boolean) {
    const audio = this.ensureAudio();
    this.tryInitialSeekOnce(audio);
    this.armFallbackTimer(audio);
    try {
      if (fade) audio.volume = 0;
      else audio.volume = this.volume;
      await audio.play();
      this.unbindUnlock();
      if (fade) this.fadeIn(audio);
      this.setState("playing");
      if (audio.readyState >= 3) this.clearFallbackTimer();
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      if (name === "NotAllowedError") {
        // Blocked by browser autoplay policy: do not trigger network fallback; wait for first gesture.
        this.clearFallbackTimer();
        this.setState("waiting");
        this.bindUnlock();
        return;
      }
      if (name !== "AbortError" && !this.currentTrack().builtin && this.localFallback && !this.usingLocalFallback) {
        this.activateLocalFallback();
        return;
      }
      this.clearFallbackTimer();
      this.setState("waiting");
      this.bindUnlock();
    }
  }

  private pickShuffleIndex(exclude: number): number {
    const n = this.tracks.length;
    if (n <= 1) return 0;
    this.shuffleBag = this.shuffleBag.filter((idx) => idx >= 0 && idx < n && idx !== exclude);
    if (!this.shuffleBag.length) {
      for (let i = 0; i < n; i++) {
        if (i !== exclude) this.shuffleBag.push(i);
      }
      for (let i = this.shuffleBag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.shuffleBag[i], this.shuffleBag[j]] = [this.shuffleBag[j], this.shuffleBag[i]];
      }
    }
    return this.shuffleBag.pop() ?? 0;
  }

  private switchTrack(delta: number, userTriggered: boolean) {
    if (this.tracks.length <= 1) return;
    this.usingLocalFallback = false;
    if (this.shuffle) {
      if (delta < 0 && this.history.length) {
        this.trackIndex = this.history.pop()!;
      } else {
        this.history.push(this.trackIndex);
        if (this.history.length > 30) this.history.shift();
        this.trackIndex = this.pickShuffleIndex(this.trackIndex);
      }
    } else {
      this.trackIndex = (this.trackIndex + delta + this.tracks.length) % this.tracks.length;
    }
    if (userTriggered) {
      this.userMuted = false;
      writeStorage(KEY_MUTED, "0");
    }
    const shouldPlay = userTriggered || this.state === "playing";
    this.ensureAudio();
    this.emit();
    if (shouldPlay) void this.tryPlay(false);
  }

  next() {
    this.switchTrack(1, true);
  }

  prev() {
    this.switchTrack(-1, true);
  }

  toggleShuffle() {
    this.shuffle = !this.shuffle;
    this.hasStoredShuffle = true;
    this.shuffleBag = [];
    writeStorage(KEY_SHUFFLE, this.shuffle ? "1" : "0");
    this.emit();
  }

  configure(opts: {
    enabled?: boolean;
    source?: BgmSourceMode;
    localFallback?: boolean;
    fallbackTimeoutSec?: number;
    shuffle?: boolean;
    url?: string;
    defaultVolume?: number;
    startTime?: number;
  }) {
    const nextEnabled = opts.enabled !== false;
    const nextSource: BgmSourceMode = opts.source === "local" ? "local" : "cdn";
    const nextRaw = typeof opts.url === "string" ? opts.url.trim() : "";
    const playlistChanged = nextRaw !== this.rawPlaylist || nextSource !== this.sourceMode;
    const enabledChanged = nextEnabled !== this.enabled;
    this.enabled = nextEnabled;
    this.localFallback = opts.localFallback !== false;
    if (!this.hasStoredShuffle && typeof opts.shuffle === "boolean" && opts.shuffle !== this.shuffle) {
      this.shuffle = opts.shuffle;
      this.shuffleBag = [];
    }
    if (typeof opts.fallbackTimeoutSec === "number" && Number.isFinite(opts.fallbackTimeoutSec)) {
      this.fallbackTimeoutMs = Math.min(30, Math.max(2, opts.fallbackTimeoutSec)) * 1000;
    }

    if (playlistChanged) {
      this.rawPlaylist = nextRaw;
      this.sourceMode = nextSource;
      this.usingLocalFallback = false;
      this.tracks = parsePlaylist(nextRaw, nextSource);
      this.shuffleBag = [];
      this.history = [];
      if (this.trackIndex >= this.tracks.length) this.trackIndex = 0;
    }

    if (!this.started && this.shuffle && this.tracks.length > 1) {
      this.trackIndex = Math.floor(Math.random() * this.tracks.length);
    }

    if (typeof opts.startTime === "number" && Number.isFinite(opts.startTime) && opts.startTime >= 0) {
      this.startTime = opts.startTime;
      if (this.audio) this.audio.loop = this.shouldUseNativeLoop();
    }

    if (!this.hasStoredVolume && typeof opts.defaultVolume === "number" && Number.isFinite(opts.defaultVolume)) {
      const nextVol = Math.min(1, Math.max(0, opts.defaultVolume));
      if (nextVol !== this.volume) {
        this.volume = nextVol;
        if (this.audio && !this.fadeRaf) this.audio.volume = nextVol;
      }
    }

    if (playlistChanged) this.emit();

    if (!this.started) {
      if (!nextEnabled && this.userMuted === null) this.setState("disabled");
      return;
    }

    if (!nextEnabled && this.userMuted === null) {
      this.clearFallbackTimer();
      this.unbindUnlock();
      this.cancelFade();
      this.audio?.pause();
      this.setState("disabled");
      return;
    }

    if (playlistChanged && this.audio) {
      const wasPlaying = !this.audio.paused;
      this.ensureAudio();
      if (wasPlaying) void this.tryPlay(false);
    } else if (enabledChanged && nextEnabled && this.userMuted !== true && this.state === "disabled") {
      void this.tryPlay(true);
    }
  }

  start() {
    if (this.started) return;
    this.started = true;
    if (!this.enabled && this.userMuted === null) {
      this.setState("disabled");
      return;
    }
    if (this.userMuted === true) {
      this.setState("paused");
      return;
    }
    void this.tryPlay(true);
  }

  toggle() {
    if (this.state === "playing") {
      this.pause();
    } else {
      this.play();
    }
  }

  play() {
    this.userMuted = false;
    writeStorage(KEY_MUTED, "0");
    void this.tryPlay(true);
  }

  pause() {
    this.userMuted = true;
    writeStorage(KEY_MUTED, "1");
    this.clearFallbackTimer();
    this.unbindUnlock();
    this.cancelFade();
    this.audio?.pause();
    this.setState("paused");
  }

  setVolume(val: number) {
    const clamped = Math.min(1, Math.max(0, val));
    this.volume = clamped;
    writeStorage(KEY_VOL, clamped.toFixed(2));
    this.cancelFade();
    if (this.audio) this.audio.volume = clamped;
    if (clamped === 0 && this.state === "playing") {
      this.pause();
      return;
    }
    if (clamped > 0 && this.state === "paused" && this.userMuted === true) {
      // Update the slider while play() is waiting for buffered media.
      this.emit();
      this.play();
      return;
    }
    this.emit();
  }
}

export const bgm = new BgmController();
