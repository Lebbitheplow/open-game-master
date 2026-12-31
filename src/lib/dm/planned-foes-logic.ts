import { fnv1a, mulberry32 } from "@/lib/battlemap/generate";
import { assembleCreature, ideaType, namedKind, rollPicks, statedKind, type DraftInput } from "@/lib/bestiary/creature-draft-logic";
import { crRowIndex, expectedFor } from "@/lib/bestiary/derive-cr";
import type { CreatureType } from "@/lib/bestiary/creature-type";
import type { EnemyStats } from "@/lib/bestiary/statblock";
import { antagonistName, nameTerms, type StoryArc } from "@/lib/dm/arc-logic";
import { villainFace, villainLine } from "@/lib/dm/main-quest-logic";
import { lexicalMatch } from "@/lib/dm/waypoint-logic";
import { containsPhrase, textKey } from "@/lib/language/text-logic";
import type { TableLanguage } from "@/lib/schemas/game-settings-options";

// The foes a story's plan names, as creatures a fight can field (the full
// campaign run of 2026-12-26). The plan named "The Wardenless", "The
// Tide-Spawn" and the saga's villain, "The Tidefather", and nothing gave any
// of them a stat block: a scouting contest against the Wardenless was refused
// ("No stat block"), the villain was sent at challenge 11 and then 9, refused
// as too deadly both times, and ended the saga as a renamed water elemental.
//
// A name the plan gave a foe (an act's boss, the final boss, an open fight
// step) now resolves to a creature made for it: the bestiary's own drafter
// (creature-draft-logic.ts) picks its attack, defences and senses from what
// kind of creature it is, and every number comes from the challenge it is
// fitted at, which the fight works out from the party as it stands
// (cast-foes-logic.ts standInCr, as for a person of the Cast with no block).
// Bosses are made as bosses. The same name always makes the same creature.
// Pure: planned-foes.ts reads the campaign.

export type PlannedFoe = {
  // As the plan names it.
  name: string;
  // What the plan says of it: the boss's detail, or the fight step's words.
  detail: string;
  boss: boolean;
  // The planner's pick, when it made one (arc-logic.ts PlannedBoss).
  kind?: CreatureType;
  // The story's antagonist, known by name and purpose alone.
  antagonist?: true;
};

// Every foe the plan still names: the bosses of acts not yet played out, the
// final boss, the antagonist, and the fight steps still open on the act in
// play. The antagonist from the first scene, boss of an act or not: the
// party may cross words or blades with them at any time.
export function plannedFoes(arc: StoryArc): PlannedFoe[] {
  const foes: PlannedFoe[] = [];
  const add = (foe: PlannedFoe) => {
    if (textKey(foe.name) && !foes.some((known) => textKey(known.name) === textKey(foe.name))) {
      foes.push(foe);
    }
  };
  const saga = arc.saga;
  if (saga && !saga.concluded) {
    for (const sketch of saga.sketches) {
      if (sketch.boss && sketch.status !== "done") {
        add({ name: sketch.boss.name, detail: sketch.boss.detail, boss: true, ...(sketch.boss.kind ? { kind: sketch.boss.kind } : {}) });
      }
    }
    if (saga.finaleBoss) {
      add({ name: saga.finaleBoss.name, detail: saga.finaleBoss.detail, boss: true, ...(saga.finaleBoss.kind ? { kind: saga.finaleBoss.kind } : {}) });
    }
    // Who the saga is against, and the villain behind a main quest.
    const against = [{ name: antagonistName(arc.antagonist ?? ""), detail: arc.antagonist }, ...(arc.villain ? [{ name: villainFace(arc.villain), detail: villainLine(arc.villain) }] : [])];
    for (const { name, detail } of against) {
      if (name && !foes.some((foe) => nameTerms(foe.name).some((term) => nameTerms(name).includes(term)))) {
        add({ name, detail, boss: true, antagonist: true });
      }
    }
  }
  const now = arc.beats.find((beat) => beat.status === "active")?.act;
  for (const beat of arc.beats) {
    if (beat.act !== now || beat.status === "done" || beat.status === "skipped") {
      continue;
    }
    for (const waypoint of beat.waypoints ?? []) {
      if (waypoint.kind === "fight" && !waypoint.done) {
        add({ name: waypoint.text, detail: waypoint.text, boss: false });
      }
    }
  }
  return foes;
}

// The planned foe a name means, or null. A boss answers to its name whole,
// to a longer name that holds it, and to the word it is known by ("the
// Tidefather", "Tidefather Risen", "Tidefather"); a fight step to a name it
// would be ticked by when the fight is won (waypoint-logic.ts lexicalMatch).
export function plannedFoeNamed(arc: StoryArc, ref: string, language: TableLanguage): PlannedFoe | null {
  const asked = nameTerms(ref)[0];
  if (!asked) {
    return null;
  }
  const foes = plannedFoes(arc);
  return (
    foes.find((foe) => foe.boss && (nameTerms(foe.name).includes(asked) || containsPhrase(ref, foe.name))) ??
    foes.find((foe) => !foe.boss && lexicalMatch(foe.name, ref, language)) ??
    null
  );
}

// The kinds a hero can hold a conversation with, and so be lied to by.
const TALKERS: ReadonlySet<CreatureType> = new Set(["aberration", "celestial", "dragon", "fey", "fiend", "giant", "humanoid", "undead"]);

// What a boss is trained in, at its challenge: the proficiency of the rating
// and an ability a published villain of it would have (a bandit captain's
// Deception +4 at challenge 2, a vampire's Charisma +4 at 13). A drafted
// block had no skills at all, so the story's own liar rolled Deception +0.
function bossSkills(kind: CreatureType, cr: number): Record<string, number> {
  const bonus = expectedFor(cr).prof + Math.min(4, 2 + Math.floor(cr / 5));
  const skills = TALKERS.has(kind) ? ["deception", "insight", "intimidation", "perception", "persuasion"] : ["intimidation", "perception"];
  return Object.fromEntries(skills.map((skill) => [skill, bonus]));
}

// What kind of creature the plan's foe is: what its description says it is,
// then the planner's pick, then what its words suggest. One that says
// nothing is a monstrosity, the kind that promises least; the antagonist of
// a story, named with no more than a purpose, is a person.
export function plannedKind(foe: PlannedFoe): CreatureType {
  // The antagonist's line opens with the name, and says who they are after.
  const said = foe.detail.toLowerCase().startsWith(foe.name.toLowerCase()) ? foe.detail.slice(foe.name.length).replace(/^[\s,;:(\u2013\u2014-]+/, "") : foe.detail;
  if (foe.antagonist) {
    return statedKind(said) ?? namedKind(foe.name) ?? "humanoid";
  }
  return statedKind(said) ?? foe.kind ?? ideaType(`${foe.name}. ${foe.detail}`) ?? "monstrosity";
}

// The creature made for a planned foe at a challenge. `seed`: the campaign,
// so two tables' Wardenless are not one creature.
export function plannedFoeStats(foe: PlannedFoe, cr: number, seed: string): EnemyStats {
  const idea = `${foe.name}. ${foe.detail}`.replace(/\s+/g, " ").trim().slice(0, 300);
  const input: DraftInput = { idea, cr, role: foe.boss ? "boss" : "standard", environment: "any", type: plannedKind(foe), trained: false };
  const rng = mulberry32(fnv1a(`${seed}|${textKey(foe.name)}|${input.type}`));
  const stats = assembleCreature(rollPicks(input, rng), input).draft.stats;
  return foe.boss && crRowIndex(cr) > 0 ? { ...stats, skills: { ...bossSkills(plannedKind(foe), cr), ...stats.skills } } : stats;
}
