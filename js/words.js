// Finds a song's words, with their timing, in LRCLIB: a free, open lyrics library.
import { tokens } from './titles.js';

const HOME = 'https://lrclib.net/api/search?';
const HEADERS = { 'Lrclib-Client': 'Duoke v0.3' };
const PER_MINUTE = 40; // LRCLIB asks apps to go easy

const recent = [];
const known = new Map();

async function myTurn() {
  for (;;) {
    const now = Date.now();
    while (recent.length && recent[0] < now - 60000) recent.shift();
    if (recent.length < PER_MINUTE) return recent.push(now);
    await new Promise((r) => setTimeout(r, recent[0] + 60050 - now));
  }
}

function ask(params) {
  const url = HOME + new URLSearchParams(params);
  if (!known.has(url)) {
    const answer = myTurn().then(async () => {
      const res = await fetch(url, { headers: HEADERS });
      if (!res.ok) throw new Error(`lyrics ${res.status}`);
      return res.json();
    });
    answer.catch(() => known.delete(url));
    known.set(url, answer);
  }
  return known.get(url);
}

const plainName = (s) => s.replace(/\s*[([][^)\]]*(remaster|version|live|edit|mono|stereo|deluxe|mix)[^)\]]*[)\]]/gi, '').replace(/\s+-\s+.*(remaster|version|live|edit|mono).*$/i, '').trim();

/**
 * The best match: { song, artist, seconds, lines }, or null if there are no timed words.
 * `song` and `artist` may be the wrong way round.
 */
export async function findWords({ song, artist, seconds = 0 }) {
  const wanted = tokens(song, artist);
  let rows = await ask({ q: [...wanted].join(' ') });
  if (!rows.some((r) => r.syncedLyrics)) {
    const tries = artist ? [{ track_name: song, artist_name: artist }, { track_name: artist, artist_name: song }] : [{ track_name: song }];
    for (const t of tries) {
      rows = await ask(t);
      if (rows.some((r) => r.syncedLyrics)) break;
    }
  }
  let best = null;
  for (const r of rows) {
    if (!r.syncedLyrics) continue;
    const has = tokens(plainName(r.trackName), r.artistName);
    const title = tokens(plainName(r.trackName));
    if (![...title].every((w) => wanted.has(w))) continue; // a different song
    const shared = [...has].filter((w) => wanted.has(w)).length;
    let score = shared / new Set([...has, ...wanted]).size;
    if (r.hasWordSync) score += 0.15;
    if (seconds) score -= Math.min(0.2, Math.abs(r.duration - seconds) / 300);
    if (/live|remix|acoustic|sped|slowed|nightcore/i.test(`${r.trackName} ${r.albumName}`)) score -= 0.15;
    if (!best || score > best.score) best = { score, r };
  }
  if (!best || (artist && best.score < 0.3)) return null;
  const { r } = best;
  const lines = (r.hasWordSync && readLyricsfile(r.lyricsfile)) || readLrc(r.syncedLyrics);
  return lines.length ? { song: plainName(r.trackName), artist: r.artistName, seconds: r.duration, lines } : null;
}

/** "[01:07.55] Daisy, Daisy" and so on. */
export function readLrc(text) {
  const marks = [];
  for (const row of text.split('\n')) {
    const stamps = [...row.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    const words = row.replace(/\[[^\]]*\]/g, '').trim();
    for (const [, m, s] of stamps) marks.push({ start: Number(m) * 60 + Number(s), text: words });
  }
  marks.sort((a, b) => a.start - b.start);
  return marks
    .map((m, i) => ({ ...m, end: marks[i + 1]?.start ?? m.start + 6 }))
    .filter((l) => l.text && !/^[♪♫\s]+$/.test(l.text))
    .map(spread);
}

// LRCLIB times most songs line by line. Within a line, give longer words more time.
function spread(line) {
  const words = line.text.match(/\S+\s*/g) ?? [line.text];
  const size = words.map((w) => w.trim().length + 1.5);
  const total = size.reduce((a, b) => a + b, 0);
  const end = Math.min(line.end, line.start + 0.8 + total * 0.13);
  let at = line.start;
  return {
    text: line.text,
    start: line.start,
    end,
    words: words.map((text, i) => {
      const start = at;
      at += ((end - line.start) * size[i]) / total;
      return { text, start, end: at };
    }),
  };
}

function plain(value) {
  const v = value.trim();
  if (v.startsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
  if (v.startsWith('"')) try { return JSON.parse(v); } catch { return v.slice(1, -1); }
  return v;
}

/** LRCLIB's own format, which times each word. */
export function readLyricsfile(text) {
  const lines = [];
  let line = null;
  let item = null;
  let inLines = false;
  for (const row of (text ?? '').split('\n')) {
    if (/^\S/.test(row) && !row.startsWith('-')) { inLines = row.startsWith('lines:'); continue; }
    if (!inLines) continue;
    const m = row.match(/^(\s*)(- )?(\w+):\s?(.*)$/);
    if (!m) continue;
    const [, indent, dash, name, value] = m;
    if (dash) {
      if (indent.length === 0) lines.push((item = line = { text: '', words: [] }));
      else line.words.push((item = { text: '' }));
    } else if (indent.length <= 2) item = line;
    if (name === 'text') item.text = plain(value);
    else if (name === 'start_ms') item.start = Number(value) / 1000;
    else if (name === 'end_ms') item.end = Number(value) / 1000;
  }
  return lines
    .filter((l) => l.text.trim() && Number.isFinite(l.start))
    .map((l, i, all) => {
      const end = l.end ?? Math.min(all[i + 1]?.start ?? Infinity, l.start + 6);
      if (!l.words.length || l.words.some((w) => !Number.isFinite(w.start))) return spread({ text: l.text, start: l.start, end });
      return {
        text: l.text,
        start: l.start,
        end,
        words: l.words.map((w, k) => ({ ...w, end: Math.max(w.start, w.end ?? l.words[k + 1]?.start ?? end) })),
      };
    });
}
