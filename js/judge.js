// Timing referee. Pure functions: decide what a player did on a beat and whether it was on time.
// All times are milliseconds on the performance.now() timeline.

/**
 * Tap or key input. presses: [{ t, value }].
 * The first press between (beat - early) and (beat + window) counts.
 * A first press after the window is 'late'; no press at all is 'missed'.
 */
export function judgeTap(presses, beat, { window, early, grace = 400 }) {
  const inRange = presses.filter(p => p.t >= beat - early && p.t <= beat + window + grace)
    .sort((x, y) => x.t - y.t);
  if (!inRange.length) return { value: null, offset: null, foul: 'missed' };
  const p = inRange[0];
  const offset = p.t - beat;
  return { value: p.value, offset, foul: offset > window ? 'late' : null };
}

/**
 * Camera input. frames: [{ t, label }] in time order, label null when nothing valid was seen.
 * The pose that counts is the one the hand has settled into just after the window closes.
 * Its onset is the moment the hand first showed that pose and kept it. Onset later than the
 * window is 'late'. No settled pose is 'missed'. A pose held from before the beat is fine.
 */
export function judgeFrames(frames, beat, { window, settle = 100, lookback = 600 }) {
  const end = beat + window + settle;
  const fs = frames.filter(f => f.t >= beat - lookback && f.t <= end);
  const tail = fs.filter(f => f.t >= beat + window);
  if (!tail.length) return { value: null, offset: null, foul: 'missed' };
  const counts = new Map();
  for (const f of tail) if (f.label) counts.set(f.label, (counts.get(f.label) || 0) + 1);
  let label = null, best = 0;
  for (const [l, n] of counts) if (n > best) { best = n; label = l; }
  if (!label || best < Math.ceil(tail.length * 0.6)) return { value: null, offset: null, foul: 'missed' };
  // Walk back to find when this pose began, tolerating a single glitch frame.
  let onset = null, misses = 0;
  for (let i = fs.length - 1; i >= 0; i--) {
    if (fs[i].label === label) { onset = fs[i].t; misses = 0; }
    else if (onset !== null && ++misses > 1) break;
  }
  const offset = onset - beat;
  return { value: label, offset, foul: offset > window ? 'late' : null };
}
