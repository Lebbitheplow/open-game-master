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
  if (!parsed) {
    return { error: "Name at least one living player character to give the floor to.", retry: true };
  }
  // Under "All active" each hero named answers for itself (issue 1185).
  const floor = spotlightOn(parsed.sheets, parsed.prompt, campaign.gameSettings.multiCharacter === "all_active");
  setFloor(campaign.id, floor);
  publishPersisted(campaign.id, "floor_changed", { floor });
  return { ok: true, waitingOn: floor.characterIds?.length ?? floor.userIds.length };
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

export function parseSpotlightSheets(
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): { sheets: CharacterSheet[]; prompt: string } | null {
  try {
    const parsed = JSON.parse(rawArguments || "{}") as {
      characterIds?: unknown;
      prompt?: unknown;
    };
    const ids = Array.isArray(parsed.characterIds) ? parsed.characterIds.map(String) : [];
    const named = ids
      .map((requested) => resolveSheetRef(requested, sheets, sheetsById))
      // A spotlight on an AI companion would hand the floor to a user
      // nobody controls and freeze the table; only humans get it. Nor
      // does a hero who fell (issue 655): the dead answer nothing, and
      // the floor would wait on a player whose hero cannot act.
      .filter((sheet): sheet is CharacterSheet => sheet !== null && !sheet.isCompanion && !heroFell(sheet));
    return named.length ? { sheets: named, prompt: String(parsed.prompt ?? "") } : null;
  } catch {
    return null;
  }
}

// What request_player_input reports back. Only a spotlight hands the floor
// over and shows its prompt; in a fight the initiative order keeps the
// floor, and a call naming no player's character hands it to nobody. In
// both of those the question reaches the table only if the narration asks it.
export function playerInputResult(
  spotlightSet: boolean,
  inFight: boolean,
  narrateNow: boolean,
): { ok: boolean; note: string } {
  const stop = narrateNow ? " Narrate the moment and stop." : "";
  if (spotlightSet) {
    return { ok: true, note: narrateNow ? "The floor is theirs. Narrate the moment and stop." : "Floor updated." };
  }
  if (inFight) {
    return {
      ok: true,
      note: `The initiative order keeps the floor and nobody sees this prompt: put the question in your narration.${stop}`,
    };
  }
  return {
    ok: false,
    note: `No player's character was named (AI companions never take the floor), so nobody sees this prompt: put the question in your narration.${stop}`,
  };
}
