import test from 'node:test';
import assert from 'node:assert/strict';
import { groupSongs, keyIn, keysOf, readTitle } from '../../js/titles.js';
import { readLrc, readLyricsfile } from '../../js/words.js';

const read = (t, c) => { const { song, artist, key } = readTitle(t, c); return [song, artist, key.label]; };

test('makes sense of karaoke titles', () => {
  assert.deepEqual(read('Queen & David Bowie - Under Pressure (Karaoke Version)', 'Sing King'), ['Under Pressure', 'Queen & David Bowie', 'Original']);
  assert.deepEqual(read('Under Pressure - Queen | Karaoke Version | KaraFun', 'KaraFun Karaoke'), ['Under Pressure', 'Queen', 'Original']);
  assert.deepEqual(read('Shallow (Karaoke) (In the Style of Lady Gaga & Bradley Cooper)', 'x'), ['Shallow', 'Lady Gaga & Bradley Cooper', 'Original']);
  assert.deepEqual(read('Adele - Easy On Me (Karaoke Version) [Lower Key]', 'x'), ['Easy On Me', 'Adele', 'Lower']);
  assert.deepEqual(read('Someone Like You - Adele (Lower Key -3) Karaoke Instrumental', 'KaraFun'), ['Someone Like You', 'Adele', '3 lower']);
  assert.deepEqual(read('Islands In The Stream Karaoke - Made Popular By Kenny Rogers & Dolly Parton', 'x'), ['Islands In The Stream', 'Kenny Rogers & Dolly Parton', 'Original']);
  assert.deepEqual(read('The Weeknd - Blinding Lights • Karaoke • Lyrics', 'x'), ['Blinding Lights', 'The Weeknd', 'Original']);
  assert.deepEqual(read('Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster)', 'Rick Astley'), ['Never Gonna Give You Up', 'Rick Astley', 'Original']);
  assert.deepEqual(read('Adele - Hello (Karaoke Version) | Star Songs', 'Star Songs'), ['Hello', 'Adele', 'Original']);
  assert.deepEqual(read('[Karaoke] 月亮代表我的心 - 鄧麗君', 'KaraFun'), ['月亮代表我的心', '鄧麗君', 'Original']);
});

test('reads the key, and only when there is one', () => {
  for (const [t, label] of [['Song (-2 Key)', '2 lower'], ['Song [+3]', '3 higher'], ['Song (3 half steps lower)', '3 lower'], ['Song Higher Key +1', '1 higher'], ['Song (Female Key)', 'Female key'], ['Song (Male Version)', 'Male key'], ['Song Karaoke (Higher Key)', 'Higher'], ['Song −4 semitones', '4 lower']]) assert.equal(keyIn(t).label, label, t);
  for (const t of ['Blink-182 - All the Small Things (Karaoke)', '1999 - Prince', 'Summer of 69 (Karaoke Version)', 'Taylor Swift - 22 (Karaoke)', 'Jackson 5 - ABC', 'APT. (Karaoke 4K)', '7 Years - Lukas Graham']) assert.equal(keyIn(t).label, 'Original', t);
});

test('puts versions of one song together', () => {
  const v = (id, title, channel = 'x') => ({ id, title, channel, seconds: 200 });
  const songs = groupSongs([
    v('a', 'Queen, David Bowie - Under Pressure (Karaoke Version)'),
    v('b', 'Under Pressure - Queen & David Bowie | Karaoke Version | KaraFun', 'KaraFun'),
    v('c', 'Under Pressure (Karaoke) [Lower Key -2]'),
    v('d', 'Billy Joel - Pressure (Karaoke Version)'),
  ]);
  assert.equal(songs.length, 2);
  assert.deepEqual(songs[0].takes.map((t) => t.id), ['a', 'b', 'c']);
  assert.deepEqual(keysOf(songs[0].takes).map((k) => k.label), ['2 lower', 'Original']);
  assert.ok(songs[0].duet);
});

test('reads line timing and shares it between words', () => {
  const lines = readLrc('[00:10.00] Daisy, Daisy\n[00:12.50] Give me your answer, do\n[00:16.00] \n[00:20.00] ♪\n[01:05.25] I’m half crazy');
  assert.deepEqual(lines.map((l) => [l.text, l.start]), [['Daisy, Daisy', 10], ['Give me your answer, do', 12.5], ['I’m half crazy', 65.25]]);
  assert.ok(lines[1].end <= 16);
  for (const l of lines) {
    assert.equal(l.words.map((w) => w.text).join(''), l.text);
    assert.equal(l.words[0].start, l.start);
    l.words.forEach((w, i) => assert.ok(w.end > w.start && (!i || w.start >= l.words[i - 1].end - 1e-9)));
  }
});

test('reads word timing', () => {
  const lines = readLyricsfile("version: '1.0'\nmetadata:\n  title: Daisy Bell\nlines:\n- text: Daisy, Daisy\n  start_ms: 67500\n  end_ms: 71830\n  words:\n  - text: 'Daisy, '\n    start_ms: 67500\n  - text: Daisy\n    start_ms: 70030\n- text: I'm half crazy\n  start_ms: 75550\n  end_ms: 79650\n  words:\n  - text: 'I''m '\n    start_ms: 75550\n  - text: 'half '\n    start_ms: 76719\n  - text: crazy\n    start_ms: 78184\nplain: x\n");
  assert.equal(lines.length, 2);
  assert.deepEqual(lines[0].words, [{ text: 'Daisy, ', start: 67.5, end: 70.03 }, { text: 'Daisy', start: 70.03, end: 71.83 }]);
  assert.equal(lines[1].words[0].text, "I'm ");
});
