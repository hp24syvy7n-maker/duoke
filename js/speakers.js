// Plays the voices through the laptop, and turns them down if they start to squeal.
//
// A squeal is the speakers being picked up by a phone, played again, and round it
// goes. To tell one from loud singing, mute the speakers for a moment: a singer
// carries on in the microphone, a squeal dies away.

const CHECK_MS = 60;
const LOUD_CHECKS = 20; // this many loud checks in a row is suspicious
const TONE_CHECKS = 10; // and so is this long on one pure, steady tone
const LIMITING_DB = 3; // the limiter is working this hard
const PURE = 0.92; // share of the sound in one tone
const DROP_DB = 8;
const LEAVE_ALONE_MS = 8000; // after a false alarm

const toDb = (power) => 10 * Math.log10(power + 1e-10);
const rest = (ms) => new Promise((r) => setTimeout(r, ms));

export class Speakers {
  constructor(ctx, onSqueal) {
    this.ctx = ctx;
    this.onSqueal = onSqueal;
    this.on = false;
    this.volume = 0.6;
    this.squeals = 0;
    this.tripMs = 300; // microphone to speakers; set once it has been measured

    this.input = ctx.createGain(); // voices plug in here
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.limit = ctx.createDynamicsCompressor();
    this.limit.threshold.value = -10;
    this.limit.knee.value = 4;
    this.limit.ratio.value = 20;
    this.limit.attack.value = 0.002;
    this.limit.release.value = 0.12;
    this.input.connect(this.gain).connect(this.limit).connect(ctx.destination);

    this.ears = ctx.createAnalyser();
    this.ears.fftSize = 2048;
    this.ears.smoothingTimeConstant = 0;
    this.input.connect(this.ears);
    this.wave = new Float32Array(this.ears.fftSize);
    this.bins = new Float32Array(this.ears.frequencyBinCount);

    this.loud = 0;
    this.tone = 0;
    this.lastPeak = -1;
    this.quietUntil = 0;
    this.checking = false;
    setInterval(() => this.#watch(), CHECK_MS);
  }

  set({ on = this.on, volume = this.volume }) {
    this.on = on;
    this.volume = volume;
    this.loud = this.tone = 0;
    if (!this.checking) this.#open(on);
  }

  #open(open) {
    this.gain.gain.setTargetAtTime(open ? this.volume ** 2 * 2.5 : 0, this.ctx.currentTime, 0.01);
  }

  #level() {
    this.ears.getFloatTimeDomainData(this.wave);
    let sum = 0;
    for (const v of this.wave) sum += v * v;
    return toDb(sum / this.wave.length);
  }

  #steadyTone() {
    this.ears.getFloatFrequencyData(this.bins);
    let total = 0;
    let peak = 1;
    for (let i = 1; i < this.bins.length; i++) {
      total += 10 ** (this.bins[i] / 10);
      if (this.bins[i] > this.bins[peak]) peak = i;
    }
    let near = 0;
    for (let i = Math.max(1, peak - 2); i <= peak + 2; i++) near += 10 ** ((this.bins[i] ?? -200) / 10);
    const steady = this.bins[peak] > -40 && near / total > PURE && Math.abs(peak - this.lastPeak) <= 1;
    this.lastPeak = peak;
    return steady;
  }

  #watch() {
    if (!this.on || this.checking) return;
    this.loud = this.limit.reduction < -LIMITING_DB ? this.loud + 1 : 0;
    this.tone = this.#steadyTone() ? this.tone + 1 : 0;
    const suspicious = this.loud >= LOUD_CHECKS || this.tone >= TONE_CHECKS;
    if (suspicious && performance.now() > this.quietUntil) this.#check();
  }

  async #check() {
    this.checking = true;
    const before = this.#level();
    this.#open(false);
    await rest(Math.min(700, this.tripMs + 120));
    const dropped = before - this.#level() > DROP_DB;
    if (dropped) {
      this.squeals++;
      this.volume *= 0.6;
      await rest(400); // let it die away completely
    } else {
      this.quietUntil = performance.now() + LEAVE_ALONE_MS;
    }
    this.checking = false;
    this.set({});
    if (dropped) this.onSqueal();
  }
}
