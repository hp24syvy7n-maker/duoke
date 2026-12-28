// Shows a song's words, filling each one in as it should be sung, in the singer's colour.
import { $, el, setText } from './dom.js';

const EARLY = 0.25; // keep a finished line up for this long
const LONG_WAIT = 6;

export class Lines {
  set(lines) {
    this.lines = lines;
    this.at = -1;
    this.words = [];
  }

  /** `look(line)` gives { who, label }: whose line it is, and what to call them. */
  draw(t, look) {
    const { lines } = this;
    let at = lines.findIndex((l) => l.end + EARLY > t);
    if (at < 0) at = lines.length;
    if (at !== this.at) {
      this.at = at;
      this.words = (lines[at]?.words ?? []).map((w) => ({ ...w, node: el('span', {}, w.text) }));
      $('line-now').replaceChildren(...this.words.map((w) => w.node));
    }
    const now = lines[at] ? look(lines[at]) : { who: 2, label: '' };
    const next = lines[at + 1] ? look(lines[at + 1]) : { who: 2 };
    $('line-now').dataset.who = $('line-who').dataset.who = now.who;
    $('line-next').dataset.who = next.who;
    setText($('line-who'), now.label);
    for (const w of this.words) {
      const sung = Math.max(0, Math.min(1, (t - w.start) / Math.max(0.05, w.end - w.start)));
      if (w.sung !== sung) w.node.style.setProperty('--sung', (w.sung = sung).toFixed(3));
    }
    const wait = lines[at] ? lines[at].start - t : 0;
    setText($('line-next'), wait > LONG_WAIT ? `In ${Math.round(wait)} seconds` : (lines[at + 1]?.text ?? ''));
  }
}
