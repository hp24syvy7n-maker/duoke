// Finds how low and high each person sings: slide down, slide up, done.
import { $, setText } from './dom.js';
import { shared } from './fit.js';
import { nameOf } from './live.js';
import { noteName } from './pitch.js';
import { show } from './screens.js';
import { voices } from './store.js';

const LOW = 36;
const HIGH = 84;
const STEADY_MS = 280; // held this long, it's a note and not a stray reading
const LEAST = 5; // semitones: anything less, and they haven't really slid yet
const COLOURS = ['#8AE0C4', '#B794FF'];

/** The lowest and highest notes held steady in `points` since `from`: { low, high } or null. */
export function held(points, from) {
  let low = null;
  let high = null;
  const sung = points.filter((p) => p.t >= from);
  let a = 0;
  for (let b = 0; b < sung.length; b++) {
    if (sung[b].m === null || (b && sung[b].t - sung[b - 1].t > 60)) { a = b + (sung[b].m === null ? 1 : 0); continue; }
    while (sung[b].t - sung[a].t > STEADY_MS + 40) a++;
    if (sung[b].t - sung[a].t < STEADY_MS) continue;
    const notes = sung.slice(a, b + 1).map((p) => p.m).sort((x, y) => x - y);
    // Sliding is fine: the note counts as far as the voice was for all of that time.
    if (notes.at(-1) - notes[0] > 2.5) continue;
    low = Math.min(low ?? Infinity, notes.at(-1));
    high = Math.max(high ?? -Infinity, notes[0]);
  }
  return low === null ? null : { low: Math.round(low), high: Math.round(high) };
}

export class Ranging {
  constructor({ singers }) {
    this.singers = singers;
    this.g = $('range-lines').getContext('2d');
    $('range-set').addEventListener('click', () => this.#set());
    $('range-skip').addEventListener('click', () => (this.step ? this.#skip() : this.#begin()));
    $('range-retry').addEventListener('click', () => this.#listen());
  }

  /** `done()` goes back to the songs. */
  open(done) {
    this.done = done;
    show('ranging');
    this.#begin();
    this.#frame();
  }

  #begin() {
    this.found = this.singers.map(() => null);
    this.steps = this.singers.filter((s) => s.here).flatMap((s) => [{ i: s.slot, end: 'low' }, { i: s.slot, end: 'high' }]);
    this.#next();
  }

  #next() {
    this.step = this.steps.shift() ?? null;
    this.#listen();
  }

  #listen() {
    this.from = performance.now();
    this.best = null;
    this.paint();
  }

  #skip() {
    const { i } = this.step;
    this.found[i] = null;
    this.steps = this.steps.filter((s) => s.i !== i);
    if (!this.steps.length && !this.found.some(Boolean)) return this.done();
    this.#next();
  }

  #set() {
    if (!this.step) return this.done();
    const { i, end } = this.step;
    if (this.best === null) return;
    this.found[i] = { ...this.found[i], [end]: this.best };
    if (end === 'high') voices.set(nameOf(this.singers[i]), { low: this.found[i].low, high: this.found[i].high });
    this.#next();
  }

  paint() {
    if ($('ranging').hidden) return;
    const { step } = this;
    const here = this.singers.filter((s) => s.here);
    const both = here.length > 1 ? ' both' : '';
    if (step) {
      const name = nameOf(this.singers[step.i]);
      setText($('range-title'), step.end === 'low' ? `${name}, slide down to your lowest note` : `${name}, slide up to your highest note`);
      setText($('range-note'), this.singers[step.i].muted ? 'That phone is muted. Unmute it to carry on.' : `This lets the app mark songs and keys that suit you${both}. You’ll still see every song.`);
      setText($('range-set'), step.end === 'low' ? 'That’s my lowest' : 'That’s my highest');
      setText($('range-skip'), 'Skip this');
    } else {
      setText($('range-title'), this.found.filter(Boolean).length > 1 ? 'That’s both of you' : 'That’s your voice');
      setText($('range-note'), `Songs and keys that suit you${both} are marked from now on. You’ll still see every song.`);
      setText($('range-set'), 'Choose a song');
      setText($('range-skip'), 'Start over');
    }
    $('range-set').disabled = Boolean(step) && this.best === null;
    $('range-retry').hidden = !step || this.best === null;
  }

  #frame() {
    if ($('ranging').hidden) return;
    requestAnimationFrame(() => this.#frame());
    const { step } = this;
    if (step) {
      const got = held(this.singers[step.i].points, this.from);
      let best = this.best;
      if (got) {
        if (step.end === 'low') best = Math.min(best ?? Infinity, got.low);
        else {
          const high = Math.max(best ?? -Infinity, got.high);
          best = high - this.found[step.i].low >= LEAST ? high : null;
        }
      }
      if (best !== this.best) { this.best = best; this.paint(); }
    }
    this.#draw();
  }

  #draw() {
    const canvas = $('range-lines');
    const { g } = this;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const ratio = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, w, h);
    const x = (m) => 48 + ((Math.max(LOW, Math.min(HIGH, m)) - LOW) * (w - 96)) / (HIGH - LOW);
    const top = 44;
    const foot = h - 48;
    const write = (text, at, y, { size = 20, weight = 400, colour = '#9BA4B2', align = 'center' } = {}) => {
      g.font = `${weight} ${size}px Geist, sans-serif`;
      g.textAlign = align;
      g.textBaseline = 'alphabetic';
      g.fillStyle = colour;
      g.fillText(text, at, y);
    };
    g.lineCap = 'butt';
    g.strokeStyle = '#2A313D';
    g.lineWidth = 1.5;
    for (const m of [48, 60, 72]) {
      g.beginPath();
      g.moveTo(x(m), top);
      g.lineTo(x(m), foot);
      g.stroke();
      write(noteName(m), x(m), foot + 32, { size: 19 });
    }
    write('Low', 48, foot + 32, { size: 19, align: 'left' });
    write('High', w - 48, foot + 32, { size: 19, align: 'right' });

    const { step } = this;
    const rows = this.singers.map((s, i) => {
      const range = { ...this.found[i] };
      if (step?.i === i && this.best !== null) range[step.end] = this.best;
      return { s, i, range, whole: range.low !== undefined && range.high !== undefined };
    }).filter(({ s, i }) => s.token || this.found[i]);
    if (rows.length === 2 && rows.every((r) => r.whole)) {
      const both = shared(rows[0].range, rows[1].range);
      if (both) {
        g.fillStyle = 'rgba(255,255,255,.045)';
        g.fillRect(x(both.low), top, x(both.high) - x(both.low), foot - top);
        write('Easy for both of you', (x(both.low) + x(both.high)) / 2, 28, { size: 21, weight: 500, colour: '#EEF1F5' });
      }
    }
    rows.forEach(({ s, i, range }, k) => {
      const y = top + ((foot - top) * (rows.length === 1 ? 0.5 : k ? 0.71 : 0.29));
      const mine = step?.i === i;
      write(nameOf(s), 48, y + 9, { size: 28, weight: 500, colour: COLOURS[i], align: 'left' });
      const ends = [range.low, range.high].filter((m) => m !== undefined);
      if (ends.length) {
        g.strokeStyle = COLOURS[i];
        g.lineCap = 'round';
        g.lineWidth = 10;
        g.beginPath();
        g.moveTo(x(ends[0]), y);
        g.lineTo(x(ends.at(-1)) + 0.1, y);
        g.stroke();
      }
      const live = mine && s.note !== null ? s.note : null;
      if (live !== null) {
        g.fillStyle = COLOURS[i];
        g.globalAlpha = 0.22;
        g.beginPath(); g.arc(x(live), y, 24, 0, 7); g.fill();
        g.globalAlpha = 1;
        g.beginPath(); g.arc(x(live), y, 11, 0, 7); g.fill();
      }
      if (range.low !== undefined) write(noteName(range.low), x(range.low), y + (live !== null ? 48 : 42), { colour: mine && step.end === 'low' ? '#EEF1F5' : '#9BA4B2' });
      if (range.high !== undefined) write(noteName(range.high), x(range.high), y + (live !== null ? 48 : 42), { colour: mine && step.end === 'high' ? '#EEF1F5' : '#9BA4B2' });
    });
  }
}
