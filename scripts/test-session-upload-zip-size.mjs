// A zip of a session's tracks is unpacked on the server's disk
// (src/lib/session-upload/storage.ts unpackTracks). The size of each track in
// the zip's directory is the uploader's word, so the unpacking holds each
// track to it and refuses a zip whose tracks would not fit: a few kilobytes
// built to say "10 bytes" and unpack to gigabytes must stop at once and
// leave nothing behind.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { mkdir, readdir, stat, writeFile } from "node:fs/promises";
import JSZip from "jszip";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-session-upload-zip-size");

// The world gives the suite its own database folder, which the uploads sit beside.
const world = await openWorld();
const storage = await import("../src/lib/session-upload/storage.ts");
const { ZipError } = await import("../src/lib/session-upload/zip-logic.ts");

const MEGABYTE = 1024 * 1024;

async function zipOf(tracks) {
  const zip = new JSZip();
  for (const [name, bytes] of tracks) zip.file(name, bytes);
  return new Uint8Array(await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" }));
}

// The directory's "uncompressed size" of every entry, rewritten.
function claimSize(zip, bytes) {
  const out = new Uint8Array(zip);
  const view = new DataView(out.buffer);
  for (let at = 0; at + 46 <= out.length; at += 1) {
    if (view.getUint32(at, true) === 0x02014b50) view.setUint32(at + 24, bytes, true);
  }
  return out;
}

async function stored(zip) {
  const id = crypto.randomUUID();
  await mkdir(storage.uploadFolder(id), { recursive: true });
  await writeFile(storage.storedPath(id, "upload-original"), zip);
  return id;
}

await test("an honest zip of tracks unpacks whole", async () => {
  const id = await stored(await zipOf([["1-mara.wav", new Uint8Array(2 * MEGABYTE)], ["2-gm.wav", new Uint8Array(1000)]]));
  const files = await storage.unpackTracks(id, "upload-original");
  assert.deepEqual(files.map((file) => [file.stored, file.bytes]), [["track-0.wav", 2 * MEGABYTE], ["track-1.wav", 1000]]);
  assert.equal((await stat(storage.storedPath(id, "track-0.wav"))).size, 2 * MEGABYTE);
});

await test("a track that unpacks past the size the zip gave it is refused, and nothing of it is kept", async () => {
  const id = await stored(claimSize(await zipOf([["1-mara.wav", new Uint8Array(8 * MEGABYTE)]]), 10));
  await assert.rejects(() => storage.unpackTracks(id, "upload-original"), (error) => error instanceof ZipError && /larger than the zip says/.test(error.message));
  assert.deepEqual((await readdir(storage.uploadFolder(id))).filter((name) => name.startsWith("track-")), []);
});

await test("tracks that say they unpack to more than the server takes are refused before a byte is written", async () => {
  const id = await stored(claimSize(await zipOf([["1-mara.wav", new Uint8Array(1000)], ["2-gm.wav", new Uint8Array(1000)], ["3-ned.wav", new Uint8Array(1000)]]), 0xf0000000));
  await assert.rejects(() => storage.unpackTracks(id, "upload-original"), (error) => error instanceof ZipError && /more than 8 GB/.test(error.message));
  assert.deepEqual((await readdir(storage.uploadFolder(id))).filter((name) => name.startsWith("track-")), []);
});

world.close();
finish();
