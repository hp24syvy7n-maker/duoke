// Keeps each voice while a song is sung, so its best moment can be played back.
// It stays in this page's memory only, and goes when the next song starts.
import { tap } from './link.js';
import { detect, hzToMidi } from './pitch.js';
import { STEP } from './score.js';

const LONGEST = 12 * 60; // seconds
const MOST_LATE = 0.6; // a voice never takes longer than this to reach the laptop
const HOP = 0.02;
const WINDOW = 0.0427;
const QUIET = 0.2; // of the loudest singing: below this it's the room
const LOUDNESS = 0.14; // both voices are brought to the same level
const MOST_GAIN = 25;

export class Take {
  constructor(ctx) {
    this.ctx = ctx;
    this.rate = ctx.sampleRate / 2; // plenty for a voice, and half the memory
    this.pieces = []; // { at, samples }, oldest first
    this.on = false;
    this.source = null;
  }

  /** Records from this source. Call it again whenever the phone may have reconnected. */
  follow(source) {
    if (source === this.source) return;
    this.#unplug();
    this.source = source;
    if (!source) return;
    tap(this.ctx, source, (p) => this.on && this.#keep(p)).then((stop) => {
      if (this.source === source) this.off = stop;
      else quietly(stop);
    }).catch(() => {});
  }

  #unplug() {
    if (this.off) quietly(this.off);
    this.off = null;
  }

  stop() {
    this.on = false;
    this.#unplug();
    this.source = null;
  }

  #keep({ end, samples }) {
    const half = new Int16Array(samples.length / 2);
    for (let i = 0; i < half.length; i++) half[i] = Math.max(-32767, Math.min(32767, (samples[2 * i] + samples[2 * i + 1]) * 16383));
    this.pieces.push({ at: (end - samples.length) / this.ctx.sampleRate, samples: half });
    if (this.pieces.length * half.length > LONGEST * this.rate) this.pieces.splice(0, 500);
  }

  /** The sound from `from`, in the audio clock's seconds. Anything missing is silence. */
  slice(from, seconds) {
    const out = new Float32Array(Math.round(seconds * this.rate));
    let i = this.pieces.findIndex((p) => p.at + p.samples.length / this.rate > from);
    for (; i >= 0 && i < this.pieces.length && this.pieces[i].at < from + seconds; i++) {
      const at = Math.round((this.pieces[i].at - from) * this.rate);
      this.pieces[i].samples.forEach((v, k) => { if (at + k >= 0 && at + k < out.length) out[at + k] = v / 32768; });
    }
    return out;
  }
}

const quietly = (act) => { try { act(); } catch { /* the phone has already gone */ } };

/**
 * How many seconds the sound runs behind the singing. The phone's pitch readings carry the
 * true time, so slide one along the other until they agree. `sung(t)` gives the note at `t`
 * seconds into the sound, or null. Returns null if they never agree.
 */
export function lateness(samples, rate, seconds, sung) {
  const size = Math.round(WINDOW * rate);
  const frames = [];
  for (let i = 0; i + size <= samples.length; i += Math.round(HOP * rate)) {
    const x = samples.subarray(i, i + size);
    frames.push({ x, level: Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / size) });
  }
  const loud = frames.map((f) => f.level).sort((a, b) => a - b)[Math.floor(frames.length * 0.9)] ?? 0;
  const heard = frames.map(({ x, level }) => {
    const found = level > Math.max(1e-4, loud * QUIET) ? detect(x, rate) : null;
    return found ? hzToMidi(found.hz) : null;
  });
  const wanted = [];
  for (let t = 0; t < seconds; t += HOP) wanted.push(sung(t));
  const voiced = wanted.filter((m) => m !== null).length;
  if (voiced < 15) return null;
  const middle = WINDOW / 2 / HOP;
  let best = { score: -Infinity, late: 0 };
  for (let late = 0; late <= MOST_LATE; late += HOP / 4) {
    let score = 0;
    wanted.forEach((m, k) => {
      const h = heard[Math.round(k + late / HOP - middle)] ?? null;
      if (m === null) score -= h === null ? 0 : 0.3; // music, or the other singer
      else if (h === null) score -= 0.5;
      else score += Math.abs(h - m) < 0.6 ? 1 - Math.abs(h - m) / 2 : -0.5;
    });
    if (score > best.score + 1e-9) best = { score, late, until: late };
    else if (Math.abs(score - best.score) < 1e-9) best.until = late;
  }
  return best.score > voiced * 0.35 ? (best.late + best.until) / 2 : null;
}

/**
 * One singer's part, ready to play: in time with the song, brought up to the same loudness,
 * and silent wherever they weren't singing, so the room's echo of the music doesn't build up.
 * `began` is when `from` was played, in the audio clock's seconds. Returns null if there's no voice.
 */
export function voicePart({ take, began, from, seconds, voiceAt, guess = 0.15 }) {
  const sung = (t) => voiceAt(from + t);
  const all = take.slice(began, seconds + MOST_LATE);
  const late = lateness(all, take.rate, seconds, sung) ?? guess;
  const shift = Math.round(late * take.rate);
  const x = all.slice(shift, shift + Math.round(seconds * take.rate));

  // Open a little before each note and close a little after, bridging the consonants.
  const slots = Math.ceil(seconds / STEP);
  const open = new Uint8Array(slots);
  for (let i = 0; i < slots; i++) {
    if (sung(i * STEP) === null) continue;
    for (let k = Math.max(0, i - 8); k < Math.min(slots, i + 10); k++) open[k] = 1;
  }
  let sum = 0;
  let n = 0;
  for (let i = 0; i < x.length; i++) if (sung(i / take.rate) !== null) { sum += x[i] * x[i]; n++; }
  if (!n) return null;
  const gain = Math.min(MOST_GAIN, LOUDNESS / Math.max(1e-5, Math.sqrt(sum / n)));
  const ease = 1 / (0.02 * take.rate);
  let level = 0;
  for (let i = 0; i < x.length; i++) {
    level += ((open[Math.floor(i / take.rate / STEP)] ?? 0) - level) * ease;
    x[i] *= level * gain;
  }
  return { samples: x, late };
}
