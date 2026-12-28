// The laptop: shows the code, hears both phones, draws the pitch lines and plays the sound.
import { Chart } from './chart.js';
import { Listener, NOTE_MIDI, probe } from './delay.js';
import { newCode, peerId, peerOptions, quickSound, tap } from './link.js';
import { noteName } from './pitch.js';
import { Singer } from './singer.js';
import { Speakers } from './speakers.js';

const $ = (id) => document.getElementById(id);
const singers = [new Singer(0), new Singer(1)];
const BEEPS = 6;

let peer = null;
let ctx = null;
let speakers = null;
let chart = null;
let measuring = false;
let squealUntil = 0;
let triedSpeakers = false;

/* ---------- joining ---------- */

const saved = {
  get code() { try { return sessionStorage.getItem('duoke-code'); } catch { return null; } },
  set code(v) { try { sessionStorage.setItem('duoke-code', v); } catch { /* private browsing */ } },
};
let code = saved.code ?? newCode();
let tries = 0;
openRoom();

function openRoom() {
  peer?.destroy();
  const mine = (peer = new Peer(peerId(code), peerOptions));
  peer.on('open', () => {
    saved.code = code;
    tries = 0;
    showCode();
    $('join-trouble').hidden = true;
  });
  peer.on('connection', meet);
  peer.on('call', (call) => {
    const singer = singers.find((s) => s.token && s.token === call.metadata?.token);
    if (!singer) return call.close();
    singer.call = call;
    call.answer(undefined, { sdpTransform: quickSound });
    call.on('stream', (stream) => {
      if (singer.call !== call || singer.stream === stream) return;
      singer.stream = stream;
      plugIn(singer);
    });
  });
  // The introductions service is only needed for joining, so losing it mid-song is fine.
  peer.on('disconnected', () => setTimeout(() => mine === peer && !peer.destroyed && peer.reconnect(), 3000));
  peer.on('error', (err) => {
    if (mine !== peer || err.type === 'peer-unavailable') return;
    // After a page refresh, the old code can take a moment to come free.
    if (err.type === 'unavailable-id' && ++tries > 3) {
      code = newCode();
      tries = 0;
    }
    if (err.type !== 'unavailable-id') $('join-trouble').hidden = false;
    if (peer.destroyed || !peer.open) setTimeout(() => mine === peer && openRoom(), 2500);
  });
}

function showCode() {
  const link = new URL('mic.html', location.href);
  link.search = '';
  link.hash = code;
  const qr = qrcode(0, 'M');
  qr.addData(link.href);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  const svg = $('qr');
  svg.setAttribute('viewBox', `0 0 ${n} ${n}`);
  svg.firstElementChild.setAttribute('d', d);
  $('qr-link').href = link.href;
}

function meet(data) {
  let singer = null;
  data.on('data', (m) => {
    if (m?.k === 'hello') {
      singer = seat(m, data);
      if (!singer) {
        data.send({ k: 'full' });
        setTimeout(() => data.close(), 1000);
      }
      return paint();
    }
    if (!singer || singer.data !== data) return;
    singer.lastWord = performance.now();
    if (m?.k === 'p') singer.heard(m);
    else if (m?.k === 'pong') singer.pong(m);
    else if (m?.k === 'mute') { singer.muted = Boolean(m.on); paint(); }
    else if (m?.k === 'away') { singer.away = Boolean(m.on); paint(); }
  });
  data.on('close', () => {
    if (singer?.data === data) paint();
  });
}

function seat({ token, name, device }, data) {
  if (typeof token !== 'string') return null;
  const singer =
    singers.find((s) => s.token === token) ?? // the same phone, back again
    singers.find((s) => !s.token) ??
    singers.find((s) => !s.connected);
  if (!singer) return null;
  if (singer.token !== token) {
    unplug(singer);
    singer.clear();
  }
  const old = singer.data;
  singer.token = token;
  singer.name = String(name ?? '').trim().slice(0, 14) || `Singer ${singer.slot + 1}`;
  singer.device = String(device ?? '').slice(0, 60);
  singer.data = data;
  singer.lastWord = performance.now();
  singer.away = false;
  singer.pings = [];
  if (old && old !== data) old.close();
  singer.send({ k: 'slot', slot: singer.slot });
  for (let i = 0; i < 5; i++) setTimeout(() => singer.data === data && singer.ping(), i * 150);
  return singer;
}

setInterval(() => singers.forEach((s) => s.connected && s.ping()), 2000);
setInterval(() => paint(), 1000);
setInterval(() => singers.forEach((s) => s.here && s.readPath().catch(() => {})), 3000);

/* ---------- sound ---------- */

$('start').addEventListener('click', async () => {
  ctx ??= new AudioContext({ latencyHint: 'interactive' });
  await ctx.resume();
  speakers ??= new Speakers(ctx, () => {
    squealUntil = performance.now() + 6000;
    $('volume').value = Math.round(speakers.volume * 100);
    paint();
  });
  for (const s of singers) if (s.stream) plugIn(s);
  $('joining').hidden = true;
  $('testing').hidden = false;
  chart ??= new Chart($('chart'));
  paint();
  requestAnimationFrame(frame);
});

function plugIn(singer) {
  if (!ctx) return;
  unplug(singer);
  for (const r of singer.call.peerConnection.getReceivers()) {
    // Ask the browser not to hold sound back for smoothness.
    if ('jitterBufferTarget' in r) r.jitterBufferTarget = 0;
    if ('playoutDelayHint' in r) r.playoutDelayHint = 0;
  }
  // Chrome only lets a voice through once a (silent) player is attached to it.
  singer.player = new Audio();
  singer.player.muted = true;
  singer.player.srcObject = singer.stream;
  singer.player.play().catch(() => {});
  singer.source = ctx.createMediaStreamSource(singer.stream);
  singer.source.connect(speakers.input);
}

function unplug(singer) {
  singer.source?.disconnect();
  singer.source = null;
  if (singer.player) singer.player.srcObject = null;
  singer.player = null;
}

$('voices').addEventListener('click', () => {
  speakers.set({ on: !speakers.on });
  triedSpeakers ||= speakers.on;
  paint();
});
$('volume').addEventListener('input', () => speakers.set({ volume: $('volume').value / 100 }));

/* ---------- delay ---------- */

$('measure').addEventListener('click', async () => {
  if (measuring) return;
  const here = singers.filter((s) => s.here && s.source && !s.muted);
  if (!here.length) {
    $('delay-note').textContent = 'Join and unmute a phone first';
    return;
  }
  measuring = true;
  const wasOn = speakers.on;
  speakers.set({ on: false });
  for (const s of here) {
    s.voiceMs = s.lineMs = null;
    s.send({ k: 'beeps', on: true });
  }
  paint();
  try {
    await measure(here);
  } finally {
    measuring = false;
    for (const s of here) s.send({ k: 'beeps', on: false });
    speakers.set({ on: wasOn });
    paint();
  }
});

async function measure(here) {
  const sound = probe(ctx.sampleRate);
  const buffer = ctx.createBuffer(1, sound.length, ctx.sampleRate);
  buffer.copyToChannel(sound, 0);
  const start = ctx.currentTime + 0.5;
  // Uneven gaps, so an echo of one beep is never mistaken for the next.
  const times = Array.from({ length: BEEPS }, (_, i) => start + i * 0.95 + (i % 3) * 0.07);
  const ears = [];
  for (const s of here) {
    s.arrivals = [];
    const ear = new Listener(ctx.sampleRate, BEEPS * 0.95 + 2);
    ears.push({ s, ear, stop: await tap(ctx, s.source, (piece) => ear.add(piece)) });
  }
  for (const at of times) {
    const node = new AudioBufferSourceNode(ctx, { buffer });
    node.connect(ctx.destination);
    node.start(at);
  }
  await new Promise((done) => setTimeout(done, (times.at(-1) - ctx.currentTime + 1) * 1000));
  const notes = times.map((at) => whenHeard(at + probe.noteAfter));
  for (const { s, ear, stop } of ears) {
    stop();
    s.voiceMs = ear.result(times.map((at) => Math.round(at * ctx.sampleRate)))?.ms ?? null;
    s.timeLine(notes, NOTE_MIDI);
    s.arrivals = null;
    s.measured = true;
    if (s.voiceMs !== null) speakers.tripMs = Math.max(s.voiceMs, 60);
  }
}

/** The moment, on the page's clock, that sound set for `at` leaves the speakers. */
function whenHeard(at) {
  const stamp = ctx.getOutputTimestamp?.();
  if (stamp?.performanceTime > 0) return stamp.performanceTime + (at - stamp.contextTime) * 1000;
  return performance.now() + (at - ctx.currentTime + (ctx.outputLatency || ctx.baseLatency || 0)) * 1000;
}

function delayNote() {
  if (measuring) return 'Keep quiet while it beeps';
  const done = singers.filter((s) => s.here && s.measured);
  if (!done.length) return 'Plays six beeps for the phones to hear';
  const heard = done.filter((s) => s.voiceMs !== null);
  if (heard.length < done.length) {
    const who = done.filter((s) => s.voiceMs === null).map((s) => s.name).join(' and ');
    return `${who} didn’t hear the beeps. Turn the laptop up and try again.`;
  }
  const worst = Math.max(...heard.map((s) => s.voiceMs));
  if (worst <= 30) return 'Quick enough to sing along with';
  if (worst <= 70) return 'You may just notice it';
  return 'Your voices would come out as an echo';
}

/* ---------- results ---------- */

$('copy').addEventListener('click', async () => {
  const text = results();
  try {
    await navigator.clipboard.writeText(text);
    $('copy').textContent = 'Copied';
    setTimeout(() => ($('copy').textContent = 'Copy results'), 2000);
  } catch {
    $('results-text').value = text;
    $('results-text').hidden = false;
    $('results-text').select();
  }
});

function results() {
  const lines = ['Duoke sound test', `Laptop: ${laptop()}, sound out ${Math.round((ctx.outputLatency || ctx.baseLatency || 0) * 1000)} ms`];
  for (const s of singers) {
    if (!s.token) continue;
    const ms = (v) => (v === null ? 'not measured' : `${v} ms`);
    lines.push(`${s.name} (${s.device}): voice ${ms(s.voiceMs)}, line ${ms(s.lineMs)}, ${s.path ? `${s.path.relayed ? 'relayed' : 'direct'}, network ${s.path.tripMs} ms there and back` : 'connection unknown'}`);
  }
  lines.push(`Voices through speakers: ${triedSpeakers ? 'tried' : 'not tried'}, squeals ${speakers.squeals}`);
  return lines.join('\n');
}

function laptop() {
  const ua = navigator.userAgent;
  const os = /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'Chromebook' : 'Linux';
  const m = ua.match(/(Edg|OPR|Firefox)\/(\d+)/) ?? ua.match(/(Chrome)\/(\d+)/) ?? ua.match(/(Version)\/(\d+)/);
  return `${os}, ${m ? `${{ Edg: 'Edge', OPR: 'Opera', Version: 'Safari' }[m[1]] ?? m[1]} ${m[2]}` : 'unknown browser'}`;
}

/* ---------- drawing ---------- */

function frame() {
  if ($('testing').hidden) return;
  requestAnimationFrame(frame);
  const late = Math.min(400, Math.max(40, ...singers.map((s) => (s.here ? s.lateness : 0))));
  frame.late = (frame.late ?? late) + (late - (frame.late ?? late)) * 0.03;
  chart.draw(singers.map((s) => s.points), performance.now() - frame.late);
  singers.forEach((s, i) => {
    const note = s.note;
    if (note !== null) {
      s.shown = noteName(note);
      s.shownAt = performance.now();
    } else if (performance.now() - (s.shownAt ?? 0) > 900) s.shown = '–';
    set($(`note${i}`), s.shown);
    $(`note${i}`).classList.toggle('quiet', note === null);
  });
  if (squealUntil && performance.now() > squealUntil) {
    squealUntil = 0;
    paint();
  }
}

function set(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

const seconds = (ms) => `${(ms / 1000).toFixed(2)} s`;

function paint() {
  singers.forEach((s, i) => {
    const seatEl = $(`seat${i}`);
    seatEl.classList.toggle('on', s.here && !s.muted && !s.away);
    seatEl.classList.toggle('known', Boolean(s.token));
    set($(`seat-name${i}`), s.name || (i ? 'Second singer' : 'First singer'));
    set($(`seat-status${i}`), s.status);
    set($(`name${i}`), s.name || (i ? 'Second singer' : 'First singer'));
    set($(`status${i}`), s.status);
    set($(`late${i}`), s.voiceMs === null ? '' : `Voice ${seconds(s.voiceMs)} late${s.lineMs === null ? '' : `, line ${seconds(s.lineMs)}`}`);
  });
  $('start').disabled = !singers.some((s) => s.here);
  $('measure').disabled = measuring;
  set($('measure'), measuring ? 'Listening' : singers.some((s) => s.measured) ? 'Measure again' : 'Measure the delay');
  set($('delay-note'), delayNote());
  if (speakers) {
    $('voices').setAttribute('aria-checked', String(speakers.on));
    set($('voices-note'), squealUntil ? 'Turned down to stop a squeal' : 'Keep the phones away from the speakers');
  }
}
paint();
