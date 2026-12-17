import test from 'node:test';
import assert from 'node:assert/strict';
import { detectBeat, playableBpm } from '../js/bpm.js';

function clickTrack(bpm, offset, seconds = 40, sr = 22050) {
  const d = new Float32Array(seconds * sr);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() - 0.5) * 0.02;            // noise floor
  for (let t = offset; t < seconds - 0.2; t += 60 / bpm) {
    const start = Math.round(t * sr);
    for (let i = 0; i < sr * 0.12; i++) d[start + i] += Math.sin(2 * Math.PI * 60 * i / sr) * Math.exp(-i / (sr * 0.04));
  }
  return { d, sr };
}

for (const [bpm, offset] of [[128, 0.21], [140, 0.05], [100, 0.4], [132.5, 0.1]]) {
  test(`detects ${bpm} BPM`, () => {
    const { d, sr } = clickTrack(bpm, offset);
    const r = detectBeat(d, sr);
    assert.ok(Math.abs(r.bpm - bpm) < 0.06, `bpm ${r.bpm}`);
    const iv = 60 / bpm, err = Math.abs(((r.offset - offset) % iv + iv * 1.5) % iv - iv / 2);
    assert.ok(err < 0.025, `offset ${r.offset} err ${err}`);
  });
}

test('playable range', () => {
  assert.equal(playableBpm(174), 87);
  assert.equal(playableBpm(128), 128);
  assert.equal(playableBpm(60), 120);
});
