// What is playing at this table, and the rules for changing it.
//
// Three layers, and only three, because a table can hold three things in
// their heads: a BED (where they are), MUSIC (what the scene is doing to
// them) and a STING (one thing, once). Beds and music are state and persist;
// a sting is an event and is gone the moment it has played.
//
// Two callers write this state and they are not equals. A person or the AI
// DM naming a cue outright is a DECISION; the engine following the place the
// party moved to is AUTOMATIC. An automatic change never overwrites a
// decision that was held, which is the whole reason `held` exists: without
// it, a DM who set the tavern bed by hand would watch the next `move_party`
// throw it away.
//
// Pure by design: no imports beyond the catalog and the songs, no I/O.
// scripts/test-ambience.mjs loads it directly.
import { cueById, type AmbienceLayer } from "@/lib/ambience/catalog";
import { normalizeSongs, SONG_LAYERS, type SongLayer, type TableSongs } from "@/lib/ambience/table-song-logic";

export type AmbienceState = {
  // Cue ids, or null for silence on that layer.
  bed: string | null;
  music: string | null;
  // Layers the table pinned. Automatic scene tracking leaves these alone
  // until somebody names another cue outright or unpins them.
  held: AmbienceLayer[];
  updatedAt: string;
  // The song each layer is on, for a cue with several (issue 1683). Absent
  // where there is only one, and from a server older than this.
  songs?: TableSongs;
  // The layers whoever runs the story put on repeat for everybody. Absent
  // until they press it at this table.
  repeat?: SongLayer[];
};

export const EMPTY_AMBIENCE: AmbienceState = {
  bed: null,
  music: null,
  held: [],
  updatedAt: "",
};

function cueOfLayer(value: unknown, layer: AmbienceLayer): string | null {
  if (typeof value !== "string" || !value.trim()) {
    return null;
  }
  const cue = cueById(value);
  // A cue id from a catalog that has since dropped it, or one filed under
  // the wrong layer, reads as silence rather than as a 404 every client
  // retries forever.
  return cue && cue.layer === layer ? cue.id : null;
}

export function normalizeAmbience(raw: unknown): AmbienceState {
  if (!raw || typeof raw !== "object") {
    return EMPTY_AMBIENCE;
  }
  const record = raw as Record<string, unknown>;
  const bed = cueOfLayer(record.bed, "bed");
  const music = cueOfLayer(record.music, "music");
  const rawHeld: unknown[] = Array.isArray(record.held) ? record.held : [];
  const held = (["bed", "music"] as const).filter((layer) => rawHeld.includes(layer));
  const songs = normalizeSongs(record.songs);
  const repeat = record.repeat;
  return {
    bed,
    music,
    // Holding a layer that is silent means nothing and would quietly block
    // every future inference, so it is dropped on the way in.
    held: held.filter((layer) => (layer === "bed" ? bed : music) !== null),
    updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : "",
    ...(Object.keys(songs).length ? { songs } : {}),
    ...(Array.isArray(repeat) ? { repeat: SONG_LAYERS.filter((layer) => repeat.includes(layer)) } : {}),
  };
}

// Whether two states name the same sound. Which song of a cue is on is not
// part of it: naming the cue that is playing leaves its song alone.
export function sameAmbience(a: AmbienceState, b: AmbienceState): boolean {
  return (
    a.bed === b.bed &&
    a.music === b.music &&
    a.held.length === b.held.length &&
    a.held.every((layer) => b.held.includes(layer))
  );
}

// A decision: somebody named this cue. Passing null silences the layer, and
// silence is never held (there is nothing to protect).
export function setCue(
  state: AmbienceState,
  layer: "bed" | "music",
  cueId: string | null,
  options: { hold?: boolean; at?: string } = {},
): { state: AmbienceState; changed: boolean } {
  const resolved = cueId === null ? null : cueOfLayer(cueId, layer);
  const hold = Boolean(options.hold) && resolved !== null;
  const held = state.held.filter((entry) => entry !== layer);
  if (hold) {
    held.push(layer);
  }
  const next: AmbienceState = {
    ...state,
    [layer]: resolved,
    held,
    updatedAt: options.at ?? state.updatedAt,
  };
  // The song belonged to the cue that was playing.
  if (state.songs && resolved !== state[layer]) {
    const { [layer]: _left, ...songs } = state.songs;
    next.songs = songs;
  }
  return { state: next, changed: !sameAmbience(state, next) };
}

// A guess: the engine read the scene and thinks this fits. Held layers are
// left alone, and so is a layer the guess has no opinion about (undefined,
// which is not the same as null: null is "make it silent").
export function applyAuto(
  state: AmbienceState,
  guess: { bed?: string | null; music?: string | null },
  at?: string,
): { state: AmbienceState; changed: boolean } {
  let next = state;
  for (const layer of ["bed", "music"] as const) {
    const value = guess[layer];
    if (value === undefined || state.held.includes(layer)) {
      continue;
    }
    next = setCue(next, layer, value, { at }).state;
  }
  return { state: next, changed: !sameAmbience(state, next) };
}

// The music a fight puts on. Only these come off when it ends.
export const FIGHT_MUSIC = new Set(["battle", "boss"]);

// The guess for a fight starting or ending, for applyAuto (which leaves held
// layers alone). `ground` is the fight's own ground when it names one; at
// the end, `placeMusic` is the music the place itself plays.
export function combatGuess(
  current: AmbienceState,
  options: { fighting: boolean; deadly?: boolean; ground?: string | null; placeMusic?: string | null },
): { bed?: string | null; music?: string | null } {
  if (options.fighting) {
    const ground = options.ground ? cueOfLayer(options.ground, "bed") : null;
    return { music: options.deadly ? "boss" : "battle", ...(ground ? { bed: ground } : {}) };
  }
  return current.music && FIGHT_MUSIC.has(current.music) ? { music: options.placeMusic || null } : {};
}

// ---- the sky ----

// Beds only the sky plays. The campaign's weather puts them on and takes
// them off again; a place never stores one (catalog.ts NOT_PLACES).
export const SKY_BEDS = new Set(["rain", "storm", "wind", "snowstorm"]);

// Beds the weather can be heard over: out of doors, or the sky's own. A
// dungeon keeps its drip whatever the sky is doing.
export const OUTDOOR_BEDS = new Set([
  "forest", "deep_forest", "jungle", "swamp", "desert", "mountain", "tundra", "plains",
  "river", "waterfall", "coast", "ship", "camp", "graveyard", "ruins", "wind", "rain",
  "storm", "snowstorm", "night", "market", "crowd", "town", "city",
  "harbour", "enchanted_forest", "battlefield", "battlefield_aftermath", "volcano",
  "neon_city", "wasteland", "arena",
]);

function skyStale(playing: string | null, skyBed: string | null): boolean {
  return Boolean(playing && SKY_BEDS.has(playing) && playing !== skyBed);
}

// What a bed sounds like under this sky: out of doors the weather is louder
// than the place, so the road in a storm plays the storm, as it does when
// the storm breaks while they are on it.
export function underSky(bed: string | null, skyBed: string | null): string | null {
  return bed && skyBed && OUTDOOR_BEDS.has(bed) ? skyBed : bed;
}

// The guess for a change of sky, for applyAuto. Rough weather takes the bed
// wherever it can be heard (silence too). When the sky stops making the
// sound that is playing, the bed goes back to `under`: the place's own bed,
// or what the table plays without one. Without that second half the rain
// played on after the story said it had stopped (#1192).
export function skyGuess(
  playing: string | null,
  skyBed: string | null,
  under: string | null,
): { bed?: string | null } {
  if (playing && !OUTDOOR_BEDS.has(playing)) {
    return {};
  }
  if (skyBed) {
    return { bed: skyBed };
  }
  return skyStale(playing, skyBed) ? { bed: under && !SKY_BEDS.has(under) ? under : null } : {};
}

// The bed for arriving at a place, or undefined to keep what is playing.
// The place's own bed, under the sky. A place with no kind keeps what is
// playing, unless that is the sound of the place they left (#929) or a sky
// the weather no longer makes (#1192): then the sky, the table's tone, or
// silence.
export function arrivalBed(
  playing: string | null,
  options: { placeBed: string | null; leftBed: string | null; skyBed: string | null; toneBed: string | null },
): string | null | undefined {
  const { leftBed, skyBed, toneBed } = options;
  // A place stored with a sky bed before the catalog kept them out would
  // replay the rain after the sky cleared.
  const placeBed = options.placeBed && !SKY_BEDS.has(options.placeBed) ? options.placeBed : null;
  if (placeBed) {
    return underSky(placeBed, skyBed);
  }
  const stale = Boolean(playing && leftBed && playing === leftBed) || skyStale(playing, skyBed);
  if (playing && !stale) {
    return undefined;
  }
  // Silence (null) only for a sound left behind; nothing playing stays so.
  return skyBed ?? toneBed ?? (stale ? null : undefined);
}

// ---- describing it ----

// One line for the table note and for the tool result the model reads back.
export function describeAmbience(state: AmbienceState): string {
  const bed = state.bed ? cueById(state.bed)?.label : null;
  const music = state.music ? cueById(state.music)?.label : null;
  if (!bed && !music) {
    return "The room goes quiet.";
  }
  const parts = [bed ? bed.toLowerCase() : null, music ? `${music.toLowerCase()} music` : null];
  return `Now playing: ${parts.filter(Boolean).join(", ")}.`;
}
