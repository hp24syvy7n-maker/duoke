// Finding songs on YouTube, through its official search.
import { searches, youtubeKey } from './store.js';

const API = 'https://www.googleapis.com/youtube/v3/';

export class SearchTrouble extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind; // 'key', 'limit' or 'offline'
  }
}

async function call(what, params) {
  let res;
  try {
    res = await fetch(`${API}${what}?${new URLSearchParams({ ...params, key: youtubeKey.get() })}`);
  } catch {
    throw new SearchTrouble('offline', 'YouTube search isn’t answering. Check the internet connection.');
  }
  if (res.ok) return res.json();
  const { error = {} } = await res.json().catch(() => ({}));
  const why = JSON.stringify(error);
  if (/quotaExceeded|dailyLimit|rateLimit|RATE_LIMIT|RESOURCE_EXHAUSTED/i.test(why)) {
    throw new SearchTrouble('limit', 'That’s all of today’s 100 YouTube searches. You can still paste a YouTube link, or pick a song you’ve sung before.');
  }
  if (/referer|referrer/i.test(why)) {
    throw new SearchTrouble('key', `This key doesn’t allow Duoke’s address. In its website restrictions, add ${location.origin}/*`);
  }
  if (/accessNotConfigured|SERVICE_DISABLED/i.test(why)) {
    throw new SearchTrouble('key', 'This key works, but YouTube Data API v3 isn’t turned on for it yet.');
  }
  throw new SearchTrouble('key', 'YouTube didn’t accept this key. Check it was copied in full.');
}

/** Fails if the key can't be used. Doesn't count as a search. */
export const checkKey = () => call('videos', { part: 'id', id: 'dQw4w9WgXcQ' });

const text = (html) => new DOMParser().parseFromString(html, 'text/html').documentElement.textContent;

function toSeconds(iso) {
  const [, d, h, m, s] = iso?.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/) ?? [];
  return (Number(d) || 0) * 86400 + (Number(h) || 0) * 3600 + (Number(m) || 0) * 60 + (Number(s) || 0);
}

/** Karaoke videos for a search: [{ id, title, channel, seconds }]. One of the day's 100 searches. */
export async function searchYouTube(query) {
  const q = /karaoke/i.test(query) ? query : `${query} karaoke`;
  const id = q.toLowerCase().replace(/\s+/g, ' ').trim();
  const before = searches.get(id);
  if (before) return before;
  const found = await call('search', { part: 'snippet', type: 'video', maxResults: 40, videoEmbeddable: 'true', videoSyndicated: 'true', q });
  const list = (found.items ?? []).filter((v) => v.id?.videoId);
  const more = list.length ? await call('videos', { part: 'contentDetails', id: list.map((v) => v.id.videoId).join(',') }) : {};
  const seconds = new Map((more.items ?? []).map((v) => [v.id, toSeconds(v.contentDetails?.duration)]));
  const videos = list
    .map((v) => ({ id: v.id.videoId, title: text(v.snippet.title), channel: text(v.snippet.channelTitle), seconds: seconds.get(v.id.videoId) ?? 0 }))
    .filter((v) => v.seconds > 45 && v.seconds < 900); // no shorts, no hour-long mixes
  searches.set(id, videos);
  return videos;
}

/** The video in a pasted link, or null. */
export function videoIn(link) {
  const m = link.match(/(?:youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/);
  return m ? m[1] : null;
}

/** Works without a key. */
export async function describe(id) {
  const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`).catch(() => null);
  if (!res?.ok) return null;
  const d = await res.json();
  return { id, title: d.title, channel: d.author_name, seconds: 0 };
}
