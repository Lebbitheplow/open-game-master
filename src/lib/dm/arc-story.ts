import { getCampaignById, latestSeq } from "@/lib/db/campaigns";
import { listChapters } from "@/lib/db/chapters";
import { slainFoeNames } from "@/lib/db/encounters";
import { listMessagesInSeqRange } from "@/lib/db/messages";
import { listNpcs } from "@/lib/db/npcs";
import { listSheets } from "@/lib/db/sheets";
import { renderStorySoFar, STORY_SO_FAR_RULE, type StorySoFar } from "@/lib/dm/arc-story-logic";
import { callingWords, raceWords } from "@/lib/sheet-words";

// The story so far, read from the records for a planner (the rules and the
// render are arc-story-logic.ts): the sheets, the people the GM registered
// as the story met them, the fights, the chapters and the open chapter's
// last lines. Read at planning time, never stored, so it cannot go stale.

const OPEN_SCENE_MESSAGES = 6;

export function storySoFar(campaignId: string): StorySoFar {
  const chapters = listChapters(campaignId);
  const open = chapters.find((chapter) => chapter.status === "open");
  let fallen: string[] = [];
  try {
    fallen = slainFoeNames(campaignId, "");
  } catch {
    fallen = [];
  }
  const openScene = open
    ? listMessagesInSeqRange(campaignId, open.seqStart, latestSeq(campaignId))
        .filter((message) => message.authorType === "dm")
        .slice(-OPEN_SCENE_MESSAGES)
        .map((message) => message.content.trim())
        .filter(Boolean)
        .join("\n\n")
    : "";
  return {
    heroes: listSheets(campaignId).map((sheet) => ({
      name: sheet.name,
      gender: sheet.gender ?? "",
      build: `level ${sheet.level} ${raceWords(sheet)} ${callingWords(sheet)}`.replace(/\s+/g, " ").trim(),
      backstory: sheet.backstory ?? "",
      companion: Boolean(sheet.isCompanion),
    })),
    // The Cast as play left it, the ones touched last first. Someone put
    // away (archived) is still someone the table met.
    people: listNpcs(campaignId)
      .filter((npc) => !npc.companionSheetId)
      .sort((a, b) => Number(a.archived) - Number(b.archived) || (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
      .map((npc) => ({
        name: npc.name,
        aliases: npc.aliases,
        gender: npc.gender,
        note: npc.trait,
        attitude: npc.attitude,
        location: npc.location,
        dead: npc.state.condition === "dead",
        withParty: npc.state.withParty,
        captive: npc.state.custody === "captive",
      })),
    fallen,
    chapters: chapters
      .filter((chapter) => chapter.status === "closed")
      .map((chapter) => ({ index: chapter.index, title: chapter.title, summary: chapter.summary, highlight: chapter.highlights[0] ?? "" })),
    openScene,
  };
}

// The block a planner is given, with what to do with it, or "" before
// anything has been played.
export function storySoFarBlock(campaignId: string, story: StorySoFar = storySoFar(campaignId)): string {
  const block = renderStorySoFar(story, getCampaignById(campaignId)?.storyArc ?? null);
  return block ? `${block}\n\n${STORY_SO_FAR_RULE}` : "";
}
