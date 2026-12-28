// Both voices, live: names, the notes being sung and the pitch lines. The sound
// test and the singing screen each have one of these.
import { Chart } from './chart.js';
import { $, setText } from './dom.js';
import { noteName } from './pitch.js';

export const nameOf = (s) => s.name || (s.slot ? 'Second singer' : 'First singer');

export class Live {
  /** Uses the elements whose ids start with `prefix`. */
  constructor(singers, canvas, prefix = '') {
    this.singers = singers;
    this.chart = new Chart(canvas);
    this.at = (what, i) => $(`${prefix}${what}${i}`);
    this.shown = singers.map(() => ({ note: '–', at: 0 }));
  }

  draw() {
    const now = performance.now();
    // Draw a little behind, so both lines are always complete up to the marker.
    const late = Math.min(400, Math.max(40, ...this.singers.map((s) => (s.here ? s.lateness : 0))));
    this.late = (this.late ?? late) + (late - (this.late ?? late)) * 0.03;
    this.chart.draw(this.singers.map((s) => s.points), now - this.late);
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
