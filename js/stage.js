// The singing screen: the video or music, both pitch lines, the words, and pause.
import { $, clock, FILE_KEYS, keyPicker, setText } from './dom.js';
import { Lines } from './lines.js';
import { Live } from './live.js';
import { FilePlayer, YouTubePlayer } from './players.js';
import { levels, shifts, sung } from './store.js';
import { keysOf } from './titles.js';
import { findWords } from './words.js';

const COUNTS_AS_SUNG = 45; // seconds
const TAP_LATE = 0.2; // people press a moment after they hear
const HAS_WORDS = /karaoke|lyric|sing.?along|カラオケ|노래방|伴奏|字幕/i;

export class Stage {
  /** `sound` has ctx and speakers once they exist; `leave` goes back to the songs. */
  constructor({ singers, sound, songs, leave }) {
    Object.assign(this, { singers, sound, songs, leave });
    this.lines = new Lines();
    this.run = 0; // counts players, so an old one's messages are ignored
    this.player = null;

    $('pause').addEventListener('click', () => this.pause());
    $('carry-on').addEventListener('click', () => (this.over ? this.songs.start(this.songs.next()) : this.player?.play()));
    $('again').addEventListener('click', () => this.restart());
    $('another').addEventListener('click', () => this.close());
    $('starts-now').addEventListener('click', () => this.wordsStartNow());
    $('words-switch').addEventListener('click', () => this.setWords(!this.wordsOn));
    $('words-again').addEventListener('click', () => this.setWords(true, true));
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
    this.keys = entry.file ? FILE_KEYS : keysOf(entry.takes);
    this.keyAt = Math.max(0, this.keys.findIndex((k) => (entry.file ? k.step === entry.step : k.label === entry.keyLabel)));
    this.unplayable = new Set();
    this.counted = false;
    this.words = undefined; // still looking
    this.wordsOn = null; // decided once the video is known
    $('singing').hidden = false;
    this.live ??= new Live(this.singers, $('lines'), 'sing-');
    setText($('sing-song'), entry.song);
    setText($('sing-artist'), entry.artist);
    $('music').value = levels.get().music;
    $('hear-volume').value = Math.round(this.sound.speakers.volume * 100);
    this.#load();
    this.#findWords(entry);
    this.#stayAwake();
    if (!this.drawing) this.#frame();
  }

  close() {
    this.run++;
    this.player?.stop();
    this.player = null;
    this.#tellPhones();
    this.awake?.release().catch(() => {});
    this.awake = null;
    $('singing').hidden = true;
    this.leave();
  }

  pause() {
    this.player?.pause();
    this.#stop(true);
  }

  restart() {
    this.over = false;
    this.player?.seek(0);
    this.player?.play();
  }

  async #load(note = '') {
    const { entry } = this;
    const run = ++this.run;
    const mine = (act) => (...a) => run === this.run && act(...a);
    this.player?.stop();
    this.player = null;
    this.over = false;
    this.started = false;
    this.#stop(false);
    setText($('sing-trouble'), note);
    const on = {
      state: mine((state) => {
        if (state === 'playing') {
          this.started = true;
          this.over = false;
          setText($('sing-trouble'), '');
        }
        if (state !== 'waiting') this.#stop(state === 'paused');
      }),
      end: mine(() => { this.over = true; this.#count(); this.#stop(true); }),
      trouble: mine((message) => this.#cannotPlay(message)),
    };
    let player;
    if (entry.file) {
      const file = await this.songs.fileOf(entry.file);
      if (run !== this.run) return;
      if (!file) return this.#cannotPlay('That file isn’t in this browser any more. Add it again.');
      $('singing').classList.toggle('sound', !file.type.startsWith('video'));
      this.take = { id: entry.file };
      player = new FilePlayer($('player'), file, on, this.sound.ctx, this.keys[this.keyAt].step);
    } else {
      $('singing').classList.remove('sound');
      this.take = this.keys[this.keyAt].takes.find((t) => !this.unplayable.has(t.id));
      player = new YouTubePlayer($('player'), this.take.id, on);
      setTimeout(mine(() => this.started || setText($('sing-trouble'), 'Press play on the video to start')), 7000);
    }
    this.player = player;
    this.#tellPhones();
    player.volume = levels.get().music;
    this.wordsOn ??= Boolean(entry.file) || !HAS_WORDS.test(this.take.title);
    this.#placeWords();
  }

  #cannotPlay(message) {
    this.unplayable.add(this.take?.id);
    if (!this.entry.file && this.keys[this.keyAt].takes.some((t) => !this.unplayable.has(t.id))) {
      return this.#load('That video wouldn’t play here. Trying another.');
    }
    this.failed = message;
    this.over = true;
    this.#stop(true);
  }

  get playing() {
    return Boolean(this.player) && !this.stopped;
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

  async #stayAwake() {
    this.awake ??= await navigator.wakeLock?.request('screen').catch(() => null);
  }

  /* ---------- key ---------- */

  setKey(at) {
    this.keyAt = at;
    if (this.entry.file) {
      this.entry.step = this.keys[at].step;
      this.player?.setSteps(this.entry.step);
      this.paint();
    } else {
      this.entry.keyLabel = this.keys[at].label;
      this.#load();
    }
  }

  /* ---------- words ---------- */

  async #findWords(entry) {
    const found = await findWords(entry).catch(() => null);
    if (entry !== this.entry) return;
    this.words = found?.lines ?? null;
    if (this.words) {
      this.lines.set(this.words);
      setText($('first-line'), `“${this.words[0].text}”`);
    }
    this.#placeWords();
  }

  // Your own files start where the words expect. Videos have intros of any length.
  #placeWords() {
    this.shift = this.take ? shifts.get(this.take.id) ?? (this.entry.file ? 0 : null) : null;
    this.paint();
  }

  setWords(on, afresh = false) {
    this.wordsOn = on;
    if (afresh) this.shift = null;
    if (on && this.shift === null) this.restart();
    this.paint();
  }

  wordsStartNow() {
    this.shift = this.player.time - this.words[0].start - TAP_LATE;
    shifts.set(this.take.id, this.shift);
    this.paint();
  }

  /* ---------- drawing ---------- */

  #frame() {
    this.drawing = !$('singing').hidden;
    if (!this.drawing) return;
    requestAnimationFrame(() => this.#frame());
    this.live.draw();
    const time = this.player?.time ?? 0;
    if (time > COUNTS_AS_SUNG) this.#count();
    const { length = 0 } = this.player ?? {};
    setText($('sing-time'), length ? `${clock(time)} of ${clock(length)}` : '');
    if (!$('words').hidden) this.lines.draw(time - this.shift);
  }

  paint() {
    if ($('singing').hidden) return;
    this.live.names();
    const { stopped, over, words, entry } = this;
    const showing = Boolean(this.wordsOn && words) && !stopped;
    $('singing').classList.toggle('stopped', stopped);
    $('singing').classList.toggle('wordy', showing);
    $('words').hidden = !showing || this.shift === null;
    $('line-start').hidden = !showing || this.shift !== null;
    $('lines').hidden = stopped;
    $('singing').querySelector('footer').hidden = stopped;
    $('paused').hidden = !stopped;
    if (!stopped) return;

    const next = this.songs.next();
    setText($('paused-title'), this.failed || (over ? 'That’s the end' : 'Paused'));
    setText($('carry-on'), over ? `Next: ${next?.song}` : 'Carry on singing');
    $('carry-on').hidden = over && !next;
    setText($('again'), over ? 'Sing it again' : 'Start again');
    $('again').hidden = Boolean(this.failed);
    $('another').classList.toggle('main', over && !next);
    $('hear').setAttribute('aria-checked', String(this.sound.speakers.on));
    setText($('pause-key-note'), entry.file ? 'Moves the music, not its speed' : this.keys.length > 1 ? 'Changing it restarts the song' : 'Only one found for this song');
    keyPicker($('pause-key'), { values: this.keys, at: this.keyAt, change: (at) => this.setKey(at) });
    $('words-switch').setAttribute('aria-checked', String(Boolean(this.wordsOn && words)));
    $('words-switch').disabled = !words;
    $('words-again').hidden = !this.wordsOn || !words;
    setText($('words-note'), !words ? (words === null ? 'None found for this song' : 'Looking for them') : entry.file ? 'Set the start if they’re early or late' : this.wordsOn ? 'Set the start if they’re early or late' : 'For videos that don’t show their own');
  }
}
