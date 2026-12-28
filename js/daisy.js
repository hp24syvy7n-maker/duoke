// A song that comes with Duoke, notes and all: the chorus of "Daisy Bell" (Harry Dacre, 1892).
// The music is made here, in the browser, so there's nothing to download.
import { lineOf } from './notes.js';

export const DAISY = { file: 'built-in:daisy', song: 'Daisy Bell', artist: 'Harry Dacre', duet: true };

const BEAT = 60 / 152;
const INTRO = 12; // beats
const VERSE = 96;
const ROUNDS = 2;
const END = 5;
DAISY.seconds = Math.round((INTRO + VERSE * ROUNDS + END) * BEAT);

// Each syllable, how many beats it lasts, and its note (D4 is 62). "_" is a rest.
const LINES = [
  'Dai:3:74 sy,_:3:71 Dai:3:67 sy,:3:62',
  'give_:1:64 me_:1:66 your_:1:67 an:2:64 swer,_:1:67 do:5:62 _:1',
  'I’m_:3:69 half_:3:74 cra:3:71 zy,:3:67',
  'all_:1:64 for_:1:66 the_:1:67 love_:2:69 of_:1:71 you:5:69',
  'It_:1:71 won’t_:1:72 be_:1:71 a_:1:69 sty:2:74 lish_:1:71 mar:1:69 riage,:4:67',
  'I_:1:69 can’t_:2:71 af:1:67 ford_:2:64 a_:1:67 car:1:64 riage,:4:62',
  'but_:1:62 you’ll_:2:67 look_:1:71 sweet_:2:69 up:1:62 on_:2:67 the_:1:71 seat:1:69',
  'of_:1:71 a_:1:72 bi:1:74 cy:1:71 cle_:1:67 built_:2:69 for_:1:62 two:5:67 _:1',
];
// Who sings each line in a duet, the first and second time round. 2 is both.
const PARTS = [[0, 0, 1, 1, 0, 1, 2, 2], [1, 1, 0, 0, 2, 2, 2, 2]];
const CHORDS = 'G G G G C C G G D G G Em A A D D D G G G G C G G G D G D G D G G'.split(' ');
const SHAPES = { G: [43, 59, 62, 67], C: [48, 60, 64, 67], D: [50, 60, 66, 69], Em: [40, 59, 64, 67], A: [45, 61, 64, 67] };

export function daisyLines() {
  const lines = [];
  let beat = INTRO;
  for (const parts of PARTS) {
    LINES.forEach((row, i) => {
      const notes = [];
      for (const piece of row.split(' ')) {
        const [text, beats, midi] = piece.split(':');
        if (midi) notes.push({ text: text.replace('_', ' '), midi: Number(midi), start: beat * BEAT, end: (beat + Number(beats) - 0.08) * BEAT });
        beat += Number(beats);
      }
      lines.push(lineOf(notes, parts[i]));
    });
  }
  return lines;
}

let made = null;
export function daisyFile() {
  return (made ??= render());
}

async function render() {
  const rate = 32000;
  const ctx = new OfflineAudioContext(1, Math.ceil((INTRO + VERSE * ROUNDS + END + 2) * BEAT * rate), rate);
  const out = ctx.createDynamicsCompressor();
  out.connect(ctx.destination);
  const wave = (parts) => ctx.createPeriodicWave(new Float32Array(parts.length + 1), Float32Array.from([0, ...parts]));
  const piano = wave([1, 0.45, 0.28, 0.12, 0.09, 0.05]);
  const box = wave([1, 0.05, 0.25, 0.02, 0.06]);
  const play = (midi, beat, beats, loud, sound) => {
    const at = beat * BEAT;
    const stop = at + beats * BEAT + 0.25;
    const osc = new OscillatorNode(ctx, { frequency: 440 * 2 ** ((midi - 69) / 12) });
    osc.setPeriodicWave(sound);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(loud, at + 0.008);
    g.gain.exponentialRampToValueAtTime(loud * 0.3, at + beats * BEAT);
    g.gain.exponentialRampToValueAtTime(0.0005, stop);
    osc.connect(g).connect(out);
    osc.start(at);
    osc.stop(stop);
  };
  const bar = (name, beat) => {
    const [bass, ...rest] = SHAPES[name];
    play(bass, beat, 1.6, 0.3, piano);
    for (const n of rest) for (const b of [1, 2]) play(n, beat + b, 0.55, 0.09, piano);
  };
  ['G', 'Em', 'A', 'D'].forEach((c, i) => bar(c, i * 3));
  for (let r = 0; r < ROUNDS; r++) CHORDS.forEach((c, i) => bar(c, INTRO + r * VERSE + i * 3));
  for (const n of SHAPES.G) play(n, INTRO + ROUNDS * VERSE, 4, 0.14, piano);
  // A music box picks out the tune, quietly.
  for (const l of daisyLines()) for (const n of l.notes) play(n.midi + 12, n.start / BEAT, (n.end - n.start) / BEAT, 0.05, box);
  return new File([wav(await ctx.startRendering())], 'Daisy Bell.wav', { type: 'audio/wav' });
}

function wav(buffer) {
  const x = buffer.getChannelData(0);
  let top = 0;
  for (const v of x) top = Math.max(top, Math.abs(v));
  const view = new DataView(new ArrayBuffer(44 + x.length * 2));
  const word = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF'); view.setUint32(4, 36 + x.length * 2, true); word(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, buffer.sampleRate, true); view.setUint32(28, buffer.sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); word(36, 'data'); view.setUint32(40, x.length * 2, true);
  x.forEach((v, i) => view.setInt16(44 + i * 2, (v / top) * 26000, true));
  return view.buffer;
}
