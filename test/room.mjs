// A pretend living room: a laptop and two phones, each a real browser, with
// virtual speakers and microphones between them (needs PulseAudio).
// What the laptop plays reaches both phones, after a delay we choose.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { voice, VOWELS } from './unit/voice.mjs';
import { serve } from './serve.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
export const OUT = new URL('./out/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const pactl = (...a) => execFileSync('pactl', a, { encoding: 'utf8' }).trim();
const soundServer = `unix:${pactl('info').match(/Server String: (?:unix:)?(.*)/)[1]}`;
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function wav(name, samples, sampleRate = 48000) {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sampleRate, 24); b.writeUInt32LE(sampleRate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(v * 32767))), 44 + i * 2));
  writeFileSync(OUT + name, b);
  return OUT + name;
}

export async function room({ port, tag = 'a', airMs = 20, phones = 2, realService = false, site = null, bleed = 100 }) {
  const loaded = [];
  const load = (...a) => { const id = pactl('load-module', ...a); loaded.push(id); return id; };
  load('module-null-sink', `sink_name=speaker_${tag}`, 'rate=48000');
  const mics = [];
  for (let i = 0; i < phones; i++) {
    const mic = `mic${i}_${tag}`;
    mics.push(mic);
    load('module-null-sink', `sink_name=${mic}`, 'rate=48000');
    // Chrome skips "monitor" microphones, so dress it up as an ordinary one.
    load('module-remap-source', `master=${mic}.monitor`, `source_name=phone_${mic}`, `source_properties=device.description=phone_${mic}`);
    if (bleed) load('module-loopback', `source=speaker_${tag}.monitor`, `sink=${mic}`, `latency_msec=${airMs}`, `sink_input_properties=media.name=air_${mic}`);
  }
  // How loudly the phones hear the laptop, as a percentage of the volume slider.
  for (const entry of pactl('list', 'sink-inputs').split('Sink Input #').slice(1)) {
    const mic = entry.match(/media\.name = "air_(\S+)"/)?.[1];
    if (mics.includes(mic)) pactl('set-sink-input-volume', String(parseInt(entry, 10)), `${bleed}%`);
  }
  const server = site ? null : await serve(port);
  const base = site ?? `http://localhost:${port}/`;
  const browsers = [];
  const singing = [];
  const open = async (env, options) => {
    const browser = await chromium.launch({
      channel: 'chromium',
      proxy: (realService || site) && process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost' } : undefined,
      env: { ...process.env, PULSE_SERVER: soundServer, ...env },
      ignoreDefaultArgs: ['--mute-audio'],
      args: ['--use-fake-ui-for-media-stream', '--no-sandbox', '--audio-buffer-size=256'],
    });
    browsers.push(browser);
    const page = await (await browser.newContext({ deviceScaleFactor: Number(process.env.SCALE ?? 1), permissions: ['clipboard-read', 'clipboard-write'], ...options })).newPage();
    if (realService) {
      // Join the way the live site does, through PeerJS's public service.
      await page.route('**/js/link.js', async (route) => {
        const res = await route.fetch();
        await route.fulfill({ response: res, body: (await res.text()).replace(/^const local = .*$/m, 'const local = false;') });
      });
    }
    page.on('websocket', (w) => (page.service = new URL(w.url()).host));
    page.problems = [];
    page.on('pageerror', (e) => page.problems.push(String(e)));
    page.on('console', (m) => m.type() === 'error' && page.problems.push(m.text()));
    return page;
  };
  const laptop = await open({ PULSE_SINK: `speaker_${tag}` }, { viewport: { width: Number(process.env.WIDE ?? 1280), height: Number(process.env.HIGH ?? 800) } });
  await laptop.goto(base);
  await laptop.waitForFunction(() => document.getElementById('qr-link').href.includes('#'), null, { timeout: 20000 });
  const link = await laptop.getAttribute('#qr-link', 'href');
  const join = async (i, name) => {
    const phone = await open({ PULSE_SOURCE: `phone_${mics[i]}` }, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await phone.goto(link);
    await phone.fill('#name', name);
    await phone.click('#go');
    return phone;
  };
  return {
    laptop, link, join, open, base,
    sing: (i, file) => singing.push(spawn('paplay', [`--device=${mics[i]}`, file], { stdio: 'ignore' })),
    /** Plays a file out of the laptop, as a video would. */
    fromLaptop: (file) => singing.push(spawn('paplay', [`--device=speaker_${tag}`, file], { stdio: 'ignore' })),
    /** Records what comes out of the laptop, or what phone `i` hears. */
    async hear(seconds, i = null) {
      const rec = spawn('parec', ['-d', `${i === null ? `speaker_${tag}` : mics[i]}.monitor`, '--format=float32le', '--rate=48000', '--channels=1', '--latency-msec=20']);
      const parts = [];
      rec.stdout.on('data', (d) => parts.push(d));
      await wait(seconds * 1000);
      rec.kill();
      const b = Buffer.concat(parts);
      return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3)));
    },
    async close() {
      singing.forEach((p) => p.kill()); // or PulseAudio moves them into another test's room
      await Promise.all(browsers.map((b) => b.close()));
      server?.closeAllConnections();
      server?.close();
      for (const id of loaded.reverse()) pactl('unload-module', id);
    },
  };
}
export { voice, VOWELS };

/** A simple band: a chord every two seconds, played twice a second, and a drum. */
export function band({ sampleRate = 48000, seconds, chords }) {
  return Float32Array.from({ length: seconds * sampleRate }, (_, i) => {
    const t = i / sampleRate;
    const chord = chords[Math.floor(t / 2) % chords.length];
    const beat = t % 0.5;
    let x = beat < 0.05 ? 0.12 * (Math.random() * 2 - 1) * (1 - beat / 0.05) : 0;
    [...chord, chord[0] - 12].forEach((m, k) => {
      for (const h of [1, 2, 3]) x += (0.09 / h) * Math.exp(-beat * 2.5) * Math.sin(2 * Math.PI * h * 440 * 2 ** ((m - 69) / 12) * t + k);
    });
    return x;
  });
}
