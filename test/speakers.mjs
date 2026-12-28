// node test/speakers.mjs plays | squeal | loud | after | delay
import assert from 'node:assert/strict';
import { PitchTracker, noteName } from '../js/pitch.js';
import { room, voice, wait, wav } from './room.mjs';

const which = process.argv[2];
const loud = (x) => 20 * Math.log10(Math.sqrt(x.reduce((s, v) => s + v * v, 0) / Math.max(1, x.length)) + 1e-6);
const start = async (r) => {
  const phone = await r.join(0, 'Mia');
  await r.laptop.waitForFunction(() => document.getElementById('seat-status0').textContent === 'Mic is on', null, { timeout: 15000 });
  await r.laptop.click('#start');
  await wait(1500);
  return phone;
};
const measured = async (r) => {
  await r.laptop.click('#measure');
  await r.laptop.waitForFunction(() => document.getElementById('measure').textContent === 'Measure again', null, { timeout: 15000 });
  await r.laptop.click('#copy');
  await wait(200);
  const text = await r.laptop.evaluate(() => navigator.clipboard.readText());
  return { voice: Number(text.match(/voice (\d+) ms/)?.[1]), line: Number(text.match(/line (\d+) ms/)?.[1]), text };
};
let r;
try {
  if (which === 'plays') {
    const n = Number(process.argv[3] ?? 0); // so several can run side by side
    r = await room({ port: 8111 + n * 10, tag: `plays${n}`, phones: 1, bleed: 15 });
    await start(r);
    const file = wav('held.wav', voice({ seconds: 5, midi: 67, vibrato: 0.2, gain: 0.25 }));
    r.sing(0, file);
    await wait(800);
    const off = loud(await r.hear(1));
    await r.laptop.click('#voices');
    await wait(500);
    const sound = await r.hear(1.5);
    const t = new PitchTracker(48000);
    const notes = {};
    for (let i = 0; i + 512 <= sound.length; i += 512) {
      const { midi } = t.push(sound.slice(i, i + 512));
      if (midi !== null) notes[noteName(midi)] = (notes[noteName(midi)] ?? 0) + 1;
    }
    console.log(`laptop shows ${await r.laptop.textContent('#note0')}, switch ${await r.laptop.getAttribute('#voices', 'aria-checked')}`);
    console.log(`voices off ${off.toFixed(0)} dB, on ${loud(sound).toFixed(0)} dB, notes heard from the laptop:`, notes);
    assert.ok(off < -80, 'silent when off');
    assert.ok(loud(sound) > -40, 'heard when on');
    assert.equal(Object.entries(notes).sort((a, b) => b[1] - a[1])[0][0], 'G4');
    assert.equal(await r.laptop.textContent('#voices-note'), 'Keep the phones away from the speakers', 'singing is not taken for a squeal');
  } else if (which === 'squeal') {
    r = await room({ port: 8112, tag: 'squeal', phones: 1, bleed: 100 });
    await start(r);
    await r.laptop.fill('#volume', '100');
    await r.laptop.click('#voices');
    await wait(200);
    r.sing(0, wav('blip.wav', voice({ seconds: 0.5, midi: 67, gain: 0.2 })));
    const levels = [];
    for (let i = 0; i < 20; i++) levels.push(Math.round(loud(await r.hear(1))));
    const volume = await r.laptop.inputValue('#volume');
    console.log('speaker level each second:', levels.join(' '), 'dB; volume now', volume);
    assert.ok(Math.max(...levels) > -20, 'it did squeal');
    assert.ok(Math.max(...levels.slice(-6)) < -60, "and it was stopped for good");
    assert.equal(await r.laptop.textContent("#voices-note").then((t) => t.length > 0), true);
  } else if (which === 'loud') {
    // A belter, right up to the limiter, with no feedback: it must not be turned down.
    r = await room({ port: 8115, tag: 'loud', phones: 1, bleed: 15 });
    await start(r);
    await r.laptop.fill('#volume', '100');
    await r.laptop.click('#voices');
    r.sing(0, wav('belt.wav', voice({ seconds: 8, midi: 64, vibrato: 0.3, gain: 0.7 })));
    await wait(500);
    const level = loud(await r.hear(7));
    const volume = await r.laptop.inputValue('#volume');
    console.log(`belting at ${level.toFixed(0)} dB, volume still ${volume}`);
    assert.equal(volume, '100');
  } else if (which === 'after') {
    // What happened on a real iPhone: sing close to the mic, then measure with the laptop much quieter than that.
    r = await room({ port: 8116, tag: 'after', phones: 1, bleed: 30 });
    await start(r);
    r.sing(0, wav('close.wav', voice({ seconds: 2, midi: 60, gain: 0.5 })));
    await wait(3500);
    const got = await measured(r);
    console.log(got.text.split('\n')[2]);
    assert.ok(got.voice > 0 && got.line > 0, 'both delays are measured');
  } else {
    const got = [];
    for (const airMs of [20, 140]) {
      r = await room({ port: 8113 + (airMs > 100), tag: `air${airMs}`, phones: 1, airMs });
      await start(r);
      got.push(await measured(r));
      await r.close();
    }
    r = null;
    console.log(got.map((g) => `voice ${g.voice} ms, line ${g.line} ms`).join(' -> '), '(sound held back 120 ms more)');
    assert.ok(Math.abs(got[1].voice - got[0].voice - 120) < 40);
  }
  console.log(which, 'ok');
} catch (e) {
  console.error(which, 'FAILED', e.message);
  process.exitCode = 1;
} finally {
  await r?.close();
  process.exit();
}
