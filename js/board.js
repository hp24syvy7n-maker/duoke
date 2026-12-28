// Each singer's column while singing: name, score, how they're doing and any power-up.
import { $, setText } from './dom.js';
import { nameOf } from './live.js';

export class Board {
  constructor(singers) {
    this.singers = singers;
    this.shown = [null, null]; // the numbers on screen, which move one point at a time
    this.moved = 0;
  }

  reset() {
    this.shown = [null, null];
  }

  /**
   * One entry per singer: { score, status, power, resting, countdown }.
   * A countdown takes the place of the score.
   */
  draw(states) {
    const now = performance.now();
    const move = now - this.moved > 60;
    if (move) this.moved = now;
    states.forEach((s, i) => {
      const singer = this.singers[i];
      const at = this.shown[i];
      const to = s.score === null ? null : Math.round(s.score);
      if (to === null || at === null) this.shown[i] = to;
      else if (move && at !== to) this.shown[i] = at + Math.sign(to - at);
      const counting = s.countdown !== null && s.countdown !== undefined;
      setText($(`sing-name${i}`), nameOf(singer));
      setText($(`sing-value${i}`), counting ? String(s.countdown) : String(this.shown[i] ?? '–'));
      setText($(`sing-unit${i}`), counting || this.shown[i] === null ? '' : '%');
      setText($(`sing-status${i}`), singer.token && singer.here && !singer.muted && !singer.away ? (counting ? 'Your turn in' : s.status) : singer.status);
      setText($(`sing-power${i}`), s.power ?? '');
      const column = $(`sing-voice${i}`);
      column.classList.toggle('resting', Boolean(s.resting));
      column.classList.toggle('counting', counting);
      column.classList.toggle('empty', !counting && this.shown[i] === null);
    });
  }
}
