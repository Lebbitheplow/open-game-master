// The sound features a voice-print model hears: 80 log mel filter banks
// every 10 ms, computed the way Kaldi does (25 ms Povey window,
// pre-emphasis 0.97, DC removed, edges reflected), which is what the
// speaker models were trained on. Written out here rather than pulled
// from a native library so it runs wherever the server's JavaScript
// does. Pure, for the separator and the tests.

const RATE = 16_000;
const FRAME_LENGTH = 400;
const FRAME_SHIFT = 160;
const FFT_SIZE = 512;
const MEL_BINS = 80;
const LOW_HZ = 20;
const HIGH_HZ = RATE / 2 - 400;
const PREEMPHASIS = 0.97;
const EPSILON = 1.1920928955078125e-7;

const mel = (hz: number) => 1127 * Math.log(1 + hz / 700);

type Tables = { window: Float32Array; banks: { first: number; weights: Float32Array }[]; cos: Float64Array; sin: Float64Array; reversed: Uint16Array };

let tables: Tables | null = null;

function buildTables(): Tables {
  const window = new Float32Array(FRAME_LENGTH);
  for (let i = 0; i < FRAME_LENGTH; i += 1) {
    window[i] = Math.pow(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME_LENGTH - 1)), 0.85);
  }
  const bins = FFT_SIZE / 2;
  const melLow = mel(LOW_HZ);
  const melHigh = mel(HIGH_HZ);
  const delta = (melHigh - melLow) / (MEL_BINS + 1);
  const banks: Tables["banks"] = [];
  for (let bin = 0; bin < MEL_BINS; bin += 1) {
    const left = melLow + bin * delta;
    const centre = left + delta;
    const right = centre + delta;
    let first = -1;
    const weights: number[] = [];
    for (let i = 0; i < bins; i += 1) {
      const m = mel((RATE * i) / FFT_SIZE);
      if (m > left && m < right) {
        if (first < 0) first = i;
        weights.push(m <= centre ? (m - left) / (centre - left) : (right - m) / (right - centre));
      } else if (first >= 0) {
        break;
      }
    }
    banks.push({ first: Math.max(0, first), weights: Float32Array.from(weights) });
  }
  const cos = new Float64Array(FFT_SIZE / 2);
  const sin = new Float64Array(FFT_SIZE / 2);
  for (let i = 0; i < FFT_SIZE / 2; i += 1) {
    cos[i] = Math.cos((-2 * Math.PI * i) / FFT_SIZE);
    sin[i] = Math.sin((-2 * Math.PI * i) / FFT_SIZE);
  }
  const bits = Math.log2(FFT_SIZE);
  const reversed = new Uint16Array(FFT_SIZE);
  for (let i = 0; i < FFT_SIZE; i += 1) {
    let r = 0;
    for (let b = 0; b < bits; b += 1) r |= ((i >> b) & 1) << (bits - 1 - b);
    reversed[i] = r;
  }
  return { window, banks, cos, sin, reversed };
}

// In-place radix-2 FFT of a real frame; leaves the power spectrum's first
// half in `power`.
function powerSpectrum(frame: Float64Array, power: Float64Array, t: Tables) {
  const re = new Float64Array(FFT_SIZE);
  const im = new Float64Array(FFT_SIZE);
  for (let i = 0; i < FFT_SIZE; i += 1) re[t.reversed[i]] = frame[i];
  for (let size = 2; size <= FFT_SIZE; size *= 2) {
    const half = size / 2;
    const step = FFT_SIZE / size;
    for (let start = 0; start < FFT_SIZE; start += size) {
      for (let k = 0; k < half; k += 1) {
        const wr = t.cos[k * step];
        const wi = t.sin[k * step];
        const a = start + k;
        const b = a + half;
        const tr = re[b] * wr - im[b] * wi;
        const ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
  for (let i = 0; i < FFT_SIZE / 2; i += 1) power[i] = re[i] * re[i] + im[i] * im[i];
}

// Kaldi's frame count without snipped edges: one frame per 10 ms, the
// first centred on the first 5 ms.
export function frameCount(samples: number): number {
  return Math.floor((samples + FRAME_SHIFT / 2) / FRAME_SHIFT);
}

// Log mel filter banks, frames x 80, with each bank's mean over the
// stretch taken off (the speaker models expect it).
export function fbank(samples: Float32Array): { frames: number; features: Float32Array } {
  const t = (tables ??= buildTables());
  const frames = frameCount(samples.length);
  const features = new Float32Array(frames * MEL_BINS);
  const frame = new Float64Array(FFT_SIZE);
  const power = new Float64Array(FFT_SIZE / 2);
  const n = samples.length;
  const reflect = (index: number) => {
    let i = index;
    while (i < 0 || i >= n) i = i < 0 ? -i - 1 : 2 * n - 1 - i;
    return i;
  };
  for (let f = 0; f < frames; f += 1) {
    const begin = f * FRAME_SHIFT + FRAME_SHIFT / 2 - FRAME_LENGTH / 2;
    let mean = 0;
    for (let i = 0; i < FRAME_LENGTH; i += 1) {
      const at = begin + i;
      frame[i] = samples[at >= 0 && at < n ? at : reflect(at)];
      mean += frame[i];
    }
    mean /= FRAME_LENGTH;
    for (let i = 0; i < FRAME_LENGTH; i += 1) frame[i] -= mean;
    for (let i = FRAME_LENGTH - 1; i > 0; i -= 1) frame[i] -= PREEMPHASIS * frame[i - 1];
    frame[0] -= PREEMPHASIS * frame[0];
    for (let i = 0; i < FRAME_LENGTH; i += 1) frame[i] *= t.window[i];
    frame.fill(0, FRAME_LENGTH);
    powerSpectrum(frame, power, t);
    for (let bin = 0; bin < MEL_BINS; bin += 1) {
      const { first, weights } = t.banks[bin];
      let energy = 0;
      for (let i = 0; i < weights.length; i += 1) energy += weights[i] * power[first + i];
      features[f * MEL_BINS + bin] = Math.log(Math.max(energy, EPSILON));
    }
  }
  if (frames) {
    for (let bin = 0; bin < MEL_BINS; bin += 1) {
      let mean = 0;
      for (let f = 0; f < frames; f += 1) mean += features[f * MEL_BINS + bin];
      mean /= frames;
      for (let f = 0; f < frames; f += 1) features[f * MEL_BINS + bin] -= mean;
    }
  }
  return { frames, features };
}

export const FBANK_BINS = MEL_BINS;
