// Which decoder reads a recording, from its first bytes. A table brings
// whatever its phone, its recorder or its Discord bot made, and the name
// is only a hint (a ".ogg" may hold Opus or Vorbis, a ".m4a" renamed
// ".mp3" still plays): the bytes decide. Pure, so the upload route can
// refuse a file at its first piece and the tests can read every shape.

export type AudioFormat =
  | "wav"
  | "mp3"
  | "flac"
  | "ogg-opus"
  | "ogg-vorbis"
  | "webm"
  | "mp4"
  | "adts"
  // Raw 16 kHz mono 16-bit samples: what "Record here" sends, in order.
  | "pcm16k";

// The extensions the picker offers. The bytes still decide; these only say
// what the file input lists and what a zip's tracks are looked for by.
export const AUDIO_EXTENSIONS = [".mp3", ".m4a", ".mp4", ".aac", ".wav", ".ogg", ".oga", ".opus", ".webm", ".flac"] as const;

export function looksLikeAudioName(name: string): boolean {
  const lower = name.toLowerCase();
  return AUDIO_EXTENSIONS.some((extension) => lower.endsWith(extension));
}

const ascii = (bytes: Uint8Array, at: number, length: number) =>
  String.fromCharCode(...bytes.subarray(at, Math.min(bytes.length, at + length)));

function indexOfAscii(bytes: Uint8Array, text: string, from = 0, to = bytes.length): number {
  const first = text.charCodeAt(0);
  outer: for (let at = from; at <= Math.min(to, bytes.length) - text.length; at += 1) {
    if (bytes[at] !== first) continue;
    for (let index = 1; index < text.length; index += 1) {
      if (bytes[at + index] !== text.charCodeAt(index)) continue outer;
    }
    return at;
  }
  return -1;
}

// An MPEG audio frame header at `at`: a sync word, a layer that exists, a
// bitrate and a sample rate that are not the reserved values. ADTS shares
// the sync word but always says layer 0, which MPEG audio never does.
function mpegFrameAt(bytes: Uint8Array, at: number): boolean {
  if (at + 4 > bytes.length || bytes[at] !== 0xff || (bytes[at + 1] & 0xe0) !== 0xe0) return false;
  const layer = (bytes[at + 1] >> 1) & 0x03;
  const version = (bytes[at + 1] >> 3) & 0x03;
  const bitrate = bytes[at + 2] >> 4;
  const rate = (bytes[at + 2] >> 2) & 0x03;
  return layer !== 0 && version !== 1 && bitrate !== 0x0f && bitrate !== 0 && rate !== 0x03;
}

function adtsFrameAt(bytes: Uint8Array, at: number): boolean {
  return at + 7 <= bytes.length && bytes[at] === 0xff && (bytes[at + 1] & 0xf6) === 0xf0;
}

// The first bytes of a file (a few KB is plenty), or null when no decoder
// here reads it.
export function sniffAudioFormat(head: Uint8Array): AudioFormat | null {
  if (head.length < 12) {
    return null;
  }
  if (ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 4) === "WAVE") {
    return "wav";
  }
  if (ascii(head, 0, 4) === "fLaC") {
    return "flac";
  }
  if (ascii(head, 0, 4) === "OggS") {
    // The first page carries the codec's identification header.
    if (indexOfAscii(head, "OpusHead", 0, 200) >= 0) return "ogg-opus";
    if (indexOfAscii(head, "vorbis", 0, 200) >= 0) return "ogg-vorbis";
    return null;
  }
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
    return "webm";
  }
  if (ascii(head, 4, 4) === "ftyp") {
    return "mp4";
  }
  // An ID3 tag sits in front of most MP3s, and of some raw AAC: skip it and
  // look at the frame behind it.
  let at = 0;
  if (ascii(head, 0, 3) === "ID3" && head.length >= 10) {
    const size = ((head[6] & 0x7f) << 21) | ((head[7] & 0x7f) << 14) | ((head[8] & 0x7f) << 7) | (head[9] & 0x7f);
    at = 10 + size;
    if (at + 4 > head.length) {
      // A tag longer than the head read: the name of what follows is all
      // that is left to go on, and an ID3 tag is an MP3's far more often.
      return "mp3";
    }
  }
  if (adtsFrameAt(head, at)) return "adts";
  if (mpegFrameAt(head, at)) return "mp3";
  return null;
}

// What a refused file reads, in plain words.
export function unreadableFormatReason(name: string): string {
  return `${name || "That file"} is not a recording this server can read. Send an MP3, M4A, WAV, OGG, OPUS, WEBM or FLAC file, or a zip of them.`;
}
