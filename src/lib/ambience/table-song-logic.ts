// Which of a cue's songs the table is on (issue 1683).
//
// The server used to say only the cue ("battle"), and every device picked a
// song of it for itself, so four players at one table heard four songs. Now
// the table is on one song. A device moves to the next by itself as its song
// ends, so there is no gap to wait out, and reports it; the first report
// moves the table, and the others, a moment behind, change nothing.
//
// Pure: src/lib/dm/ambience-tools.ts keeps the state,
// src/lib/ambience/player.ts follows it.

export type SongLayer = "bed" | "music";

export type TableSong = {
  url: string;
  // When the table went to it, in milliseconds: also what tells this playing
  // of the song from the last one.
  at: number;
  // Whoever runs the story pressed Next, so everybody goes, a listener who
  // repeats a song of their own included.
  picked?: true;
};

export type TableSongs = Partial<Record<SongLayer, TableSong>>;

export const SONG_LAYERS: readonly SongLayer[] = ["bed", "music"];

// A report sooner than this after a change is not a song that ended.
const SONG_LEAST_MS = 5_000;

export function normalizeSongs(raw: unknown): TableSongs {
  const songs: TableSongs = {};
  const record = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  for (const layer of SONG_LAYERS) {
    const song = record[layer] as Partial<TableSong> | null | undefined;
    if (song && typeof song === "object" && typeof song.url === "string" && typeof song.at === "number" && Number.isFinite(song.at)) {
      songs[layer] = { url: song.url, at: song.at, ...(song.picked === true ? { picked: true as const } : {}) };
    }
  }
  return songs;
}

// The song a cue opens on: any of them, but the same one for whoever asks,
// so a table whose state was saved before this has an answer too.
function openingSong(urls: readonly string[], seed: string): string {
  let hash = 0x811c9dc5;
  for (let at = 0; at < seed.length; at += 1) {
    hash = Math.imul(hash ^ seed.charCodeAt(at), 0x01000193);
  }
  // The last characters of a time stamp barely reach the low bits as it is.
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  return urls[((hash ^ (hash >>> 13)) >>> 0) % urls.length];
}

type Playing = { bed: string | null; music: string | null; updatedAt: string; songs?: TableSongs };

// The state with a song for each layer that has several to be on. A song
// whose file has gone from the library is replaced; a cue with one file has
// nothing to agree about and gets none.
export function withTableSongs<T extends Playing>(state: T, urlsOf: (cueId: string) => readonly string[]): T {
  const songs: TableSongs = {};
  for (const layer of SONG_LAYERS) {
    const cueId = state[layer];
    const urls = cueId ? urlsOf(cueId) : [];
    if (urls.length < 2) {
      continue;
    }
    const kept = state.songs?.[layer];
    songs[layer] =
      kept && urls.includes(kept.url)
        ? kept
        : // Later than a song it stands in for, or the devices would take it
          // for one they have already left.
          { url: openingSong(urls, `${state.updatedAt}:${cueId}`), at: Math.max(Date.parse(state.updatedAt) || 1, (kept?.at ?? 0) + 1) };
  }
  const { songs: _before, ...rest } = state;
  return (Object.keys(songs).length ? { ...rest, songs } : rest) as T;
}

// The table's next song, or null when there is none to go to: the cue has
// one, or the report is of a song the table has already left.
export function nextTableSong(song: TableSong | undefined, urls: readonly string[], options: { now: number; picked?: boolean; after?: number }): TableSong | null {
  if (!song || urls.length < 2) {
    return null;
  }
  // A report of a later song than the table's is of a table since taken back
  // to an earlier state, and is good.
  if (!options.picked && ((options.after ?? 0) < song.at || options.now - song.at < SONG_LEAST_MS)) {
    return null;
  }
  return {
    url: urls[(urls.indexOf(song.url) + 1) % urls.length],
    at: Math.max(options.now, song.at + 1),
    ...(options.picked ? { picked: true as const } : {}),
  };
}

// Whether the table went on from one song to another this list does not put
// next: an admin moved the songs, or some came or went, since the page read
// it. Kept, the old list started a wrong song at every song's end, until the
// server's answer took the device off it a moment later.
export function listIsOld(before: TableSong | undefined, now: TableSong | undefined, urls: readonly string[]): boolean {
  const from = before && now && now.at > before.at ? urls.indexOf(before.url) : -1;
  return from >= 0 && urls[(from + 1) % urls.length] !== now?.url;
}
