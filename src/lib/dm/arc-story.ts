import { getCampaignById, latestSeq } from "@/lib/db/campaigns";
import { listChapters } from "@/lib/db/chapters";
import { slainFoeNames } from "@/lib/db/encounters";
import { listMessagesInSeqRange } from "@/lib/db/messages";
import { listNpcs, sameTitledNpc, type Npc } from "@/lib/db/npcs";
import { listQuests } from "@/lib/db/quests";
import { listSheets } from "@/lib/db/sheets";
import { namedInPlay, renderStorySoFar, STORY_SO_FAR_RULE, type StorySoFar } from "@/lib/dm/arc-story-logic";
import { kinOfHeroes } from "@/lib/dm/hero-facts";
import { heroTold } from "@/lib/dm/hero-facts-logic";
import { kinLine } from "@/lib/dm/hero-kin-logic";
import { callingWords, raceWords } from "@/lib/sheet-words";

// The story so far, read from the records for a planner (the rules and the
// render are arc-story-logic.ts): the sheets, the people the GM registered
// as the story met them, the fights, the chapters and the open chapter's
// last lines. Read at planning time, never stored, so it cannot go stale.

const OPEN_SCENE_MESSAGES = 6;

// The tracked rows that are one person: one name is the other with a title
// beside it, by the record's own words (npcs.ts sameTitledNpc). A table that
// held "Corl" and "Ferryman Corl" as two rows before the server learned to
// link them still holds both, and a planner told of two ferrymen writes two.
// Each group is told under its oldest row's name, as the export tells it,
// with the other names as what they are also called; the newest row leads.
function onePersonEach(npcs: readonly Npc[]): Npc[][] {
  const groups: Npc[][] = [];
  for (const npc of npcs) {
    const group = groups.find((members) => members.some((member) => sameTitledNpc(member, npc)));
    if (group) {
      group.push(npc);
    } else {
      groups.push([npc]);
    }
  }
  return groups;
}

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
  const npcs = listNpcs(campaignId);
  const sheets = listSheets(campaignId);
  const arc = getCampaignById(campaignId)?.storyArc ?? null;
  return {
    heroes: sheets.map((sheet) => ({
      name: sheet.name,
      gender: sheet.gender ?? "",
      build: `level ${sheet.level} ${raceWords(sheet)} ${callingWords(sheet)}`.replace(/\s+/g, " ").trim(),
      backstory: heroTold(sheet.backstory ?? "", arc?.heroFacts),
      companion: Boolean(sheet.isCompanion),
    })),
    kin: kinLine(kinOfHeroes(campaignId)),
    // The Cast as play left it, the ones touched last first. Someone put
    // away (archived) is still someone the table met.
    people: onePersonEach(
      npcs
        .filter((npc) => !npc.companionSheetId)
        .sort((a, b) => Number(a.archived) - Number(b.archived) || (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0)),
    ).map((rows) => {
      // How they stand is the newest row's word; who they are is the oldest's.
      const newest = rows[0];
      const first = rows.reduce((oldest, row) => (row.createdAt < oldest.createdAt ? row : oldest));
      const names = rows.flatMap((row) => [row.name, ...row.aliases]);
      return {
        name: first.name,
        aliases: [...new Set(names)].filter((name) => name !== first.name),
        gender: first.gender || newest.gender,
        note: first.trait || newest.trait,
        attitude: newest.attitude,
        location: newest.location,
        dead: rows.some((row) => row.state.condition === "dead"),
        withParty: newest.state.withParty,
        captive: newest.state.custody === "captive",
        heldBy: newest.state.heldBy,
      };
    }),
    named: namedInPlay(
      arc,
      listMessagesInSeqRange(campaignId, 0, latestSeq(campaignId))
        .filter((message) => message.authorType === "dm")
        .map((message) => message.content),
      [...npcs.flatMap((npc) => [npc.name, ...npc.aliases]), ...sheets.map((sheet) => sheet.name), ...fallen],
    ),
    // The party's own log: what the GM keeps for itself is no lead they have.
    quests: listQuests(campaignId)
      .filter((quest) => quest.status === "active" && quest.visibility === "party")
      .map((quest) => ({ name: quest.title, goal: quest.objectives.find((objective) => !objective.done)?.text ?? "" })),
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
