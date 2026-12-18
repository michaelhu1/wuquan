import test from 'node:test';
import assert from 'node:assert/strict';
import { rpsWinner, resolveCycle, beatRole } from '../js/rules.js';
import { judgeTap, judgeFrames, judgeMotion } from '../js/judge.js';

const mv = (shape, dir, foul = null) => ({ shape, dir, foul });

test('rock paper scissors', () => {
  assert.equal(rpsWinner('rock', 'scissors'), 'a');
  assert.equal(rpsWinner('rock', 'paper'), 'b');
  assert.equal(rpsWinner('scissors', 'paper'), 'a');
  assert.equal(rpsWinner('paper', 'paper'), null);
});

test('loser of the throw loses when directions match', () => {
  assert.deepEqual(resolveCycle(mv('rock', 'up'), mv('paper', 'up')),
    { outcome: 'lose', loser: 'a', reason: 'match', winner: 'b' });
  assert.equal(resolveCycle(mv('rock', 'left'), mv('scissors', 'left')).loser, 'b');
});

test('different directions or a tie keep the round going', () => {
  assert.equal(resolveCycle(mv('rock', 'up'), mv('paper', 'down')).reason, 'escape');
  assert.equal(resolveCycle(mv('rock', 'up'), mv('rock', 'up')).reason, 'tie');
  assert.equal(resolveCycle(mv('rock', 'up'), mv('rock', 'up')).outcome, 'continue');
});

test('fouls', () => {
  assert.equal(resolveCycle(mv('rock', null, 'missed'), mv('scissors', 'up')).loser, 'a');
  assert.equal(resolveCycle(mv('rock', 'up'), mv(null, null, 'late')).loser, 'b');
  assert.equal(resolveCycle(mv(null, null, 'late'), mv(null, null, 'missed')).outcome, 'continue');
});

test('beat roles', () => {
  assert.equal(beatRole(-1, 8).kind, 'result');
  assert.equal(beatRole(0, 8).half, 'hold');
  assert.equal(beatRole(4, 8).half, 'free');
  assert.deepEqual([8, 9, 10, 11, 12, 13].map(r => beatRole(r, 8).kind),
    ['prep', 'throw', 'prep', 'point', 'prep', 'throw']);
  assert.equal(beatRole(13, 8).cycle, 1);
});

test('tap timing', () => {
  const o = { window: 200, early: 300 };
  assert.deepEqual(judgeTap([{ t: 1050, value: 'rock' }], 1000, o), { value: 'rock', offset: 50, foul: null });
  assert.equal(judgeTap([{ t: 900, value: 'rock' }, { t: 1100, value: 'paper' }], 1000, o).value, 'rock');
  assert.equal(judgeTap([{ t: 1300, value: 'rock' }], 1000, o).foul, 'late');
  assert.equal(judgeTap([], 1000, o).foul, 'missed');
  assert.equal(judgeTap([{ t: 500, value: 'rock' }], 1000, o).foul, 'missed');
});

test('camera timing', () => {
  const run = (fn) => Array.from({ length: 40 }, (_, i) => ({ t: 400 + i * 33, label: fn(400 + i * 33) }));
  const o = { window: 200 };
  // changes to paper 80 ms after the beat
  let r = judgeFrames(run(t => t < 1080 ? 'rock' : 'paper'), 1000, o);
  assert.equal(r.value, 'paper'); assert.equal(r.foul, null); assert.ok(r.offset >= 80 && r.offset < 120);
  // rock held from before the beat is a valid rock
  r = judgeFrames(run(() => 'rock'), 1000, o);
  assert.equal(r.value, 'rock'); assert.equal(r.foul, null);
  // settles too late
  r = judgeFrames(run(t => t < 1250 ? 'rock' : 'paper'), 1000, o);
  assert.equal(r.foul, 'late');
  // shown on the beat, then the hand is lost: still counts
  r = judgeFrames(run(t => (t > 980 && t < 1150) ? 'paper' : null), 1000, o);
  assert.equal(r.value, 'paper'); assert.equal(r.foul, null);
  // nothing recognisable
  assert.equal(judgeFrames(run(() => null), 1000, o).foul, 'missed');
  // one glitch frame does not move the onset
  r = judgeFrames(run(t => (t > 1100 && t < 1140) ? null : (t < 1040 ? 'rock' : 'scissors')), 1000, o);
  assert.equal(r.value, 'scissors'); assert.equal(r.foul, null); assert.ok(r.offset < 100);
});

test('hand movement direction', () => {
  // frames every 33 ms from t=0; the throw was at 500 and the point beat is at 1000
  const run = (fn) => Array.from({ length: 45 }, (_, i) => { const t = i * 33; return { t, palm: { ...fn(t), size: 0.2 } }; });
  const o = { window: 200, restFrom: 400, moveFrom: 750 };
  const bounce = (t) => 0.02 * Math.sin(t / 80);                       // small bob to the beat
  // fist moves left on the beat and stays
  let r = judgeMotion(run(t => ({ x: t > 980 ? -0.15 : 0, y: bounce(t) })), 1000, o);
  assert.equal(r.value, 'left'); assert.equal(r.foul, null);
  // flick right and come back: still right
  r = judgeMotion(run(t => ({ x: t > 1000 && t < 1150 ? 0.15 : 0, y: 0 })), 1000, o);
  assert.equal(r.value, 'right'); assert.equal(r.foul, null);
  // move up (y grows downward), slightly early is fine
  assert.equal(judgeMotion(run(t => ({ x: 0, y: t > 900 ? -0.2 : 0 })), 1000, o).value, 'up');
  // bouncing alone is not a direction
  assert.equal(judgeMotion(run(t => ({ x: 0, y: bounce(t) })), 1000, o).foul, 'missed');
  // moving after the window is late
  assert.equal(judgeMotion(run(t => ({ x: t > 1240 ? 0.2 : 0, y: 0 })), 1000, o).foul, 'late');
});
