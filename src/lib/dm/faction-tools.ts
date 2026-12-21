import { z } from "zod";
import type { Campaign } from "@/lib/db/campaigns";
import { findFactionByName, getFaction, listFactions, updateFaction } from "@/lib/db/factions";
import { insertFact } from "@/lib/db/facts";
import { getParty } from "@/lib/db/party";
import { listSheets } from "@/lib/db/sheets";
import { publishEphemeral } from "@/lib/events";
import { clampReputation, reputationWord, type Faction } from "@/lib/dm/faction-logic";
import { setStanding, worshippersOf } from "@/lib/dm/faction-ranks";
import { standingWith } from "@/lib/dm/faction-standing";
import { resolveSheetRef, unknownSheetRef } from "@/lib/dm/rolls";
import { badArguments, type ToolResult } from "@/lib/dm/tool-errors";
import { fittedText, fittedLine } from "@/lib/dm/fitted-text";

// The faction tools (docs/vtt-parity-implementation-plan.md section 6):
// standing moves through adjust_reputation and nothing else; faction_note
// records a thing the world learned about a faction as a fact.

type ToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export const FACTION_TOOL_NAMES = ["adjust_reputation", "faction_note"] as const;

export const factionTools: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "adjust_reputation",
      description:
        "Move the party's standing with a faction by a step or two after something they did in front of that faction's people: kept a bargain, robbed a caravan, saved a member. The server clamps it to the minus five to five ladder. Call it before narrating the faction's reaction.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          faction: { type: "string", description: "The faction's name or id from GAME STATE." },
          delta: { type: "integer", minimum: -2, maximum: 2, description: "Plus for regard, minus for grievance." },
          reason: { type: "string", description: "One line on what earned it." },
        },
        required: ["faction", "delta", "reason"],
      },
    },
  },
  {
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
  },
];

// The tools as a table is offered them. A table with a god gets one more
// field on adjust_reputation: a god's favour is each worshipper's own, so the
// call may name whose. A table without one pays nothing for it.
export function factionToolsFor(campaignId: string): ToolDef[] {
  if (!listFactions(campaignId).some((faction) => faction.kind === "deity")) {
    return factionTools;
  }
  return factionTools.map((tool) => {
    if (tool.function.name !== "adjust_reputation") return tool;
    const parameters = tool.function.parameters as { properties: Record<string, unknown> };
    return {
      ...tool,
      function: {
        ...tool.function,
        parameters: {
          ...tool.function.parameters,
          properties: { ...parameters.properties, character: { type: "string", description: "A god (deity) only: whose favour, by characterId. Unset moves every worshipper's." } },
        },
      },
    };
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

function recordMove(campaign: Campaign, faction: Faction, delta: number, reason: string, whose: string) {
  if (!reason) {
    return;
  }
  insertFact({
    campaignId: campaign.id,
    category: "world",
    subject: faction.name,
    fact: `${whose} with ${faction.name} ${delta > 0 ? "rose" : "fell"}: ${reason}`,
    knownBy: "party",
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
    recordMove(campaign, faction, delta, reason, `${sheet.name}'s favour`);
    return { character: sheet.name, before, after: moved.after, standing: reputationWord(moved.after), ...(moved.notes.length ? { ranks: moved.notes } : {}) };
  });
  return { ok: true, faction: faction.name, favour: moves };
}

const noteSchema = z.object({
  faction: z.string().trim().min(1),
  note: fittedLine(300),
  secret: z.boolean().optional(),
});

export function handleFactionNote(campaign: Campaign, rawArguments: string): ToolResult {
  let args: z.infer<typeof noteSchema>;
  try {
    args = noteSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: faction_note needs faction and note.", error, rawArguments);
  }
  const faction = resolveFaction(campaign.id, args.faction);
  if (!faction) {
    return { error: `No faction called "${args.faction}". Known: ${listFactions(campaign.id).map((entry) => entry.name).join(", ") || "none"}.`, retry: true };
  }
  insertFact({
    campaignId: campaign.id,
    category: "world",
    subject: faction.name,
    fact: args.note,
    knownBy: args.secret ? "dm" : "party",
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
  insertFact({ campaignId, category: "world", subject: faction.name, fact, knownBy: "dm", source: "simulation" });
}
