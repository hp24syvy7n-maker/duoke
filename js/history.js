// What two people have sung together: battles won, and their best on each song.
import { $, el, setText, sync } from './dom.js';
import { nameOf } from './live.js';
import { dayName, history, pairOf, pairs } from './moments.js';
import { show } from './screens.js';
import { results } from './store.js';

export class History {
  /** `choose(song)` goes to the song screen with that song picked. */
  constructor({ singers, choose }) {
    Object.assign(this, { singers, choose });
    $('history-close').addEventListener('click', () => this.close());
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('history').hidden) this.close(); });
  }

  /** `back()` returns to wherever this was opened from. */
  open(back) {
    this.back = back;
    this.all = results.get();
    this.pairs = pairs(this.all);
    const here = this.singers.filter((s) => s.token);
    const now = here.length === 2 ? this.singers.map(nameOf) : null;
    // The people here now, whichever way round they sit. Otherwise whoever sang last.
    if (now && !this.pairs.some((p) => pairOf(p) === pairOf(now))) this.pairs.unshift(now);
    else if (now) this.pairs = [now, ...this.pairs.filter((p) => pairOf(p) !== pairOf(now))];
    this.pair = this.pairs[0] ?? null;
    show('history');
    this.paint();
  }

  close() {
    this.back();
  }

  paint() {
    const { pair } = this;
    const { wins, songs } = pair ? history(this.all, pair) : { wins: [0, 0], songs: [] };
    $('history-pairs').hidden = this.pairs.length < 2;
    sync($('history-pairs'), this.pairs.length < 2 ? [] : this.pairs.slice(0, 5).map((p) => el('button', { type: 'button', 'aria-pressed': String(p === pair), onclick: () => { this.pair = p; this.paint(); } }, p.join(' and '))));
    $('tally').hidden = !pair;
    $('best').hidden = !songs.length;
    setText($('history-empty'), songs.length ? '' : 'Songs you finish together will be listed here.');
    if (!pair) return;
    [0, 1].forEach((i) => {
      setText($(`won${i}`), String(wins[i]));
      setText($(`won-name${i}`), pair[i]);
      setText($(`best-name${i}`), pair[i]);
      $(`share${i}`).style.flexGrow = wins[0] + wins[1] ? wins[i] : 1;
      $(`share${i}`).hidden = wins[0] + wins[1] > 0 && !wins[i];
    });
    $('split').classList.toggle('none', !(wins[0] + wins[1]));
    $('split').setAttribute('aria-label', pair.map((n, i) => `${n} has won ${wins[i]}`).join(', '));
    const score = (v, mark) => el('td', { class: mark }, v === null || v === undefined ? '–' : `${v}%`);
    $('best-list').replaceChildren(...songs.map((s) => el('tr', {},
      el('th', { scope: 'row' }, el('button', { type: 'button', onclick: () => this.choose(s) }, el('b', {}, s.song), el('span', {}, s.artist || 'Your file'))),
      ...[0, 1].map((i) => score(s.scores[i], s.scores[i] !== null && s.scores[i] >= (s.scores[1 - i] ?? -1) ? `by${i}` : '')),
      score(s.together, 'pair'),
      el('td', { class: 'day' }, dayName(s.at)))));
  }
}
