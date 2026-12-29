// request_player_input and record_event.
import { allocateSeq, setFloor, type Campaign } from "@/lib/db/campaigns";
import { spotlightOn } from "@/lib/dm/spotlight-logic";
import { publishPersisted } from "@/lib/events";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { resolveSheetRef, unknownSheetRef } from "@/lib/dm/rolls";
import { badArguments, type ToolResult } from "@/lib/dm/tool-errors";
import {
  hasRecentIdenticalEvent,
  insertCharacterEvent,
  CHARACTER_EVENT_KINDS,
} from "@/lib/db/character-events";
import { fightOwnsFloor } from "@/lib/dm/encounter-tools";
import { heroFell } from "@/lib/characters/fallen-logic";

// request_player_input: hands the floor to named players and waits for them.
// Exported for the adjudication façade, which is why the parsing lives in
// parseSpotlightSheets rather than inline in the turn loop: the AI sets this
// spotlight from a tool call and a person sets the same one from the console,
// and they must land on the identical floor state.
export function handleRequestPlayerInput(
  campaign: Campaign,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolResult {
  // Initiative owns the floor while a fight runs, exactly as the floor route
  // refuses there. Handing it to someone out of turn would break the order.
  if (fightOwnsFloor(campaign.id)) {
    return { error: "The initiative order has the floor while the fight runs.", retry: true };
  }
  const parsed = parseSpotlightSheets(rawArguments, sheets, sheetsById);
  if (!parsed?.sheets.length) {
    return { error: `Name at least one living player character to give the floor to.${parsed?.left ? ` ${parsed.left}` : ""}`, retry: true };
  }
  // Under "All active" each hero named answers for itself (issue 1185).
  const floor = spotlightOn(parsed.sheets, parsed.prompt, campaign.gameSettings.multiCharacter === "all_active");
  setFloor(campaign.id, floor);
  publishPersisted(campaign.id, "floor_changed", { floor });
  return { ok: true, waitingOn: floor.characterIds?.length ?? floor.userIds.length, ...(parsed.left ? { note: parsed.left } : {}) };
}

// record_event: a lasting milestone on the character's permanent record
// (feeds the profile "story so far" and future GAME STATE blocks).
// Exported for the adjudication façade (src/lib/dm/invoke.ts): a human DM
// records the same milestones through the same path the model uses.
export function handleRecordEvent(
  campaign: Campaign,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolResult {
  let args: { characterId?: unknown; kind?: unknown; summary?: unknown };
  try {
    args = JSON.parse(rawArguments || "{}");
  } catch (error) {
    return badArguments("Invalid arguments.", error, rawArguments);
  }
  const ref = typeof args.characterId === "string" ? args.characterId : undefined;
  const sheet = resolveSheetRef(ref, sheets, sheetsById);
  if (!sheet) {
    return unknownSheetRef("characterId", ref, sheets);
  }
  // A kind off the list is "story", never an error: a milestone is always
  // worth recording under some kind. Its words are not read for one.
  const kind = CHARACTER_EVENT_KINDS.find((entry) => entry === args.kind) ?? "story";
  const summary = String(args.summary ?? "").trim().slice(0, 300);
  if (!summary) {
    return { error: "record_event needs a one-sentence summary.", retry: true };
  }
  if (hasRecentIdenticalEvent(sheet.id, summary)) {
    return { ok: true, note: "Already recorded." };
  }
  const event = insertCharacterEvent({
    libraryCharacterId: sheet.libraryCharacterId,
    campaignCharacterId: sheet.id,
    campaignId: campaign.id,
    seq: allocateSeq(campaign.id),
    kind,
    summary,
  });
  publishPersisted(campaign.id, "character_event", { event, characterName: sheet.name });
  return { ok: true };
}

// Who a request_player_input names: those who can take the floor, and what
// is said of the rest. A name it could not read, an AI companion and a hero
// who fell were dropped with "Floor updated.", so the storyteller believed it
// had asked two players and one of them was never waited on (arc run
// 2026-12-28, #3).
export type SpotlightNamed = { sheets: CharacterSheet[]; prompt: string; left: string };

export function parseSpotlightSheets(
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): SpotlightNamed | null {
  let parsed: { characterIds?: unknown; prompt?: unknown };
  try {
    parsed = JSON.parse(rawArguments || "{}") as typeof parsed;
  } catch {
    return null;
  }
  const refs = (Array.isArray(parsed?.characterIds) ? parsed.characterIds : typeof parsed?.characterIds === "string" ? [parsed.characterIds] : []).map(String);
  const named: CharacterSheet[] = [];
  const left: string[] = [];
  for (const ref of refs) {
    const sheet = resolveSheetRef(ref, sheets, sheetsById);
    if (!sheet) {
      left.push(`"${ref}" names nobody at this table: use one of ${sheets.filter((entry) => !entry.isCompanion && !heroFell(entry)).map((entry) => `${entry.name} (${entry.id})`).join(", ")}`);
    } else if (sheet.isCompanion) {
      // A spotlight on an AI companion would hand the floor to a user nobody
      // controls and freeze the table; only humans get it.
      left.push(`${sheet.name} is an AI companion, whom you play: they never take the floor`);
    } else if (heroFell(sheet)) {
      // The dead answer nothing (issue 655), and the floor would wait on a
      // player whose hero cannot act.
      left.push(`${sheet.name} has fallen and cannot answer`);
    } else if (!named.includes(sheet)) {
      named.push(sheet);
    }
  }
  return { sheets: named, prompt: String(parsed?.prompt ?? ""), left: left.length ? `Not asked: ${left.join("; ")}.` : "" };
}

// What request_player_input reports back. Only a spotlight hands the floor
// over and shows its prompt; in a fight the initiative order keeps the
// floor, and a call naming no player's character hands it to nobody. In
// both of those the question reaches the table only if the narration asks it.
// `named`: who the call asked for, so that whoever was not asked is said.
export function playerInputResult(
  spotlightSet: boolean,
  inFight: boolean,
  narrateNow: boolean,
  named: SpotlightNamed | null = null,
): { ok: boolean; note: string } {
  const stop = narrateNow ? " Narrate the moment and stop." : "";
  const left = named?.left ? ` ${named.left}` : "";
  if (spotlightSet && (!named || named.sheets.length)) {
    const asked = named ? `The floor is theirs: ${named.sheets.map((sheet) => sheet.name).join(" and ")}.` : "The floor is theirs.";
    return { ok: true, note: `${asked}${left}${stop}` };
  }
  if (inFight) {
    return {
      ok: true,
      note: `The initiative order keeps the floor and nobody sees this prompt: put the question in your narration.${stop}`,
    };
  }
  return {
    ok: false,
    note: `${left ? left.trim() : "No player's character was named (AI companions never take the floor)."} Nobody sees this prompt: put the question in your narration.${stop}`,
  };
}
