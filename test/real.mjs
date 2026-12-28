// The song screens against the real YouTube and LRCLIB. No key needed.
// node test/real.mjs [https://address-of-the-live-site/]
import assert from 'node:assert/strict';
import { OUT, room, wait, wav } from './room.mjs';

const site = process.argv.find((a) => a.startsWith('https://')) ?? null;
const r = await room({ port: 8121, tag: 'real', phones: 0, realService: true, site });
const { laptop } = r;
laptop.setDefaultTimeout(12000);
const text = (id) => laptop.textContent(id);
const shows = (id, want) => laptop.waitForFunction(([i, w]) => document.querySelector(i).textContent.includes(w), [id, want]);
try {
  await laptop.click('#choose');
  await laptop.click('#change-key');
  await laptop.fill('#key-input', 'not-a-real-key');
  await laptop.click('#key-form button');
  await shows('#key-note', 'didn’t accept');
  console.log('YouTube search turns down a made-up key');
  await laptop.click('#change-key');

  await laptop.fill('#query', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  await laptop.press('#query', 'Enter');
  await shows('#chosen-artist', 'Rick Astley');
  console.log('pasted link:', await text('#chosen-song'), '/', await text('#chosen-artist'), '/', await text('#panel-note'));
  await laptop.click('#sing');
  await laptop.waitForFunction(() => /^https:\/\/www\.youtube\.com\/embed\//.test(document.querySelector('#player iframe')?.src ?? ''));
  await laptop.waitForSelector('#line-start:not([hidden])');
  console.log('real player open; not a karaoke video, so offers its own words, from', await text('#first-line'));
  await wait(6000);
  console.log('time shown:', await text('#sing-time') || 'none', '|', await text('#sing-trouble') || 'no trouble');
  await laptop.screenshot({ path: OUT + 'real-video.png' });
  await laptop.click('#pause');
  await laptop.click('#another');

  await laptop.click('#filters button[value=files]');
  await laptop.setInputFiles('#add-files', wav('Max Mathews - Daisy Bell.wav', new Float32Array(48000 * 5)));
  await shows('#panel-note', 'Words found');
  console.log('own file: words found in the real library');
} catch (e) {
  console.error(e.message, laptop.problems);
  await laptop.screenshot({ path: OUT + 'failed-real.png' });
  process.exitCode = 1;
} finally {
  await r.close();
  process.exit();
}
