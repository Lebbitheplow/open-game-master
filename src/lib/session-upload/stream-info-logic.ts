// How long a recording is, read from its own bytes before it is decoded,
// so the progress line can say "1 h 12 min of 3 h 40 min" from the start.
// Where a format does not say (a browser's WebM, a raw MP3 with no header
// of its length), the decoder works it out as it goes from how many bytes
// a second of sound has taken so far. Pure, for the decoder and the tests.

// FLAC: STREAMINFO always follows the "fLaC" marker and its 4-byte block
// header, and holds the sample rate and the total samples.
export function flacSeconds(head: Uint8Array): number | null {
  if (head.length < 8 + 18 + 8 || String.fromCharCode(...head.subarray(0, 4)) !== "fLaC") return null;
  const info = 8;
  const rate = (head[info + 10] << 12) | (head[info + 11] << 4) | (head[info + 12] >> 4);
  const total = (head[info + 13] & 0x0f) * 2 ** 32 + ((head[info + 14] << 24) >>> 0) + (head[info + 15] << 16) + (head[info + 16] << 8) + head[info + 17];
  return rate && total ? total / rate : null;
}

// Ogg: the last page's granule position counts samples from the start (at
// 48 kHz for Opus, less the encoder's pre-skip; at the stream's rate for
// Vorbis).
export function oggSeconds(head: Uint8Array, tail: Uint8Array, kind: "opus" | "vorbis"): number | null {
  const rate = kind === "opus" ? 48_000 : vorbisRate(head);
  const preSkip = kind === "opus" ? opusPreSkip(head) : 0;
  if (!rate) return null;
  for (let at = tail.length - 27; at >= 0; at -= 1) {
    if (tail[at] === 0x4f && tail[at + 1] === 0x67 && tail[at + 2] === 0x67 && tail[at + 3] === 0x53) {
      const view = new DataView(tail.buffer, tail.byteOffset + at + 6, 8);
      const granule = view.getUint32(0, true) + view.getUint32(4, true) * 2 ** 32;
      if (granule > 0 && granule < 2 ** 52) return Math.max(0, granule - preSkip) / rate;
    }
  }
  return null;
}

function findAscii(bytes: Uint8Array, text: string): number {
  outer: for (let at = 0; at <= bytes.length - text.length; at += 1) {
    for (let index = 0; index < text.length; index += 1) {
      if (bytes[at + index] !== text.charCodeAt(index)) continue outer;
    }
    return at;
  }
  return -1;
}

function opusPreSkip(head: Uint8Array): number {
  const at = findAscii(head.subarray(0, 300), "OpusHead");
  return at >= 0 && at + 12 <= head.length ? head[at + 10] | (head[at + 11] << 8) : 0;
}

function vorbisRate(head: Uint8Array): number {
  const at = findAscii(head.subarray(0, 300), "\x01vorbis");
  if (at < 0 || at + 16 > head.length) return 0;
  return head[at + 12] | (head[at + 13] << 8) | (head[at + 14] << 16) | ((head[at + 15] << 24) >>> 0);
}

// The running guess for a recording that does not say its length: the
// whole file at the rate the part read so far was spent.
export function extrapolatedSeconds(fileBytes: number, bytesRead: number, secondsDecoded: number): number | null {
  if (bytesRead <= 0 || secondsDecoded <= 0) return null;
  return (fileBytes * secondsDecoded) / bytesRead;
}
