import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { normalizeSongBook, type SongBook } from "@/lib/ambience/song-book-logic";

// The admin's song names and order on disk. Under data/, which an update of
// the server and of the apps' own servers leaves alone, as it does the lock.

function songBookPath(): string {
  return path.join(/*turbopackIgnore: true*/ process.cwd(), "data", "ambience-songs.json");
}

export function readSongBook(): SongBook {
  try {
    return normalizeSongBook(JSON.parse(readFileSync(songBookPath(), "utf8")));
  } catch {
    return {};
  }
}

export function writeSongBook(book: SongBook) {
  const file = songBookPath();
  mkdirSync(path.dirname(file), { recursive: true });
  // Whole or not at all: a half-written book would lose every name in it.
  writeFileSync(`${file}.part`, `${JSON.stringify(book, null, 2)}\n`);
  renameSync(`${file}.part`, file);
}
