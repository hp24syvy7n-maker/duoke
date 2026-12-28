import test from 'node:test';
import assert from 'node:assert/strict';
import { Listener, probe } from '../../js/delay.js';

function room({ delayMs, gain, noise, probes = 6, drop = [] }) {
  const sr = 48000;
  const shape = probe(sr);
  const sound = new Float32Array(sr * 7);
  let s = 3;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < sound.length; i++) sound[i] = noise * rnd();
  const played = [];
  for (let p = 0; p < probes; p++) {
    const at = Math.round(sr * (0.3 + p * 0.95));
    played.push(at + 1000);
    if (drop.includes(p)) continue;
    const back = at + Math.round((delayMs / 1000) * sr);
    // straight there, then a bounce off a wall
    for (let i = 0; i < shape.length; i++) {
      sound[back + i] += gain * shape[i];
      sound[back + i + 900] += gain * 0.5 * shape[i];
    }
  }
  const l = new Listener(sr, 7);
  for (let i = 0; i + 512 <= sound.length; i += 512) l.add({ end: 1000 + i + 512, samples: sound.slice(i, i + 512) });
  return l.result(played);
}

test('finds the delay to the millisecond', () => {
  for (const delayMs of [12, 48, 137, 260, 480]) {
    const r = room({ delayMs, gain: 0.1, noise: 0.005 });
    assert.ok(Math.abs(r.ms - delayMs) <= 1, `${delayMs} read as ${r.ms}`);
    assert.equal(r.heard, 6);
  }
});
test('copes with a noisy room and lost chirps', () => {
  const r = room({ delayMs: 150, gain: 0.05, noise: 0.03, drop: [1, 4] });
  assert.ok(Math.abs(r.ms - 150) <= 2);
});
test('says nothing when it heard nothing', () => {
  assert.equal(room({ delayMs: 100, gain: 0, noise: 0.02 }), null);
});
