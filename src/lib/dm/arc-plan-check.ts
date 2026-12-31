import { containsPhrase, namesPattern, textKey } from "../language/text-logic.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";
import { stems } from "../language/language.ts";
import { foeIsBoss, nameTerms, seatBossFight, type ArcBeat, type StoryArc, type Waypoint } from "./arc-logic.ts";
import { lexicalMatch } from "./waypoint-logic.ts";

// What a planner's beats are held to before they are kept (the full campaign
// run of 2026-12-26). A beat cannot land until every one of its steps is
// ticked, so a step nothing can tick holds the story until the lead closes
// the beat by hand; the run had four kinds of them:
//
//  - a step that scripts a hero ("Ilvane identifies the binding-sigil
//    pattern", "Pip destroys the tide-relic anchor"), which also had the GM
//    speaking the hero's lines for her;
//  - a person to speak with who is a player's hero ("Talk to Pip and the
//    thrall wearing Orsk's face", kind npc);
//  - someone dead (that thrall, when the step was written);
//  - a thing a hero already carries.
//
// And an act that never reached its ending: the saga's last act with no beat
// facing the villain.
//
// Each is named to the planner, which is asked once more (actPlanProblems);
// what is still wrong after that is put right here (repairPlannedBeats), so
// a model that cannot fix a thing never leaves the table with a beat that
// cannot close. Read from where a name stands and from the engine's own
// step kinds, never from verbs, so it reads the same at every table
// language. Pure: arc.ts gathers the facts.

export type PlanFacts = {
  // The players' heroes, as their sheets name them. Companions the GM plays
  // are not among them: what they do is the GM's to plan.
  heroes: readonly string[];
  // People and named foes who are dead or gone for good.
  gone: readonly string[];
  // What the heroes already carry.
  held: readonly string[];
  // The people who travel with the party: they are not met again.
  company?: readonly string[];
  // Whether the table's acts hold a fight at all: false where it asked for
  // few of them (combatPace "rare").
  fights?: boolean;
  language: TableLanguage;
};

// What a hero is called in a plan: the sheet's name, and its first word,
// which is what a planner writes ("Ilvane" for "Ilvane Merrow"). The check
// this replaces compared a step with the whole sheet name alone and so never
// matched one.
export function heroCalls(heroes: readonly string[]): string[] {
  const calls = new Set<string>();
  for (const hero of heroes) {
    const name = hero.trim();
    if (name.length < 2) {
      continue;
    }
    calls.add(name);
    const first = name.split(/\s+/)[0];
    if (first.length >= 3 && first !== name) {
      calls.add(first);
    }
  }
  return [...calls].sort((a, b) => b.length - a.length);
}

// Whether a line opens on a hero as the one who acts: the bare name, then a
// word. "Kara's old captain" is a person to meet, and "Karatha" someone else.
function opensOnHero(text: string, calls: readonly string[]): boolean {
  const line = text.trim();
  return calls.some((call) => textKey(line.slice(0, call.length)) === textKey(call) && /^\s+\p{L}/u.test(line.slice(call.length)));
}

// The part of a step that says who or what it is: up to its first comma or
// bracket. "Vesh, who can tell Ilvane what Maerin wanted" is a step about
// Vesh.
function head(text: string): string {
  return text.split(/[,;:(\u2013\u2014]|\s-\s/)[0];
}

// Whether text names a hero as themselves: the name as whole words, not as
// whose something is ("Pip's old crew").
function namesHero(text: string, calls: readonly string[]): boolean {
  if (!calls.length) {
    return false;
  }
  for (const match of text.matchAll(namesPattern(calls, "giu"))) {
    const after = text.slice((match.index ?? 0) + match[0].length);
    if (!/^['\u2019`]/u.test(after)) {
      return true;
    }
  }
  return false;
}

export type StepFault = "scripted" | "hero" | "gone" | "held" | "company";

// The faults that keep a step from ever being ticked. Someone already at the
// party's side can still be spoken with, so that one is only asked about.
const neverLands = (fault: StepFault | null) => fault !== null && fault !== "company";

// A name with a number behind it is one of a group ("Drowned Sailor 2"):
// more of the kind may well come.
const numbered = (name: string) => /\d\s*$/.test(name.trim());

// What is wrong with one step, or null. `gone` is read for a person to speak
// with by the words the two share, as a fight step is ticked by a foe's name
// (waypoint-logic.ts lexicalMatch), and for a foe to fight only by its whole
// name, since new cultists may follow dead ones. `held` asks two words of a
// thing's name, so that a rope in a pack does not answer for every rope.
export function stepFault(waypoint: Pick<Waypoint, "kind" | "text">, facts: PlanFacts): StepFault | null {
  const calls = heroCalls(facts.heroes);
  if (opensOnHero(waypoint.text, calls)) {
    return "scripted";
  }
  if (waypoint.kind === "npc" && namesHero(head(waypoint.text), calls)) {
    return "hero";
  }
  if (waypoint.kind === "npc" && facts.gone.some((name) => lexicalMatch(waypoint.text, name, facts.language))) {
    return "gone";
  }
  if (waypoint.kind === "fight" && facts.gone.some((name) => !numbered(name) && containsPhrase(waypoint.text, name))) {
    return "gone";
  }
  if (waypoint.kind === "item" && facts.held.some((name) => stems(name, facts.language).length >= 2 && lexicalMatch(waypoint.text, name, facts.language))) {
    return "held";
  }
  if (waypoint.kind === "npc" && facts.company?.some((name) => lexicalMatch(head(waypoint.text), name, facts.language))) {
    return "company";
  }
  return null;
}

type PlannedBeat = { text: string; waypoints?: ReadonlyArray<Pick<Waypoint, "kind" | "text">> };

const FAULT_WORDS: Record<StepFault, string> = {
  scripted: "scripts what a player's hero does. A step waits on a place reached, a person of the world spoken with, a thing gained or a foe beaten; which hero does it is the players' to decide",
  hero: "names a player's hero as the person to speak with. A person step names someone of the world, never a hero",
  gone: "needs someone who is dead or gone",
  held: "asks for a thing the party already carries",
  company: "waits on someone who already travels with the party. They are not found, met or freed again: make what they tell or decide a narrative step, or name someone else",
};

// What is wrong with an act's beats as a planner wrote them, in words it can
// act on. `finalBoss`: the saga's final boss when this is its last act.
export function actPlanProblems(
  beats: readonly PlannedBeat[],
  facts: PlanFacts,
  options: { finalBoss?: string; minBeats?: number; maxBeats?: number; minFights?: number } = {},
): string[] {
  const problems: string[] = [];
  const calls = heroCalls(facts.heroes);
  if (options.minBeats && beats.length < options.minBeats) {
    problems.push(`The act has ${beats.length} beats. Write ${options.minBeats} to ${options.maxBeats ?? 5}.`);
  }
  beats.forEach((beat, index) => {
    const number = index + 1;
    if (opensOnHero(beat.text, calls)) {
      problems.push(`Beat ${number} ("${beat.text.slice(0, 60)}") is written as what one hero does. A beat is something the party reaches, finds or faces; write it without a hero as the one who acts.`);
    }
    if (!beat.waypoints?.length) {
      problems.push(`Beat ${number} has no waypoints.`);
    }
    for (const waypoint of beat.waypoints ?? []) {
      const fault = stepFault(waypoint, facts);
      if (fault) {
        problems.push(`Beat ${number}'s step "${waypoint.text}" ${FAULT_WORDS[fault]}.`);
      }
    }
  });
  const boss = options.finalBoss?.trim() ?? "";
  if (boss && !beats.some((beat) => containsPhrase(beat.text, boss) || (beat.waypoints ?? []).some((waypoint) => waypoint.kind === "fight" && (containsPhrase(waypoint.text, boss) || containsPhrase(boss, waypoint.text))))) {
    problems.push(`This is the saga's last act and none of its beats faces ${boss}. Its last beat is the confrontation with ${boss}, with a fight step naming ${boss}.`);
  }
  if (facts.fights && beats.length) {
    const fights = beats.filter((beat) => hasFight([beat])).length;
    if (!fights) {
      problems.push(FIGHTLESS_ACT);
    } else if (fights < (options.minFights ?? 1)) {
      problems.push(ONE_FIGHT_ACT);
    }
  }
  return problems;
}

// An act of a full campaign was planned with no danger in it at all, and was
// over in two short talks. A foe who may yet be talked down is a fight step
// too: it is ticked however the party settles them (waypoint-tick.ts).
const FIGHTLESS_ACT =
  "The act has no fight step. Give one of its beats a danger that can come to a fight, as a fight step naming the foe; it may be one the party can talk down or slip past. Only a premise that rules fights out goes without.";

// A longer campaign's act with its boss as its only fight: the way there is
// all talk, and the act is over at the first blow struck.
const ONE_FIGHT_ACT =
  "Only one beat of the act has a fight step. Give another of its beats a danger of its own, against a different foe, on the way there: it may be one the party can talk down or slip past.";

const hasFight = (beats: readonly PlannedBeat[]) => beats.some((beat) => beat.waypoints?.some((waypoint) => waypoint.kind === "fight"));

// The act just written, with its sketch's own boss seated when its planner
// left it without a fight (arc-logic.ts seatBossFight). An act whose sketch
// names no boss stays as it was written.
export function withActDanger(arc: StoryArc, facts: PlanFacts, act: number): StoryArc {
  const boss = arc.saga?.sketches.find((sketch) => sketch.act === act)?.boss?.name ?? "";
  if (!facts.fights || !boss || hasFight(arc.beats.filter((beat) => beat.act === act)) || stepFault({ kind: "fight", text: boss }, facts)) {
    return arc;
  }
  const beats = arc.beats.map((beat) => ({ ...beat }));
  seatBossFight(beats, act, boss, { ensure: true });
  return { ...arc, beats };
}

// The same checks for steps written onto beats that already stand (the
// waypoint pass, arc.ts fillWaypoints).
export function stepProblems(fills: ReadonlyArray<{ beat: number; waypoints: ReadonlyArray<Pick<Waypoint, "kind" | "text">> }>, facts: PlanFacts): string[] {
  return fills.flatMap((fill) =>
    fill.waypoints.flatMap((waypoint) => {
      const fault = stepFault(waypoint, facts);
      return fault ? [`Beat ${fill.beat}'s step "${waypoint.text}" ${FAULT_WORDS[fault]}.`] : [];
    }),
  );
}

// A list of steps with the faulty ones taken out.
export function soundSteps<Step extends Pick<Waypoint, "kind" | "text">>(waypoints: readonly Step[], facts: PlanFacts): Step[] {
  return waypoints.filter((waypoint) => !neverLands(stepFault(waypoint, facts)));
}

// The arc with every faulty step dropped from the beats a planner just
// wrote: the unsettled beats of `act`, or of every act for a fresh saga. A
// beat left with no steps, or written with none, waits on itself: its own
// words are its one step, which play has to show (waypoint-tick.ts). Gated by
// nothing, it closed on the GM's word alone, and an act of such beats was over
// as soon as the GM had said so five times. A beat a person wrote is theirs.
// Steps already ticked are a record and stay. The arc itself comes back when
// nothing changed.
const STEP_CHARS = 120;
export function repairPlannedBeats(arc: StoryArc, facts: PlanFacts, act?: number): StoryArc {
  let changed = false;
  const beats = arc.beats.map((beat: ArcBeat) => {
    if ((act !== undefined && beat.act !== act) || beat.status === "done" || beat.status === "skipped" || beat.cardId) {
      return beat;
    }
    const steps = beat.waypoints ?? [];
    const kept = steps.filter((waypoint) => waypoint.done || !neverLands(stepFault(waypoint, facts)));
    if (steps.length && kept.length === steps.length) {
      return beat;
    }
    const itself: Waypoint = { kind: "narrative", text: beat.text.slice(0, STEP_CHARS), done: false };
    const own = kept.length ? kept : neverLands(stepFault(itself, facts)) ? [] : [itself];
    if (!own.length && !steps.length) {
      return beat;
    }
    changed = true;
    const { waypoints: _waypoints, ...rest } = beat;
    return own.length ? { ...rest, waypoints: own } : rest;
  });
  return changed ? { ...arc, beats } : arc;
}

// A villain, or a boss, who cannot be one: a player's own hero, or somebody the
// story has already buried. Read by the whole name, so that a hero called Rose
// leaves Rose Blackthorn to be the villain.
export function villainFactProblems(who: ReadonlyArray<string | undefined>, facts: Pick<PlanFacts, "heroes" | "gone">): string[] {
  const calls = heroCalls(facts.heroes).map(textKey);
  const names = [...new Map(who.flatMap((name) => (name && textKey(name) ? [[textKey(name), name] as const] : []))).values()];
  return names.flatMap((name) => {
    if (calls.includes(textKey(name)) || facts.heroes.some((hero) => hero.trim().includes(" ") && containsPhrase(name, hero))) {
      return [`${name} is a player's hero, and is never the villain or a boss. Name somebody of the world instead.`];
    }
    return facts.gone.some((gone) => !numbered(gone) && foeIsBoss(gone, name)) ? [`${name} is dead or gone, and does not come back as the villain or a boss. Name somebody else.`] : [];
  });
}

// Whether an opening act shows the table anything of who is behind it all: a
// name said, a mark, a servant. Compared as stems, since a name takes endings
// in half the table languages.
export function villainSignProblems(who: ReadonlyArray<string | undefined>, act: { beats: ReadonlyArray<{ text: string; waypoints?: ReadonlyArray<Pick<Waypoint, "text">> }>; events: readonly unknown[] }, language: TableLanguage): string[] {
  const names = who.filter((name): name is string => Boolean(name && nameTerms(name).length));
  if (!names.length) {
    return [];
  }
  const written = [...act.beats.flatMap((beat) => [beat.text, ...(beat.waypoints ?? []).map((step) => step.text)]), JSON.stringify(act.events)].join("\n");
  const said = new Set(stems(written, language));
  if (names.some((name) => nameTerms(name).some((term) => containsPhrase(written, term) || stems(term, language).some((stem) => said.has(stem))))) {
    return [];
  }
  return [`Nothing in the act points at ${names[0]}, who is behind the story. Give one beat or event a sign of them, by name: a servant, a mark, a victim, a rumor. They are not met or fought.`];
}
