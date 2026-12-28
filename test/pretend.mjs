// Stand-ins for YouTube and LRCLIB, so the song tests need no key and always get the same answers.
const v = (id, title, channel, iso) => ({ id: id.padEnd(11, '_'), title, channel, iso });
export const VIDEOS = [
  v('stream1', 'Kenny Rogers &amp; Dolly Parton - Islands In The Stream (Karaoke Version)', 'Sing King', 'PT4M8S'),
  v('pressure1', 'Queen &amp; David Bowie - Under Pressure (Karaoke Version)', 'Sing King', 'PT4M8S'),
  v('pressure2', 'Under Pressure (Lower Key -2) Karaoke | In the Style of Queen & David Bowie', 'Lower Key Karaoke', 'PT4M5S'),
  v('pressure3', 'Under Pressure - Queen & David Bowie | Karaoke Version | KaraFun', 'KaraFun Karaoke', 'PT4M2S'),
  v('pressure4', 'Queen & David Bowie - Under Pressure (Karaoke) [Higher Key +1]', 'Key Change Karaoke', 'PT4M8S'),
  v('shallow', 'Lady Gaga, Bradley Cooper - Shallow (Karaoke Version)', 'Sing King', 'PT3M35S'),
  v('heart', 'Elton John & Kiki Dee - Don&#39;t Go Breaking My Heart (Karaoke Version)', 'Zoom Karaoke', 'PT4M33S'),
  v('babe', 'I Got You Babe Karaoke - Made Popular By Sonny & Cher', 'Party Tyme', 'PT3M11S'),
  v('endless', 'Diana Ross & Lionel Richie - Endless Love (Karaoke Version)', 'Sing King', 'PT4M26S'),
  v('nights', 'Summer Nights - John Travolta & Olivia Newton-John | Karaoke Version | KaraFun', 'KaraFun Karaoke', 'PT3M36S'),
  v('mix', '2 Hours of Karaoke Duets', 'Mixes', 'PT2H'),
];

export const DAISY = {
  id: 1, trackName: 'Daisy Bell', artistName: 'Harry Dacre', albumName: '', duration: 30, hasWordSync: false,
  syncedLyrics: '[00:02.00] Daisy, Daisy\n[00:06.00] Give me your answer, do\n[00:11.00] I’m half crazy\n[00:15.00] All for the love of you\n[00:26.00] It won’t be a stylish marriage',
};

// Behaves like YouTube's player, without any sound.
const PLAYER = `window.YT = { PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 }, Player: class {
  constructor(spot, o) {
    const f = document.createElement('iframe'); f.srcdoc = '<body style="margin:0;height:100vh;background:linear-gradient(#2b4a6b,#c9998a)">'; f.width = o.width; f.height = o.height; spot.replaceWith(f);
    Object.assign(this, { f, o, s: -1, from: 0, at: 0, length: 60 }); (window.players ??= []).push(this);
    setTimeout(() => { if (window.broken?.includes(o.videoId)) return o.events.onError({ data: 150 }); o.events.onReady({}); }, 60);
  }
  #go(s) { this.from = this.getCurrentTime(); this.at = performance.now(); this.s = s; this.o.events.onStateChange({ data: s }); }
  getCurrentTime() { const t = this.s === 1 ? this.from + ((performance.now() - this.at) / 1000) * (this.rate ?? 1) : this.from; return Math.floor(t * 4) / 4; }
  getDuration() { return this.length; } setVolume(v) { this.volume = v; }
  setPlaybackRate(v) { this.from = this.getCurrentTime(); this.at = performance.now(); this.rate = v; }
  playVideo() { if (this.s !== 1) this.#go(1); } pauseVideo() { if (this.s === 1) this.#go(2); }
  seekTo(t) { this.from = t; this.at = performance.now(); } finish() { this.#go(0); } destroy() { this.f.remove(); this.gone = true; }
} }; window.onYouTubeIframeAPIReady();`;

export async function pretend(page) {
  const asked = { search: [], videos: 0, words: [] };
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(body) });
  await page.route('https://www.googleapis.com/**', (route) => {
    const url = new URL(route.request().url());
    const key = url.searchParams.get('key');
    if (key === 'wrong') return json(route, { error: { code: 400, message: 'API key not valid.', errors: [{ reason: 'badRequest' }] } }, 400);
    if (key === 'elsewhere') return json(route, { error: { code: 403, message: 'Requests from referer http://localhost/ are blocked.', details: [{ reason: 'API_KEY_HTTP_REFERRER_BLOCKED' }] } }, 403);
    if (key === 'spent' && url.pathname.endsWith('/search')) return json(route, { error: { code: 403, errors: [{ reason: 'quotaExceeded' }] } }, 403);
    if (url.pathname.endsWith('/search')) {
      asked.search.push(url.searchParams.get('q'));
      return json(route, { items: VIDEOS.map((x) => ({ id: { videoId: x.id }, snippet: { title: x.title, channelTitle: x.channel } })) });
    }
    asked.videos++;
    return json(route, { items: VIDEOS.map((x) => ({ id: x.id, contentDetails: { duration: x.iso } })) });
  });
  await page.route('https://www.youtube.com/oembed**', (route) => json(route, { title: 'Harry Dacre - Daisy Bell', author_name: 'Old Songs' }));
  await page.route('https://www.youtube.com/iframe_api', (route) => route.fulfill({ contentType: 'text/javascript', body: PLAYER }));
  await page.route('https://lrclib.net/**', (route) => {
    if (route.request().method() === 'OPTIONS') return json(route, {});
    const q = decodeURIComponent(new URL(route.request().url()).search).toLowerCase();
    asked.words.push(q);
    const timed = (trackName, artistName) => ({ ...DAISY, trackName, artistName });
    if (/daisy/.test(q)) return json(route, [DAISY]);
    if (/pressure/.test(q)) return json(route, [timed('Under Pressure', 'Queen & David Bowie')]);
    if (/islands/.test(q)) return json(route, [timed('Islands in the Stream', 'Kenny Rogers & Dolly Parton')]);
    if (/shallow/.test(q)) return json(route, [timed('Shallow', 'Lady Gaga & Bradley Cooper')]);
    if (/babe/.test(q)) return json(route, [timed('I Got You Babe', 'Sonny & Cher')]);
    if (/nights/.test(q)) return json(route, [timed('Summer Nights', 'John Travolta & Olivia Newton-John')]);
    return json(route, []);
  });
  return asked;
}
