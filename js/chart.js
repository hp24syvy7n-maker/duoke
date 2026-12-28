// The live pitch lines.
import { noteName } from './pitch.js';
import { BOTH } from './plan.js';
import { mod12, noteAt } from './score.js';

const SECONDS = 10; // how much singing fits across the screen
const HEAD = 0.88; // where "now" sits
const LEFT = 104;
const BRIDGE_MS = 80; // a shorter silence than this doesn't break the line
const BLIP_MS = 30; // anything shorter is a stray reading, not singing
const COLOURS = ['#8AE0C4', '#B794FF'];
const GUIDES = ['#3B7566', '#6A54A0', '#556274']; // each singer's notes, and shared ones
const ROOMY = ['#23423C', '#3A3158']; // easier notes
const GOLD = '#E0B95F';
const EDGE = 48;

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

  /**
   * `voices` is one list of { t, m } per singer, oldest first. `now` is the moment at the head.
   * With a `key`, the lines behind are that key's main notes. `rings` marks who has a power-up.
   */
  draw(voices, now, { key = null, rings = [] } = {}) {
    const { g, w, h } = this;
    if (!w || !h) return;
    const from = now - SECONDS * 1000;
    this.#frame(voices, from, now);
    const headX = LEFT + (w - LEFT - 48) * HEAD;
    const x = (t) => headX - ((now - t) / (SECONDS * 1000)) * (headX - LEFT);
    const y = (m) => h - 24 - ((m - this.low) / (this.high - this.low)) * (h - 48);

    g.clearRect(0, 0, w, h);
    this.#grid(y, key);
    this.#marker(headX);

    // The second voice first, so the first singer's line is never the hidden one twice over.
    for (const i of [1, 0]) this.#voice(voices[i] ?? [], COLOURS[i], from, now, x, y, rings[i]);
  }

  #marker(x) {
    const { g, h } = this;
    g.strokeStyle = '#7C8797';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(x, 6);
    g.lineTo(x, h - 6);
    g.stroke();
  }

  /**
   * One screenful of a song whose notes are known. The notes stay put and the marker moves.
   * `voices` are { t, m } in song time. `who(line)` says whose line it is, `step` moves the key,
   * and `easier(line)` gives the singer with easier notes, if any.
   */
  drawGuide(page, t, voices, { step = 0, who, easier, rings = [], label = null }) {
    const { g, w, h } = this;
    if (!w || !h) return;
    const notes = page.lines.flatMap((l) => l.notes.map((n) => ({ ...n, midi: n.midi + step, line: l })));
    if (this.page !== page || this.step !== step) {
      this.page = page;
      this.step = step;
      const all = notes.filter((n) => !n.free).map((n) => n.midi);
      const middle = (Math.min(...all) + Math.max(...all)) / 2;
      const half = Math.max(7, (Math.max(...all) - Math.min(...all)) / 2 + 2.5);
      this.low = middle - half;
      this.high = middle + half;
    }
    const span = Math.max(4, page.to - page.from);
    const x = (at) => EDGE + ((at - page.from) / span) * (w - 2 * EDGE);
    const y = (m) => h - 20 - ((m - this.low) / (this.high - this.low)) * (h - 40);
    g.clearRect(0, 0, w, h);
    g.lineCap = 'round';
    const bar = (n, thick, colour) => {
      const from = x(n.start) + thick / 2;
      g.strokeStyle = colour;
      g.lineWidth = thick;
      g.beginPath();
      g.moveTo(from, y(n.midi));
      g.lineTo(Math.max(from + 0.1, x(n.end) - thick / 2), y(n.midi));
      g.stroke();
    };
    const wide = Math.min(40, (2.6 / (this.high - this.low)) * (h - 40));
    for (const n of notes) if (!n.free && easier(n.line) !== null) bar(n, wide, ROOMY[easier(n.line)]);
    for (const n of notes) if (!n.free) bar(n, n.golden ? 14 : 10, GUIDES[who(n.line)]);
    if (label) {
      const first = notes.find((n) => n.line === label.line);
      g.font = '500 21px Geist, sans-serif';
      g.textBaseline = 'alphabetic';
      g.fillStyle = COLOURS[label.who];
      if (first) g.fillText(label.text, Math.min(x(first.start), w - EDGE - g.measureText(label.text).width), Math.max(20, y(Math.max(...label.line.notes.map((n) => n.midi))) - 26));
    }
    if (t >= page.from && t <= page.to) this.#marker(x(t));
    // Sing in whichever octave suits: the line is drawn next to the note it belongs to.
    for (const i of [1, 0]) {
      const placed = [];
      for (const p of voices[i] ?? []) {
        if (p.m === null || p.t < page.from || p.t > page.to) continue;
        const n = noteAt(notes, p.t, 0.4);
        if (n) placed.push({ t: p.t * 1000, m: n.midi + mod12(p.m - n.midi) });
      }
      this.#voice(placed, COLOURS[i], page.from * 1000, t * 1000, (ms) => x(ms / 1000), y, rings[i]);
    }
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

  #grid(y, key) {
    const { g, w } = this;
    const span = this.high - this.low;
    const main = key ? [0, key.minor ? 3 : 4, 7].map((d) => (key.root + d) % 12) : [0, 5, 9];
    const shown = span <= 22 ? main : span <= 34 ? [main[0], main[2]] : [main[0]];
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

  #voice(points, colour, from, now, x, y, ring = false) {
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
    if (!ring) return;
    g.strokeStyle = GOLD;
    g.lineWidth = 3;
    g.beginPath();
    g.arc(x(head.t), y(head.m), 17, 0, 7);
    g.stroke();
  }
}
