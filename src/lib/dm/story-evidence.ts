import type { Campaign } from "@/lib/db/campaigns";
import { campaignSeats, latestSeq } from "@/lib/db/campaigns";
import { listEndedFights, listEnemies } from "@/lib/db/encounters";
import { listLocations } from "@/lib/db/locations";
import { listMessagesInSeqRange, listRecentMessages } from "@/lib/db/messages";
import { listNpcs } from "@/lib/db/npcs";
import { listSheets } from "@/lib/db/sheets";
import { foeRows } from "@/lib/dm/combatant";
import { choicesInARow, type PlayLine, type StoryRecord } from "@/lib/dm/story-evidence-logic";
import type { StoryArc } from "@/lib/dm/arc-logic";
import { partyStoryOf } from "@/lib/dm/party-story";
import { isNarration, isPrologue, OOC_PREFIX } from "@/lib/dm/ooc-question";
import { hasHumanDm } from "@/lib/dm/viewer";
import { textKey } from "@/lib/language/text-logic";
import { passagesForSteps, passagesOf, type RecordPassage } from "@/lib/dm/waypoint-logic";

// The prologue is read before the first scene, among the table's first notes.
const PROLOGUE_BY_SEQ = 200;

// The records a claim about the story is checked against
// (story-evidence-logic.ts): the play itself, and what the engine keeps of
// places, people, gear and fights.

// What happened at the table. Table talk is none of it, and neither is the
// prologue: it tells what the world is before anybody has done a thing, and
// two heroes' own quests were closed on its lines (full campaign of
// 2027-01-01).
export function playSince(campaignId: string, fromSeq: number, toSeq = latestSeq(campaignId)): PlayLine[] {
  return listMessagesInSeqRange(campaignId, fromSeq, toSeq)
    .filter((message) => (message.authorType === "dm" ? isNarration(message) : message.authorType === "player" && !message.content.startsWith(OOC_PREFIX)))
    .map((message) => ({ seq: message.seq, who: message.authorType === "dm" ? ("GM" as const) : ("Player" as const), content: message.content, at: message.createdAt }));
}

// What was written before play began (StoryRecord `before`).
export function toldBefore(campaign: Campaign): string[] {
  return [
    campaign.description ?? "",
    campaign.theme ?? "",
    campaign.storyArc?.premise ?? "",
    partyStoryOf(campaign).backstory,
    ...listSheets(campaign.id).map((sheet) => sheet.backstory ?? ""),
    ...listMessagesInSeqRange(campaign.id, 0, PROLOGUE_BY_SEQ).filter(isPrologue).map((message) => message.content),
  ].filter((text) => text.trim());
}

// A place's bigger places, nearest first, by the names they are filed under.
export function placesWithin(places: ReturnType<typeof listLocations>, start: ReturnType<typeof listLocations>[number]): string[] {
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
  return places.filter((place) => place.visited || place.isCurrent).map((place) => ({ names: [place.name, ...place.aliases], within: placesWithin(places, place) }));
}

export const peopleOnRecord = (campaignId: string): StoryRecord["people"] =>
  listNpcs(campaignId).map((npc) => ({ names: [npc.name, ...npc.aliases], met: npc.metAt, heard: npc.heardAt }));

// Where the party stood to talk to somebody: "the working anchorage, aboard
// the Grey Passage", met while the party is on record at the anchorage, is a
// talk aboard the Grey Passage. Only what stands beside a place the party has
// been to: a person's whereabouts alone may be a tower three days off.
function spotsOfTalks(campaignId: string, places: StoryRecord["places"]): StoryRecord["places"] {
  return listNpcs(campaignId).flatMap((npc) => {
    const parts = npc.metAt ? (npc.location ?? "").split(",").map((part) => part.trim()).filter(Boolean) : [];
    const place = parts.length > 1 ? places.find((known) => parts.some((part) => known.names.some((name) => textKey(name) === textKey(part)))) : undefined;
    return place ? [{ names: parts.filter((part) => !place.names.some((name) => textKey(name) === textKey(part))), within: [...place.names, ...place.within] }] : [];
  }).filter((spot) => spot.names.length);
}

// The fights finished since `since`, each with the play it was told in: from
// its first blow to the GM's first words after its last one. `arc`: the plan
// whose steps some of them have been counted for.
function foughtFights(campaign: Campaign, play: readonly PlayLine[], since: string, arc: StoryArc | null): StoryRecord["fights"] {
  const counted = new Map((arc?.beats ?? []).flatMap((beat, at) => (beat.waypoints ?? []).flatMap((step) => (step.fight ? [[step.fight, at + 1] as const] : []))));
  const places = new Map(listLocations(campaign.id).map((place) => [place.id, place.name]));
  return listEndedFights(campaign.id)
    .filter((fight) => fight.updatedAt >= since)
    .map((fight) => {
      const foes = foeRows(fight, listEnemies(fight.id));
      const last = play.find((line) => line.who === "GM" && (line.at ?? "") >= fight.updatedAt);
      return {
        id: fight.id,
        from: fight.createdAt,
        to: last?.at ?? fight.updatedAt,
        place: fight.locationId ? (places.get(fight.locationId) ?? "") : "",
        foes: [...new Set(foes.map((foe) => foe.displayName))],
        beaten: foes.filter((foe) => foe.status !== "alive").map((foe) => foe.displayName),
        beat: counted.get(fight.id) ?? 0,
      };
    });
}

export function storyRecord(campaign: Campaign, play: readonly PlayLine[], since: string, arc: StoryArc | null = null): StoryRecord {
  const places = storyPlaces(campaign.id);
  return {
    play,
    before: toldBefore(campaign),
    places: [...places, ...spotsOfTalks(campaign.id, places)],
    people: peopleOnRecord(campaign.id),
    fights: foughtFights(campaign, play, since, arc),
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
// `from`: the first line that counts for each of them, where that differs.
export function passageLines(asked: readonly string[], play: readonly PlayLine[], campaign: Campaign, limits: { passageChars: number; totalChars: number; perStep: number }, from?: readonly number[]): string[] {
  const passages = play.flatMap((line) => passagesOf(line, limits.passageChars));
  const forSteps = new Map<RecordPassage, number[]>();
  const language = campaign.gameSettings.tableLanguage;
  const pickedFor = from
    ? asked.map((step, at) => passagesForSteps([step], passages.filter((passage) => passage.seq >= from[at]), language, limits.perStep)[0])
    : passagesForSteps(asked, passages, language, limits.perStep);
  pickedFor.forEach((picked, at) => {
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
