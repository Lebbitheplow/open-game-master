import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { inflateRawSync } from "node:zlib";
import { libraryRoot, readLockFile, rebuildManifest, shippedPins, writeLock } from "@/lib/ambience/library";
import { packAssetUrl, PACK_MAX_BYTES } from "@/lib/ambience/pack";

// The new sounds of a release, for a server that got its library from the
// sound pack (the desktop and Android apps). Such a server keeps the pack it
// was given when it is updated, so a cue added since was silent until an
// admin pressed Download again, for 84 MB of which about 1 MB was new.
//
// Here the server reads the release's pack where it lies: the list at the end
// of the zip, then only the files it lacks, each checked against the hash the
// project pinned for it (sources.json). It asks for nothing at a server whose
// admin never installed a pack, never writes over a file that is there, and
// leaves out a track the admin deleted. A server that ships with the library
// lacks nothing and asks for nothing.

// More than this is a library, not a top-up: the admin panel's button says
// how large it is and shows how far it has got.
export const TOP_UP_MAX_BYTES = 20 * 1024 * 1024;
const AT_ONCE = 4;
// A zip ends with a record of 22 bytes and a comment of up to 65535.
const TAIL_BYTES = 22 + 0xffff;
const CENTRAL_MAX_BYTES = 4 * 1024 * 1024;

// The shipped tracks this library lacks because they are newer than the pack
// it came from: not on disk, and not in the lock, which names every track the
// server was ever given.
export function newSinceThePack(): string[] {
  const lock = readLockFile();
  if (!lock || !Object.values(lock).some((credit) => credit.origin === "pack")) return [];
  let here: Set<string>;
  try {
    here = new Set(readdirSync(libraryRoot()));
  } catch {
    // The admin removed the whole folder: that is not ours to refill.
    return [];
  }
  return Object.keys(shippedPins()).filter((file) => !here.has(file) && !lock[file]);
}

type Source = { url: string; size: number };
type ZipEntry = { name: string; method: number; packed: number; size: number; at: number };

async function range(url: string, header: string): Promise<{ bytes: Buffer; url: string; size: number }> {
  const response = await fetch(url, { headers: { Range: header }, redirect: "follow", signal: AbortSignal.timeout(60_000) });
  const size = Number(/\/(\d+)$/.exec(response.headers.get("content-range") ?? "")?.[1] ?? 0);
  if (response.status !== 206 || !size) {
    // The whole pack would come down for a few files of it.
    await response.body?.cancel().catch(() => {});
    throw new Error(`${new URL(url).host} answered ${response.status} to a request for part of the pack.`);
  }
  return { bytes: Buffer.from(await response.arrayBuffer()), url: response.url || url, size };
}

const slice = async (from: Source, start: number, length: number) => {
  const { bytes } = await range(from.url, `bytes=${start}-${Math.min(from.size, start + length) - 1}`);
  return bytes;
};

// A zip's own list of what it holds, read from its end.
async function entriesOf(url: string): Promise<{ from: Source; entries: ZipEntry[] }> {
  // How long it is first: the storage behind GitHub's releases answers 501 to
  // a request for "the last 64 KB".
  const { url: found, size } = await range(url, "bytes=0-0");
  if (size > PACK_MAX_BYTES) throw new Error("That file is too large to be a sound pack.");
  const from = { url: found, size };
  const tail = await slice(from, Math.max(0, size - TAIL_BYTES), TAIL_BYTES);
  const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || end + 22 > tail.length) throw new Error("That file is not a sound pack.");
  const length = tail.readUInt32LE(end + 12);
  const start = tail.readUInt32LE(end + 16);
  if (length > CENTRAL_MAX_BYTES || start + length > size) throw new Error("That file is not a sound pack.");
  const list = await slice(from, start, length);
  const entries: ZipEntry[] = [];
  for (let at = 0; at + 46 <= list.length && list.readUInt32LE(at) === 0x02014b50; ) {
    const name = list.readUInt16LE(at + 28);
    entries.push({
      name: list.toString("utf8", at + 46, at + 46 + name),
      method: list.readUInt16LE(at + 10),
      packed: list.readUInt32LE(at + 20),
      size: list.readUInt32LE(at + 24),
      at: list.readUInt32LE(at + 42),
    });
    at += 46 + name + list.readUInt16LE(at + 30) + list.readUInt16LE(at + 32);
  }
  return { from, entries };
}

async function read(from: Source, entry: ZipEntry): Promise<Buffer> {
  // The file's own header repeats its name and may pad it: a little more than
  // the bytes is asked for, and the header says where they start.
  const slack = 30 + Buffer.byteLength(entry.name) + 512;
  let bytes = await slice(from, entry.at, slack + entry.packed);
  if (bytes.length < 30 || bytes.readUInt32LE(0) !== 0x04034b50) throw new Error(`${entry.name} is not where the pack says.`);
  const start = 30 + bytes.readUInt16LE(26) + bytes.readUInt16LE(28);
  if (start > slack) bytes = await slice(from, entry.at, start + entry.packed);
  const packed = bytes.subarray(start, start + entry.packed);
  return entry.method === 0 ? packed : inflateRawSync(packed, { maxOutputLength: TOP_UP_MAX_BYTES });
}

// Fetches the tracks named from the pack at `url` and adds them to the
// library. Returns the ones added; a track the pack lacks, or whose bytes are
// not the ones the project pinned, is left out and asked for again next time.
export async function topUpFrom(url: string, wanted: readonly string[]): Promise<string[]> {
  if (!wanted.length) return [];
  const { from, entries } = await entriesOf(url);
  const pins = shippedPins();
  const found = entries.filter((entry) => wanted.includes(entry.name) && pins[entry.name] && (entry.method === 0 || entry.method === 8));
  const total = found.reduce((sum, entry) => sum + entry.packed, 0);
  if (total > TOP_UP_MAX_BYTES) {
    throw new Error(`${found.length} new sounds are ${Math.round(total / 1024 / 1024)} MB; download the pack from Admin instead.`);
  }
  const root = libraryRoot();
  mkdirSync(root, { recursive: true });
  const added: string[] = [];
  const queue = [...found];
  const work = async () => {
    for (let entry = queue.shift(); entry; entry = queue.shift()) {
      const data = await read(from, entry);
      if (createHash("sha256").update(data).digest("hex") !== pins[entry.name].sha256) {
        console.error(`[ambience] ${entry.name} in the pack is not this release's recording; left out`);
        continue;
      }
      // Whole or not at all, and never over a file put there meanwhile.
      const target = path.join(/*turbopackIgnore: true*/ root, entry.name);
      if (readdirSync(root).includes(entry.name)) continue;
      writeFileSync(`${target}.part`, data);
      renameSync(`${target}.part`, target);
      added.push(entry.name);
    }
  };
  const outcomes = await Promise.allSettled(Array.from({ length: AT_ONCE }, work));
  if (added.length) {
    // The lock as it is on disk and these: writing every shipped credit
    // would name tracks that never came as ones this server was given.
    const lock = readLockFile() ?? {};
    for (const file of added) {
      const { sha256: _bytes, ...credit } = pins[file];
      lock[file] = { ...credit, origin: "pack" };
    }
    writeLock(lock);
    rebuildManifest();
  }
  for (const name of readdirSync(root)) if (name.endsWith(".part") && wanted.includes(name.slice(0, -5))) rmSync(path.join(/*turbopackIgnore: true*/ root, name), { force: true });
  const failed = outcomes.find((outcome) => outcome.status === "rejected");
  if (failed) throw failed.reason;
  return added.sort();
}

// At the server's start (src/instrumentation.ts).
export async function topUpAmbience(version: string, url = packAssetUrl(version)): Promise<string[]> {
  const added = await topUpFrom(url, newSinceThePack());
  if (added.length) console.log(`[ambience] ${added.length} sounds new in ${version} added to the library`);
  return added;
}
