// Looking back at a song: best and hardest lines, the history, voices that suit songs, and
// lining a recorded voice up with its pitch line.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fitFor, knownRange, rangeHeard, rangeOfNotes, shared, strain } from '../../js/fit.js';
import { bestBefore, bestMoment, dayName, hardestLine, history, lineName, pairs } from '../../js/moments.js';
import { BOTH } from '../../js/plan.js';
import { held } from '../../js/ranging.js';
import { lateness, voicePart } from '../../js/takes.js';
import { SongClock } from '../../js/timing.js';
import { voice } from './voice.mjs';

const line = (start, end, text = '') => ({ start, end, text });
const done = (l, a, b, pair = 0) => ({ line: l, marks: [a, b], pair: { good: pair * 2, all: pair ? 2 : 0 } });

test('the best moment is one you sang together, unless one alone was far better', () => {
  const both = done(line(10, 14, 'Of a bicycle built for two'), 0.9, 0.9, 0.95);
  assert.deepEqual(bestMoment([done(line(0, 4), 0.95, null), both]), { done: both, who: BOTH });
  const alone = done(line(20, 24), 1, null);
  assert.deepEqual(bestMoment([done(line(10, 14), 0.4, 0.5, 0.3), alone]), { done: alone, who: 0 });
  assert.equal(bestMoment([done(line(0, 4), null, null), done(line(4, 8), 0.1, 0.1, 0.1)]), null, 'nothing worth hearing again');
  assert.equal(bestMoment([done(line(0, 0.6), 1, 1, 1)]), null, 'a word isn’t a moment');
});

test('the line worth another go is the worst one, and moves on once practised', () => {
  const bad = done(line(5, 8), 0.95, 0.4);
  const worse = done(line(10, 13), 0.3, 0.38);
  const marks = [done(line(0, 4), 1, 0.9), bad, worse];
  assert.deepEqual(hardestLine(marks), { done: worse, who: BOTH });
  assert.deepEqual(hardestLine(marks, new Set([worse.line])), { done: bad, who: 1 });
  assert.equal(hardestLine(marks, new Set([worse.line, bad.line])), null);
});

test('lines are named by their words, or by where they come', () => {
  assert.equal(lineName(line(0, 4, 'give me your answer, do,')), '“Give me your answer, do”');
  assert.equal(lineName(line(0, 4, 'It won’t be a stylish marriage'), false), 'It won’t be a stylish marriage');
  assert.equal(lineName(line(80, 88)), '1:20 to 1:28');
});

test('the history counts battles won, and the best on each song, whoever sat where', () => {
  const r = (song, mode, names, scores, together, at) => ({ song, artist: 'A', mode, names, scores, together, at });
  const all = [
    r('Two', 'battle', ['theo', 'Mia'], [90, 70], 80, 5),
    r('Two', 'duet', ['Mia', 'Theo'], [95, 60], null, 4),
    r('One', 'battle', ['Mia', 'Theo'], [80, 80], 91, 3),
    r('One', 'battle', ['Mia', 'Theo'], [85, 70], 60, 2),
    r('One', 'alone', ['Mia', ''], [99, null], null, 1),
    r('One', 'battle', ['Mia', 'Sam'], [50, 60], 70, 0),
  ];
  const { wins, songs } = history(all, ['Mia', 'Theo']);
  assert.deepEqual(wins, [1, 1], 'a dead heat counts for nobody');
  assert.deepEqual(songs.map((s) => [s.song, s.scores, s.together, s.at]), [['Two', [95, 90], 80, 5], ['One', [85, 80], 91, 3]]);
  assert.deepEqual(pairs(all), [['theo', 'Mia'], ['Mia', 'Sam']]);
  assert.equal(bestBefore(all, 'MIA', 'One', 'A'), 99);
  assert.equal(bestBefore(all, 'Theo', 'Three', 'A'), null);
});

test('days are named the way people say them', () => {
  const now = new Date(2026, 11, 28, 1).getTime();
  assert.equal(dayName(now - 3600e3 * 0.5, now), 'Today');
  assert.equal(dayName(now - 3600e3 * 2, now), 'Yesterday');
  assert.equal(dayName(new Date(2026, 11, 20, 22).getTime(), now), '20 December');
  assert.equal(dayName(new Date(2025, 11, 20).getTime(), now), '20 December 2025');
});

const mia = { low: 55, high: 76 };
const theo = { low: 43, high: 64 };

test('a song fits if everyone can reach it in some octave', () => {
  assert.equal(strain(mia, { low: 57, high: 74 }), 0);
  assert.equal(strain(theo, { low: 57, high: 74 }), 0, 'an octave lower');
  assert.deepEqual(fitFor([mia, theo], { low: 57, high: 74 }), { step: 0 });
  assert.equal(fitFor([mia, theo], { low: 50, high: 78 }), null, 'too wide for anyone');
  assert.equal(fitFor([], { low: 57, high: 74 }), null);
  assert.equal(fitFor([mia], null), null);
});

test('the nearest key that suits both is offered, from the ones there are', () => {
  const high = { low: 60, high: 79 };
  const steps = Array.from({ length: 13 }, (_, i) => i - 6);
  const found = fitFor([mia, theo], high, steps);
  assert.ok(found.step < 0 && found.step >= -4, `${found.step}`);
  assert.equal(strain(mia, high, found.step) <= 1 && strain(theo, high, found.step) <= 1, true);
  assert.ok(Math.abs(found.step) === 1 || strain(mia, high, found.step + 1) > 1, 'no nearer key would do');
  assert.equal(fitFor([mia, theo], high, [0]), null);
});

test('ranges come from the notes, from published ones, or from good singing', () => {
  assert.deepEqual(rangeOfNotes([{ notes: [{ midi: 60 }, { midi: 72 }, { midi: 90, free: true }] }]), { low: 60, high: 72 });
  assert.equal(rangeOfNotes([{}]), null);
  assert.deepEqual(knownRange('dont stop believin', 'Journey'), { low: 59, high: 73 });
  assert.deepEqual(knownRange('A Whole New World', 'Aladdin, Peabo Bryson'), { low: 57, high: 77 });
  assert.equal(knownRange('Perfect', 'Fairground Attraction'), null, 'the same name, another song');
  const scale = (from, to) => Array.from({ length: 1000 }, (_, i) => from + ((to - from) * (i % 100)) / 99);
  const heard = rangeHeard([scale(58, 72), scale(46, 62)], -2);
  assert.deepEqual([heard.low, heard.high], [60, 76], 'the lower voice sings an octave down, and the song was 2 lower');
  assert.equal(rangeHeard([[60, 61]], 0), null);
  assert.deepEqual(shared(mia, theo), { low: 55, high: 64 });
  assert.equal(shared({ low: 40, high: 50 }, { low: 60, high: 70 }), null);
});

test('only notes held for a moment count towards a range', () => {
  const at = (from, to, note) => Array.from({ length: Math.round((to - from) / 11) }, (_, i) => ({ t: from + i * 11, m: typeof note === 'function' ? note(i * 11) : note }));
  assert.deepEqual(held([...at(0, 500, 60), ...at(500, 560, 36), ...at(560, 1000, 62)], 0), { low: 60, high: 62 }, 'a stray low reading is ignored');
  assert.equal(held(at(0, 200, 60), 0), null);
  assert.equal(held(at(0, 900, 60), 800), null, 'nor anything before you were asked');
  const slide = held(at(0, 4000, (t) => 60 - t / 400), 0);
  assert.ok(slide.low >= 50 && slide.low <= 52, `${slide.low}`);
});

test('the song clock finds a moment again after going back', () => {
  const c = new SongClock();
  for (let t = 0; t < 1000; t += 30) c.mark(t, 10 + t / 1000);
  for (let t = 5000; t < 6000; t += 30) c.mark(t, 10 + (t - 5000) / 1000);
  assert.ok(Math.abs(c.songAt(500) - 10.5) < 1e-6);
  assert.equal(c.songAt(3000), null, 'it wasn’t playing then');
  assert.ok(Math.abs(c.playedAt(10.5) - 5500) < 1, 'the last time it was played');
  assert.equal(c.playedAt(12), null);
  const slow = new SongClock(0.75);
  slow.mark(0, 4);
  assert.ok(Math.abs(slow.songAt(100) - 4.075) < 1e-9);
});

const RATE = 24000;
const TUNE = [60, 64, 62, 67, 65, 60];
// Half a second a note, with a breath after the third.
const sung = (t) => (t < 0 || t >= 3.2 || (t >= 1.5 && t < 1.7) ? null : TUNE[Math.floor(t < 1.5 ? t / 0.5 : (t - 0.2) / 0.5)]);
function recording(late, { hum = 0, level = 0.3 } = {}) { // the voice itself is about 0.1 before `level`
  const out = new Float32Array(RATE * 4);
  const notes = [[0, 60], [0.5, 64], [1, 62], [1.7, 67], [2.2, 65], [2.7, 60]];
  for (const [at, midi] of notes) {
    const v = voice({ midi, seconds: 0.5, sampleRate: RATE });
    v.forEach((s, i) => { const k = Math.round((at + late) * RATE) + i; if (k < out.length) out[k] += s * level; });
  }
  if (hum) for (let i = 0; i < out.length; i++) out[i] += hum * Math.sin((2 * Math.PI * 196 * i) / RATE);
  return out;
}

test('a recorded voice is lined up with its own pitch line', () => {
  for (const late of [0.03, 0.157, 0.32]) {
    const found = lateness(recording(late), RATE, 3.2, sung);
    assert.ok(Math.abs(found - late) < 0.025, `${late} s late, found ${found}`);
  }
  assert.ok(Math.abs(lateness(recording(0.157, { hum: 0.004 }), RATE, 3.2, sung) - 0.157) < 0.03, 'with music in the background');
  assert.equal(lateness(new Float32Array(RATE * 4), RATE, 3.2, sung), null);
});

test('what is played back is in time, loud enough, and silent between phrases', () => {
  const take = { rate: RATE, slice: (from, seconds) => recording(0.2, { level: 0.05, hum: 0.001 }).slice(Math.round(from * RATE), Math.round((from + seconds) * RATE)) };
  const { samples, late } = voicePart({ take, began: 0, from: 30, seconds: 3.6, voiceAt: (t) => sung(t - 30) });
  assert.ok(Math.abs(late - 0.2) < 0.03, `${late}`);
  const loud = (a, b) => Math.sqrt(samples.slice(a * RATE, b * RATE).reduce((s, v) => s + v * v, 0) / ((b - a) * RATE));
  assert.ok(loud(0.1, 1.4) > 0.09 && loud(0.1, 1.4) < 0.2, `${loud(0.1, 1.4)}`);
  assert.ok(loud(3.45, 3.6) < 0.005, 'quiet once the singing is over');
});
