import assert from 'node:assert/strict';
import { OUT, room, voice, VOWELS, wait, wav } from './room.mjs';

// node test/browser.mjs [--real-service | https://address-of-the-live-site/]
const site = process.argv.find((a) => a.startsWith('https://')) ?? null;
const r = await room({ port: 8101, realService: process.argv.includes('--real-service'), site });
const text = (page, id) => page.textContent(id);
try {
  const { laptop } = r;
  assert.equal(await laptop.isDisabled('#start'), true, 'cannot start with no phones');
  const mia = await r.join(0, 'Mia');
  await laptop.waitForFunction(() => document.getElementById('seat-status0').textContent === 'Mic is on', null, { timeout: 15000 });
  await laptop.screenshot({ path: OUT + 'join.png' });
  const theo = await r.join(1, 'Theo');
  await laptop.waitForFunction(() => document.getElementById('seat-status1').textContent === 'Mic is on', null, { timeout: 15000 });
  await laptop.click('#start');
  await wait(1500);

  // Mia sings a tune, then Theo, then both.
  const tune = [60, 62, 64, 65, 67, 65, 64, 62];
  const at = (notes, len) => (t) => notes[Math.min(notes.length - 1, Math.floor(t / len))];
  const a = wav('mia.wav', voice({ seconds: 4.8, midi: at(tune, 0.6), vibrato: 0.2, gain: 0.25 }));
  const b = wav('theo.wav', voice({ seconds: 4.8, midi: at(tune.map((n) => n - 12), 0.6), vowel: VOWELS.ee, vibrato: 0.15, gain: 0.25 }));
  r.sing(0, a);
  await wait(2900);
  const during = { mia: await text(laptop, '#note0'), theo: await text(laptop, '#note1') };
  console.log('while Mia sings G4:', during);
  assert.equal(during.mia, 'G4');
  assert.equal(during.theo, '–', 'only Mia’s line should move');
  await wait(2600);
  r.sing(1, b);
  await wait(300);
  r.sing(0, a);
  await wait(4300);
  await laptop.screenshot({ path: OUT + 'sing.png' });
  await mia.screenshot({ path: OUT + 'phone.png' });
  await mia.click('#mute');
  await laptop.waitForFunction(() => document.getElementById('status0').textContent === 'Muted');
  await wait(200);
  await mia.screenshot({ path: OUT + 'muted.png' });
  await mia.click('#mute');

  await laptop.click('#measure');
  await laptop.waitForFunction(() => document.getElementById('measure').textContent === 'Measure again', null, { timeout: 15000 });
  console.log('delay:', await text(laptop, '#late0'), '|', await text(laptop, '#late1'), '|', await text(laptop, '#delay-note'));
  await laptop.screenshot({ path: OUT + 'delay.png' });
  assert.match(await text(laptop, '#late0'), /Voice 0\.\d\d s late, line 0\.\d\d s/);
  await laptop.click('#copy');
  await laptop.waitForFunction(() => document.getElementById('copy').textContent === 'Copied');
  const copied = await laptop.evaluate(() => navigator.clipboard.readText());
  console.log(copied);
  assert.match(copied, /Mia \(.*\): voice \d+ ms, line \d+ ms, direct/);

  // Theo's phone reloads and comes back to the same place.
  await theo.reload();
  assert.equal(await theo.inputValue('#name'), 'Theo', 'remembers the name');
  await theo.click('#go');
  await laptop.waitForFunction(() => document.getElementById('status1').textContent === 'Mic is on', null, { timeout: 15000 });
  assert.equal(await theo.getAttribute('body', 'data-slot'), '1');
  // A third phone is turned away.
  const third = await r.open({}, { viewport: { width: 390, height: 844 } });
  await third.goto(r.link);
  await third.fill('#name', 'Sam');
  await third.click('#go');
  await third.waitForSelector('#problem:not([hidden])', { timeout: 15000 });
  assert.equal(await text(third, '#problem-title'), 'Two singers are already in');
  for (const [name, p] of Object.entries({ laptop, mia, theo, third })) assert.deepEqual(p.problems, [], `${name} has no errors`);
  console.log(r.base, 'joined through', laptop.service, 'and', mia.service, '- all good');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await r.close();
  process.exit();
}
