import { containsPhrase, textKey } from "../language/text-logic.ts";
import { antagonistName, nameTerms, type ActSketch, type StoryArc } from "./arc-logic.ts";
import { openingName } from "./arc-secrets-logic.ts";

// The story so far, as a planner is given it (arc-story.ts reads the
// records). Every pass after the first plan used to see the arc as the GM's
// prompt renders it (finished acts as one line of the PLAN, the cast with
// the aims it was given at the start) and one sentence for each of the last
// six chapters. It did not know what had been told, so in a full campaign
// (2026-12-26) act 2 opened on a boat trip the table had already made, two
// people changed sex, a regenerated plan gave the ferryman the table had met
// a new name and a daughter for his niece, and the sequel made its villain
// of the friend the party had just won over and let loose what the finale
// had bound. This is what the server knows, in the order a planner needs
// it: who the heroes are, who the table has met and how they stand, who is
// dead, what each finished beat came to, and what happened chapter by
// chapter. Pure: it renders and it checks, and reads nothing.

export type StoryHero = {
  name: string;
  // "Female", "Male", "Nonbinary" or "" (src/lib/gender.ts).
  gender: string;
  // "level 3 half orc barbarian".
  build: string;
  backstory: string;
  // A companion the GM plays.
  companion: boolean;
};

export type StoryPerson = {
  name: string;
  aliases: readonly string[];
  gender: string;
  // Who they are, in the GM's own words when they were registered.
  note: string;
  attitude: string;
  location: string;
  dead: boolean;
  // Travels with the party.
  withParty: boolean;
  captive: boolean;
  // Who holds them, when someone does.
  heldBy?: string;
};

// Someone the plan names and the story has spoken of, whom the GM never
// registered: the story's own last passage about them.
export type StoryNamed = { name: string; passage: string };

export type StoryChapter = { index: number; title: string; summary: string; highlight: string };

export type StorySoFar = {
  heroes: StoryHero[];
  // Whose kin the heroes' people are (hero-kin-logic.ts kinLine).
  kin?: string;
  // The people the table has met, the ones seen last first.
  people: StoryPerson[];
  // People of the plan the story has named and nobody registered.
  named?: StoryNamed[];
  // The quests the party has open, by their titles and goals.
  quests?: Array<{ name: string; goal: string }>;
  // Foes killed in a fight, by the name the fight gave them.
  fallen: string[];
  // Closed chapters, oldest first.
  chapters: StoryChapter[];
  // The last lines of the chapter still open.
  openScene: string;
};

// How a planner is told someone's pronouns, in any table language: the
// words are the engine's, like a step's kind.
export function pronounsOf(gender: string): string {
  return gender === "Female" ? "she/her" : gender === "Male" ? "he/him" : gender === "Nonbinary" ? "they/them" : "";
}

const named = (name: string, gender: string) => `${name}${pronounsOf(gender) ? ` (${pronounsOf(gender)})` : ""}`;
const clip = (text: string, max: number) => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}\u2026` : line;
};

const MAX_PEOPLE = 14;
const BACKSTORY_CHARS = 700;
const NOTE_CHARS = 140;
const DETAIL_CHARS = 200;
const MAX_NAMED = 6;
const NAMED_CHARS = 260;
const OPEN_SCENE_CHARS = 1_800;
// Room for the chapters, newest whole first; an older one that does not fit
// is told by its first highlight. The whole block stays near 3,000 tokens,
// so a planner on a 16K window still has room to answer.
const CHAPTER_CHARS = 7_000;

// One hero's line for a planner's roster: the pronouns are what a plan gets
// wrong without them ("Pip ... her criminal instincts").
export function heroLine(hero: Pick<StoryHero, "name" | "gender">): string {
  return named(hero.name, hero.gender);
}

function personLine(person: StoryPerson): string {
  const standing = [
    person.dead ? "DEAD" : "",
    person.withParty ? (person.captive ? "goes with the party" : "travels with the party as their friend") : "",
    person.captive ? `held prisoner${person.heldBy ? ` by ${person.heldBy}` : ""}` : "",
    !person.dead && !person.withParty ? person.attitude : "",
  ]
    .filter(Boolean)
    .join(", ");
  return `- ${named(person.name, person.gender)}${standing ? `, ${standing}` : ""}${person.note ? `: ${clip(person.note, NOTE_CHARS)}` : ""}${person.location && !person.dead ? ` | last at ${clip(person.location, 60)}` : ""}`;
}

// The acts already played, beat by beat, with what the table made of each:
// the arc's own render gives a finished act as its sketch's one line, which
// is the plan, not what happened.
function playedActs(arc: StoryArc | null): string[] {
  if (!arc) {
    return [];
  }
  const lines: string[] = [];
  const title = (act: number) => arc.saga?.sketches.find((sketch: ActSketch) => sketch.act === act)?.title ?? "";
  let shown = 0;
  for (const beat of arc.beats) {
    if (beat.status !== "done" && beat.status !== "skipped") {
      continue;
    }
    if (beat.act !== shown) {
      shown = beat.act;
      lines.push(`Act ${beat.act}${title(beat.act) ? `, "${title(beat.act)}"` : ""}:`);
    }
    lines.push(
      beat.status === "skipped"
        ? `- [never happened] ${beat.text}`
        : `- [done] ${beat.text}${beat.detail ? ` | what the table did: ${clip(beat.detail, DETAIL_CHARS)}` : ""}`,
    );
  }
  return lines;
}

function chapterLines(chapters: readonly StoryChapter[]): string[] {
  let room = CHAPTER_CHARS;
  const lines: string[] = [];
  for (const chapter of [...chapters].reverse()) {
    const whole = chapter.summary.replace(/\s+/g, " ").trim();
    const told = whole && whole.length <= room ? whole : clip(chapter.highlight || whole, 220);
    room -= told.length;
    lines.unshift(`${chapter.index}. "${chapter.title || "Untitled"}": ${told}`);
  }
  return lines;
}

// Whom the plan names, the story has spoken of and the GM never registered. A
// monk of the plan was spoken with for eight turns of a full campaign and
// never registered, so the next act was planned with her "singing at the
// Convergence all along". `told`: the GM's narration, oldest first; `known`:
// the names of everyone the planner is told about already.
export function namedInPlay(arc: StoryArc | null, told: readonly string[], known: readonly string[]): StoryNamed[] {
  if (!arc) {
    return [];
  }
  const planned = [
    ...arc.cast.filter((npc) => npc.status === "active").map((npc) => npc.name),
    ...(arc.saga?.sketches ?? []).flatMap((sketch) => [sketch.boss?.name ?? "", ...sketch.allies]),
    arc.saga?.finaleBoss?.name ?? "",
  ];
  const found = new Map<string, StoryNamed>();
  for (const name of planned.map(openingName)) {
    const terms = nameTerms(name);
    if (!terms.length || found.has(terms[0]) || known.some((other) => nameTerms(other).some((term) => terms.includes(term)))) {
      continue;
    }
    // The whole name has to have been said once; the last word on them may
    // use half of it.
    if (!told.some((text) => containsPhrase(text, terms[0]))) {
      continue;
    }
    const passage = told
      .flatMap((text) => text.split(/\n+/))
      .findLast((paragraph) => terms.some((term) => containsPhrase(paragraph, term)));
    if (passage) {
      found.set(terms[0], { name, passage });
    }
  }
  return [...found.values()].slice(0, MAX_NAMED);
}

// The block, or "" before anything has been played. `arc`: the plan whose
// finished beats are told; null for a campaign that never had one.
export function renderStorySoFar(story: StorySoFar, arc: StoryArc | null): string {
  const acts = playedActs(arc);
  const played = story.chapters.length > 0 || Boolean(story.openScene) || acts.length > 0 || story.people.length > 0;
  if (!played) {
    return "";
  }
  const people = story.people.slice(0, MAX_PEOPLE);
  const sections = [
    "THE STORY SO FAR, as the table played it. This is what is true now, and it outranks the plan: where a line of the arc (a cast member's aim, a planned event, a sketch) disagrees with it, this is what happened.",
    story.heroes.length
      ? `The heroes:\n${story.heroes
          .map((hero) => `- ${named(hero.name, hero.gender)}: ${hero.build}${hero.companion ? " (a companion the GM plays)" : ""}${hero.backstory ? `. Backstory, known and theirs from the start: ${clip(hero.backstory, BACKSTORY_CHARS)}` : ""}`)
          .join("\n")}`
      : "",
    story.kin ?? "",
    people.length ? `People the table has met:\n${people.map(personLine).join("\n")}` : "",
    story.named?.length
      ? `People of the plan the story has named, in its own last words about them (met or only heard of, as the words say):\n${story.named.map((entry) => `- ${entry.name}: "${clip(entry.passage, NAMED_CHARS)}"`).join("\n")}`
      : "",
    story.quests?.length ? `Quests the party has open:\n${story.quests.map((quest) => `- ${quest.name}: ${clip(quest.goal, NOTE_CHARS)}`).join("\n")}` : "",
    story.fallen.length ? `Killed in a fight: ${[...new Set(story.fallen)].slice(0, 24).join("; ")}.` : "",
    acts.length ? `Beats already played:\n${acts.join("\n")}` : "",
    story.chapters.length ? `What happened, chapter by chapter, oldest first:\n${chapterLines(story.chapters).join("\n")}` : "",
    story.openScene ? `Where the story stands now, its last lines:\n${story.openScene.slice(-OPEN_SCENE_CHARS)}` : "",
  ];
  return sections.filter(Boolean).join("\n\n");
}

// What every planner given that block is told to do with it.
export const STORY_SO_FAR_RULE =
  "You are given THE STORY SO FAR. Plan only from what it says is true now. Everyone in it keeps their name, their kin and their pronouns exactly as listed, and a role one of them already holds is never given to a new person. Whoever the party has met, found or freed is not met, found or freed again. Nothing it shows as done, found, learned, killed, bound or settled is planned again, and nobody dead returns. What comes next grows out of what they brought with them: whoever goes with the party, a prisoner, a ship or a place they took, a quest still open. Whoever is listed as last at a place lives there: meet them there, or leave them out. What a hero's backstory or pack already holds is theirs: no beat or step sends the party to find it.";

// ---- what code can check of a plan against the story --------------------------------------

// The words a person is found by in a plan: the name whole, and each
// capitalised word of it that is not what they are ("Corl" for "Ferryman
// Corl", whose note calls him a ferryman).
export function calledBy(person: StoryPerson): string[] {
  const about = person.note;
  const words = person.name
    .split(/\s+/)
    .filter((word) => /^\p{Lu}/u.test(word) && textKey(word).length >= 3 && !containsPhrase(about, word));
  return [...new Set([person.name, ...person.aliases, ...words])].filter((name) => textKey(name).length >= 3);
}

// A plan written after play began that names nobody the table has met: it
// was written from the premise alone, and the people in it are strangers in
// roles already taken (the regenerated plan of the run: ferryman Aldous and
// his daughter Marin, where the table had met Hobb Sedge and his niece).
// `planText`: everything the plan says, as one text.
export function strangersProblems(planText: string, people: readonly StoryPerson[]): string[] {
  const met = people.filter((person) => !person.dead);
  if (!met.length || met.some((person) => calledBy(person).some((name) => containsPhrase(planText, name)))) {
    return [];
  }
  return [
    `The table has already met ${met.slice(0, 6).map((person) => person.name).join(", ")}, and the plan names none of them. Write it with the people the story has shown, under these names and in the roles they already hold; a new person never takes a role one of them has.`,
  ];
}

type Villains = { antagonist: string; finaleBoss: { name: string } | null; sketches: ReadonlyArray<{ act: number; boss: { name: string } | null }> };

// A sequel that undoes the ending the table earned: its antagonist or one
// of its bosses is the concluded saga's villain, someone who fell, or
// someone who stands with the party. `concluded`: the saga just played.
// `what`: whether the next one is a sequel or the next part of a main quest.
export function sequelProblems(plan: Villains, concluded: Pick<StoryArc, "antagonist" | "saga">, story: Pick<StorySoFar, "people" | "fallen">, what: "sequel" | "part" = "sequel"): string[] {
  const it = what === "sequel" ? "The sequel" : "The new part";
  const before = what === "sequel" ? "saga" : "part";
  const villains = [
    { name: antagonistName(plan.antagonist), whose: "antagonist" },
    ...(plan.finaleBoss ? [{ name: plan.finaleBoss.name, whose: "final boss" }] : []),
    ...plan.sketches.flatMap((sketch) => (sketch.boss ? [{ name: sketch.boss.name, whose: `act ${sketch.act}'s boss` }] : [])),
  ].filter((villain) => textKey(villain.name));
  const old = [antagonistName(concluded.antagonist), concluded.saga?.finaleBoss?.name ?? ""].flatMap(nameTerms);
  // One line for each thing undone, in the words of the first place it is.
  const problems = new Map<string, string>();
  const say = (key: string, line: string) => {
    if (!problems.has(key)) {
      problems.set(key, line);
    }
  };
  for (const villain of villains) {
    const returned = old.find((term) => containsPhrase(villain.name, term));
    if (returned) {
      say(`old:${returned}`, `${it}'s ${villain.whose} (${villain.name}) is the villain of the ${before} the party just ended. What became of them stands: they may be remembered or leave a mark, but they are not freed, risen or fought again. ${it}'s danger is someone or something new.`);
      continue;
    }
    const friend = story.people.find((person) => !person.dead && person.withParty && calledBy(person).some((name) => containsPhrase(villain.name, name)));
    if (friend) {
      say(`friend:${friend.name}`, `${it}'s ${villain.whose} (${villain.name}) is ${friend.name}, who ended the last ${before} at the party's side. ${what === "sequel" ? "A sequel" : "A new part"} does not make a villain of someone the table just won over: ${friend.name} stays who the story made them.`);
      continue;
    }
    const dead = [...story.fallen.filter((name) => !/\d\s*$/.test(name.trim())), ...story.people.filter((person) => person.dead).map((person) => person.name)].find((name) => textKey(name).length >= 4 && containsPhrase(villain.name, name));
    if (dead) {
      say(`dead:${dead}`, `${it}'s ${villain.whose} (${villain.name}) is ${dead}, who is dead. Nobody dead comes back as a boss.`);
    }
  }
  return [...problems.values()];
}
