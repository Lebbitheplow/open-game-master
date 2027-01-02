import type { Locale } from "../../../lib/i18n/translate.ts";
// The quick-build engine: one set of rules that picks for the player when
// they ask, and only then. The quiz (QuickBuildQuiz.tsx) asks four questions
// and turns the answers into a class, a species and a background; "Fill
// what's left" and "Pick for me" hand the builder's empty slots to the same
// rules. Every pick it makes is one the builder could have made by hand,
// checked by the same gates the save runs (submit.ts), and it never touches
// a slot the player already filled.
//
// The fill runs in rounds. A round reads the builder as it stands (the
// fields and what useBuilderDerived made of them) and fills what it can
// see: the class, species and background first, then everything those
// open (skills, languages, spells, the subclass), then what the subclass
// opens. The caller re-derives between rounds and stops when a round fills
// nothing. Pure, for scripts/test-quick-build.mjs.
//
// It reuses the builder's own suggestions wherever they exist: the class's
// score order (#330, classAbilities.ts), the class skills' "Suggest the
// rest" (playstyles.ts), the spell step's starter spells, and a companion's
// improvements and spell ranking (src/lib/srd/companion-build.ts).
import { asiPickAmount } from "@/lib/srd/race-asi";
import { ALL_SKILLS, STANDARD_LANGUAGES } from "@/lib/content/mechanics";
import { textKey } from "@/lib/language/text-logic";
import { featChoice, withFeatChoice, type Ability, type AsiChoice } from "@/lib/schemas/sheet";
import { skillLabel } from "@/lib/srd";
import { companionImprovements, preferredSpellOrder } from "@/lib/srd/companion-build";
import { authoredFeatDesc } from "@/lib/srd/feat-effects";
import type { FeatChoices } from "@/lib/srd/feat-grants";
import { FIGHTING_STYLES, type FightingStyleId } from "@/lib/srd/feature-effects";
import { expertiseAllowed, expertiseSlotsFor, subclassLevelFor, subclassNamesFor } from "@/lib/srd/features";
import { optionFeatureName, optionReqProblem, picksFromSpellbook } from "@/lib/srd/options";
import { racialFeatCount } from "@/lib/srd/race-id";
import { DRACONIC_ANCESTRIES, findDraconicAncestry, repeatedGrants, takesDraconicAncestry } from "@/lib/srd/racial-grants";
import { racialCantripsOf } from "@/lib/srd/racial-cantrips";
import { pickedVariant, withSpeciesVariant } from "@/lib/content/species-variants";
import { checklistSpell, checklistSpellsOn, spellLevelOf } from "@/lib/srd/spell-lists";
import { thirdCasterAnySchoolPicks, thirdCasterSchools } from "@/lib/srd/third-caster";
import { classRoles, type ClassRole } from "@/lib/srd/class-roles";
import { spellClassFor } from "@/lib/classes";
import { builderCasting } from "./casting";
import { fillFeatPicks, type FeatFillFacts, type HeldTraining } from "./fillFeatPicks";
import { abilityPriority, poolSlotsFor, standardFor } from "./classAbilities";
import { rollHeroName } from "./heroNames";
import { EASY_CLASSES, PLAYSTYLES, fillClassSkills, type PlaystyleId } from "./playstyles";
import { TARGET_WORDS } from "./owed";
import { spellOnSavedList } from "./spellSupply";
import { bonusLanguageCount, srdClass, type BlockerTarget } from "./submit";
import type { BuilderDerived } from "./useBuilderDerived";
import type { BackgroundOption, ClassOption, RaceOption } from "./useBuilderOptions";
import type { BuilderDraftFields } from "./useBuilderState";

const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];

// ---- the quiz ----

// The first question's answers are the class step's playstyle picker's
// (playstyles.ts): one set of words for a job, wherever it is asked.
export type QuizRole = PlaystyleId;
export type QuizMethod = "weapons" | "magic" | "mix";
export type QuizSource = "study" | "faith" | "nature" | "born" | "bargain" | "music";
export type QuizOutside = "talk" | "explore" | "lore" | "door";
export type QuizAnswers = { role: QuizRole; method: QuizMethod; source?: QuizSource; outside: QuizOutside };

// The four questions, in the words agreed on 2026-10-15
// (brainstorms/2026-10-14-character-builder/quick-build-design.md). The DM's
// quick companion asks the first one about the party.
export const QUIZ_ROLES: ReadonlyArray<{ id: QuizRole; label: string; tag?: string; roles: ClassRole[] }> = PLAYSTYLES;
export const QUIZ_METHODS: ReadonlyArray<{ id: QuizMethod; label: string }> = [
  { id: "weapons", label: "Weapons" },
  { id: "magic", label: "Magic" },
  { id: "mix", label: "A mix" },
];
// Each source is the spell list it means; a world's or a workshop's class
// borrows one of these lists (spellClassFor).
export const QUIZ_SOURCES: ReadonlyArray<{ id: QuizSource; label: string; lists: string[] }> = [
  { id: "study", label: "Study", lists: ["wizard"] },
  { id: "faith", label: "Faith", lists: ["cleric", "paladin"] },
  { id: "nature", label: "Nature", lists: ["druid", "ranger"] },
  { id: "born", label: "Born with it", lists: ["sorcerer"] },
  { id: "bargain", label: "A bargain", lists: ["warlock"] },
  { id: "music", label: "Music and charm", lists: ["bard"] },
];
// Outside a fight: the backgrounds that fit, best first, and the skills the
// class skills lean to.
export const QUIZ_OUTSIDE: ReadonlyArray<{ id: QuizOutside; label: string; backgrounds: string[]; skills: string[] }> = [
  { id: "talk", label: "Talks their way through", backgrounds: ["charlatan", "noble", "guild_artisan", "acolyte"], skills: ["persuasion", "deception", "insight", "intimidation", "performance"] },
  { id: "explore", label: "Explores and tracks", backgrounds: ["outlander", "folk_hero", "urchin"], skills: ["survival", "perception", "stealth", "nature", "athletics", "animal_handling"] },
  { id: "lore", label: "Knows the lore", backgrounds: ["sage", "hermit", "acolyte"], skills: ["arcana", "history", "religion", "investigation", "nature", "insight"] },
  { id: "door", label: "Kicks the door in", backgrounds: ["soldier", "folk_hero", "criminal"], skills: ["athletics", "intimidation", "perception", "acrobatics"] },
];

// The quiz asks where magic comes from only of someone who answered Magic.
export function asksSource(method: QuizMethod | undefined): boolean {
  return method === "magic";
}

// One suggested character's starting points: the rest is the fill's.
export type BuildSeed = { classId: string; raceId: string; backgroundId: string };

type Offered = {
  classes: readonly ClassOption[];
  // The classes the table's setting recommends (the class picker's first
  // tier), when it has one.
  recommended?: ReadonlySet<string>;
  races: readonly RaceOption[];
  backgrounds: readonly BackgroundOption[];
};

const sameKey = (left: string, right: string) => {
  const key = (value: string) => textKey(value).replace(/[^\p{L}\p{M}]/gu, "");
  return key(left) === key(right);
};

// How well a class answers the quiz. The roles are the class's own
// (src/lib/srd/class-roles.ts); weapons or magic is its caster type; the
// source is the spell list it casts from.
function classScore(klass: ClassOption, answers: QuizAnswers, recommended?: ReadonlySet<string>): number {
  const wanted = QUIZ_ROLES.find((entry) => entry.id === answers.role)?.roles ?? [];
  const { roles } = classRoles(klass);
  // The job counts once: a class that is both Support and Control answers
  // "help the team, control the battlefield" no better than one that is
  // Support first.
  const at = roles.findIndex((role) => wanted.includes(role));
  let score = at === 0 ? 4 : at > 0 ? 3 : 0;
  const caster = klass.casterType;
  const fullMagic = caster === "full" || caster === "pact";
  const someMagic = caster === "half" || caster === "artificer";
  if (answers.method === "weapons") score += caster === "none" ? 3 : someMagic ? 1 : -3;
  if (answers.method === "magic") score += fullMagic ? 3 : someMagic ? 0 : -4;
  if (answers.method === "mix") score += someMagic ? 3 : fullMagic ? 1 : -1;
  if (answers.source && asksSource(answers.method)) {
    const lists = QUIZ_SOURCES.find((entry) => entry.id === answers.source)?.lists ?? [];
    // A workshop class with a list of its own names its own id here, which
    // answers no source: its spells are its author's, not a published
    // class's (issue #833).
    const list = klass.spellListFrom ?? spellClassFor(klass.id);
    if (lists.includes(list)) score += 5;
  }
  if (EASY_CLASSES.has(klass.id)) score += 0.5;
  // The usual first character for the job, in the playstyle picker's order
  // (playstyles.ts): a fighter before a barbarian for the front line.
  const usual = PLAYSTYLES.find((style) => style.id === answers.role)?.first ?? [];
  if (usual.includes(klass.id)) score += 0.3 - usual.indexOf(klass.id) * 0.05;
  // Between two that answer alike: the setting's own class at a table that
  // has one, the core book's anywhere else.
  if (recommended?.size) {
    if (recommended.has(klass.id)) score += 1;
  } else if (srdClass(klass)) {
    score += 0.75;
  }
  return score;
}

// The weight each place in a class's score order carries: the first
// ability matters most, the last not at all.
const RANK_WEIGHT = [3, 2, 1, 0.4, 0.2, 0];

// How well a species' bonus fits a class: its fixed bumps on the abilities
// the class leans on, and its free bumps placed on the best of them.
export function raceFit(race: RaceOption, klass: ClassOption): number {
  const order = abilityPriority(klass);
  const weight = (ability: Ability) => RANK_WEIGHT[order.indexOf(ability)] ?? 0;
  let score = 0;
  for (const [ability, bonus] of Object.entries(race.asi)) {
    score += (bonus ?? 0) * weight(ability as Ability);
  }
  if (race.asiChoice) {
    const free = order.filter((ability) => !(race.asi[ability] ?? 0) && (!race.asiChoice?.from || race.asiChoice.from.includes(ability)));
    free.slice(0, race.asiChoice.count).forEach((ability, index) => {
      score += asiPickAmount(race.asiChoice!, index) * weight(ability);
    });
  }
  return score;
}

// A species that asks for a feat (the variant human) is a heavier first
// character; one that grants a skill the player already chose would take it
// back, so the fill passes it over.
function racePenalty(race: RaceOption, taken: ReadonlySet<string>): number {
  let penalty = racialFeatCount(race.id) > 0 ? 1.5 : 0;
  if ((race.skills ?? []).some((skill) => taken.has(skill))) penalty += 20;
  return penalty;
}

export function bestRace(
  races: readonly RaceOption[],
  klass: ClassOption,
  taken: ReadonlySet<string> = new Set(),
  skip: ReadonlySet<string> = new Set(),
): RaceOption | undefined {
  return races
    .map((race, index) => ({ race, index, score: raceFit(race, klass) - racePenalty(race, taken) }))
    .filter((entry) => !skip.has(entry.race.id))
    .sort((a, b) => b.score - a.score || a.index - b.index)[0]?.race;
}

// The background for an answer: the ones the answer names, matched by id or
// name (a content pack writes "folk-hero"), then any whose skills fit it.
export function bestBackground(
  backgrounds: readonly BackgroundOption[],
  outside: QuizOutside | undefined,
  klass?: ClassOption,
): BackgroundOption | undefined {
  const answer = QUIZ_OUTSIDE.find((entry) => entry.id === outside);
  for (const wanted of answer?.backgrounds ?? []) {
    const found = backgrounds.find((entry) => sameKey(entry.id, wanted) || sameKey(entry.name, wanted));
    if (found) return found;
  }
  // No answer (a fill), or none of its backgrounds on offer: the one whose
  // skills overlap the answer's, or the class's own list, the most.
  const leaning = answer?.skills ?? klass?.skillChoices.from ?? [];
  return backgrounds
    .map((entry, index) => ({ entry, index, score: entry.skills.filter((skill) => leaning.includes(skill)).length }))
    .sort((a, b) => b.score - a.score || a.index - b.index)[0]?.entry;
}

// The suggested character and a second choice: the two classes that answer
// best, each with the species whose bonus fits it and the background the
// last answer named. Fewer than two classes on offer gives fewer seeds.
export function suggestBuilds(answers: QuizAnswers, offered: Offered): BuildSeed[] {
  const ranked = offered.classes
    .map((klass, index) => ({ klass, index, score: classScore(klass, answers, offered.recommended) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, 2);
  return ranked.flatMap(({ klass }) => {
    const race = bestRace(offered.races, klass);
    const background = bestBackground(offered.backgrounds, answers.outside, klass);
    return race && background ? [{ classId: klass.id, raceId: race.id, backgroundId: background.id }] : [];
  });
}

// ---- the fill ----

// One pick the engine made, as the read-back says it: what kind of pick,
// which one, and where it is made by hand ("Change" goes there).
export type FilledPick = { target: BlockerTarget; label: string; value: string; ref?: { kind: "classes" | "species" | "backgrounds"; id: string; name: string }; spells?: { names: string[]; className?: string } };

export type FillContext = {
  // The caller's translator (home/types.ts agoLabel pattern): the filled
  // picks' labels read in the reader's language.
  t: (key: string, vars?: Record<string, string | number>) => string;
  // The reader's locale, for the skills' official names.
  locale?: Locale;
  fields: BuilderDraftFields;
  derived: BuilderDerived;
  race: RaceOption | undefined;
  klass: ClassOption | undefined;
  background: BackgroundOption | undefined;
  // What the builder offers (its pickers' rows, a table's own included).
  offered: Offered;
  // The subclasses offered for the chosen class; the bundled ones by
  // default.
  subclasses?: string[];
  // Improvement slots an edited character already took in play.
  asiTakenInPlay?: boolean[];
  // The quiz's answers, which lean the skills and the background.
  answers?: QuizAnswers;
  // The spells the spell step offers this class (useSpellPool: the content
  // pack's list, a table's own spells among them). The bundled checklist
  // stands in until it arrives.
  spellPool?: ReadonlyArray<{ name: string; level: number }>;
  // Only these slots ("Pick for me" on one card); every open slot when
  // absent.
  only?: BlockerTarget[];
  rng?: () => number;
};

export type FillRound = { patch: Partial<BuilderDraftFields>; filled: FilledPick[] };

// A skill's name in the reader's language (the official French words where
// the dictionaries carry them), the English row standing in.
const skillName = (id: string, locale: Locale = "en") => skillLabel(id, locale);
const has = (list: readonly string[], name: string) => list.some((entry) => textKey(entry) === textKey(name));

// Fills a slot-indexed list's blanks (and the slots past its end) from the
// candidates, keeping every pick already made where it is.
function fillSlots(current: readonly string[], count: number, candidates: readonly string[]): { next: string[]; added: string[] } {
  const next = Array.from({ length: Math.max(count, current.length) }, (_, index) => current[index] ?? "");
  const added: string[] = [];
  const pool = candidates.filter((entry) => !has(next.filter(Boolean), entry));
  for (let index = 0; index < count; index += 1) {
    if (next[index]) continue;
    const pick = pool.shift();
    if (!pick) break;
    next[index] = pick;
    added.push(pick);
  }
  return { next, added };
}

// The skills a pick may go to, most useful first: the quiz's lean, the
// class's own list, then the rest; never one already held.
function skillOrder(ctx: FillContext, held: ReadonlySet<string>, from: readonly string[] = ALL_SKILLS): string[] {
  const lean = QUIZ_OUTSIDE.find((entry) => entry.id === ctx.answers?.outside)?.skills ?? [];
  const ordered = [...lean, ...(ctx.klass?.skillChoices.from ?? []), ...ALL_SKILLS];
  return [...new Set(ordered)].filter((skill) => from.includes(skill) && !held.has(skill));
}

// The same order for a pick that is not the class's own (a species', a
// background's, a feat's), with the class's list held back while the class
// still has picks to make: only as many of its skills come early as the
// class can spare. Leading with the class's list starved it: a half-elf
// cleric's two free skills took History and Medicine after an Acolyte's
// Insight and Religion, and the cleric (SRD 5.1: "Choose two from History,
// Insight, Medicine, Persuasion, and Religion") was left one to pick two from.
export function skillOrderSparingClass(
  order: readonly string[],
  held: ReadonlySet<string>,
  klassSkills: { from: readonly string[]; count: number } | undefined,
  classChosen: number,
): string[] {
  const need = klassSkills ? klassSkills.count - classChosen : 0;
  if (!klassSkills || need <= 0) {
    return [...order];
  }
  let spare = Math.max(0, klassSkills.from.filter((skill) => !held.has(skill)).length - need);
  const early: string[] = [];
  const late: string[] = [];
  for (const skill of order) {
    if (!klassSkills.from.includes(skill)) {
      early.push(skill);
    } else if (spare > 0) {
      spare -= 1;
      early.push(skill);
    } else {
      late.push(skill);
    }
  }
  return [...early, ...late];
}

// A feat the fill may hand a variant human: one with no prerequisite and
// nothing more to pick.
const PLAIN_FEATS = ["Alert", "Tough"];

// One round of the fill: every open slot the builder can see now, filled
// once. The patch holds only fields that changed, and only blanks in them.
export function fillRound(ctx: FillContext): FillRound {
  const { fields, derived, offered } = ctx;
  const wants = (target: BlockerTarget) => !ctx.only || ctx.only.includes(target);
  const patch: Partial<BuilderDraftFields> = {};
  const filled: FilledPick[] = [];
  const note = (target: BlockerTarget, value: string, label = ctx.t(TARGET_WORDS[target]), spells?: FilledPick["spells"], ref?: FilledPick["ref"]) => filled.push({ target, label, value, ...(spells ? { spells } : {}), ...(ref ? { ref } : {}) });

  // The three big choices, in the order they lean on each other: the class
  // decides which species fits, the answers which background.
  let klass = ctx.klass;
  if (!klass && wants("class")) {
    klass = offered.classes.find((entry) => EASY_CLASSES.has(entry.id)) ?? offered.classes[0];
    if (klass) {
      patch.classId = klass.id;
      note("class", klass.name, undefined, undefined, { kind: "classes", id: klass.id, name: klass.name });
    }
  }
  if (!ctx.race && wants("race") && klass) {
    const taken = new Set([...fields.chosenSkills, ...fields.backgroundSkills, ...(ctx.background?.skills ?? [])]);
    const race = bestRace(offered.races, klass, taken);
    if (race) {
      patch.raceId = race.id;
      note("race", race.name, undefined, undefined, { kind: "species", id: race.id, name: race.name });
    }
  }
  if (!ctx.background && wants("background")) {
    const background = bestBackground(offered.backgrounds, ctx.answers?.outside, klass);
    if (background) {
      patch.backgroundId = background.id;
      note("background", background.name, undefined, undefined, { kind: "backgrounds", id: background.id, name: background.name });
    }
  }
  // Scores are placed by the class's order (#330) once there is a class,
  // and only when none is placed yet: the standard array, or a thrown pool.
  const noScores = Object.values(fields.scores).every((score) => score === null);
  if (noScores && klass && wants("scores")) {
    if (fields.method === "roll" && fields.rollPool?.length === 6) {
      const slots = poolSlotsFor(klass, fields.rollPool.map((entry) => entry.total));
      patch.rollSlots = slots;
      patch.scores = Object.fromEntries(
        Object.entries(slots).map(([ability, slot]) => [ability, fields.rollPool![slot].total]),
      ) as BuilderDraftFields["scores"];
    } else if (fields.method !== "pointbuy") {
      patch.method = "standard";
      patch.scores = standardFor(klass, STANDARD_ARRAY);
    } else {
      // Point buy with nothing spent: the standard array costs exactly the
      // 27-point budget, so it is a legal buy too.
      patch.scores = standardFor(klass, STANDARD_ARRAY);
    }
    const order = abilityPriority(klass);
    note("scores", ctx.t("highest in {first}, then {second}", { first: ({ "str": ctx.t("Strength"), "dex": ctx.t("Dexterity"), "con": ctx.t("Constitution"), "int": ctx.t("Intelligence"), "wis": ctx.t("Wisdom"), "cha": ctx.t("Charisma") } as Record<string, string>)[order[0]] ?? String(order[0]), second: ({ "str": ctx.t("Strength"), "dex": ctx.t("Dexterity"), "con": ctx.t("Constitution"), "int": ctx.t("Intelligence"), "wis": ctx.t("Wisdom"), "cha": ctx.t("Charisma") } as Record<string, string>)[order[1]] ?? String(order[1]) }));
  }
  if (!fields.name.trim() && wants("name")) {
    const race = ctx.race ?? offered.races.find((entry) => entry.id === patch.raceId);
    if (race) {
      const name = rollHeroName({ locale: ctx.locale, raceId: race.id, raceName: race.name, rng: ctx.rng });
      patch.name = name;
      note("name", name);
    }
  }
  // Everything else waits for the round after the big three exist, so it
  // reads what useBuilderDerived made of them.
  if (!ctx.klass || !ctx.race || !ctx.background) {
    return { patch, filled };
  }
  let race = withSpeciesVariant(ctx.race, fields.racialVariant);
  const background = ctx.background;
  klass = ctx.klass;

  // Every skill held, the subclass's and the feats' picks among them
  // (derived.expertiseSkills, what the save counts): from the class's,
  // background's and race's alone, a Lore bard's species pick took Arcana
  // the college already gave, and "Pick for me" on the expertise dropped
  // the picks made on the college's skills.
  const proficient = new Set(derived.expertiseSkills ?? derived.proficientSkills);
  const languages = new Set(derived.training.languages.map((language) => textKey(language)));
  const tools = new Set((derived.training.tools ?? []).map((tool) => textKey(tool)));
  // A pick that is not the class's own spares the class's list while the
  // class still has picks to make (skillOrderSparingClass).
  const classSkills = klass?.skillChoices?.count ? klass.skillChoices : undefined;
  const freeSkillOrder = (held: ReadonlySet<string>, from: readonly string[] = ALL_SKILLS) =>
    skillOrderSparingClass(skillOrder(ctx, held, from), held, classSkills, (patch.chosenSkills ?? fields.chosenSkills).filter(Boolean).length);

  // The species' own choice first, the list's first option: the picks below
  // read the race with it, so none lands on what it already gives.
  if (race.variants && !pickedVariant(race) && wants("variant")) {
    const pick = race.variants.options[0];
    patch.racialVariant = pick.id;
    note("variant", pick.name, race.variants.label);
    race = withSpeciesVariant(race, pick.id);
    pick.skills?.forEach((skill) => proficient.add(skill));
    pick.languages?.forEach((language) => languages.add(textKey(language)));
    pick.tools?.forEach((tool) => tools.add(textKey(tool)));
  }

  // The background's own skill pick.
  if (background.skillChoice && wants("backgroundSkills")) {
    const { next, added } = fillSlots(fields.backgroundSkills, background.skillChoice.count, freeSkillOrder(proficient, background.skillChoice.from));
    if (added.length) {
      patch.backgroundSkills = next;
      added.forEach((skill) => proficient.add(skill));
      note("backgroundSkills", added.map((skill) => skillName(skill, ctx.locale)).join(", "));
    }
  }

  // The species' picks.
  const languageCount = bonusLanguageCount(race, background);
  if (languageCount > 0 && wants("languages")) {
    const next = Array.from({ length: Math.max(languageCount, fields.bonusLanguages.length) }, (_, index) => fields.bonusLanguages[index] ?? "");
    const added: string[] = [];
    const spoken = new Set([...race.languages, ...(background.knownLanguages ?? []), ...next.filter(Boolean)].map((language) => textKey(language)));
    for (let index = 0; index < languageCount; index += 1) {
      if (next[index]) continue;
      const from = race.languageChoice && index < race.languageChoice.count ? race.languageChoice.from : STANDARD_LANGUAGES;
      const pick = from.find((language) => !spoken.has(textKey(language)));
      if (!pick) continue;
      next[index] = pick;
      spoken.add(textKey(pick));
      added.push(pick);
    }
    if (added.length) {
      patch.bonusLanguages = next;
      note("languages", added.join(", "));
    }
  }
  if (race.asiChoice && wants("racialAsi")) {
    const choice = race.asiChoice;
    const candidates = abilityPriority(klass).filter(
      (ability) => !(race.asi[ability] ?? 0) && (!choice.from || choice.from.includes(ability)),
    );
    const { next, added } = fillSlots(fields.racialAsi, choice.count, candidates);
    if (added.length) {
      patch.racialAsi = next as Array<Ability | "">;
      note("racialAsi", added.map((ability) => ({ "str": ctx.t("Strength"), "dex": ctx.t("Dexterity"), "con": ctx.t("Constitution"), "int": ctx.t("Intelligence"), "wis": ctx.t("Wisdom"), "cha": ctx.t("Charisma") } as Record<string, string>)[ability] ?? String(ability)).join(", "));
    }
  }
  if (race.skillChoice && wants("racialSkills")) {
    const from = race.skillChoice.from?.length ? race.skillChoice.from : ALL_SKILLS;
    const { next, added } = fillSlots(fields.racialSkills, race.skillChoice.count, freeSkillOrder(proficient, from));
    if (added.length) {
      patch.racialSkills = next;
      added.forEach((skill) => proficient.add(skill));
      note("racialSkills", added.map((skill) => skillName(skill, ctx.locale)).join(", "));
    }
  }
  if (race.trainingChoice && (fields.racialTraining ?? []).filter(Boolean).length < race.trainingChoice.count && wants("racialTraining")) {
    const held = (fields.racialTraining ?? []).filter(Boolean);
    const added = freeSkillOrder(proficient, ALL_SKILLS).filter((skill) => !held.includes(skill)).slice(0, race.trainingChoice.count - held.length);
    if (added.length) {
      patch.racialTraining = [...held, ...added];
      note("racialTraining", added.map((skill) => skillName(skill, ctx.locale)).join(", "));
    }
  }
  if (race.expertiseChoice && !fields.racialExpertise && wants("racialExpertise")) {
    const pick = [...(patch.racialTraining ?? fields.racialTraining ?? []), ...(race.skills ?? [])].find((entry) => (ALL_SKILLS as readonly string[]).includes(entry));
    if (pick) {
      patch.racialExpertise = pick;
      note("racialExpertise", skillName(pick, ctx.locale));
    }
  }
  if (race.weaponChoice && (fields.racialWeapons ?? []).filter(Boolean).length < race.weaponChoice.count && wants("racialWeapons")) {
    const held = (fields.racialWeapons ?? []).filter(Boolean);
    const added = race.weaponChoice.from.filter((weapon) => !held.includes(weapon)).slice(0, race.weaponChoice.count - held.length);
    if (added.length) {
      patch.racialWeapons = [...held, ...added];
      note("racialWeapons", added.join(", "));
    }
  }
  if (race.toolChoice && !fields.racialTool && wants("racialTool")) {
    const pick = race.toolChoice.from.find((tool) => !tools.has(textKey(tool)) && !has(fields.toolPicks, tool));
    if (pick) {
      patch.racialTool = pick;
      // Held from here on, so the open tool grants below pick another.
      tools.add(textKey(pick));
      note("racialTool", pick);
    }
  }
  // Every cantrip the race offers, each a different spell and none the
  // class already took.
  const racialPicked = racialCantripsOf({ cantrips: fields.racialCantrips });
  if (race.cantripChoice && racialPicked.length < race.cantripChoice.count && wants("racialCantrip")) {
    const known = new Set([...fields.cantrips, ...racialPicked].map((name) => textKey(name)));
    const added: string[] = [];
    for (const spell of preferredSpellOrder(checklistSpellsOn(race.cantripChoice.list).filter((entry) => entry.level === 0))) {
      if (racialPicked.length + added.length >= race.cantripChoice.count) break;
      if (known.has(textKey(spell.name))) continue;
      known.add(textKey(spell.name));
      added.push(spell.name);
    }
    if (added.length) {
      patch.racialCantrips = [...racialPicked, ...added];
      note("racialCantrip", added.join(", "));
    }
  }
  if (takesDraconicAncestry(race.id) && !findDraconicAncestry(fields.racialAncestry) && wants("ancestry")) {
    const pick = DRACONIC_ANCESTRIES[0];
    patch.racialAncestry = pick.id;
    note("ancestry", pick.dragon);
  }
  const racialFeats = racialFeatCount(race.id);
  if (racialFeats > fields.feats.length && wants("racialFeat")) {
    const pick = PLAIN_FEATS.find((feat) => !has(fields.feats, feat) && authoredFeatDesc(feat));
    if (pick) {
      patch.feats = [...fields.feats, pick];
      note("racialFeat", pick);
    }
  }
  const repeats = repeatedGrants(background.skills, race.skills).length;
  if (repeats && wants("repeatSkills")) {
    const { next, added } = fillSlots(fields.repeatSkills, repeats, freeSkillOrder(proficient));
    if (added.length) {
      patch.repeatSkills = next;
      added.forEach((skill) => proficient.add(skill));
      note("repeatSkills", added.map((skill) => skillName(skill, ctx.locale)).join(", "));
    }
  }

  // The class's picks, for every class with a count: the save asks them of
  // a core or setting class (submit.ts classSkillsRequired), and a hero
  // built for a workshop class still takes them. Filled for core classes alone, a
  // drafted netrunner or detective carried no class skills at all, and a
  // detective from 10th level could not be drafted, its four expertise
  // picks having two skills to double.
  if (wants("classSkills") && klass.skillChoices?.count && fields.chosenSkills.length < klass.skillChoices.count) {
    const lean = QUIZ_OUTSIDE.find((entry) => entry.id === ctx.answers?.outside)?.skills ?? [];
    const granted = new Set([...proficient].filter((skill) => !fields.chosenSkills.includes(skill)));
    const leaning = lean.filter((skill) => klass!.skillChoices.from.includes(skill) && !granted.has(skill) && !fields.chosenSkills.includes(skill));
    const next = fillClassSkills({
      classId: klass.id,
      from: klass.skillChoices.from,
      count: klass.skillChoices.count,
      chosen: [...fields.chosenSkills, ...leaning].slice(0, klass.skillChoices.count),
      granted,
    });
    const added = next.filter((skill) => !fields.chosenSkills.includes(skill));
    if (added.length) {
      patch.chosenSkills = next;
      added.forEach((skill) => proficient.add(skill));
      note("classSkills", added.map((skill) => skillName(skill, ctx.locale)).join(", "));
    }
  }
  if (wants("tools")) {
    const picks = [...fields.toolPicks];
    const added: string[] = [];
    derived.toolGrants.choices.forEach((choice, index) => {
      let left = derived.toolGrants.left[index];
      for (const tool of choice.from) {
        if (left <= 0) break;
        if (tools.has(textKey(tool)) || has(picks, tool)) continue;
        picks.push(tool);
        added.push(tool);
        tools.add(textKey(tool));
        left -= 1;
      }
    });
    if (added.length) {
      patch.toolPicks = picks;
      note("tools", added.join(", "));
    }
  }
  const pickLevel = subclassLevelFor(klass.id);
  // At the first class's own levels. A class taken after it picks its own
  // subclass by hand in the whole build (the quick build stays single-class,
  // backlog F9); the level-up sheet, which names it, has it filled below.
  if (pickLevel !== null && (derived.primaryLevel ?? derived.effectiveLevel) >= pickLevel && !fields.subclass.trim() && wants("subclass")) {
    const pick = (ctx.subclasses ?? []).find(Boolean) ?? subclassNamesFor(klass.id)[0];
    if (pick) {
      patch.subclass = pick;
      note("subclass", pick);
    }
  }
  if (ctx.only?.includes("multiclass")) {
    const picked: string[] = [];
    const extraClasses = (fields.extraClasses ?? []).map((entry) => {
      const reached = subclassLevelFor(entry.classId);
      const pick = reached !== null && entry.level >= reached && !entry.subclass.trim() ? subclassNamesFor(entry.classId)[0] : undefined;
      if (!pick) return entry;
      picked.push(pick);
      return { ...entry, subclass: pick };
    });
    if (picked.length) {
      patch.extraClasses = extraClasses;
      note("multiclass", picked.join(", "), ctx.t("Subclass"));
    }
  }
  // What the subclass's training leaves open (a Lore bard's three skills).
  // And what the class itself leaves open (a ranger's Favored Enemy
  // language), with or without a subclass.
  // The subclass's skills join the ones the expertise below may double
  // (derived.expertiseSkills). One held set for the subclass's grants and the
  // feats', so no pick repeats another.
  const held: HeldTraining = {
    skills: proficient,
    languages,
    tools,
    weapons: new Set((derived.training.weapons ?? []).map((weapon) => textKey(weapon))),
    spells: new Set(
      [...fields.cantrips, ...fields.spells, ...derived.racialCantrips, ...derived.featSpells.cantrips, ...derived.featSpells.spells, ...(derived.featSpells.rituals ?? []), ...(derived.subclassSpells ?? [])].map(textKey),
    ),
  };
  const featFacts: FeatFillFacts = {
    skillOrder: (heldSkills, from) => freeSkillOrder(heldSkills, from),
    abilities: derived.abilities,
    classList: derived.spellSearchClass ?? null,
  };
  let featChoices: FeatChoices = fields.featChoices;
  if (wants("subclass")) {
    const added: string[] = [];
    for (const grant of (derived.subclassTraining ?? []).filter((entry) => fields.subclass || entry.optional)) {
      const picks = fillFeatPicks(grant.spec, featChoice(featChoices, grant.name), featFacts, held);
      if (picks) {
        featChoices = withFeatChoice(featChoices, grant.name, picks);
        added.push(grant.name);
      }
    }
    if (added.length) {
      patch.featChoices = featChoices;
      note("subclass", added.join(", "), ctx.t("Subclass training"));
    }
  }
  // What a feat the player took leaves open (Linguist's three languages,
  // Skilled's three skills or tools, Magic Initiate's list and spells,
  // Elemental Adept's damage type), each where the gate asks for it: an
  // improvement's feat on the improvements, the species' own feat with the
  // species. The fill made a subclass's training picks and never a feat's.
  if (derived.featSpecOf) {
    const racial = new Set((patch.feats ?? fields.feats).map(textKey));
    for (const feat of derived.featNames ?? []) {
      const target: BlockerTarget = racial.has(textKey(feat)) ? "racialFeat" : "asi";
      if (!wants(target)) continue;
      const picks = fillFeatPicks(derived.featSpecOf(feat), featChoice(featChoices, feat), featFacts, held);
      if (picks) {
        featChoices = withFeatChoice(featChoices, feat, picks);
        patch.featChoices = featChoices;
        note(target, feat, `${feat}'s picks`);
      }
    }
  }
  if (derived.styleSlots > fields.stylePicks.length && wants("styles")) {
    const ranged = abilityPriority(klass)[0] === "dex";
    const order: FightingStyleId[] = [ranged ? "archery" : "defense", ranged ? "defense" : "dueling", "dueling", "protection"];
    const ids = derived.styleChoices.map((style) => style.id);
    const candidates = [...new Set([...order, ...ids])].filter((id) => ids.includes(id) && !fields.stylePicks.includes(id));
    const add = candidates.slice(0, derived.styleSlots - fields.stylePicks.length);
    if (add.length) {
      patch.stylePicks = [...fields.stylePicks, ...add];
      note("styles", add.map((id) => FIGHTING_STYLES.find((style) => style.id === id)?.name ?? id).join(", "));
    }
  }
  const expertiseSlots = derived.expertiseSlots ?? expertiseSlotsFor(klass.id, derived.effectiveLevel);
  const expertiseClasses = derived.classList?.length ? derived.classList.map((entry) => entry.id) : [klass.id];
  const expertiseHeld = fields.expertisePicks.filter((skill) => expertiseAllowed(skill, [...proficient], expertiseClasses));
  if (expertiseSlots > expertiseHeld.length && wants("expertise")) {
    const candidates = skillOrder(ctx, new Set(), [...proficient]).filter((skill) => !expertiseHeld.includes(skill));
    const add = candidates.slice(0, expertiseSlots - expertiseHeld.length);
    if (add.length) {
      patch.expertisePicks = [...expertiseHeld, ...add];
      note("expertise", add.map((skill) => skillName(skill, ctx.locale)).join(", "));
    }
  }
  if (wants("options")) {
    const picks = [...fields.optionPicks];
    const classLevels = derived.classList?.length ? derived.classList : [{ id: klass.id, level: derived.primaryLevel ?? derived.effectiveLevel }];
    const reqFacts = {
      classLevel: (classId: string) => classLevels.find((entry) => textKey(entry.id) === textKey(classId))?.level ?? 0,
      features: [...(derived.grantedFeatures ?? []), ...fields.optionPicks.map((name) => ({ name }))],
      cantrips: [...fields.cantrips, ...derived.racialCantrips, ...derived.featSpells.cantrips],
    };
    const added: string[] = [];
    // A sensible first choice where the list has one, the same every time: a
    // dragonborn sorcerer's own dragon, else red (fire, the most common damage
    // among sorcerer spells); undead and the forest for a ranger and a druid.
    // Taking the first of each list made every quick sorcerer a black dragon's
    // heir (issue #833). Half picks (a humanoid race) are left to the player.
    const ancestry = findDraconicAncestry(patch.racialAncestry ?? fields.racialAncestry)?.dragon;
    const preferred: Partial<Record<string, string[]>> = {
      dragon_ancestor: [...(ancestry ? [ancestry] : []), "Red"],
      favored_enemy: ["Undead", "Fiends", "Monstrosities"],
      favored_terrain: ["Forest", "Mountain", "Grassland"],
      land_circle: ["Forest"],
      // Disciple of the Elements: Elemental Attunement and one other.
      discipline: ["Elemental Attunement"],
    };
    for (const slot of derived.optionSlots) {
      const first = preferred[slot.kind] ?? [];
      const rank = (name: string) => (first.includes(name) ? first.indexOf(name) : first.length);
      // Spell Mastery and Signature Spells take spells the book holds: none
      // until the spell round has written it.
      const book = new Set(fields.spells.map(textKey));
      // An option with a prerequisite the character meets is open too
      // (optionReqProblem, the check the owed picks and the level-up make):
      // an artificer's later infusions and a Rune Knight's later runes all
      // have one, and leaving them out left a level 17 artificer two
      // infusions short.
      const open = slot.options
        .filter((option) => !option.half && !slot.chosen.includes(option.n))
        .filter((option) => !optionReqProblem(option, reqFacts))
        .filter((option) => !picksFromSpellbook(slot.kind) || book.has(textKey(option.n)))
        .map((option, index) => ({ option, index }))
        .sort((a, b) => rank(a.option.n) - rank(b.option.n) || a.index - b.index)
        .map((entry) => entry.option);
      for (const option of open.slice(0, Math.floor(slot.remaining))) {
        picks.push(optionFeatureName(slot.kind, option.n));
        added.push(option.n);
      }
    }
    if (added.length) {
      patch.optionPicks = picks;
      note("options", added.join(", "));
    }
  }

  // Improvements: the numbers, never a feat (a feat chosen for you is a
  // different character). Two points to the class's first ability with room.
  if (wants("asi") && derived.abilities) {
    const taken = ctx.asiTakenInPlay ?? derived.asiTakenInPlay;
    const open = derived.activeAsiChoices.flatMap((choice, index) => (choice === null && !taken[index] ? [index] : []));
    if (open.length) {
      const next = [...fields.asiChoices];
      let scores = { ...derived.abilities };
      const words: string[] = [];
      for (const index of open) {
        const [choice] = companionImprovements(scores, abilityPriority(klass), 1);
        if (!choice) break;
        next[index] = choice;
        scores = applyOne(scores, choice);
        words.push(ctx.t("level {level}: {words}", { level: derived.asiSlotLevels[index], words: asiWords(ctx.t, choice) }));
      }
      if (words.length) {
        for (let index = 0; index < next.length; index += 1) next[index] = next[index] ?? null;
        patch.asiChoices = next;
        note("asi", words.join("; "));
      }
    }
  }

  // Spells: the spell step's own suggestions first, then the class list by
  // how glad an adventurer is to have each one.
  if (derived.casts && wants("spells")) {
    // For the class that leads the lists: a class taken after the first
    // may be it.
    const spellPatch = fillSpells({ ...ctx, klass: derived.casterKlass ?? ctx.klass });
    if (spellPatch) {
      Object.assign(patch, spellPatch.patch);
      note("spells", spellPatch.words, undefined, { names: spellPatch.names });
    }
    // Each other casting class's own lists, from its own class list
    // (backlog F9, phase 2).
    let casterSpells = fields.casterSpells ?? {};
    for (const desk of (derived.casterDesks ?? []).filter((entry) => !entry.lead && entry.casts)) {
      const own = fillSpells({
        derived: { ...derived, ...desk } as BuilderDerived,
        klass: desk.klass,
        locale: ctx.locale,
        t: ctx.t,
        spellPool: undefined,
        fields: desk.lists,
      });
      if (own) {
        casterSpells = { ...casterSpells, [desk.classId]: { ...desk.lists, ...own.patch } as typeof desk.lists };
        note("spells", `${desk.klass.name}: ${own.words}`, undefined, { names: own.names, className: desk.klass.name });
      }
    }
    if (casterSpells !== (fields.casterSpells ?? {})) {
      patch.casterSpells = casterSpells;
    }
  }
  return { patch, filled };
}

function applyOne(scores: Record<Ability, number>, choice: AsiChoice): Record<Ability, number> {
  const next = { ...scores };
  if (choice.mode === "plus2") next[choice.ability] += 2;
  if (choice.mode === "plus1x2") for (const ability of choice.abilities) next[ability] += 1;
  return next;
}

// The improvement the fill picked, in the reader's words; the feat's name
// rides as it was built.
function asiWords(t: (key: string, vars?: Record<string, string | number>) => string, choice: AsiChoice): string {
  if (choice.mode === "plus2") return t("+2 {ability}", { ability: ({ "str": t("Strength"), "dex": t("Dexterity"), "con": t("Constitution"), "int": t("Intelligence"), "wis": t("Wisdom"), "cha": t("Charisma") } as Record<string, string>)[choice.ability] ?? String(choice.ability) });
  if (choice.mode === "plus1x2") {
    const [first, second] = choice.abilities;
    return first === second
      ? t("+2 {ability}", { ability: ({ "str": t("Strength"), "dex": t("Dexterity"), "con": t("Constitution"), "int": t("Intelligence"), "wis": t("Wisdom"), "cha": t("Charisma") } as Record<string, string>)[first] ?? String(first) })
      : t("+1 {first}, +1 {second}", { first: ({ "str": t("Strength"), "dex": t("Dexterity"), "con": t("Constitution"), "int": t("Intelligence"), "wis": t("Wisdom"), "cha": t("Charisma") } as Record<string, string>)[first] ?? String(first), second: ({ "str": t("Strength"), "dex": t("Dexterity"), "con": t("Constitution"), "int": t("Intelligence"), "wis": t("Wisdom"), "cha": t("Charisma") } as Record<string, string>)[second] ?? String(second) });
  }
  return choice.feat;
}

// What a fill picks for the spell step, from the spells the save takes. The
// step's own "Fill with the suggested spells" button runs it too.
export function fillSpells(
  ctx: Pick<FillContext, "derived" | "klass" | "spellPool"> & Partial<Pick<FillContext, "t" | "locale">> & {
    fields: Pick<BuilderDraftFields, "cantrips" | "spells" | "bookPrepared">;
  },
): { patch: Partial<BuilderDraftFields>; words: string; names: string[] } | null {
  const { fields, derived } = ctx;
  const free = new Set(
    [...derived.racialCantrips, ...derived.featSpells.cantrips, ...derived.subclassSpells].map((name) => textKey(name)),
  );
  const starters = derived.starters;
  // A third caster (an Eldritch Knight: a class that casts nothing, given
  // spells by its subclass) keeps to its own two schools: its starters
  // first, then its list's spells of those schools, and of any other only
  // as many as its level allows. Taking the starters alone left an Eldritch
  // Knight at 10th level three spells short and an Arcane Trickster a
  // cantrip short.
  const third = ctx.klass?.casterType === "none";
  const profile = third ? builderCasting(ctx.klass, derived.casterSubclass, derived.casterLevel).profile : null;
  const schools: readonly string[] = profile ? thirdCasterSchools(profile) : [];
  const listed = !derived.spellSearchClass
    ? []
    : third
      ? checklistSpellsOn(derived.spellSearchClass)
      : ctx.spellPool?.length
        ? [...ctx.spellPool]
        : checklistSpellsOn(derived.spellSearchClass);
  const levelOf = new Map(listed.map((spell) => [textKey(spell.name), spell.level]));
  const ordered = (names: string[], cantrip: boolean) => {
    const fromList = preferredSpellOrder(
      listed.filter((spell) => (cantrip ? spell.level === 0 : spell.level >= 1 && spell.level <= derived.maxSpellLevel)),
    ).map((spell) => spell.name);
    // A starter the server's list does not carry for this class would be
    // refused at the save, so only the ones on it.
    const onList = (name: string) =>
      spellOnSavedList(name, { third, spellClass: derived.spellSearchClass, spellPool: ctx.spellPool });
    return [...new Set([...names.filter(onList), ...fromList])].filter((name) => !free.has(textKey(name)));
  };
  const words: string[] = [];
  const names: string[] = [];
  const patch: Partial<BuilderDraftFields> = {};

  const cantripRoom = (derived.cantripAdvice ?? 0) - derived.chosenCantrips.length;
  if (cantripRoom > 0) {
    const add = ordered((starters?.cantrips ?? []).map((entry) => entry.n), true)
      .filter((name) => !has(fields.cantrips, name))
      .slice(0, cantripRoom);
    if (add.length) {
      patch.cantrips = [...fields.cantrips, ...add];
      words.push(...add);
      names.push(...add);
    }
  }
  const starterSpells = (starters?.spells ?? [])
    .map((entry) => entry.n)
    .filter((name) => (spellLevelOf(name) ?? 1) <= derived.maxSpellLevel);
  const wizard = derived.spellbookAdvice !== null;
  const listRoom = wizard ? derived.spellbookAdvice! - derived.chosenSpells.length : (derived.spellAdvice?.count ?? 0) - derived.chosenPrepared.length;
  let spells = fields.spells;
  if (listRoom > 0 && derived.maxSpellLevel > 0) {
    let candidates = ordered(starterSpells, false).filter((name) => !has(spells, name));
    if (profile) {
      const outside = (name: string) => !schools.includes(textKey(checklistSpell(name)?.school ?? ""));
      const room = Math.max(0, thirdCasterAnySchoolPicks(derived.casterLevel) - spells.filter(outside).length);
      candidates = [...candidates.filter((name) => !outside(name)), ...candidates.filter(outside).slice(0, room)];
    }
    const add = spreadByLevel(candidates, listRoom, levelOf, starterSpells);
    if (add.length) {
      spells = [...spells, ...add];
      patch.spells = spells;
      words.push(...add);
      names.push(...add);
    }
  }
  // A warlock's Mystic Arcanum: one spell of each level reached, from its own
  // list, beside the spells known (src/lib/srd/mystic-arcanum.ts arcanumSplit).
  // The step's pool stops at the pact slots' level, so the checklist answers.
  for (const level of derived.arcanumLevels ?? []) {
    if (spells.some((name) => spellLevelOf(name) === level)) {
      continue;
    }
    const pick = preferredSpellOrder(checklistSpellsOn(derived.spellSearchClass).filter((spell) => spell.level === level))
      .map((spell) => spell.name)
      .find((name) => !has(spells, name) && spellOnSavedList(name, { third, spellClass: derived.spellSearchClass }));
    if (pick) {
      spells = [...spells, pick];
      patch.spells = spells;
      words.push(pick);
      // The read-back lists `names` whenever it has any, so an Arcanum spell
      // left out of it went unmentioned beside the cantrips.
      names.push(pick);
    }
  }
  if (wizard && derived.spellAdvice) {
    const book = spells.filter((name) => !free.has(textKey(name)));
    const prepared = fields.bookPrepared.filter((name) => has(book, name));
    const room = Math.min(derived.spellAdvice.count, book.length) - prepared.length;
    if (room > 0) {
      const add = book.filter((name) => !has(prepared, name)).slice(0, room);
      patch.bookPrepared = [...fields.bookPrepared, ...add];
      if (!words.length) words.push(ctx.t ? ctx.t("{count} prepared from the spellbook", { count: add.length }) : `${add.length} prepared from the spellbook`);
    }
  }
  return Object.keys(patch).length ? { patch, words: words.join(", "), names } : null;
}

// A list of spells that covers every slot level: the starters first, then
// one of each level in turn, so a level 9 wizard's book is not all 1st level.
function spreadByLevel(names: string[], room: number, levelOf: Map<string, number>, first: string[]): string[] {
  const out = names.filter((name) => has(first, name)).slice(0, room);
  const byLevel = new Map<number, string[]>();
  for (const name of names) {
    if (has(out, name)) continue;
    const level = levelOf.get(textKey(name)) ?? spellLevelOf(name) ?? 1;
    byLevel.set(level, [...(byLevel.get(level) ?? []), name]);
  }
  const levels = [...byLevel.keys()].sort((a, b) => b - a);
  let added = true;
  while (out.length < room && added) {
    added = false;
    for (const level of levels) {
      const next = byLevel.get(level)?.shift();
      if (next && out.length < room) {
        out.push(next);
        added = true;
      }
    }
  }
  return out;
}

// The rounds a fill may take: the big three, what they open, what the
// subclass opens, and a spare.
export const FILL_ROUNDS = 6;

// The fields a fill wrote: those that differ between the builder before it
// began and as it finished. Each was blank before.
export function changedFields(before: BuilderDraftFields, after: BuilderDraftFields): Array<keyof BuilderDraftFields> {
  return (Object.keys(after) as Array<keyof BuilderDraftFields>).filter(
    (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
  );
}

// What the read-back's Undo puts back: each field the fill wrote, as it was
// before the fill, but only while it still holds what the fill wrote. The
// panel can be reopened long after the fill, and a pick the player has
// changed since is theirs, so Undo leaves it alone. Right after a fill this
// is every field the fill wrote.
export function undoFill(
  before: BuilderDraftFields,
  after: BuilderDraftFields,
  now: BuilderDraftFields,
): Partial<BuilderDraftFields> {
  const undo: Partial<BuilderDraftFields> = {};
  for (const key of changedFields(before, after)) {
    if (JSON.stringify(now[key]) === JSON.stringify(after[key])) {
      (undo as Record<string, unknown>)[key] = before[key];
    }
  }
  return undo;
}
