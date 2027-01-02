import { z } from "zod";
import { toneBedBias } from "@/lib/dm/safety-logic";
import { cueById, cueIds, cuesForLayer } from "@/lib/ambience/catalog";
import { stingForWords } from "@/lib/ambience/sting-words-logic";
import {
  applyAuto,
  arrivalBed,
  combatGuess,
  describeAmbience,
  setCue,
  skyGuess,
  underSky,
  type AmbienceState,
} from "@/lib/ambience/logic";
import { installedTracks } from "@/lib/ambience/library";
import { nextTableSong, SONG_LAYERS, withTableSongs, type SongLayer } from "@/lib/ambience/table-song-logic";
import { getAmbience, setAmbience } from "@/lib/db/ambience";
import { getClock } from "@/lib/db/clock";
import { getCurrentLocation } from "@/lib/db/locations";
import { getActiveEncounter } from "@/lib/db/encounters";
import type { Campaign } from "@/lib/db/campaigns";
import { getUserSettings } from "@/lib/db/users";
import { weatherBedCue } from "@/lib/srd/weather";
import type { Weather } from "@/lib/scene/state";
import { publishEphemeral, publishPersisted } from "@/lib/events";
import { appPlayed, playSound } from "@/lib/dm/table-sounds";
import type { DmTurn } from "@/lib/db/dm-turns";
import { badArguments, type ToolResult } from "@/lib/dm/tool-errors";

// Sound at the table: the engine rim around src/lib/ambience/logic.ts.
//
// Every way the ambience can change goes through commit() below, so there is
// exactly one place that writes the row and exactly one that announces it.
// That matters more here than in most tool modules because the callers are
// so different: a tool call from the model, a form from a human DM, and two
// automatic hooks that fire from inside other handlers. Three of the four
// must be silent no-ops when the table has the sound library switched off,
// and one gate is easier to keep right than four.
//
// Imports nothing from the encounter or turn layers: those import THIS, to
// swap the music when a fight starts.

export const AMBIENCE_TOOL_NAMES = ["set_ambience", "play_sting"] as const;

type ToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

// "none" is how a select, and a model, say silence. An omitted layer is not
// the same thing: it means leave that layer alone.
const SILENCE = "none";

export const ambienceTools: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "set_ambience",
      description:
        "Change background sound or music as the scene turns. Omit to keep, 'none' to silence.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          bed: {
            type: "string",
            enum: [...cueIds("bed"), SILENCE],
            description: "Place or weather.",
          },
          music: {
            type: "string",
            enum: [...cueIds("music"), SILENCE],
          },
          hold: {
            type: "boolean",
            description:
              "Stop automatic changes until you change this layer.",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "play_sting",
      description:
        "Play a sound your passage tells of: a bell rung, thunder, a scream, a heavy door. Blows, spells, traps, potions and coins already sound by themselves.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          cue: {
            type: "string",
            // Words and not a list: ninety ids in every call cost a local
            // model's window more than the tool was worth, and each new sound
            // cost more. handlePlaySting finds the recording
            // (sting-words-logic.ts), or plays nothing.
            description: "What is heard, in two or three plain English words: bell tolling, glass breaking. Or an optionalStings id.",
          },
        },
        required: ["cue"],
      },
    },
  },
];

const setSchema = z.object({
  bed: z.string().optional(),
  music: z.string().optional(),
  hold: z.coerce.boolean().optional(),
});

const stingSchema = z.object({ cue: z.string() });

function enabled(campaign: Campaign): boolean {
  return campaign.gameSettings.ambienceEnabled;
}

// The files a cue has on this server, in the order the devices play them
// (/api/ambience hands them the same list).
function songUrls(cueId: string): string[] {
  return installedTracks().filter((track) => track.cueId === cueId).map((track) => track.url);
}

function withSongs(campaign: Campaign): AmbienceState {
  return withTableSongs(getAmbience(campaign.id), songUrls);
}

// Until somebody presses Repeat at this table, the layers the person running
// the story keeps on repeat for themselves are on repeat for it: theirs was
// the only Repeat there was, and an upgrade must not switch it off. Said as
// the state goes out and never saved, so a change of mind still counts.
function withRepeat(campaign: Campaign, state: AmbienceState): AmbienceState {
  if (!state.songs || state.repeat) {
    return state;
  }
  const steerer = campaign.gameSettings.dmMode === "ai" ? campaign.leadUserId : campaign.dmUserId;
  const settings = steerer ? getUserSettings(steerer) : {};
  const on = { bed: settings.ambienceBedRepeat, music: settings.ambienceMusicRepeat };
  return { ...state, repeat: SONG_LAYERS.filter((layer) => on[layer]) };
}

// What the table is hearing, down to the song: what a seat that loads the
// table is told, and every announcement after it.
export function tableAmbience(campaign: Campaign): AmbienceState {
  return withRepeat(campaign, withSongs(campaign));
}

// The single writer. Saves and announces only when something actually
// changed, so a model that calls set_ambience with the cue already playing
// costs one tool result and no event.
function commit(campaign: Campaign, next: AmbienceState, changed: boolean): boolean {
  if (!changed) {
    return false;
  }
  const stamped = withTableSongs({ ...next, updatedAt: new Date().toISOString() }, songUrls);
  setAmbience(campaign.id, stamped);
  // Persisted: a player who reloads or reconnects mid-scene must land in the
  // cave they are standing in, not in silence until the next place change.
  publishPersisted(campaign.id, "ambience_changed", { ambience: withRepeat(campaign, stamped) });
  return true;
}

// ---- which song of the cue (issue 1683) ----

// Next, from whoever runs the story: the whole table goes to the next song.
// Null when the sound library is off here.
export function nextSong(campaign: Campaign, layer: SongLayer): AmbienceState | null {
  if (!enabled(campaign)) {
    return null;
  }
  const state = withSongs(campaign);
  const song = nextTableSong(state.songs?.[layer], state[layer] ? songUrls(state[layer]) : [], { now: Date.now(), picked: true });
  if (song) {
    commit(campaign, { ...state, songs: { ...state.songs, [layer]: song } }, true);
  }
  return tableAmbience(campaign);
}

// Repeat, from whoever runs the story: everybody's song comes back, or stops
// doing so.
export function repeatSong(campaign: Campaign, layer: SongLayer, on: boolean): AmbienceState | null {
  if (!enabled(campaign)) {
    return null;
  }
  const state = withSongs(campaign);
  const before = withRepeat(campaign, state).repeat ?? [];
  commit(campaign, { ...state, repeat: SONG_LAYERS.filter((entry) => (entry === layer ? on : before.includes(entry))) }, true);
  return tableAmbience(campaign);
}

// A member's device played the table's song to its end and went on to the
// next. The first to say so takes the table along; the rest are told where
// it is, which is also how a device that missed a change finds its way back.
export function songEnded(campaign: Campaign, layer: SongLayer, after: number): AmbienceState {
  const state = withSongs(campaign);
  if (enabled(campaign) && !withRepeat(campaign, state).repeat?.includes(layer)) {
    const song = nextTableSong(state.songs?.[layer], state[layer] ? songUrls(state[layer]) : [], { now: Date.now(), after });
    if (song) {
      setAmbience(campaign.id, { ...state, songs: { ...state.songs, [layer]: song } });
      const moved = tableAmbience(campaign);
      // Not kept as an event: the next song is along in a few minutes, and a
      // device that reconnects in between asks at the end of its own.
      publishEphemeral(campaign.id, "ambience_song", { ambience: moved });
      return moved;
    }
  }
  return withRepeat(campaign, state);
}

// A layer argument: undefined leaves it alone, "none" silences it, anything
// else is a cue id the catalog has to recognize.
function layerArg(value: string | undefined): string | null | undefined {
  if (value === undefined || value.trim() === "") {
    return undefined;
  }
  return value.trim() === SILENCE ? null : value.trim();
}

export function handleSetAmbience(
  campaign: Campaign,
  rawArguments: string,
): ToolResult {
  if (!enabled(campaign)) {
    return { error: "This table has the sound library switched off.", retry: true };
  }
  let args: z.infer<typeof setSchema>;
  try {
    args = setSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: set_ambience takes a bed, a music cue, or both.", error, rawArguments);
  }
  const bed = layerArg(args.bed);
  const music = layerArg(args.music);
  if (bed === undefined && music === undefined) {
    return { error: "set_ambience needs a bed or a music cue to change.", retry: true };
  }
  for (const [layer, value] of [
    ["bed", bed],
    ["music", music],
  ] as const) {
    if (typeof value === "string" && cueById(value)?.layer !== layer) {
      // A compact call names the beds only as "a move_party scene" (tool-profiles.ts shareSceneChoices).
      const where = layer === "bed" ? "Use one of move_party's scenes or a bed this tool names." : "Use one from the list.";
      return { error: `"${value}" is not a ${layer} cue. ${where}`, retry: true };
    }
  }

  let state = withSongs(campaign);
  let changed = false;
  for (const [layer, value] of [
    ["bed", bed],
    ["music", music],
  ] as const) {
    if (value === undefined) {
      continue;
    }
    const applied = setCue(state, layer, value, { hold: args.hold });
    state = applied.state;
    changed = changed || applied.changed;
  }
  if (!commit(campaign, state, changed)) {
    return { ok: true, note: "That is already what is playing.", playing: describeAmbience(state) };
  }
  return {
    ok: true,
    playing: describeAmbience(state),
    ...(args.hold ? { note: "Held: the engine will not change this on its own." } : {}),
  };
}

// What the storyteller's model asked for and did not hear, told so that it
// tells its story and does not try again.
const unheard = (note: string): ToolResult => ({ ok: true, played: "nothing", note });

// A blow's own sounds, which every attack of a fight plays by itself.
const BLOWS = new Set(["hit_melee", "hit_ranged", "hit_crit", "swing_miss"]);

// A card a player pressed is settled before the turn that tells of it begins.
const BEFORE_TURN_MS = 30_000;

export function handlePlaySting(
  campaign: Campaign,
  rawArguments: string,
  // The model's turn. Absent for a person at the sound panel: theirs is a
  // press of a button, which always plays and is told when it cannot.
  turn?: DmTurn,
  // A pop scare that takes this sting to land with its picture
  // (src/lib/dm/scare.ts takeStartleSting): it plays then, not now.
  takenByScare?: (cueId: string) => boolean,
): ToolResult {
  if (!enabled(campaign)) {
    return { error: "This table has the sound library switched off.", retry: true };
  }
  let args: z.infer<typeof stingSchema>;
  try {
    args = stingSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: play_sting needs a cue.", error, rawArguments);
  }
  const model = turn?.actor === "ai";
  const named = cueById(args.cue);
  const cue = model ? stingForWords(args.cue) : named?.layer === "sting" ? named : null;
  if (!cue) {
    return model
      ? unheard("The library has no such sound. Go on with the story.")
      : { error: `"${args.cue}" is not a sting. Use one of ${cuesForLayer("sting").map((entry) => entry.id).join(", ")}.`, retry: true };
  }
  if (model && turn) {
    const encounter = getActiveEncounter(campaign.id);
    const fighting = Boolean(encounter && (encounter.kind ?? "fight") === "fight");
    // What the app has played for this turn is not heard a second time.
    if ((fighting && BLOWS.has(cue.id)) || appPlayed(campaign.id, cue.id, Date.parse(turn.createdAt) - BEFORE_TURN_MS)) {
      return unheard("The table has heard that already. Go on with the story.");
    }
  }
  if (takenByScare?.(cue.id)) {
    return { ok: true, played: cue.label };
  }
  playSound(campaign.id, cue.id, "gm");
  return { ok: true, played: cue.label };
}

// ---- the automatic half ----

// The bed the sky over the table makes right now, if any.
function skyBedNow(campaign: Campaign): string | null {
  return weatherBedCue(getClock(campaign.id).weather);
}

function toneBed(campaign: Campaign): string | null {
  return toneBedBias(campaign.gameSettings.gm?.tone ?? []);
}

// The party arrived somewhere. Takes the place's own bed (its kind of
// place, set by move_party or the console) under the sky, unless the table
// turned scene-following off or is holding the layer (arrivalBed). Called
// from handleLocationCall, so it fires for the AI DM, for a human DM's
// console form and for anything else that moves the party.
// `leftBed` is the bed of the place the party just walked out of, if it
// had one.
export function followSceneAmbience(campaign: Campaign, placeBed: string | null, leftBed: string | null = null) {
  if (!enabled(campaign) || !campaign.gameSettings.ambienceAuto) {
    return;
  }
  // The table's tone stands in when the place has no kind and no bed is
  // playing yet (docs/vtt-parity-implementation-plan.md 9.2).
  const current = withSongs(campaign);
  const bed = arrivalBed(current.bed, { placeBed, leftBed, skyBed: skyBedNow(campaign), toneBed: toneBed(campaign) });
  if (bed === undefined) {
    return;
  }
  const { state, changed } = applyAuto(current, { bed });
  commit(campaign, state, changed);
}

// The sky changed. A storm, rain or a gale takes the bed when the party is
// somewhere the weather can be heard, and gives it back to the place when
// the sky clears (skyGuess). A dungeon keeps its drip.
export function followWeatherAmbience(campaign: Campaign, weather: Weather) {
  if (!enabled(campaign) || !campaign.gameSettings.ambienceAuto) {
    return;
  }
  const current = withSongs(campaign);
  const under = getCurrentLocation(campaign.id)?.ambience?.bed || toneBed(campaign);
  const { state, changed } = applyAuto(current, skyGuess(current.bed, weatherBedCue(weather), under));
  commit(campaign, state, changed);
}

// Initiative started or the fight ended. Combat music goes on at the start
// and comes off at the end. The bed stays, because the cave they are
// fighting in is still a cave, unless the fight names its own ground
// (start_encounter's scene, the road outside town): then that is where they
// are, and what the room hears (#929). At the end only the fight's own music
// comes off, back to the place's; music the GM chose stays.
export function followCombatAmbience(campaign: Campaign, fighting: boolean, deadly = false, ground?: string | null) {
  if (!enabled(campaign) || !campaign.gameSettings.ambienceAuto) {
    return;
  }
  const current = withSongs(campaign);
  const guess = combatGuess(current, {
    fighting,
    deadly,
    // A fight on the road in the rain is fought in the rain.
    ground: ground ? underSky(ground, skyBedNow(campaign)) : ground,
    placeMusic: fighting ? null : getCurrentLocation(campaign.id)?.ambience?.music || null,
  });
  const { state, changed } = applyAuto(current, guess);
  commit(campaign, state, changed);
}
