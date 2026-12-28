// After the song: the scores, your best moment to hear again, and a line worth another go.
import { Chart } from './chart.js';
import { $, icon, setText } from './dom.js';
import { nameOf } from './live.js';
import { bestBefore, bestMoment, hardestLine, history, lineName } from './moments.js';
import { BOTH } from './plan.js';
import { show } from './screens.js';
import { STEP } from './score.js';
import { results } from './store.js';
import { voicePart } from './takes.js';

const LEAD = 0.9; // seconds of music before the moment
const TAIL = 0.5;
const APART = 0.3; // a little to each side, so two voices are easy to tell apart

export class After {
  /** `acts` has practise(line, who), again(), next(), another() and seeAll(). */
  constructor({ singers, sound, songs, acts }) {
    Object.assign(this, { singers, sound, songs, acts });
    this.sources = [];
    $('replay').addEventListener('click', () => (this.replaying ? this.halt() : this.replay()));
    $('practise').addEventListener('click', () => { this.halt(); acts.practise(this.hard.done.line, this.hard.who); });
    $('sing-again').addEventListener('click', () => { this.halt(); acts.again(); });
    $('next-song').addEventListener('click', () => { this.halt(); if (this.songs.next()) acts.next(); else acts.another(); });
    $('after-another').addEventListener('click', () => { this.halt(); acts.another(); });
    $('see-all').addEventListener('click', () => { this.halt(); acts.seeAll(); });
  }

  /** `song` is everything the stage knows about the song just sung. */
  open(song) {
    this.song = song;
    this.practised = new Set();
    this.parts = null;
    this.best = bestMoment(song.scorer.marks);
    const { entry, scores, mode, alone } = song;
    this.names = this.singers.map(nameOf);
    this.before = results.get();
    this.lone = alone ? song.lone : null;
    const [a, b] = scores;
    const won = mode === 'battle' && !alone && a !== null && b !== null;
    setText($('after-song'), entry.song);
    setText($('after-artist'), entry.artist);
    [0, 1].forEach((i) => {
      $(`after-voice${i}`).style.visibility = alone && i !== this.lone ? 'hidden' : '';
      setText($(`after-name${i}`), `${this.names[i]}${won && scores[i] > scores[1 - i] ? ' wins' : ''}`);
      setText($(`after-value${i}`), String(scores[i] ?? '–'));
      $(`after-unit${i}`).hidden = scores[i] === null;
    });
    const { together } = song.scorer;
    $('after-together').hidden = alone || together === null;
    setText($('after-pair'), won && a === b ? 'A dead heat' : `${together}%`);
    setText($('after-pair-note'), won && a === b ? `${together}% in tune together` : 'in tune together');
    $('after-slot').hidden = !song.video;
    $('moment').hidden = !this.best;
    $('nothing-heard').hidden = Boolean(this.best) || scores.some((s) => s !== null);
    if (this.best) {
      const { line } = this.best.done;
      setText($('moment-who'), this.best.who === BOTH || alone ? 'Your best moment' : `${this.names[this.best.who]}’s best moment`);
      setText($('moment-text'), lineName(line));
      this.page = { from: line.start - 0.05, to: line.end + 0.1, lines: [line] };
      this.voices = [0, 1].map((i) => (this.best.who === BOTH || this.best.who === i ? this.#points(i, line) : []));
      $('moment-lines').setAttribute('aria-label', `The pitch of ${this.best.who === BOTH ? 'both voices' : 'the voice'} during ${lineName(line)}`);
    }
    this.shownAt = performance.now();
    this.back();
  }

  /** Shows the screen again, after practising or looking at the history. */
  back(practised = null) {
    if (practised) this.practised.add(practised);
    this.hard = hardestLine(this.song.scorer.marks, this.practised);
    $('practise').hidden = !this.hard;
    setText($('worst-text'), this.hard ? lineName(this.hard.done.line) : this.song.scorer.marks.some((m) => m.marks.some((x) => x !== null)) ? (this.practised.size ? 'That’s all the tricky ones' : 'Every line went well') : 'Nothing to practise yet');
    this.tally();
    show('after');
    this.chart ??= new Chart($('moment-lines'));
    this.#look(false);
    this.paint();
  }

  /** Their record so far. Called again once this song has been added to it. */
  tally() {
    const { entry, alone } = this.song;
    if (alone) {
      const best = bestBefore(this.before, this.singers[this.lone].name, entry.song, entry.artist);
      setText($('tally-name'), 'Your best on this song');
      setText($('tally-text'), best === null ? 'First time' : `${best}%`);
    } else {
      const { wins } = history(results.get(), this.names);
      setText($('tally-name'), 'Songs won so far');
      setText($('tally-text'), wins[0] + wins[1] ? this.names.map((n, i) => `${n} ${wins[i]}`).join(', ') : 'No battles yet');
    }
  }

  #points(i, line) {
    const out = [];
    const { sung } = this.song.scorer;
    for (let k = Math.max(0, Math.floor((line.start - 0.1) / STEP)); k * STEP < line.end + 0.1; k++) if (sung[i][k] !== undefined) out.push({ t: k * STEP, m: sung[i][k] });
    return out;
  }

  /* ---------- playing it back ---------- */

  // Lines the voices up once. It takes a moment, so it happens just after the screen appears.
  #ready() {
    if (this.parts) return this.parts;
    const { ctx } = this.sound;
    const { scorer, clock, takes } = this.song;
    const { line } = this.best.done;
    const from = Math.max(0, line.start - 0.4);
    const seconds = line.end + TAIL - from;
    const played = clock.playedAt(line.start);
    this.parts = [];
    if (played === null) return this.parts;
    // Page time to the audio clock's time.
    const began = ctx.currentTime - (performance.now() - played) / 1000 - (line.start - from);
    for (const i of this.best.who === BOTH ? [0, 1] : [this.best.who]) {
      const guess = Math.max(0, (this.singers[i].voiceMs ?? 150) / 1000);
      const part = voicePart({ take: takes[i], began, from, seconds, voiceAt: (t) => scorer.voiceAt(i, t), guess });
      if (!part) continue;
      const buffer = ctx.createBuffer(1, part.samples.length, takes[i].rate);
      buffer.copyToChannel(part.samples, 0);
      this.parts.push({ i, buffer, from, late: part.late });
    }
    return this.parts;
  }

  replay() {
    if (!this.best) return;
    const { player } = this.song;
    this.#ready();
    this.replaying = 'soon';
    this.asked = performance.now();
    this.start = Math.max(0, this.best.done.line.start - LEAD);
    player.rate = 1;
    player.seek(this.start);
    player.play();
    this.#look(true);
  }

  halt() {
    if (!this.replaying) return;
    this.replaying = null;
    this.song.player.pause();
    for (const s of this.sources) { try { s.stop(); } catch { /* it had finished */ } }
    this.sources = [];
    this.#look(false);
  }

  #sing(t) {
    const { ctx } = this.sound;
    const out = new GainNode(ctx, { gain: 1 });
    const limit = new DynamicsCompressorNode(ctx, { threshold: -8, ratio: 12, attack: 0.003, release: 0.1 });
    out.connect(limit).connect(ctx.destination);
    for (const { i, buffer, from } of this.parts) {
      const node = new AudioBufferSourceNode(ctx, { buffer });
      node.connect(new StereoPannerNode(ctx, { pan: this.parts.length > 1 ? (i ? APART : -APART) : 0 })).connect(out);
      // What starts now is heard a moment later, by when the song has moved on.
      const into = t + (ctx.outputLatency || ctx.baseLatency || 0) - from;
      if (into >= 0) node.start(0, into);
      else node.start(ctx.currentTime - into);
      this.sources.push(node);
    }
  }

  #look(playing) {
    $('replay').setAttribute('aria-label', playing ? 'Stop' : 'Play your best moment');
    $('replay').replaceChildren(icon(playing ? 'halt' : 'play'));
    this.drawn = null;
  }

  frame(now) {
    if (!this.best) return;
    const { player, guide, step, key } = this.song;
    const { line } = this.best.done;
    if (!this.parts && now - this.shownAt > 400) this.#ready();
    let t = null;
    if (this.replaying) {
      t = player.time;
      const there = player.playing && t > this.start - 0.3 && t < line.end + TAIL + 0.5;
      if (this.replaying === 'soon') {
        // Let the player settle first, then join it.
        if (there && t > Math.min(line.start - 0.45, this.start + 0.4)) { this.#sing(t); this.replaying = 'on'; }
        else if (now - this.asked > 9000) return this.halt();
        else t = null;
      } else if (t >= line.end + TAIL || !player.playing) return this.halt();
    }
    if (t === null && this.drawn === this.chart.fits) return;
    this.drawn = t === null ? this.chart.fits : null;
    this.chart.drawGuide(this.page, t, this.voices, { step: step ?? 0, key: guide ? null : key, edge: 10 });
  }

  paint() {
    if ($('after').hidden) return;
    const next = this.songs.next();
    setText($('next-song'), next ? `Next: ${next.song}` : 'Choose another song');
    $('after-another').hidden = !next;
  }
}
