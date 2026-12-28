// node test/after.mjs results | alone | practice | history | range | video [live address]
// What comes after a song: the scores, hearing the best moment again, practising a line,
// looking back at every song, and finding how low and high each person sings.
import assert from 'node:assert/strict';
import { daisyLines } from '../js/daisy.js';
import { detect, hzToMidi } from '../js/pitch.js';
import { pretend } from './pretend.mjs';
import { OUT, room, voice, VOWELS, wait, wav } from './room.mjs';

const which = process.argv[2];
const WIDE = process.env.WIDE ?? '';
const r = await room({ port: { results: 8171, alone: 8176, practice: 8172, history: 8173, range: 8174, video: 8175 }[which] + (WIDE ? 10 : 0), tag: `a${which}${WIDE}`, phones: which === 'history' ? 0 : which === 'alone' ? 1 : 2, bleed: 22, site: process.argv[3] ?? null, realService: Boolean(process.argv[3]) });
const { laptop } = r;
laptop.setDefaultTimeout(9000);
const text = (id) => laptop.textContent(id);
const shows = (id, want, timeout = 9000) => laptop.waitForFunction(([i, w]) => document.querySelector(i).textContent.includes(w), [id, want], { timeout });
const shot = (name) => laptop.screenshot({ path: `${OUT}${WIDE}after-${name}.png` });
const RATE = 24000;
const LINES = daisyLines();

/** Both voices for part of the song: `how(line, number)` gives the semitones off, or null for silence. */
function track(from, to, how, vowel) {
  const out = new Float32Array(Math.round((to - from) * RATE));
  LINES.forEach((l, k) => {
    const off = how(l, k);
    if (off === null || l.start < from || l.start > to) return;
    const note = (t) => l.notes.findLast((n) => n.start <= l.start + t + 0.02) ?? l.notes[0];
    const x = voice({ sampleRate: RATE, seconds: l.end - l.start, midi: (t) => note(t).midi + off, vowel, vibrato: 0.2, gain: 0.25, noise: 0.003 });
    const at = Math.floor((l.start - from) * RATE);
    x.forEach((v, i) => { if (at + i < out.length) out[at + i] += v * Math.min(1, i / 400, (x.length - i) / 400); });
  });
  return out;
}
const songTime = () => laptop.evaluate(() => document.querySelector('#player audio').currentTime);
/** Lets a test look at what was recorded. */
async function peek() {
  await laptop.route('**/js/after.js', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace('this.sources = [];', 'this.sources = []; globalThis.after = this;') });
  });
  await laptop.reload();
}
async function people() {
  for (const [i, name] of (which === 'alone' ? ['Mia'] : ['Mia', 'Theo']).entries()) {
    await r.join(i, name);
    await laptop.waitForFunction((n) => document.getElementById(`seat-status${n}`).textContent === 'Mic is on', i, { timeout: 20000 });
  }
  await pretend(laptop);
  await laptop.click('#choose');
}
/** Sings the made-up tracks from `from` seconds into the song. */
async function sing(from, ...tracks) {
  const files = tracks.map((x, i) => wav(`${which}${WIDE}-after-${i}.wav`, x.subarray(Math.round(0.07 * RATE)), RATE));
  await laptop.waitForFunction((t) => document.querySelector('#player audio').currentTime >= t, from, { polling: 10, timeout: 20000 });
  files.forEach((f, i) => r.sing(i, f));
}


/* ---------- where one sound sits inside another ---------- */

/** The same sound at 8 kHz. */
const thin = (x, rate) => Float32Array.from({ length: Math.floor((x.length * 8000) / rate) - 1 }, (_, i) => {
  const by = rate / 8000;
  let sum = 0;
  for (let k = 0; k < 8; k++) { const at = (i + k / 8) * by; const n = Math.floor(at); sum += x[n] + ((x[n + 1] ?? 0) - x[n]) * (at - n); }
  return sum / 8;
});
/** Seconds into `mix` at which `part` starts, by sliding one along the other. Both at 8 kHz. */
function findIn(mix, part) {
  let best = { score: 0, at: 0 };
  const size = Math.hypot(...part);
  for (let at = 0; at + part.length <= mix.length; at++) {
    let sum = 0;
    let all = 0;
    for (let i = 0; i < part.length; i += 2) { sum += mix[at + i] * part[i]; all += mix[at + i] ** 2; }
    const score = Math.abs(sum) / (Math.sqrt(all) * size || 1);
    if (score > best.score) best = { score, at };
  }
  return { at: best.at / 8000, score: best.score };
}

/** The song itself between two times, at 32 kHz. */
const song = (from, to) => laptop.evaluate(async ([a, b]) => {
  const { daisyFile } = await import('./js/daisy.js');
  const sound = await new OfflineAudioContext(1, 48000, 32000).decodeAudioData(await (await daisyFile()).arrayBuffer());
  return Array.from(sound.getChannelData(0).slice(a * 32000, b * 32000));
}, [from, to]);

const tests = {
  // A battle with one good singer and one who misses a line, then hearing the best of it again.
  async results() {
    await peek();
    const bad = LINES.findIndex((l) => l.text.startsWith('It won'));
    const from = LINES[bad - 2].start - 0.7;
    const mia = track(from, 85, () => 0);
    const theo = track(from, 85, (l, k) => (k === bad ? -9.2 : -12), VOWELS.ee);
    await people();
    await laptop.click('#modes [value=battle]').catch(() => {});
    await laptop.click('#list li:first-child .pick');
    await laptop.click('#modes [value=battle]');
    await laptop.click('#list li:first-child .round:last-child');
    await laptop.click('#sing');
    await laptop.waitForFunction(() => document.querySelector('#player audio')?.currentTime > 0.3, null, { timeout: 25000 });
    await laptop.evaluate((t) => (document.querySelector('#player audio').currentTime = t), from - 0.6);
    await sing(from, mia, theo);
    // The second time round isn't needed.
    await laptop.waitForFunction((t) => document.querySelector('#player audio').currentTime > t, LINES[8].start - 0.4, { timeout: 60000, polling: 100 });
    await laptop.evaluate(() => (document.querySelector('#player audio').currentTime = 82));
    await laptop.waitForSelector('#after:not([hidden])', { timeout: 20000 });
    await wait(900);
    const said = await text('#moment-text');
    console.log([await text('#after-name0'), await text('#after-value0'), await text('#after-name1'), await text('#after-value1'), await text('#after-pair'), await text('#moment-who'), said, await text('#worst-text'), await text('#tally-text'), await text('#next-song')].join(' | '));
    assert.equal(await text('#after-name0'), 'Mia wins');
    assert.ok(Number(await text('#after-value0')) >= 92);
    assert.equal(await text('#worst-text'), '“It won’t be a stylish marriage”');
    assert.equal(await text('#tally-text'), 'Mia 1, Theo 0');
    assert.equal(await text('#moment-who'), 'Your best moment');
    assert.equal(await text('#next-song'), 'Next: Daisy Bell');
    await shot('results');

    // Hear it again: the voices must land on the music, as they did when they were sung.
    const { length, start } = await laptop.evaluate(() => { const l = after.best.done.line; return { length: l.end - l.start, start: l.start }; });
    const playing = r.hear(length + 3.4);
    await wait(100);
    await laptop.click('#replay');
    await wait(1900);
    await shot('replaying');
    assert.equal(await laptop.getAttribute('#replay', 'aria-label'), 'Stop');
    const mix = await playing;
    wav('after-replay.wav', mix);
    assert.equal(await laptop.getAttribute('#replay', 'aria-label'), 'Play your best moment', 'stops by itself');
    const parts = await laptop.evaluate(() => after.parts.map((p) => ({ i: p.i, from: p.from, late: p.late, rate: p.buffer.sampleRate, samples: Array.from(p.buffer.getChannelData(0)) })));
    assert.equal(parts.length, 2);
    const music = await song(start - 0.2, start + 1.4);
    const small = thin(mix, 48000);
    const tune = findIn(small, thin(music, 32000));
    const zero = tune.at - (start - 0.2); // when the song's own zero would be, in the recording
    for (const p of parts) {
      const cut = Math.round((start - p.from) * p.rate);
      const v = findIn(small, thin(p.samples.slice(cut, cut + 1.4 * p.rate), p.rate));
      const off = v.at - (zero + start);
      console.log(`${p.i ? 'Theo' : 'Mia'}: voice reached the laptop ${Math.round(p.late * 1000)} ms late; played back ${Math.round(off * 1000)} ms from where it was sung (match ${v.score.toFixed(2)}, music ${tune.score.toFixed(2)})`);
      assert.ok(Math.abs(off) < 0.06, 'in time with the music');
      const own = await laptop.evaluate((k) => {
        const part = after.parts[k];
        return import('./js/takes.js').then(({ lateness }) => lateness(part.buffer.getChannelData(0), part.buffer.sampleRate, part.buffer.duration - 0.6, (t) => after.song.scorer.voiceAt(part.i, part.from + t)));
      }, parts.indexOf(p));
      assert.ok(own !== null && own < 0.03, `matches its own pitch line, ${own}`);
    }
    console.log('loudest', mix.reduce((m, v) => Math.max(m, Math.abs(v)), 0).toFixed(2));

    // Theo's bad line, once practised, isn't offered again.
    await laptop.click('#practise');
    await laptop.waitForSelector('#practising:not([hidden])');
    assert.equal(await laptop.getAttribute('#practise-who button:nth-child(2)', 'aria-pressed'), 'true', 'Theo’s turn');
    await wait(900);
    await laptop.click('#practised');
    await laptop.waitForSelector('#after:not([hidden])');
    console.log('then:', await text('#worst-text'));
    assert.notEqual(await text('#worst-text'), '“It won’t be a stylish marriage”');
    await laptop.click('#see-all');
    await laptop.waitForSelector('#history:not([hidden])');
    assert.equal(await text('#won0'), '1');
    assert.match(await text('#best-list tr'), /Daisy Bell.*Today/);
    await laptop.keyboard.press('Escape');
    await laptop.click('#sing-again');
    await laptop.waitForSelector('#singing:not([hidden])');
    await wait(700);
    assert.equal(await text('#sing-value0'), '–', 'a clean start');
    assert.ok((await songTime()) < 2);
  },

  // One singer, and then nobody at all.
  async alone() {
    await peek();
    await people();
    await laptop.click('#list li:first-child .pick');
    await laptop.click('#sing');
    await laptop.waitForFunction(() => document.querySelector('#player audio')?.currentTime > 0.3, null, { timeout: 25000 });
    const jump = (t) => laptop.evaluate((s) => (document.querySelector('#player audio').currentTime = s), t);
    const from = LINES[2].start - 0.7;
    const mia = track(from, LINES[4].end, () => 0);
    const heard = r.hear(10, 0);
    await wait(150);
    await jump(LINES[2].start - 1.2);
    await sing(from + Number(process.env.LATE ?? 0), mia); // LATE=0.5 makes her miss her cue
    await laptop.waitForFunction((t) => document.querySelector('#player audio').currentTime > t, LINES[4].end + 0.8, { timeout: 25000 });
    await jump(82);
    await laptop.waitForSelector('#after:not([hidden])', { timeout: 15000 });
    await wait(600);
    await shot('alone');
    // The phone heard Mia and the song together, so that says when she really came in.
    const both = thin(await heard, 48000);
    const line = LINES[2].start;
    const hers = thin(mia.slice((line - from) * RATE, (line - from + 1.4) * RATE), RATE);
    const voiceIn = findIn(both, hers);
    // The song is far quieter than she is, so look for it just before she starts.
    const before = both.slice(0, Math.round(voiceIn.at * 8000));
    const tune = findIn(before, thin(await song(line - 1, line - 0.15), 32000));
    const really = Math.round((voiceIn.at - (tune.at + 1)) * 1000);
    const placed = await laptop.evaluate((t) => { const sung = after.song.scorer.sung[0]; return Math.round((sung.findIndex((v, k) => v !== null && v !== undefined && k * 0.02 > t - 0.35) * 0.02 - t) * 1000); }, line);
    console.log(`Mia alone: ${await text('#after-value0')} | she came in ${really} ms late (match ${voiceIn.score.toFixed(2)}, music ${tune.score.toFixed(2)}); Duoke put her ${placed} ms late`);
    assert.ok(voiceIn.score > 0.5 && tune.score > 0.5, 'the recording is good enough to judge by');
    assert.ok(Math.abs(placed - really) < 130, 'put where she sang');
    assert.ok(Number(await text('#after-value0')) >= 80);
    assert.equal(await laptop.evaluate(() => getComputedStyle(document.getElementById('after-voice1')).visibility), 'hidden');
    assert.equal(await laptop.isVisible('#after-together'), false);
    assert.deepEqual([await text('#after-name0'), await text('#tally-name'), await text('#tally-text')], ['Mia', 'Your best on this song', 'First time']);
    await laptop.click('#replay');
    await wait(1500);
    assert.equal(await laptop.getAttribute('#replay', 'aria-label'), 'Stop');
    await laptop.click('#replay');
    assert.equal(await laptop.getAttribute('#replay', 'aria-label'), 'Play your best moment');
    await laptop.click('#sing-again');
    await wait(800);
    await jump(82);
    await laptop.waitForSelector('#after:not([hidden])', { timeout: 15000 });
    await wait(400);
    await shot('nobody');
    assert.equal(await laptop.isVisible('#nothing-heard'), true);
    assert.equal(await laptop.evaluate(() => getComputedStyle(document.getElementById('after-voice0')).visibility), 'visible', 'still Mia’s side');
    assert.equal(await laptop.isVisible('#replay'), false);
    assert.equal(await text('#next-song'), 'Choose another song');
    await laptop.click('#next-song');
    await laptop.waitForSelector('#choosing:not([hidden])');
  },

  // From pause: one line, slower, again and again. Then on with the song as if nothing had happened.
  async practice() {
    await people();
    await laptop.click('#list li:first-child .pick');
    await laptop.click('#modes [value=duet]');
    await laptop.click('#sing');
    await laptop.waitForFunction(() => document.querySelector('#player audio')?.currentTime > 0.3, null, { timeout: 25000 });
    const n = LINES.findIndex((l) => l.text.startsWith('It won'));
    const l = LINES[n];
    await laptop.evaluate((t) => (document.querySelector('#player audio').currentTime = t), LINES[n - 1].start - 0.3);
    await sing(LINES[n - 1].start, track(LINES[n - 1].start, l.start, () => 0), track(LINES[n - 1].start, l.start, () => -12, VOWELS.ee));
    await laptop.waitForFunction((t) => document.querySelector('#player audio').currentTime > t, l.start + 1);
    await laptop.click('#pause');
    const before = await songTime();
    const score = await text('#sing-value1');
    await shot('pause');
    await laptop.click('#practise-this');
    await laptop.waitForSelector('#practising:not([hidden])');
    assert.equal(await text('#practise-line'), 'It won’t be a stylish marriage');
    assert.equal(await laptop.isVisible('#practise-slot'), false, 'sound only');
    await laptop.click('#practise-who button:nth-child(2)');
    assert.deepEqual(await laptop.evaluate(() => { const a = document.querySelector('#player audio'); return [a.playbackRate, a.preservesPitch]; }), [0.75, true]);

    // Three goes, each closer than the last.
    const slow = (off) => {
      const long = (l.end - l.start) / 0.75;
      const note = (t) => l.notes.findLast((x) => x.start <= l.start + t * 0.75 + 0.02) ?? l.notes[0];
      const x = voice({ sampleRate: RATE, seconds: long, midi: (t) => note(t).midi - 12 + off(note(t)), vowel: VOWELS.ee, vibrato: 0.2, gain: 0.25, noise: 0.003 });
      return x.map((v, i) => v * Math.min(1, i / 400, (x.length - i) / 400));
    };
    const late = l.start + 2;
    const tries = [slow((x) => (x.start > late ? -1.6 : 0.4)), slow((x) => (x.start > late ? 0.72 : 0.2)), slow(() => 0)].map((x, i) => wav(`practice${WIDE}-${i}.wav`, x.subarray(Math.round(0.05 * RATE)), RATE));
    for (const [i, file] of tries.entries()) {
      await laptop.waitForFunction((t) => { const a = document.querySelector('#player audio').currentTime; return a >= t && a < t + 0.3; }, l.start, { polling: 10, timeout: 15000 });
      r.sing(1, file);
      if (i < 2) await laptop.waitForSelector(`#go${i}:not([hidden])`, { timeout: 15000 });
    }
    await laptop.waitForFunction((t) => document.querySelector('#player audio').currentTime > t, l.start + (l.end - l.start) * 0.62, { polling: 20 });
    await shot('practice');
    const goes = [await text('#go0 b'), await text('#go1 b'), await text('#go-now')];
    console.log('goes:', goes.join(', '));
    const [a, b, c] = goes.map(parseFloat);
    assert.ok(a < b && b < c && c > 90, 'each go is marked by itself');
    await laptop.click('#practise-speed button:nth-child(2)');
    assert.equal(await laptop.evaluate(() => document.querySelector('#player audio').playbackRate), 1);
    await laptop.keyboard.press('Escape');
    await laptop.waitForSelector('#paused:not([hidden])');
    assert.ok(Math.abs((await songTime()) - before) < 0.1, 'back at the same place');
    await laptop.click('#carry-on');
    await wait(1500);
    assert.ok((await songTime()) > before + 1);
    assert.equal(await text('#sing-value1'), score, 'practice isn’t scored');
    await laptop.click('#pause');
    await laptop.click('#another');

    // Slower must not mean lower. A steady note shows it, on a song with words but no notes.
    await laptop.click('#filters button[value=files]');
    const tone = Float32Array.from({ length: 48000 * 30 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 440 * i) / 48000) + 0.1 * Math.sin((2 * Math.PI * 880 * i) / 48000));
    await laptop.setInputFiles('#add-files', wav(`practice${WIDE}-tone - daisy_bell.wav`, tone));
    await laptop.fill('#name-song', 'Daisy Bell');
    await laptop.fill('#name-artist', 'Harry Dacre');
    await laptop.press('#name-artist', 'Enter');
    await shows('#panel-note', 'Words found');
    await laptop.click('#sing');
    await laptop.waitForSelector('#words:not([hidden])');
    await shows('#line-now', 'Give me your answer');
    await wait(900);
    await laptop.click('#pause');
    await laptop.click('#practise-this');
    r.sing(0, wav(`practice${WIDE}-hum.wav`, voice({ sampleRate: RATE, seconds: 6, midi: (t) => 60 + Math.floor(t) % 3 * 2, vibrato: 0.2, gain: 0.25 }), RATE));
    await wait(1200);
    const x = await r.hear(0.7);
    const notes = [];
    for (let i = 9600; i + 2048 < x.length; i += 2048) { const d = detect(x.subarray(i, i + 2048), 48000); if (d) notes.push(hzToMidi(d.hz)); }
    const heard = notes.sort((p, q) => p - q)[notes.length >> 1];
    console.log('at three quarters of the speed, A4 comes out as', heard?.toFixed(2));
    assert.ok(Math.abs(heard - 69) < 0.15);
    await wait(1200);
    await shot('practice-words');
    await laptop.click('#practised');
  },

  async history() {
    await laptop.evaluate(() => {
      const day = 86400000;
      const add = (song, artist, wins, a, b, together, ago) => { for (let i = 0; i < Math.max(1, wins[0] + wins[1]); i++) list.push({ song, artist, mode: wins[0] + wins[1] ? 'battle' : 'duet', names: ['Mia', 'Theo'], scores: i < wins[0] ? [a, b - 9] : [a - 9, b], together: together - i, at: Date.now() - ago * day - i }); };
      const list = [];
      add('Daisy Bell', 'Harry Dacre', [2, 0], 92, 96, 84, 0);
      add('Summer Nights', 'John Travolta & Olivia Newton-John', [0, 2], 90, 93, 79, 8);
      add('Islands in the Stream', 'Kenny Rogers & Dolly Parton', [1, 2], 88, 90, 91, 8);
      add('I Got You Babe', 'Sonny & Cher', [2, 0], 90, 85, 88, 15);
      add('Shallow', 'Lady Gaga & Bradley Cooper', [2, 1], 89, 83, 85, 15);
      add('Under Pressure', 'Queen & David Bowie', [0, 0], 84, 82, 76, 22);
      list.push({ song: 'Shallow', artist: 'Lady Gaga & Bradley Cooper', mode: 'battle', names: ['Mia', 'Sam'], scores: [60, 70], together: 50, at: Date.now() - 30 * day });
      localStorage.setItem('duoke-results', JSON.stringify(list));
      localStorage.setItem('duoke-sung', JSON.stringify([{ song: 'Under Pressure', artist: 'Queen & David Bowie', id: 'x', at: 1, found: 1 }]));
    });
    await laptop.reload();
    await pretend(laptop);
    // No phones are needed to look back.
    await laptop.evaluate(() => { document.getElementById('choose').disabled = false; });
    await laptop.click('#choose');
    await laptop.click('#filters button[value=before]');
    await shot('sung-before');
    await laptop.click('#won-so-far');
    await laptop.waitForSelector('#history:not([hidden])');
    await wait(200);
    await shot('history');
    assert.deepEqual([await text('#won0'), await text('#won1')], ['7', '5']);
    assert.equal(await laptop.locator('#best-list tr').count(), 6);
    assert.match(await text('#best-list tr:first-child'), /Daisy Bell.*Today/);
    await laptop.click('#history-pairs button:nth-child(2)');
    assert.deepEqual([await text('#won0'), await text('#won1'), await text('#won-name1')], ['0', '1', 'Sam']);
    await laptop.click('#history-pairs button:nth-child(1)');
    await laptop.click('#best-list tr:last-child button');
    await laptop.waitForSelector('#choosing:not([hidden])');
    assert.equal(await text('#chosen-song'), 'Under Pressure', 'a song in the history can be sung again');
  },

  // Slide down, slide up, and the songs that suit you are marked.
  async range() {
    const slide = (a, b, hold = 0.7) => voice({ sampleRate: RATE, seconds: 3.4, midi: (t) => a + (b - a) * Math.min(1, t / (3.4 - hold)), gain: 0.25, noise: 0.003 });
    await people();
    await laptop.click('#filters button[value=fits]');
    await shot('fits-before');
    assert.match(await text('#list-note'), /Slide down/);
    await laptop.click('#check-voices');
    await laptop.waitForSelector('#ranging:not([hidden])');
    const go = async (i, title, a, b, note) => {
      await shows('#range-title', title);
      assert.equal(await laptop.isDisabled('#range-set'), true, 'nothing to keep until they sing');
      await wait(200);
      r.sing(i, wav(`range${WIDE}-${i}-${b}.wav`, slide(a, b), RATE));
      await wait(3300);
      if (note) await shot(note);
      await laptop.click('#range-set');
    };
    await go(0, 'Mia, slide down to your lowest note', 64, 55);
    await go(0, 'Mia, slide up to your highest note', 62, 74);
    await go(1, 'Theo, slide down to your lowest note', 55, 47);
    await go(1, 'Theo, slide up to your highest note', 55, 67, 'range');
    await shows('#range-title', 'That’s both of you');
    await shot('range-done');
    const kept = await laptop.evaluate(() => JSON.parse(localStorage.getItem('duoke-voices')));
    console.log('kept', JSON.stringify(kept));
    for (const [name, low, high] of [['mia', 55, 74], ['theo', 47, 67]]) assert.ok(Math.abs(kept[name].low - low) <= 1 && Math.abs(kept[name].high - high) <= 1, name);
    await laptop.click('#range-set');
    await wait(300);
    const rows = await laptop.$$eval('#list li', (all) => all.map((li) => li.innerText.replace(/\s*\n\s*/g, ' | ')));
    console.log(rows.length, 'fit:', rows.slice(0, 12).join('; '));
    assert.ok(rows.length >= 6 && rows.every((x) => /Fits/.test(x)));
    await shot('fits');
    await laptop.click('#filters button[value=all]');
    assert.ok((await laptop.locator('#list li').count()) >= 9, 'every song is still there');
    await laptop.click('#list li:first-child .pick');
    console.log('Daisy Bell:', await text('#key-advice'));
    assert.match(await text('#key-advice'), /suits you both|easier for you both/);
    for (let i = 0; i < 6; i++) await laptop.click('#key-step button[aria-label="Higher key"]');
    console.log('six higher:', await text('#key-advice'));
    assert.match(await text('#key-advice'), /easier for you both/);
    await shot('fits-panel');
  },

  // The video stays on the page, in view, and never starts over by being moved.
  async video() {
    await people();
    await laptop.fill('#query', 'https://youtu.be/abcdefghijk');
    await laptop.press('#query', 'Enter');
    await shows('#chosen-artist', 'Harry Dacre');
    await laptop.click('#modes [value=duet]');
    await laptop.click('#sing');
    await laptop.waitForFunction(() => window.players?.at(-1)?.s === 1);
    await laptop.waitForSelector('#line-start:not([hidden])');
    await wait(1500);
    await laptop.keyboard.press('Enter');
    const over = (slot) => laptop.evaluate((q) => {
      const a = document.querySelector(q).getBoundingClientRect();
      const b = document.querySelector('#player iframe').getBoundingClientRect();
      return { apart: Math.max(...['left', 'top', 'width', 'height'].map((k) => Math.abs(a[k] - b[k]))), wide: b.width, high: b.height, seen: getComputedStyle(document.getElementById('player')).visibility };
    }, slot);
    const mark = () => laptop.evaluate(() => (document.querySelector('#player iframe').mark ??= Math.random()));
    const first = await mark();
    // Words but no notes: sung in key, near enough.
    r.sing(0, wav(`video${WIDE}-0.wav`, voice({ sampleRate: RATE, seconds: 16, midi: (t) => [62, 64, 66, 67, 69][Math.floor(t / 0.7) % 5], vibrato: 0.2, gain: 0.25 }), RATE));
    r.sing(1, wav(`video${WIDE}-1.wav`, voice({ sampleRate: RATE, seconds: 16, midi: (t) => [50, 52, 54, 55, 57][Math.floor(t / 0.7) % 5], vowel: VOWELS.ee, vibrato: 0.2, gain: 0.25 }), RATE));
    await wait(13500);
    // Practise from pause, slower, and come back to the same place with the scores as they were.
    await laptop.click('#pause');
    const stopped = await laptop.evaluate(() => window.players.at(-1).getCurrentTime());
    const score = await text('#sing-value0');
    await laptop.click('#practise-this');
    await wait(2600);
    let at = await over('#practise-slot');
    assert.ok(at.apart < 1 && at.wide >= 360, JSON.stringify(at));
    assert.equal(await laptop.evaluate(() => window.players.at(-1).rate), 0.75);
    await shot('video-practice');
    await laptop.click('#practised');
    assert.deepEqual(await laptop.evaluate(() => { const p = window.players.at(-1); return [p.rate, p.s, p.getCurrentTime()]; }), [1, 2, stopped]);
    await laptop.click('#carry-on');
    await wait(1200);
    assert.equal(await text('#sing-value0'), score);
    await laptop.evaluate(() => window.players.at(-1).finish());
    await laptop.waitForSelector('#after:not([hidden])');
    await wait(700);
    await shot('video-results');
    at = await over('#after-slot');
    console.log('results', at, await text('#after-value0'), await text('#after-value1'), await text('#moment-text'), await text('#worst-text'));
    assert.ok(at.apart < 1 && at.wide >= 200 && at.high >= 200 && at.seen === 'visible');
    assert.equal(await mark(), first, 'the same video, not a new one');
    if (await laptop.isVisible('#replay')) {
      await laptop.click('#replay');
      await wait(1500);
      assert.equal(await laptop.evaluate(() => window.players.at(-1).s), 1);
      await laptop.waitForFunction(() => window.players.at(-1).s === 2, null, { timeout: 9000 });
    }
    await laptop.click('#see-all');
    await laptop.waitForSelector('#history:not([hidden])');
    await wait(100);
    assert.equal((await over('#after')).seen, 'hidden');
    assert.notEqual(await laptop.evaluate(() => window.players.at(-1).s), 1, 'a hidden video never plays');
    await laptop.click('#history-close');
    await laptop.click('#next-song');
    await laptop.waitForSelector('#choosing:not([hidden])');
    assert.equal(await laptop.evaluate(() => window.players.filter((p) => !p.gone).length), 0);
  },
};

try {
  await tests[which]();
  assert.deepEqual(laptop.problems, []);
  console.log(which, '- all good');
} catch (e) {
  console.error(e.stack.split('\n').slice(0, 6).join('\n'), laptop.problems);
  await shot(`failed-${which}`);
  process.exitCode = 1;
} finally {
  await r.close();
  process.exit();
}
