import { z } from "zod";
import type { Campaign } from "@/lib/db/campaigns";
import { findFactionByName, getFaction, listFactions, updateFaction } from "@/lib/db/factions";
import { insertFact } from "@/lib/db/facts";
import { getLocationByName, listLocations } from "@/lib/db/locations";
import { getParty } from "@/lib/db/party";
import { listPlaceRecords } from "@/lib/db/place-states";
import { listSheets } from "@/lib/db/sheets";
import { publishEphemeral } from "@/lib/events";
import type { FactKnownBy } from "@/lib/dm/fact-logic";
import { clampReputation, reputationWord, type Faction } from "@/lib/dm/faction-logic";
import { setStanding, worshippersOf } from "@/lib/dm/faction-ranks";
import { standingWith } from "@/lib/dm/faction-standing";
import { resolveSheetRef, unknownSheetRef } from "@/lib/dm/rolls";
import { badArguments, type ToolResult } from "@/lib/dm/tool-errors";
import { fittedText, fittedLine } from "@/lib/dm/fitted-text";
import { textKey } from "@/lib/language/text-logic";
import { changePlace, type PlaceCauseRequest } from "@/lib/world/place-changes";
import { PLACE_STATES, placeStateWords, readPlaceStateKind, type PlaceStateKind } from "@/lib/world/place-state-logic";

// The faction tools (docs/vtt-parity-implementation-plan.md section 6):
// standing moves through adjust_reputation and nothing else; faction_note
// records a thing the world learned about a faction as a fact.

type ToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export const FACTION_TOOL_NAMES = ["adjust_reputation", "faction_note"] as const;

// What the storyteller may call a place's return to peace.
const PLACE_NORMAL = "normal";

export const factionTools: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "adjust_reputation",
      description:
        "Move the party's standing with a faction a step or two for what its people saw or heard them do. The server clamps it to -5..5. Call it before narrating their reaction.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          faction: { type: "string", description: "The faction's name or id from GAME STATE." },
          delta: { type: "integer", minimum: -2, maximum: 2, description: "Plus for regard, minus for grievance." },
          reason: { type: "string", description: "One line on what earned it." },
          character: { type: "string", description: "A god's worshipper (characterId)." },
        },
        required: ["faction", "delta", "reason"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "faction_note",
      description: "Record a fact about a faction, or a place's new state (place, state, by).",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          faction: { type: "string", description: "Its name; for a place, its holder or attacker." },
          note: { type: "string", description: "The fact or why." },
          secret: { type: "boolean", description: "GM-only." },
          place: { type: "string" },
          state: { type: "string", enum: [...PLACE_STATES, PLACE_NORMAL] },
          by: { type: "string", enum: ["party", "world"] },
        },
        required: ["note"],
      },
    },
  },
];

// faction_note as a table where no place's state can matter is offered it:
// the note alone, as it was. Where one can, the tool above carries place,
// state and by as well: what has become of a place and who did it
// (src/lib/world/place-changes.ts). A new tool would have cost the 48K window
// more than it had (scripts/test-enforce-sweep-modelio-schema.mjs), and a
// place a faction holds was this tool's own example of a note. The standing
// tool's two sentences the factions block already says on every such table
// (faction-logic.ts FACTION_RULE: the ladder's ends, and to call it before
// narrating) are left off there to pay for the fields.
const PLAIN_NOTE: ToolDef = {
  type: "function",
  function: {
    name: "faction_note",
    description: "Record something established about a faction (a move they made, a place they hold) as a world fact the table keeps.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        faction: { type: "string", description: "The faction's name or id from GAME STATE." },
        note: { type: "string", description: "The fact, in one line." },
        secret: { type: "boolean", description: "True when only the GM should know it yet." },
      },
      required: ["faction", "note"],
    },
  },
};

// A place's state can matter where there is a faction to hold, besiege or
// blame, or where a place has already changed (a world arc's rung, the GM).
export function placesCanChange(campaignId: string): boolean {
  return listFactions(campaignId).length > 0 || listPlaceRecords(campaignId).length > 0;
}

// The tools as a table is offered them. A god's favour is each worshipper's
// own, so on a table with a god adjust_reputation may name whose; a table
// without one is not offered the field and pays nothing for it. A table
// where a place's state can matter is offered the place fields of
// faction_note; any other keeps the plain note. A list that is held steady
// (turn.ts steadyTurnTools) has room for every field and is offered them from
// the first scene: the world named its first faction mid-fight, both tools
// changed shape at the prompt's start, and a local narrator read 65K tokens
// again, 148 seconds on a BC-250 (2026-12-22).
export function factionToolsFor(campaignId: string, steady = false): ToolDef[] {
  if (steady) {
    return factionTools;
  }
  const god = listFactions(campaignId).some((faction) => faction.kind === "deity");
  const places = placesCanChange(campaignId);
  return factionTools.map((tool) => {
    if (tool.function.name === "faction_note") return places ? tool : PLAIN_NOTE;
    const parameters = tool.function.parameters as { properties: Record<string, unknown> };
    const offered = god ? parameters.properties : Object.fromEntries(Object.entries(parameters.properties).filter(([key]) => key !== "character"));
    const properties = places ? { ...offered, faction: { type: "string", description: "Its name or id from GAME STATE." } } : offered;
    const description = places ? tool.function.description.replace(" The server clamps it to -5..5. Call it before narrating their reaction.", "") : tool.function.description;
    return { ...tool, function: { ...tool.function, description, parameters: { ...tool.function.parameters, properties } } };
  });
}

function resolveFaction(campaignId: string, ref: string) {
  const byId = getFaction(ref);
  if (byId && byId.campaignId === campaignId) {
    return byId;
  }
  return findFactionByName(campaignId, ref);
}

const adjustSchema = z.object({
  faction: z.string().trim().min(1),
  delta: z.coerce.number().int().min(-2).max(2),
  reason: fittedText(200).default(""),
  character: z.string().trim().max(80).optional(),
});

export function handleAdjustReputation(campaign: Campaign, rawArguments: string): ToolResult {
  let args: z.infer<typeof adjustSchema>;
  try {
    args = adjustSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: adjust_reputation needs faction, delta and reason.", error, rawArguments);
  }
  const faction = resolveFaction(campaign.id, args.faction);
  if (!faction) {
    return { error: `No faction called "${args.faction}". Known: ${listFactions(campaign.id).map((entry) => entry.name).join(", ") || "none"}.`, retry: true };
  }
  // A step of 0 moved nothing and was recorded as standing that "fell".
  if (args.delta === 0) {
    return { error: "delta is 0, which moves nothing: give +1 or +2 for regard, -1 or -2 for a grievance, or leave the standing alone.", retry: true };
  }
  if (faction.kind === "deity") {
    return adjustFavour(campaign, faction, args.delta, args.reason, args.character);
  }
  const before = getParty(campaign.id).reputation[faction.id] ?? 0;
  const moved = setStanding(campaign, faction, clampReputation(before + args.delta));
  recordMove(campaign, faction, args.delta, args.reason, "The party's standing");
  return {
    ok: true,
    faction: faction.name,
    before,
    after: moved.after,
    standing: reputationWord(moved.after),
    ...(moved.notes.length ? { ranks: moved.notes } : {}),
  };
}

function recordMove(campaign: Campaign, faction: Faction, delta: number, reason: string, whose: string, knownBy: FactKnownBy = "party") {
  if (!reason) {
    return;
  }
  insertFact({
    campaignId: campaign.id,
    category: "world",
    subject: faction.name,
    fact: `${whose} with ${faction.name} ${delta > 0 ? "rose" : "fell"}: ${reason}`,
    // Standing with one the party has not heard of is the GM's to know.
    knownBy: faction.hidden ? "dm" : knownBy,
    source: "manual",
  });
  publishEphemeral(campaign.id, "facts_updated", {});
}

// A god's favour moves for one worshipper, or for every worshipper when the
// call names none: what the party did together, its gods all saw.
function adjustFavour(campaign: Campaign, faction: Faction, delta: number, reason: string, character: string | undefined): ToolResult {
  const sheets = listSheets(campaign.id).filter((sheet) => !sheet.isCompanion);
  const named = character ? resolveSheetRef(character, sheets, new Map(sheets.map((sheet) => [sheet.id, sheet]))) : null;
  if (character && !named) {
    return unknownSheetRef("character", character, sheets);
  }
  const targets = named ? [named] : worshippersOf(campaign.id, faction.id);
  if (!targets.length) {
    return {
      error: `${faction.name} is a god, and its favour is each worshipper's own. Nobody names ${faction.name} as their patron yet: send character with the characterId of whoever earned it.`,
      retry: true,
    };
  }
  const moves = targets.map((sheet) => {
    const before = standingWith(campaign.id, faction, sheet.id);
    const moved = setStanding(campaign, faction, before + delta, sheet.id);
    recordMove(campaign, faction, delta, reason, `${sheet.name}'s favour`, [sheet.id]);
    return { character: sheet.name, before, after: moved.after, standing: reputationWord(moved.after), ...(moved.notes.length ? { ranks: moved.notes } : {}) };
  });
  return { ok: true, faction: faction.name, favour: moves };
}

const noteSchema = z.object({
  faction: z.string().trim().max(80).optional(),
  note: fittedLine(300),
  secret: z.boolean().optional(),
  place: z.string().trim().max(120).optional(),
  state: z.string().trim().max(40).optional(),
  by: z.string().trim().max(80).optional(),
  // The console's pick of one character who did it alone. The model is not
  // offered the field (a characterId in `by` is read the same way): it would
  // cost the 48K window what `by` already says.
  character: z.string().trim().max(80).optional(),
});

const unknownFaction = (campaignId: string, name: string): ToolResult => ({
  error: `No faction called "${name}". Known: ${listFactions(campaignId).map((entry) => entry.name).join(", ") || "none"}.`,
  retry: true,
});

// The state a call names: one of the six, "normal" for peace, or the plain
// words a model reaches for ("captured", "burned", "at peace").
function readState(raw: string): PlaceStateKind | null | undefined {
  if (["normal", "peace", "at peace", "peaceful", "free", "freed", "liberated", "restored"].includes(textKey(raw))) return null;
  return readPlaceStateKind(raw) ?? undefined;
}

// What has become of a place, said by the storyteller (or the GM from the
// console's form): the same path the GM's place menu, an arc's rung and a
// filled clock take, so the history, the news, the map and the party's
// standing follow alike. Every name is looked up whole, and the server
// decides whether the party has heard.
function handlePlaceState(campaign: Campaign, args: z.infer<typeof noteSchema>): ToolResult {
  const places = listLocations(campaign.id);
  const location = args.place ? getLocationByName(campaign.id, args.place) : null;
  if (!location) {
    const known = places.slice(0, 12).map((place) => place.name).join(", ") || "none yet";
    return { error: args.place ? `No place called "${args.place}". Known: ${known}.` : `state needs place, the name of the place it has come over. Known: ${known}.`, retry: true };
  }
  const kind = readState(args.state ?? "");
  if (kind === undefined) {
    return { error: `state must be one of ${[...PLACE_STATES, PLACE_NORMAL].join(", ")}.`, retry: true };
  }
  const faction = args.faction ? resolveFaction(campaign.id, args.faction) : null;
  if (args.faction && !faction) {
    return unknownFaction(campaign.id, args.faction);
  }
  const sheets = listSheets(campaign.id).filter((sheet) => !sheet.isCompanion);
  const by = textKey(args.by ?? "");
  const named = by === "party" || by === "the party" || by === "world" || by === "the world";
  // One character alone: the console's pick, or a characterId sent as `by`.
  const ref = args.character || (named ? "" : args.by ?? "");
  const doer = ref ? resolveSheetRef(ref, sheets, new Map(sheets.map((sheet) => [sheet.id, sheet]))) : null;
  if (ref && !doer) {
    return { error: `by must be party, world, or the characterId of whoever did it: ${sheets.map((sheet) => `${sheet.name} (${sheet.id})`).join(", ") || "nobody yet"}. A faction's doing goes in faction.`, retry: true };
  }
  let cause: PlaceCauseRequest | undefined;
  if (doer) cause = { kind: "characters", ids: [doer.id] };
  else if (by === "party" || by === "the party") cause = { kind: "party" };
  else if (by && !faction) cause = { kind: "world" };
  const changed = changePlace(campaign.id, { locationId: location.id, kind, faction: faction?.id ?? "", why: args.note, by: "gm", ...(cause ? { cause } : {}) });
  if ("error" in changed) {
    return { error: changed.error, retry: true };
  }
  const state = changed.record.state;
  const now = state ? placeStateWords(state) : "at peace";
  if (!changed.changed) {
    return { ok: true, place: location.name, state: now, unchanged: true, note: `${location.name} was already ${now}: nothing was written.` };
  }
  return {
    ok: true,
    place: location.name,
    state: now,
    partyKnows: state ? state.heard : Boolean(changed.news && changed.news.knownBy === "party"),
    ...(changed.standing.length ? { standing: changed.standing } : {}),
  };
}

export function handleFactionNote(campaign: Campaign, rawArguments: string): ToolResult {
  let args: z.infer<typeof noteSchema>;
  try {
    args = noteSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: faction_note needs note, with faction for a fact or place and state for a place.", error, rawArguments);
  }
  if (args.place || args.state) {
    return handlePlaceState(campaign, args);
  }
  if (!args.faction) {
    return { error: "faction_note needs faction (whom the fact is about), or place and state for what has become of a place.", retry: true };
  }
  const faction = resolveFaction(campaign.id, args.faction);
  if (!faction) {
    return unknownFaction(campaign.id, args.faction);
  }
  insertFact({
    campaignId: campaign.id,
    category: "world",
    subject: faction.name,
    fact: args.note,
    // A note does not name to the party a faction the author kept from them:
    // that is for the story to do, or for whoever steers it.
    knownBy: args.secret || faction.hidden ? "dm" : "party",
    source: "manual",
  });
  publishEphemeral(campaign.id, "facts_updated", {});
  return { ok: true, faction: faction.name, recorded: args.note };
}

// The chapter tick and the arc hook both land here: power moves, the
// world remembers why.
export function shiftFactionPower(campaignId: string, factionId: string, power: number, fact: string): void {
  const faction = getFaction(factionId);
  if (!faction || faction.campaignId !== campaignId) {
    return;
  }
  updateFaction(factionId, { power });
  // A faction's rise or fall is news the party may hear (src/lib/world/news-logic.ts).
  insertFact({ campaignId, category: "world", subject: faction.name, fact, knownBy: "dm", source: "simulation", news: true });
}
