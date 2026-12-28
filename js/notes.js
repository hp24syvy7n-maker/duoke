// Reads UltraStar files: plain text with a song's words, and the tune they're sung to.

/** { title, artist, audio, lines }, or null if it isn't one. */
export function readUltraStar(text) {
  const tags = {};
  const rows = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  for (const row of rows) {
    const m = row.match(/^#([^:]+):(.*)$/);
    if (m) tags[m[1].trim().toUpperCase()] = m[2].trim();
  }
  const bpm = Number(tags.BPM?.replace(',', '.'));
  if (!bpm) return null;
  const beat = 60 / (bpm * 4);
  const gap = (Number(tags.GAP?.replace(',', '.')) || 0) / 1000;
  const relative = /yes/i.test(tags.RELATIVE ?? '');

  const lines = [];
  let part;
  let base = 0;
  let notes = [];
  const close = () => {
    if (notes.length) lines.push(lineOf(notes, part));
    notes = [];
  };
  for (const row of rows) {
    const p = row.match(/^P\s*([1-3])/);
    if (p) { close(); part = Number(p[1]) - 1; base = 0; continue; }
    if (/^E\s*$/.test(row)) { close(); if (part === undefined) break; continue; }
    const rest = row.match(/^-\s*(-?\d+)(?:\s+(-?\d+))?/);
    if (rest) { close(); if (relative) base += Number(rest[2] ?? rest[1]); continue; }
    const n = row.match(/^([:*FRG])\s*(-?\d+)\s+(\d+)\s+(-?\d+)(?: (.*))?$/);
    if (!n || Number(n[3]) === 0) continue;
    const start = gap + (base + Number(n[2])) * beat;
    notes.push({ start, end: start + Number(n[3]) * beat, midi: 60 + Number(n[4]), golden: n[1] === '*' || n[1] === 'G', free: 'FRG'.includes(n[1]), text: n[5] ?? '' });
  }
  close();
  if (!lines.length) return null;
  return { title: tags.TITLE ?? '', artist: tags.ARTIST ?? '', audio: tags.AUDIO ?? tags.MP3 ?? '', lines: merge(lines) };
}

/** A line in the same shape as the timed words, with its notes. */
export function lineOf(notes, part) {
  const words = [];
  for (const n of notes) {
    const text = n.text.replace(/~/g, '');
    if (!text.trim() && words.length) words.at(-1).end = n.end; // the last syllable, held on
    else words.push({ text, start: n.start, end: n.end });
  }
  if (words.length) {
    words[0].text = words[0].text.trimStart();
    words.at(-1).text = words.at(-1).text.trimEnd();
  }
  return {
    text: words.map((w) => w.text).join('').replace(/\s+/g, ' ').trim(),
    start: notes[0].start,
    end: notes.at(-1).end,
    words,
    notes: notes.map(({ start, end, midi, golden, free }) => ({ start, end, midi, golden, free })),
    ...(part !== undefined && { part }),
  };
}

// In a file for two, lines with the same words at the same time are sung together.
function merge(lines) {
  const out = [];
  for (const l of lines.sort((a, b) => a.start - b.start)) {
    const twin = out.findLast((o) => Math.abs(o.start - l.start) < 0.3 && o.part !== l.part);
    if (twin && twin.text === l.text) twin.part = 2;
    else out.push(l);
  }
  return out;
}

/** These files come in old and new encodings. */
export function decode(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}
