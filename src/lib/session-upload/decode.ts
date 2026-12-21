// A recording on disk, decoded as it is read into 16 kHz mono samples.
//
// The desktop apps ship one server, built on Linux, to Windows, macOS and
// Linux alike, so nothing here may need a program the host might not have.
// Every common format decodes in WebAssembly inside the server, an hour of
// sound in 4 to 13 seconds on a desktop CPU in about 200 MB. WAV and the
// raw samples "Record here" sends are read directly. MP3, FLAC and Ogg
// Vorbis go through the wasm-audio-decoders builds, Opus (Ogg or WebM) and
// AAC (M4A, MP4, .aac) through a small build of ffmpeg's own decoders fed
// by the MP4 reader in mp4-logic.ts; the host fetches each the first time
// a recording needs it (decoder-assets.ts says why). Only a file none of
// those knows is offered to an ffmpeg program, when the host has one.
//
// A file is read a piece at a time and the samples are handed on a block
// at a time: a four-hour session never sits whole in memory. Each piece is
// small, so the server's other requests are never kept waiting long.

import { spawn } from "node:child_process";
import { createReadStream, openAsBlob } from "node:fs";
import { open, stat } from "node:fs/promises";
import { sniffAudioFormat, type AudioFormat } from "./audio-format-logic.ts";
import { decoderExports, libavModuleUrl, type DecoderPack } from "./decoder-assets.ts";
import { adtsHeader, Mp4Error, readAacTrack, splitAdtsFrames, type ReadAt } from "./mp4-logic.ts";
import { MonoResampler, TARGET_RATE } from "./resample-logic.ts";
import { extrapolatedSeconds, flacSeconds, oggSeconds } from "./stream-info-logic.ts";
import { pcm16ToFloat, readWavLayout, wavFramesToFloat } from "./wav-logic.ts";

// Bytes read per step: about ten milliseconds of decoding each.
const PIECE = 64 * 1024;

export class DecodeError extends Error {}

export type RecordingInfo = {
  format: AudioFormat | "ffmpeg";
  // Seconds of sound, when the file says; null until decoding estimates it.
  seconds: number | null;
  bytes: number;
};

type Progress = {
  // The best length known so far, in seconds.
  onLength?: (seconds: number) => void;
  signal?: AbortSignal;
};

async function readHead(file: string, bytes: number, from = 0): Promise<Uint8Array> {
  const handle = await open(file, "r");
  try {
    const buffer = new Uint8Array(bytes);
    const { bytesRead } = await handle.read(buffer, 0, bytes, from);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

// What a file is and how long, without decoding it. "pcm16k" is never
// sniffed: only the caller knows a take was recorded here.
export async function probeRecording(file: string, known?: AudioFormat): Promise<RecordingInfo | null> {
  const { size } = await stat(file);
  const head = await readHead(file, 64 * 1024);
  const format = known ?? sniffAudioFormat(head);
  if (!format) {
    return (await ffmpegAvailable()) ? { format: "ffmpeg", seconds: null, bytes: size } : null;
  }
  return { format, seconds: await knownSeconds(file, format, head, size), bytes: size };
}

async function knownSeconds(file: string, format: AudioFormat, head: Uint8Array, size: number): Promise<number | null> {
  switch (format) {
    case "pcm16k":
      return size / 2 / TARGET_RATE;
    case "wav": {
      const layout = readWavLayout(head);
      if (!layout) return null;
      const bytes = layout.dataBytes ?? size - layout.dataOffset;
      return bytes / layout.bytesPerFrame / layout.sampleRate;
    }
    case "flac":
      return flacSeconds(head);
    case "ogg-opus":
    case "ogg-vorbis": {
      const tail = await readHead(file, Math.min(size, 64 * 1024), Math.max(0, size - 64 * 1024));
      return oggSeconds(head, tail, format === "ogg-opus" ? "opus" : "vorbis");
    }
    case "mp4":
      try {
        return (await readAacTrack(reader(file), size)).durationSeconds;
      } catch {
        return null;
      }
    default:
      return null;
  }
}

function reader(file: string): ReadAt {
  return (offset, length) => readHead(file, length, offset);
}

// The recording's 16 kHz mono samples, block by block.
export async function* decodeRecording(file: string, info: RecordingInfo, progress: Progress = {}): AsyncGenerator<Float32Array> {
  switch (info.format) {
    case "pcm16k":
      yield* decodePcm(file, progress);
      return;
    case "wav":
      yield* decodeWav(file, progress);
      return;
    case "mp3":
    case "flac":
    case "ogg-vorbis":
      yield* decodeWasm(file, info, progress);
      return;
    case "ogg-opus":
    case "webm":
      yield* decodeLibavFile(file, info, progress);
      return;
    case "mp4":
      yield* decodeMp4(file, info, progress);
      return;
    case "adts":
      yield* decodeAdts(file, info, progress);
      return;
    case "ffmpeg":
      yield* decodeFfmpeg(file, progress);
      return;
  }
}

function checkAbort(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DecodeError("cancelled");
  }
}

async function* decodePcm(file: string, progress: Progress): AsyncGenerator<Float32Array> {
  let carry = new Uint8Array(0);
  for await (const piece of createReadStream(file, { highWaterMark: PIECE })) {
    checkAbort(progress.signal);
    const bytes = joinBytes(carry, piece as Buffer);
    const even = bytes.length - (bytes.length % 2);
    carry = bytes.slice(even);
    yield pcm16ToFloat(bytes.subarray(0, even));
  }
}

async function* decodeWav(file: string, progress: Progress): AsyncGenerator<Float32Array> {
  const layout = readWavLayout(await readHead(file, 64 * 1024));
  if (!layout) {
    throw new DecodeError("This WAV file's samples are compressed in a way this server cannot read. Save it as plain 16-bit WAV, MP3 or FLAC.");
  }
  const resampler = new MonoResampler(layout.sampleRate);
  const end = layout.dataBytes === null ? undefined : layout.dataOffset + layout.dataBytes - 1;
  let carry = new Uint8Array(0);
  for await (const piece of createReadStream(file, { start: layout.dataOffset, end, highWaterMark: PIECE })) {
    checkAbort(progress.signal);
    const bytes = joinBytes(carry, piece as Buffer);
    const whole = bytes.length - (bytes.length % layout.bytesPerFrame);
    carry = bytes.slice(whole);
    yield resampler.push(wavFramesToFloat(bytes.subarray(0, whole), layout));
  }
  yield resampler.flush();
}

type WasmDecoder = {
  ready: Promise<void>;
  decode: (data: Uint8Array) => { channelData: Float32Array[]; samplesDecoded: number; sampleRate: number } | Promise<{ channelData: Float32Array[]; samplesDecoded: number; sampleRate: number }>;
  flush?: () => Promise<{ channelData: Float32Array[]; samplesDecoded: number; sampleRate: number }>;
  free: () => void;
};

const FETCH_FAILED =
  "The server could not fetch the decoder for this kind of recording (a one-time download of under 2 MB). Check the server's internet connection and retry, or send a WAV file.";

async function fetched<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (error) {
    console.error("[session-upload] decoder fetch failed", error);
    throw new DecodeError(FETCH_FAILED);
  }
}

const WASM_DECODERS: Record<"mp3" | "flac" | "ogg-vorbis", { pack: Exclude<DecoderPack, "libav">; name: string }> = {
  mp3: { pack: "mp3", name: "MPEGDecoder" },
  flac: { pack: "flac", name: "FLACDecoder" },
  "ogg-vorbis": { pack: "vorbis", name: "OggVorbisDecoder" },
};

async function wasmDecoder(format: "mp3" | "flac" | "ogg-vorbis"): Promise<WasmDecoder> {
  const { pack, name } = WASM_DECODERS[format];
  const exports = await fetched(() => decoderExports(pack));
  const Decoder = exports[name] as new () => WasmDecoder;
  return new Decoder();
}

async function* decodeWasm(file: string, info: RecordingInfo, progress: Progress): AsyncGenerator<Float32Array> {
  const decoder = await wasmDecoder(info.format as "mp3" | "flac" | "ogg-vorbis");
  await decoder.ready;
  let resampler: MonoResampler | null = null;
  let bytesRead = 0;
  let seconds = 0;
  try {
    const take = function* (out: { channelData: Float32Array[]; samplesDecoded: number; sampleRate: number }) {
      if (!out.samplesDecoded || !out.sampleRate) return;
      resampler ??= new MonoResampler(out.sampleRate);
      seconds += out.samplesDecoded / out.sampleRate;
      yield resampler.push(out.channelData.map((channel) => channel.subarray(0, out.samplesDecoded)));
    };
    for await (const piece of createReadStream(file, { highWaterMark: PIECE })) {
      checkAbort(progress.signal);
      bytesRead += (piece as Buffer).length;
      yield* take(await decoder.decode(new Uint8Array(piece as Buffer)));
      reportEstimate(info, bytesRead, seconds, progress);
    }
    if (decoder.flush) {
      yield* take(await decoder.flush());
    }
    const last = resampler as MonoResampler | null;
    if (last) {
      yield last.flush();
    }
  } finally {
    decoder.free();
  }
}

function reportEstimate(info: RecordingInfo, bytesRead: number, seconds: number, progress: Progress) {
  if (info.seconds !== null || !progress.onLength) return;
  const estimate = extrapolatedSeconds(info.bytes, bytesRead, seconds);
  if (estimate) progress.onLength(estimate);
}

// The libav.js build that reads Ogg and WebM and decodes Opus and AAC,
// fetched by the host on first need (decoder-assets.ts). Loaded once and
// kept: its WebAssembly costs a few megabytes, and jobs run one at a time.
type LibAV = {
  [key: string]: unknown;
  mkreadaheadfile(name: string, blob: Blob): Promise<void>;
  unlinkreadaheadfile(name: string): Promise<void>;
  ff_init_demuxer_file(name: string): Promise<[number, Array<{ codec_type: number; codec_id: number; codecpar: number }>]>;
  ff_init_decoder(name: string | number, config?: { codecpar?: number }): Promise<[number, number, number, number]>;
  ff_read_frame_multi(fmt: number, pkt: number, opts: { limit: number }): Promise<[number, Record<number, Array<{ data: Uint8Array }>>]>;
  ff_decode_multi(c: number, pkt: number, frame: number, packets: Array<{ data: Uint8Array; pts?: number; ptshi?: number }>, config: { fin?: boolean; ignoreErrors?: boolean }): Promise<LibavFrame[]>;
  ff_free_decoder(c: number, pkt: number, frame: number): Promise<void>;
  avformat_close_input_js(fmt: number): Promise<void>;
  AVMEDIA_TYPE_AUDIO: number;
  AVERROR_EOF: number;
  EAGAIN: number;
};

type LibavFrame = { data: Float32Array | Int16Array | Array<Float32Array | Int16Array>; format: number; sample_rate?: number; channels?: number; nb_samples?: number };

declare global {
  var __odmUploadLibav: Promise<LibAV> | undefined;
}

function libav(): Promise<LibAV> {
  const loading = (globalThis.__odmUploadLibav ??= (async () => {
    const entry = await fetched(libavModuleUrl);
    const module = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ entry)) as { default: { LibAV(options: object): Promise<LibAV> } };
    const av = await module.default.LibAV({ noworker: true, nothreads: true });
    // ffmpeg notes every timestamp it rounds; only real errors reach the log.
    await (av.av_log_set_level as (level: number) => Promise<void>)(av.AV_LOG_ERROR as number).catch(() => undefined);
    return av;
  })());
  loading.catch(() => {
    if (globalThis.__odmUploadLibav === loading) globalThis.__odmUploadLibav = undefined;
  });
  return loading;
}

// A libav frame as one Float32Array per channel. Opus comes packed, AAC
// planar; 16-bit is taken too should a build ever give it.
function frameChannels(frame: LibavFrame): { channels: Float32Array[]; rate: number } {
  const rate = frame.sample_rate ?? 48_000;
  if (Array.isArray(frame.data)) {
    return { channels: frame.data.map((plane) => toFloat(plane)), rate };
  }
  const count = Math.max(1, frame.channels ?? 1);
  const interleaved = toFloat(frame.data);
  const frames = Math.floor(interleaved.length / count);
  const channels = Array.from({ length: count }, () => new Float32Array(frames));
  for (let index = 0; index < frames; index += 1) {
    for (let channel = 0; channel < count; channel += 1) channels[channel][index] = interleaved[index * count + channel];
  }
  return { channels, rate };
}

function toFloat(data: Float32Array | Int16Array): Float32Array {
  if (data instanceof Float32Array) return data;
  const out = new Float32Array(data.length);
  for (let index = 0; index < data.length; index += 1) out[index] = data[index] / 0x8000;
  return out;
}

function takeFrames(frames: LibavFrame[], state: { resampler: MonoResampler | null; seconds: number }): Float32Array[] {
  const out: Float32Array[] = [];
  for (const frame of frames) {
    const { channels, rate } = frameChannels(frame);
    if (!channels.length || !channels[0].length) continue;
    state.resampler ??= new MonoResampler(rate);
    state.seconds += channels[0].length / rate;
    out.push(state.resampler.push(channels));
  }
  return out;
}

async function* decodeLibavFile(file: string, info: RecordingInfo, progress: Progress): AsyncGenerator<Float32Array> {
  const av = await libav();
  const name = `rec-${crypto.randomUUID()}`;
  await av.mkreadaheadfile(name, await openAsBlob(file));
  let fmt = 0;
  try {
    const [context, streams] = await av.ff_init_demuxer_file(name);
    fmt = context;
    const index = streams.findIndex((stream) => stream.codec_type === av.AVMEDIA_TYPE_AUDIO);
    if (index < 0) {
      throw new DecodeError("The recording has no sound in it.");
    }
    let decoder: [number, number, number, number];
    try {
      decoder = await av.ff_init_decoder(streams[index].codec_id, { codecpar: streams[index].codecpar });
    } catch {
      throw new DecodeError("The recording's sound is in a codec this server cannot read. Save it as Opus, MP3, M4A, WAV or FLAC.");
    }
    const [, codec, packet, frame] = decoder;
    const state = { resampler: null as MonoResampler | null, seconds: 0 };
    let bytesRead = 0;
    try {
      for (;;) {
        checkAbort(progress.signal);
        // Half a piece: Opus decodes slower than the rest, and each step blocks.
        const [result, packets] = await av.ff_read_frame_multi(fmt, packet, { limit: PIECE / 2 });
        const eof = result === av.AVERROR_EOF;
        const mine = packets[index] ?? [];
        for (const piece of mine) bytesRead += piece.data.length;
        const frames = await av.ff_decode_multi(codec, packet, frame, mine, { fin: eof, ignoreErrors: true });
        yield* takeFrames(frames, state);
        reportEstimate(info, bytesRead, state.seconds, progress);
        if (eof) break;
        if (result !== 0 && result !== -av.EAGAIN) {
          throw new DecodeError("The recording is damaged part of the way through.");
        }
      }
      if (state.resampler) yield (state.resampler as MonoResampler).flush();
    } finally {
      await av.ff_free_decoder(codec, packet, frame);
    }
  } catch (error) {
    if (error instanceof DecodeError) throw error;
    throw new DecodeError("The recording could not be opened. It may be damaged or still saving.");
  } finally {
    if (fmt) await av.avformat_close_input_js(fmt).catch(() => undefined);
    await av.unlinkreadaheadfile(name).catch(() => undefined);
  }
}

// AAC frames with an ADTS header each, decoded in batches.
async function* decodeAacFrames(frames: AsyncIterable<Uint8Array[]>, info: RecordingInfo, progress: Progress): AsyncGenerator<Float32Array> {
  const av = await libav();
  const [, codec, packet, frame] = await av.ff_init_decoder("aac");
  const state = { resampler: null as MonoResampler | null, seconds: 0 };
  let bytesRead = 0;
  let pts = 0;
  try {
    for await (const batch of frames) {
      checkAbort(progress.signal);
      for (const piece of batch) bytesRead += piece.length;
      const decoded = await av.ff_decode_multi(
        codec,
        packet,
        frame,
        batch.map((data) => ({ data, pts: pts++, ptshi: 0 })),
        { ignoreErrors: true },
      );
      yield* takeFrames(decoded, state);
      reportEstimate(info, bytesRead, state.seconds, progress);
    }
    yield* takeFrames(await av.ff_decode_multi(codec, packet, frame, [], { fin: true, ignoreErrors: true }), state);
    if (state.resampler) yield (state.resampler as MonoResampler).flush();
  } finally {
    await av.ff_free_decoder(codec, packet, frame);
  }
}

async function* decodeMp4(file: string, info: RecordingInfo, progress: Progress): AsyncGenerator<Float32Array> {
  const handle = await open(file, "r");
  try {
    const read: ReadAt = async (offset, length) => {
      const buffer = new Uint8Array(length);
      const { bytesRead } = await handle.read(buffer, 0, length, offset);
      return buffer.subarray(0, bytesRead);
    };
    let track;
    try {
      track = await readAacTrack(read, info.bytes);
    } catch (error) {
      throw new DecodeError(error instanceof Mp4Error ? error.message : "The recording could not be opened.");
    }
    // Frames sit mostly back to back: read a run of them at once.
    async function* batches(): AsyncGenerator<Uint8Array[]> {
      const count = track!.sizes.length;
      let index = 0;
      while (index < count) {
        const start = track!.offsets[index];
        let end = start;
        let last = index;
        while (last < count && last - index < 256 && track!.offsets[last] === end && end - start < PIECE * 4) {
          end += track!.sizes[last];
          last += 1;
        }
        if (last === index) {
          end = start + track!.sizes[index];
          last = index + 1;
        }
        const bytes = await read(start, end - start);
        const frames: Uint8Array[] = [];
        let at = 0;
        for (let sample = index; sample < last; sample += 1) {
          const size = track!.sizes[sample];
          const body = bytes.subarray(at, at + size);
          at += size;
          const withHeader = new Uint8Array(size + 7);
          withHeader.set(adtsHeader(track!, size));
          withHeader.set(body, 7);
          frames.push(withHeader);
        }
        index = last;
        yield frames;
      }
    }
    yield* decodeAacFrames(batches(), info, progress);
  } finally {
    await handle.close();
  }
}

async function* decodeAdts(file: string, info: RecordingInfo, progress: Progress): AsyncGenerator<Float32Array> {
  async function* batches(): AsyncGenerator<Uint8Array[]> {
    let carry = new Uint8Array(0);
    for await (const piece of createReadStream(file, { highWaterMark: PIECE })) {
      const bytes = joinBytes(carry, piece as Buffer);
      const { frames, rest } = splitAdtsFrames(bytes);
      carry = bytes.slice(bytes.length - rest);
      yield frames.map((frame) => frame.slice());
    }
  }
  yield* decodeAacFrames(batches(), info, progress);
}

declare global {
  var __odmFfmpegFound: Promise<boolean> | undefined;
}

// Whether the host has an ffmpeg program. Asked once per run of the server.
export function ffmpegAvailable(): Promise<boolean> {
  return (globalThis.__odmFfmpegFound ??= new Promise((resolve) => {
    try {
      const child = spawn("ffmpeg", ["-hide_banner", "-version"], { stdio: "ignore", windowsHide: true });
      child.on("error", () => resolve(false));
      child.on("exit", (code) => resolve(code === 0));
    } catch {
      resolve(false);
    }
  }));
}

async function* decodeFfmpeg(file: string, progress: Progress): AsyncGenerator<Float32Array> {
  const child = spawn("ffmpeg", ["-v", "error", "-nostdin", "-i", file, "-vn", "-f", "f32le", "-ac", "1", "-ar", String(TARGET_RATE), "pipe:1"], {
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let errors = "";
  child.stderr.on("data", (chunk: Buffer) => {
    errors = (errors + chunk.toString()).slice(-400);
  });
  const done = new Promise<number>((resolve) => child.on("close", (code) => resolve(code ?? 1)));
  let carry = new Uint8Array(0);
  try {
    for await (const piece of child.stdout) {
      if (progress.signal?.aborted) {
        child.kill();
        throw new DecodeError("cancelled");
      }
      const bytes = joinBytes(carry, piece as Buffer);
      const whole = bytes.length - (bytes.length % 4);
      carry = bytes.slice(whole);
      const copy = bytes.slice(0, whole);
      yield new Float32Array(copy.buffer, copy.byteOffset, whole / 4);
    }
  } finally {
    if (child.exitCode === null) child.kill();
  }
  if ((await done) !== 0) {
    console.error(`[session-upload] ffmpeg could not read a recording: ${errors.trim()}`);
    throw new DecodeError("The recording could not be read. Send an MP3, M4A, WAV, OGG, OPUS, WEBM or FLAC file.");
  }
}

function joinBytes(carry: Uint8Array, piece: Uint8Array): Uint8Array {
  if (!carry.length) return new Uint8Array(piece.buffer, piece.byteOffset, piece.byteLength);
  const joined = new Uint8Array(carry.length + piece.length);
  joined.set(carry);
  joined.set(piece, carry.length);
  return joined;
}
