// Karaoke videos have messy titles, such as
//   "Queen, David Bowie - Under Pressure (Karaoke Version)"
//   "Under Pressure (Lower Key -2) Karaoke | In the Style of Queen"
// This finds the song, the artist and the key in them, and groups videos of one song.

const flat = (s) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const JOINING = new Set(['the', 'a', 'and', 'ft', 'feat', 'featuring', 'with', 'x', 'vs', 'by', 'y', 'et']);

/** The words that identify a song, with accents, case and little words removed. */
export function tokens(...texts) {
  const words = flat(texts.filter(Boolean).join(' ')).replace(/['’`]/g, '').match(/[\p{L}\p{N}]+/gu) ?? [];
  const kept = words.filter((w) => !JOINING.has(w));
  return new Set(kept.length ? kept : words);
}

const NOISE = /karaoke|instrumental|lyrics?|\bversion\b|backing|official|\bhd\b|\bhq\b|\b4k\b|1080p|sing[- ]?along|no (lead )?vocals?|with(out)? (lead |guide )?vocals?|\bcdg\b|\bcd\+g\b|minus one|playback|\bvideo\b|\bkey\b|semitones?|half[- ]?steps?|off vocal|伴奏|カラオケ|노래방|\bmr\b|remaster/i;
const CHANNELS = /^(karafun|sing king|stingray|party tyme|zoom|musisi|coversph|songjam|atomic|sunfly|mr\.? entertainer|ameritz|singking|karaoke hits|edkara)/i;
const STYLE = /(?:in the style of|(?:originally )?(?:made (?:famous|popular)|performed|recorded) by|as performed by|style of)\s+(.+)/i;

/** The key a title mentions: { step, label }. step is null when it only says "lower" or "higher". */
export function keyIn(title) {
  const t = flat(title).replace(/[−–—]/g, '-');
  const signed = t.match(/(?:^|[\s([])([+-])\s?(\d{1,2})(?=\s*(?:keys?|semitones?|half[- ]?steps?|st|steps?)?\s*(?:[)\]|]|$|\s(?:karaoke|key|semi|half|st)))/);
  const spoken = t.match(/(\d{1,2})\s*(?:keys?|semitones?|half[- ]?steps?|steps?)\s*(lower|down|higher|up)/) ?? t.match(/(lower|down|higher|up)\s*(?:by\s*)?(\d{1,2})\s*(?:keys?|semitones?|half[- ]?steps?|steps?)/);
  let step = null;
  if (signed && /key|semitone|half|\bst\b|lower|higher|[([]\s*[+-]\s?\d{1,2}\s*[)\]]/.test(t)) step = Number(signed[1] + signed[2]);
  else if (spoken) {
    const n = Number(spoken.find((x) => /^\d+$/.test(x)));
    step = spoken.some((x) => /^(lower|down)$/.test(x)) ? -n : n;
  }
  if (step !== null && step !== 0 && Math.abs(step) <= 12) return { step, label: `${Math.abs(step)} ${step < 0 ? 'lower' : 'higher'}` };
  if (/\blower(ed)? (key|version|pitch)|\blow key|key lower/.test(t)) return { step: null, label: 'Lower' };
  if (/\bhigher (key|version|pitch)|\bhigh key|key higher|\braised key/.test(t)) return { step: null, label: 'Higher' };
  if (/\bfemale (key|version)/.test(t)) return { step: null, label: 'Female key' };
  if (/\bmale (key|version)/.test(t)) return { step: null, label: 'Male key' };
  return { step: 0, label: 'Original' };
}

const tidy = (s) => s.replace(/\s+/g, ' ').replace(/^[\s\-–—|•:,.]+|[\s\-–—|•:,]+$/g, '').trim();
const strip = (s) => tidy(s.replace(/\b(karaoke|instrumental)( version| video)?\b|\b(with )?(on[- ]?screen )?lyrics\b|\b(lower|higher|original|male|female) key\b|[+-]\s?\d{1,2}\s*(keys?|semitones?|half steps?)?(?=\s|$)|\bbacking track\b|\bHD\b|\bHQ\b/gi, ' '));

/** { song, artist, key, duet }. Which half is the artist is a guess; the lyrics library settles it. */
export function readTitle(title, channel = '') {
  let artist = '';
  const take = (text) => {
    const m = text.match(STYLE);
    if (m && !artist) artist = strip(m[1].replace(/[)\]].*$/, ''));
    return m ? text.slice(0, m.index) : text;
  };
  let rest = title.replace(/[([【「『]([^)\]】」』]*)[)\]】」』]/g, (all, inside) => {
    if (STYLE.test(inside)) { take(inside); return ' '; }
    return NOISE.test(inside) || /^\s*[+-]\s?\d{1,2}\s*$/.test(inside) || /^\s*duet\s*$/i.test(inside) ? ' ' : all;
  });
  const all = rest
    .split(/\s*[|•｜]\s*|\s+[-–—~]\s+|\s*[♪♫🎤]\s*/u)
    .map(take)
    .map(strip)
    .filter((p) => p && !CHANNELS.test(p) && !/^(version|karaoke|by|style)$/i.test(p));
  // A channel often signs its titles. But on an artist's own channel, that name is the artist.
  const unsigned = all.filter((p) => flat(p) !== flat(channel));
  const parts = unsigned.length > 1 || (unsigned.length && artist) ? unsigned : all;
  let song = parts[0] ?? tidy(title);
  if (!artist && parts.length > 1) {
    const quoted = parts[0].match(/^(.*?)\s*["“](.+)["”]$/);
    const songFirst = /karafun|party tyme|stingray/i.test(channel);
    [song, artist] = quoted ? [quoted[2], quoted[1]] : songFirst ? [parts[0], parts[1]] : [parts[1], parts[0]];
  }
  const both = `${title} ${artist}`;
  return {
    song: tidy(song),
    artist: tidy(artist),
    key: keyIn(title),
    duet: /\bduet\b|\s&\s|\sand\s.*\s-\s|\bfeat\.?\b|\bft\.?\b|,\s?[A-Z]/i.test(artist) || /\bduet\b/i.test(both),
  };
}

const within = (small, big) => [...small].every((w) => big.has(w));

/** Puts videos of one song together. Each video needs { id, title, channel, seconds }. */
export function groupSongs(videos) {
  const songs = [];
  for (const video of videos) {
    const read = readTitle(video.title, video.channel);
    const marks = tokens(read.song, read.artist);
    const take = { ...video, key: read.key };
    const same = songs.find((s) => within(marks, s.marks) || (within(s.marks, marks) && s.marks.size > 1));
    if (same) {
      same.takes.push(take);
      if (marks.size > same.marks.size) Object.assign(same, { marks, song: read.song, artist: read.artist });
      same.duet ||= read.duet;
    } else songs.push({ song: read.song, artist: read.artist, duet: read.duet, marks, takes: [take] });
  }
  return songs;
}

/** The keys a song can be sung in, lowest first: [{ label, takes }]. */
export function keysOf(takes) {
  const place = ({ step, label }) => step ?? { Lower: -0.6, 'Male key': -0.4, 'Female key': 0.4, Higher: 0.6 }[label];
  const keys = new Map();
  for (const take of takes) {
    if (!keys.has(take.key.label)) keys.set(take.key.label, { ...take.key, takes: [] });
    keys.get(take.key.label).takes.push(take);
  }
  return [...keys.values()].sort((a, b) => place(a) - place(b));
}
