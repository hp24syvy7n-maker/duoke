import test from 'node:test';
import assert from 'node:assert/strict';
import { PitchTracker, noteName } from '../../js/pitch.js';
import { voice, VOWELS } from './voice.mjs';

function track(sound, sampleRate, size = 512) {
  const t = new PitchTracker(sampleRate);
  const out = [];
  for (let i = 0; i + size <= sound.length; i += size) {
    const r = t.push(sound.slice(i, i + size));
    out.push({ ...r, t: (i + size) / sampleRate - t.lookback });
  }
  return out;
}

test('note names', () => {
  assert.equal(noteName(60), 'C4');
  assert.equal(noteName(69.4), 'A4');
  assert.equal(noteName(66), 'F♯4');
  assert.equal(noteName(47), 'B2');
});

for (const sampleRate of [44100, 48000]) {
  test(`every note from E2 to A5, three vowels, at ${sampleRate} Hz`, () => {
    let frames = 0, wrong = 0, missed = 0, worst = 0;
    for (const [name, vowel] of Object.entries(VOWELS)) {
      for (let midi = 40; midi <= 81; midi++) {
        const got = track(voice({ sampleRate, seconds: 0.5, midi, vowel }), sampleRate).slice(8);
        for (const g of got) {
          frames++;
          if (g.midi === null) missed++;
          else if (Math.abs(g.midi - midi) > 0.5) wrong++;
          else worst = Math.max(worst, Math.abs(g.midi - midi));
        }
      }
    }
    console.log(`  ${sampleRate}: ${frames} readings, ${wrong} wrong note, ${missed} missed, worst error ${(worst * 100).toFixed(1)} cents`);
    assert.equal(wrong, 0);
    assert.ok(missed / frames < 0.01);
    assert.ok(worst < 0.12);
  });
}

test('follows vibrato and slides', () => {
  const slide = (t) => 52 + 20 * Math.min(1, t / 3);
  const got = track(voice({ seconds: 3.4, midi: slide, vibrato: 0.4 }), 48000).slice(8);
  const off = got.map((g) => Math.abs((g.midi ?? 0) - (slide(g.t) + 0.4 * Math.sin(2 * Math.PI * 5.5 * g.t))));
  off.sort((a, b) => a - b);
  console.log(`  slide: typical error ${(off[off.length >> 1] * 100).toFixed(0)} cents, 95% within ${(off[Math.floor(off.length * 0.95)] * 100).toFixed(0)} cents`);
  assert.ok(off[Math.floor(off.length * 0.95)] < 0.5);
});

test('breathy voice still reads right', () => {
  const got = track(voice({ seconds: 2, midi: 57, noise: 0.05 }), 48000).slice(8);
  const right = got.filter((g) => g.midi !== null && Math.abs(g.midi - 57) < 0.5).length;
  assert.ok(right / got.length > 0.95, `${right}/${got.length}`);
});

test('silence and noise give no note', () => {
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (const loud of [0, 0.002, 0.05]) {
    const got = track(Float32Array.from({ length: 96000 }, () => loud * rnd()), 48000);
    const notes = got.filter((g) => g.midi !== null).length;
    assert.ok(notes / got.length < 0.02, `${notes}/${got.length} at ${loud}`);
  }
});

test('ignores the other singer, who is much quieter in this mic', () => {
  const mine = voice({ seconds: 2, midi: 60, gain: 0.3, noise: 0.001 });
  const theirs = voice({ seconds: 2, midi: 67, gain: 0.3 * 10 ** (-32 / 20), noise: 0.001 });
  const got = track(Float32Array.from([...mine, ...theirs]), 48000);
  const after = got.slice(Math.ceil((2.1 * 48000) / 512));
  assert.ok(after.filter((g) => g.midi !== null).length / after.length < 0.02);
});

test('a phone can keep up', () => {
  const sound = voice({ seconds: 5, midi: 45 });
  const t0 = performance.now();
  track(sound, 48000);
  const share = (performance.now() - t0) / 5000;
  console.log(`  uses ${(share * 100).toFixed(1)}% of one core here`);
  assert.ok(share < 0.15);
});
