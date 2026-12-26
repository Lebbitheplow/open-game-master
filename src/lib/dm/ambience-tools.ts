import { z } from "zod";
import { toneBedBias } from "@/lib/dm/safety-logic";
import { cueById, cueIds, sceneStingIds } from "@/lib/ambience/catalog";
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
import { getAmbience, setAmbience } from "@/lib/db/ambience";
import { getClock } from "@/lib/db/clock";
import { getCurrentLocation } from "@/lib/db/locations";
import type { Campaign } from "@/lib/db/campaigns";
import { weatherBedCue } from "@/lib/srd/weather";
import type { Weather } from "@/lib/scene/state";
import { publishEphemeral, publishPersisted } from "@/lib/events";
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
        "Play one sound over the scene. Combat already plays hits and spells.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          cue: {
            type: "string",
            // Listed and not an enum: a cue a fight suggests is no part of the
            // list, and a backend that holds arguments to an enum could never
            // send one. handlePlaySting checks the id either way.
            // Two sentences: a small window's compact set keeps the first
            // (tool-profiles.ts firstSentence), which has to hold cues it can use.
            description: `An optionalStings cue, or: ${sceneStingIds().slice(0, 8).join(", ")}. Or: ${sceneStingIds().slice(8).join(", ")}. roar is an eldritch moan.`,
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

// The single writer. Saves and announces only when something actually
// changed, so a model that calls set_ambience with the cue already playing
// costs one tool result and no event.
function commit(campaignId: string, next: AmbienceState, changed: boolean): boolean {
  if (!changed) {
    return false;
  }
  const stamped = { ...next, updatedAt: new Date().toISOString() };
  setAmbience(campaignId, stamped);
  // Persisted: a player who reloads or reconnects mid-scene must land in the
  // cave they are standing in, not in silence until the next place change.
  publishPersisted(campaignId, "ambience_changed", { ambience: stamped });
  return true;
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

  let state = getAmbience(campaign.id);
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
  if (!commit(campaign.id, state, changed)) {
    return { ok: true, note: "That is already what is playing.", playing: describeAmbience(state) };
  }
  return {
    ok: true,
    playing: describeAmbience(state),
    ...(args.hold ? { note: "Held: the engine will not change this on its own." } : {}),
  };
}

export function handlePlaySting(
  campaign: Campaign,
  rawArguments: string,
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
  const cue = cueById(args.cue);
  if (!cue || cue.layer !== "sting") {
    return { error: `"${args.cue}" is not a sting. Use one of ${sceneStingIds().join(", ")}, or a cue optionalStings named.`, retry: true };
  }
  if (takenByScare?.(cue.id)) {
    return { ok: true, played: cue.label };
  }
  // Ephemeral by nature: a sting is only true while it is happening, so a
  // client that reconnects a minute later must not be made to jump.
  publishEphemeral(campaign.id, "ambience_sting", { cue: cue.id, at: Date.now() });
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
  const current = getAmbience(campaign.id);
  const bed = arrivalBed(current.bed, { placeBed, leftBed, skyBed: skyBedNow(campaign), toneBed: toneBed(campaign) });
  if (bed === undefined) {
    return;
  }
  const { state, changed } = applyAuto(current, { bed });
  commit(campaign.id, state, changed);
}

// The sky changed. A storm, rain or a gale takes the bed when the party is
// somewhere the weather can be heard, and gives it back to the place when
// the sky clears (skyGuess). A dungeon keeps its drip.
export function followWeatherAmbience(campaign: Campaign, weather: Weather) {
  if (!enabled(campaign) || !campaign.gameSettings.ambienceAuto) {
    return;
  }
  const current = getAmbience(campaign.id);
  const under = getCurrentLocation(campaign.id)?.ambience?.bed || toneBed(campaign);
  const { state, changed } = applyAuto(current, skyGuess(current.bed, weatherBedCue(weather), under));
  commit(campaign.id, state, changed);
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
  const current = getAmbience(campaign.id);
  const guess = combatGuess(current, {
    fighting,
    deadly,
    // A fight on the road in the rain is fought in the rain.
    ground: ground ? underSky(ground, skyBedNow(campaign)) : ground,
    placeMusic: fighting ? null : getCurrentLocation(campaign.id)?.ambience?.music || null,
  });
  const { state, changed } = applyAuto(current, guess);
  commit(campaign.id, state, changed);
}
