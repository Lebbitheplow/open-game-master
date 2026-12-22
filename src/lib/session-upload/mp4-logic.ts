// The AAC frames of an M4A (or the sound of an MP4 video): where each one
// sits in the file, read from the sample tables, so the decoder can hand
// them to the AAC decoder one by one. A phone's voice memo, a call
// recorder and most Discord bots' "AAC" choice all make this shape, and
// the WebAssembly build of ffmpeg that decodes AAC here has no MP4 reader
// of its own. Pure: the reader is passed in, so the tests feed bytes.

export type ReadAt = (offset: number, length: number) => Promise<Uint8Array>;

export type AacTrack = {
  sampleRate: number;
  channels: number;
  // The AudioSpecificConfig fields an ADTS header needs.
  objectType: number;
  frequencyIndex: number;
  channelConfig: number;
  // Seconds of sound, from the track's own clock.
  durationSeconds: number;
  offsets: Float64Array;
  sizes: Uint32Array;
};

export class Mp4Error extends Error {}

type Box = { type: string; start: number; size: number; header: number };

function u32(bytes: Uint8Array, at: number): number {
  return ((bytes[at] << 24) >>> 0) + (bytes[at + 1] << 16) + (bytes[at + 2] << 8) + bytes[at + 3];
}

function u64(bytes: Uint8Array, at: number): number {
  return u32(bytes, at) * 2 ** 32 + u32(bytes, at + 4);
}

// The boxes directly inside bytes[from, to).
function childBoxes(bytes: Uint8Array, from: number, to: number): Box[] {
  const boxes: Box[] = [];
  let at = from;
  while (at + 8 <= to) {
    let size = u32(bytes, at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    let header = 8;
    if (size === 1 && at + 16 <= to) {
      size = u64(bytes, at + 8);
      header = 16;
    } else if (size === 0) {
      size = to - at;
    }
    if (size < header || at + size > to) break;
    boxes.push({ type, start: at, size, header });
    at += size;
  }
  return boxes;
}

function child(bytes: Uint8Array, parent: Box, type: string): Box | undefined {
  return childBoxes(bytes, parent.start + parent.header, parent.start + parent.size).find((box) => box.type === type);
}

function path(bytes: Uint8Array, parent: Box, ...types: string[]): Box | undefined {
  let at: Box | undefined = parent;
  for (const type of types) {
    at = at ? child(bytes, at, type) : undefined;
  }
  return at;
}

// Finds moov among the file's top-level boxes, wherever it is (a recorder
// that writes as it goes puts it last, after the sound).
async function readMoov(read: ReadAt, fileSize: number): Promise<Uint8Array> {
  let at = 0;
  while (at + 8 <= fileSize) {
    const head = await read(at, 16);
    let size = u32(head, 0);
    const type = String.fromCharCode(...head.subarray(4, 8));
    let header = 8;
    if (size === 1) {
      size = u64(head, 8);
      header = 16;
    } else if (size === 0) {
      size = fileSize - at;
    }
    if (size < header) break;
    if (type === "moov") {
      if (size > 256 * 1024 * 1024) throw new Mp4Error("The recording's index is too large to read.");
      return read(at, size);
    }
    at += size;
  }
  throw new Mp4Error("The recording has no index (it may not have finished saving).");
}

// The esds box's DecoderSpecificInfo: the AudioSpecificConfig.
function audioSpecificConfig(bytes: Uint8Array, esds: Box): Uint8Array | null {
  let at = esds.start + esds.header + 4;
  const end = esds.start + esds.size;
  const descriptor = (): { tag: number; length: number; body: number } | null => {
    if (at >= end) return null;
    const tag = bytes[at++];
    let length = 0;
    for (let index = 0; index < 4 && at < end; index += 1) {
      const byte = bytes[at++];
      length = (length << 7) | (byte & 0x7f);
      if (!(byte & 0x80)) break;
    }
    return { tag, length, body: at };
  };
  const es = descriptor();
  if (!es || es.tag !== 0x03) return null;
  const flags = bytes[at + 2];
  at += 3;
  if (flags & 0x80) at += 2;
  if (flags & 0x40) at += 1 + bytes[at];
  if (flags & 0x20) at += 2;
  const config = descriptor();
  if (!config || config.tag !== 0x04) return null;
  at += 13;
  const specific = descriptor();
  if (!specific || specific.tag !== 0x05) return null;
  return bytes.subarray(specific.body, specific.body + specific.length);
}

const FREQUENCIES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

export function parseAudioSpecificConfig(config: Uint8Array): { objectType: number; frequencyIndex: number; sampleRate: number; channelConfig: number } | null {
  if (config.length < 2) return null;
  let bit = 0;
  const bits = (count: number) => {
    let value = 0;
    for (let index = 0; index < count; index += 1) {
      const byte = config[(bit >> 3)] ?? 0;
      value = (value << 1) | ((byte >> (7 - (bit & 7))) & 1);
      bit += 1;
    }
    return value;
  };
  let objectType = bits(5);
  if (objectType === 31) objectType = 32 + bits(6);
  const frequencyIndex = bits(4);
  const sampleRate = frequencyIndex === 15 ? bits(24) : FREQUENCIES[frequencyIndex] ?? 0;
  const channelConfig = bits(4);
  return sampleRate ? { objectType, frequencyIndex, sampleRate, channelConfig } : null;
}

// The first sound track's frames. Throws Mp4Error with words for the GM
// when the file holds no AAC sound this can read.
export async function readAacTrack(read: ReadAt, fileSize: number): Promise<AacTrack> {
  const moovBytes = await readMoov(read, fileSize);
  for (const trak of childBoxes(moovBytes, 8, moovBytes.length).filter((box) => box.type === "trak")) {
    const mdia = child(moovBytes, trak, "mdia");
    const hdlr = mdia && child(moovBytes, mdia, "hdlr");
    if (!mdia || !hdlr) continue;
    const handler = String.fromCharCode(...moovBytes.subarray(hdlr.start + hdlr.header + 8, hdlr.start + hdlr.header + 12));
    if (handler !== "soun") continue;
    const stbl = path(moovBytes, mdia, "minf", "stbl");
    const stsd = stbl && child(moovBytes, stbl, "stsd");
    if (!stbl || !stsd) continue;
    const entries = childBoxes(moovBytes, stsd.start + stsd.header + 8, stsd.start + stsd.size);
    const mp4a = entries.find((box) => box.type === "mp4a");
    if (!mp4a) {
      const kind = entries[0]?.type ?? "unknown";
      throw new Mp4Error(`The recording's sound is ${kind === "alac" ? "Apple Lossless" : `"${kind}"`}, which this server cannot read. Save it as AAC, MP3, WAV or FLAC.`);
    }
    // An mp4a sample entry: 8 reserved + 20 audio fields, then its boxes.
    const esds = childBoxes(moovBytes, mp4a.start + mp4a.header + 28, mp4a.start + mp4a.size).find((box) => box.type === "esds");
    const config = esds ? audioSpecificConfig(moovBytes, esds) : null;
    const parsed = config ? parseAudioSpecificConfig(config) : null;
    if (!parsed) throw new Mp4Error("The recording's sound settings could not be read.");
    const sizes = sampleSizes(moovBytes, stbl);
    const chunkOffsets = chunkOffsetsOf(moovBytes, stbl);
    const offsets = sampleOffsets(moovBytes, stbl, sizes, chunkOffsets);
    if (!sizes.length) {
      throw new Mp4Error("The recording keeps its sound in fragments, which this server cannot read yet. Save it again as a plain M4A, MP3 or WAV.");
    }
    const mdhd = child(moovBytes, mdia, "mdhd");
    let durationSeconds = 0;
    if (mdhd) {
      const version = moovBytes[mdhd.start + mdhd.header];
      const body = mdhd.start + mdhd.header + 4;
      const timescale = version === 1 ? u32(moovBytes, body + 16) : u32(moovBytes, body + 8);
      const duration = version === 1 ? u64(moovBytes, body + 20) : u32(moovBytes, body + 12);
      durationSeconds = timescale ? duration / timescale : 0;
    }
    if (!durationSeconds) durationSeconds = (sizes.length * 1024) / parsed.sampleRate;
    return {
      sampleRate: parsed.sampleRate,
      channels: parsed.channelConfig || 2,
      objectType: parsed.objectType,
      frequencyIndex: parsed.frequencyIndex,
      channelConfig: parsed.channelConfig,
      durationSeconds,
      offsets,
      sizes,
    };
  }
  throw new Mp4Error("The recording has no sound track.");
}

function sampleSizes(bytes: Uint8Array, stbl: Box): Uint32Array {
  const stsz = child(bytes, stbl, "stsz");
  if (!stsz) return new Uint32Array(0);
  const body = stsz.start + stsz.header + 4;
  const fixed = u32(bytes, body);
  const count = u32(bytes, body + 4);
  const sizes = new Uint32Array(count);
  for (let index = 0; index < count; index += 1) {
    sizes[index] = fixed || u32(bytes, body + 8 + index * 4);
  }
  return sizes;
}

function chunkOffsetsOf(bytes: Uint8Array, stbl: Box): Float64Array {
  const stco = child(bytes, stbl, "stco");
  const co64 = child(bytes, stbl, "co64");
  const box = stco ?? co64;
  if (!box) return new Float64Array(0);
  const body = box.start + box.header + 4;
  const count = u32(bytes, body);
  const offsets = new Float64Array(count);
  for (let index = 0; index < count; index += 1) {
    offsets[index] = stco ? u32(bytes, body + 4 + index * 4) : u64(bytes, body + 4 + index * 8);
  }
  return offsets;
}

// Each sample's byte offset: samples sit back to back inside chunks, and
// stsc says how many samples each run of chunks holds.
function sampleOffsets(bytes: Uint8Array, stbl: Box, sizes: Uint32Array, chunks: Float64Array): Float64Array {
  const stsc = child(bytes, stbl, "stsc");
  const offsets = new Float64Array(sizes.length);
  if (!stsc || !chunks.length) return offsets;
  const body = stsc.start + stsc.header + 4;
  const runs = u32(bytes, body);
  let sample = 0;
  for (let run = 0; run < runs; run += 1) {
    const firstChunk = u32(bytes, body + 4 + run * 12) - 1;
    const perChunk = u32(bytes, body + 4 + run * 12 + 4);
    const lastChunk = run + 1 < runs ? u32(bytes, body + 4 + (run + 1) * 12) - 1 : chunks.length;
    for (let chunk = firstChunk; chunk < lastChunk && chunk < chunks.length; chunk += 1) {
      let at = chunks[chunk];
      for (let index = 0; index < perChunk && sample < sizes.length; index += 1) {
        offsets[sample] = at;
        at += sizes[sample];
        sample += 1;
      }
    }
  }
  return offsets;
}

// A 7-byte ADTS header for one raw AAC frame, so the frame decodes alone
// (the decoder reads the stream's settings from it, as from a .aac file).
// High-efficiency AAC is announced as plain AAC: the decoder finds the
// extra band in the frame itself, as players do with ADTS.
export function adtsHeader(track: Pick<AacTrack, "objectType" | "frequencyIndex" | "channelConfig">, frameBytes: number): Uint8Array {
  const length = frameBytes + 7;
  const profile = Math.max(0, Math.min(3, (track.objectType === 5 || track.objectType === 29 ? 2 : track.objectType) - 1));
  const channels = track.channelConfig || 2;
  return Uint8Array.from([
    0xff,
    0xf1,
    (profile << 6) | ((track.frequencyIndex & 0x0f) << 2) | ((channels >> 2) & 0x01),
    ((channels & 0x03) << 6) | ((length >> 11) & 0x03),
    (length >> 3) & 0xff,
    ((length & 0x07) << 5) | 0x1f,
    0xfc,
  ]);
}

// Whole ADTS frames in a buffer read from a .aac file: their extent, and
// how many bytes at the end belong to a frame cut by the read.
export function splitAdtsFrames(bytes: Uint8Array): { frames: Uint8Array[]; rest: number } {
  const frames: Uint8Array[] = [];
  let at = 0;
  while (at + 7 <= bytes.length) {
    if (bytes[at] !== 0xff || (bytes[at + 1] & 0xf6) !== 0xf0) {
      at += 1;
      continue;
    }
    const length = ((bytes[at + 3] & 0x03) << 11) | (bytes[at + 4] << 3) | (bytes[at + 5] >> 5);
    if (length < 7) {
      at += 1;
      continue;
    }
    if (at + length > bytes.length) break;
    frames.push(bytes.subarray(at, at + length));
    at += length;
  }
  return { frames, rest: bytes.length - at };
}
