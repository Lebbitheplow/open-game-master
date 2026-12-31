import { statSync } from "node:fs";
import path from "node:path";
import { cueById, cuesForLayer } from "@/lib/ambience/catalog";
import { fileSha256, installedTracks, libraryRoot, rebuildManifest } from "@/lib/ambience/library";
import { readSongBook, writeSongBook } from "@/lib/ambience/song-book";
import { withSongName, withSongOrder, type SongFile } from "@/lib/ambience/song-book-logic";

// The admin's list of songs (issue 1683): each room's and mood's takes, in
// the order they play, with a name to type and a place to move them to. No
// file is renamed for either, so nobody renumbers "battle-4" to "battle-11"
// to move one song.

export type SongRow = {
  file: string;
  url: string;
  // The title the file or its credit gives, and the name typed over it.
  title: string;
  author: string;
  name: string;
};

export type SongCue = { cueId: string; layer: "music" | "bed"; songs: SongRow[] };

// Music first: that is where a table keeps its songs. Stings are left out,
// as nothing at the table shows a sting's title or plays its second take.
export function listSongs(): SongCue[] {
  const tracks = installedTracks();
  return (["music", "bed"] as const).flatMap((layer) =>
    cuesForLayer(layer).flatMap((cue) => {
      const songs = tracks
        .filter((track) => track.cueId === cue.id)
        .map((track) => ({ file: track.file, url: track.url, title: track.title, author: track.author, name: track.name ?? "" }));
      return songs.length ? [{ cueId: cue.id, layer, songs }] : [];
    }),
  );
}

function songFile(file: string): SongFile | null {
  const hash = fileSha256(file);
  return hash ? { hash, size: statSync(path.join(/*turbopackIgnore: true*/ libraryRoot(), file)).size } : null;
}

const GONE = "The songs in the folder have changed. Rescan the folder, then try again.";

export function renameSong(file: string, name: string): { error: string } | { ok: true } {
  const track = installedTracks().find((entry) => entry.file === file && cueById(entry.cueId)?.layer !== "sting");
  const song = track ? songFile(track.file) : null;
  if (!song) {
    return { error: GONE };
  }
  writeSongBook(withSongName(readSongBook(), song, name));
  rebuildManifest();
  return { ok: true };
}

// `files` is every take of the cue, once each, in the order to play them: a
// list made before a file came or went would put a song nobody saw last.
export function orderSongs(cueId: string, files: readonly string[]): { error: string } | { ok: true } {
  const here = installedTracks().filter((track) => track.cueId === cueId).map((track) => track.file);
  const asked = new Set(files);
  const complete = here.length > 0 && files.length === here.length && here.every((file) => asked.has(file));
  const songs = complete ? files.map(songFile) : [];
  if (!complete || songs.includes(null)) {
    return { error: GONE };
  }
  writeSongBook(withSongOrder(readSongBook(), cueId, songs as SongFile[]));
  rebuildManifest();
  return { ok: true };
}
