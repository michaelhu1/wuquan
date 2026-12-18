// Tempo and beat detection for a decoded song. Pure maths on a Float32Array, no Web Audio needed.
// Good for music with a steady kick (club, house, hardstyle, pop); not for tracks that change tempo.

const HOP = 256;

/** Onset envelope of the low end: how much the bass energy jumps at each hop. */
function onsetEnvelope(samples, sampleRate, maxSeconds) {
  const n = Math.min(samples.length, Math.floor(maxSeconds * sampleRate));
  const hops = Math.floor(n / HOP), env = new Float32Array(hops);
  const a = Math.exp(-2 * Math.PI * 180 / sampleRate);    // one-pole low-pass near 180 Hz keeps the kick
  let lp = 0, prev = 0;
  for (let h = 0; h < hops; h++) {
    let e = 0;
    for (let i = h * HOP, end = i + HOP; i < end; i++) { lp = a * lp + (1 - a) * samples[i]; e += lp * lp; }
    const le = Math.log(1e-9 + e);
    env[h] = Math.max(0, le - prev); prev = le;
  }
  env[0] = 0;
  return env;
}

/** Sum the envelope on a beat grid; returns the best score and phase (in hops) for this interval. */
function combScore(env, interval, phaseStep, sharp = false) {
  let best = -1, bestPhase = 0;
  for (let phase = 0; phase < interval; phase += phaseStep) {
    let s = 0, k = 0;
    for (let p = phase; p < env.length - 1; p += interval, k++) {
      const i = Math.round(p);
      if (sharp) { const j = Math.floor(p), f = p - j; s += env[j] * (1 - f) + env[j + 1] * f; }   // exact position
      else s += Math.max(env[i - 1] || 0, env[i], env[i + 1]);
    }
    s /= Math.max(k, 1);
    if (s > best) { best = s; bestPhase = phase; }
  }
  return { score: best, phase: bestPhase };
}

/**
 * Returns { bpm, offset } where offset is the time in seconds of the first beat.
 * bpm is searched between minBpm and maxBpm.
 */
export function detectBeat(samples, sampleRate, { minBpm = 85, maxBpm = 175, maxSeconds = 90 } = {}) {
  const env = onsetEnvelope(samples, sampleRate, maxSeconds);
  const hopsPerSec = sampleRate / HOP;
  const intervalOf = (bpm) => 60 / bpm * hopsPerSec;
  let best = { score: -1, bpm: 120, phase: 0 };
  for (let bpm = minBpm; bpm <= maxBpm; bpm += 0.5) {      // coarse
    const r = combScore(env, intervalOf(bpm), 2);
    if (r.score > best.score) best = { ...r, bpm };
  }
  const centre = best.bpm;
  best = { score: -1, bpm: centre, phase: 0 };
  for (let bpm = centre - 0.6; bpm <= centre + 0.6; bpm += 0.01) {   // fine: exact positions, so a wrong tempo smears
    const r = combScore(env, intervalOf(bpm), 0.5, true);
    if (r.score > best.score) best = { ...r, bpm };
  }
  let bpm = Math.round(best.bpm * 100) / 100;
  // Produced tracks are almost always a whole number; snap when we are close and it scores as well.
  const whole = Math.round(bpm);
  if (Math.abs(bpm - whole) <= 0.12) {
    const r = combScore(env, intervalOf(whole), 0.5, true);
    if (r.score >= best.score * 0.97) { bpm = whole; best = { ...r, bpm }; }
  }
  return { bpm, offset: best.phase / hopsPerSec };
}

/** Bring any tempo into a playable range for the game by halving or doubling. */
export function playableBpm(bpm) {
  while (bpm > 150) bpm /= 2;
  while (bpm < 75) bpm *= 2;
  return bpm;
}
