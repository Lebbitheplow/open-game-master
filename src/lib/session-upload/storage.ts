// Where an uploaded session's sound waits to be transcribed: a folder of
// its own beside the database, named by the upload's id, holding files this
// server named (never a name from the upload, so nothing can climb out of
// the folder). Deleted once the transcript is stored, unless the GM keeps
// the audio.

import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, open, rm, stat, statfs } from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createInflateRaw } from "node:zlib";
import { databaseFilePath } from "@/lib/db/core";
import { looksLikeAudioName } from "./audio-format-logic.ts";
import { MAX_TRACKS, MAX_UPLOAD_BYTES, speakerFromTrackName, type UploadFile } from "./upload-logic.ts";
import { audioEntries, dataOffset, findDirectory, readDirectory, ZipError } from "./zip-logic.ts";

export function uploadsRoot(): string {
  return path.join(path.dirname(databaseFilePath()), "session-uploads");
}

export function uploadFolder(uploadId: string): string {
  // Ids are UUIDs this server made; anything else is refused outright.
  if (!/^[0-9a-f-]{36}$/.test(uploadId)) {
    throw new Error("Not an upload id.");
  }
  return path.join(uploadsRoot(), uploadId);
}

export function storedPath(uploadId: string, stored: string): string {
  if (!/^[a-z0-9.-]{1,40}$/.test(stored) || stored.includes("..")) {
    throw new Error("Not a stored file name.");
  }
  return path.join(uploadFolder(uploadId), stored);
}

// The disk the uploads land on has room for this many more bytes, keeping
// a gigabyte spare for the database and everything else; null when the
// host cannot say.
export async function roomFor(bytes: number): Promise<boolean | null> {
  try {
    await mkdir(uploadsRoot(), { recursive: true });
    const info = await statfs(uploadsRoot());
    return info.bavail * info.bsize - 1024 ** 3 >= bytes;
  } catch {
    return null;
  }
}

export async function storedBytes(uploadId: string, stored: string): Promise<number> {
  const info = await stat(storedPath(uploadId, stored)).catch(() => null);
  return info?.size ?? 0;
}

// One piece of an upload, written where it belongs. A piece that starts
// past what is on disk (one went missing) is refused; one that starts
// before (sent again after a dropped answer) overwrites the same bytes.
export async function writePiece(uploadId: string, stored: string, offset: number, bytes: Uint8Array): Promise<number> {
  await mkdir(uploadFolder(uploadId), { recursive: true });
  const target = storedPath(uploadId, stored);
  const have = await storedBytes(uploadId, stored);
  if (offset > have) {
    throw new RangeError(`expected the piece at ${have}`);
  }
  const handle = await open(target, have === 0 && offset === 0 ? "w" : "r+");
  try {
    await handle.write(bytes, 0, bytes.length, offset);
  } finally {
    await handle.close();
  }
  return Math.max(have, offset + bytes.length);
}

export async function deleteUploadFiles(uploadId: string): Promise<void> {
  await rm(uploadFolder(uploadId), { recursive: true, force: true });
}

async function readRange(file: string, offset: number, length: number): Promise<Uint8Array> {
  const handle = await open(file, "r");
  try {
    const buffer = new Uint8Array(length);
    const { bytesRead } = await handle.read(buffer, 0, length, offset);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

// Whether a stored file is a zip, by its first bytes.
export async function isZipFile(uploadId: string, stored: string): Promise<boolean> {
  const head = await readRange(storedPath(uploadId, stored), 0, 4);
  return head.length === 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
}

// What a zip's tracks may unpack to, all told. Recordings barely compress
// (MP3, FLAC) or halve at best (WAV), so four times the largest upload is
// room for any real session and a wall for a zip built to fill the disk.
export const MAX_UNPACKED_BYTES = 4 * MAX_UPLOAD_BYTES;

// Passes a track through and stops it at the size the zip said it has. The
// size in a zip's directory is the uploader's word: a few kilobytes of
// zeros packed tight say "10 bytes" and unpack to gigabytes, and the write
// used to follow them to the end of the disk.
function noLargerThan(limit: number, name: string): Transform {
  let seen = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      seen += chunk.length;
      done(seen > limit ? new ZipError(`${name} is larger than the zip says it is. Zip the tracks again.`) : null, chunk);
    },
  });
}

// A zip of one track per person, unpacked into the upload's folder track by
// track. The zip itself is deleted once its tracks are out. Throws
// ZipError with words for the GM.
export async function unpackTracks(uploadId: string, stored: string): Promise<UploadFile[]> {
  const zip = storedPath(uploadId, stored);
  const { size } = await stat(zip);
  const tailLength = Math.min(size, 65_557 + 20 + 56);
  const tail = await readRange(zip, size - tailLength, tailLength);
  const directory = findDirectory(tail, size - tailLength);
  if (directory.bytes > 16 * 1024 * 1024) {
    throw new ZipError("That zip holds far more files than a session's tracks.");
  }
  const entries = audioEntries(readDirectory(await readRange(zip, directory.offset, directory.bytes)), looksLikeAudioName);
  if (!entries.length) {
    throw new ZipError("That zip has no recordings in it (MP3, M4A, WAV, OGG, OPUS, WEBM or FLAC).");
  }
  if (entries.length > MAX_TRACKS) {
    throw new ZipError(`That zip has ${entries.length} tracks; a session can have at most ${MAX_TRACKS}.`);
  }
  const unpacked = entries.reduce((sum, entry) => sum + entry.bytes, 0);
  if (unpacked > MAX_UNPACKED_BYTES) {
    throw new ZipError("Those tracks unpack to more than 8 GB. Save them as MP3 or FLAC and zip them again.");
  }
  if ((await roomFor(unpacked)) === false) {
    throw new ZipError("The server's disk does not have room to unpack those tracks right now.");
  }
  const files: UploadFile[] = [];
  for (const [index, entry] of entries.entries()) {
    if (entry.method !== 0 && entry.method !== 8) {
      throw new ZipError(`${entry.name} is packed in a way this server cannot unpack. Zip the tracks again with ordinary compression.`);
    }
    const header = await readRange(zip, entry.headerOffset, 30);
    const start = dataOffset(header, entry.headerOffset);
    const extension = (path.extname(entry.name).toLowerCase().match(/^\.[a-z0-9]{1,5}$/)?.[0]) ?? ".audio";
    const name = `track-${index}${extension}`;
    const target = storedPath(uploadId, name);
    const source = createReadStream(zip, { start, end: start + entry.compressedBytes - 1 });
    if (entry.method === 8) {
      try {
        await pipeline(source, createInflateRaw(), noLargerThan(entry.bytes, entry.name), createWriteStream(target));
      } catch (error) {
        // What was written of it goes: a refused track leaves nothing behind.
        await rm(target, { force: true });
        throw error;
      }
    } else {
      await pipeline(source, createWriteStream(target));
    }
    const base = entry.name.split("/").pop() ?? entry.name;
    files.push({ name: base, stored: name, bytes: entry.bytes, track: speakerFromTrackName(base), seconds: null });
  }
  await rm(zip, { force: true });
  return files;
}
