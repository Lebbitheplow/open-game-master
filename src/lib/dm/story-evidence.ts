import type { Campaign } from "@/lib/db/campaigns";
import { campaignSeats, latestSeq } from "@/lib/db/campaigns";
import { listEndedFights, listEnemies } from "@/lib/db/encounters";
import { listLocations } from "@/lib/db/locations";
import { listMessagesInSeqRange, listRecentMessages } from "@/lib/db/messages";
import { listNpcs } from "@/lib/db/npcs";
import { listSheets } from "@/lib/db/sheets";
import { foeRows } from "@/lib/dm/combatant";
import { choicesInARow, type PlayLine, type StoryRecord } from "@/lib/dm/story-evidence-logic";
import { hasHumanDm } from "@/lib/dm/viewer";
import { passagesForSteps, passagesOf, type RecordPassage } from "@/lib/dm/waypoint-logic";

// The records a claim about the story is checked against
// (story-evidence-logic.ts): the play itself, and what the engine keeps of
// places, people, gear and fights.

export function playSince(campaignId: string, fromSeq: number, toSeq = latestSeq(campaignId)): PlayLine[] {
  return listMessagesInSeqRange(campaignId, fromSeq, toSeq)
    .filter((message) => message.authorType !== "system")
    .map((message) => ({ seq: message.seq, who: message.authorType === "dm" ? ("GM" as const) : ("Player" as const), content: message.content }));
}

// A place's bigger places, nearest first, by the names they are filed under.
function within(places: ReturnType<typeof listLocations>, start: ReturnType<typeof listLocations>[number]): string[] {
  const out: string[] = [];
  let parent = start.parentName;
  while (parent && !out.includes(parent) && out.length < 8) {
    out.push(parent);
    parent = places.find((place) => place.name === parent)?.parentName ?? null;
  }
  return out;
}

// Foes of the fights finished since `since` that did not stand to the end of
// it: killed or driven off. One still standing when the fight closed was
// talked down, or the party ran, and that takes the story's own words.
export function beatenFoes(campaignId: string, since: string): string[] {
  return listEndedFights(campaignId)
    .filter((fight) => fight.updatedAt >= since)
    .flatMap((fight) => foeRows(fight, listEnemies(fight.id)).filter((enemy) => enemy.status !== "alive").map((enemy) => enemy.displayName));
}

// The places the party has stood in, with the bigger places each is part of.
export function storyPlaces(campaignId: string): StoryRecord["places"] {
  const places = listLocations(campaignId);
  return places.filter((place) => place.visited || place.isCurrent).map((place) => ({ names: [place.name, ...place.aliases], within: within(places, place) }));
}

export function storyRecord(campaign: Campaign, play: readonly PlayLine[], since: string): StoryRecord {
  return {
    play,
    places: storyPlaces(campaign.id),
    people: listNpcs(campaign.id).map((npc) => ({ names: [npc.name, ...npc.aliases], met: npc.metAt, heard: npc.heardAt })),
    held: listSheets(campaign.id).flatMap((sheet) => sheet.equipment.map((item) => item.name)),
    beaten: beatenFoes(campaign.id, since),
    spoken: hasHumanDm(campaignSeats(campaign)),
    since,
    language: campaign.gameSettings.tableLanguage,
  };
}

// Places on record the party has not stood in, nor in any part of.
export function unseenPlaces(campaignId: string): string[] {
  const seen = new Set(storyPlaces(campaignId).flatMap((place) => [...place.names, ...place.within]));
  return listLocations(campaignId).filter((place) => !seen.has(place.name)).map((place) => place.name);
}

// Whether the newest reply leaves the players a choice they have not made.
// It holds a beat, the act and the saga open until they have answered it
// (chapter-close.ts), for at most HELD_CHOICES replies in a row.
const HELD_CHOICES = 2;
export function awaitingAnswer(campaign: Campaign): boolean {
  const replies = listRecentMessages(campaign.id, 40)
    .filter((message) => message.authorType === "dm")
    .map((message) => message.content)
    .reverse()
    .slice(0, HELD_CHOICES + 1);
  const row = choicesInARow(replies, listSheets(campaign.id).map((sheet) => sheet.name), campaign.gameSettings.tableLanguage);
  return row > 0 && row <= HELD_CHOICES;
}

// Whether the players have posted since a line of the story.
export function playersSpokeSince(campaignId: string, seq: number): boolean {
  return playSince(campaignId, seq + 1).some((line) => line.who === "Player");
}

// The passages of a stretch of play that speak of each thing asked about, as
// a judge reads them: "(for step 2) GM: ...", in the order they were told.
export function passageLines(asked: readonly string[], play: readonly PlayLine[], campaign: Campaign, limits: { passageChars: number; totalChars: number; perStep: number }): string[] {
  const passages = play.flatMap((line) => passagesOf(line, limits.passageChars));
  const forSteps = new Map<RecordPassage, number[]>();
  passagesForSteps(asked, passages, campaign.gameSettings.tableLanguage, limits.perStep).forEach((picked, at) => {
    for (const passage of picked) {
      forSteps.set(passage, [...(forSteps.get(passage) ?? []), at + 1]);
    }
  });
  const lines: string[] = [];
  let spent = 0;
  for (const [passage, numbers] of [...forSteps].sort((a, b) => a[0].seq - b[0].seq)) {
    const line = `(for step ${numbers.join(", ")}) ${passage.who}: ${passage.text}`;
    if (spent + line.length > limits.totalChars) {
      break;
    }
    lines.push(line);
    spent += line.length;
  }
  return lines;
}
