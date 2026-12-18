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
 * window is 'late'. A pose held from before the beat is fine. If nothing is settled at the end,
 * the last pose seen around the beat counts. No pose at all is 'missed'.
 */
export function judgeFrames(frames, beat, { window, settle = 100, lookback = 600 }) {
  const end = beat + window + settle;
  const fs = frames.filter(f => f.t >= beat - lookback && f.t <= end);
  const tail = fs.filter(f => f.t >= beat + window);
  const counts = new Map();
  for (const f of tail) if (f.label) counts.set(f.label, (counts.get(f.label) || 0) + 1);
  let label = null, best = 0;
  for (const [l, n] of counts) if (n > best) { best = n; label = l; }
  let from = fs.length - 1;
  if (!label || best < tail.length / 2) {
    // Nothing settled after the window (hand blurred or lost). Fall back to the last pose seen
    // around the beat, so a gesture that was shown on time still counts.
    label = null;
    for (let i = fs.length - 1; i >= 0 && fs[i].t >= beat - 150; i--) if (fs[i].label) { label = fs[i].label; from = i; break; }
    if (!label) return { value: null, offset: null, foul: 'missed' };
  }
  // Walk back to find when this pose began, tolerating a single glitch frame.
  let onset = null, misses = 0;
  for (let i = from; i >= 0; i--) {
    if (fs[i].label === label) { onset = fs[i].t; misses = 0; }
    else if (onset !== null && ++misses > 1) break;
  }
  const offset = onset - beat;
  return { value: label, offset, foul: offset > window ? 'late' : null };
}

const median = (xs) => { const a = [...xs].sort((p, q) => p - q); return a[Math.floor(a.length / 2)]; };

/**
 * Camera referee for the point beat: the direction the hand moves after the throw.
 * The hand shape does not matter; throw rock and move the fist left, and that is "left".
 * frames: [{ t, palm: { x, y, size } | null }] with x growing to the right as the player sees it
 * and y growing downward.
 *   rest    where the hand sat between restFrom and moveFrom (the median, so bouncing to the
 *           beat averages out)
 *   move    the largest excursion from rest between moveFrom and the end of the window. Largest,
 *           not final, because a flick or shake comes back to where it started.
 * The move must be at least minMove hand-lengths. It counts from the moment it first crosses
 * that distance; crossing later than the window is 'late', never crossing is 'missed'.
 */
export function judgeMotion(frames, beat, { window, settle = 100, minMove = 0.5, restFrom = beat - 600, moveFrom = beat - 250 }) {
  const end = beat + window + settle;
  const withPalm = frames.filter(f => f.palm && f.t >= restFrom && f.t <= end);
  const move = withPalm.filter(f => f.t >= moveFrom);
  let restFrames = withPalm.filter(f => f.t < moveFrom);
  if (!restFrames.length) restFrames = move.slice(0, 1);
  if (move.length < 2) return { value: null, offset: null, foul: 'missed' };
  const rest = { x: median(restFrames.map(f => f.palm.x)), y: median(restFrames.map(f => f.palm.y)),
    size: median(restFrames.map(f => f.palm.size)) };
  const need = minMove * rest.size;
  let best = null, far = 0, crossed = null;
  for (const f of move) {
    const d = Math.hypot(f.palm.x - rest.x, f.palm.y - rest.y);
    if (d > far) { far = d; best = f; }
    if (crossed === null && d >= need) crossed = f.t;
  }
  if (far < need) return { value: null, offset: null, foul: 'missed' };
  const offset = crossed - beat;
  return { value: moveDirection(best.palm.x - rest.x, best.palm.y - rest.y), offset, foul: offset > window ? 'late' : null, rest };
}

/** Nearest of the four directions for a screen-space move (y grows downward). */
export function moveDirection(dx, dy) {
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy < 0 ? 'up' : 'down');
}
