// What Duoke remembers, all of it in this browser on this laptop.

const read = (key, otherwise) => {
  try { return JSON.parse(localStorage.getItem(`duoke-${key}`)) ?? otherwise; } catch { return otherwise; }
};
const write = (key, value) => {
  try { localStorage.setItem(`duoke-${key}`, JSON.stringify(value)); } catch { /* private browsing, or full */ }
};

const DAY = 86400000;
const KEEP_RESULTS = 7 * DAY;
const KEEP_VIDEOS = 28 * DAY; // YouTube allows apps to keep video details for 30 days at most

export const youtubeKey = {
  get: () => read('youtube-key', ''),
  set: (v) => write('youtube-key', v),
};

export const searches = {
  get(q) {
    const hit = read('searches', {})[q];
    return hit && Date.now() - hit.at < KEEP_RESULTS ? hit.videos : null;
  },
  set(q, videos) {
    const all = Object.entries({ ...read('searches', {}), [q]: { at: Date.now(), videos } })
      .filter(([, v]) => Date.now() - v.at < KEEP_RESULTS)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, 40);
    write('searches', Object.fromEntries(all));
  },
};

export const upNext = {
  get: () => read('up-next', []).filter((s) => s.file || Date.now() - s.found < KEEP_VIDEOS),
  set: (list) => write('up-next', list),
};

export const sung = {
  /** Songs sung before, newest first. Old ones lose their video, which is then looked up again. */
  get() {
    return read('sung', []).map((s) => (s.takes && Date.now() - s.found > KEEP_VIDEOS ? { ...s, takes: null } : s));
  },
  add(song) {
    const id = `${song.song}|${song.artist}`;
    write('sung', [{ ...song, id, at: Date.now() }, ...read('sung', []).filter((s) => s.id !== id)].slice(0, 300));
  },
};

// How far into a video its words start, set once per video by tapping along.
export const shifts = {
  get: (id) => read('shifts', {})[id] ?? null,
  set: (id, seconds) => write('shifts', { ...read('shifts', {}), [id]: Math.round(seconds * 100) / 100 }),
};

export const levels = {
  get: () => ({ music: 70, voices: 60, mode: 'duet', timing: 0, ...read('levels', {}) }),
  set: (v) => write('levels', { ...levels.get(), ...v }),
};

// Every song finished together, newest first, for looking back on.
export const results = {
  get: () => read('results', []),
  add: (r) => write('results', [{ ...r, at: Date.now() }, ...results.get()].slice(0, 500)),
};

// How low and high each person sings, by name. Someone who gave no name is forgotten when the page closes.
const nameless = new Map();
const nobody = (name) => /^(singer \d|(first|second) singer)$/.test(name);
export const voices = {
  get(name) {
    const id = name.trim().toLowerCase();
    return (nobody(id) ? nameless.get(id) : read('voices', {})[id]) ?? null;
  },
  set(name, range) {
    const id = name.trim().toLowerCase();
    if (nobody(id)) nameless.set(id, range);
    else write('voices', { ...read('voices', {}), [id]: range });
  },
};

// How low and high a song goes, learned from hearing it sung well.
export const songRanges = {
  get: (id) => read('song-ranges', {})[id] ?? null,
  set: (id, range) => write('song-ranges', { ...read('song-ranges', {}), [id]: range }),
};

/* ---------- your own music and notes files ---------- */

const db = () => new Promise((done, fail) => {
  const open = indexedDB.open('duoke', 2);
  open.onupgradeneeded = () => {
    for (const name of ['files', 'notes']) if (!open.result.objectStoreNames.contains(name)) open.result.createObjectStore(name, { keyPath: 'id' });
  };
  open.onsuccess = () => {
    open.result.onversionchange = () => open.result.close(); // a newer Duoke in another tab
    done(open.result);
  };
  open.onerror = () => fail(open.error);
});
const inside = (name) => async (mode, act) => {
  const store = (await db()).transaction(name, mode).objectStore(name);
  const req = act(store);
  return new Promise((done, fail) => {
    req.onsuccess = () => done(req.result);
    req.onerror = () => fail(req.error);
  });
};
function shelf(name) {
  const use = inside(name);
  return {
    all: () => use('readonly', (s) => s.getAll()).catch(() => []),
    get: (id) => use('readonly', (s) => s.get(id)),
    add: (entry) => use('readwrite', (s) => s.put(entry)),
    remove: (id) => use('readwrite', (s) => s.delete(id)),
  };
}
export const files = shelf('files');
export const tunes = shelf('notes'); // { id: the song and artist, lines }
