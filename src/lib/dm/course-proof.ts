import type { Campaign } from "@/lib/db/campaigns";
import { slainFoeNames } from "@/lib/db/encounters";
import { listNpcs } from "@/lib/db/npcs";
import { antagonistName, foeIsBoss, nameTerms, sameName, type StoryArc } from "@/lib/dm/arc-logic";
import { villainAmong, villainFace } from "@/lib/dm/main-quest-logic";
import { courseUnproven, type PlayLine } from "@/lib/dm/story-evidence-logic";

// What bears out the course check's answers (arc.ts checkCourse): the line of
// the play it gives for each, or what the server has on record of the person.
// "Defeated" and "settled" end acts and whole stories, and both were taken at
// the word of a small model reading one chapter's summary, where a villain
// wounded and a villain beaten read much the same.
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
  const shown = (about: string, names: string[], quote: string) => courseUnproven({ about, names }, quote, { play, language }) === null;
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
      return Boolean(sketch) && (onRecord(sketch!.boss?.name ?? "") || shown(`${sketch!.milestone} ${sketch!.place ?? ""}`, nameTerms(sketch!.boss?.name ?? ""), quote));
    },
  };
}
