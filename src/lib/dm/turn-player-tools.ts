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
import { killOnRecord } from "@/lib/dm/recap-record";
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
  // What is recorded here is read back as what happened: by the chapter's
  // summary, the act's ending and the plan of the next act.
  const killed = killOnRecord(campaign, summary);
  if (killed) {
    return { error: `The fight's record has it otherwise: ${killed}. Nothing was recorded. Send it again as it happened, for the one who did it.`, retry: true };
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

export const NOTHING_READ_YET =
  "The players have read nothing from you this turn; anything you only thought out is not on their screen.";
const WHOLE_PASSAGE = "what their actions led to, what they see and hear, what is said to them, up to this question.";

// A passage this short after a question sent with no prose is its closing
// line and not the passage: the ones that lost their scene ran 57 to 180
// characters, and the shortest whole one 420. A letter of Chinese, Japanese
// or Korean counts for more, since it says more.
const CLOSING_LINE_CHARS = 280;

export function closingLineOnly(narration: string): boolean {
  const text = narration.replace(/\s+/gu, " ").trim();
  const dense = text.replace(/[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu, "").length;
  return Boolean(text) && text.length + dense * 1.5 < CLOSING_LINE_CHARS;
}

// Whether a question went out this turn before anything was told, so the
// passage it ends is still owed. Read from the answer the call was given,
// which is kept with the turn: a turn that waited for a player's dice in
// between goes on with it.
export function askedBeforeTelling(conversation: ReadonlyArray<{ role: string; content?: unknown }>): boolean {
  return conversation.some((message) => message.role === "tool" && String(message.content ?? "").includes(NOTHING_READ_YET));
}

// Sent once when that happens, with the closing line held back.
export const CLOSING_LINE_NOTE =
  " Your last reply gave the players only the end of the passage, and it was taken back: they have not read what comes before it. Write the whole passage from its beginning, the end included. If that reply truly was all there is to tell, write it again as it was.";

// What request_player_input reports back. Only a spotlight hands the floor
// over and shows its prompt; in a fight the initiative order keeps the
// floor, and a call naming no player's character hands it to nobody. In
// both of those the question reaches the table only if the narration asks it.
//
// A call that came with no prose is answered with what the table has read:
// nothing. An agent program thinks its passage out where nobody sees it, asks
// the question it ends on, and, told only to "narrate the moment", wrote the
// closing line alone: the scene the question belongs to never reached the
// players (three times in one evening's play). "after" is a question sent
// beside calls whose results the passage waits for.
// `named`: who the call asked for, so that whoever was not asked is said.
export function playerInputResult(
  spotlightSet: boolean,
  inFight: boolean,
  narrateNow: boolean | "after",
  named: SpotlightNamed | null = null,
  // The question went back with the passage beside it, which a check held.
  takenBack = false,
): { ok: boolean; note: string } {
  const stop = !narrateNow
    ? ""
    : narrateNow === "after"
      ? ` ${NOTHING_READ_YET} Once your other calls are answered, write the whole passage: ${WHOLE_PASSAGE}`
      : ` ${NOTHING_READ_YET} Write the whole passage now: ${WHOLE_PASSAGE} Then stop.`;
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
  // Told that nobody was named where four were, a model dropped its question
  // and the turn ended asking nothing (full epic run 2027-01-01, A7).
  if (takenBack && named?.sheets.length) {
    return {
      ok: false,
      note: `Nobody has read this question: it went back with the passage beside it, which is to be put right first. ${named.sheets.map((sheet) => sheet.name).join(" and ")} ${named.sheets.length > 1 ? "were" : "was"} named rightly. Ask it again beside the corrected passage.${stop}`,
    };
  }
  return {
    ok: false,
    note: `${left ? left.trim() : "No player's character was named (AI companions never take the floor)."} Nobody sees this prompt: put the question in your narration.${stop}`,
  };
}
