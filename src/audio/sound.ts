// 音樂與音效：音樂用玩家提供的四首 mp3，音效用 Web Audio 即時合成（不用另外的檔案）。
// 手機要等玩家第一次點擊後才能出聲，所以在 pointerup / touchend / click / keydown 解鎖。

export type Track = 'wild' | 'night' | 'town' | 'chase';

const FILES: Record<Track, string> = {
  wild: 'audio/wild-day.mp3',
  night: 'audio/night.mp3',
  town: 'audio/town.mp3',
  chase: 'audio/chase.mp3',
};

export const TRACK_LABEL: Record<Track, string> = { wild: '白天荒野', night: '夜晚', town: '小鎮探索', chase: '被殭屍追' };

const KEY = 'duskfall-3d:audio';
/** 音樂怎麼放：自動照情況換、固定一首、或關掉 */
export type MusicMode = 'auto' | Track | 'off';
export const MUSIC_MODES: { v: MusicMode; label: string }[] = [
  { v: 'auto', label: '🔁 自動換' },
  { v: 'wild', label: '🌲 白天荒野' },
  { v: 'night', label: '🌙 夜晚' },
  { v: 'town', label: '🏘️ 小鎮探索' },
  { v: 'chase', label: '🧟 被殭屍追' },
  { v: 'off', label: '🚫 關掉音樂' },
];
export interface AudioPrefs {
  music: number; // 0–1
  sfx: number; // 0–1
  mode: MusicMode;
  /** 全部靜音（音量設定不變，取消靜音就恢復） */
  muted: boolean;
}
function readPrefs(): AudioPrefs {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v && typeof v.music === 'number' && typeof v.sfx === 'number')
      return {
        music: clamp01(v.music),
        sfx: clamp01(v.sfx),
        mode: MUSIC_MODES.some((m) => m.v === v.mode) ? v.mode : 'auto',
        muted: v.muted === true,
      };
  } catch {
    /* 讀不到就用預設 */
  }
  return { music: 0.6, sfx: 0.8, mode: 'auto', muted: false };
}
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

type Ambient = 'rain' | 'wind';

class Sound {
  prefs: AudioPrefs = readPrefs();
  private listeners = new Set<(p: AudioPrefs) => void>();
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private els = new Map<Track, { el: HTMLAudioElement; gain: GainNode }>();
  private want: Track | null = null;
  /** 遊戲照情況要放的那首（自動模式才用得到） */
  private auto: Track | null = null;
  current: Track | null = null;
  private unlocked = false;
  private noiseBuf: AudioBuffer | null = null;
  private amb = new Map<Ambient, { gain: GainNode; level: number }>();
  private paused = false;

  constructor() {
    if (typeof window === 'undefined') return;
    const unlock = () => this.unlock();
    for (const ev of ['pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(ev, unlock, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend();
      else if (this.unlocked && !this.paused) void this.ctx.resume();
    });
  }

  subscribe(fn: (p: AudioPrefs) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  setPrefs(p: Partial<AudioPrefs>) {
    const modeChanged = p.mode !== undefined && p.mode !== this.prefs.mode;
    this.prefs = { ...this.prefs, ...p };
    this.prefs.music = clamp01(this.prefs.music);
    this.prefs.sfx = clamp01(this.prefs.sfx);
    try {
      localStorage.setItem(KEY, JSON.stringify(this.prefs));
    } catch {
      /* 存不了就算了 */
    }
    this.applyVolumes();
    if (modeChanged) this.apply();
    for (const fn of this.listeners) fn(this.prefs);
  }

  private applyVolumes() {
    if (!this.ctx || !this.musicBus || !this.sfxBus) return;
    const t = this.ctx.currentTime;
    this.master?.gain.setTargetAtTime(this.prefs.muted ? 0 : 1, t, 0.03);
    // 人耳對音量是對數感受，平方一下滑桿比較好調
    this.musicBus.gain.setTargetAtTime(this.prefs.music ** 2 * 0.9, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(this.prefs.sfx ** 2, t, 0.05);
  }

  /** 第一次點擊後建立音訊，手機上才會有聲音 */
  unlock() {
    if (this.unlocked && this.ctx?.state === 'running') return;
    try {
      // iOS：靜音鍵打開時也能出聲
      const nav = navigator as Navigator & { audioSession?: { type: string } };
      if (nav.audioSession) nav.audioSession.type = 'playback';
    } catch {
      /* 舊瀏覽器沒有 */
    }
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.musicBus = this.ctx.createGain();
      this.musicBus.connect(this.master);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.connect(this.master);
      this.applyVolumes();
    }
    if (this.ctx.state !== 'running' && !this.paused) void this.ctx.resume();
    this.unlocked = true;
    // 有些手機要在點擊當下叫 play() 才算數
    for (const t of Object.keys(FILES) as Track[]) {
      const ch = this.channel(t);
      if (ch && this.want === t && ch.el.paused) void ch.el.play().catch(() => {});
    }
    if (this.want) this.apply(true);
  }

  private channel(t: Track) {
    if (!this.ctx || !this.musicBus) return null;
    let ch = this.els.get(t);
    if (!ch) {
      const el = new Audio(FILES[t]); // 相對路徑，GitHub Pages 子路徑也能用
      el.loop = true;
      el.preload = 'auto';
      el.crossOrigin = 'anonymous';
      const src = this.ctx.createMediaElementSource(el);
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain);
      gain.connect(this.musicBus);
      ch = { el, gain };
      this.els.set(t, ch);
    }
    return ch;
  }

  /** 遊戲告訴我現在的情況該放哪首；玩家固定了某首或關掉，就照玩家的 */
  play(t: Track | null) {
    this.auto = t;
    this.apply();
  }

  /** 照模式算出真正要放的那首 */
  private apply(force = false) {
    const m = this.prefs.mode;
    const t = m === 'off' ? null : m === 'auto' ? this.auto : this.auto === null ? null : m;
    this.fadeTo(t, force);
  }

  /** 換音樂：舊的淡出、新的淡入 */
  private fadeTo(t: Track | null, force = false) {
    if (t === this.want && !force) return;
    this.want = t;
    if (!this.ctx || !this.unlocked) return;
    const now = this.ctx.currentTime;
    const fadeIn = t === 'chase' ? 0.6 : 2.5;
    const fadeOut = this.current === 'chase' ? 3.5 : 2.2;
    for (const [k, ch] of this.els) {
      if (k === t) continue;
      ch.gain.gain.cancelScheduledValues(now);
      ch.gain.gain.setValueAtTime(ch.gain.gain.value, now);
      ch.gain.gain.linearRampToValueAtTime(0, now + fadeOut);
      window.setTimeout(() => {
        if (this.want !== k) ch.el.pause();
      }, fadeOut * 1000 + 100);
    }
    this.current = t;
    if (!t) return;
    const ch = this.channel(t);
    if (!ch) return;
    if (ch.el.paused) {
      // 被追的音樂每次從頭；其他接著上次的位置，比較不會一直聽到開頭
      if (t === 'chase') ch.el.currentTime = 0;
      void ch.el.play().catch(() => {});
    }
    ch.gain.gain.cancelScheduledValues(now);
    ch.gain.gain.setValueAtTime(ch.gain.gain.value, now);
    ch.gain.gain.linearRampToValueAtTime(1, now + fadeIn);
  }

  /** 看地圖等暫停時，音樂和音效都停 */
  setPaused(p: boolean) {
    this.paused = p;
    if (!this.ctx) return;
    if (p) void this.ctx.suspend();
    else if (this.unlocked && !document.hidden) void this.ctx.resume();
  }

  debug() {
    return {
      state: this.ctx?.state ?? 'none',
      unlocked: this.unlocked,
      current: this.current,
      want: this.want,
      playing: [...this.els].filter(([, c]) => !c.el.paused).map(([k, c]) => ({ k, gain: +c.gain.gain.value.toFixed(2), t: +c.el.currentTime.toFixed(1) })),
      amb: [...this.amb].map(([k, a]) => ({ k, level: a.level })),
      prefs: this.prefs,
    };
  }

  // ---------- 音效 ----------
  private noise() {
    if (!this.ctx) return null;
    if (!this.noiseBuf) {
      const len = this.ctx.sampleRate * 2;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return this.noiseBuf;
  }

  private ready() {
    return this.ctx && this.sfxBus && this.unlocked && this.ctx.state === 'running' && this.prefs.sfx > 0;
  }

  /** 一段雜訊，經過濾波，用在槍聲、腳步、打擊 */
  private burst(o: { vol: number; dur: number; type: BiquadFilterType; freq: number; q?: number; freqEnd?: number; delay?: number; pan?: number }) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + (o.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noise();
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const f = ctx.createBiquadFilter();
    f.type = o.type;
    f.frequency.setValueAtTime(o.freq, t);
    if (o.freqEnd) f.frequency.exponentialRampToValueAtTime(o.freqEnd, t + o.dur);
    f.Q.value = o.q ?? 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(o.vol, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + o.dur);
    src.connect(f);
    f.connect(g);
    let out: AudioNode = g;
    if (o.pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, o.pan));
      g.connect(p);
      out = p;
    }
    out.connect(this.sfxBus!);
    src.start(t, Math.random() * 1.5, o.dur + 0.05);
  }

  private tone(o: { vol: number; dur: number; type: OscillatorType; f0: number; f1?: number; delay?: number; attack?: number }) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + (o.delay ?? 0);
    const osc = ctx.createOscillator();
    osc.type = o.type;
    osc.frequency.setValueAtTime(o.f0, t);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.vol, t + (o.attack ?? 0.008));
    g.gain.exponentialRampToValueAtTime(0.0008, t + o.dur);
    osc.connect(g);
    g.connect(this.sfxBus!);
    osc.start(t);
    osc.stop(t + o.dur + 0.05);
  }

  /** dist：離主角幾公尺，越遠越小聲；pan：左右 */
  sfx(name: Sfx, dist = 0, pan = 0) {
    if (!this.ready()) return;
    const fall = Math.max(0, 1 - dist / 40);
    if (fall <= 0.02) return;
    const v = (x: number) => x * fall;
    switch (name) {
      case 'pistol':
        this.burst({ vol: v(0.9), dur: 0.22, type: 'lowpass', freq: 5200, freqEnd: 300 });
        this.tone({ vol: v(0.5), dur: 0.12, type: 'square', f0: 160, f1: 50 });
        this.burst({ vol: v(0.25), dur: 0.6, type: 'lowpass', freq: 900, freqEnd: 120, delay: 0.04 });
        break;
      case 'shotgun':
        this.burst({ vol: v(1), dur: 0.35, type: 'lowpass', freq: 3800, freqEnd: 180 });
        this.tone({ vol: v(0.7), dur: 0.2, type: 'square', f0: 110, f1: 35 });
        this.burst({ vol: v(0.35), dur: 0.9, type: 'lowpass', freq: 700, freqEnd: 90, delay: 0.05 });
        break;
      case 'empty':
        this.burst({ vol: 0.35, dur: 0.04, type: 'highpass', freq: 3000 });
        break;
      case 'reload':
        this.burst({ vol: 0.3, dur: 0.05, type: 'bandpass', freq: 2500, q: 3 });
        this.burst({ vol: 0.35, dur: 0.06, type: 'bandpass', freq: 1800, q: 3, delay: 0.35 });
        break;
      case 'swing':
        this.burst({ vol: 0.28, dur: 0.18, type: 'bandpass', freq: 600, freqEnd: 2200, q: 1.5 });
        break;
      case 'hit':
        this.burst({ vol: v(0.7), dur: 0.12, type: 'lowpass', freq: 1400, freqEnd: 200 });
        this.tone({ vol: v(0.45), dur: 0.1, type: 'sine', f0: 140, f1: 60 });
        break;
      case 'zombieDie':
        this.tone({ vol: v(0.35), dur: 0.9, type: 'sawtooth', f0: 150, f1: 55, attack: 0.04 });
        this.burst({ vol: v(0.3), dur: 0.5, type: 'lowpass', freq: 500, delay: 0.25 });
        break;
      case 'groan': {
        const f = 85 + Math.random() * 40;
        this.tone({ vol: v(0.18), dur: 1.1, type: 'sawtooth', f0: f, f1: f * 0.7, attack: 0.25 });
        this.burst({ vol: v(0.08), dur: 1, type: 'bandpass', freq: 400, q: 4 });
        break;
      }
      case 'hurt':
        this.burst({ vol: 0.55, dur: 0.16, type: 'lowpass', freq: 900, freqEnd: 150 });
        this.tone({ vol: 0.3, dur: 0.25, type: 'triangle', f0: 330, f1: 180 });
        break;
      case 'bang':
        this.burst({ vol: v(0.8), dur: 0.25, type: 'lowpass', freq: 600, freqEnd: 80 });
        this.tone({ vol: v(0.4), dur: 0.2, type: 'sine', f0: 80, f1: 40 });
        break;
      case 'glass':
        for (let i = 0; i < 6; i++) this.tone({ vol: v(0.12), dur: 0.25 + Math.random() * 0.3, type: 'sine', f0: 2500 + Math.random() * 3500, delay: i * 0.03 });
        this.burst({ vol: v(0.5), dur: 0.35, type: 'highpass', freq: 3000 });
        break;
      case 'board':
        this.burst({ vol: 0.5, dur: 0.07, type: 'bandpass', freq: 1200, q: 2 });
        this.burst({ vol: 0.5, dur: 0.07, type: 'bandpass', freq: 1300, q: 2, delay: 0.22 });
        this.burst({ vol: 0.5, dur: 0.07, type: 'bandpass', freq: 1250, q: 2, delay: 0.44 });
        break;
      case 'chop':
        this.burst({ vol: 0.5, dur: 0.12, type: 'bandpass', freq: 700, q: 1.5 });
        break;
      case 'step':
        this.burst({ vol: 0.07, dur: 0.07, type: 'lowpass', freq: 700, pan });
        break;
      case 'pickup':
        this.tone({ vol: 0.12, dur: 0.12, type: 'triangle', f0: 660 });
        this.tone({ vol: 0.12, dur: 0.16, type: 'triangle', f0: 990, delay: 0.07 });
        break;
      case 'door':
        this.burst({ vol: 0.25, dur: 0.35, type: 'bandpass', freq: 380, freqEnd: 220, q: 6 });
        break;
      case 'click':
        this.burst({ vol: 0.2, dur: 0.03, type: 'highpass', freq: 2500 });
        break;
      case 'eat':
        for (let i = 0; i < 3; i++) this.burst({ vol: 0.15, dur: 0.06, type: 'bandpass', freq: 1600, q: 2, delay: i * 0.16 });
        break;
      case 'shade':
        this.tone({ vol: 0.14, dur: 1.6, type: 'sine', f0: 220, f1: 110, attack: 0.5 });
        this.tone({ vol: 0.1, dur: 1.6, type: 'sine', f0: 233, f1: 116, attack: 0.5 });
        break;
      case 'thunder':
        this.burst({ vol: v(0.9), dur: 2.6, type: 'lowpass', freq: 380, freqEnd: 60, delay: 0.2 + dist / 340 });
        this.burst({ vol: v(0.4), dur: 0.5, type: 'lowpass', freq: 1500, freqEnd: 200, delay: dist / 340 });
        break;
    }
  }

  /** 下雨、刮風的環境聲（0–1）*/
  ambient(kind: Ambient, level: number) {
    if (!this.ctx || !this.sfxBus || !this.unlocked) return;
    let a = this.amb.get(kind);
    if (!a) {
      if (level <= 0.01) return;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noise();
      src.loop = true;
      const f = this.ctx.createBiquadFilter();
      if (kind === 'rain') {
        f.type = 'highpass';
        f.frequency.value = 900;
      } else {
        f.type = 'bandpass';
        f.frequency.value = 320;
        f.Q.value = 0.6;
        // 風聲有起伏
        const lfo = this.ctx.createOscillator();
        lfo.frequency.value = 0.13;
        const lg = this.ctx.createGain();
        lg.gain.value = 180;
        lfo.connect(lg);
        lg.connect(f.frequency);
        lfo.start();
      }
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      src.connect(f);
      f.connect(gain);
      gain.connect(this.sfxBus);
      src.start();
      a = { gain, level: 0 };
      this.amb.set(kind, a);
    }
    if (Math.abs(a.level - level) < 0.02) return;
    a.level = level;
    a.gain.gain.setTargetAtTime(level * (kind === 'rain' ? 0.32 : 0.4), this.ctx.currentTime, 0.8);
  }
}

export type Sfx =
  | 'pistol'
  | 'shotgun'
  | 'empty'
  | 'reload'
  | 'swing'
  | 'hit'
  | 'zombieDie'
  | 'groan'
  | 'hurt'
  | 'bang'
  | 'glass'
  | 'board'
  | 'chop'
  | 'step'
  | 'pickup'
  | 'door'
  | 'click'
  | 'eat'
  | 'shade'
  | 'thunder';

export const sound = new Sound();
