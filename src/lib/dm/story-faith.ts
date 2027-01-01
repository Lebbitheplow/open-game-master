// What a turn's telling is held to, gathered from the table's own record
// (story-faith-logic.ts has the rules and why): the checks that fell, what
// each hero's player wrote, and the questions still waiting for an answer.
// Read from the database alone, never by a model.
import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { listActiveFacts } from "@/lib/db/facts";
import { aiPlaysSheet } from "@/lib/dm/companion-command";
import { checksJudged } from "@/lib/dm/check-memory";
import { normalizeSubject } from "@/lib/dm/fact-logic";
import { PASSED_OVER } from "@/lib/dm/left-out";
import { openInNote, type TurnLine } from "@/lib/dm/left-out-logic";
import type { FaithContext } from "@/lib/dm/story-faith-logic";
import { exchangeWords } from "@/lib/dm/story-moves";
import { turnCalls } from "@/lib/dm/turn-context";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// The calls a telling may stand beside as it is: bookkeeping and the question
// it ends on. Any other call has a result still to be told, and what that
// reply has not answered may yet be.
const BESIDE_A_WHOLE_TELLING: ReadonlySet<string> = new Set(["request_player_input", "complete_beat", "generate_image", "set_ambience", "record_event", "set_npc", "npc_state", "update_location", "write_campaign_note", "send_whisper"]);

export function tellsItWhole(calls: ReadonlyArray<{ name: string }>): boolean {
  return calls.every((call) => BESIDE_A_WHOLE_TELLING.has(call.name));
}

// The calls that put a price on something.
const PRICE_TOOLS: ReadonlySet<string> = new Set(["apply_hazard", "apply_damage", "pass_time", "remove_item", "set_condition", "modify_gold", "start_encounter", "hazard_damage"]);
// The words of a call that say what a hero did.
const DID = ["reason", "spell", "item", "resource", "weapon", "tool"] as const;

// The questions the last turns left open, from the note the GM reads.
export function openQuestions(campaignId: string): TurnLine[] {
  return openInNote(listActiveFacts(campaignId).find((entry) => entry.subject === normalizeSubject(PASSED_OVER))?.fact ?? "");
}

// `before`: what the turn told ahead of the passage being read. `whole`: no
// result is still to be told, so a post it passes over is passed over.
export function storyFaith(campaign: Campaign, sheets: readonly CharacterSheet[], turn: DmTurn, passage: { before: string; whole: boolean }): FaithContext {
  const heroes = new Map(sheets.filter((sheet) => !sheet.isCompanion && !aiPlaysSheet(campaign, sheet)).map((sheet) => [sheet.id, sheet.name]));
  const posts = exchangeWords(campaign.id, sheets, turn.createdAt).filter((entry) => heroes.has(entry.characterId));
  const calls = turnCalls(turn.conversation, []).filter((made) => made.result !== null && typeof made.result.error !== "string");
  const ruled = new Map<string, string[]>();
  for (const made of calls) {
    const who = [made.args.characterId, made.args.casterId].find((id): id is string => typeof id === "string" && heroes.has(id));
    if (who) {
      ruled.set(who, [...(ruled.get(who) ?? []), ...DID.flatMap((key) => (typeof made.args[key] === "string" ? [made.args[key] as string] : []))]);
    }
  }
  const open = openQuestions(campaign.id).flatMap((line) => {
    const hero = [...heroes].find(([, name]) => name === line.name);
    return hero ? [{ characterId: hero[0], name: line.name, text: line.content }] : [];
  });
  return {
    checks: checksJudged(campaign, turn.id, posts.map((post) => post.text), sheets),
    posts,
    heroes,
    open,
    ruled,
    priced: calls.some((made) => PRICE_TOOLS.has(made.name)),
    language: campaign.gameSettings.tableLanguage,
    before: passage.before,
    whole: passage.whole,
  };
}
