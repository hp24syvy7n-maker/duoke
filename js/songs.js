// The song screen: search, filters, keys and the up next list.
import { DAISY, daisyFile, daisyLines } from './daisy.js';
import { $, clock, el, FILE_KEYS, icon, keyPicker, setText, sync } from './dom.js';
import { nameOf } from './live.js';
import { decode, readUltraStar } from './notes.js';
import { files, levels, sung, tunes, upNext, youtubeKey } from './store.js';
import { groupSongs, keysOf, readTitle, tokens } from './titles.js';
import { findWords } from './words.js';
import { checkKey, describe, searchYouTube, videoIn } from './youtube.js';

const STARTERS = [
  DAISY,
  ['Shallow', 'Lady Gaga & Bradley Cooper'],
  ['Islands in the Stream', 'Kenny Rogers & Dolly Parton'],
  ['Under Pressure', 'Queen & David Bowie'],
  ['Don’t Go Breaking My Heart', 'Elton John & Kiki Dee'],
  ['Summer Nights', 'John Travolta & Olivia Newton-John'],
  ['A Whole New World', 'Peabo Bryson & Regina Belle'],
  ['Die With A Smile', 'Lady Gaga & Bruno Mars'],
  ['I Got You Babe', 'Sonny & Cher'],
].map((s) => (Array.isArray(s) ? { song: s[0], artist: s[1], duet: true } : s));

const MODES = {
  duet: 'A part each, and some lines together',
  battle: 'Best score wins, with power-ups',
  relay: 'Pass the song back and forth',
};

const ORIGINAL = FILE_KEYS.findIndex((k) => k.step === 0);
const tuneId = (s) => [...tokens(s.song, s.artist)].sort().join(' ');
const fromFile = ({ id, song, artist, seconds }) => ({ file: id, song, artist, seconds });

export class Songs {
  /** `sing(entry)` starts a song. */
  constructor({ singers, sing }) {
    this.singers = singers;
    this.sing = sing;
    this.turn = 0; // whose pick is next
    this.mode = levels.get().mode;
    this.first = 0; // who starts
    this.tunes = new Map(); // songs with notes to follow, by tuneId
    this.rows = new WeakMap(); // the list's rows, by song
    this.loose = new Map(); // files that didn't fit in the browser's storage
    this.filter = 'all';
    this.results = null; // null until something is searched for
    this.chosen = null;
    this.keyAt = 0;
    this.round = 0; // counts searches, so a slow one never replaces a newer one
    this.queue = upNext.get();
    this.own = [];

    $('search').addEventListener('submit', (e) => { e.preventDefault(); this.search($('query').value.trim()); });
    $('filters').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b) { this.filter = b.value; this.paint(); }
    });
    $('add-files').addEventListener('change', (e) => this.addFiles([...e.target.files]).finally(() => (e.target.value = '')));
    $('key-form').addEventListener('submit', (e) => { e.preventDefault(); this.connect($('key-input').value.trim()); });
    $('change-key').addEventListener('click', () => { this.askKey = !this.askKey; this.paint(); });
    $('sing').addEventListener('click', () => this.chosen && this.start(this.entry()));
    $('other-keys').addEventListener('click', () => this.findKeys());
    $('other-video').addEventListener('click', () => this.otherVideo());
    $('modes').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      this.mode = b.value;
      levels.set({ mode: b.value });
      this.paint();
    });
    $('who-starts').addEventListener('click', () => { this.first = 1 - this.first; this.paint(); });
    $('add-notes').addEventListener('change', (e) => this.addNotes(e.target.files[0]).finally(() => (e.target.value = '')));
    $('names').addEventListener('change', () => this.rename());
    $('names').addEventListener('submit', (e) => e.preventDefault());
    $('site').textContent = `${location.origin}/*`;
    files.all().then((all) => { this.own = all.map(fromFile); this.paint(); });
    tunes.all().then((all) => { for (const t of all) this.tunes.set(t.id, t.lines); this.paint(); });
    this.paint();
  }

  /* ---------- finding ---------- */

  async search(q) {
    if (!q) { this.results = null; this.note = ''; return this.paint(); }
    const round = ++this.round;
    this.filter = 'all';
    this.note = 'Searching';
    this.results = [];
    this.paint();
    try {
      const id = videoIn(q);
      let videos;
      if (id) {
        const video = await describe(id);
        if (!video) throw new Error('That link doesn’t lead to a video Duoke can play.');
        videos = [video];
      } else {
        if (!youtubeKey.get()) { this.results = null; this.note = ''; this.askKey = true; return; }
        videos = await searchYouTube(q);
      }
      if (round !== this.round) return;
      this.results = groupSongs(videos);
      this.note = this.results.length ? '' : `Nothing found for “${q}”. Try the song’s name and the artist.`;
      if (this.results.length) this.choose(this.results[0]);
      this.#lookUpWords(this.results, round);
    } catch (e) {
      if (round !== this.round) return;
      this.results = null;
      if (e.kind === 'key') { this.askKey = true; this.keyNote = e.message; this.note = ''; } else this.note = e.message;
    } finally {
      if (round === this.round) this.paint();
    }
  }

  // Three at a time, top of the list first.
  async #lookUpWords(songs, round) {
    const waiting = songs.slice(0, 10);
    const worker = async () => {
      while (waiting.length && round === this.round) {
        const s = waiting.shift();
        await this.#words(s);
        if (round === this.round) this.paint();
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }

  async #words(s) {
    if (s.timed !== undefined || this.notesOf(s)) return;
    try {
      const found = await findWords({ song: s.song, artist: s.artist, seconds: s.seconds || s.takes?.[0]?.seconds });
      s.timed = Boolean(found);
      if (!found || s.file) return;
      s.duet ||= /&|,| and |feat|\+/i.test(found.artist);
      if (s.artist) Object.assign(s, { song: found.song, artist: found.artist }); // tidier than the video's title
    } catch { /* no answer: leave it unmarked */ }
  }

  /** Songs from the starter list, or sung long ago, have no video yet. */
  async #findVideo(s) {
    if (s.file || s.takes?.length) return true;
    const found = groupSongs(await searchYouTube(`${s.song} ${s.artist}`));
    const want = tokens(s.song);
    const match = found.find((g) => [...want].every((w) => g.marks.has(w))) ?? found[0];
    if (!match) throw new Error('No karaoke video found for this one.');
    s.takes = match.takes;
    return true;
  }

  async choose(s) {
    if (s.file === DAISY.file) daisyFile(); // takes a moment to make, so start now
    this.chosen = s;
    this.panelNote = '';
    const reset = () => {
      const keys = this.#keys();
      this.keyAt = Math.max(0, keys.findIndex((k) => (s.keyLabel ? k.label === s.keyLabel : k.step === 0)));
    };
    reset();
    this.paint();
    if (s.file || s.takes?.length) {
      await this.#words(s);
      return this.paint();
    }
    if (!youtubeKey.get()) { this.askKey = true; return this.paint(); }
    this.panelNote = 'Finding a video';
    this.paint();
    try {
      await this.#findVideo(s);
      if (this.chosen === s) { this.panelNote = ''; reset(); }
      this.#words(s).then(() => this.paint());
    } catch (e) {
      if (e.kind === 'key') { this.askKey = true; this.keyNote = e.message; }
      if (this.chosen === s) this.panelNote = e.message;
    }
    this.paint();
  }

  async findKeys() {
    const s = this.chosen;
    if (!s) return;
    this.panelNote = 'Looking for other keys';
    this.paint();
    try {
      const videos = await searchYouTube(`${s.song} ${s.artist} karaoke lower key higher key`);
      const want = tokens(s.song);
      const have = new Set(s.takes.map((t) => t.id));
      const more = videos
        .filter((v) => !have.has(v.id) && [...want].every((w) => tokens(v.title).has(w)))
        .map((v) => ({ ...v, key: readTitle(v.title, v.channel).key }))
        .filter((v) => v.key.label !== 'Original');
      const label = this.#keys()[this.keyAt]?.label;
      s.takes = [...s.takes, ...more];
      s.keysSought = true;
      if (this.chosen === s) {
        this.keyAt = Math.max(0, this.#keys().findIndex((k) => k.label === label));
        this.panelNote = more.length ? '' : 'No other keys found on YouTube';
      }
    } catch (e) {
      this.panelNote = e.message;
    }
    this.paint();
  }

  #keys() {
    if (!this.chosen) return [];
    return this.chosen.file ? FILE_KEYS : keysOf(this.chosen.takes ?? []);
  }

  async connect(key) {
    if (!key) return;
    youtubeKey.set(key);
    this.keyNote = 'Checking the key';
    this.paint();
    try {
      await checkKey();
      this.askKey = false;
      this.keyNote = '';
      $('key-input').value = '';
      const q = $('query').value.trim();
      if (q) return this.search(q);
      $('query').focus();
    } catch (e) {
      this.keyNote = e.message;
      if (e.kind === 'key') youtubeKey.set('');
    }
    this.paint();
  }

  /* ---------- your own files ---------- */

  async addFiles(list) {
    const sheets = (await Promise.all(list.filter((f) => /\.txt$/i.test(f.name)).map(async (f) => ({ name: f.name, ...readUltraStar(decode(await f.arrayBuffer())) })))).filter((s) => s.lines);
    const songs = list.filter((f) => !/\.txt$/i.test(f.name));
    for (const file of songs) {
      const read = readTitle(file.name.replace(/\.\w+$/, '').replace(/_/g, ' '));
      const bare = (n) => n.replace(/\.\w+$/, '').toLowerCase();
      const sheet = sheets.find((s) => s.audio.toLowerCase() === file.name.toLowerCase() || bare(s.name) === bare(file.name)) ?? (sheets.length === 1 && songs.length === 1 ? sheets[0] : null);
      if (sheet?.title) Object.assign(read, { song: sheet.title, artist: sheet.artist });
      const entry = { id: `${file.name}|${file.size}`, song: capitals(read.song), artist: capitals(read.artist), file, seconds: await lengthOf(file) };
      this.loose.delete(entry.id);
      await files.add(entry).catch(() => {
        this.loose.set(entry.id, entry);
        this.fileNote = 'There isn’t room to keep that file, so it will be here only until you close this page.';
      });
      if (sheet) await this.#keepNotes(entry, sheet.lines);
      this.own = [fromFile(entry), ...this.own.filter((f) => f.file !== entry.id)];
    }
    this.filter = 'files';
    if (songs.length) this.choose(this.own[0]);
    this.paint();
  }

  /** An UltraStar file for the chosen song, so there are notes to follow. */
  async addNotes(file) {
    const s = this.chosen;
    if (!file || !s) return;
    const sheet = readUltraStar(decode(await file.arrayBuffer()));
    if (sheet) await this.#keepNotes(s, sheet.lines);
    this.panelNote = sheet ? '' : 'That isn’t an UltraStar notes file.';
    this.paint();
  }

  async #keepNotes(s, lines) {
    const id = tuneId(s);
    this.tunes.set(id, lines);
    await tunes.add({ id, lines }).catch(() => {});
  }

  /** The song's lines with their notes, or null. */
  notesOf(s) {
    return s.file === DAISY.file ? daisyLines() : (this.tunes.get(tuneId(s)) ?? null);
  }

  async fileOf(id) {
    if (id === DAISY.file) return daisyFile();
    return (this.loose.get(id) ?? (await files.get(id).catch(() => null)))?.file ?? null;
  }

  /** The words are found by name, so names from messy file names can be put right. */
  async rename() {
    const s = this.chosen;
    if (!s?.file) return;
    const notes = this.notesOf(s);
    s.song = $('name-song').value.trim() || s.song;
    s.artist = $('name-artist').value.trim();
    s.timed = undefined;
    if (notes) await this.#keepNotes(s, notes);
    this.paint();
    const record = this.loose.get(s.file) ?? (await files.get(s.file).catch(() => null));
    if (record && !this.loose.has(s.file)) await files.add({ ...record, song: s.song, artist: s.artist }).catch(() => {});
    await this.#words(s);
    this.paint();
  }

  async removeFile(id) {
    this.loose.delete(id);
    await files.remove(id).catch(() => {});
    this.own = this.own.filter((f) => f.file !== id);
    this.queue = this.queue.filter((q) => q.file !== id);
    if (this.chosen?.file === id) this.chosen = null;
    this.#saveQueue();
  }

  /** Puts this key's next video first. */
  otherVideo() {
    const s = this.chosen;
    const takes = this.#keys()[this.keyAt].takes;
    s.takes = [...s.takes.filter((t) => t !== takes[0]), takes[0]];
    this.paint();
  }

  /* ---------- up next ---------- */

  entry(s = this.chosen, keyAt = this.keyAt) {
    const base = { uid: crypto.randomUUID(), song: s.song, artist: s.artist, mode: this.mode, first: this.first, by: this.queue.length ? 1 - this.queue.at(-1).by : this.turn };
    if (s.file) return { ...base, file: s.file, seconds: s.seconds, step: FILE_KEYS[s === this.chosen ? keyAt : ORIGINAL].step };
    const keys = keysOf(s.takes ?? []);
    const key = s === this.chosen ? keys[keyAt] : keys.find((k) => k.step === 0) ?? keys[0];
    return { ...base, takes: s.takes, keyLabel: key?.label, found: s.found ?? Date.now(), seconds: key?.takes[0]?.seconds ?? s.seconds };
  }

  add(s) {
    if (!s.file && !s.takes?.length) return this.choose(s).then(() => s.takes?.length && this.add(s));
    this.queue.push(this.entry(s));
    this.#saveQueue();
  }

  #saveQueue() {
    upNext.set(this.queue);
    this.paint();
  }

  next() {
    return this.queue[0] ?? null;
  }

  start(entry) {
    this.turn = 1 - entry.by; // take turns choosing
    this.queue = this.queue.filter((q) => q.uid !== entry.uid);
    this.#saveQueue();
    this.sing(entry);
  }

  /* ---------- drawing ---------- */

  #list() {
    if (this.filter === 'files') return this.own;
    if (this.filter === 'before') return (this.before ??= sung.get()).filter((s) => !s.file || s.file === DAISY.file || this.own.some((f) => f.file === s.file));
    const list = this.results ?? STARTERS;
    return this.filter === 'duets' ? list.filter((s) => s.duet) : list;
  }

  /** Call when the screen comes back, in case more songs have been sung. */
  refresh() {
    this.before = null;
    this.paint();
  }

  #listNote(list) {
    if (this.filter === 'files') return this.fileNote || (list.length ? '' : 'They stay on this laptop and are never uploaded.');
    if (this.filter === 'before') return list.length ? '' : 'Songs you’ve sung will be listed here.';
    if (this.note) return this.note;
    if (!this.results) return 'A few to start with';
    return list.length ? '' : 'No two-part duets in these results.';
  }

  paint() {
    const list = this.#list();
    const asking = Boolean(this.askKey) && this.filter !== 'files' && this.filter !== 'before';
    for (const b of $('filters').children) b.setAttribute('aria-pressed', String(b.value === this.filter));
    $('key-panel').hidden = !asking;
    $('key-note').textContent = this.keyNote ?? '';
    $('change-key').textContent = asking ? 'Back to songs' : 'YouTube key';
    $('own-files').hidden = this.filter !== 'files';
    $('list-note').textContent = asking ? '' : this.#listNote(list);
    $('list').hidden = asking;
    sync($('list'), list.map((s) => this.#row(s)));
    this.#paintPanel();
    this.#paintQueue();
  }

  #same(a, b) {
    if (!a || !b || a.file !== b.file) return false;
    return a === b || Boolean(a.file) || (a.song === b.song && a.artist === b.artist);
  }

  #row(s) {
    const on = this.#same(s, this.chosen);
    const keys = !s.file && s.takes ? keysOf(s.takes).length : 0;
    const under = s.artist || (s.file ? 'Your file' : s.takes?.[0]?.channel ?? '');
    const seconds = s.seconds || s.takes?.[0]?.seconds;
    const tune = s.file === DAISY.file || this.tunes.has(tuneId(s));
    const tag = s.timed === false && !tune ? (s.file ? 'No words' : 'Video only') : '';
    const looks = JSON.stringify([on, s.song, under, keys, seconds, tag, tune, this.filter === 'files']);
    const before = this.rows.get(s);
    if (before?.looks === looks) return before.node;
    const node = el('li', { class: on ? 'on' : '' },
      el('button', { type: 'button', class: 'pick', 'aria-pressed': String(on), onclick: () => this.choose(s) }, el('b', {}, s.song), el('span', {}, under)),
      keys > 1 && el('span', { class: 'tag key' }, `${keys} keys`),
      tune && el('span', { class: 'tag tune' }, 'Has notes'),
      tag && el('span', { class: 'tag' }, tag),
      el('span', { class: 'length' }, seconds ? clock(seconds) : ''),
      this.filter === 'files' && el('button', { type: 'button', class: 'round quiet', 'aria-label': `Remove ${s.song} from your files`, onclick: () => this.removeFile(s.file) }, icon('close')),
      el('button', { type: 'button', class: 'round', 'aria-label': `Add ${s.song} to up next`, onclick: () => this.add(s) }, icon('plus')));
    if (before?.node.contains(document.activeElement)) {
      const at = [...before.node.children].indexOf(document.activeElement);
      queueMicrotask(() => node.children[at]?.focus());
    }
    this.rows.set(s, { looks, node });
    return node;
  }

  #paintPanel() {
    const s = this.chosen;
    $('chosen').hidden = !s;
    $('not-chosen').hidden = Boolean(s);
    if (!s) return;
    $('chosen-song').textContent = s.song;
    $('chosen-artist').textContent = s.artist;
    const builtIn = s.file === DAISY.file;
    const tune = builtIn || this.tunes.has(tuneId(s));
    $('names').hidden = !s.file || builtIn;
    if (s.file && !$('names').contains(document.activeElement)) {
      $('name-song').value = s.song;
      $('name-artist').value = s.artist;
    }
    for (const b of $('modes').children) b.setAttribute('aria-pressed', String(b.value === this.mode));
    setText($('mode-note'), MODES[this.mode]);
    $('who-starts').hidden = this.mode === 'battle';
    setText($('who-starts'), `${nameOf(this.singers[this.first])} starts`);
    const keys = this.#keys();
    const ready = Boolean(s.file || s.takes?.length);
    const takes = keys[this.keyAt]?.takes;
    $('key-field').hidden = !ready;
    if (ready) keyPicker($('key-step'), { values: keys, at: this.keyAt, change: (at) => { this.keyAt = at; s.keyLabel = keys[at].label; this.paint(); } });
    $('other-keys').hidden = Boolean(s.file) || s.keysSought || !youtubeKey.get();
    $('other-video').hidden = !(takes?.length > 1);
    $('panel-note').textContent = this.panelNote || (builtIn ? 'Comes with Duoke, notes and all' : s.file ? (tune ? 'Has words and notes to follow' : fileWords(s.timed)) : takes ? `${takes[0].channel}, on YouTube` : '');
    $('notes-field').hidden = !ready || tune;
    $('sing').disabled = !ready;
  }

  #paintQueue() {
    const names = this.singers.map(nameOf);
    const looks = JSON.stringify([names, this.queue.map((q) => [q.uid, q.by])]);
    if (looks === this.queueLooks) return;
    this.queueLooks = looks;
    $('queue-empty').hidden = this.queue.length > 0;
    $('queue').replaceChildren(...this.queue.map((q) => el('li', {},
      el('button', { type: 'button', class: 'song', 'aria-label': `Sing ${q.song} now`, onclick: () => this.start(q) }, q.song),
      el('button', { type: 'button', class: `by by${q.by}`, 'aria-label': `${names[q.by]} picked this. Change to ${names[1 - q.by]}`, onclick: () => { q.by = 1 - q.by; this.#saveQueue(); } }, names[q.by]),
      el('button', { type: 'button', class: 'round quiet', 'aria-label': `Remove ${q.song}`, onclick: () => { this.queue = this.queue.filter((x) => x !== q); this.#saveQueue(); } }, icon('close')))));
  }

  /** Call when someone joins or leaves. */
  people() {
    const here = this.singers.filter((x) => x.here).map((x) => x.name);
    setText($('who-is-here'), here.length ? `${here.join(' and ')} ${here.length > 1 ? 'are' : 'is'} in` : 'No phones yet');
    this.#paintQueue();
    if (this.chosen) setText($('who-starts'), `${nameOf(this.singers[this.first])} starts`);
  }
}

const capitals = (name) => (name === name.toLowerCase() ? name.replace(/(^|[\s(&/-])\p{L}/gu, (c) => c.toUpperCase()) : name);
const fileWords = (timed) => (timed ? 'Words found' : timed === false ? 'No words found. Check how the song and artist are spelled.' : 'Looking for the words');

function lengthOf(file) {
  return new Promise((done) => {
    const a = document.createElement('audio');
    const url = URL.createObjectURL(file);
    const end = (v) => { URL.revokeObjectURL(url); done(Number.isFinite(v) ? v : 0); };
    a.onloadedmetadata = () => end(a.duration);
    a.onerror = () => end(0);
    a.src = url;
  });
}
