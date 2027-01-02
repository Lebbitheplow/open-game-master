// What an admin has said about the songs in the library: the name typed for
// one, and where it stands among its cue's takes (issue 1683).
//
// Kept by what the file IS (its hash), not by what it is called: a take's
// place used to be its file name, so tables rename and renumber files by
// hand, and a name kept by file would jump to another song when they did.
//
// Pure: src/lib/ambience/song-book.ts reads and writes the file.

export type SongNote = {
  // The file's size, so a rescan hashes only files that could be this one.
  size: number;
  name?: string;
  // Its place among each cue's takes, from 1. By cue, since the same song
  // may play in the tavern and in the town.
  places?: Record<string, number>;
};

export type SongBook = Record<string, SongNote>;

export const SONG_NAME_MAX = 120;

export function normalizeSongBook(raw: unknown): SongBook {
  const book: SongBook = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return book;
  }
  for (const [hash, value] of Object.entries(raw as Record<string, unknown>)) {
    const note = value as { size?: unknown; name?: unknown; places?: unknown } | null;
    if (!/^[0-9a-f]{64}$/.test(hash) || !note || typeof note !== "object" || typeof note.size !== "number") {
      continue;
    }
    const name = typeof note.name === "string" ? note.name.trim().slice(0, SONG_NAME_MAX) : "";
    const places: Record<string, number> = {};
    for (const [cueId, place] of Object.entries(note.places && typeof note.places === "object" ? note.places : {})) {
      if (typeof place === "number" && Number.isInteger(place) && place > 0) {
        places[cueId] = place;
      }
    }
    if (name || Object.keys(places).length) {
      book[hash] = { size: note.size, ...(name ? { name } : {}), ...(Object.keys(places).length ? { places } : {}) };
    }
  }
  return book;
}

export type SongFile = { hash: string; size: number };

// An empty name takes the typed one away, and the file's own title is back.
export function withSongName(book: SongBook, song: SongFile, name: string): SongBook {
  return normalizeSongBook({ ...book, [song.hash]: { ...book[song.hash], size: song.size, name } });
}

// The cue's takes in the order given; every other place of this cue goes.
export function withSongOrder(book: SongBook, cueId: string, songs: readonly SongFile[]): SongBook {
  const next: SongBook = {};
  for (const [hash, note] of Object.entries(book)) {
    const places = { ...note.places };
    delete places[cueId];
    next[hash] = { ...note, places };
  }
  songs.forEach((song, index) => {
    const note = next[song.hash] ?? { size: song.size };
    // The same recording twice under one cue stands where it comes first.
    next[song.hash] = { ...note, places: { [cueId]: index + 1, ...note.places } };
  });
  return normalizeSongBook(next);
}

// Placed takes first, in their places; a take nobody placed (a file added
// since) follows them by the number in its file name.
export function bySongPlace<T extends { place?: number; variant: number }>(a: T, b: T): number {
  return (a.place ?? Infinity) === (b.place ?? Infinity) ? a.variant - b.variant : (a.place ?? Infinity) - (b.place ?? Infinity);
}
