// One line of a song, over and over, until you stop it. Each go is drawn over the last.
import { Chart } from './chart.js';
import { $, el, setText } from './dom.js';
import { nameOf } from './live.js';
import { lineName } from './moments.js';
import { BOTH } from './plan.js';
import { show } from './screens.js';
import { Scorer, STEP } from './score.js';
import { SongClock, sungAt } from './timing.js';

const LEAD = 1.8; // seconds of music before the line comes round
const TAIL = 0.5;
const SLOW = 0.75;
const GOES = ['First go', 'Second go', 'Third go', 'Fourth go', 'Fifth go', 'Sixth go', 'Seventh go', 'Eighth go', 'Ninth go', 'Tenth go'];

export class Practice {
  constructor(singers) {
    this.singers = singers;
    $('practise-who').addEventListener('click', (e) => this.#pick(e, (v) => (this.who = Number(v))));
    $('practise-speed').addEventListener('click', (e) => this.#pick(e, (v) => {
      this.rate = Number(v);
      this.#round();
    }));
    $('practised').addEventListener('click', () => this.close());
    document.addEventListener('keydown', (e) => {
      if ($('practising').hidden || e.repeat) return;
      if (e.key === 'Escape') this.close();
      if (e.key !== ' ' || e.target.closest?.('button')) return;
      e.preventDefault();
      if (this.player.playing) this.player.pause();
      else this.player.play();
    });
  }

  #pick(e, act) {
    const b = e.target.closest('button');
    if (!b) return;
    act(b.value);
    this.paint();
  }

  /** `who` is 0, 1 or BOTH. `done(goes)` is called when they've had enough. */
  open({ player, line, key, step, who, alone, video, done }) {
    Object.assign(this, { player, line, key, step, who, alone, done });
    this.rate = SLOW;
    this.goes = []; // { marks: [a, b], voices: [points, points] }
    this.from = Math.max(0, line.start - LEAD * this.rate);
    this.to = line.end + TAIL;
    this.page = { from: line.start - 0.3, to: line.end + 0.25, lines: [line] };
    this.words = (line.words ?? []).map((w) => ({ ...w, text: w.text.replace(/[~,.;:!?]+\s*$/, '').trim() })).filter((w) => w.text);
    setText($('practise-line'), lineName(line, false));
    $('practise-slot').hidden = !video;
    $('practise-who').hidden = alone;
    this.on = true;
    show('practising');
    this.chart ??= new Chart($('practise-lines'));
    this.#round();
    this.paint();
  }

  close() {
    if (!this.on) return;
    this.#keep();
    this.on = false;
    this.player.pause();
    this.player.rate = 1;
    this.done(this.goes);
  }

  /** The player has stopped by itself: the line is the last in the song. */
  ended() {
    if (this.turning === null) this.#keep();
    this.#round();
  }

  // Goes round again from just before the line.
  #round() {
    this.from = Math.max(0, this.line.start - LEAD * this.rate);
    this.scorer = new Scorer();
    this.clock = new SongClock(this.rate);
    this.turning = performance.now(); // until the player is really back at the start
    this.player.rate = this.rate;
    this.player.seek(this.from);
    this.player.play();
  }

  // Keeps this go, if anyone sang.
  #keep() {
    const { line } = this;
    const voices = [0, 1].map((i) => this.#points(i, Infinity));
    const long = [0, 1].map((i) => this.scorer.voiced(i, line));
    if (Math.max(...long) < Math.min(0.5, (line.end - line.start) * 0.25)) return;
    this.goes.push({ voices, marks: [0, 1].map((i) => (long[i] > 0.2 ? this.#mark(i) : null)) });
  }

  #mark(i, upTo = Infinity) {
    const mark = this.scorer.mark(i, this.line, { key: this.key, step: this.step ?? 0, upTo });
    return mark === null ? null : Math.round(mark * 100);
  }

  #points(i, until) {
    const out = [];
    const sung = this.scorer.sung[i];
    for (let k = Math.max(0, Math.floor(this.page.from / STEP)); k < sung.length && k * STEP <= until; k++) if (sung[k] !== undefined) out.push({ t: k * STEP, m: sung[k] });
    return out;
  }

  hear(i, p) {
    const t = this.turning === null ? this.clock.songAt(sungAt(this.singers[i], p)) : null;
    if (t !== null) this.scorer.add(i, t, p.m);
  }

  get #singing() {
    return this.who === BOTH ? [0, 1] : [this.who];
  }

  frame(now, late) {
    const { player } = this;
    let t = player.time;
    if (this.turning !== null) {
      // YouTube can report the old place for a moment after a jump.
      if (player.playing && t > this.from - 0.6 && t < this.line.start + 0.5) this.turning = null;
      else if (now - this.turning > 6000 && player.playing) return this.#round();
      t = this.from;
    } else if (player.playing) {
      this.clock.mark(now, t);
      if (t >= this.to || t < this.from - 1.5) {
        this.#keep();
        this.#round();
        return this.paint();
      }
    }
    const behind = t - (late / 1000) * this.rate;
    const mine = this.#singing;
    const ghosts = this.goes.slice(-2).flatMap((g, k, all) => mine.map((i) => ({ who: i, points: g.voices[i], faint: k === all.length - 1 ? 0.5 : 0.28 })));
    this.chart.drawGuide(this.page, behind, [0, 1].map((i) => (mine.includes(i) ? this.#points(i, behind) : [])), { step: this.step ?? 0, who: () => BOTH, ghosts, words: this.words, key: this.key });
    if (now - (this.told ?? 0) > 250) {
      this.told = now;
      const early = behind < this.line.start + 0.7;
      this.#tell($('go-now'), mine.map((i) => (early ? null : this.#mark(i, behind - 0.1))));
    }
  }

  // A percentage for each singer practising.
  #tell(node, marks) {
    const mine = this.#singing;
    const looks = JSON.stringify([mine, marks]);
    if (node.looks === looks) return;
    node.looks = looks;
    node.replaceChildren(...marks.map((m, k) => el('span', { class: mine.length > 1 ? `by${mine[k]}` : '' }, m === null ? '–' : `${m}%`)));
  }

  paint() {
    if ($('practising').hidden) return;
    for (const [i, b] of [...$('practise-who').children].entries()) {
      b.setAttribute('aria-pressed', String(i === this.who));
      if (i < 2) setText(b, nameOf(this.singers[i]));
    }
    for (const b of $('practise-speed').children) b.setAttribute('aria-pressed', String(Number(b.value) === this.rate));
    const from = Math.max(0, this.goes.length - 2);
    const mine = this.#singing;
    [0, 1].forEach((k) => {
      const go = this.goes[from + k];
      $(`go${k}`).hidden = !go;
      if (!go) return;
      setText($(`go${k}`).firstElementChild, GOES[from + k] ?? `Go ${from + k + 1}`);
      this.#tell($(`go${k}`).lastElementChild, mine.map((i) => go.marks[i]));
    });
  }
}
