// node test/modes.mjs battle | duet | relay | key | video [live address]
// Two made-up singers sing along, and the scores should say how well.
import assert from 'node:assert/strict';
import { daisyLines } from '../js/daisy.js';
import { pretend } from './pretend.mjs';
import { band, OUT, room, voice, VOWELS, wait, wav } from './room.mjs';

const which = process.argv[2];
const r = await room({ port: { battle: 8151, duet: 8152, relay: 8153, key: 8154, video: 8155 }[which], tag: `m${which}`, phones: 2, bleed: 22, site: process.argv[3] ?? null, realService: Boolean(process.argv[3]) });
const { laptop } = r;
laptop.setDefaultTimeout(9000);
const text = (id) => laptop.textContent(id);
const shows = (id, want, timeout = 9000) => laptop.waitForFunction(([i, w]) => document.querySelector(i).textContent.includes(w), [id, want], { timeout });
const shot = (name) => laptop.screenshot({ path: `${OUT}modes-${name}.png` });
const score = async (i) => Number(await text(`#sing-value${i}`));
const RATE = 24000;

/** A voice track for the whole song: `how(line, number)` gives the semitones it is out by, or null for silence. */
function track(name, seconds, how, vowel) {
  const lines = daisyLines();
  const out = new Float32Array(seconds * RATE);
  lines.forEach((l, k) => {
    const off = how(l, k);
    if (off === null || l.start > seconds) return;
    const note = (t) => l.notes.findLast((n) => n.start <= l.start + t + 0.02) ?? l.notes[0];
    const x = voice({ sampleRate: RATE, seconds: l.end - l.start, midi: (t) => note(t).midi + off, vowel, vibrato: 0.2, gain: 0.25, noise: 0.003 });
    const at = Math.floor(l.start * RATE);
    x.forEach((v, i) => { if (at + i < out.length) out[at + i] += v * Math.min(1, i / 400, (x.length - i) / 400); });
  });
  return { name, out };
}
/** Starts both voices from `t` seconds into the song, when the screen reaches it. */
async function singFrom(t, ...tracks) {
  const files = tracks.map(({ name, out }) => wav(`${which}-${name}.wav`, out.subarray(Math.round((t + 0.12) * RATE)), RATE));
  await laptop.waitForFunction((s) => document.getElementById('sing-time').textContent.startsWith(s), `0:0${t} `, { polling: 20, timeout: 20000 });
  files.forEach((f, i) => r.sing(i, f));
}
async function begin(mode) {
  for (const [i, name] of ['Mia', 'Theo'].entries()) {
    await r.join(i, name);
    await laptop.waitForFunction((n) => document.getElementById(`seat-status${n}`).textContent === 'Mic is on', i, { timeout: 15000 });
  }
  await pretend(laptop);
  await laptop.click('#choose');
  await laptop.click('#list li:first-child .pick');
  assert.equal(await text('#chosen-song'), 'Daisy Bell');
  await laptop.click(`#modes [value=${mode}]`);
}
const jump = (t) => laptop.evaluate((s) => (document.querySelector('#player audio').currentTime = s), t);

const tests = {
  async battle() {
    const mia = track('mia', 40, () => 0);
    const theo = track('theo', 40, () => -9, VOWELS.ee); // an octave down, and well sharp
    await begin('battle');
    await shot('panel');
    await laptop.click('#sing');
    await singFrom(3, mia, theo);
    const seen = new Set();
    const notes = [];
    for (let i = 0; i < 60; i++) {
      await wait(500);
      for (const k of [0, 1]) {
        const p = await text(`#sing-power${k}`);
        if (p && !seen.has(`${k}: ${p}`)) {
          seen.add(`${k}: ${p}`);
          notes.push(`${await text('#sing-time')} ${k ? 'Theo' : 'Mia'}: ${p} (${await score(0)} v ${await score(1)})`);
          if (/solo line|counts|this line/.test(p)) { await wait(1500); await shot(`battle-${p.split(' ').slice(0, 2).join('-').toLowerCase()}`); }
        }
      }
      if (/^0:3[5-9]/.test(await text('#sing-time'))) break;
    }
    console.log(notes.join('\n'));
    const [a, b] = [await score(0), await score(1)];
    console.log('score', a, 'v', b, '| under the scores:', await text('#sing-status0'), '/', await text('#sing-status1'));
    assert.ok(a >= 93 && b < a - 5, 'the better singer is ahead');
    assert.ok([...seen].some((p) => /solo/.test(p)), 'a solo line for winning three in a row');
    assert.ok([...seen].some((p) => /1: Easier/.test(p)), 'easier notes for the one behind');
    await jump(79);
    await laptop.waitForSelector('#after:not([hidden])');
    console.log(await text('#after-name0'), await text('#after-value0'), 'v', await text('#after-value1'));
    assert.equal(await text('#after-name0'), 'Mia wins');
    await shot('battle-end');
  },

  async duet() {
    const parts = daisyLines().map((l) => l.part);
    const mia = track('mia', 46, (l, k) => (parts[k] === 1 ? null : 0));
    const theo = track('theo', 46, (l, k) => (parts[k] === 0 ? null : -12), VOWELS.ee);
    await begin('duet');
    await laptop.click('#sing');
    await singFrom(3, mia, theo);
    await shows('#line-now', 'give me your answer');
    await wait(3000);
    assert.equal(await text('#line-who'), 'Mia');
    await shot('duet');
    await shows('#line-who', 'Theo', 12000);
    await shows('#line-who', 'Together', 25000);
    await wait(3500);
    await shot('duet-together');
    const [a, b] = [await score(0), await score(1)];
    console.log('scores', a, b, '| Theo is not marked down for Mia’s lines');
    assert.ok(a >= 90 && b >= 90);
    await wait(5800);
    console.log('together', await text('#together-value'));
    assert.ok(parseInt(await text('#together-value')) >= 85);
    // Start again wipes the slate.
    await laptop.click('#pause');
    await laptop.click('#again');
    await wait(400);
    assert.equal(await text('#sing-value0'), '–');
  },

  async relay() {
    const who = (k) => k % 2;
    const mia = track('mia', 30, (l, k) => (who(k) === 0 ? 0 : null));
    const theo = track('theo', 30, (l, k) => (who(k) === 1 ? -12 : null), VOWELS.ee);
    await begin('relay');
    await laptop.click('#sing');
    await laptop.waitForFunction(() => /^\d+$/.test(document.getElementById("sing-value1").textContent), null, { timeout: 20000 });
    await singFrom(3, mia, theo);
    await shows('#line-who', 'Mia');
    await wait(3300);
    console.log('Theo sees:', await text('#sing-status1'), await text('#sing-value1'));
    assert.equal(await text('#sing-status1'), 'Your turn in');
    await shot('relay');
    await shows('#line-who', 'Theo', 9000);
    await wait(1500);
    assert.equal(await text('#sing-status0'), 'Your turn in');
    await wait(9500);
    const [a, b] = [await score(0), await score(1)].map((x) => x);
    console.log('scores', a, b, '(one may be counting down)');
    // Nobody has to share out lines by hand: the other singer can start instead.
    await laptop.click('#pause');
    await laptop.click('#another');
    await laptop.click('#who-starts');
    assert.equal(await text('#who-starts'), 'Theo starts');
    await laptop.click('#sing');
    await wait(500);
    await shows('#line-who', 'Theo');
  },

  // On a video, Duoke's own words say whose line it is. They need telling where the song starts.
  async video() {
    await begin('relay');
    await laptop.fill('#query', 'https://youtu.be/abcdefghijk');
    await laptop.press('#query', 'Enter');
    await shows('#chosen-artist', 'Harry Dacre');
    // Skipping that, the song can still be passed back and forth.
    await laptop.click('#sing');
    await laptop.waitForSelector('#line-start:not([hidden])');
    await laptop.click('#no-start');
    await shows('#sing-status1', 'Your turn in');
    const left = Number(await text('#sing-value1'));
    await wait(2000);
    await shot('video-relay');
    assert.ok(Math.abs(left - 2 - Number(await text('#sing-value1'))) <= 1, 'counts down in seconds');
    await shows('#sing-status0', 'Your turn in', 12000);
    console.log('Mia hands over at', await text('#sing-time'));
    await laptop.click('#pause');
    await laptop.click('#another');

    await laptop.click('#modes [value=duet]');
    await laptop.click('#sing');
    await laptop.waitForSelector('#line-start:not([hidden])');
    await wait(2200);
    await shot('video-start');
    await laptop.keyboard.press('Enter');
    await shows('#line-now', 'Daisy, Daisy');
    await shows('#line-who', 'Mia');
    await wait(1200);
    await shot('video-duet');
  },

  // A video with no notes: the phones hear the music across the room, and work out its key.
  async key() {
    const music = band({ sampleRate: RATE, seconds: 34, chords: [[51, 55, 58], [58, 62, 65], [60, 63, 67], [56, 60, 63]] }); // E flat
    const scale = [63, 65, 67, 68, 70, 72, 70, 67];
    const sing = (off, vowel) => voice({ sampleRate: RATE, seconds: 18, midi: (t) => scale[Math.floor(t / 0.6) % 8] + off(t), vowel, vibrato: 0.2, gain: 0.25, noise: 0.003 });
    const mia = wav('key-mia.wav', sing(() => 0), RATE);
    const theo = wav('key-theo.wav', sing((t) => (Math.floor(t / 0.6) % 2 ? -11.4 : -12.5), VOWELS.ee), RATE);
    const tape = wav('key-music.wav', music, RATE);
    await begin('battle');
    await laptop.fill('#query', 'https://youtu.be/abcdefghijk');
    await laptop.press('#query', 'Enter');
    await shows('#chosen-artist', 'Harry Dacre');
    await laptop.click('#sing');
    await laptop.waitForFunction(() => window.players?.at(-1)?.s === 1);
    if (await laptop.isVisible('#line-start')) await laptop.click('#no-start');
    r.fromLaptop(tape);
    await wait(6500);
    console.log('before anyone sings:', await laptop.getAttribute('#lines', 'aria-label'), '|', await text('#sing-value0'), await text('#sing-status0'));
    assert.match(await laptop.getAttribute('#lines', 'aria-label'), /D♯ major|C minor/);
    assert.equal(await text('#sing-value0'), '–', 'the music is not scored as a voice');
    r.sing(0, mia);
    r.sing(1, theo);
    await wait(16500);
    await shot('key');
    const [a, b] = [await score(0), await score(1)];
    console.log('in key', a, 'v', b, '|', await text('#sing-status0'), '/', await text('#sing-status1'));
    assert.ok(a >= 90 && b < a - 25);
    assert.match(await laptop.getAttribute('#lines', 'aria-label'), /D♯ major|C minor/);
  },
};

try {
  await tests[which]();
  assert.deepEqual(laptop.problems, []);
  console.log(which, '- all good');
} catch (e) {
  console.error(e.message, laptop.problems);
  await shot(`failed-${which}`);
  process.exitCode = 1;
} finally {
  await r.close();
  process.exit();
}
