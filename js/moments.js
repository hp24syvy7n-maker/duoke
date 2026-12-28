// Looks back over a song: the best moment, the line worth another go, and who has won what.
import { clock } from './dom.js';
import { BOTH } from './plan.js';

const SHORTEST = 1.2; // seconds; anything less is a word, not a line
const GOOD_LENGTH = 2.5;
const FINE = 0.85; // a line this good needs no practice

const long = (l) => l.end - l.start;

/** `marks` are the scorer's finished lines. Returns { done, who } or null. */
export function bestMoment(marks) {
  let best = null;
  for (const done of marks) {
    const { line, marks: [a, b], pair } = done;
    if (long(line) < SHORTEST) continue;
    const length = Math.min(1, long(line) / GOOD_LENGTH);
    const options = [];
    // Both together, and in tune with each other, beats one alone.
    if (a !== null && b !== null) options.push({ who: BOTH, value: Math.min(a, b) * 0.6 + (pair.all > 0.5 ? pair.good / pair.all : 0) * 0.45 });
    if (a !== null) options.push({ who: 0, value: a * 0.9 });
    if (b !== null) options.push({ who: 1, value: b * 0.9 });
    for (const o of options) {
      const value = o.value * length;
      if (value > 0.3 && (!best || value > best.value)) best = { done, who: o.who, value };
    }
  }
  return best && { done: best.done, who: best.who };
}

/** The line that went worst, leaving out any already practised. Returns { done, who } or null. */
export function hardestLine(marks, practised = new Set()) {
  let worst = null;
  for (const done of marks) {
    if (long(done.line) < SHORTEST || practised.has(done.line)) continue;
    done.marks.forEach((mark, who) => {
      if (mark !== null && mark < FINE && (!worst || mark < worst.mark)) worst = { done, who, mark };
    });
  }
  if (!worst) return null;
  const other = worst.done.marks[1 - worst.who];
  return { done: worst.done, who: other !== null && other < FINE && other - worst.mark < 0.15 ? BOTH : worst.who };
}

/** What to call a line: its words, or where it comes in the song. */
export function lineName(line, quotes = true) {
  const text = (line.text ?? '').replace(/[\s,;:–-]+$/, '');
  if (!text) return `${clock(line.start)} to ${clock(line.end)}`;
  const tidy = text[0].toUpperCase() + text.slice(1);
  return quotes ? `“${tidy}”` : tidy;
}

/* ---------- history ---------- */

const plain = (name) => name.trim().toLowerCase();
export const pairOf = (names) => names.map(plain).sort().join(' & ');
const together = (r) => r.mode !== 'alone' && r.names.every((n) => n.trim());

/** Every two people who have sung together, most recent first: [[name, name]]. */
export function pairs(results) {
  const seen = new Map();
  for (const r of results) if (together(r) && !seen.has(pairOf(r.names))) seen.set(pairOf(r.names), r.names);
  return [...seen.values()];
}

/** What these two have done together. The numbers are in the order the names are given. */
export function history(results, names) {
  const wins = [0, 0];
  const songs = new Map();
  const better = (a, b) => (a === null || a === undefined ? b ?? null : b === null || b === undefined ? a : Math.max(a, b));
  for (const r of results) {
    if (!together(r) || pairOf(r.names) !== pairOf(names)) continue;
    const swapped = plain(r.names[0]) !== plain(names[0]);
    const scores = swapped ? [r.scores[1], r.scores[0]] : r.scores;
    if (r.mode === 'battle' && scores.every((s) => s !== null) && scores[0] !== scores[1]) wins[scores[0] > scores[1] ? 0 : 1]++;
    const id = `${r.song}|${r.artist}`.toLowerCase();
    const was = songs.get(id);
    if (!was) songs.set(id, { song: r.song, artist: r.artist, file: r.file, at: r.at, scores: [...scores], together: r.together ?? null });
    else {
      was.scores = was.scores.map((s, i) => better(s, scores[i]));
      was.together = better(was.together, r.together);
    }
  }
  return { wins, songs: [...songs.values()].sort((a, b) => b.at - a.at) };
}

/** One person's best on a song before now, or null. */
export function bestBefore(results, name, song, artist) {
  const all = results.filter((r) => r.song === song && r.artist === artist)
    .map((r) => r.scores[r.names.findIndex((n) => plain(n) === plain(name))])
    .filter((s) => s !== null && s !== undefined);
  return all.length ? Math.max(...all) : null;
}

const day = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
export function dayName(at, now = Date.now()) {
  const days = Math.round((day(now) - day(at)) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  const d = new Date(at);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date(now).getFullYear() && { year: 'numeric' }) });
}
