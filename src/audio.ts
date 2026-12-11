export type BgmState = "playing" | "waiting" | "paused" | "disabled";

const KEY_MUTED = "timefall.bgm.muted";
const KEY_VOL = "timefall.bgm.volume";
const DEFAULT_VOL = 0.45;
const FADE_MS = 1400;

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

export class BgmController {
  private audio: HTMLAudioElement | null = null;
  private state: BgmState = "paused";
  private volume = DEFAULT_VOL;
  private hasStoredVolume = false;
  private userMuted: boolean | null = null;
  private enabled = true;
  private customUrl = "";
  private startTime = 0;
  private activeSrc = "";
  private seekAttempted = false;
  private started = false;
  private fadeRaf = 0;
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
  }

  get currentState(): BgmState {
    return this.state;
  }

  get currentVolume(): number {
    return this.volume;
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

  private effectiveStartTime(): number {
    return this.customUrl.trim() && this.startTime > 0 ? this.startTime : 0;
  }

  private resolvedSrc(): string {
    return this.customUrl.trim() || `${import.meta.env.BASE_URL}audio/theme-27s.mp3`;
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
    const src = this.resolvedSrc();
    const offset = this.effectiveStartTime();
    if (!this.audio) {
      const a = new Audio();
      a.loop = offset <= 0;
      a.preload = "auto";
      a.volume = this.volume;
      a.addEventListener("loadedmetadata", () => this.tryInitialSeekOnce(a));
      a.addEventListener("ended", () => {
        const curOffset = this.effectiveStartTime();
        if (curOffset > 0 && this.state === "playing") {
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
        if (a.ended && this.effectiveStartTime() > 0) return;
        if (this.state === "playing") this.setState(this.userMuted === true ? "paused" : this.enabled ? "paused" : "disabled");
      });
      this.audio = a;
    }
    this.audio.loop = offset <= 0;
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
    try {
      if (fade) audio.volume = 0;
      else audio.volume = this.volume;
      await audio.play();
      this.unbindUnlock();
      if (fade) this.fadeIn(audio);
      this.setState("playing");
    } catch {
      // Blocked by browser autoplay policy: arm first-interaction unlock.
      this.setState("waiting");
      this.bindUnlock();
    }
  }

  configure(opts: { enabled?: boolean; url?: string; defaultVolume?: number; startTime?: number }) {
    const nextEnabled = opts.enabled !== false;
    const nextUrl = typeof opts.url === "string" ? opts.url.trim() : "";
    const urlChanged = nextUrl !== this.customUrl;
    const enabledChanged = nextEnabled !== this.enabled;
    this.enabled = nextEnabled;
    this.customUrl = nextUrl;

    if (typeof opts.startTime === "number" && Number.isFinite(opts.startTime) && opts.startTime >= 0) {
      this.startTime = opts.startTime;
      if (this.audio) this.audio.loop = this.effectiveStartTime() <= 0;
    }

    if (!this.hasStoredVolume && typeof opts.defaultVolume === "number" && Number.isFinite(opts.defaultVolume)) {
      const nextVol = Math.min(1, Math.max(0, opts.defaultVolume));
      if (nextVol !== this.volume) {
        this.volume = nextVol;
        if (this.audio && !this.fadeRaf) this.audio.volume = nextVol;
        this.emit();
      }
    }

    if (!this.started) {
      if (!nextEnabled && this.userMuted === null) this.setState("disabled");
      return;
    }

    if (!nextEnabled && this.userMuted === null) {
      this.unbindUnlock();
      this.cancelFade();
      this.audio?.pause();
      this.setState("disabled");
      return;
    }

    if (urlChanged && this.audio) {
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
      this.play();
      return;
    }
    this.emit();
  }
}

export const bgm = new BgmController();
