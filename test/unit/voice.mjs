// A made-up singing voice: harmonics shaped like a vowel, breath noise, vibrato.
export function voice({ sampleRate = 48000, seconds = 1, midi, vowel = [[700, 110, 1], [1200, 120, 0.5], [2600, 200, 0.2]], gain = 0.2, noise = 0.01, vibrato = 0, seed = 1 }) {
  const at = typeof midi === 'function' ? midi : () => midi;
  const n = Math.round(seconds * sampleRate);
  const out = new Float32Array(n);
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const hz = 440 * 2 ** ((at(t) + vibrato * Math.sin(2 * Math.PI * 5.5 * t) - 69) / 12);
    phase += (2 * Math.PI * hz) / sampleRate;
    let v = 0;
    for (let h = 1; h * hz < 5000; h++) {
      let a = 0.08 / h;
      for (const [f, bw, g] of vowel) a += g / (1 + ((h * hz - f) / bw) ** 2) / Math.sqrt(h);
      v += a * Math.sin(h * phase + h * h * 0.7);
    }
    out[i] = gain * v + noise * rnd();
  }
  return out;
}
export const VOWELS = {
  ah: [[700, 110, 1], [1200, 120, 0.5], [2600, 200, 0.2]],
  ee: [[280, 60, 1], [2300, 150, 0.4], [3000, 200, 0.3]],
  oo: [[320, 60, 1], [800, 100, 0.25], [2400, 200, 0.05]],
};
