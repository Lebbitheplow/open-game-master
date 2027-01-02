import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import shippedSources from "./sources.json";
import { cueById, cuesForLayer, type AmbienceLayer } from "@/lib/ambience/catalog";
import { readLoopPoints, type ByteReader, type LoopPoints } from "@/lib/ambience/loop-points-logic";
import { readSongBook } from "@/lib/ambience/song-book";
import { bySongPlace } from "@/lib/ambience/song-book-logic";
import { readSongTags } from "@/lib/ambience/song-tags-logic";

// What is actually on disk. The catalog says what cues EXIST; this says
// which of them this install can play, and who to credit for each file.
//
// public/ambience ships with the project: the open-licensed library
// scripts/fetch-ambience.mjs resolved, pinned with its credits in
// src/lib/ambience/sources.json. An operator can add to it with the same
// script, with the sound pack from the admin panel, or by dropping files
// in by hand. A cue may have several files: "battle.mp3", "battle-2.mp3"
// and "battle-3.ogg" are three takes of the same cue, and the player moves
// between them so a long fight is not one loop forever (unless the listener
// asks it to repeat). A file's own loop tags are read at rebuild.
//
// Every consumer asks here first rather than assuming a file is there, so
// a cue without one is silence, not an error.

export const AUDIO_EXTENSIONS = [".mp3", ".ogg", ".opus", ".m4a", ".wav"];

export type TrackCredit = {
  title?: string;
  author?: string;
  source?: string;
  license?: string;
  // Where the file came from, for the pack builder: a download the fetch
  // script resolved, a take generated here, or a file supplied by hand.
  origin?: "fetched" | "generated" | "local" | "pack";
  url?: string;
  // The piece of the recording at `url` this file is, in seconds, when it
  // is not the whole of it (scripts/lib/ambience-gate.mjs).
  cut?: { from: number; seconds: number };
};

export type InstalledTrack = {
  cueId: string;
  file: string;
  url: string;
  // 1 for "cue.ext", n for "cue-n.ext".
  variant: number;
  title: string;
  author: string;
  source: string;
  license: string;
  // What an admin typed for it and where they put it among the cue's takes
  // (src/lib/ambience/song-book-logic.ts). The title above stays the
  // recording's own: a CC BY credit has to name it.
  name?: string;
  place?: number;
  // The loop the file's own tags mark (loop-points-logic.ts), if any.
  loop?: LoopPoints;
};

// The lock: every file's credit, keyed by file name. Lives under data/ so it
// survives the folder being emptied and refilled, and is what the manifest
// is rebuilt from.
export type AmbienceLock = Record<string, TrackCredit>;

export function libraryRoot(): string {
  return path.join(/*turbopackIgnore: true*/ process.cwd(), "public", "ambience");
}

export function lockPath(): string {
  return path.join(/*turbopackIgnore: true*/ process.cwd(), "data", "ambience-lock.json");
}

function manifestPath(): string {
  return path.join(/*turbopackIgnore: true*/ libraryRoot(), "manifest.json");
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

// "battle.mp3" and "battle-2.mp3" both belong to the battle cue; anything
// else in the folder (the manifest, a stray download) belongs to nothing.
export function parseTrackFile(name: string): { cueId: string; variant: number; extension: string } | null {
  const extension = path.extname(name).toLowerCase();
  if (!AUDIO_EXTENSIONS.includes(extension) || path.basename(name) !== name) {
    return null;
  }
  const match = /^([a-z][a-z_]*?)(?:-(\d+))?$/.exec(path.basename(name, extension));
  if (!match || !cueById(match[1])) {
    return null;
  }
  return { cueId: match[1], variant: match[2] ? Number(match[2]) : 1, extension };
}

// The next free file name for a cue: "tavern.mp3" when the cue has nothing,
// else the lowest "tavern-n.mp3" not taken, whatever the extensions.
export function nextTrackFile(cueId: string, extension: string, existing: string[]): string {
  const taken = new Set(
    existing.map((name) => parseTrackFile(name)).filter((entry) => entry?.cueId === cueId).map((entry) => entry!.variant),
  );
  if (!taken.has(1)) {
    return `${cueId}${extension}`;
  }
  let variant = 2;
  while (taken.has(variant)) {
    variant += 1;
  }
  return `${cueId}-${variant}${extension}`;
}

// ---- the lock ----

// The shipped pins: the library the project resolved and committed
// (src/lib/ambience/sources.json), which is also every shipped file's credit.
// A fresh clone has the files and no lock, and must still name the authors.
function shippedCredits(): AmbienceLock {
  try {
    // Imported, not read from the tree: the client apps prune src/ from the
    // bundled server, so a file read here would credit nobody in the apps.
    const credits: AmbienceLock = {};
    for (const [file, value] of Object.entries(shippedPins())) {
      if (parseTrackFile(file) && value && typeof value === "object") {
        const { sha256: _bytes, tune: _tune, ...credit } = value;
        credits[file] = { ...credit, origin: "fetched" };
      }
    }
    return credits;
  } catch {
    return {};
  }
}

// `tune`: this recording is music, in a room whose others are not.
export function shippedPins(): Record<string, TrackCredit & { sha256?: string; tune?: boolean }> {
  return shippedSources as Record<string, TrackCredit & { sha256?: string; tune?: boolean }>;
}

// A file's bytes, hashed once per size and time it was written: readLock
// asks only of files whose lock credit and shipped pin disagree, and
// carriesTune of the beds (35 MB as shipped).
const hashes = new Map<string, { stamp: string; sha256: string }>();
export function fileSha256(file: string): string | null {
  const full = path.join(libraryRoot(), file);
  try {
    const stat = statSync(full);
    const stamp = `${stat.size}:${stat.mtimeMs}`;
    const known = hashes.get(full);
    if (known?.stamp === stamp) return known.sha256;
    const sha256 = createHash("sha256").update(readFileSync(full)).digest("hex");
    hashes.set(full, { stamp, sha256 });
    return sha256;
  } catch {
    return null;
  }
}

// The lock is written whole, so it keeps a copy of every shipped credit it
// was ever written with. A release that replaces a shipped recording changes
// that file's pin, and the old copy would credit the old recording's author
// for the new bytes. The pin carries the shipped file's hash: while the file
// here is that file, its pin is its credit; an operator's own take, or an
// old file an app kept, still has the lock's.
function shippedFileHere(file: string, entry: TrackCredit): boolean {
  const pin = shippedPins()[file];
  if (!pin?.sha256) return false;
  if (pin.url === entry.url && pin.author === entry.author && pin.license === entry.license && pin.title === entry.title) return false;
  return fileSha256(file) === pin.sha256;
}

// The title and artist a file the table supplied carries (issue 1683), or
// null when its credit is the one to show. That is a file with no credit,
// and one dropped over a shipped recording, which the shipped credit went on
// naming: such a file has other bytes and a title of its own. The shipped
// recordings carry none, so an older copy an app kept is never taken for a
// song of the table's.
function ownTags(file: string, credit: TrackCredit | undefined): { title: string; artist: string } | null {
  const pin = shippedPins()[file];
  if (credit && !(pin && pin.title === credit.title && pin.author === credit.author)) return null;
  const tags = readFileBytes(path.join(/*turbopackIgnore: true*/ libraryRoot(), file), readSongTags);
  return tags && (!credit || fileSha256(file) !== pin?.sha256) ? tags : null;
}

// Whether a bed's file may be a song, which the player then never plays under
// the music (catalog.ts bedUnderMusic). Of the shipped recordings the catalog
// says which are music. A file the table put there itself, under a new name
// or over a shipped one, is nearly always a song it likes, and nothing in it
// says otherwise, so it counts as one. Judged by its bytes, since the lock
// and the manifest go on naming the recording it replaced.
export function carriesTune(track: Pick<InstalledTrack, "cueId" | "file">): boolean {
  const cue = cueById(track.cueId);
  if (cue?.layer !== "bed") return false;
  const pin = shippedPins()[track.file];
  if (cue.tune || pin?.tune) return true;
  if (pin?.sha256) return fileSha256(track.file) !== pin.sha256;
  // The project's own scripts make and take only room tone for a bed
  // (scripts/lib/ambience-gate.mjs, ambience-prompts.mjs).
  const origin = readLock()[track.file]?.origin;
  return origin !== "fetched" && origin !== "generated";
}

// What the lock file itself holds, or null when there is none: every track
// this server was given, without the shipped credits readLock adds.
export function readLockFile(): AmbienceLock | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(lockPath(), "utf8"));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") {
    return null;
  }
  const lock: AmbienceLock = {};
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!value || typeof value !== "object") {
      continue;
    }
    const entry = value as TrackCredit & { file?: unknown };
    // The first lock was keyed by cue id with the file inside the entry;
    // one file per cue, so that key and this one name the same thing.
    const file = parseTrackFile(key) ? key : text(entry.file);
    if (!file || !parseTrackFile(file)) {
      continue;
    }
    lock[file] = {
      title: text(entry.title),
      author: text(entry.author),
      source: text(entry.source),
      license: text(entry.license),
      origin: entry.origin ?? "fetched",
      ...(text(entry.url) ? { url: text(entry.url) } : {}),
      ...(entry.cut ? { cut: entry.cut } : {}),
    };
  }
  return lock;
}

export function readLock(): AmbienceLock {
  const lock: AmbienceLock = shippedCredits();
  for (const [file, entry] of Object.entries(readLockFile() ?? {})) {
    if (!shippedFileHere(file, entry)) {
      lock[file] = entry;
    }
  }
  return lock;
}

export function writeLock(lock: AmbienceLock) {
  mkdirSync(path.dirname(lockPath()), { recursive: true });
  writeFileSync(lockPath(), `${JSON.stringify(lock, null, 2)}\n`);
}

// ---- the manifest ----

type ManifestEntry = {
  file?: unknown;
  title?: unknown;
  author?: unknown;
  source?: unknown;
  license?: unknown;
  loopStart?: unknown;
  loopEnd?: unknown;
  name?: unknown;
  place?: unknown;
};

// Reads what a file says of itself in its first and last bytes: its loop and
// its title. Read once here at rebuild, so a client asking which cues exist
// costs no file reads.
function readFileBytes<T>(file: string, read: (reader: ByteReader, extension: string) => T): T | null {
  let fd: number | null = null;
  try {
    fd = openSync(file, "r");
    const handle = fd;
    const size = fstatSync(handle).size;
    return read(
      {
        size,
        read(offset, length) {
          const buffer = Buffer.alloc(Math.max(0, Math.min(length, size - offset)));
          const got = buffer.length ? readSync(handle, buffer, 0, buffer.length, offset) : 0;
          return buffer.subarray(0, got);
        },
      },
      path.extname(file),
    );
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      closeSync(fd);
    }
  }
}

export function fileLoopPoints(file: string): LoopPoints | null {
  return readFileBytes(file, readLoopPoints);
}

function loopFields(loop: LoopPoints | null): Pick<ManifestEntry, "loopStart" | "loopEnd"> {
  if (!loop) {
    return {};
  }
  return loop.end === undefined ? { loopStart: loop.start } : { loopStart: loop.start, loopEnd: loop.end };
}

// A loop read back from a manifest line; anything malformed is no loop.
function manifestLoop(entry: ManifestEntry | undefined): LoopPoints | null {
  const start = entry?.loopStart;
  const end = entry?.loopEnd;
  if (typeof start !== "number" || !Number.isFinite(start) || start < 0) {
    return null;
  }
  if (end === undefined) {
    return { start };
  }
  return typeof end === "number" && Number.isFinite(end) && end > start ? { start, end } : null;
}

// Rebuilt from what is actually on disk, every time. The lock supplies the
// credits; a file with no lock entry is one somebody added by hand, and is
// kept and credited as such rather than treated as an error. Returns how
// many cues are playable.
export function rebuildManifest(): number {
  const root = libraryRoot();
  mkdirSync(root, { recursive: true });
  const lock = readLock();
  const book = readSongBook();
  const noted = new Set(Object.values(book).map((note) => note.size));
  const tracks: Record<string, ManifestEntry[]> = {};
  for (const name of readdirSync(root).sort()) {
    const parsed = parseTrackFile(name);
    if (!parsed) {
      continue;
    }
    const full = path.join(/*turbopackIgnore: true*/ root, name);
    // A link into a music folder that is not mounted right now: left out
    // until it is back, never the end of the whole rescan.
    const stat = statSync(full, { throwIfNoEntry: false });
    if (!stat) {
      continue;
    }
    const own = ownTags(name, lock[name]);
    const credit = own ? undefined : lock[name];
    // Only a file the size of one an admin named or placed is hashed.
    const note = noted.has(stat.size) ? book[fileSha256(name) ?? ""] : undefined;
    const place = note?.places?.[parsed.cueId];
    (tracks[parsed.cueId] ??= []).push({
      file: name,
      ...(credit
        ? { title: credit.title, author: credit.author, source: credit.source, license: credit.license }
        : {
            // With no title in the file, its name here at least says which file it is.
            title: own?.title ?? path.basename(name, path.extname(name)),
            author: own?.artist || "Supplied locally",
            source: "",
            license: "Declared by the operator",
          }),
      ...(note?.name ? { name: note.name } : {}),
      ...(place ? { place } : {}),
      ...loopFields(fileLoopPoints(full)),
    });
  }
  for (const list of Object.values(tracks)) {
    list.sort((a, b) => (parseTrackFile(String(a.file))?.variant ?? 0) - (parseTrackFile(String(b.file))?.variant ?? 0));
  }
  writeFileSync(manifestPath(), `${JSON.stringify({ generatedAt: new Date().toISOString(), tracks }, null, 2)}\n`);
  cache = null;
  return Object.keys(tracks).length;
}

// Reads a manifest's tracks, in either shape: the first manifest held one
// entry per cue, this one holds a list. Pure, so the tests can feed it a
// manifest and a pretend disk.
export function parseManifest(parsed: unknown, exists: (file: string) => boolean): InstalledTrack[] {
  const tracks: InstalledTrack[] = [];
  const record = parsed && typeof parsed === "object" ? (parsed as { tracks?: Record<string, unknown> }).tracks ?? {} : {};
  for (const [cueId, value] of Object.entries(record)) {
    const entries = (Array.isArray(value) ? value : [value]) as ManifestEntry[];
    for (const entry of entries) {
      const file = text(entry?.file);
      const info = file ? parseTrackFile(file) : null;
      // A cue the catalog has since dropped, a file named for another cue,
      // or a line pointing at a file that is not there is skipped: the
      // client must never be handed a URL that 404s on every scene change.
      if (!info || info.cueId !== cueId || !exists(file)) {
        continue;
      }
      const loop = manifestLoop(entry);
      const name = text(entry?.name);
      const place = typeof entry?.place === "number" && entry.place > 0 ? entry.place : 0;
      tracks.push({
        cueId,
        file,
        url: `/ambience/${encodeURIComponent(file)}`,
        variant: info.variant,
        title: text(entry?.title, cueId),
        author: text(entry?.author, "Unknown"),
        source: text(entry?.source),
        license: text(entry?.license, "Public domain"),
        ...(name ? { name } : {}),
        ...(place ? { place } : {}),
        ...(loop ? { loop } : {}),
      });
    }
  }
  tracks.sort((a, b) => a.cueId.localeCompare(b.cueId) || bySongPlace(a, b));
  return tracks;
}

// Re-read only when the manifest's mtime moves. A fetch run while the server
// is up therefore shows up without a restart, and the common case (every
// client asking once on load) costs one stat.
let cache: { mtimeMs: number; tracks: InstalledTrack[] } | null = null;

export function installedTracks(): InstalledTrack[] {
  const manifest = manifestPath();
  if (!existsSync(manifest)) {
    cache = null;
    return [];
  }
  const { mtimeMs } = statSync(manifest);
  if (cache && cache.mtimeMs === mtimeMs) {
    return cache.tracks;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(manifest, "utf8"));
  } catch {
    // A half-written manifest (a fetch is mid-run) reads as an empty
    // library rather than taking the endpoint down.
    cache = { mtimeMs, tracks: [] };
    return [];
  }
  const root = libraryRoot();
  const tracks = parseManifest(parsed, (file) => existsSync(path.join(/*turbopackIgnore: true*/ root, file)));
  cache = { mtimeMs, tracks };
  return tracks;
}

export type LayerCount = { installed: number; total: number; files: number };

// How much of each layer this install can play: what the settings hint, the
// admin card and the sound panel say instead of "silence".
export function installedCounts(tracks = installedTracks()): Record<AmbienceLayer, LayerCount> {
  const counts = {} as Record<AmbienceLayer, LayerCount>;
  for (const layer of ["bed", "music", "sting"] as const) {
    const cues = cuesForLayer(layer);
    const mine = tracks.filter((track) => cueById(track.cueId)?.layer === layer);
    counts[layer] = {
      installed: new Set(mine.map((track) => track.cueId)).size,
      total: cues.length,
      files: mine.length,
    };
  }
  return counts;
}
