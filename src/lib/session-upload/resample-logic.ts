// Any recording's sound as Whisper hears it: one channel at 16 kHz. Every
// decoder here hands its own rate and channel count to this, a block at a
// time, so a four-hour file never sits whole in memory. Windowed-sinc,
// because a plain pick-every-third-sample folds the hiss above 8 kHz back
// into the voices. Pure, for the decoder and the tests.

export const TARGET_RATE = 16_000;
const PHASES = 256;
const ZERO_CROSSINGS = 8;

function sinc(x: number): number {
  return x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
}

export class MonoResampler {
  private readonly inputRate: number;
  private readonly ratio: number;
  private readonly half: number;
  private readonly table: Float32Array[];
  private buffer = new Float32Array(0);
  // Where the next output sample is centred, in input samples from the
  // start of `buffer`.
  private position: number;

  constructor(inputRate: number) {
    this.inputRate = inputRate;
    this.ratio = inputRate / TARGET_RATE;
    // Below the output's Nyquist, with a little room for the window's slope.
    const cutoff = Math.min(1, 1 / this.ratio) * 0.92;
    this.half = Math.ceil(ZERO_CROSSINGS / cutoff);
    this.table = Array.from({ length: PHASES }, (_, phase) => {
      const fraction = phase / PHASES;
      const taps = new Float32Array(this.half * 2);
      let sum = 0;
      for (let tap = 0; tap < taps.length; tap += 1) {
        const x = tap - this.half + 1 - fraction;
        const window = 0.5 + 0.5 * Math.cos((Math.PI * x) / (this.half + 1));
        taps[tap] = cutoff * sinc(cutoff * x) * window;
        sum += taps[tap];
      }
      for (let tap = 0; tap < taps.length; tap += 1) taps[tap] /= sum;
      return taps;
    });
    // Silence before the first sample, so the first output has history.
    this.buffer = new Float32Array(this.half);
    this.position = this.half;
  }

  // One block of the recording, a Float32Array per channel (the channels
  // are averaged). Returns the 16 kHz samples it completes.
  push(channels: Float32Array[]): Float32Array {
    const mono = mixDown(channels);
    if (this.inputRate === TARGET_RATE) {
      return mono;
    }
    const joined = new Float32Array(this.buffer.length + mono.length);
    joined.set(this.buffer);
    joined.set(mono, this.buffer.length);
    this.buffer = joined;
    return this.drain(this.buffer.length);
  }

  // The last samples, once the recording has ended.
  flush(): Float32Array {
    if (this.inputRate === TARGET_RATE) {
      return new Float32Array(0);
    }
    const end = this.buffer.length;
    const padded = new Float32Array(end + this.half + 1);
    padded.set(this.buffer);
    this.buffer = padded;
    return this.drain(end + this.half + 1, end);
  }

  private drain(available: number, stopAt = Infinity): Float32Array {
    const out = new Float32Array(Math.max(0, Math.ceil((available - this.position) / this.ratio) + 1));
    let written = 0;
    const taps = this.half * 2;
    while (Math.floor(this.position) + this.half < available && this.position < stopAt && written < out.length) {
      const base = Math.floor(this.position);
      const kernel = this.table[Math.min(PHASES - 1, Math.round((this.position - base) * PHASES))];
      let sum = 0;
      const from = base - this.half + 1;
      for (let tap = 0; tap < taps; tap += 1) {
        sum += this.buffer[from + tap] * kernel[tap];
      }
      out[written] = sum;
      written += 1;
      this.position += this.ratio;
    }
    // Keep only the history the next output needs.
    const keepFrom = Math.max(0, Math.floor(this.position) - this.half);
    if (keepFrom > 0) {
      this.buffer = this.buffer.slice(keepFrom);
      this.position -= keepFrom;
    }
    return out.subarray(0, written);
  }
}

export function mixDown(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) {
    return channels[0];
  }
  const length = Math.min(...channels.map((channel) => channel.length));
  const out = new Float32Array(length);
  for (const channel of channels) {
    for (let index = 0; index < length; index += 1) out[index] += channel[index];
  }
  for (let index = 0; index < length; index += 1) out[index] /= channels.length;
  return out;
}
