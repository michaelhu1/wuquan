// Original club track, synthesised live with Web Audio. No audio files, no licences to clear,
// always exactly on the beat at any tempo.
// Style: hard Chinese club bounce (慢摇 / 土嗨): distorted four-on-the-floor kick, off-beat donk
// bass, pumping minor-key saw stabs, a gliding lead, and a snare roll with a riser every 8 bars.

const hz = (semi) => 440 * Math.pow(2, semi / 12);   // semitones from A4
// 4-bar loop in A minor: Am, Am, F, G.
const ROOTS = [-36, -36, -40, -38];                  // A1, A1, F1, G1
const CHORDS = [[-12, -9, -5], [-12, -9, -5], [-16, -12, -9], [-14, -10, -7]];
const STAB = [1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0];   // 16th-note hits per bar
const LEAD = [                                        // 16th notes, semitones from A4, null = rest
  [0, null, 0, 7, null, 0, 5, null, 3, null, 0, null, 3, 5, null, 7],
  [0, null, 0, 7, null, 0, 5, null, 8, null, 7, null, 5, 3, null, 2],
  [-4, null, 0, 3, null, 0, 3, null, 8, null, 7, null, 5, null, 3, null],
  [-2, null, 2, 5, null, 2, 5, null, 7, null, 5, null, 2, null, -1, null],
];

export class Music {
  constructor(ctx) {
    this.ctx = ctx;
    this.out = ctx.createGain(); this.out.gain.value = 0.62;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10; limiter.ratio.value = 12; limiter.attack.value = 0.002; limiter.release.value = 0.12;
    this.out.connect(limiter).connect(ctx.destination);
    this.musicBus = ctx.createGain(); this.musicBus.connect(this.out);
    this.cueBus = ctx.createGain(); this.cueBus.connect(this.out);
    this.drive = this._shaper(3); this.drive.connect(this.musicBus);          // grit for kick and bass
    this.pump = ctx.createGain(); this.pump.connect(this.musicBus);           // ducks under every kick
    this.bassIn = ctx.createGain(); this.bassIn.connect(this.pump);
    this.bassDrive = this._shaper(5); this.bassDrive.connect(this.bassIn);
    this.noise = this._noiseBuffer();
    this.lastLead = null;
    this.trackBus = ctx.createGain(); this.trackBus.gain.value = 0.9; this.trackBus.connect(this.musicBus);
    this.source = null;
  }
  get trackOn() { return !!this.source; }
  /**
   * Play a decoded song so that its first beat lands at audio time `when`.
   * It loops over a whole number of bars, so the game's beat clock stays in phase forever.
   */
  startTrack(buffer, when, offset, interval) {
    this.stopTrack();
    const src = this.ctx.createBufferSource(); src.buffer = buffer;
    const bars = Math.floor((buffer.duration - offset - 0.05) / (interval * 4));
    if (bars >= 1) { src.loop = true; src.loopStart = offset; src.loopEnd = offset + bars * interval * 4; }
    src.connect(this.trackBus);
    src.start(when, offset);
    this.source = src;
  }
  stopTrack() {
    if (!this.source) return;
    try { this.source.stop(); } catch { /* already stopped */ }
    this.source.disconnect(); this.source = null;
  }
  setMusicOn(on) { this.musicBus.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.03); }

  _shaper(amount) {
    const ws = this.ctx.createWaveShaper(), n = 1024, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = Math.tanh(amount * x) / Math.tanh(amount); }
    ws.curve = curve; ws.oversample = '2x';
    return ws;
  }
  _noiseBuffer() {
    const b = this.ctx.createBuffer(1, this.ctx.sampleRate * 2, this.ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  _env(t, peak, dur, dest, attack = 0.002) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(dest);
    return g;
  }
  _kick(t) {
    const o = this.ctx.createOscillator();
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.07);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.3);
    o.connect(this._env(t, 1.0, 0.34, this.drive, 0.001));
    o.start(t); o.stop(t + 0.36);
    this._noise(t, 3500, 'highpass', 0.35, 0.012, this.musicBus);              // click
  }
  _noise(t, freq, type, peak, dur, dest = this.musicBus, sweepTo = null) {
    const s = this.ctx.createBufferSource(); s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    s.connect(f).connect(this._env(t, peak, dur, dest));
    s.start(t, Math.random()); s.stop(t + dur + 0.02);
  }
  _clap(t) {
    for (const d of [0, 0.011, 0.023]) this._noise(t + d, 1500, 'bandpass', 0.5, 0.05);
    this._noise(t + 0.03, 2200, 'bandpass', 0.38, 0.22);
    const o = this.ctx.createOscillator(); o.type = 'triangle';                // snare body
    o.frequency.setValueAtTime(240, t); o.frequency.exponentialRampToValueAtTime(150, t + 0.08);
    o.connect(this._env(t, 0.3, 0.1, this.musicBus)); o.start(t); o.stop(t + 0.12);
  }
  /** Off-beat "donk": square and saw through a snapping resonant filter, then distortion. */
  _donk(t, semi, dur) {
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 9;
    f.frequency.setValueAtTime(2600, t); f.frequency.exponentialRampToValueAtTime(160, t + dur * 0.8);
    f.connect(this._env(t, 0.5, dur, this.bassDrive, 0.003));
    for (const [type, oct] of [['square', 12], ['sawtooth', 0]]) {
      const o = this.ctx.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(hz(semi + oct) * 1.35, t);                    // pitch snap gives the "donk"
      o.frequency.exponentialRampToValueAtTime(hz(semi + oct), t + 0.03);
      o.connect(f); o.start(t); o.stop(t + dur + 0.02);
    }
  }
  _stab(t, chord, dur) {
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 2;
    f.frequency.setValueAtTime(4200, t); f.frequency.exponentialRampToValueAtTime(1100, t + dur);
    f.connect(this._env(t, 0.1, dur, this.pump, 0.004));
    for (const semi of chord) for (const det of [-14, 13]) {
      const o = this.ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.value = hz(semi); o.detune.value = det;
      o.connect(f); o.start(t); o.stop(t + dur + 0.02);
    }
  }
  _lead(t, semi, dur) {
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 6; f.frequency.value = 3000;
    f.connect(this._env(t, 0.085, dur, this.pump, 0.004));
    const from = this.lastLead ?? semi; this.lastLead = semi;
    for (const [type, det] of [['square', -7], ['sawtooth', 8]]) {
      const o = this.ctx.createOscillator(); o.type = type; o.detune.value = det;
      o.frequency.setValueAtTime(hz(from), t);                                 // glide from the last note
      o.frequency.exponentialRampToValueAtTime(hz(semi), t + 0.035);
      o.connect(f); o.start(t); o.stop(t + dur + 0.02);
    }
  }

  /** Schedule one beat of music starting at audio time t. */
  scheduleBeat(index, t, interval) {
    const barNo = Math.floor(index / 4), bar = barNo % 4, phrase = barNo % 8, beat = index % 4;
    const s = interval / 4;                                                    // one 16th note
    this._kick(t);
    this.pump.gain.cancelScheduledValues(t);
    this.pump.gain.setValueAtTime(0.18, t);
    this.pump.gain.linearRampToValueAtTime(1, t + interval * 0.6);
    if (beat % 2 === 1) this._clap(t);
    this._noise(t + 2 * s, 7000, 'highpass', 0.3, 0.11);                       // open hat off-beat
    this._noise(t + s, 9500, 'highpass', 0.09, 0.03);
    this._noise(t + 3 * s, 9500, 'highpass', 0.12, 0.03);
    this._donk(t + 2 * s, ROOTS[bar], s * 1.7);
    if (beat === 3) this._donk(t + 3.5 * s, ROOTS[bar] + 12, s * 0.5);         // pickup into the next bar
    for (let i = 0; i < 4; i++) {
      const step = beat * 4 + i;
      if (STAB[step]) this._stab(t + i * s, CHORDS[bar], s * 1.5);
      if (phrase >= 4 && LEAD[bar][step] !== null) this._lead(t + i * s, LEAD[bar][step], s * 1.6);
    }
    if (phrase === 0 && beat === 0) this._noise(t, 5000, 'highpass', 0.4, 1.4); // crash on the drop
    if (phrase === 7) {
      if (beat === 0) {                                                        // riser through the whole bar
        const src = this.ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
        const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 3;
        f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(9000, t + 4 * interval);
        const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.3, t + 4 * interval);
        g.gain.setValueAtTime(0.0001, t + 4 * interval + 0.01);
        src.connect(f).connect(g).connect(this.musicBus);
        src.start(t); src.stop(t + 4 * interval + 0.02);
      }
      const hits = beat < 2 ? 0 : beat === 2 ? 4 : 8;                          // snare roll: 16ths then 32nds
      for (let i = 0; i < hits; i++)
        this._noise(t + i * interval / hits, 2000, 'bandpass', 0.2 + 0.25 * (i / hits), 0.05);
    }
  }
  /** Short referee cue on top of the music: 'throw' or 'point'. */
  cue(kind, t) {
    const freqs = kind === 'throw' ? [1318.5, 1976] : [1760, 2637];
    for (const fr of freqs) {
      const o = this.ctx.createOscillator(); o.type = 'square'; o.frequency.value = fr;
      o.connect(this._env(t, 0.12, 0.13, this.cueBus));
      o.start(t); o.stop(t + 0.15);
    }
  }
}
