// Original club track, synthesised live with Web Audio. No audio files, no licences to clear,
// always exactly on the beat at any tempo. Style: Chinese club "慢摇" (manyao): four-on-the-floor
// kick, off-beat bass, claps, and a plucked lead on the pentatonic scale over a 6-4-1-5 progression.

const A4 = 440;
const hz = (semi) => A4 * Math.pow(2, semi / 12);
// One bar of eighth notes per chord; numbers are semitones above A4, null is a rest.
const LEAD = [
  [7, null, 5, 7, 10, 7, 5, 3],      // Am
  [5, null, 3, 5, 7, null, 3, 0],    // F
  [3, null, 5, 7, 10, 12, 10, 7],    // C
  [10, 7, 5, null, 5, 7, 5, 2],      // G
];
const BASS = [-24, -28, -21, -26];     // A1, F1, C2, G1

export class Music {
  constructor(ctx) {
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = 0.8;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.out.connect(comp).connect(ctx.destination);
    this.musicBus = ctx.createGain(); this.musicBus.connect(this.out);
    this.cueBus = ctx.createGain(); this.cueBus.connect(this.out);
    this.noise = this._noiseBuffer();
  }
  setMusicOn(on) { this.musicBus.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.03); }

  _noiseBuffer() {
    const b = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  _env(t, peak, dur, dest) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    g.connect(dest);
    return g;
  }
  _kick(t) {
    const o = this.ctx.createOscillator();
    o.frequency.setValueAtTime(160, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    o.connect(this._env(t, 0.9, 0.28, this.musicBus));
    o.start(t); o.stop(t + 0.3);
  }
  _noiseHit(t, freq, type, peak, dur) {
    const s = this.ctx.createBufferSource(); s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    s.connect(f).connect(this._env(t, peak, dur, this.musicBus));
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }
  _bass(t, semi, dur) {
    const o = this.ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(semi);
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(180, t + dur);
    o.connect(f).connect(this._env(t, 0.45, dur, this.musicBus));
    o.start(t); o.stop(t + dur + 0.02);
  }
  _pluck(t, semi, dur) {
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 4;
    f.frequency.setValueAtTime(5200, t); f.frequency.exponentialRampToValueAtTime(900, t + dur);
    f.connect(this._env(t, 0.13, dur, this.musicBus));
    for (const det of [-9, 9]) {
      const o = this.ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.value = hz(semi); o.detune.value = det;
      o.connect(f); o.start(t); o.stop(t + dur + 0.02);
    }
  }
  /** Schedule one beat of music starting at audio time t. */
  scheduleBeat(index, t, interval) {
    const bar = Math.floor(index / 4) % 4, beatInBar = index % 4, half = interval / 2;
    this._kick(t);
    if (beatInBar % 2 === 1) this._noiseHit(t, 1800, 'bandpass', 0.5, 0.14);   // clap on 2 and 4
    this._noiseHit(t + half, 8000, 'highpass', 0.22, 0.07);                    // open hat off-beat
    this._noiseHit(t + half / 2, 9000, 'highpass', 0.07, 0.03);
    this._noiseHit(t + half * 1.5, 9000, 'highpass', 0.07, 0.03);
    this._bass(t + half, BASS[bar], half * 0.9);                               // off-beat bass
    const notes = LEAD[bar];
    for (let e = 0; e < 2; e++) {
      const n = notes[beatInBar * 2 + e];
      if (n !== null) this._pluck(t + e * half, n, half * 0.95);
    }
  }
  /** Short referee cue on top of the music: 'throw' or 'point'. */
  cue(kind, t) {
    const freqs = kind === 'throw' ? [1318.5, 1976] : [1760, 2637];
    for (const fr of freqs) {
      const o = this.ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = fr;
      o.connect(this._env(t, 0.22, 0.16, this.cueBus));
      o.start(t); o.stop(t + 0.18);
    }
  }
}
