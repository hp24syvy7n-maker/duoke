// Works out whether a song suits your voices. Ranges are in MIDI notes: 60 is middle C.
import { KNOWN } from './known-ranges.js';
import { tokens } from './titles.js';

const EASE_HIGH = 1; // the very top of a voice is hard to hold for a whole song
const SLACK = 1; // one note a semitone out of reach doesn't spoil a song

/** How many semitones of a song are out of reach, singing it in whichever octave suits best. */
export function strain({ low, high }, song, step = 0) {
  let best = Infinity;
  for (let octave = -36; octave <= 36; octave += 12) {
    const under = low - (song.low + step + octave);
    const over = song.high + step + octave - (high - EASE_HIGH);
    best = Math.min(best, Math.max(0, under) + Math.max(0, over));
  }
  return best;
}

/** The nearest key to the original that suits everyone: { step }, or null if none of `steps` does. */
export function fitFor(voices, song, steps = [0]) {
  if (!voices.length || !song) return null;
  const good = steps.filter((s) => voices.every((v) => strain(v, song, s) <= SLACK));
  if (!good.length) return null;
  return { step: good.reduce((a, b) => (Math.abs(b) < Math.abs(a) || (Math.abs(b) === Math.abs(a) && b < a) ? b : a)) };
}

/** The part of the scale two voices share, or null. */
export function shared(a, b) {
  const low = Math.max(a.low, b.low);
  const high = Math.min(a.high, b.high);
  return high - low >= 1 ? { low, high } : null;
}

export function rangeOfNotes(lines) {
  const all = lines.flatMap((l) => l.notes ?? []).filter((n) => !n.free).map((n) => n.midi);
  return all.length ? { low: Math.min(...all), high: Math.max(...all) } : null;
}

/** From singing that went well, roughly how low and high a song goes. `voices` are lists of notes. */
export function rangeHeard(voices, step = 0) {
  let range = null;
  for (const notes of voices) {
    if (notes.length < 400) continue; // eight seconds
    const s = [...notes].sort((a, b) => a - b);
    const at = (share) => Math.round(s[Math.floor(share * (s.length - 1))]) - step;
    const mine = { low: at(0.03), high: at(0.97) };
    if (!range) range = mine;
    else {
      // The other singer may be an octave away.
      const apart = Math.round(((range.low + range.high) - (mine.low + mine.high)) / 24) * 12;
      range = { low: Math.min(range.low, mine.low + apart), high: Math.max(range.high, mine.high + apart) };
    }
  }
  return range;
}

const shares = (a, b) => [...a].some((w) => b.has(w));
const same = (a, b) => a.size === b.size && [...a].every((w) => b.has(w));
let known = null;
/** The published range of a well-known song, or null. */
export function knownRange(song, artist) {
  known ??= KNOWN.map((k) => ({ range: { low: k[2], high: k[3] }, song: tokens(k[0]), artist: tokens(k[1]) }));
  const s = tokens(song);
  const a = tokens(artist ?? '');
  return known.find((k) => same(k.song, s) && shares(k.artist, a))?.range ?? null;
}
