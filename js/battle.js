// Power-ups. They start by themselves at the end of a line, last for the next one,
// and there is only ever one at a time.
export const POWERS = {
  double: { soon: 'Next line counts double', now: 'This line counts double' },
  easier: { soon: 'Easier notes next line', now: 'Easier notes this line' },
  solo: { soon: 'Next line is your solo', now: 'Your solo line' },
};
// With no words to go by there are no lines either, just stretches of the song.
export const OPEN_POWERS = {
  double: { soon: 'Counts double next', now: 'Counts double now' },
  easier: { soon: 'Easier notes next', now: 'Easier notes now' },
  solo: { soon: 'Your solo next', now: 'Your solo now' },
};
const STREAK = 3;
const GREAT = 0.9;
const WELL_BEHIND = 12; // points
const FAIR_START = 2; // lines before anyone counts as behind
const REST = 2; // lines between two lots of easier notes

export class Battle {
  constructor() {
    this.great = [0, 0]; // lines in a row above 90%
    this.won = [0, 0]; // lines won in a row
    this.sinceEasier = REST;
    this.lines = 0;
  }

  /** After each line: the next power-up, { kind, to }, or null. `free` is false while one is already on its way. */
  after({ marks, power }, totals, free = true) {
    this.sinceEasier++;
    this.lines++;
    const [a, b] = marks;
    for (const i of [0, 1]) if (marks[i] !== null) this.great[i] = marks[i] > GREAT ? this.great[i] + 1 : 0;
    if (a !== null && b !== null) {
      const winner = Math.abs(a - b) < 0.02 ? null : a > b ? 0 : 1;
      for (const i of [0, 1]) this.won[i] = i === winner ? this.won[i] + 1 : 0;
    }
    if (power || !free) return null; // a plain line in between, to catch your breath
    for (const i of [0, 1]) {
      if (this.won[i] >= STREAK) { this.won[i] = 0; return { kind: 'solo', to: i }; }
    }
    const best = this.great.map((n, i) => ({ n, i })).sort((x, y) => y.n - x.n)[0];
    if (best.n >= STREAK) { this.great[best.i] = 0; return { kind: 'double', to: best.i }; }
    if (totals.every((t) => t !== null) && this.lines >= FAIR_START && this.sinceEasier >= REST && Math.abs(totals[0] - totals[1]) >= WELL_BEHIND) {
      this.sinceEasier = 0;
      return { kind: 'easier', to: totals[0] < totals[1] ? 0 : 1 };
    }
    return null;
  }
}
