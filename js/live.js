// Both voices, live, for the sound test: names, the notes being sung and the pitch lines.
import { Chart } from './chart.js';
import { $, setText } from './dom.js';
import { noteName } from './pitch.js';

export const nameOf = (s) => s.name || (s.slot ? 'Second singer' : 'First singer');

/** How far behind to draw, in ms, so both lines are always complete up to the marker. */
export class Lateness {
  now(singers) {
    const late = Math.min(400, Math.max(40, ...singers.map((s) => (s.here ? s.lateness : 0))));
    return (this.late = (this.late ?? late) + (late - (this.late ?? late)) * 0.03);
  }
}

export class Live {
  constructor(singers, canvas) {
    this.singers = singers;
    this.chart = new Chart(canvas);
    this.late = new Lateness();
    this.at = (what, i) => $(`${what}${i}`);
    this.shown = singers.map(() => ({ note: '–', at: 0 }));
  }

  draw() {
    const now = performance.now();
    this.chart.draw(this.singers.map((s) => s.points), now - this.late.now(this.singers));
    this.singers.forEach((s, i) => {
      const shown = this.shown[i];
      if (s.note !== null) Object.assign(shown, { note: noteName(s.note), at: now });
      else if (now - shown.at > 900) shown.note = '–';
      setText(this.at('note', i), shown.note);
      this.at('note', i).classList.toggle('quiet', s.note === null);
    });
  }

  names() {
    this.singers.forEach((s, i) => {
      setText(this.at('name', i), nameOf(s));
      setText(this.at('status', i), s.status);
    });
  }
}
