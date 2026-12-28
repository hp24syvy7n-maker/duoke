// Matches moments of a song to the clock on the page, so a note can be placed where it was sung.
import { levels } from './store.js';

const MIC_LATE = 40; // ms, unless the sound test has measured it
const EVERY = 25; // ms between marks
const GAP = 120; // ms without a mark means the song wasn't playing

export class SongClock {
  /** `rate` is how fast the song plays: 1 is normal. */
  constructor(rate = 1) {
    this.rate = rate;
    this.marks = []; // { at, t }: page time in ms, song time in seconds
  }

  get last() {
    return this.marks.at(-1) ?? null;
  }

  mark(at, t) {
    if (this.last && at - this.last.at < EVERY) return;
    this.marks.push({ at, t });
  }

  /** The moment of the song that was playing at page time `at`, or null. */
  songAt(at) {
    const then = this.marks.findLast((x) => x.at <= at);
    return then && at - then.at <= GAP ? then.t + ((at - then.at) / 1000) * this.rate : null;
  }

  /** The page time at which `t` was last played, or null. */
  playedAt(t) {
    for (let i = this.marks.length - 2; i >= 0; i--) {
      const a = this.marks[i];
      const b = this.marks[i + 1];
      if (a.t <= t && b.t > t && b.at - a.at <= GAP) return a.at + ((t - a.t) * 1000) / this.rate;
    }
    return null;
  }
}

/** When a reading was really sung, on the page's clock, once the microphone's own delay is taken off. */
export const sungAt = (singer, p) => p.t - (singer.micMs ?? MIC_LATE) - levels.get().timing;
