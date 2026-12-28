import test from 'node:test';
import assert from 'node:assert/strict';
import { Battle } from '../../js/battle.js';
import { KeyFinder, notesIn, offKey } from '../../js/key.js';
import { DAISY, daisyLines } from '../../js/daisy.js';
import { readUltraStar } from '../../js/notes.js';
import { BOTH, openLine, pages, planSong } from '../../js/plan.js';
import { Scorer, together } from '../../js/score.js';

let seed = 7;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const gauss = () => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());

/* ---------- key ---------- */

// What a spectrum of these notes looks like: harmonics over a noisy floor.
function spectrum(notes, tune = 0, hz = 48000 / 16384) {
  const power = new Float64Array(Math.ceil(2400 / hz)).map(() => 10 ** ((-92 + 6 * gauss()) / 10));
  for (const { m, a } of notes) {
    const f0 = 440 * 2 ** ((m + tune - 69) / 12);
    for (let h = 1; h * f0 < 2200; h++) {
      const c = (h * f0) / hz;
      const amp = a * 10 ** ((-48 - 5 * (h - 1) + 4 * gauss()) / 10);
      for (let b = Math.floor(c) - 4; b <= c + 5; b++) if (power[b] !== undefined) power[b] += amp * Math.exp(-((b - c) ** 2) / 1.1);
    }
  }
  return power.map((p) => 10 * Math.log10(p));
}
const TRIAD = { M: [0, 4, 7], m: [0, 3, 7] };
const SONGS = {
  'I V vi IV': [[[0, 'M'], [7, 'M'], [9, 'm'], [5, 'M']], 'major'],
  'I vi IV V': [[[0, 'M'], [9, 'm'], [5, 'M'], [7, 'M']], 'major'],
  'vi IV I V': [[[9, 'm'], [5, 'M'], [0, 'M'], [7, 'M']], 'major'],
  'I IV V IV': [[[0, 'M'], [5, 'M'], [7, 'M'], [5, 'M']], 'major'],
  'ii V I I': [[[2, 'm'], [7, 'M'], [0, 'M'], [0, 'M']], 'major'],
  'i VI III VII': [[[0, 'm'], [8, 'M'], [3, 'M'], [10, 'M']], 'minor'],
  'i iv V i': [[[0, 'm'], [5, 'm'], [7, 'M'], [0, 'm']], 'minor'],
};
const SCALE = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };
function listen(finder, chords, scale, root, seconds, tune) {
  for (let t = 0; t < seconds; t += 0.15) {
    const [r, kind] = chords[Math.floor(t / 2) % 4];
    const notes = TRIAD[kind].map((d) => ({ m: 60 + ((root + r + d) % 12), a: 1 }));
    notes.push({ m: 48 + ((root + r) % 12), a: 0.8 });
    if (random() < 0.7) notes.push({ m: 72 + ((root + scale[Math.floor(random() * 7)]) % 12), a: 0.6 });
    finder.music(notesIn(spectrum(notes, tune), 48000 / 16384), 0.15);
  }
}

test('finds the key of songs with everyday chords', () => {
  let right = 0, all = 0;
  const poor = [];
  for (const [name, [chords, kind]] of Object.entries(SONGS)) {
    for (let root = 0; root < 12; root += 1) {
      const f = new KeyFinder();
      const tune = (random() - 0.5) * 0.5;
      listen(f, chords, SCALE[kind], root, 9, tune);
      const { key } = f;
      const want = SCALE[kind].map((d) => (root + d) % 12);
      const shared = want.filter((t) => key.tones.includes(t)).length;
      all++;
      if (shared === 7) right++; else if (shared < 6) poor.push(`${name} on ${root}`);
      assert.ok(Math.abs(key.tune - tune) < 0.08, `tuning ${tune} heard as ${key.tune}`);
    }
  }
  console.log(`  every note of the key known for ${right} of ${all} songs, far off for ${poor.length} ${poor}`);
  assert.ok(right / all > 0.85);
  assert.equal(poor.length, 0);
});

test('follows a key change', () => {
  const f = new KeyFinder();
  const [chords] = SONGS['I V vi IV'];
  listen(f, chords, SCALE.major, 0, 90, 0);
  assert.ok(SCALE.major.every((t) => f.key.tones.includes(t)));
  let took = 0;
  while (!SCALE.major.every((t) => f.key.tones.includes((t + 1) % 12)) && took < 60) { listen(f, chords, SCALE.major, 1, 2, 0); took += 2; }
  console.log(`  a step up is heard after ${took} s`);
  assert.ok(took <= 30);
});

/* ---------- scoring ---------- */

const C = { root: 0, minor: false, tune: 0, tones: SCALE.major };
// A singer: a tune from the scale, sung with some error, vibrato and slides between notes.
function sing(s, who, line, { off = 0, wobble = 0, wild = false, part = 0.75, tune = null }) {
  let from = null, to = null, since = 0, err = 0;
  for (let t = line.start; t < line.end; t += 1 / 94) {
    const n = Math.floor((t - line.start) / 0.45);
    if (n !== since || to === null) { from = to; since = n; err = off + wobble * gauss(); to = wild ? 55 + 14 * random() : tune ? tune(t) : 60 + SCALE.major[Math.floor(random() * 7)]; }
    const into = (t - line.start) % 0.45;
    const m = into < 0.07 && from !== null ? from + (to - from) * (into / 0.07) : to;
    s.add(who, t, into < 0.45 * part ? m + err + 0.25 * Math.sin(t * 35) : null);
  }
}
const lines = (n) => Array.from({ length: n }, (_, i) => ({ start: 5 + i * 4, end: 8.6 + i * 4, who: BOTH, text: `${i}`, words: [] }));

test('good singing scores high, wild singing low', () => {
  const kinds = { 'very good': { wobble: 0.08 }, good: { wobble: 0.18 }, fair: { wobble: 0.32 }, rough: { wobble: 0.5 }, wild: { wild: true }, 'mostly silent': { wobble: 0.1, part: 0.12 } };
  const got = {};
  for (const [name, how] of Object.entries(kinds)) {
    const s = new Scorer();
    for (const l of lines(25)) {
      for (let t = l.start; t < l.end; t += 0.1) s.play(t);
      sing(s, 0, l, how);
      s.finish(l, { key: C });
    }
    got[name] = Math.round(s.total(0));
  }
  console.log('  in key:', got);
  assert.ok(got['very good'] >= 92 && got.good >= 85 && got.fair < got.good && got.rough < got.fair && got.wild < 40 && got['mostly silent'] < 50);
});

test('follows written notes, in any octave, and gives more room for easier notes', () => {
  const line = { start: 0, end: 4, who: BOTH, notes: [60, 64, 67, 65].map((midi, i) => ({ start: i, end: i + 0.95, midi })) };
  const tune = (t) => [60, 64, 67, 65][Math.min(3, Math.floor(t))];
  const mark = (shift, opts = {}) => {
    const s = new Scorer();
    for (let t = 0; t < 4; t += 1 / 94) s.add(0, t, tune(t) + shift + 0.2 * Math.sin(t * 35));
    return s.mark(0, line, opts);
  };
  assert.ok(mark(0) > 0.97);
  assert.ok(mark(-12) > 0.97, 'an octave down is fine');
  assert.ok(mark(1) < 0.15, 'a semitone out is not');
  assert.ok(mark(1, { easier: true }) > 0.9);
  assert.ok(mark(-2, { step: -2 }) > 0.97, 'moves with the key');
});

test('hears when two voices go together', () => {
  for (const apart of [0, 3, 4, 7, 12, 16]) assert.equal(together(60, 60 + apart), 1);
  for (const apart of [1, 2, 6, 11, 0.6]) assert.ok(together(60, 60 + apart) < 0.1, String(apart));
});

test('skips lines that were jumped over, and does not reward sitting out', () => {
  const s = new Scorer();
  const [a, b] = lines(2);
  for (let t = b.start; t < b.end; t += 0.1) s.play(t);
  assert.deepEqual(s.finish(a, { key: C }).marks, [null, null]);
  sing(s, 0, b, { wobble: 0.1 });
  s.finish(b, { key: C });
  assert.equal(s.total(1), 0);
  const open = new Scorer();
  const o = openLine('battle', 0, 0);
  for (let t = 0; t < 8; t += 0.1) open.play(t);
  assert.deepEqual(open.finish(o, { key: C }).marks, [null, null], 'nobody singing in an instrumental costs nothing');
  sing(open, 1, openLine('battle', 0, 1), { wobble: 0.1 });
  for (let t = 8; t < 16; t += 0.1) open.play(t);
  assert.equal(open.finish(openLine('battle', 0, 1), { key: C }).marks[0], 0);
});

/* ---------- battle ---------- */

test('power-ups arrive when they should, one at a time', () => {
  const b = new Battle();
  const line = (x, y, power = null) => ({ marks: [x, y], power });
  assert.equal(b.after(line(0.95, 0.95), [95, 95]), null);
  assert.equal(b.after(line(0.95, 0.95), [95, 95]), null);
  const double = b.after(line(0.95, 0.94), [95, 95]);
  assert.deepEqual(double, { kind: 'double', to: 0 });
  assert.equal(b.after(line(0.8, 0.8, double), [92, 92]), null, 'then a plain line');
  const c = new Battle();
  c.after(line(0.8, 0.7), [80, 70]);
  c.after(line(0.8, 0.7), [80, 70]);
  assert.deepEqual(c.after(line(0.8, 0.7), [80, 70]), { kind: 'solo', to: 0 });
  const d = new Battle();
  assert.equal(d.after(line(0.8, 0.5), [80, 50]), null, 'one bad line is not being behind');
  assert.deepEqual(d.after(line(0.8, 0.5), [80, 60]), { kind: 'easier', to: 1 });
  assert.equal(d.after(line(0.6, 0.6, { kind: 'easier', to: 1 }), [75, 60]), null);
});

/* ---------- parts ---------- */

const song = (texts, gapAfter = []) => { let t = 0; return texts.map((text, i) => { const l = { text, start: t, end: t + 3, words: [] }; t += gapAfter.includes(i) ? 9 : 4; return l; }); };

test('a duet shares out the verses and sings the chorus together', () => {
  const chorus = ['la la la', 'oh oh oh', 'yes yes yes'];
  const plan = planSong({ mode: 'duet', lines: song(['a', 'b', 'c', 'd', ...chorus, 'e', 'f', 'g', 'h', ...chorus]) });
  assert.deepEqual(plan.map((l) => l.who), [0, 0, 0, 0, 2, 2, 2, 1, 1, 1, 1, 2, 2, 2]);
  assert.equal(planSong({ mode: 'duet', first: 1, lines: song(['a', 'b']) })[0].who, 1);
  const flat = planSong({ mode: 'duet', lines: song('abcdefghijklmnopqrst'.split('')) });
  assert.ok(flat.some((l) => l.who === 0) && flat.some((l) => l.who === 1) && flat.at(-1).who === BOTH);
});

test('a relay takes turns, and nobody gets a tiny one', () => {
  assert.deepEqual(planSong({ mode: 'relay', lines: song(['a', 'b', 'c', 'd']) }).map((l) => l.who), [0, 1, 0, 1]);
  const quick = Array.from({ length: 8 }, (_, i) => ({ text: `${i}`, start: i * 1.5, end: i * 1.5 + 1.3 }));
  assert.deepEqual(planSong({ mode: 'relay', lines: quick }).map((l) => l.who), [0, 0, 0, 1, 1, 1, 0, 0]);
  assert.deepEqual([0, 1, 2].map((n) => openLine('relay', 1, n).who), [1, 0, 1]);
});

/* ---------- UltraStar ---------- */

test('reads UltraStar files', () => {
  const s = readUltraStar('#TITLE:Daisy Bell\r\n#ARTIST:Harry Dacre\r\n#MP3:daisy.mp3\r\n#BPM:300\r\n#GAP:1000\r\n: 0 10 7 Dai\r\n: 10 10 4 sy,\r\n* 20 10 0  Dai\r\n: 30 4 -5 sy\r\n: 34 4 -5 ~\r\n- 40\r\n: 44 4 -3 Give\r\n: 48 4 -1  me\r\nE');
  assert.equal(s.title, 'Daisy Bell');
  assert.deepEqual(s.lines.map((l) => l.text), ['Daisy, Daisy', 'Give me']);
  assert.equal(s.lines[0].start, 1);
  assert.ok(Math.abs(s.lines[0].words[1].start - 1.5) < 1e-9);
  assert.equal(s.lines[0].notes[0].midi, 67);
  assert.ok(s.lines[0].notes[2].golden);
  assert.ok(Math.abs(s.lines[0].words.at(-1).end - (1 + 38 * 0.05)) < 1e-9);
  const two = readUltraStar('#BPM:300\n#GAP:0\nP1\n: 0 4 0 One\n- 5\n: 40 4 0 Both\nP2\n: 20 4 0 Two\n- 25\n: 40 4 4 Both\nE');
  assert.deepEqual(two.lines.map((l) => [l.text, l.part]), [['One', 0], ['Two', 1], ['Both', 2]]);
  assert.equal(readUltraStar('just some words'), null);
});

test('Daisy Bell is written down properly', () => {
  const all = daisyLines();
  assert.equal(all.length, 16);
  assert.equal(all[1].text, 'give me your answer, do');
  assert.equal(all[7].text, 'of a bicycle built for two');
  assert.equal(all[6].text, 'but you’ll look sweet upon the seat');
  const beat = 60 / 152;
  assert.ok(Math.abs(all[8].start - (12 + 96) * beat) < 1e-9, 'each time round is 32 bars of 3');
  for (const l of all) for (const n of l.notes) assert.ok([0, 2, 4, 6, 7, 9, 11].includes(n.midi % 12) || n.midi === 72, `${n.midi} is in G`);
  all.forEach((l, i) => i && assert.ok(l.start >= all[i - 1].end));
  assert.ok(DAISY.seconds > all.at(-1).end);
  const p = pages(all);
  assert.ok(p.every((x) => x.to - x.from < 12 && x.from <= x.lines[0].start) && p.flatMap((x) => x.lines).length === 16);
  p.forEach((x, i) => i && assert.ok(x.from >= p[i - 1].to - 0.7));
});

test('going back forgets what came after', () => {
  const s = new Scorer();
  for (const l of lines(4)) { for (let t = l.start; t < l.end; t += 0.1) s.play(t); sing(s, 0, l, { wobble: 0.1 }); s.finish(l, { key: C }); }
  s.back(12);
  assert.equal(s.marks.length, 1);
  assert.equal(s.voiceAt(0, 13), null);
  s.back(0);
  assert.equal(s.total(0), null);
});
