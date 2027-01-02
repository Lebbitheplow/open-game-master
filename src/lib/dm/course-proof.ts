import type { Campaign } from "@/lib/db/campaigns";
import { slainFoeNames } from "@/lib/db/encounters";
import { listNpcs } from "@/lib/db/npcs";
import { listQuests } from "@/lib/db/quests";
import { listSheets } from "@/lib/db/sheets";
import { antagonistName, foeIsBoss, nameTerms, sameName, type StoryArc } from "@/lib/dm/arc-logic";
import { villainAmong, villainFace } from "@/lib/dm/main-quest-logic";
import { courseUnproven, type PlayLine } from "@/lib/dm/story-evidence-logic";
import { storyPlaces, toldBefore } from "@/lib/dm/story-evidence";
import { lexicalMatch } from "@/lib/dm/waypoint-logic";
import { stems } from "@/lib/language/language";

// What bears out the course check's answers (arc.ts checkCourse): the line of
// the play it gives for each, or what the server has on record of the person.
// "Defeated" and "settled" end acts and whole stories, and both were taken at
// the word of a small model reading one chapter's summary, where a villain
// wounded and a villain beaten read much the same.
//
// An act ahead is done with only when a fact on record says so beside the
// line: its own place entered, its boss met, or its goal among the quests
// finished and the things carried. On a line alone, three acts of a plan were
// thrown away at the end of the first: by a song of the prologue, by letters
// somebody had heard of and by a stub of a ledger (full campaign of
// 2027-01-01).

// A planner that leaves a boss as he was writes "unchanged" where his name
// goes. A name has a capital somewhere, in every script that has capitals.
const realName = (name: string) => (/\p{Lu}/u.test(name) || !/\p{Ll}/u.test(name) ? name.trim() : "");

export function courseProof(campaign: Campaign, arc: StoryArc, play: readonly PlayLine[]) {
  const language = campaign.gameSettings.tableLanguage;
  // Dead, or at the party's side: the story has settled who they are.
  const settled = [
    ...listNpcs(campaign.id)
      .filter((npc) => npc.state.condition === "dead" || npc.state.withParty)
      .flatMap((npc) => [npc.name, ...npc.aliases]),
    ...slainFoeNames(campaign.id, ""),
  ];
  const onRecord = (name: string) => Boolean(name) && settled.some((known) => foeIsBoss(known, name));
  const before = toldBefore(campaign);
  const shown = (about: string, names: string[], quote: string) => courseUnproven({ about, names }, quote, { play, language, before }) === null;
  const antagonist = antagonistName(arc.antagonist);
  // A group is beaten with whoever leads it: an acolyte dead on the road is on
  // record under the group's own name, and is no end of it.
  const villain = arc.villain && sameName(antagonist, arc.villain.name) ? arc.villain : null;
  const beaten = villain ? villainAmong(villain, settled) : onRecord(antagonist);
  return {
    antagonist: (quote: string) => beaten || shown(arc.antagonist, [antagonist, ...(villain ? [villainFace(villain)] : [])].flatMap(nameTerms), quote),
    // By what the plan says is at stake, never by the villain's name: the line
    // that tells of their fall proves that and no more.
    stakes: (quote: string) => shown(`${arc.stakes} ${arc.finale}`, [], quote),
    act: (act: number, quote: string) => {
      const sketch = arc.saga?.sketches.find((entry) => entry.act === act);
      if (!sketch) {
        return false;
      }
      const boss = realName(sketch.boss?.name ?? "");
      return onRecord(boss) || (actOnRecord(campaign, arc, { ...sketch, boss }) && shown(`${sketch.milestone} ${sketch.place ?? ""}`, nameTerms(boss), quote));
    },
  };
}

function actOnRecord(campaign: Campaign, arc: StoryArc, sketch: { act: number; milestone: string; place?: string; boss: string }): boolean {
  const language = campaign.gameSettings.tableLanguage;
  // A place an earlier act is set in too is where the party has been all along.
  const earlier = (arc.saga?.sketches ?? []).filter((entry) => entry.act < sketch.act).map((entry) => entry.place ?? "");
  const entered = storyPlaces(campaign.id).some((place) =>
    place.names.some((name) => lexicalMatch(sketch.place ?? "", name, language) && !earlier.some((other) => lexicalMatch(other, name, language))),
  );
  const met = Boolean(sketch.boss) && listNpcs(campaign.id).some((npc) => npc.metAt && [npc.name, ...npc.aliases].some((name) => foeIsBoss(name, sketch.boss)));
  // Two words at least: everybody carries a rope.
  const goal = [
    ...listQuests(campaign.id).filter((quest) => quest.status === "done").map((quest) => quest.title),
    ...listSheets(campaign.id).flatMap((sheet) => sheet.equipment.map((item) => item.name)),
  ].some((name) => new Set(stems(name, language)).size >= 2 && lexicalMatch(sketch.milestone, name, language));
  return entered || met || goal;
}
