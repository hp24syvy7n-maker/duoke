// The phone: a microphone and nothing else. It works out the pitch itself, sends
// that and the voice to the laptop, and never plays a sound.
import { PitchTracker } from './pitch.js';
import { peerId, peerOptions, quickSound, tap } from './link.js';

const $ = (id) => document.getElementById(id);
const code = location.hash.slice(1).toUpperCase();
const RETRY_MS = 2000;

let stream = null;
let ctx = null;
let peer = null;
let data = null;
let call = null;
let muted = false;
let music = false; // a song is playing out of the laptop
let state = 'joining';
let slot = null;
let tracker = null;
let stopTap = null;
let retry = 0;

const store = {
  get(key) { try { return sessionStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { sessionStorage.setItem(key, value); } catch { /* private browsing */ } },
};
const token = store.get('duoke-token') ?? crypto.randomUUID();
store.set('duoke-token', token);

$('name').value = store.get('duoke-name') ?? '';
if (!code) problem('This page needs a laptop', 'Open Duoke on your laptop, then scan the code it shows.');

$('join').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('name').value.trim();
  if (!name) {
    $('name-help').textContent = 'Type a name first';
    $('name').focus();
    return;
  }
  store.set('duoke-name', name);
  $('go').disabled = true;
  try {
    await openMic();
  } catch (err) {
    $('go').disabled = false;
    if (!navigator.mediaDevices?.getUserMedia) problem('This browser can’t use the mic', 'Open the link in Safari on an iPhone, or Chrome on Android.', true);
    else if (err.name === 'NotAllowedError') problem('The mic is blocked', 'Allow the microphone for this page in your browser’s settings, then try again.', true);
    else if (err.name === 'NotFoundError') problem('No microphone found', 'Try another phone.', true);
    else problem('The mic didn’t start', 'Close any other app using the microphone, then try again.', true);
    return;
  }
  $('who').textContent = name;
  $('who').style.setProperty('--letters', name.length); // long names get smaller letters
  show('singing');
  setState('joining');
  connect(name);
  keepAwake();
});

$('mute').addEventListener('click', () => {
  muted = !muted;
  stream.getAudioTracks().forEach((t) => (t.enabled = !muted));
  send({ k: 'mute', on: muted });
  paint();
});
$('again').addEventListener('click', () => show('join'));

async function openMic() {
  stream = await navigator.mediaDevices.getUserMedia({
    // The usual phone-call clean-up bends pitch and adds delay, so it is all off.
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1, latency: 0 },
  });
  await listen();
  stream.getAudioTracks()[0].addEventListener('ended', () => {
    stopEverything();
    problem('The mic stopped', 'Another app may have taken it. Turn it back on to carry on singing.', true);
  });
}

async function listen() {
  stopTap?.();
  await ctx?.close().catch(() => {});
  ctx = new AudioContext({ latencyHint: 'interactive' });
  await ctx.resume();
  tracker = new PitchTracker(ctx.sampleRate);
  tracker.music = music;
  const rings = [$('ring1'), $('ring2')];
  const offsets = [];
  let shown = 0;
  stopTap = await tap(ctx, ctx.createMediaStreamSource(stream), ({ end, samples }) => {
    const now = performance.now();
    // Messages can arrive late but never early, so the smallest gap is the true one.
    offsets.push(now - (end / ctx.sampleRate) * 1000);
    if (offsets.length > 400) offsets.shift();
    const { midi, level } = tracker.push(samples);
    const t = (end / ctx.sampleRate - tracker.lookback) * 1000 + Math.min(...offsets);
    if (!muted) send({ k: 'p', t: Math.round(t * 10) / 10, m: midi === null ? null : Math.round(midi * 100) / 100, l: Math.round(level) });
    if (now - shown > 60 && !muted) {
      shown = now;
      const loud = Math.max(0, Math.min(1, (level + 60) / 45));
      rings[0].style.opacity = 0.15 + 0.55 * loud;
      rings[1].style.opacity = 0.05 + 0.4 * Math.max(0, loud - 0.3);
    }
  });
}

function connect(name) {
  hangUp();
  const mine = (peer = new Peer(peerOptions));
  const once = () => {
    if (mine !== peer) return; // an older try, already replaced
    hangUp();
    setState(retry++ > 5 ? 'notfound' : slot === null ? 'joining' : 'lost');
    clearTimeout(connect.timer);
    connect.timer = setTimeout(() => connect(name), RETRY_MS);
  };
  // The introductions service is only needed for joining, so carry on without it.
  const singing = () => state === 'on' && data?.open;
  peer.on('error', () => singing() || once());
  peer.on('disconnected', () => setTimeout(() => mine === peer && singing() && peer.reconnect(), 3000));
  peer.on('open', () => {
    if (data) return;
    data = peer.connect(peerId(code), { serialization: 'json', reliable: false });
    const giveUp = setTimeout(once, 12000);
    data.on('open', () => {
      clearTimeout(giveUp);
      send({ k: 'hello', token, name, device: device() });
    });
    data.on('data', (m) => onMessage(m));
    data.on('close', once);
  });
}

function hangUp() {
  const old = peer;
  peer = null;
  data = null;
  call = null;
  old?.destroy();
}

function onMessage(m) {
  if (m?.k === 'ping') send({ k: 'pong', id: m.id, t: performance.now() });
  else if (m?.k === 'beeps') {
    if (tracker) tracker.everything = Boolean(m.on);
  } else if (m?.k === 'music') {
    music = Boolean(m.on);
    if (tracker) tracker.music = music;
  } else if (m?.k === 'slot') {
    slot = m.slot === 1 ? 1 : 0;
    retry = 0;
    document.body.dataset.slot = slot;
    sendVoice();
    send({ k: 'mute', on: muted });
    setState('on');
  } else if (m?.k === 'full') {
    stopEverything();
    problem('Two singers are already in', 'One of them needs to close Duoke on their phone first.', true);
  }
}

function sendVoice() {
  const from = peer;
  const mine = (call = peer.call(peerId(code), stream, { metadata: { token }, sdpTransform: quickSound }));
  mine.on('close', () => setTimeout(() => from === peer && call === mine && data?.open && sendVoice(), 1000));
}

function send(m) {
  if (data?.open) data.send(m);
}

function stopEverything() {
  clearTimeout(connect.timer);
  hangUp();
  stopTap?.();
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  slot = null;
  $('go').disabled = false;
}

function setState(s) {
  state = s;
  paint();
}

function paint() {
  const on = state === 'on' && !muted;
  document.body.classList.toggle('live', on);
  document.body.classList.toggle('muted', muted);
  $('status').textContent =
    state === 'lost' ? 'Lost the laptop, reconnecting'
    : state === 'joining' ? 'Joining the laptop'
    : state === 'notfound' ? 'Can’t reach the laptop. Check that Duoke is open on it and you’re both on the same Wi-Fi.'
    : muted ? 'Muted' : 'Your mic is on';
  $('mute').textContent = muted ? 'Unmute' : 'Mute';
  $('mic').setAttribute('aria-label', on ? 'Microphone on' : 'Microphone off');
}

function show(id) {
  for (const s of document.querySelectorAll('main > *')) s.hidden = s.id !== id;
}

function problem(title, text, canRetry = false) {
  $('problem-title').textContent = title;
  $('problem-text').textContent = text;
  $('again').hidden = !canRetry;
  show('problem');
}

// A phone that goes to sleep stops listening.
let lock = null;
async function keepAwake() {
  try { lock = await navigator.wakeLock?.request('screen'); } catch { lock = null; }
}
document.addEventListener('visibilitychange', async () => {
  if (!stream || slot === null) return;
  const away = document.visibilityState === 'hidden';
  send({ k: 'away', on: away });
  if (away) return;
  keepAwake();
  if (ctx?.state !== 'running') await listen();
});

function device() {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/.test(ua) ? `iPhone ${ua.match(/OS (\d+)/)?.[1] ?? ''}` : /Android/.test(ua) ? `Android ${ua.match(/Android (\d+)/)?.[1] ?? ''}` : 'Computer';
  const browser = ua.match(/(CriOS|FxiOS|EdgA?|SamsungBrowser|Firefox|Chrome)\/(\d+)/) ?? ua.match(/(Version)\/(\d+)/);
  const names = { CriOS: 'Chrome', FxiOS: 'Firefox', Version: 'Safari', EdgA: 'Edge', Edg: 'Edge', SamsungBrowser: 'Samsung' };
  return `${os.trim()}, ${browser ? `${names[browser[1]] ?? browser[1]} ${browser[2]}` : 'unknown browser'}`;
}
