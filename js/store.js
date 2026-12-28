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
  get: () => ({ music: 70, voices: 60, ...read('levels', {}) }),
  set: (v) => write('levels', { ...levels.get(), ...v }),
};

/* ---------- your own music files ---------- */

const db = () => new Promise((done, fail) => {
  const open = indexedDB.open('duoke', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('files', { keyPath: 'id' });
  open.onsuccess = () => done(open.result);
  open.onerror = () => fail(open.error);
});
const inFiles = async (mode, act) => {
  const store = (await db()).transaction('files', mode).objectStore('files');
  const req = act(store);
  return new Promise((done, fail) => {
    req.onsuccess = () => done(req.result);
    req.onerror = () => fail(req.error);
  });
};
export const files = {
  all: () => inFiles('readonly', (s) => s.getAll()).catch(() => []),
  get: (id) => inFiles('readonly', (s) => s.get(id)),
  add: (entry) => inFiles('readwrite', (s) => s.put(entry)),
  remove: (id) => inFiles('readwrite', (s) => s.delete(id)),
};
