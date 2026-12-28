// Works out what key a song is in by listening to it. Nothing here needs the notes
// written down: it counts which of the twelve notes keep turning up.

const FINE = 10; // steps per semitone, so a song tuned a little high or low still fits
const HALF_LIFE = 20; // seconds; songs do change key
const ENOUGH = 3; // seconds of music before it gives an answer
const SUNG_WEIGHT = 0.25; // a singer may be off, so the music counts for more

// How often each note turns up in a major and a minor key (Temperley's counts).
const MAJOR = [0.748, 0.06, 0.488, 0.082, 0.67, 0.46, 0.096, 0.715, 0.104, 0.366, 0.057, 0.4];
const MINOR = [0.712, 0.084, 0.474, 0.618, 0.049, 0.46, 0.105, 0.747, 0.404, 0.067, 0.133, 0.33];
const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];
const MINOR_SCALE = [0, 2, 3, 5, 7, 8, 10];

const mod = (a, n) => ((a % n) + n) % n;

/** The notes in one snapshot of sound: [{ midi, weight }]. `db` is a spectrum in decibels. */
export function notesIn(db, hzPerBin) {
  const from = Math.max(6, Math.floor(100 / hzPerBin));
  const to = Math.min(db.length - 6, Math.ceil(1700 / hzPerBin));
  let top = -Infinity;
  for (let i = from; i < to; i++) top = Math.max(top, db[i]);
  if (top < -100) return [];
  const found = [];
  for (let i = from; i < to; i++) {
    if (db[i] < top - 38 || db[i] <= db[i - 1] || db[i] < db[i + 1]) continue;
    // Sticks out from what is around it, as a note does and a drum doesn't.
    let around = 0;
    for (const d of [-6, -5, -4, 4, 5, 6]) around += db[i + d] / 6;
    if (db[i] - around < 9) continue;
    const bend = db[i - 1] - 2 * db[i] + db[i + 1];
    const at = i + (bend < 0 ? (0.5 * (db[i - 1] - db[i + 1])) / bend : 0);
    found.push({ midi: 69 + 12 * Math.log2((at * hzPerBin) / 440), weight: (db[i] - top + 38) / 38 });
  }
  return found;
}

export class KeyFinder {
  constructor() {
    this.counts = new Float64Array(12 * FINE);
    this.heard = 0; // seconds of evidence
    this.answer = null;
  }

  #fade(seconds) {
    const keep = 0.5 ** (seconds / HALF_LIFE);
    for (let i = 0; i < this.counts.length; i++) this.counts[i] *= keep;
  }

  #count(midi, weight) {
    this.counts[mod(Math.round(midi * FINE), 12 * FINE)] += weight;
  }

  /** A snapshot of the music, standing for this many seconds. */
  music(notes, seconds) {
    this.#fade(seconds);
    if (notes.length < 2) return;
    const total = notes.reduce((s, n) => s + n.weight, 0);
    for (const n of notes) this.#count(n.midi, (n.weight / total) * seconds);
    this.heard += seconds;
    this.answer = null;
  }

  /** A sung note, for when there's little music to go on. */
  sung(midi, seconds) {
    this.#count(midi, seconds * SUNG_WEIGHT);
    this.heard += seconds * SUNG_WEIGHT;
    this.answer = null;
  }

  /** { root, minor, tune, tones }, or null until it has heard enough. `tones` are the notes that fit. */
  get key() {
    if (this.heard < ENOUGH) return null;
    return (this.answer ??= this.#work());
  }

  #work() {
    // Where the notes sit between the piano's: the average, going round the circle.
    let x = 0;
    let y = 0;
    this.counts.forEach((c, i) => {
      x += c * Math.cos((2 * Math.PI * i) / FINE);
      y += c * Math.sin((2 * Math.PI * i) / FINE);
    });
    const tune = Math.atan2(y, x) / (2 * Math.PI);
    const notes = new Array(12).fill(0);
    this.counts.forEach((c, i) => (notes[mod(Math.round(i / FINE - tune), 12)] += c));

    let best = null;
    for (const [minor, usual] of [[false, MAJOR], [true, MINOR]]) {
      for (let root = 0; root < 12; root++) {
        const fit = alike(notes, usual, root);
        if (!best || fit > best.fit) best = { fit, root, minor };
      }
    }
    const tones = (best.minor ? MINOR_SCALE : MAJOR_SCALE).map((d) => (best.root + d) % 12);
    // Songs borrow notes. One the music leans on is right, whatever the scale says.
    const usual = tones.map((t) => notes[t]).sort((a, b) => a - b)[3];
    const borrowed = notes.map((n, t) => ({ n, t })).filter(({ n, t }) => !tones.includes(t) && n > usual).sort((a, b) => b.n - a.n).slice(0, 2);
    return { root: best.root, minor: best.minor, tune, tones: [...tones, ...borrowed.map((b) => b.t)] };
  }
}

function alike(notes, usual, root) {
  const mean = (a) => a.reduce((s, v) => s + v, 0) / 12;
  const mn = mean(notes);
  const mu = mean(usual);
  let top = 0;
  let a = 0;
  let b = 0;
  for (let i = 0; i < 12; i++) {
    const p = notes[(root + i) % 12] - mn;
    const q = usual[i] - mu;
    top += p * q;
    a += p * p;
    b += q * q;
  }
  return top / Math.sqrt(a * b || 1);
}

/** How far a sung note is from the nearest one that fits, in semitones: above 0 is sharp. */
export function offKey(midi, key) {
  let best = 12;
  for (const tone of key.tones) {
    const d = mod(midi - tone - key.tune + 6, 12) - 6;
    if (Math.abs(d) < Math.abs(best)) best = d;
  }
  return best;
}
