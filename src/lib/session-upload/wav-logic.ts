// A WAV file read a piece at a time. src/lib/speech-wav.ts reads a whole
// dictation clip at once; a four-hour session in WAV is two gigabytes, so
// this one finds where the samples start from the header alone and turns
// any slice of them into floats. Pure, for the decoder and the tests.

export type WavLayout = {
  format: "pcm16" | "pcm24" | "pcm32" | "float32" | "pcm8";
  channels: number;
  sampleRate: number;
  // Where the samples begin and how many bytes of them there are (the size
  // a recorder that never finished writes as 0 or 0xffffffff: then to the
  // end of the file).
  dataOffset: number;
  dataBytes: number | null;
  bytesPerFrame: number;
};

// From the first bytes of the file (64 KB covers every header seen in the
// wild, a broadcast WAV's long bext chunk included). Null for a WAV whose
// samples are compressed (ADPCM, a-law) or whose data chunk lies further on.
export function readWavLayout(head: Uint8Array): WavLayout | null {
  if (head.length < 12) return null;
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const tag = (at: number) => String.fromCharCode(...head.subarray(at, at + 4));
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;
  let formatTag = 0;
  let channels = 0;
  let sampleRate = 0;
  let bits = 0;
  let at = 12;
  while (at + 8 <= head.length) {
    const id = tag(at);
    const size = view.getUint32(at + 4, true);
    const body = at + 8;
    if (id === "fmt " && body + 16 <= head.length) {
      formatTag = view.getUint16(body, true);
      channels = view.getUint16(body + 2, true);
      sampleRate = view.getUint32(body + 4, true);
      bits = view.getUint16(body + 14, true);
      // WAVE_FORMAT_EXTENSIBLE names the real format in its sub-format GUID.
      if (formatTag === 0xfffe && size >= 40 && body + 26 <= head.length) {
        formatTag = view.getUint16(body + 24, true);
      }
    } else if (id === "data") {
      const format = wavFormat(formatTag, bits);
      if (!format || channels < 1 || !sampleRate) return null;
      const bytesPerFrame = (bits / 8) * channels;
      return {
        format,
        channels,
        sampleRate,
        dataOffset: body,
        dataBytes: size === 0 || size === 0xffffffff ? null : size,
        bytesPerFrame,
      };
    }
    at = body + size + (size % 2);
  }
  return null;
}

function wavFormat(tag: number, bits: number): WavLayout["format"] | null {
  if (tag === 1 && bits === 16) return "pcm16";
  if (tag === 1 && bits === 24) return "pcm24";
  if (tag === 1 && bits === 32) return "pcm32";
  if (tag === 1 && bits === 8) return "pcm8";
  if (tag === 3 && bits === 32) return "float32";
  return null;
}

// Whole frames of samples, one Float32Array per channel. `bytes` must hold
// a whole number of frames (the decoder carries any leftover to the next
// read).
export function wavFramesToFloat(bytes: Uint8Array, layout: WavLayout): Float32Array[] {
  const frames = Math.floor(bytes.length / layout.bytesPerFrame);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = Array.from({ length: layout.channels }, () => new Float32Array(frames));
  const width = layout.bytesPerFrame / layout.channels;
  for (let frame = 0; frame < frames; frame += 1) {
    for (let channel = 0; channel < layout.channels; channel += 1) {
      const at = frame * layout.bytesPerFrame + channel * width;
      let value: number;
      switch (layout.format) {
        case "pcm16":
          value = view.getInt16(at, true) / 0x8000;
          break;
        case "pcm24":
          value = ((bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16)) << 8 >> 8) / 0x800000;
          break;
        case "pcm32":
          value = view.getInt32(at, true) / 0x80000000;
          break;
        case "pcm8":
          value = (bytes[at] - 128) / 128;
          break;
        default:
          value = view.getFloat32(at, true);
      }
      out[channel][frame] = value;
    }
  }
  return out;
}

// 16 kHz mono 16-bit samples (a "Record here" take) as floats.
export function pcm16ToFloat(bytes: Uint8Array): Float32Array {
  const frames = Math.floor(bytes.length / 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, frames * 2);
  const out = new Float32Array(frames);
  for (let index = 0; index < frames; index += 1) {
    out[index] = view.getInt16(index * 2, true) / 0x8000;
  }
  return out;
}
