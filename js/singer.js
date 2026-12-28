// One singer, as the laptop knows them: their phone, their voice and their pitch.
import { median } from './delay.js';

const KEEP_MS = 15000;

export class Singer {
  constructor(slot) {
    this.slot = slot;
    this.clear();
  }

  clear() {
    this.token = null;
    this.name = '';
    this.device = '';
    this.data = null;
    this.lastWord = 0;
    this.call = null;
    this.stream = null;
    this.muted = false;
    this.away = false;
    this.level = -100;
    this.points = []; // { t, m }: when it was sung, on the laptop's clock, and the note
    this.arrivals = null; // filled only while measuring the delay
    this.voiceMs = null;
    this.lineMs = null;
    this.micMs = null;
    this.path = null;
    this.pings = [];
    this.behind = [];
  }

  get connected() {
    return Boolean(this.data?.open);
  }

  /** Connected, and heard from in the last few seconds. */
  get here() {
    return this.connected && performance.now() - this.lastWord < 4500;
  }

  get status() {
    if (!this.token) return 'Waiting to scan';
    if (this.away && this.connected) return 'Phone is locked or in another app';
    if (!this.here) return 'Lost the phone, waiting for it';
    if (this.muted) return 'Muted';
    return 'Mic is on';
  }

  /** The note being sung right now, or null. */
  get note() {
    const last = this.points.at(-1);
    return this.here && !this.muted && last && performance.now() - last.t < 500 ? last.m : null;
  }

  // The phone and the laptop have different clocks. The quickest round trip gives
  // the best guess at the difference.
  ping() {
    this.pingId = (this.pingId ?? 0) + 1;
    this.pingAt = performance.now();
    this.send({ k: 'ping', id: this.pingId });
  }

  pong(m) {
    if (m.id !== this.pingId || !Number.isFinite(m.t)) return;
    const now = performance.now();
    this.pings.push({ trip: now - this.pingAt, offset: m.t - (this.pingAt + now) / 2 });
    if (this.pings.length > 20) this.pings.shift();
  }

  get clock() {
    if (!this.pings.length) return null;
    return this.pings.reduce((a, b) => (b.trip < a.trip ? b : a));
  }

  heard({ t, m, l }) {
    const now = performance.now();
    const note = Number.isFinite(m) && m > 20 && m < 110 ? m : null;
    this.level = Number.isFinite(l) ? l : -100;
    const clock = this.clock;
    if (this.arrivals) { // beeps, not singing
      this.arrivals.push({ at: now, m: note, sung: clock && Number.isFinite(t) ? t - clock.offset : null });
      return;
    }
    if (!clock || !Number.isFinite(t)) return;
    const sung = t - clock.offset;
    if (sung < now - 3000 || sung > now + 200) return;
    this.behind.push(now - sung);
    if (this.behind.length > 200) this.behind.shift();
    const p = { t: sung, m: note };
    this.onNote?.(this.slot, p);
    // Pieces can overtake each other on Wi-Fi, so slot each into its place.
    let i = this.points.length;
    while (i > 0 && this.points[i - 1].t > sung) i--;
    this.points.splice(i, 0, p);
    while (this.points.length && this.points[0].t < now - KEEP_MS) this.points.shift();
  }

  /** How late pitch readings usually arrive. */
  get lateness() {
    if (!this.behind.length) return 0;
    const s = [...this.behind].sort((a, b) => a - b);
    return s[Math.floor(s.length * 0.95)];
  }

  send(m) {
    if (this.connected) this.data.send(m);
  }

  /** Works out the pitch line's delay from when each test note was played. */
  timeLine(notesPlayedAt, midi) {
    const lags = [];
    const late = [];
    for (const at of notesPlayedAt) {
      const hit = this.arrivals?.find((a) => a.at > at && a.at < at + 700 && a.m !== null && Math.abs(a.m - midi) < 0.7);
      if (hit) lags.push(hit.at - at);
      if (hit?.sung) late.push(hit.sung - at);
    }
    // The microphone's own delay, which scoring allows for.
    if (late.length >= 3) this.micMs = Math.max(0, Math.min(200, Math.round(median(late))));
    this.lineMs = lags.length >= 3 ? Math.round(median(lags)) : null;
  }

  async readPath() {
    const pc = this.call?.peerConnection;
    if (!pc || pc.connectionState !== 'connected') return;
    const all = new Map();
    (await pc.getStats()).forEach((s) => all.set(s.id, s));
    const list = [...all.values()];
    const chosen = list.find((s) => s.type === 'transport' && s.selectedCandidatePairId)?.selectedCandidatePairId;
    const pair = all.get(chosen) ?? list.find((s) => s.type === 'candidate-pair' && (s.selected || (s.nominated && s.state === 'succeeded')));
    if (!pair) return;
    const relayed = [pair.localCandidateId, pair.remoteCandidateId].some((id) => all.get(id)?.candidateType === 'relay');
    this.path = { relayed, tripMs: Math.round((pair.currentRoundTripTime ?? 0) * 1000) };
  }
}
