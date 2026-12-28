// Scores the singing, line by line. With the tune written down, it checks each note.
// Without, it checks that you're in the song's key.
import { offKey } from './key.js';
import { BOTH } from './plan.js';

export const STEP = 0.02; // seconds
const SETTLE = 0.45; // readings arrive a little late, so wait this long before marking a line
const AHEAD = 0.1; // singing may start a touch early,
const AFTER = 0.25; // or run on
const PLAYED = 0.6; // skip lines that weren't played, after a jump
const ROOM = 0.12; // for two people changing note
const VOICED = 0.4; // of a line's length is plenty: the rest is breaths and consonants
const NOTE_PART = 0.85; // of each note's length, for full marks

export const at = (t) => Math.floor(t / STEP);
const clamp = (v) => Math.max(0, Math.min(1, v));
export const mod12 = (v) => ((v % 12) + 18) % 12 - 6; // nearest way round, -6 to 6

/** 1 up to `good` semitones away, falling to 0 at `bad`. */
const near = (d, good, bad) => clamp((bad - Math.abs(d)) / (bad - good));

/** The note at a moment, allowing for coming in slightly early or late. */
export function noteAt(notes, t, slack = 0.06) {
  let close = null;
  for (const n of notes) {
    if (t >= n.start && t < n.end) return n;
    if (t >= n.start - slack && t < n.end + slack) close ??= n;
  }
  return close;
}

export class Scorer {
  constructor() {
    this.sung = [[], []]; // what each singer was singing in every fiftieth of a second
    this.played = new Set();
    this.marks = []; // finished lines: { line, marks: [a, b], weights: [a, b], pair }
  }

  add(singer, t, midi) {
    if (t < 0) return;
    const i = at(t);
    // Two readings can share a slot. A note says more than a gap.
    if (midi !== null || this.sung[singer][i] === undefined) this.sung[singer][i] = midi;
  }

  play(t) {
    if (t >= 0) this.played.add(Math.floor(t * 5));
  }

  voiceAt(singer, t) {
    return this.sung[singer][at(t)] ?? null;
  }

  /** 0 to 1, or null if there is nothing to go on. `upTo` marks a line that is still being sung. */
  mark(singer, line, { key, step = 0, easier = false, upTo = Infinity }) {
    if (line.notes?.length) return this.#onNotes(singer, line, step, easier, upTo);
    return key ? this.#inKey(singer, line, key, easier, upTo) : null;
  }

  #onNotes(singer, line, step, easier, upTo) {
    let good = 0;
    let all = 0;
    for (const n of line.notes) {
      if (n.free) continue;
      const worth = n.golden ? 2 : 1;
      const end = Math.min(n.end, upTo);
      if (end - n.start < STEP) continue;
      let hit = 0;
      let slots = 0;
      for (let t = n.start; t < end; t += STEP) {
        slots++;
        const m = this.voiceAt(singer, t);
        if (m !== null) hit += easier ? near(mod12(m - n.midi - step), 1.3, 2) : near(mod12(m - n.midi - step), 0.5, 1);
      }
      good += clamp(hit / slots / NOTE_PART) * (end - n.start) * worth;
      all += (end - n.start) * worth;
    }
    return all ? good / all : null;
  }

  #inKey(singer, line, key, easier, upTo) {
    let good = 0;
    let voiced = 0;
    const end = Math.min(line.end + (line.open ? 0 : AFTER), upTo);
    for (let i = at(Math.max(0, line.start - (line.open ? 0 : AHEAD))); i < at(end); i++) {
      const m = this.sung[singer][i] ?? null;
      if (m === null) continue;
      voiced++;
      good += easier ? near(offKey(m, key), 0.45, 0.95) : near(offKey(m, key), 0.3, 0.7);
    }
    if (!voiced) return line.open ? null : 0;
    // Anyone hits notes in the key about half the time by accident, so that is zero.
    const tuneful = clamp((good / voiced - 0.5) / 0.42);
    if (line.open) return voiced * STEP < 0.6 ? null : tuneful;
    const length = Math.max(0.3, Math.min(line.end, upTo) - line.start);
    return tuneful * clamp((voiced * STEP) / (length * VOICED));
  }

  /** How long this singer sang for, in seconds. */
  voiced(singer, line) {
    let n = 0;
    for (let i = at(line.start); i < at(line.end); i++) if ((this.sung[singer][i] ?? null) !== null) n++;
    return n * STEP;
  }

  wasPlayed(line) {
    let n = 0;
    const from = Math.floor(line.start * 5);
    const to = Math.max(from + 1, Math.floor(line.end * 5));
    for (let i = from; i < to; i++) if (this.played.has(i)) n++;
    return n / (to - from) >= PLAYED;
  }

  isDone(line, t) {
    return t >= line.end + SETTLE;
  }

  /** Marks a finished line and adds it to the totals. `extra` has this line's power-up, if any. */
  finish(line, { key, step, power = null }) {
    const marks = [null, null];
    const weights = [0, 0];
    let pair = { good: 0, all: 0 };
    if (this.wasPlayed(line)) {
      const long = [this.voiced(0, line), this.voiced(1, line)];
      for (const i of [0, 1]) {
        if (line.who !== BOTH && line.who !== i) continue;
        if (power?.kind === 'solo' && power.to !== i) continue;
        const mine = power?.to === i ? power.kind : null;
        marks[i] = this.mark(i, line, { key, step, easier: mine === 'easier' });
        // With no words to go by, nobody knows when to sing. But sitting out while the other sings isn't free.
        if (line.open && marks[i] === null && key && line.who === BOTH && long[1 - i] > 2 && power?.kind !== 'solo') marks[i] = 0;
        weights[i] = marks[i] === null ? 0 : (line.open ? Math.max(...long) : line.end - line.start) * (mine === 'double' ? 2 : 1);
      }
      if (line.who === BOTH && power?.kind !== 'solo') pair = this.#pairUp(line, step, key);
    }
    const done = { line, marks, weights, power, pair };
    this.marks.push(done);
    return done;
  }

  /**
   * Moment by moment, are both voices on notes that belong together? Nobody changes note at
   * exactly the same instant, so each moment is given a little room either side.
   */
  #pairUp(line, step = 0, key) {
    const pair = { good: 0, all: 0 };
    const tuned = (m) => (key ? near(offKey(m, key), 0.35, 0.8) : 1);
    for (let i = at(line.start); i < at(line.end); i++) {
      const a = this.sung[0][i] ?? null;
      const b = this.sung[1][i] ?? null;
      if (a === null || b === null) continue;
      pair.all += STEP;
      if (line.notes?.length) {
        const about = line.notes.filter((n) => n.start < i * STEP + ROOM && n.end > i * STEP - ROOM);
        const on = (m) => Math.max(0, ...about.map((n) => near(mod12(m - n.midi - step), 0.5, 1)));
        pair.good += STEP * (about.length ? Math.min(on(a), on(b)) : together(a, b));
        continue;
      }
      let best = 0;
      for (let j = i - ROOM / STEP; j <= i + ROOM / STEP; j++) {
        const [a2, b2] = [this.sung[0][j] ?? null, this.sung[1][j] ?? null];
        if (b2 !== null) best = Math.max(best, together(a, b2));
        if (a2 !== null) best = Math.max(best, together(a2, b));
      }
      pair.good += STEP * best * Math.min(tuned(a), tuned(b));
    }
    return pair;
  }

  /** The song has gone back to `t`: forget everything after it. */
  back(t) {
    this.marks = this.marks.filter(({ line }) => line.end <= t);
    for (const s of this.sung) s.length = Math.min(s.length, at(Math.max(0, t)));
    for (const p of this.played) if (p >= t * 5) this.played.delete(p);
  }

  /** The score so far, 0 to 100, or null. `now` can add the line still being sung: { mark, weight }. */
  total(singer, now = null) {
    let good = 0;
    let all = 0;
    for (const { marks, weights } of this.marks) {
      good += (marks[singer] ?? 0) * weights[singer];
      all += weights[singer];
    }
    if (now && now.mark !== null) {
      good += now.mark * now.weight;
      all += now.weight;
    }
    return all > 0 ? (100 * good) / all : null;
  }

  get together() {
    const all = this.marks.reduce((s, m) => s + m.pair.all, 0);
    return all > 1 ? Math.round((100 * this.marks.reduce((s, m) => s + m.pair.good, 0)) / all) : null;
  }
}

// The same note, or a sweet-sounding distance apart: thirds, fourths, fifths and sixths.
const SWEET = [0, 3, 4, 5, 7, 8, 9, 12];
export function together(a, b) {
  const apart = ((Math.abs(a - b) % 12) + 12) % 12;
  return Math.max(...SWEET.map((s) => near(apart - s, 0.3, 0.6)));
}
