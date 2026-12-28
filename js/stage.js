// The singing screen: the video or music, both pitch lines, the words, the scores, and pause.
// It also looks after the player and the sound while you look back at a song or practise a line.
import { After } from './after.js';
import { Battle, OPEN_POWERS, POWERS } from './battle.js';
import { Board } from './board.js';
import { Chart } from './chart.js';
import { DAISY } from './daisy.js';
import { $, clock, FILE_KEYS, keyPicker, setText } from './dom.js';
import { rangeHeard } from './fit.js';
import { KeyFinder, notesIn, offKey } from './key.js';
import { Lines } from './lines.js';
import { Lateness, nameOf } from './live.js';
import { BOTH, moved, openAt, openLine, pages, planSong } from './plan.js';
import { FilePlayer, YouTubePlayer } from './players.js';
import { NAMES as NOTES } from './pitch.js';
import { Practice } from './practice.js';
import { isShown, show } from './screens.js';
import { mod12, noteAt, Scorer, STEP } from './score.js';
import { levels, results, shifts, sung } from './store.js';
import { Take } from './takes.js';
import { SongClock, sungAt } from './timing.js';
import { keysOf } from './titles.js';
import { findWords } from './words.js';

const COUNTS_AS_SUNG = 45; // seconds
const TAP_LATE = 0.2; // people press a moment after they hear
const LISTEN_EVERY = 150; // ms
const SUNG_WELL = 75; // a score that says how high and low a song really goes
const OPEN_LINE = 8; // seconds to practise when there are no words to go by
const HAS_WORDS = /karaoke|lyric|sing.?along|カラオケ|노래방|伴奏|字幕/i;

export class Stage {
  /** `sound` has ctx and speakers once they exist; `leave` goes back to the songs, `seeAll(back)` to the history. */
  constructor({ singers, sound, songs, leave, seeAll }) {
    Object.assign(this, { singers, sound, songs, leave });
    this.practice = new Practice(singers);
    this.after = new After({ singers, sound, songs, acts: {
      practise: (line, who) => this.practise(line, who, () => this.after.back(line)),
      again: () => this.restart(),
      next: () => this.songs.start(this.songs.next()),
      another: () => this.close(),
      seeAll: () => seeAll(() => this.after.back()),
    } });
    this.lines = new Lines();
    this.board = new Board(singers);
    this.late = new Lateness();
    this.ears = new Map(); // listening for the key, by where the sound comes from
    this.run = 0; // counts players, so an old one's messages are ignored
    this.player = null;
    for (const s of singers) s.onNote = (i, p) => this.#hear(i, p);

    $('pause').addEventListener('click', () => this.pause());
    $('carry-on').addEventListener('click', () => (this.over ? this.songs.start(this.songs.next()) : this.player?.play()));
    $('again').addEventListener('click', () => this.restart());
    $('practise-this').addEventListener('click', () => this.practiseThis());
    $('another').addEventListener('click', () => this.close());
    $('starts-now').addEventListener('click', () => this.wordsStartNow());
    $('no-start').addEventListener('click', () => { this.askStart = false; this.paint(); });
    $('words-switch').addEventListener('click', () => this.setWords(!this.wordsOn));
    $('words-again').addEventListener('click', () => this.setWords(true, true));
    for (const [id, by] of [['timing-less', -20], ['timing-more', 20]]) {
      $(id).addEventListener('click', () => {
        levels.set({ timing: Math.max(-200, Math.min(300, levels.get().timing + by)) });
        this.paint();
      });
    }
    $('music').addEventListener('input', () => {
      const music = Number($('music').value);
      levels.set({ music });
      if (this.player) this.player.volume = music;
    });
    $('hear').addEventListener('click', () => { sound.speakers.set({ on: !sound.speakers.on }); this.paint(); });
    $('hear-volume').addEventListener('input', () => {
      const voices = Number($('hear-volume').value);
      levels.set({ voices });
      sound.speakers.set({ volume: voices / 100 });
    });
    document.addEventListener('keydown', (e) => {
      if ($('singing').hidden || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Enter' && !$('line-start').hidden) { e.preventDefault(); this.wordsStartNow(); return; }
      if (e.key !== ' ' || e.target.closest?.('button, input')) return;
      e.preventDefault();
      if (this.stopped) $('carry-on').click();
      else this.pause();
    });
  }

  open(entry) {
    this.entry = entry;
    // With one phone there's nobody to share with, so that singer gets every line.
    this.alone = this.#oneHere();
    this.mode = this.alone ? 'battle' : (entry.mode ?? 'duet');
    this.keys = entry.file ? FILE_KEYS : keysOf(entry.takes);
    this.keyAt = Math.max(0, this.keys.findIndex((k) => (entry.file ? k.step === entry.step : k.label === entry.keyLabel)));
    this.unplayable = new Set();
    this.counted = false;
    this.words = undefined; // still looking
    this.wordsOn = null; // decided once the video is known
    this.askStart = true;
    show('singing');
    this.chart ??= new Chart($('lines'));
    setText($('sing-song'), entry.song);
    setText($('sing-artist'), entry.artist);
    $('music').value = levels.get().music;
    $('hear-volume').value = Math.round(this.sound.speakers.volume * 100);
    this.#load();
    this.#findWords(entry);
    this.#stayAwake();
    this.opened = true;
    if (!this.drawing) this.#frame();
  }

  #oneHere() {
    return this.singers.filter((s) => s.here).length === 1;
  }

  close() {
    this.leaveFor(this.leave);
  }

  /** Finishes with the song, if there is one, and goes somewhere else. */
  leaveFor(go) {
    this.run++;
    this.opened = false;
    this.player?.stop();
    this.player = null;
    this.takes?.forEach((t) => t.stop());
    this.takes = null; // nobody's voice is kept once the song is left
    this.after.song = null;
    this.#place();
    this.#tellPhones();
    this.awake?.release().catch(() => {});
    this.awake = null;
    go();
  }

  pause() {
    this.player?.pause();
    this.#stop(true);
  }

  restart() {
    this.over = false;
    this.counted = false;
    this.#afresh(this.finder); // the key is still the same
    this.#findPlace(0);
    show('singing');
    this.#stop(false);
    this.#goTo(0);
    this.player?.play();
  }

  // The player can go on reporting the old place for a moment, which must not be taken for singing.
  #goTo(t) {
    this.going = { t, since: null };
    this.player?.seek(t);
  }

  /* ---------- practising a line ---------- */

  practise(line, who, done) {
    this.#stop(true);
    this.practice.open({
      player: this.player, line, who, done: () => { this.#tellPhones(); done(); },
      key: this.finder.key, step: this.step, alone: this.alone, video: this.hasVideo,
    });
    this.#tellPhones();
  }

  /** From pause: the line being sung, or the one just finished. */
  practiseThis() {
    const at = this.player.time;
    const line = this.#lineToPractise(at);
    if (!line) return;
    const who = this.alone ? this.singers.findIndex((s) => s.here) : this.plan ? this.#who(line) : line.who;
    this.practise(line, Math.max(0, who), () => {
      show('singing');
      this.#goTo(at);
      this.#stop(true);
    });
  }

  #lineToPractise(t) {
    if (!this.plan) return t < 3 ? null : { start: Math.max(0, t - OPEN_LINE), end: t, who: this.mode === 'relay' ? this.line(this.#lineAt(t - 1)).who : BOTH, open: true };
    const n = this.#lineAt(t);
    return this.plan[n] && this.plan[n].start < t + 0.5 ? this.plan[n] : (this.plan[n - 1] ?? this.plan[n]);
  }

  async #load(note = '') {
    const { entry } = this;
    const run = ++this.run;
    const mine = (act) => (...a) => run === this.run && act(...a);
    this.player?.stop();
    this.player = null;
    this.over = false;
    this.started = false;
    this.#afresh();
    this.#stop(false);
    setText($('sing-trouble'), note);
    const on = {
      state: mine((state) => {
        if (!isShown('singing')) return; // looking back, or practising
        if (state === 'playing') {
          this.started = true;
          this.over = false;
          setText($('sing-trouble'), '');
        }
        if (state !== 'waiting') this.#stop(state === 'paused');
      }),
      end: mine(() => {
        if (this.practice.on) this.practice.ended();
        else if (isShown('singing')) this.#finish();
        else this.after.halt();
      }),
      trouble: mine((message) => this.#cannotPlay(message)),
    };
    let player;
    if (entry.file) {
      const file = await this.songs.fileOf(entry.file);
      if (run !== this.run) return;
      if (!file) return this.#cannotPlay('That file isn’t in this browser any more. Add it again.');
      this.#showVideo(file.type.startsWith('video'));
      this.take = { id: entry.file };
      player = new FilePlayer($('player'), file, on, this.sound.ctx, this.keys[this.keyAt].step);
    } else {
      this.#showVideo(true);
      this.take = this.keys[this.keyAt].takes.find((t) => !this.unplayable.has(t.id));
      player = new YouTubePlayer($('player'), this.take.id, on);
      setTimeout(mine(() => this.started || setText($('sing-trouble'), 'Press play on the video to start')), 7000);
    }
    this.player = player;
    this.#tellPhones();
    player.volume = levels.get().music;
    this.#placeWords();
  }

  #showVideo(on) {
    this.hasVideo = on;
    $('singing').classList.toggle('sound', !on);
  }

  // The video can't move around the page without starting over, so it floats over whichever
  // space the screen has left for it.
  #place() {
    const slot = this.player && this.hasVideo ? [...document.querySelectorAll('.slot')].find((s) => s.getClientRects().length) : null;
    const box = slot?.getBoundingClientRect();
    const at = box ? `${box.left}|${box.top}|${box.width}|${box.height}` : '';
    if (at === this.placed) return;
    this.placed = at;
    const { style } = $('player');
    style.visibility = box ? 'visible' : 'hidden';
    if (box) Object.assign(style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
  }

  #cannotPlay(message) {
    if (!isShown('singing')) show('singing');
    this.practice.on = false;
    this.unplayable.add(this.take?.id);
    if (!this.entry.file && this.keys[this.keyAt].takes.some((t) => !this.unplayable.has(t.id))) {
      return this.#load('That video wouldn’t play here. Trying another.');
    }
    this.failed = message;
    this.over = true;
    this.#stop(true);
  }

  get playing() {
    return Boolean(this.player) && (this.practice.on || !this.stopped);
  }

  // The phones listen differently during a song, so the music isn't taken for a voice.
  #tellPhones() {
    if (this.told === this.playing) return;
    this.told = this.playing;
    for (const s of this.singers) s.send({ k: 'music', on: this.told });
  }

  #stop(stopped) {
    this.stopped = stopped;
    if (!stopped) this.failed = '';
    this.#tellPhones();
    this.paint();
  }

  #count() {
    if (this.counted) return;
    this.counted = true;
    const { song, artist, takes, keyLabel, found, file, seconds } = this.entry;
    sung.add({ song, artist, takes, keyLabel, found, file, seconds });
  }

  #finish() {
    this.over = true;
    this.#count();
    this.#judge(Infinity);
    this.takes.forEach((t) => t.stop());
    const { entry, scorer, mode, alone } = this;
    // Someone who never sang has no score, rather than a bad one.
    const sang = (i) => scorer.sung[i].filter((m) => m !== null && m !== undefined).length * STEP > 1;
    const scores = [0, 1].map((i) => (sang(i) ? scorer.total(i) : null)).map((v) => (v === null ? null : Math.round(v)));
    const lone = Math.max(0, this.singers.findIndex((s, i) => scores[i] !== null || (s.here && scores[1 - i] === null)));
    this.#stop(true);
    // Shown first, so what it says about earlier songs doesn't include this one's score.
    this.after.open({ entry, scorer, mode, alone, lone, scores, step: this.step, key: this.finder.key, guide: this.guide, clock: this.clock, takes: this.takes, player: this.player, video: this.hasVideo });
    if (scores.every((v) => v === null)) return;
    const { song, artist, file } = entry;
    results.add({ song, artist, file, mode: alone ? 'alone' : mode, names: this.singers.map((s) => s.name), scores, together: scorer.together, notes: Boolean(this.guide) });
    this.after.tally();
    if (!this.guide && this.step !== null) {
      const heard = rangeHeard([0, 1].map((i) => (scores[i] >= SUNG_WELL ? scorer.sung[i].filter((m) => m !== null && m !== undefined) : [])), this.step);
      if (heard) this.songs.learn(entry, heard);
    }
  }

  async #stayAwake() {
    this.awake ??= await navigator.wakeLock?.request('screen').catch(() => null);
  }

  /* ---------- key ---------- */

  /** How far the notes have moved, or null if a video only says "lower". */
  get step() {
    return this.entry.file ? this.entry.step : this.keys[this.keyAt].step;
  }

  setKey(at) {
    this.keyAt = at;
    if (this.entry.file) {
      this.entry.step = this.keys[at].step;
      this.player?.setSteps(this.entry.step);
      this.finder = new KeyFinder();
      this.paint();
    } else {
      this.entry.keyLabel = this.keys[at].label;
      this.#load();
    }
  }

  // Listens to the song itself. For a video that means through the phones, while nobody sings.
  #listen(now) {
    if (this.guide || now - (this.listened ?? 0) < LISTEN_EVERY) return;
    this.listened = now;
    const from = this.player.music ? [this.player.music] : this.singers.filter((s) => s.source && s.here && !s.muted && !s.points.some((p) => p.m !== null && p.t > now - 700)).map((s) => s.source);
    for (const node of from) {
      let ear = this.ears.get(node);
      if (!ear) {
        ear = new AnalyserNode(this.sound.ctx, { fftSize: 16384, smoothingTimeConstant: 0 });
        ear.bins = new Float32Array(ear.frequencyBinCount);
        node.connect(ear);
        this.ears.set(node, ear);
        continue; // it has heard nothing yet
      }
      ear.getFloatFrequencyData(ear.bins);
      this.finder.music(notesIn(ear.bins, this.sound.ctx.sampleRate / ear.fftSize), LISTEN_EVERY / 1000 / from.length);
    }
    for (const node of this.ears.keys()) if (node !== this.player.music && !this.singers.some((s) => s.source === node)) this.ears.delete(node);
  }

  /* ---------- words, parts and scores ---------- */

  async #findWords(entry) {
    const notes = this.songs.notesOf(entry);
    const lines = notes ?? (await findWords(entry).catch(() => null))?.lines ?? null;
    if (entry !== this.entry) return;
    this.words = lines;
    if (lines) setText($('first-line'), `“${lines[0].text}”`);
    this.#placeWords();
  }

  // Your own files start where the words expect. Videos have intros of any length.
  #placeWords() {
    if (!this.take || this.words === undefined) return this.paint();
    // Karaoke videos show their own words, but not whose line it is.
    this.wordsOn ??= Boolean(this.entry.file || this.words?.[0].notes) || this.mode !== 'battle' || !HAS_WORDS.test(this.take.title);
    this.shift = shifts.get(this.take.id) ?? (this.entry.file ? 0 : null);
    this.#plan();
  }

  #plan() {
    const ready = this.words && this.shift !== null;
    let lines = ready ? moved(this.words, this.shift) : null;
    if (lines?.[0].notes && this.step === null) lines = lines.map(({ notes, ...l }) => l);
    this.plan = lines ? planSong({ lines, mode: this.mode, first: this.entry.first ?? 0 }) : null;
    this.guide = this.plan?.some((l) => l.notes) ? pages(this.plan) : null;
    if (this.plan) this.lines.set(this.plan);
    this.#findPlace(this.player?.time ?? 0);
    this.paint();
  }

  setWords(on, afresh = false) {
    this.wordsOn = on;
    if (on) this.askStart = true;
    if (afresh) { this.shift = null; this.#plan(); }
    if (on && this.shift === null) this.restart();
    this.paint();
  }

  wordsStartNow() {
    this.shift = this.player.time - this.words[0].start - TAP_LATE;
    shifts.set(this.take.id, this.shift);
    this.#plan();
  }

  #afresh(finder = new KeyFinder()) {
    this.scorer = new Scorer();
    this.battle = new Battle();
    this.finder = finder;
    this.powers = new Map(); // by line number
    this.clock = new SongClock();
    this.takes?.forEach((t) => t.stop());
    this.takes = this.singers.map(() => new Take(this.sound.ctx));
    this.going = null;
    this.at = 0; // the next line to be marked
    this.now = [null, null];
    this.board.reset();
    $('together').hidden = true;
  }

  #findPlace(t) {
    this.powers.clear();
    if (!this.plan) this.at = openAt(this.mode, t);
    else {
      this.at = this.plan.findIndex((l) => l.end > t);
      if (this.at < 0) this.at = this.plan.length;
    }
  }

  line(n) {
    return this.plan ? this.plan[n] : openLine(this.mode, this.entry.first ?? 0, n);
  }

  /** The line being sung at `t`: its number, or the next one's. */
  #lineAt(t) {
    if (!this.plan) return openAt(this.mode, t);
    const n = this.plan.findIndex((l) => l.end > t);
    return n < 0 ? this.plan.length : n;
  }

  // A reading from a phone. Works out which moment of the song it was sung to.
  #hear(i, p) {
    if (this.practice.on) return this.practice.hear(i, p);
    if (!this.playing || !isShown('singing')) return;
    const t = this.clock.songAt(sungAt(this.singers[i], p));
    if (t === null) return;
    this.scorer.add(i, t, p.m);
    if (p.m !== null && !this.guide) this.finder.sung(p.m, 0.0107);
  }

  /** Marks every line that is over by `t`. */
  #judge(t) {
    const { key } = this.finder;
    for (let line; (line = this.line(this.at)) && this.scorer.isDone(line, t); this.at++) {
      if (!this.plan && line.start > (this.clock.last?.t ?? 0)) break;
      const done = this.scorer.finish(line, { key, step: this.step ?? 0, power: this.powers.get(this.at) ?? null });
      if (this.mode !== 'battle' || this.alone) continue;
      const coming = [...this.powers.keys()].some((n) => n > this.at);
      const power = this.battle.after(done, [this.scorer.total(0), this.scorer.total(1)], !coming);
      if (!power) continue;
      // Give fair warning: it's for the first line that hasn't started.
      let n = this.at + 1;
      while (this.line(n) && this.line(n).start < t + 0.2) n++;
      if (this.line(n)) this.powers.set(n, power);
    }
  }

  /* ---------- drawing ---------- */

  #frame() {
    this.drawing = this.opened;
    if (!this.drawing) return;
    requestAnimationFrame(() => this.#frame());
    this.#place();
    if (!this.player) return;
    const now = performance.now();
    if (this.practice.on) return this.practice.frame(now, this.late.now(this.singers));
    if (isShown('after')) return this.after.frame(now);
    const { playing } = this.player;
    this.takes.forEach((take, i) => {
      if (playing) take.follow(this.singers[i].source);
      take.on = playing && isShown('singing');
    });
    if (this.stopped || !isShown('singing')) return;
    const time = this.player.time;
    if (this.going) {
      if (playing) this.going.since ??= now;
      if (!playing || (Math.abs(time - this.going.t) > 2 && now - this.going.since < 5000)) return;
      this.going = null;
    }
    const { last } = this.clock;
    if (last && time < last.t - 1) {
      this.scorer.back(time);
      this.battle = new Battle();
      this.#findPlace(time);
    }
    if (playing) {
      this.clock.mark(now, time);
      this.scorer.play(time);
      this.#listen(now);
    }
    if (time > COUNTS_AS_SUNG) this.#count();
    this.#judge(time);

    const late = this.late.now(this.singers);
    const n = this.#lineAt(time);
    const power = this.powers.get(n) ?? null;
    const { key } = this.finder;
    this.#drawLines(now, time, late, n, key);
    this.#nameKey(key);
    this.#drawScores(now, time, late, n, power, key);
    if (!$('words').hidden) this.lines.draw(time, (l) => this.#look(l));
    const { length } = this.player;
    setText($('sing-time'), length ? `${clock(time)} of ${clock(length)}` : '');
  }

  #nameKey(key) {
    const name = this.guide ? 'the notes to sing' : key ? `${NOTES[key.root]} ${key.minor ? 'minor' : 'major'}` : 'note names';
    const label = `Live pitch: a line for each voice against ${name}`;
    if ($('lines').getAttribute('aria-label') !== label) $('lines').setAttribute('aria-label', label);
  }

  #powerOn(line) {
    return this.powers.get(this.plan?.indexOf(line)) ?? null;
  }

  /** Who sings this line, once power-ups are counted. */
  #who(line) {
    const power = this.#powerOn(line);
    return power?.kind === 'solo' ? power.to : line.who;
  }

  #look(line) {
    const who = this.#who(line);
    return { who, label: who !== BOTH ? nameOf(this.singers[who]) : this.mode === 'duet' && !this.alone ? 'Together' : '' };
  }

  #drawLines(now, time, late, n, key) {
    const rings = [0, 1].map((i) => this.powers.get(n)?.to === i);
    if (this.guide) {
      const page = this.guide.find((p) => p.to > time) ?? this.guide.at(-1);
      const behind = time - late / 1000;
      const from = Math.max(0, Math.floor(page.from / STEP));
      const voices = [0, 1].map((i) => {
        const points = [];
        for (let k = from; k <= behind / STEP; k++) {
          const m = this.scorer.sung[i][k];
          if (m !== undefined && !this.#rests(i, k * STEP)) points.push({ t: k * STEP, m });
        }
        return points;
      });
      // In a relay, point out where the other singer takes over.
      const swap = this.mode === 'relay' ? page.lines.find((l, k) => k > 0 && l.who !== page.lines[k - 1].who && l.end > time) : null;
      this.chart.drawGuide(page, behind, voices, {
        step: this.step ?? 0, rings,
        who: (l) => this.#who(l),
        easier: (l) => (this.#powerOn(l)?.kind === 'easier' ? this.#powerOn(l).to : null),
        label: swap && { line: swap, who: swap.who, text: `${nameOf(this.singers[swap.who])} from here` },
      });
      return;
    }
    const songTime = (t) => time - (now - t) / 1000;
    this.chart.draw(this.singers.map((s, i) => s.points.map((p) => (this.#rests(i, songTime(p.t)) ? { t: p.t, m: null } : p))), now - late, { key, rings });
  }

  /** Whether it's this singer's turn to be quiet, in a relay or someone's solo line. */
  #rests(i, t) {
    if (this.mode === 'duet') return false;
    const n = this.#lineAt(t);
    const line = this.line(n);
    if (!line) return false;
    const power = this.powers.get(n);
    const who = power?.kind === 'solo' ? power.to : line.who;
    return who !== BOTH && who !== i && t > line.start - 0.15;
  }

  #drawScores(now, time, late, n, power, key) {
    const line = this.line(n);
    if (now - (this.checked ?? 0) > 250) {
      this.checked = now;
      this.now = [0, 1].map((i) => this.#soFar(i, line, time - late / 1000 - 0.1, power, key));
      this.tuning = [0, 1].map((i) => this.#tuning(i, time - late / 1000, key));
      const { together } = this.scorer;
      const paired = !this.alone && this.mode !== 'relay' && power?.kind !== 'solo';
      $('together').hidden = !paired || together === null || Boolean($('sing-trouble').textContent);
      if (together !== null) {
        setText($('together-value'), `${together}%`);
        $('together-bar').style.width = `${together}%`;
      }
    }
    const scores = [0, 1].map((i) => this.scorer.total(i, this.now[i]));
    const texts = this.plan ? POWERS : OPEN_POWERS;
    const coming = [...this.powers].find(([k]) => k > n)?.[1] ?? null;
    this.board.draw([0, 1].map((i) => {
      const other = 1 - i;
      const lead = scores[0] !== null && scores[1] !== null ? Math.round(scores[i]) - Math.round(scores[other]) : 0;
      const resting = Boolean(line) && this.#rests(i, time);
      let status = this.tuning?.[i] ?? '';
      if (this.mode === 'battle' && !this.alone && lead > 0) status = `${lead} ahead`;
      if (resting && power?.kind === 'solo') status = this.plan ? 'Rest this line' : 'Rest for now';
      return {
        score: scores[i],
        status,
        resting,
        power: power?.to === i ? texts[power.kind].now : coming?.to === i ? texts[coming.kind].soon : coming?.kind === 'solo' ? (this.plan ? 'Rest next line' : 'Rest next') : '',
        countdown: this.mode === 'relay' && this.started ? this.#turnIn(i, n, time) : null,
      };
    }));
  }

  /** Seconds until this singer's next turn, or null if it is now or far off. */
  #turnIn(i, n, time) {
    const line = this.line(n);
    if (!line || (line.who === i && time > line.start - 0.5)) return null;
    let k = n;
    while (this.line(k) && this.line(k).who !== i) k++;
    const next = this.line(k);
    if (!next || next.start - time > 30) return null;
    const secs = Math.ceil(next.start - time);
    return secs > 0 ? secs : null;
  }

  #soFar(i, line, t, power, key) {
    if (!line || t < line.start + 0.8 || (line.who !== BOTH && line.who !== i) || (power?.kind === 'solo' && power.to !== i)) return null;
    const mine = power?.to === i ? power.kind : null;
    const mark = this.scorer.mark(i, line, { key, step: this.step ?? 0, easier: mine === 'easier', upTo: t });
    return mark === null ? null : { mark, weight: (Math.min(t, line.end) - line.start) * (mine === 'double' ? 2 : 1) };
  }

  /** How the last moment sounded, in words. */
  #tuning(i, t, key) {
    const off = [];
    for (let at = t - 0.35; at < t; at += STEP) {
      const m = this.scorer.voiceAt(i, at);
      if (m === null) continue;
      const line = this.guide && this.line(this.#lineAt(at));
      const note = line?.notes && noteAt(line.notes, at);
      if (note) off.push(mod12(m - note.midi - (this.step ?? 0)));
      else if (!this.guide && key) off.push(offKey(m, key));
    }
    if (off.length < 5) return !this.guide && !key && this.started ? 'Finding the key' : '';
    const middle = off.sort((a, b) => a - b)[off.length >> 1];
    if (Math.abs(middle) <= (this.guide ? 0.5 : 0.35)) return this.guide ? 'On the note' : 'In key';
    if (Math.abs(middle) > (this.guide ? 2.5 : 0.75)) return this.guide ? (middle < 0 ? 'Too low' : 'Too high') : 'Out of key';
    return middle < 0 ? 'A little low' : 'A little high';
  }

  paint() {
    this.practice.paint();
    this.after.paint();
    if (!isShown('singing') || !this.entry) return;
    if (this.alone && !this.#oneHere() && !this.over) { // someone has joined in
      this.alone = false;
      this.mode = this.entry.mode ?? 'duet';
      return this.#plan();
    }
    const { stopped, over, words, entry } = this;
    const lined = Boolean(this.wordsOn && words) && !stopped;
    const asking = lined && this.shift === null && this.askStart;
    const showing = lined && this.shift !== null;
    $('singing').classList.toggle('stopped', stopped);
    $('singing').classList.toggle('wordy', showing || asking);
    $('singing').classList.toggle('roomy', this.mode !== 'duet');
    $('words').hidden = !showing;
    $('line-start').hidden = !asking;
    $('lines').hidden = stopped;
    $('singing').querySelector('footer').hidden = stopped;
    $('paused').hidden = !stopped;
    if (!stopped) return;

    const next = this.songs.next();
    setText($('paused-title'), this.failed || 'Paused');
    setText($('carry-on'), over ? `Next: ${next?.song}` : 'Carry on singing');
    $('carry-on').hidden = over && !next;
    $('again').hidden = $('practise-this').hidden = Boolean(this.failed);
    $('practise-this').disabled = !this.player || !this.#lineToPractise(this.player.time);
    $('another').classList.toggle('main', over && !next);
    $('hear').setAttribute('aria-checked', String(this.sound.speakers.on));
    setText($('pause-key-note'), entry.file ? 'Moves the music, not its speed' : this.keys.length > 1 ? 'Changing it restarts the song' : 'Only one found for this song');
    keyPicker($('pause-key'), { values: this.keys, at: this.keyAt, change: (at) => this.setKey(at) });
    $('words-switch').setAttribute('aria-checked', String(Boolean(this.wordsOn && words)));
    $('words-switch').disabled = !words;
    const exact = entry.file === DAISY.file;
    $('words-again').hidden = !this.wordsOn || !words || exact;
    setText($('words-note'), !words ? (words === null ? 'None found for this song' : 'Looking for them') : exact ? 'Under the notes' : this.wordsOn ? 'Set the start if they’re early or late' : 'Off, for videos that show their own');
    $('timing').hidden = !this.guide;
    const { timing } = levels.get();
    setText($('timing-value'), timing ? `${Math.abs(timing)} ms ${timing > 0 ? 'earlier' : 'later'}` : 'Automatic');
  }
}
