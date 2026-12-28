// node test/songs.mjs search | video | file
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hzToMidi, detect } from '../js/pitch.js';
import { pretend } from './pretend.mjs';
import { band, OUT, room, voice, wait, wav } from './room.mjs';

const which = process.argv[2];
const r = await room({ port: { search: 8141, video: 8142, file: 8143 }[which] + Number(process.env.WIDE ? 10 : 0), tag: which + (process.env.WIDE ?? ''), phones: which === 'search' ? 0 : 2, bleed: { file: 12, video: 22 }[which] ?? 0 });
const { laptop } = r;
laptop.setDefaultTimeout(8000);
const text = (id) => laptop.textContent(id);
const shows = (id, want) => laptop.waitForFunction(([i, w]) => document.querySelector(i).textContent.includes(w), [id, want], { timeout: 8000 });
const rows = () => laptop.$$eval('#list li', (all) => all.map((x) => [...x.children].filter((c) => !c.matches('.round')).map((c) => c.innerText.trim()).filter(Boolean).join(' / ').replace(/\n+/g, ' – ')));
const ready = async (i, name) => {
  await r.join(i, name);
  await laptop.waitForFunction((n) => document.getElementById(`seat-status${n}`).textContent === 'Mic is on', i, { timeout: 15000 });
};
const singAlong = () => {
  const tune = [74, 74, 71, 71, 67, 67, 62, 62].map((n) => n - 12);
  const at = (d) => (t) => tune[Math.min(7, Math.floor(t / 0.7))] + d;
  r.sing(0, wav(`${which}-mia.wav`, voice({ seconds: 5.6, midi: at(0), vibrato: 0.2, gain: 0.25 })));
  r.sing(1, wav(`${which}-theo.wav`, voice({ seconds: 5.6, midi: at(-5), vibrato: 0.2, gain: 0.25 })));
};
const connect = async (key = 'good') => {
  if (!(await laptop.isVisible('#key-panel'))) await laptop.click('#change-key');
  await laptop.fill('#key-input', key);
  await laptop.click('#key-form button');
};
const search = async (q) => { await laptop.fill('#query', q); await laptop.press('#query', 'Enter'); };

const tests = {
  async search() {
    const asked = await pretend(laptop);
    await laptop.click('#choose');
    assert.equal((await rows()).length, 9, 'starts with a few songs');
    await laptop.screenshot({ path: OUT + (process.env.WIDE ?? '') + 'songs-start.png' });
    await search('duets');
    await laptop.waitForSelector('#key-panel:not([hidden])');
    assert.equal(await text('#site'), 'http://localhost:8141/*');
    await laptop.screenshot({ path: OUT + (process.env.WIDE ?? '') + 'songs-key.png' });
    await connect('wrong');
    await shows('#key-note', 'didn’t accept');
    await connect('elsewhere');
    await shows('#key-note', 'http://localhost:8141/*');
    await connect();
    await shows('#list', 'Summer Nights');
    await wait(500);
    const list = await rows();
    console.log(list.join('\n'));
    assert.deepEqual(list.map((x) => x.split(' – ')[0]), ['Islands in the Stream', 'Under Pressure', 'Shallow', 'Don\'t Go Breaking My Heart', 'I Got You Babe', 'Endless Love', 'Summer Nights']);
    assert.match(list[1], /3 keys/);
    assert.match(list[3], /Video only/);
    assert.deepEqual(asked.search, ['duets karaoke']);

    await laptop.click('#list li:nth-child(2) .pick');
    assert.deepEqual(await laptop.$$eval('#key-step button', (b) => b.map((x) => x.textContent)), ['2 lower', 'Original', '1 higher']);
    await laptop.click('#key-step button:first-child');
    await shows('#panel-note', 'Lower Key Karaoke');
    for (const n of [1, 5, 7]) await laptop.click(`#list li:nth-child(${n}) .round`);
    assert.deepEqual(await laptop.$$eval('#queue .by', (b) => b.map((x) => x.textContent)), ['First singer', 'Second singer', 'First singer']);
    await laptop.click('#queue li:last-child .by');
    assert.equal(await text('#queue li:last-child .by'), 'Second singer');
    await laptop.screenshot({ path: OUT + (process.env.WIDE ?? '') + 'songs-search.png' });

    // Remembered after a reload, without using up another search.
    await laptop.reload();
    await laptop.click('#choose');
    assert.equal((await laptop.$$('#queue li')).length, 3);
    await search('Duets');
    await shows('#list', 'Summer Nights');
    assert.equal(asked.search.length, 1, 'the same search is not sent twice');
    await laptop.click('#queue li:first-child .quiet');
    assert.equal((await laptop.$$('#queue li')).length, 2);

    await connect('spent');
    await laptop.waitForSelector('#key-panel', { state: 'hidden' });
    await search('something new');
    await shows('#list-note', '100 YouTube searches');
    await search('https://youtu.be/dQw4w9WgXcQ?si=abc');
    await shows('#list', 'Daisy Bell');
    assert.equal(await text('#chosen-artist'), 'Harry Dacre');
  },

  async video() {
    await pretend(laptop);
    await ready(0, 'Mia');
    await ready(1, 'Theo');
    await laptop.evaluate(() => (window.broken = ['pressure1__']));
    await laptop.click('#choose');
    await connect();
    await laptop.waitForSelector('#key-panel', { state: 'hidden' });
    await search('duets');
    await shows('#list', 'Summer Nights');
    await laptop.click('#list li:nth-child(7) .round');
    await laptop.click('#list li:nth-child(2) .pick');
    await laptop.click('#modes [value=battle]');
    await laptop.click('#sing');
    await laptop.waitForFunction(() => window.players?.length === 2 && window.players[1].s === 1);
    assert.equal(await laptop.evaluate(() => window.players.at(-1).o.videoId), 'pressure3__', 'skips a video that won’t play');
    assert.equal(await laptop.isVisible('#words'), false, 'a karaoke video shows its own words');
    r.fromLaptop(wav('video-band.wav', band({ sampleRate: 24000, seconds: 40, chords: [[55, 59, 62], [50, 54, 57], [52, 55, 59], [48, 52, 55]] }), 24000));
    await wait(4000);
    singAlong();
    await laptop.waitForFunction(() => [0, 1].every((i) => /\d/.test(document.getElementById(`sing-value${i}`).textContent)));
    await wait(1500);
    const box = await (await laptop.$('#player')).boundingBox();
    console.log('video', Math.round(box.width), 'x', Math.round(box.height), await text('#sing-time'), await text('#sing-value0'), await text('#sing-value1'));
    assert.ok(box.width >= 480 && box.height >= 270);
    await laptop.screenshot({ path: OUT + (process.env.WIDE ?? '') + 'songs-video.png' });

    await laptop.keyboard.press('Space');
    await laptop.waitForSelector('#paused:not([hidden])');
    const small = await (await laptop.$('#player')).boundingBox();
    assert.ok(small.width >= 480 && small.height >= 270, 'YouTube asks for at least 480 by 270');
    await wait(200);
    await laptop.screenshot({ path: OUT + (process.env.WIDE ?? '') + 'songs-paused.png' });
    await laptop.fill('#music', '40');
    assert.equal(await laptop.evaluate(() => window.players.at(-1).volume), 40);
    const held = await laptop.$('#pause-key button');
    await wait(1300);
    assert.ok(await held.evaluate((b) => b.isConnected), 'buttons stay put while paused');

    // Duoke's own words, once told where they start.
    await laptop.click('#words-switch');
    await laptop.waitForSelector('#line-start:not([hidden])');
    await wait(1500);
    await laptop.keyboard.press('Enter');
    await laptop.waitForSelector('#words:not([hidden])');
    await shows('#line-now', 'Daisy, Daisy');
    singAlong();
    await shows('#line-now', 'Give me your answer, do');
    await wait(700);
    await laptop.screenshot({ path: OUT + (process.env.WIDE ?? '') + 'songs-words.png' });

    // Another key is another video.
    await laptop.click('#pause');
    await laptop.click('#pause-key button:first-child');
    await laptop.waitForFunction(() => window.players.at(-1).o.videoId === 'pressure2__' && window.players.at(-1).s === 1);
    assert.equal(await laptop.evaluate(() => window.players.filter((p) => !p.gone).length), 1, 'only one video at a time');
    assert.equal(await laptop.isVisible('#paused'), false);

    await laptop.evaluate(() => window.players.at(-1).finish());
    await shows('#next-song', 'Next: Summer Nights');
    assert.ok(!/wins/.test(await text('#after-name0') + await text('#after-name1')), 'nobody wins a song that has only just started');
    await laptop.screenshot({ path: OUT + (process.env.WIDE ?? '') + 'songs-end.png' });
    await laptop.click('#next-song');
    await shows('#sing-song', 'Summer Nights');
    await laptop.click('#pause');
    await laptop.click('#another');
    await laptop.click('#filters button[value=before]');
    assert.deepEqual((await rows()).map((x) => x.split(' – ')[0]), ['Under Pressure'], 'only songs actually sung');
  },

  async file() {
    await pretend(laptop);
    await ready(0, 'Mia');
    await ready(1, 'Theo');
    await laptop.click('#choose');
    await laptop.click('#filters button[value=files]');
    // A plain steady note, so a change of key is easy to measure.
    const tone = Float32Array.from({ length: 48000 * 30 }, (_, i) => 0.3 * Math.sin(2 * Math.PI * 440 * i / 48000) + 0.1 * Math.sin(2 * Math.PI * 880 * i / 48000));
    await laptop.setInputFiles('#add-files', wav('harry_dacre - daisy_bell (karaoke).wav', tone));
    await shows('#panel-note', 'Words found');
    await laptop.screenshot({ path: OUT + (process.env.WIDE ?? '') + 'songs-files.png' });
    await laptop.click('#sing');
    await laptop.waitForSelector('#words:not([hidden])');
    const pitchOut = async () => {
      const x = await r.hear(0.8);
      const notes = [];
      for (let i = 9600; i + 2048 < x.length; i += 2048) { const d = detect(x.subarray(i, i + 2048), 48000); if (d) notes.push(hzToMidi(d.hz)); }
      return notes.sort((a, b) => a - b)[notes.length >> 1];
    };
    await wait(700);
    const before = await pitchOut();
    singAlong();
    await wait(1200);
    const alone = [await text('#sing-value0'), await text('#sing-value1')];
    await wait(3000);
    await laptop.screenshot({ path: OUT + (process.env.WIDE ?? '') + 'songs-file-singing.png' });
    await laptop.click('#pause');
    // Two presses at once, as fast as anyone could.
    await laptop.evaluate(() => { for (let i = 0; i < 2; i++) document.querySelector('#pause-key button[aria-label="Lower key"]').click(); });
    assert.equal(await text('#pause-key .value'), '2 lower');
    const at = await text('#sing-time');
    await laptop.click('#carry-on');
    await wait(900);
    const after = await pitchOut();
    console.log(`note played: ${before?.toFixed(2)}, 2 lower: ${after?.toFixed(2)}; singing ${alone}; paused at ${at}`);
    assert.ok(Math.abs(before - 69) < 0.1 && Math.abs(after - 67) < 0.15, 'the key really changes');
    // Speed is unchanged: words and music still move a second per second.
    const [a, b] = await laptop.evaluate(async () => { const m = () => document.querySelector('#player audio').currentTime; const a = m(); await new Promise((r) => setTimeout(r, 1000)); return [a, m()]; });
    assert.ok(Math.abs(b - a - 1) < 0.1);
    await laptop.click('#pause');
    await laptop.click('#another');
    // Kept after a reload.
    await laptop.reload();
    await laptop.click('#choose');
    await laptop.click('#filters button[value=files]');
    await shows('#list', 'Daisy Bell');
    await laptop.click('#list .pick');
    await laptop.fill('#name-song', 'Something else');
    await laptop.press('#name-song', 'Tab');
    await shows('#panel-note', 'No words found');
    // A notes file for a song that's already here, then a song and its notes added together.
    const sheet = '#TITLE:Up And Down\n#ARTIST:Nobody\n#BPM:300\n#GAP:1000\n: 0 18 12 Up\n: 20 18 14  and\n: 40 18 12  down\n- 60\n: 64 18 11 Down\n: 84 30 9  again\nE\n';
    const txt = { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from(sheet) };
    await laptop.setInputFiles('#add-notes', { ...txt, buffer: Buffer.from('a shopping list') });
    await shows('#panel-note', 'isn’t an UltraStar');
    await laptop.setInputFiles('#add-notes', txt);
    await shows('#panel-note', 'words and notes');
    await shows('#list', 'Has notes');
    assert.equal(await laptop.isVisible('#notes-field'), false);
    await laptop.setInputFiles('#add-files', [{ name: 'up.wav', mimeType: 'audio/wav', buffer: readFileSync(wav('up.wav', tone.subarray(0, 48000 * 9))) }, { ...txt, name: 'up.txt' }]);
    await shows('#chosen-song', 'Up And Down');
    assert.equal((await rows()).length, 2);
    await laptop.click('#sing');
    await shows('#line-now', 'Up and down');
    await wait(1500);
    await laptop.screenshot({ path: OUT + (process.env.WIDE ?? '') + 'songs-notes.png' });
    await laptop.click('#pause');
    await laptop.click('#another');
    for (let n = 2; n; n--) {
      await laptop.click('#list li:first-child .quiet');
      await laptop.waitForFunction((k) => document.querySelectorAll('#list li').length === k, n - 1);
    }
  },
};

try {
  await tests[which]();
  assert.deepEqual(laptop.problems.filter((p) => !/status of 40[03]/.test(p)), []);
  console.log(which, '- all good');
} catch (e) {
  console.error(e.message, laptop.problems);
  await laptop.screenshot({ path: OUT + `failed-${which}.png` });
  process.exitCode = 1;
} finally {
  await r.close();
  process.exit();
}
