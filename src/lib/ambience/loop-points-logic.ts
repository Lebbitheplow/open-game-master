// Loop points written into a music file, read so the player can loop the
// part a composer meant to repeat (issue 1262).
//
// Game soundtracks and the tools that cut them mark a loop with tags:
// LOOPSTART and LOOPLENGTH (or LOOPEND), counted in samples, in an Ogg
// file's comments or an mp3's ID3 TXXX frames; a WAV carries the same thing
// in its "smpl" chunk. The first lap plays the intro, every later lap jumps
// from the loop's end back to its start, and the outro is heard only when the
// music moves on. A file without them loops whole, as it always did.
//
// Pure: it reads through a byte reader, so the library hands it a file and
// the tests hand it a buffer. Anything it cannot make sense of is "no loop",
// never an error: a hand-dropped file must still play.

export type LoopPoints = {
  // Seconds into the file. No end means the loop runs to the end of the file.
  start: number;
  end?: number;
};

export type ByteReader = {
  size: number;
  read(offset: number, length: number): Uint8Array;
};

// Opus always decodes at 48 kHz, so its sample counts are in that clock
// whatever rate the source was recorded at.
export const OPUS_RATE = 48000;
// How much of an Ogg file's start to look through for its comment header,
// which a cover picture can make long.
const OGG_HEADER_LIMIT = 4 * 1024 * 1024;
// A loop shorter than this is a tag gone wrong, not music.
const MIN_LOOP_SECONDS = 0.5;

export function u32(bytes: Uint8Array, at: number): number {
  return (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16)) + bytes[at + 3] * 0x1000000;
}

export function u32be(bytes: Uint8Array, at: number): number {
  return bytes[at] * 0x1000000 + ((bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]);
}

export function ascii(bytes: Uint8Array, at: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(at, at + length));
}

function sampleCount(value: string | undefined): number | null {
  if (value === undefined || !/^\s*\d+\s*$/.test(value)) {
    return null;
  }
  return Number(value.trim());
}

// LOOPSTART with LOOPLENGTH or LOOPEND, in samples, to seconds. Tag names are
// matched without regard to case, as the tools that write them differ.
export function loopFromTags(tags: Record<string, string>, rate: number): LoopPoints | null {
  const upper: Record<string, string> = {};
  for (const [key, value] of Object.entries(tags)) {
    upper[key.trim().toUpperCase()] = value;
  }
  const start = sampleCount(upper.LOOPSTART);
  if (start === null || !(rate > 0)) {
    return null;
  }
  const length = sampleCount(upper.LOOPLENGTH);
  const end = length !== null ? start + length : sampleCount(upper.LOOPEND);
  return loopFromSamples(start, end, rate);
}

function loopFromSamples(start: number, end: number | null, rate: number): LoopPoints | null {
  const startSeconds = start / rate;
  if (end === null) {
    return { start: startSeconds };
  }
  const endSeconds = end / rate;
  if (endSeconds - startSeconds < MIN_LOOP_SECONDS) {
    return null;
  }
  return { start: startSeconds, end: endSeconds };
}

// ---- Ogg (Vorbis and Opus) ----

// The first two packets of the file's first stream: the identification
// header (which carries the rate) and the comment header.
export function oggHeaderPackets(reader: ByteReader): Uint8Array[] {
  const packets: Uint8Array[] = [];
  let pieces: Uint8Array[] = [];
  let offset = 0;
  let serial: number | null = null;
  const limit = Math.min(reader.size, OGG_HEADER_LIMIT);
  while (offset + 27 <= limit && packets.length < 2) {
    const head = reader.read(offset, 27);
    if (ascii(head, 0, 4) !== "OggS") {
      return [];
    }
    const segments = head[26];
    const table = reader.read(offset + 27, segments);
    let body = offset + 27 + segments;
    const pageSerial = u32(head, 14);
    serial ??= pageSerial;
    for (const lacing of table) {
      if (pageSerial === serial) {
        pieces.push(reader.read(body, lacing));
        if (lacing < 255) {
          const length = pieces.reduce((sum, part) => sum + part.length, 0);
          const packet = new Uint8Array(length);
          let at = 0;
          for (const part of pieces) {
            packet.set(part, at);
            at += part.length;
          }
          packets.push(packet);
          pieces = [];
        }
      }
      body += lacing;
    }
    offset = body;
  }
  return packets;
}

export function vorbisComments(packet: Uint8Array, from: number): Record<string, string> {
  const tags: Record<string, string> = {};
  const decoder = new TextDecoder();
  let at = from;
  if (at + 4 > packet.length) {
    return tags;
  }
  at += 4 + u32(packet, at);
  if (at + 4 > packet.length) {
    return tags;
  }
  const count = u32(packet, at);
  at += 4;
  for (let index = 0; index < count && at + 4 <= packet.length; index += 1) {
    const length = u32(packet, at);
    at += 4;
    if (at + length > packet.length) {
      break;
    }
    const comment = decoder.decode(packet.subarray(at, at + length));
    at += length;
    const equals = comment.indexOf("=");
    if (equals > 0) {
      tags[comment.slice(0, equals)] = comment.slice(equals + 1);
    }
  }
  return tags;
}

function oggLoop(reader: ByteReader): LoopPoints | null {
  const [id, comment] = oggHeaderPackets(reader);
  if (!id || !comment) {
    return null;
  }
  if (id[0] === 1 && ascii(id, 1, 6) === "vorbis" && comment[0] === 3 && ascii(comment, 1, 6) === "vorbis") {
    return loopFromTags(vorbisComments(comment, 7), u32(id, 12));
  }
  if (ascii(id, 0, 8) === "OpusHead" && ascii(comment, 0, 8) === "OpusTags") {
    return loopFromTags(vorbisComments(comment, 8), OPUS_RATE);
  }
  return null;
}

// ---- WAV ----

// Whether these eight bytes open a chunk: its name is four printable
// letters. A recording cut short leaves its sound chunk's length at zero, and
// the walk then read the sound itself as chunks, eight bytes at a time
// through every second of silence, with the server waiting on it.
export function isChunk(head: Uint8Array): boolean {
  return /^[\x20-\x7e]{4}$/.test(ascii(head, 0, 4));
}

function wavLoop(reader: ByteReader): LoopPoints | null {
  if (reader.size < 12) {
    return null;
  }
  const riff = reader.read(0, 12);
  if (ascii(riff, 0, 4) !== "RIFF" || ascii(riff, 8, 4) !== "WAVE") {
    return null;
  }
  let rate = 0;
  let loop: { start: number; end: number } | null = null;
  // The smpl chunk usually sits after the audio, so the walk reads only
  // each chunk's header and skips the data.
  for (let at = 12; at + 8 <= reader.size; ) {
    const head = reader.read(at, 8);
    if (!isChunk(head)) {
      break;
    }
    const kind = ascii(head, 0, 4);
    const size = u32(head, 4);
    if (kind === "fmt " && size >= 8) {
      rate = u32(reader.read(at + 8, 8), 4);
    } else if (kind === "smpl" && size >= 36 + 24) {
      const chunk = reader.read(at + 8, 36 + 24);
      if (u32(chunk, 28) > 0) {
        // The loop's last sample is inclusive.
        loop = { start: u32(chunk, 36 + 8), end: u32(chunk, 36 + 12) + 1 };
      }
    }
    at += 8 + size + (size % 2);
  }
  return loop && rate ? loopFromSamples(loop.start, loop.end, rate) : null;
}

// ---- mp3 (ID3v2 TXXX) ----

export function syncsafe(bytes: Uint8Array, at: number): number {
  return ((bytes[at] & 0x7f) << 21) | ((bytes[at + 1] & 0x7f) << 14) | ((bytes[at + 2] & 0x7f) << 7) | (bytes[at + 3] & 0x7f);
}

// ID3 text in the encoding its frame names. "utf-16" is little-endian to a
// TextDecoder whatever mark the text opens with, and some taggers write it
// the other way round.
export function id3Text(encoding: number, bytes: Uint8Array): string {
  const swapped = encoding === 2 || (encoding === 1 && bytes[0] === 0xfe && bytes[1] === 0xff);
  return new TextDecoder(encoding === 3 ? "utf-8" : swapped ? "utf-16be" : encoding === 1 ? "utf-16" : "latin1").decode(bytes);
}

function txxx(payload: Uint8Array): [string, string] | null {
  const encoding = payload[0];
  const wide = encoding === 1 || encoding === 2;
  let split = -1;
  for (let at = 1; at < payload.length; at += wide ? 2 : 1) {
    if (payload[at] === 0 && (!wide || payload[at + 1] === 0)) {
      split = at;
      break;
    }
  }
  if (split < 0) {
    return null;
  }
  const strip = (text: string) => text.replace(/\0+$/, "");
  return [strip(id3Text(encoding, payload.subarray(1, split))), strip(id3Text(encoding, payload.subarray(split + (wide ? 2 : 1))))];
}

const MPEG_RATES: Record<number, number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

// The rate from the first MPEG frame header after the tag.
function mpegRate(reader: ByteReader, from: number): number {
  const bytes = reader.read(from, Math.min(64 * 1024, Math.max(0, reader.size - from)));
  for (let at = 0; at + 4 <= bytes.length; at += 1) {
    if (bytes[at] === 0xff && (bytes[at + 1] & 0xe0) === 0xe0) {
      const version = (bytes[at + 1] >> 3) & 3;
      const rate = MPEG_RATES[version]?.[(bytes[at + 2] >> 2) & 3];
      if (rate) {
        return rate;
      }
    }
  }
  return 0;
}

function mp3Loop(reader: ByteReader): LoopPoints | null {
  if (reader.size < 10) {
    return null;
  }
  const head = reader.read(0, 10);
  const major = head[3];
  if (ascii(head, 0, 3) !== "ID3" || (major !== 3 && major !== 4)) {
    return null;
  }
  const end = 10 + syncsafe(head, 6);
  const tags: Record<string, string> = {};
  // Every frame header is read, but a frame's data only for TXXX: a cover
  // picture is skipped, not loaded.
  for (let at = 10; at + 10 <= Math.min(end, reader.size); ) {
    const frame = reader.read(at, 10);
    const id = ascii(frame, 0, 4);
    const size = major === 4 ? syncsafe(frame, 4) : u32be(frame, 4);
    if (!/^[A-Z0-9]{4}$/.test(id) || size <= 0) {
      break;
    }
    if (id === "TXXX" && size < 4096) {
      const pair = txxx(reader.read(at + 10, size));
      if (pair) {
        tags[pair[0]] = pair[1];
      }
    }
    at += 10 + size;
  }
  if (!Object.keys(tags).length) {
    return null;
  }
  return loopFromTags(tags, mpegRate(reader, end));
}

// The loop a file declares, by its extension; null when it declares none or
// the format keeps loop points nowhere this reads (m4a).
export function readLoopPoints(reader: ByteReader, extension: string): LoopPoints | null {
  try {
    switch (extension.toLowerCase()) {
      case ".ogg":
      case ".opus":
        return oggLoop(reader);
      case ".wav":
        return wavLoop(reader);
      case ".mp3":
        return mp3Loop(reader);
      default:
        return null;
    }
  } catch {
    return null;
  }
}

// The loop as it applies to a file of this length: tags pointing past the
// file are ignored, and an end at or after the file's end is the file's end.
// An unknown length (still loading) trusts the tags.
export function loopWithin(loop: LoopPoints, duration: number): LoopPoints | null {
  if (!Number.isFinite(duration) || duration <= 0) {
    return loop;
  }
  if (loop.start >= duration) {
    return null;
  }
  return loop.end !== undefined && loop.end >= duration ? { start: loop.start } : loop;
}

// Where a voice past its loop's end goes: the same distance past the loop's
// start, so a late tick (a throttled tab) keeps the beat rather than
// skipping it.
export function wrappedTime(time: number, loop: LoopPoints): number {
  if (loop.end === undefined) {
    return loop.start;
  }
  const span = loop.end - loop.start;
  const over = time - loop.end;
  return loop.start + (span > 0 && over > 0 ? over % span : 0);
}

// The tags to write back when a file is re-encoded to Opus, so a loop
// survives the library's --normalise (which drops every other tag).
export function opusLoopTags(loop: LoopPoints): Record<string, string> {
  const start = Math.round(loop.start * OPUS_RATE);
  const tags: Record<string, string> = { LOOPSTART: String(start) };
  if (loop.end !== undefined) {
    tags.LOOPLENGTH = String(Math.round(loop.end * OPUS_RATE) - start);
  }
  return tags;
}
