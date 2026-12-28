// Two kinds of music, one set of controls: a YouTube video, or a file of your own.
// Each has play, pause, seek, time, length, volume, rate and stop, and calls
// on.state('playing' | 'paused' | 'waiting'), on.end() and on.trouble(message).

let api = null;
function youtubeApi() {
  api ??= new Promise((done, fail) => {
    window.onYouTubeIframeAPIReady = () => done(window.YT);
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { api = null; fail(new Error('offline')); };
    document.head.append(s);
  });
  return api;
}

const TROUBLE = {
  2: 'That link doesn’t lead to a video.',
  5: 'This video can’t play in the browser.',
  100: 'This video has been taken down.',
  101: 'This video can only be watched on YouTube.',
  150: 'This video can only be watched on YouTube.',
  153: 'YouTube wouldn’t play this video here.',
};

export class YouTubePlayer {
  constructor(place, videoId, on) {
    this.on = on;
    this.playing = false;
    this.known = { time: 0, at: 0 };
    this.speed = 1;
    const spot = document.createElement('div');
    place.replaceChildren(spot);
    this.ready = youtubeApi().then((YT) => new Promise((done) => {
      if (this.stopped) return;
      this.player = new YT.Player(spot, {
        videoId,
        width: '100%',
        height: '100%',
        playerVars: { playsinline: 1, rel: 0, origin: location.origin },
        events: {
          onReady: () => { this.player.setVolume(this.wanted ?? 70); if (!this.held) this.player.playVideo(); done(); },
          onStateChange: ({ data }) => this.#changed(data, YT.PlayerState),
          onError: ({ data }) => on.trouble(TROUBLE[data] ?? 'This video won’t play.'),
        },
      });
    })).catch(() => on.trouble('YouTube isn’t answering. Check the internet connection.'));
  }

  #changed(state, S) {
    this.playing = state === S.PLAYING;
    this.known = { time: this.player.getCurrentTime(), at: performance.now() };
    if (state === S.ENDED) this.on.end();
    else if (state === S.PLAYING) this.on.state('playing');
    else if (state === S.PAUSED) this.on.state('paused');
    else if (state === S.BUFFERING) this.on.state('waiting');
  }

  /** YouTube only says where it is a few times a second, so keep count in between. */
  get time() {
    const said = this.player?.getCurrentTime?.() ?? 0;
    const now = performance.now();
    if (!this.playing) return said;
    const counted = this.known.time + ((now - this.known.at) / 1000) * this.speed;
    if (said !== this.known.said) {
      // A small difference is the reading being a little old. A big one is a jump.
      const off = said - counted;
      this.known = { said, time: Math.abs(off) > 0.35 ? said : counted + off * 0.15, at: now };
      return this.known.time;
    }
    return counted;
  }

  get length() { return this.player?.getDuration?.() ?? 0; }
  // Either may be asked for before the video has loaded.
  play() { this.held = false; this.player?.playVideo?.(); }
  pause() { this.held = true; this.player?.pauseVideo?.(); }
  seek(t) { this.player?.seekTo?.(t, true); this.known = { time: t, at: performance.now() }; }
  set volume(v) { this.wanted = v; this.player?.setVolume?.(v); }
  /** 1 is normal speed. YouTube has its own slower speeds. */
  set rate(v) { this.speed = v; this.player?.setPlaybackRate?.(v); }
  stop() { this.stopped = true; this.playing = false; this.player?.destroy?.(); this.player = null; }
}

export class FilePlayer {
  constructor(place, file, on, ctx, steps = 0) {
    this.on = on;
    this.ctx = ctx;
    this.url = URL.createObjectURL(file);
    this.media = document.createElement(file.type.startsWith('video') ? 'video' : 'audio');
    this.media.src = this.url;
    this.media.playsInline = true;
    place.replaceChildren(this.media);
    this.music = ctx.createGain(); // before the volume, so the key can be heard even when it's turned down
    this.gain = ctx.createGain();
    this.music.connect(this.gain).connect(ctx.destination);
    this.source = ctx.createMediaElementSource(this.media);
    this.source.connect(this.music);
    this.lag = 0;
    this.media.addEventListener('playing', () => on.state('playing'));
    this.media.addEventListener('pause', () => !this.media.ended && on.state('paused'));
    this.media.addEventListener('waiting', () => on.state('waiting'));
    this.media.addEventListener('ended', () => on.end());
    this.media.addEventListener('error', () => !this.stopped && on.trouble('This file won’t play. Try an MP3, M4A, WAV or MP4.'));
    this.ready = this.setSteps(steps).then(() => !this.stopped && !this.held && this.media.play()).catch(() => {});
  }

  /** Moves the key by this many semitones without changing the speed. */
  async setSteps(steps) {
    this.steps = steps;
    if (steps) await (this.making ??= this.#makeStretch()); // made once, however fast the button is pressed
    if (this.stopped || this.steps !== steps) return; // a later press has taken over
    this.source.disconnect();
    if (steps) {
      this.stretch.schedule({ active: true, semitones: steps });
      this.source.connect(this.stretch);
    } else {
      this.stretch?.schedule({ active: false });
      this.source.connect(this.music);
    }
  }

  async #makeStretch() {
    const { default: SignalsmithStretch } = await import('../vendor/SignalsmithStretch.mjs');
    this.stretch = await SignalsmithStretch(this.ctx, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
    this.stretch.connect(this.music);
    this.lag = await this.stretch.latency();
  }

  get playing() { return !this.media.paused && !this.media.ended; }
  get time() { return Math.max(0, this.media.currentTime - ((this.steps ? this.lag : 0) + (this.ctx.outputLatency || 0)) * this.media.playbackRate); }
  get length() { return Number.isFinite(this.media.duration) ? this.media.duration : 0; }
  play() { this.held = false; this.media.play().catch(() => {}); }
  pause() { this.held = true; this.media.pause(); }
  seek(t) { this.media.currentTime = t; }
  set rate(v) { this.media.playbackRate = v; }
  set volume(v) { this.gain.gain.setTargetAtTime((v / 100) ** 2, this.ctx.currentTime, 0.02); }
  stop() {
    this.stopped = true;
    this.media.pause();
    this.source.disconnect();
    this.stretch?.disconnect();
    this.gain.disconnect();
    this.media.remove();
    URL.revokeObjectURL(this.url);
  }
}
