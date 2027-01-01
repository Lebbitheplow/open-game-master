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
import { ENGLISH_LIGHT_WORDS, madeUpLines, unsaidPlayerLines, writtenInEnglish } from "@/lib/dm/pc-speech-logic";
import { playerLinesSinceDm } from "@/lib/dm/player-lines";
import type { SpokenLine } from "@/lib/dm/speech";
import { questionsOf, type FaithContext, type MadeUp } from "@/lib/dm/story-faith-logic";
import { exchangeWords } from "@/lib/dm/story-moves";
import { stopWordsFor } from "@/lib/language/language";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// The calls a telling may stand beside as it is: bookkeeping and the question
// it ends on. Any other call has a result still to be told, and what that
// reply has not answered may yet be.
const BESIDE_A_WHOLE_TELLING: ReadonlySet<string> = new Set(["request_player_input", "complete_beat", "generate_image", "set_ambience", "record_event", "set_npc", "npc_state", "update_location", "write_campaign_note", "send_whisper"]);

export function tellsItWhole(calls: ReadonlyArray<{ name: string }>): boolean {
  return calls.every((call) => BESIDE_A_WHOLE_TELLING.has(call.name));
}

// The questions the last turns left open, from the note the GM reads.
export function openQuestions(campaignId: string): TurnLine[] {
  return openInNote(listActiveFacts(campaignId).find((entry) => entry.subject === normalizeSubject(PASSED_OVER))?.fact ?? "");
}

// `before`: what the turn told ahead of the passage being read. `whole`: no
// result is still to be told, so a post it passes over is passed over.
export function storyFaith(campaign: Campaign, sheets: readonly CharacterSheet[], turn: DmTurn, passage: { before: string; whole: boolean }): FaithContext {
  const heroes = new Map(sheets.filter((sheet) => !sheet.isCompanion && !aiPlaysSheet(campaign, sheet)).map((sheet) => [sheet.id, sheet.name]));
  const posts = exchangeWords(campaign.id, sheets, turn.createdAt).filter((entry) => heroes.has(entry.characterId));
  const open = openQuestions(campaign.id).flatMap((line) => {
    const hero = [...heroes].find(([, name]) => name === line.name);
    return hero ? [{ characterId: hero[0], name: line.name, text: line.content }] : [];
  });
  return {
    checks: checksJudged(campaign, turn.id, posts.map((post) => post.text), sheets),
    questions: questionsOf(posts, open, heroes, campaign.gameSettings.tableLanguage),
    before: passage.before,
    whole: passage.whole,
  };
}

// The lines a telling gives a hero that their player never wrote this
// exchange, and who wrote nothing at all (pc-speech-logic.ts has the rules).
export function unsaidHeroLines(campaign: Campaign, sheets: readonly CharacterSheet[], turn: DmTurn, spoken: readonly SpokenLine[]): { unsaid: SpokenLine[]; silent: (characterId: string) => boolean } {
  const began = Date.parse(turn.createdAt);
  const lines = playerLinesSinceDm(campaign.id).filter((line) => Date.parse(line.createdAt) <= began);
  const words = lines.map((line) => line.content);
  const language = campaign.gameSettings.tableLanguage;
  const stops = stopWordsFor(language);
  const wordsOf = (characterId: string) => lines.filter((line) => line.characterId === characterId).map((line) => line.content);
  // Words written in English at a table of another language share none with
  // the story told in that language: nothing is compared, nothing cut.
  const unsaid = writtenInEnglish(words, stops, stopWordsFor("english"))
    ? []
    : unsaidPlayerLines(
        spoken,
        // A companion is never a player's to voice, commanded or not: in solo
        // play the player commands it, and its answers were cut (r14 play).
        new Set(sheets.filter((sheet) => !sheet.isCompanion && !aiPlaysSheet(campaign, sheet)).map((sheet) => sheet.id)),
        words,
        language === "english" ? new Set([...stops, ...ENGLISH_LIGHT_WORDS]) : stops,
        // Held to its own character's player, not to the table
        // (pc-speech-logic.ts).
        wordsOf,
      );
  return { unsaid, silent: (characterId) => !wordsOf(characterId).length };
}

// Those of a reply that no cut can take out cleanly, by hero, for the
// correction that sends it back (story-faith-logic.ts faithFaults).
export function madeUpIn(campaign: Campaign, sheets: readonly CharacterSheet[], turn: DmTurn, text: string, spoken: readonly SpokenLine[]): MadeUp[] {
  const { unsaid, silent } = unsaidHeroLines(campaign, sheets, turn, spoken);
  const lines = madeUpLines(text, unsaid, silent);
  return [...new Set(lines.map((entry) => entry.speaker.name))].map((name) => ({ name, lines: lines.filter((entry) => entry.speaker.name === name).map((entry) => entry.line) }));
}
