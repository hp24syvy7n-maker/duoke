// Passes sound to the page in small pieces, each stamped with its place in time.
const SIZE = 512;

class Tap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.piece = new Float32Array(SIZE);
    this.used = 0;
  }

  process(inputs) {
    const input = inputs[0][0];
    for (let i = 0; i < 128; i++) {
      this.piece[this.used++] = input ? input[i] : 0;
      if (this.used === SIZE) {
        // Frame number of the first sample after this piece.
        const end = currentFrame + i + 1;
        this.port.postMessage({ end, samples: this.piece }, [this.piece.buffer]);
        this.piece = new Float32Array(SIZE);
        this.used = 0;
      }
    }
    return true;
  }
}

registerProcessor('tap', Tap);
