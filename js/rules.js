// Pure game rules for 舞拳 (wǔquán). No DOM, no timers: safe to unit test and to reuse for online play.

export const SHAPES = ['rock', 'paper', 'scissors'];
export const DIRS = ['up', 'down', 'left', 'right'];
const BEATS = { rock: 'scissors', paper: 'rock', scissors: 'paper' }; // key beats value

/** Who wins the throw: 'a', 'b', or null for a tie. */
export function rpsWinner(a, b) {
  if (a === b) return null;
  return BEATS[a] === b ? 'a' : 'b';
}

/**
 * Resolve one throw-and-point cycle.
 * Each player: { shape, dir, foul } where foul is null, 'late' or 'missed' (from either beat).
 * Returns { outcome: 'lose' | 'continue', loser: 'a' | 'b' | null, reason, winner }.
 *   reason 'match'       the throw was decisive and both pointed the same way: the throw's loser loses
 *   reason 'foul'        one player was late or missed a beat: that player loses
 *   reason 'double-foul' both fouled: nothing happens
 *   reason 'tie'         same shape: nothing happens
 *   reason 'escape'      decisive throw but different directions: nothing happens
 */
export function resolveCycle(a, b) {
  if (a.foul && b.foul) return { outcome: 'continue', loser: null, reason: 'double-foul', winner: null };
  if (a.foul) return { outcome: 'lose', loser: 'a', reason: 'foul', winner: null };
  if (b.foul) return { outcome: 'lose', loser: 'b', reason: 'foul', winner: null };
  const winner = rpsWinner(a.shape, b.shape);
  if (!winner) return { outcome: 'continue', loser: null, reason: 'tie', winner: null };
  if (a.dir === b.dir) return { outcome: 'lose', loser: winner === 'a' ? 'b' : 'a', reason: 'match', winner };
  return { outcome: 'continue', loser: null, reason: 'escape', winner };
}

/**
 * What happens on beat `r` of a round (r counts from 0 at the start of the round).
 * A round is `warmup` beats of bouncing, then 4-beat cycles: prep, THROW, prep, POINT.
 */
export function beatRole(r, warmup) {
  if (r < 0) return { kind: 'result' };
  if (r < warmup) return { kind: 'warm', n: r, half: r < warmup / 2 ? 'hold' : 'free' };
  const k = (r - warmup) % 4;
  return { kind: ['prep', 'throw', 'prep', 'point'][k], k, cycle: Math.floor((r - warmup) / 4) };
}
