// Finds the note in a voice, about 90 times a second.
// The method is YIN: compare the sound with a delayed copy of itself, and the
// first delay at which they match is one cycle of the note.

const LOWEST_HZ = 65; // C2
const HIGHEST_HZ = 1100; // just above C6
const WINDOW_S = 0.0427; // enough for more than two cycles of the lowest note
const GOOD_MATCH = 0.15; // below this, take the first match
const WEAK_MATCH = 0.3; // above this, there is no clear note
const ABOVE_ROOM_DB = 8; // a voice must be this much louder than the room
const QUIETEST_DB = -62;
const BELOW_OWN_VOICE_DB = 26; // anything quieter than this is probably the other singer
const BELOW_OWN_VOICE_MUSIC_DB = 20; // or, during a song, the music
const QUIETEST_MUSIC_DB = -42; // until the singer has been heard

export const hzToMidi = (hz) => 69 + 12 * Math.log2(hz / 440);
export const midiToHz = (midi) => 440 * 2 ** ((midi - 69) / 12);

export const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export function noteName(midi) {
  const n = Math.round(midi);
  return NAMES[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1);
}

const toDb = (rms) => 20 * Math.log10(Math.max(rms, 1e-6));

/** The note in one stretch of sound: { hz, match } or null. Lower match is clearer. */
export function detect(x, sampleRate) {
  // A coarse search on a half-rate copy, then a fine one at the full rate.
  const step = Math.max(1, Math.round(sampleRate / 24000));
  const n = Math.floor(x.length / step);
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = 0; k < step; k++) sum += x[i * step + k];
    y[i] = sum / step;
  }
  const rate = sampleRate / step;
  const minLag = Math.floor(rate / HIGHEST_HZ);
  const maxLag = Math.min(Math.ceil(rate / LOWEST_HZ), n - 64);
  const width = n - maxLag;

  const norm = new Float32Array(maxLag + 1);
  norm[0] = 1;
  let running = 0;
  for (let lag = 1; lag <= maxLag; lag++) {
    let sum = 0;
    for (let j = 0; j < width; j++) {
      const d = y[j] - y[j + lag];
      sum += d * d;
    }
    running += sum;
    norm[lag] = running > 0 ? (sum * lag) / running : 1;
  }

  let best = -1;
  for (let lag = minLag; lag < maxLag; lag++) {
    if (norm[lag] < GOOD_MATCH) {
      while (lag + 1 < maxLag && norm[lag + 1] < norm[lag]) lag++;
      best = lag;
      break;
    }
  }
  if (best < 0) {
    best = minLag;
    for (let lag = minLag; lag < maxLag; lag++) if (norm[lag] < norm[best]) best = lag;
    if (norm[best] > WEAK_MATCH) return null;
  }

  // Fine search around the coarse answer.
  const centre = best * step;
  const from = Math.max(1, centre - step - 1);
  const to = Math.min(x.length - 64, centre + step + 1);
  const span = x.length - to - 1;
  const diff = (lag) => {
    let sum = 0;
    for (let j = 0; j < span; j++) {
      const d = x[j] - x[j + lag];
      sum += d * d;
    }
    return sum;
  };
  let lag = from;
  let low = Infinity;
  for (let l = from; l <= to; l++) {
    const d = diff(l);
    if (d < low) {
      low = d;
      lag = l;
    }
  }
  const a = diff(lag - 1);
  const c = diff(lag + 1);
  const bend = a - 2 * low + c;
  const shift = bend > 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / bend)) : 0;
  return { hz: sampleRate / (lag + shift), match: norm[best] };
}

/** Feed it sound as it arrives; after each piece it gives { midi, level }. midi is null in silence. */
export class PitchTracker {
  constructor(sampleRate) {
    this.sampleRate = sampleRate;
    this.window = new Float32Array(Math.round(sampleRate * WINDOW_S));
    this.filled = 0;
    this.seconds = 0;
    this.quiet = []; // quietest level in each recent second
    this.ownVoice = -Infinity;
    this.everything = false; // true while beeps play, which are far quieter than singing
    this.music = false; // true while a song plays out of the laptop
    this.recent = [];
  }

  /** How far back in time each answer refers to. */
  get lookback() {
    return this.window.length / this.sampleRate / 2;
  }

  push(chunk) {
    const w = this.window;
    w.copyWithin(0, chunk.length);
    w.set(chunk, w.length - chunk.length);
    this.filled = Math.min(w.length, this.filled + chunk.length);

    let sum = 0;
    const tail = Math.min(w.length, this.sampleRate * 0.02);
    for (let i = w.length - Math.floor(tail); i < w.length; i++) sum += w[i] * w[i];
    const level = toDb(Math.sqrt(sum / tail));
    this.#hearRoom(level, chunk.length / this.sampleRate);
    if (this.filled < w.length) return { midi: null, level };

    let midi = null;
    if (level > this.#gate()) {
      const found = detect(w, this.sampleRate);
      if (found) {
        midi = hzToMidi(found.hz);
        if (!this.everything) this.ownVoice = Math.max(level, this.ownVoice);
      }
    }
    return { midi: this.#steady(midi), level };
  }

  #hearRoom(level, seconds) {
    const second = Math.floor(this.seconds);
    this.seconds += seconds;
    if (this.quiet.length === 0 || Math.floor(this.seconds) !== second) {
      this.quiet.push(level);
      if (this.quiet.length > 12) this.quiet.shift();
    }
    const last = this.quiet.length - 1;
    this.quiet[last] = Math.min(this.quiet[last], level);
    this.ownVoice -= (this.music ? 0.1 : 0.3) * seconds; // instrumentals can be long
  }

  #gate() {
    const room = Math.min(...this.quiet);
    const others = this.everything ? -Infinity : this.ownVoice - (this.music ? BELOW_OWN_VOICE_MUSIC_DB : BELOW_OWN_VOICE_DB);
    const quietest = this.music && !this.everything ? QUIETEST_MUSIC_DB : QUIETEST_DB;
    return Math.max(quietest, Math.min(room + ABOVE_ROOM_DB, -40), others);
  }

  // The middle of the last three answers, so one wrong reading never shows.
  #steady(midi) {
    this.recent.push(midi);
    if (this.recent.length > 3) this.recent.shift();
    const heard = this.recent.filter((m) => m !== null).sort((a, b) => a - b);
    if (heard.length < 2) return null;
    return heard.length === 3 ? heard[1] : midi;
  }
}
