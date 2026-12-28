// The live pitch lines.
import { noteName } from './pitch.js';

const SECONDS = 10; // how much singing fits across the screen
const HEAD = 0.88; // where "now" sits
const LEFT = 104;
const BRIDGE_MS = 80; // a shorter silence than this doesn't break the line
const BLIP_MS = 30; // anything shorter is a stray reading, not singing
const COLOURS = ['#8AE0C4', '#B794FF'];

export class Chart {
  constructor(canvas) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.low = 52;
    this.high = 73;
    new ResizeObserver(() => this.#fit()).observe(canvas);
    this.#fit();
  }

  #fit() {
    const ratio = window.devicePixelRatio || 1;
    this.w = this.canvas.clientWidth;
    this.h = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.w * ratio);
    this.canvas.height = Math.round(this.h * ratio);
    this.g.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  /** `voices` is one list of { t, m } per singer, oldest first. `now` is the moment at the head. */
  draw(voices, now) {
    const { g, w, h } = this;
    if (!w || !h) return;
    const from = now - SECONDS * 1000;
    this.#frame(voices, from, now);
    const headX = LEFT + (w - LEFT - 48) * HEAD;
    const x = (t) => headX - ((now - t) / (SECONDS * 1000)) * (headX - LEFT);
    const y = (m) => h - 24 - ((m - this.low) / (this.high - this.low)) * (h - 48);

    g.clearRect(0, 0, w, h);
    this.#grid(y);
    g.strokeStyle = '#7C8797';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(headX, 6);
    g.lineTo(headX, h - 6);
    g.stroke();

    // The second voice first, so the first singer's line is never the hidden one twice over.
    for (const i of [1, 0]) this.#voice(voices[i] ?? [], COLOURS[i], from, now, x, y);
  }

  #frame(voices, from, now) {
    let low = Infinity;
    let high = -Infinity;
    for (const list of voices) {
      for (const p of list ?? []) {
        if (p.m === null || p.t < from || p.t > now) continue;
        low = Math.min(low, p.m);
        high = Math.max(high, p.m);
      }
    }
    if (low > high) return;
    low -= 3;
    high += 3;
    const spare = 18 - (high - low);
    if (spare > 0) {
      // Keep the current view if the singing already fits in it.
      if (low >= this.low && high <= this.high && this.high - this.low <= 24) return;
      low -= spare / 2;
      high += spare / 2;
    }
    this.low += (low - this.low) * 0.06;
    this.high += (high - this.high) * 0.06;
  }

  #grid(y) {
    const { g, w } = this;
    const span = this.high - this.low;
    const shown = span <= 22 ? [0, 5, 9] : span <= 34 ? [0, 7] : [0];
    g.font = '400 19px Geist, sans-serif';
    g.textBaseline = 'middle';
    g.lineWidth = 1.5;
    for (let m = Math.ceil(this.low); m <= this.high; m++) {
      if (!shown.includes(((m % 12) + 12) % 12)) continue;
      const at = y(m);
      if (at < 12 || at > this.h - 12) continue;
      g.strokeStyle = '#2F3744';
      g.beginPath();
      g.moveTo(LEFT, at);
      g.lineTo(w - 48, at);
      g.stroke();
      g.fillStyle = '#9BA4B2';
      g.fillText(noteName(m), 48, at);
    }
  }

  #voice(points, colour, from, now, x, y) {
    const { g } = this;
    g.strokeStyle = colour;
    g.lineWidth = 4.5;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const breaks = (a, b) => !a || b.t - a.t > BRIDGE_MS || Math.abs(b.m - a.m) > 7;
    const sung = points.filter((p) => p.t >= from && p.m !== null);
    let last = null;
    let head = null;
    g.beginPath();
    for (let i = 0; i < sung.length; i++) {
      const p = sung[i];
      if (p.t > now) {
        // The dot sits exactly at "now", between the readings either side.
        if (!breaks(last, p)) {
          const share = (now - last.t) / (p.t - last.t);
          head = { t: now, m: last.m + (p.m - last.m) * share };
        }
        break;
      }
      if (breaks(last, p)) {
        let end = i;
        while (end + 1 < sung.length && !breaks(sung[end], sung[end + 1])) end++;
        if (sung[end].t - p.t < BLIP_MS) {
          i = end;
          continue;
        }
        if (last) g.lineTo(x(last.t), y(last.m));
        g.moveTo(x(p.t), y(p.m));
      } else g.quadraticCurveTo(x(last.t), y(last.m), (x(last.t) + x(p.t)) / 2, (y(last.m) + y(p.m)) / 2);
      last = p;
    }
    if (last) g.lineTo(x((head ?? last).t), y((head ?? last).m));
    g.stroke();
    head ??= last && now - last.t < BRIDGE_MS ? last : null;
    if (!head) return;
    g.fillStyle = colour;
    g.globalAlpha = 0.2;
    g.beginPath();
    g.arc(x(head.t), y(head.m), 17, 0, 7);
    g.fill();
    g.globalAlpha = 1;
    g.beginPath();
    g.arc(x(head.t), y(head.m), 8, 0, 7);
    g.fill();
  }
}
