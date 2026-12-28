// Measures how long a voice takes from the phone's microphone to the speakers.
//
// The laptop plays a short chirp. The phone hears it like a voice and sends it
// back. The time between playing the chirp and getting it back is the same trip a
// voice makes: microphone, phone, Wi-Fi, laptop, speakers. A steady note follows
// each chirp, to time how far behind the pitch lines run.

export const NOTE_MIDI = 81; // A5, 880 Hz
const CHIRP_S = 0.05;
const NOTE_AFTER_S = 0.09;
const NOTE_S = 0.22;
const SEARCH_S = 0.7;
const CLEAR_MATCH = 0.3;

export function chirp(sampleRate) {
  const n = Math.round(CHIRP_S * sampleRate);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const phase = 2 * Math.PI * (1200 * t + ((3600 - 1200) / (2 * CHIRP_S)) * t * t);
    out[i] = Math.sin(phase) * Math.sin((Math.PI * i) / n) ** 2;
  }
  return out;
}

export function probe(sampleRate) {
  const out = new Float32Array(Math.round((NOTE_AFTER_S + NOTE_S) * sampleRate));
  out.set(chirp(sampleRate).map((v) => v * 0.6));
  const from = Math.round(NOTE_AFTER_S * sampleRate);
  const n = out.length - from;
  for (let i = 0; i < n; i++) {
    const edge = Math.min(1, i / (0.008 * sampleRate), (n - i) / (0.02 * sampleRate));
    out[from + i] = 0.35 * edge * Math.sin((2 * Math.PI * 880 * i) / sampleRate);
  }
  return out;
}
probe.noteAfter = NOTE_AFTER_S;

/** Where `shape` best matches inside `sound`: { at, match }, match from 0 to 1. */
export function find(sound, shape) {
  let shapeEnergy = 0;
  for (const v of shape) shapeEnergy += v * v;
  let energy = 0;
  for (let i = 0; i < shape.length; i++) energy += sound[i] * sound[i];
  let at = 0;
  let match = 0;
  for (let lag = 0; lag + shape.length < sound.length; lag++) {
    let sum = 0;
    for (let i = 0; i < shape.length; i++) sum += sound[lag + i] * shape[i];
    const score = Math.abs(sum) / Math.sqrt(shapeEnergy * Math.max(energy, 1e-7));
    if (score > match) {
      match = score;
      at = lag;
    }
    energy += sound[lag + shape.length] ** 2 - sound[lag] ** 2;
  }
  return { at, match };
}

export function median(list) {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Keeps what came back on one voice while the chirps play. */
export class Listener {
  constructor(sampleRate, seconds) {
    this.sampleRate = sampleRate;
    this.sound = new Float32Array(Math.ceil(sampleRate * seconds));
    this.first = null;
  }

  add({ end, samples }) {
    const start = end - samples.length;
    this.first ??= start;
    const at = start - this.first;
    if (at >= 0 && at + samples.length <= this.sound.length) this.sound.set(samples, at);
  }

  /** `played` holds the frame at which each chirp was played. Gives { ms, heard } or null. */
  result(played) {
    if (this.first === null) return null;
    const shape = chirp(this.sampleRate);
    const lags = [];
    for (const frame of played) {
      const from = Math.round(frame - this.first);
      if (from < 0) continue;
      const part = this.sound.subarray(from, from + Math.round(SEARCH_S * this.sampleRate));
      if (part.length < shape.length * 2) continue;
      const { at, match } = find(part, shape);
      if (match > CLEAR_MATCH) lags.push((at / this.sampleRate) * 1000);
    }
    const middle = median(lags);
    if (middle === null) return null;
    // Only count chirps that agree with each other.
    const agreeing = lags.filter((l) => Math.abs(l - middle) < 30);
    if (agreeing.length < 3) return null;
    return { ms: Math.round(median(agreeing)), heard: agreeing.length };
  }
}
