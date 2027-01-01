import { containsPhrase, textKey } from "../language/text-logic.ts";
import { ARTICLE } from "./person-name-logic.ts";
import {
  antagonistName,
  currentAct,
  extractJsonObject,
  foeIsBoss,
  nameTerms,
  normalizeBoss,
  sameName,
  type LengthProfile,
  type PlannedBoss,
  type SagaPlan,
  type StoryArc,
} from "./arc-logic.ts";

// Who the story is against, and the long quest an epic campaign plays.
//
// Two campaigns were played from start to end on the longer settings. The
// longest one a lead could choose was one saga of six to eight acts, so a
// party that began at level 1 met its finale around level 8, where that
// choice means a story of many long sessions that ends near level 20. And
// the plan could leave out who was behind it all: one run's villain joined
// the party in the third act and the finale was against somebody the table
// had barely heard of.
//
// So every plan names its villain (one person, or a group with someone at its
// head) with a goal, a reason, the steps of their plan and who takes it up
// when they fall. And an epic campaign is one main quest in two to four
// parts. Each part is a saga of its own (arc-logic.ts), with its own trouble,
// its own acts and a lieutenant of the villain to beat, and the villain is
// met in the last. A saga is what the planner, the GM's prompt and the
// storage were built to hold, so the prompt of a table in its fifteenth act is
// the size of one in its first: only the part in play has acts, only the act
// in play has beats, and the parts ahead are a line each until the table gets
// there and they are written again from what it did.
//
// Pure: main-quest.ts asks the model and arc.ts runs it.

export type Villain = {
  name: string;
  kind: "person" | "group";
  // Who leads a group: whom the party faces in the end.
  face?: string;
  goal: string;
  reason: string;
  // Their plan, in order: what their side does somewhere while the party does
  // other things.
  steps: string[];
  // Who takes the plan up when the villain is beaten early.
  successor?: string;
  // Beaten before their time: the successor has the plan from here on.
  fallen?: true;
};

export type QuestPart = {
  part: number;
  // Safe to show the players, like an act's title.
  title: string;
  place?: string;
  goal: string;
  // Whom the part ends on. The villain, in the last one.
  boss: PlannedBoss | null;
  // How many acts it is planned to take.
  acts: number;
  status: "ahead" | "now" | "done";
};

export type MainQuest = { title: string; stakes: string; parts: QuestPart[]; finale: string; finaleBoss: PlannedBoss | null };

const MAX_PARTS = 4;
const MAX_PART_ACTS = 6;
const MIN_PART_ACTS = 3;
const MAX_LEVEL = 20;
const MAX_STEPS = 4;

const cut = (value: unknown, cap: number) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, cap);
const bare = (text: string) => text.replace(/[\s.;,:]+$/u, "");

// ---- the villain ----

// A villain as a planner writes it, or as one is stored. A bare line ("Vicar
// Osseth, who wants the god reborn"), which is all an older plan has, is read
// for its name and what follows it.
export function normalizeVillain(raw: unknown): Villain | null {
  if (typeof raw === "string") {
    return villainOfLine(raw);
  }
  const record = raw as Record<string, unknown> | null;
  if (!record || typeof record !== "object") {
    return null;
  }
  const name = cut(record.name, 80);
  if (!textKey(name)) {
    return null;
  }
  const face = cut(record.face, 80);
  const successor = cut(record.successor, 80);
  const kind = record.kind === "group" ? "group" : "person";
  return {
    name,
    kind,
    ...(kind === "group" && textKey(face) && textKey(face) !== textKey(name) ? { face } : {}),
    goal: bare(cut(record.goal, 160)),
    reason: bare(cut(record.reason, 160)),
    steps: (Array.isArray(record.steps) ? record.steps : []).map((step) => bare(cut(step, 140))).filter(Boolean).slice(0, MAX_STEPS),
    ...(textKey(successor) && !sameName(successor, name) ? { successor } : {}),
    ...(record.fallen === true ? { fallen: true as const } : {}),
  };
}

function villainOfLine(line: string): Villain | null {
  const name = antagonistName(line);
  if (!textKey(name)) {
    return null;
  }
  const rest = line.trim().slice(name.length).replace(/^[\s,;:(\u2013\u2014-]+/, "");
  return { name, kind: "person", goal: bare(cut(rest, 160)), reason: "", steps: [] };
}

// The villain as the one line every reader of `antagonist` knows: it opens on
// the name, which is where antagonistName looks for it.
export function villainLine(villain: Villain): string {
  const who = `${villain.name}${villain.face ? `, led by ${villain.face}` : ""}`;
  return `${who}${villain.goal ? `: ${villain.goal}.` : ""}${villain.reason ? ` Why: ${villain.reason}.` : ""}`.slice(0, 400);
}

// Whom the party meets in the end: the villain, or the one who leads them.
export const villainFace = (villain: Villain) => villain.face ?? villain.name;

// The villain a plan's new antagonist line names (a re-plot, an extension):
// the same one, their successor stepping up, or somebody new.
export function villainAfter(line: string, before: Villain | null | undefined): Villain | null {
  const next = villainOfLine(line);
  if (!before || !next) {
    return next;
  }
  if (sameName(next.name, before.name) || (before.face && sameName(next.name, before.face))) {
    // The same group, written with its next leader and without the last one.
    const handed = before.face && before.successor && containsPhrase(line, before.successor) && !containsPhrase(line, before.face);
    return handed ? villainFell(before) : before;
  }
  return { ...next, goal: next.goal || before.goal, reason: before.successor && sameName(next.name, before.successor) ? before.reason : "" };
}

// The villain once they are out of the story: their successor, who has the
// goal and the steps from here. A villain with nobody to follow them stays,
// marked, for the next plan to replace; so does one whose successor is among
// the dead, or stands with the party, already (`gone`).
export function villainFell(villain: Villain, gone: readonly string[] = []): Villain {
  const { successor, fallen: _fallen, ...rest } = villain;
  if (!successor || gone.some((name) => foeIsBoss(name, successor))) {
    return { ...rest, fallen: true };
  }
  // A group outlives whoever led it.
  return villain.kind === "group" ? { ...rest, face: successor } : { ...rest, name: successor };
}

// Whom a plan is no longer against, once play has beaten its antagonist: the
// person the party faces, by name. The villain's own face where the line is
// theirs, and whoever the line names where it is a part's own enemy.
export function beatenFace(arc: Pick<StoryArc, "antagonist" | "villain">): string {
  const name = antagonistName(arc.antagonist);
  return arc.villain && sameName(name, arc.villain.name) ? villainFace(arc.villain) : name;
}

// Whether one of these names is the villain's. Of a group it is the one who
// leads it: "Ashen Concord Acolyte" holds the group's name, and an acolyte cut
// down on the road is not the end of the Ashen Concord.
export function villainAmong(villain: Villain, names: readonly string[]): boolean {
  return villain.kind === "group" && !villain.face
    ? names.some((name) => textKey(name) === textKey(villain.name))
    : names.some((name) => foeIsBoss(name, villainFace(villain)));
}

// A group with somebody at its head. An epic run was against "The Tide-Singers
// of Eelpie", who had no leader to meet and a plan made of rules ("the island
// will not return until..."), and in three acts the table never heard of them
// (arc run 2027-01-01). Asked twice and still nobody, the plan's own people are
// looked through: whom it ends on, then who was to follow the one it lacks.
export function withFace(villain: Villain, finaleBoss: PlannedBoss | null | undefined): Villain {
  if (villain.kind !== "group" || villain.face || villain.fallen) {
    return villain;
  }
  const own = (name: string | undefined) => (name && !sameName(name, villain.name) && nameTerms(name).length ? name : "");
  const { successor, ...rest } = villain;
  const face = own(finaleBoss?.name) || own(successor);
  return face ? { ...rest, face, ...(successor && !sameName(successor, face) ? { successor } : {}) } : villain;
}

// Where the villain's plan does not reach. Each part of a quest has a step set
// in its place (`parts`); a saga has more acts than steps, so there it is the
// steps that are looked at, each for any of the acts' places.
function placelessSteps(villain: Villain, places: ReadonlyArray<string | undefined>, parts: boolean): string[] {
  const known = places.filter((place): place is string => Boolean(place && textKey(place)));
  if (!known.length) {
    return [];
  }
  return parts ? known.filter((place) => !villain.steps.some((step) => happensAt(step, place))) : villain.steps.filter((step) => !known.some((place) => happensAt(step, place)));
}

const happensAt = (step: string, place: string) => placeTerms(place).some((term) => containsPhrase(step, term));

// The words a place is known by: its names, or the whole of it where a planner
// wrote it with none ("the carved cliff-steps above the northern sea").
export function placeTerms(place: string): string[] {
  const named = place.split(/[,;:(\u2013\u2014]/u).flatMap((piece) => {
    const words = piece.trim().replace(ARTICLE, "");
    return nameTerms(piece).filter((term) => term !== textKey(words) || /^\p{Lu}\S*$/u.test(words));
  });
  return named.length ? [...new Set(named)] : textKey(place) ? [textKey(place)] : [];
}

// The step of the villain's plan that is under way: the one set where the
// story is now, else as they are spread over the acts of one saga, or over the
// parts of a main quest. `act`: the act asked about, where it is not the one in
// play.
export function villainStep(arc: StoryArc, act = currentAct(arc)): string {
  const steps = arc.villain?.steps ?? [];
  if (!steps.length || arc.villain?.fallen) {
    return "";
  }
  const quest = arc.mainQuest;
  const now = quest ? partNow(quest) : null;
  const place = (quest && now ? now.place : arc.saga?.sketches.find((sketch) => sketch.act === act)?.place) ?? "";
  const here = steps.find((step) => happensAt(step, place));
  if (here) {
    return here;
  }
  const [at, of] = quest && now ? [now.part - 1, quest.parts.length] : [act - 1, arc.saga?.plannedActs ?? 1];
  return steps[Math.min(steps.length - 1, Math.max(0, Math.floor((at * steps.length) / Math.max(1, of))))];
}

// ---- the quest's length ----

// The highest hero's level decides it. An act's end brings a hero to at least
// one level more (story-xp-logic.ts actMilestoneXp), so a quest that is to
// end near level 20 is about as many acts as there are levels left. A party
// that begins high still gets a quest, of two parts.
export function questSizes(level: number): number[] {
  const acts = Math.max(2 * MIN_PART_ACTS, MAX_LEVEL - Math.max(1, Math.round(level)));
  const parts = acts >= MAX_PARTS * MIN_PART_ACTS ? MAX_PARTS : acts >= 3 * MIN_PART_ACTS ? 3 : 2;
  return spread(acts, parts);
}

function spread(acts: number, parts: number): number[] {
  const each = Math.floor(acts / parts);
  return Array.from({ length: parts }, (_, index) => Math.min(MAX_PART_ACTS, Math.max(MIN_PART_ACTS, each + (index < acts % parts ? 1 : 0))));
}

// One part of the quest, as the saga planner is held to it.
export function partProfile(epic: LengthProfile, acts: number): LengthProfile {
  return { ...epic, minActs: acts, maxActs: acts, actsText: `exactly ${acts}`, subArcsText: "2 to 3" };
}

// ---- reading it ----

function normalizePart(raw: unknown, part: number): QuestPart | null {
  const record = raw as Record<string, unknown> | null;
  if (!record || typeof record !== "object") {
    return null;
  }
  const title = cut(record.title, 60);
  const goal = cut(record.goal, 220);
  if (!title || !goal) {
    return null;
  }
  const place = cut(record.place, 80);
  const acts = Math.round(Number(record.acts));
  return {
    part,
    title,
    ...(place ? { place } : {}),
    goal,
    boss: normalizeBoss(record.boss),
    acts: Number.isFinite(acts) && acts >= 1 ? Math.min(acts, 8) : MIN_PART_ACTS,
    status: record.status === "now" || record.status === "done" ? record.status : "ahead",
  };
}

const partsOf = (raw: unknown, max: number, from = 1) =>
  (Array.isArray(raw) ? raw : [])
    .flatMap((entry) => (entry && typeof entry === "object" ? [entry] : []))
    .slice(0, max)
    .flatMap((entry, index) => normalizePart(entry, from + index) ?? []);

// A stored quest; one that cannot be read leaves a story of one saga, which
// is what the arc is without it.
export function normalizeMainQuest(raw: unknown): MainQuest | null {
  const record = raw as Record<string, unknown> | null;
  if (!record || typeof record !== "object") {
    return null;
  }
  const title = cut(record.title, 80);
  const parts = partsOf(record.parts, MAX_PARTS).map((part, index) => ({ ...part, part: index + 1 }));
  if (!title || parts.length < 2) {
    return null;
  }
  return { title, stakes: cut(record.stakes, 400), parts, finale: cut(record.finale, 400), finaleBoss: normalizeBoss(record.finaleBoss) };
}

export const partNow = (quest: MainQuest): QuestPart | null => quest.parts.find((part) => part.status === "now") ?? null;

// The parts still to come. Any at all means that the end of the saga in play
// is not the end of the story.
export function partsAhead(arc: Pick<StoryArc, "mainQuest">): QuestPart[] {
  return arc.mainQuest?.parts.filter((part) => part.status === "ahead") ?? [];
}

// ---- writing it ----

export type QuestOutline = { quest: MainQuest; villain: Villain; premise: string };

// The outline reply (main-quest.ts QUEST_SYSTEM). `sizes`: how many acts each
// part gets, which is the server's to say. Null without a villain or with
// fewer than two parts, which is no quest; one that came back a part short is
// kept, with the acts spread over the parts it has.
export function parseQuestOutline(raw: string, sizes: readonly number[]): QuestOutline | null {
  const record = extractJsonObject(raw) as Record<string, unknown> | null;
  const villain = normalizeVillain(record?.villain);
  const parts = partsOf(record?.parts, sizes.length);
  const title = cut(record?.title, 80);
  const premise = cut(record?.premise, 600);
  if (!record || !villain || !title || !premise || parts.length < 2) {
    return null;
  }
  const acts = parts.length === sizes.length ? sizes : spread(sizes.reduce((sum, size) => sum + size, 0), parts.length);
  const last = parts.length - 1;
  const finaleBoss = normalizeBoss(record.finaleBoss) ?? parts[last].boss;
  return {
    premise,
    villain,
    quest: {
      title,
      stakes: cut(record.stakes, 400),
      finale: cut(record.finale, 400),
      finaleBoss,
      parts: parts.map((part, index) => ({ ...part, part: index + 1, acts: acts[index], status: index === 0 ? "now" : "ahead", ...(index === last ? { boss: finaleBoss } : {}) })),
    },
  };
}

// What is wrong with a quest's outline, in words its planner can act on.
export function questOutlineProblems(outline: QuestOutline, parts: number): string[] {
  const { quest, villain } = outline;
  const problems: string[] = [];
  if (quest.parts.length < parts) {
    problems.push(`The quest has ${quest.parts.length} parts. Write exactly ${parts}.`);
  }
  return [...problems, ...titleProblems("The quest", quest.title, villain), ...partProblems(quest.parts, villain), ...villainProblems(villain, quest)];
}

// A title the table reads at an act's end that gives away who is behind it.
function titleProblems(what: string, title: string, villain: Villain): string[] {
  const named = [villain.name, villain.face ?? ""].find((name) => nameTerms(name).some((term) => containsPhrase(title, term)));
  return named ? [`${what}'s title ("${title}") names ${named}, the villain. The players read it: write a title that gives nothing away.`] : [];
}

function partProblems(parts: readonly QuestPart[], villain: Villain): string[] {
  const problems: string[] = [];
  parts.forEach((part, index) => {
    const last = index === parts.length - 1;
    const boss = part.boss?.name ?? "";
    problems.push(...titleProblems(`Part ${part.part}`, part.title, villain));
    if (!last && boss && villainAmong(villain, [boss])) {
      problems.push(`Part ${part.part} ends on ${boss}, the villain. The villain is beaten in the last part only: end part ${part.part} on a lieutenant of theirs.`);
    }
    const twin = parts.slice(0, index).find((other) => boss && other.boss && sameName(other.boss.name, boss));
    if (twin) {
      problems.push(`Parts ${twin.part} and ${part.part} end on the same boss (${boss}). Each part has its own.`);
    }
    const neighbour = parts.slice(0, index).find((other) => part.place && other.place && sameName(other.place, part.place));
    if (neighbour) {
      problems.push(`Parts ${neighbour.part} and ${part.part} are set in the same place (${part.place}). Each part opens a new region.`);
    }
  });
  return problems;
}

// What a step is asked for again with. Nothing here can mend one, and a plan
// with such a step is still a plan (arc-plan-check.ts planWeight).
export const STEP_RULE = "A step is one thing the villain's people do in a place, by the place's name, so that whoever comes there sees or feels it. It is never a rule, a secret or a wish.";

// Whether the ending has anything to do with the villain. Read from their
// name, so an ending about something they caused has to say whose doing it is.
// A plan with no villain and nobody to fight in any act is a peaceful premise
// kept (issue 1321), and is not asked for one.
export function villainProblems(
  villain: Villain | null | undefined,
  ending: { finale: string; finaleBoss: PlannedBoss | null; sketches?: ReadonlyArray<{ boss: PlannedBoss | null; place?: string }>; parts?: ReadonlyArray<{ place?: string }> },
): string[] {
  if (!villain) {
    const peaceful = !ending.finaleBoss && ending.sketches?.length && ending.sketches.every((sketch) => !sketch.boss);
    return peaceful ? [] : [
      "The plan names no villain. Name the one person or group behind the story's trouble, with what they want, why, and the steps of their plan. Only a premise that rules one out goes without.",
    ];
  }
  const problems: string[] = [];
  if (!villain.goal || !villain.reason) {
    problems.push(`The villain (${villain.name}) needs both a goal and a reason for it.`);
  }
  if (villain.kind === "group" && !villain.face) {
    problems.push(`The villain (${villain.name}) is a group with nobody at its head. Write as face the one person who leads it, by name: somebody the party hears of, and can meet in the end.`);
  }
  if (villain.steps.length < 2) {
    problems.push(`The villain (${villain.name}) has no plan under way. Write 3 or 4 steps, in order, that they take while the party is busy elsewhere.`);
  } else {
    const nowhere = placelessSteps(villain, (ending.parts ?? ending.sketches ?? []).map((entry) => entry.place), Boolean(ending.parts)).map((line) => `"${line.slice(0, 80)}"`);
    if (nowhere.length) {
      problems.push(ending.parts ? `No step of the villain's plan happens in ${nowhere.join(", ")}. ${STEP_RULE}` : `Nothing in these steps of the villain's plan happens where an act is set: ${nowhere.join(", ")}. ${STEP_RULE}`);
    }
  }
  const told = `${ending.finale}\n${ending.finaleBoss?.name ?? ""}\n${ending.finaleBoss?.detail ?? ""}`;
  if (told.trim() && ![...nameTerms(villain.name), ...nameTerms(villain.face ?? "")].some((term) => containsPhrase(told, term))) {
    problems.push(`The finale has nothing to do with the villain (${villainFace(villain)}). It is won against them, or against something they caused: say so by name.`);
  }
  return problems;
}

// A plan written after its antagonist was beaten that still has them in it. A
// group may well go on; whoever led it does not.
export function beatenProblems(arc: Pick<StoryArc, "antagonist" | "villain" | "mainQuest">, antagonist: string, finaleBoss: PlannedBoss | null): string[] {
  const beaten = beatenFace(arc);
  const opposes = antagonistName(antagonist);
  const group = arc.villain?.kind === "group" && Boolean(arc.villain.face) && sameName(opposes, arc.villain.name);
  const kept = group ? containsPhrase(antagonist, beaten) : sameName(opposes, beaten);
  if (!beaten || (!kept && !(finaleBoss && foeIsBoss(finaleBoss.name, beaten)))) {
    return [];
  }
  const successor = partsAhead(arc).length ? "" : arc.villain?.successor;
  return [`${beaten} has been beaten and is out of the story: neither the antagonist nor the finaleBoss is ${beaten} any more. ${successor ? `${successor} takes the plan up: write them as the antagonist.` : "Name who or what the story has put in that place."}`];
}

// ---- one part, as a saga ----

// The rest of a part's plan put right: its last act ends on the part's own
// boss, and who it is against is that boss, or the villain in the last part.
// A small model shown the whole quest wrote the villain as every part's enemy,
// and a part whose enemy is the villain is a quest that ends there.
export function partPlanProblems(plan: Pick<SagaPlan, "sketches" | "finaleBoss">, quest: MainQuest, villain: Villain): string[] {
  const part = partNow(quest);
  const wanted = part?.boss?.name;
  if (!part || !wanted) {
    return [];
  }
  const problems: string[] = [];
  const last = part.part === quest.parts.length;
  if (!plan.finaleBoss || !sameName(plan.finaleBoss.name, wanted)) {
    problems.push(`This part ends on ${wanted}: make ${wanted} the last act's boss and the finaleBoss.`);
  }
  for (const sketch of plan.sketches.slice(0, -1)) {
    if (!last && sketch.boss && villainAmong(villain, [sketch.boss.name])) {
      problems.push(`Act ${sketch.act}'s boss is ${sketch.boss.name}, the villain of the whole quest, who is not fought before its last part. Give the act another boss.`);
    }
  }
  return problems;
}

export function settledPartRecord(record: Record<string, unknown>, quest: MainQuest, villain: Villain): Record<string, unknown> {
  const part = partNow(quest);
  if (!part) {
    return record;
  }
  const last = part.part === quest.parts.length;
  const { villain: _villain, ...rest } = record;
  const boss = part.boss;
  const own = boss ? `${boss.name}, who serves ${villain.name}${boss.detail ? `. ${boss.detail}` : ""}` : "";
  const written = cut(record.antagonist, 400);
  // With nobody left to be the villain, the part's own planner says who it is.
  const antagonist = last && !(villain.fallen && written) ? villainLine(villain) : boss && !(written && sameName(antagonistName(written), boss.name)) ? own : written;
  if (!boss) {
    return { ...rest, antagonist };
  }
  const acts = (Array.isArray(record.actPlan) ? record.actPlan : []).map((entry, index, all) => {
    const act = entry as Record<string, unknown> | null;
    const named = normalizeBoss(act?.boss)?.name ?? "";
    if (index === all.length - 1) {
      return named && sameName(named, boss.name) ? entry : { ...act, boss };
    }
    return !last && named && villainAmong(villain, [named]) ? { ...act, boss: null } : entry;
  });
  const finale = normalizeBoss(record.finaleBoss);
  return { ...rest, antagonist, actPlan: acts, finaleBoss: finale && sameName(finale.name, boss.name) ? finale : boss };
}

// ---- from one part to the next ----

// A quest whose part in play is over: the next one begins.
export function nextPartBegun(quest: MainQuest): MainQuest {
  const next = quest.parts.find((part) => part.status === "ahead");
  return {
    ...quest,
    parts: quest.parts.map((part) => ({ ...part, status: part === next ? "now" : part.status === "now" ? "done" : part.status })),
  };
}

export type QuestRevision = Pick<QuestOutline, "villain"> & { parts: QuestPart[]; stakes: string; finale: string; finaleBoss: PlannedBoss | null };

// The parts ahead written again from what the table did (main-quest.ts
// REVISE_SYSTEM). Null when the reply has no part to play.
export function parseQuestRevision(raw: string, ahead: readonly QuestPart[]): QuestRevision | null {
  const record = extractJsonObject(raw) as Record<string, unknown> | null;
  const villain = normalizeVillain(record?.villain);
  const parts = partsOf(record?.parts, ahead.length, ahead[0]?.part ?? 1);
  if (!record || !villain || !parts.length) {
    return null;
  }
  return { villain, parts, stakes: cut(record.stakes, 400), finale: cut(record.finale, 400), finaleBoss: normalizeBoss(record.finaleBoss) };
}

export function questRevisionProblems(revision: QuestRevision, ahead: readonly QuestPart[], gone: readonly string[]): string[] {
  const problems: string[] = [];
  if (revision.parts.length < ahead.length) {
    problems.push(`${revision.parts.length} parts are written. ${ahead.length} are still ahead: write each of them.`);
  }
  if (villainAmong(revision.villain, gone)) {
    problems.push(`${villainFace(revision.villain)} is dead, or stands with the party now, and is no longer the villain. Name who carries the plan on.`);
  }
  for (const part of revision.parts) {
    if (part.boss && gone.some((name) => foeIsBoss(name, part.boss!.name))) {
      problems.push(`Part ${part.part} ends on ${part.boss.name}, who is dead or stands with the party. End it on somebody else.`);
    }
  }
  return [...problems, ...partProblems(revision.parts, revision.villain), ...villainProblems(revision.villain, revision)];
}

// The quest and its villain once a part has been played: the parts ahead as
// they were revised (or as they stood, when nothing readable came back), sized
// again for the party's level now, and a villain who is still there to be
// one. `gone`: who is dead, or won over. `level`: the highest hero's.
export function questAfterPart(quest: MainQuest, villain: Villain, revision: QuestRevision | null, gone: readonly string[], level: number): { quest: MainQuest; villain: Villain } {
  const ahead = quest.parts.filter((part) => part.status === "ahead");
  const sizes = spread(Math.max(ahead.length * MIN_PART_ACTS, MAX_LEVEL - level), ahead.length);
  let foe = revision?.villain ?? villain;
  if (villainAmong(foe, gone) || foe.fallen) {
    foe = villainFell({ ...foe, successor: foe.successor ?? villain.successor }, gone);
  }
  const finaleBoss = revision?.finaleBoss ?? quest.finaleBoss;
  const stands = finaleBoss && !gone.some((name) => foeIsBoss(name, finaleBoss.name)) ? finaleBoss : foe.fallen ? null : { name: villainFace(foe), detail: foe.goal };
  const parts = ahead.map((part, index) => {
    const written = revision?.parts[index] ?? part;
    const boss = written.boss && !gone.some((name) => foeIsBoss(name, written.boss!.name)) ? written.boss : null;
    return { ...written, part: part.part, acts: sizes[index], status: "ahead" as const, boss: index === ahead.length - 1 ? stands : boss };
  });
  return {
    villain: foe,
    quest: {
      ...quest,
      stakes: revision?.stakes || quest.stakes,
      // An ending written against somebody who is gone is no ending.
      finale: revision?.finale || (sameName(villainFace(foe), villainFace(villain)) ? quest.finale : ""),
      finaleBoss: stands,
      parts: [...quest.parts.filter((part) => part.status !== "ahead"), ...parts],
    },
  };
}

// ---- how it is told ----

// The whole quest, for a planner: never the GM's own prompt, which is told
// the part in play (arc-logic.ts renderArcPrompt).
export function renderMainQuest(quest: MainQuest, villain: Villain | null | undefined): string {
  const mark = { done: "played", now: "NOW", ahead: "ahead" };
  return [
    `The main quest: "${quest.title}", in ${quest.parts.length} parts.${quest.stakes ? ` Stakes: ${quest.stakes}` : ""}`,
    villain ? renderVillain(villain) : "",
    ...quest.parts.map((part) => `Part ${part.part} [${mark[part.status]}], ${part.acts} acts: "${part.title}": ${part.goal}${part.place ? ` | region: ${part.place}` : ""}${part.boss ? ` | ends on: ${part.boss.name}${part.boss.detail ? ` (${part.boss.detail})` : ""}` : ""}`),
    quest.finale ? `Finale of the whole quest, in part ${quest.parts.length} only: ${quest.finale}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function renderVillain(villain: Villain): string {
  return [
    `The villain: ${villainLine(villain)}`,
    villain.fallen ? "They are out of the story now, and somebody else has to carry their plan on." : "",
    villain.steps.length ? `Their plan, in order: ${villain.steps.map((step, index) => `${index + 1}. ${step}`).join("; ")}.` : "",
    villain.successor ? `If they fall early, ${villain.successor} carries it on.` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
