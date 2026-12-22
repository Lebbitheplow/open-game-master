// The last resort for a recording none of the built-in decoders knows (a
// video file, a WMA): the host's own ffmpeg program, when it has one. The
// apps' hosts usually do not, and nothing else depends on it.

import { spawn } from "node:child_process";
import { DecodeError, joinBytes } from "./decode.ts";
import { TARGET_RATE } from "./resample-logic.ts";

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

export async function* decodeFfmpeg(file: string, progress: { signal?: AbortSignal }): AsyncGenerator<Float32Array> {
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

