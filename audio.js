/* ==========================================================================
   AudioEngine - Zero-asset Web Audio API synthesizer for Ciao, Ciao...
   ========================================================================== */

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('ciaociao_muted') === '1';
    this._noiseBuffer = null;
  }

  isMuted() {
    return this.muted;
  }

  setMuted(val) {
    this.muted = Boolean(val);
    localStorage.setItem('ciaociao_muted', this.muted ? '1' : '0');
    return this.muted;
  }

  toggleMute() {
    const next = !this.muted;
    this.setMuted(next);
    if (!next) {
      this.unlock();
      this.playClick();
    }
    return next;
  }

  unlock() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!this.ctx) {
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _ready() {
    if (this.muted) return null;
    const ctx = this.unlock();
    if (!ctx || ctx.state === 'closed') return null;
    return ctx;
  }

  _getNoiseBuffer(ctx) {
    if (this._noiseBuffer && this._noiseBuffer.sampleRate === ctx.sampleRate) {
      return this._noiseBuffer;
    }
    const len = ctx.sampleRate * 1.2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this._noiseBuffer = buf;
    return buf;
  }

  _tone(ctx, freq, start, dur, type = 'triangle', vol = 0.16, endFreq = null) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + dur);
    }
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(vol, start + Math.min(0.015, dur * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  _noiseBurst(ctx, start, dur, filterFreq, q = 1.8, vol = 0.14, filterType = 'bandpass') {
    const src = ctx.createBufferSource();
    src.buffer = this._getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, start);
    filter.Q.setValueAtTime(q, start);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(vol, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(start);
    src.stop(start + dur + 0.03);
  }

  playClick() {
    const ctx = this._ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    this._tone(ctx, 560, t, 0.05, 'triangle', 0.11, 340);
  }

  // 筒を振るカラカラ音
  playCupShake() {
    const ctx = this._ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const hits = [0, 0.075, 0.15, 0.23, 0.31, 0.40, 0.50, 0.62, 0.74];
    hits.forEach((offset, idx) => {
      const pitch = 680 + (idx % 3) * 180 + Math.random() * 140;
      this._tone(ctx, pitch, now + offset, 0.045, 'triangle', 0.13, pitch * 0.58);
      this._noiseBurst(ctx, now + offset, 0.05, 1900 + idx * 120, 2.2, 0.11);
    });
  }

  // こっそり覗き込み音
  playPeek() {
    const ctx = this._ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    this._tone(ctx, 440, t, 0.11, 'sine', 0.09, 660);
    this._tone(ctx, 660, t + 0.07, 0.14, 'sine', 0.08, 880);
  }

  // 数字宣言の木琴音
  playDeclare() {
    const ctx = this._ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    this._tone(ctx, 523.25, t, 0.12, 'triangle', 0.16);
    this._tone(ctx, 659.25, t + 0.08, 0.18, 'triangle', 0.16);
  }

  // 信じるチャイム
  playBelieve() {
    const ctx = this._ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    this._tone(ctx, 587.33, t, 0.1, 'sine', 0.12);
    this._tone(ctx, 783.99, t + 0.07, 0.16, 'sine', 0.12);
  }

  // ダウト発生時の緊張ドラムロール
  playDoubtDrumroll() {
    const ctx = this._ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Dramatic alert accent
    this._tone(ctx, 220, now, 0.2, 'sawtooth', 0.12, 165);
    // Accelerating snare/tom hits over 1.15s
    let t = 0.06;
    let step = 0.095;
    let i = 0;
    while (t < 1.12) {
      const vol = 0.07 + (t / 1.15) * 0.13;
      this._noiseBurst(ctx, now + t, 0.055, 1100 + (i % 2) * 320, 1.5, vol);
      this._tone(ctx, 160 + (i % 2) * 28, now + t, 0.05, 'triangle', vol * 0.85, 115);
      t += step;
      step = Math.max(0.036, step * 0.92);
      i++;
    }
  }

  // 筒パカッとオープン音
  playCupOpen(isLie) {
    const ctx = this._ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    // Wooden pop
    this._tone(ctx, 240, t, 0.09, 'sine', 0.22, 620);
    this._noiseBurst(ctx, t, 0.07, 1400, 1.2, 0.16);
    if (isLie) {
      // Dramatic "gotcha!" chord
      this._tone(ctx, 440, t + 0.08, 0.35, 'sawtooth', 0.1, 415);
      this._tone(ctx, 622.25, t + 0.08, 0.38, 'triangle', 0.14);
      this._tone(ctx, 880, t + 0.12, 0.4, 'triangle', 0.12);
    } else {
      // Bright truth chime
      this._tone(ctx, 523.25, t + 0.08, 0.28, 'triangle', 0.15);
      this._tone(ctx, 659.25, t + 0.14, 0.3, 'triangle', 0.15);
      this._tone(ctx, 783.99, t + 0.2, 0.36, 'triangle', 0.16);
    }
  }

  // コマのトコトコ移動音
  playStep(stepIndex = 0) {
    const ctx = this._ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const base = 360 + (stepIndex % 4) * 45;
    this._tone(ctx, base, t, 0.07, 'triangle', 0.16, base * 1.18);
    this._noiseBurst(ctx, t, 0.03, 900, 2.0, 0.06);
  }

  // 落下時のスライドホイッスル＋沼への水しぶき音
  playFallSplash() {
    const ctx = this._ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Cartoon falling slide whistle
    this._tone(ctx, 980, now, 0.62, 'sine', 0.16, 175);
    this._tone(ctx, 490, now + 0.03, 0.58, 'triangle', 0.08, 110);
    // Water splash on impact (~0.62s)
    const splashAt = now + 0.6;
    this._noiseBurst(ctx, splashAt, 0.45, 780, 0.7, 0.26, 'bandpass');
    this._noiseBurst(ctx, splashAt + 0.03, 0.35, 2200, 0.9, 0.14, 'highpass');
    // Bubble bloop sounds
    this._tone(ctx, 210, splashAt + 0.12, 0.1, 'sine', 0.11, 460);
    this._tone(ctx, 280, splashAt + 0.24, 0.11, 'sine', 0.09, 540);
  }

  // ゴール達成音
  playGoal() {
    const ctx = this._ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this._tone(ctx, n, t + idx * 0.085, 0.24, 'triangle', 0.17);
    });
  }

  // 優勝ファンファーレ
  playVictory() {
    const ctx = this._ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const melody = [
      { f: 523.25, s: 0.0, d: 0.14 },
      { f: 659.25, s: 0.13, d: 0.14 },
      { f: 783.99, s: 0.26, d: 0.14 },
      { f: 1046.5, s: 0.40, d: 0.32 },
      { f: 783.99, s: 0.62, d: 0.14 },
      { f: 1046.5, s: 0.76, d: 0.65 }
    ];
    melody.forEach((m) => {
      this._tone(ctx, m.f, t + m.s, m.d, 'triangle', 0.19);
      this._tone(ctx, m.f * 0.5, t + m.s, m.d, 'sine', 0.1);
    });
  }

  // スタンプポップ音
  playStamp() {
    const ctx = this._ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    this._tone(ctx, 420, t, 0.08, 'sine', 0.12, 760);
  }
}

window.AudioEngine = AudioEngine;
