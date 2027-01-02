// A level-up, built by the server from the player's CHOICES.
//
// The request names what the rules leave to the player: the class taking
// the level, the Ability Score Improvement (or the feat in its place) when
// the class's level grants one, the subclass at the class's subclass level,
// expertise when the feature grants it, the picks a class feature opens
// (a fighting style, an invocation), and the new spells. Everything else
// the level brings is derived: hit points by the table's method, hit dice,
// features, slots, counters. Nothing else in the request is applied: not
// current or temporary hit points, conditions, experience, coin, gear,
// armor class, features or scores as free values.
//
// One level at a time, and only a level the character's experience has
// reached. Spent slots, spent counters and damage taken are kept: current
// hit points rise by what the level adds and no more.
//
// Pure: the single-class and the multiclass level-up are this one function,
// and scripts/test-sheet-legality.mjs can drive it without a database.
import { applyLevelUpChanges } from "@/lib/srd/level-up-changes";
import type {
  AbilityScores,
  AsiChoice,
  CharacterSheet,
  ClassEntry,
  FullPatchSheetInput,
  PatchSheetInput,
  Proficiencies,
  SheetFeature,
  Spellcasting,
} from "@/lib/schemas/sheet";
import { ABILITIES } from "@/lib/schemas/sheet";
import { XP_THRESHOLDS, findSkill, levelForXp } from "@/lib/srd";
import { ABILITY_SCORE_CAP, applyAsiChoices, earnedAsiCountFor, raisedTowardCap } from "@/lib/srd/asi";
import { applySubclassTraining, autoSubclassPicks, grantsForHeldTraining, subclassGrants, taughtByGrants, withSubclassChoiceRecords } from "@/lib/srd/subclass-training";
import type { SubclassExtras } from "@/lib/srd/subclass-tables";
import { asiTaken, withAsiLedger } from "@/lib/srd/asi-ledger";
import { applyFeatIncrease, featSaveProficiency, featsAsRun } from "@/lib/srd/feat-effects";
import { applyFeatGrants, featGrantSpec, type FeatChoices } from "@/lib/srd/feat-grants";
import { elementalAdeptFeatureName } from "@/lib/srd/feat-combat";
import { featRepeatRefusal } from "@/lib/srd/feat-repeat";
import { featSpellGrants, freeCastFeatures, heldFeatSpellNames, withFeatSpells, type FeatSpellGrant } from "@/lib/srd/feat-spells";
import { chosenFightingStyles, fightingStyleChoices, newStyleFits } from "@/lib/srd/feature-effects";
import { styleSlotFeatures } from "@/lib/srd/style-slots";
import {
  canonicalSubclassName,
  expertiseAllowed,
  expertiseSlotsFor,
  populateFeaturesForClasses,
  subclassLevelFor,
} from "@/lib/srd/features";
import {
  fixedDieValue,
  hpBonusPerLevelFor,
  levelHpGain,
  retroactiveHp,
  type HpMethod,
} from "@/lib/srd/hit-points";
import { settleSlots } from "@/lib/srd/level-change";
import { levelUpSpells, type SpellPicks } from "@/lib/srd/level-up-spells";
import {
  canMulticlassInto,
  classListFor,
  multiclassGrantsFor,
} from "@/lib/srd/multiclass";
import { hpBonusPerLevel } from "@/lib/srd/race-id";
import { casterViewsOf, countingScores, dedupeNames, withCasterViews, type CasterView } from "@/lib/srd/spell-prep";
import { isThirdCaster } from "@/lib/srd/third-caster";
import { featureHitPoints, holdsFeature, withPrimalChampion } from "@/lib/srd/trait-rules";
import { isChoiceFeature, unmetPrerequisite } from "@/lib/srd/legality/features";
import { findOptionByFeatureName, openOptionSlots, optionReqProblem, pickInSpellbook, requiredPickProblem } from "@/lib/srd/options";
import { sheetCantrips, sheetSpellbook, sheetSpellNames } from "@/lib/srd/owed-picks-logic";
import { withoutChosenRituals } from "@/lib/srd/ritual-book";
import { subclassChoicePickProblems } from "@/lib/srd/subclass-choice-picks";
import { castingClassesOf } from "@/lib/srd/legality/spells";
import {
  ABILITY_NAMES,
  lower,
  type ClassGrants,
  type FeatFacts,
  type SpellFacts,
} from "@/lib/srd/legality/types";
import { textKey } from "@/lib/language/text-logic";
import { splitToolGrants, toolPickProblem } from "@/lib/srd/tool-choices";
import { carrySwapRecords } from "@/lib/dm/ar-ws-spell-swap-record";
import { petsAtLevel } from "@/lib/dm/pet-level-logic";
import { featChoice } from "@/lib/schemas/sheet";

export type LevelUpContext = {
  hpMethod: HpMethod;
  // Whether the table lets a NEW class be taken.
  multiclassAllowed: boolean;
  classOf: (classId: string) => ClassGrants | null;
  // Cantrips the character's race gives on top of its class's.
  racialCantrips: number;
  spellOf: (name: string) => SpellFacts | null;
  featOf: (name: string) => FeatFacts | null;
  subclassOffered: (classId: string, name: string) => boolean;
  rollDie: (sides: number) => number;
  // The subclasses the bundled tables do not carry, for their training.
  subclassExtras?: SubclassExtras;
  // A companion levels with no player to choose for it: a subclass's picks
  // (a Lore bard's three skills) are taken on its behalf.
  autoPicks?: boolean;
};

// The choices, beside the fields of the player's patch that carry them.
export type LevelUpRequest = PatchSheetInput & {
  asiChoices?: AsiChoice[];
  // Under the "rolled" method a player may still take the fixed value.
  hpChoice?: "roll" | "average";
  levelUpForget?: string;
};

export type LevelUpResult =
  | {
      patch: FullPatchSheetInput;
      // What the server rolled for hit points, when it rolled.
      rolled?: { hp: number };
      hpGained: number;
    }
  // `field`: where the request names the pick it left out
  // ("featChoices.Linguist.languages"), for whoever fills it in by key.
  | { error: string; status?: number; field?: string };

const refuse = (error: string, status = 400, field?: string): LevelUpResult => ({ error, status, ...(field ? { field } : {}) });

type AbilityScoresKey = keyof AbilityScores;

// The improvements a request asks for. A client that sends choices is read
// as written; one that sends finished scores and a feat list (the dialog
// before the choices existed) is read for the improvements those amount to.
function improvementsAsked(
  sheet: CharacterSheet,
  request: LevelUpRequest,
): { choices: AsiChoice[] } | { error: string } {
  if (request.asiChoices?.length) {
    return { choices: request.asiChoices };
  }
  const choices: AsiChoice[] = [];
  const held = new Set(sheet.feats.map(textKey));
  for (const feat of dedupeNames(request.feats ?? [])) {
    if (!held.has(textKey(feat))) {
      choices.push({ mode: "feat", feat });
    }
  }
  if (request.abilities) {
    const raised: Array<keyof AbilityScores> = [];
    for (const ability of ABILITIES) {
      const delta = request.abilities[ability] - sheet.abilities[ability];
      if (delta < 0) {
        return {
          error: `An Ability Score Improvement raises scores; it cannot lower ${ABILITY_NAMES[ability]} from ${sheet.abilities[ability]} to ${request.abilities[ability]}.`,
        };
      }
      // Held at 20 even where a manual or tome raised the maximum: SRD 5.1,
      // "you can't increase an ability score above 20 using this feature".
      if (request.abilities[ability] > ABILITY_SCORE_CAP && delta > 0) {
        return {
          error: `An Ability Score Improvement cannot raise ${ABILITY_NAMES[ability]} above ${ABILITY_SCORE_CAP}.`,
        };
      }
      for (let point = 0; point < delta; point += 1) {
        raised.push(ability);
      }
    }
    // Two points to an improvement: both on one score, or one on each of two.
    for (let index = 0; index < raised.length; index += 2) {
      const first = raised[index];
      const second = raised[index + 1];
      if (second === undefined || second === first) {
        choices.push(
          second === undefined
            ? { mode: "plus1x2", abilities: [first, first] }
            : { mode: "plus2", ability: first },
        );
      } else {
        choices.push({ mode: "plus1x2", abilities: [first, second] });
      }
    }
  }
  return { choices };
}

// A choice as the points it adds, a lone odd point included (the old shape
// can ask for +1 to a single score).
export function applyChoices(scores: AbilityScores, choices: AsiChoice[]): AbilityScores {
  const next = { ...scores };
  for (const choice of choices) {
    if (choice.mode === "plus1x2" && choice.abilities[0] === choice.abilities[1]) {
      next[choice.abilities[0]] = raisedTowardCap(next[choice.abilities[0]], 1);
    } else {
      Object.assign(next, applyAsiChoices(next, [choice]));
    }
  }
  return next;
}

export function emptyView(classId: string, ability: CasterView["ability"], style: CasterView["style"], progression?: CasterView["progression"]): CasterView {
  return {
    classId,
    ...(progression ? { progression } : {}),
    ability,
    level: 0,
    subclass: "",
    style,
    known: [],
    prepared: [],
    cantrips: [],
    pending: [],
    spellbook: [],
  };
}

type CastingClasses = ReturnType<typeof castingClassesOf>;

// A sheet's spell lists by the class that holds them. One with no per-class
// entries keeps one list, and it belongs to `owner`, the first of its classes
// that casts. A level-up and the picks made late on the sheet
// (src/lib/characters/owed-on-sheet.ts) read them here.
export function ownedViews(sheet: CharacterSheet, owner: ClassEntry | undefined, casting: CastingClasses, extras?: SubclassExtras): CasterView[] {
  return (sheet.spellcasting ? casterViewsOf(sheet, extras) : [])
    .map((view) =>
      sheet.spellcasting?.casters?.length || !owner
        ? view
        : { ...view, classId: owner.id, level: owner.level, subclass: owner.subclass ?? "" },
    )
    .filter((view) => casting.some((entry) => textKey(entry.entry.id) === textKey(view.classId)));
}

// The lists written back. On a multiclass sheet each caster class keeps its
// own; the top-level ones mirror their union for every reader that predates
// the per-class entries.
export function writtenViews(held: Spellcasting, views: CasterView[], casting: CastingClasses, multiclass: boolean): NonNullable<Spellcasting> {
  const shaped: NonNullable<Spellcasting> = held ?? {
    ability: casting[0].ability,
    slots: {},
    prepared: [],
    known: [],
    cantrips: [],
    ...(casting[0].progression ? { progression: casting[0].progression } : {}),
  };
  const perClass = multiclass
    ? {
        ...shaped,
        casters: views.map((view) => ({
          classId: view.classId,
          ability: casting.find((entry) => textKey(entry.entry.id) === textKey(view.classId))?.ability ?? view.ability,
          ...(view.progression ? { progression: view.progression } : {}),
          known: view.known,
          prepared: view.prepared,
          cantrips: view.cantrips,
          ...(view.pending.length ? { pending: view.pending } : {}),
          ...(view.style === "spellbook" || view.spellbook.length ? { spellbook: view.spellbook } : {}),
        })),
      }
    : shaped;
  return views.length ? withCasterViews(perClass, views) : perClass;
}

// The features a feat's picks put on the sheet: the free casts of the spells
// it teaches, and the element an Elemental Adept chose.
export function featFeatures(
  taken: string[],
  choices: FeatChoices | undefined,
  taught: FeatSpellGrant[],
  featOf: LevelUpContext["featOf"],
): SheetFeature[] {
  const elements = taken.flatMap((name) => {
    const spec = featGrantSpec(featOf(name)?.desc ?? "");
    const picked = textKey(featChoice(choices, name)?.damageType ?? "");
    return spec.damageTypes.length && spec.damageTypes.includes(picked) ? [elementalAdeptFeatureName(picked)] : [];
  });
  return [...freeCastFeatures(taught), ...elements].map((name) => ({ name: name.slice(0, 80), source: "story" as const }));
}

export function buildLevelUp(
  sheet: CharacterSheet,
  request: LevelUpRequest,
  context: LevelUpContext,
): LevelUpResult {
  // ---- may this character level at all, and to this level ----
  if (sheet.deathSaves?.dead) {
    return refuse(`${sheet.name} is dead, and the dead gain no levels.`, 409);
  }
  if (sheet.currentHp <= 0) {
    return refuse(
      `${sheet.name} is at 0 hit points. A character levels up once they are back on their feet.`,
      409,
    );
  }
  const target = request.level ?? sheet.level + 1;
  if (target > 20) {
    return refuse("No character passes level 20.");
  }
  if (target !== sheet.level + 1) {
    return refuse(
      `A character gains one level at a time: ${sheet.name} is level ${sheet.level}, so the next level is ${sheet.level + 1}. Take the levels one after another.`,
    );
  }
  const reached = levelForXp(sheet.xp);
  if (reached < target) {
    return refuse(
      `Level ${target} takes ${XP_THRESHOLDS[target - 1]} experience points and ${sheet.name} has ${sheet.xp}. A level is earned in play, or granted by whoever runs the table.`,
      403,
    );
  }

  // ---- the class taking the level ----
  const before = classListFor(sheet).map((entry) => ({ ...entry }));
  const classId = (request.levelUpClass ?? "").trim().toLowerCase() || before[0].id.toLowerCase();
  const klass = context.classOf(classId);
  if (!klass) {
    return refuse(`Unknown class "${classId}".`);
  }
  const classes = before.map((entry) => ({ ...entry }));
  let leveled = classes.find((entry) => entry.id.toLowerCase() === classId);
  const isNewClass = !leveled;
  if (!leveled) {
    if (!context.multiclassAllowed) {
      return refuse(
        "Multiclassing is turned off for this campaign (a lobby setting the owner controls).",
        403,
      );
    }
    const check = canMulticlassInto(sheet, classId);
    if (!check.ok) {
      return refuse(check.error ?? "Cannot multiclass into that class.");
    }
    leveled = { id: klass.id, subclass: "", level: 0 };
    classes.push(leveled);
  }
  leveled.level += 1;
  const multiclass = classes.length > 1;

  // ---- the subclass ----
  // By the table's own name on both sides (features.ts
  // canonicalSubclassName), so a level that names the subclass the sheet
  // holds in another spelling is not read as a second choice.
  const wantedSubclass = canonicalSubclassName(klass.id, request.subclass ?? "", context.subclassExtras);
  if (wantedSubclass && textKey(wantedSubclass) !== textKey(canonicalSubclassName(klass.id, leveled.subclass ?? "", context.subclassExtras))) {
    if (leveled.subclass) {
      return refuse(
        `${sheet.name} is a ${leveled.subclass}; a subclass is chosen once and later levels build on it.`,
      );
    }
    const pickLevel = subclassLevelFor(klass.id);
    if (pickLevel !== null && leveled.level < pickLevel) {
      return refuse(
        `A ${klass.name} chooses a subclass at ${klass.name} level ${pickLevel}; this is level ${leveled.level}.`,
      );
    }
    if (!context.subclassOffered(klass.id, wantedSubclass)) {
      return refuse(`${wantedSubclass} is not a subclass of the ${klass.name}; pick one from that class's list.`);
    }
    leveled.subclass = wantedSubclass;
  }

  // ---- improvements and feats ----
  const asked = improvementsAsked(sheet, request);
  if ("error" in asked) {
    return refuse(asked.error);
  }
  const taken = asiTaken(sheet);
  const owed = Math.max(0, earnedAsiCountFor(classes) - taken);
  if (asked.choices.length > owed) {
    return refuse(
      owed
        ? `This level gives ${sheet.name} ${owed} Ability Score Improvement${owed === 1 ? "" : "s"}: two points, or one feat, each. The request asks for ${asked.choices.length}.`
        : `${klass.name} level ${leveled.level} gives no Ability Score Improvement, so ability scores and feats stay as they are. Improvements come at the class's own levels.`,
    );
  }
  let abilities = applyChoices(sheet.abilities, asked.choices);
  const feats = [...sheet.feats];
  // A half-feat's point (Actor's Charisma, Resilient's chosen score) and
  // Resilient's saving throw come with the feat.
  const featSaves: AbilityScoresKey[] = [];
  const casts = castingClassesOf(classes, context.classOf, context.subclassExtras, sheet.spellcasting).length > 0;
  for (const choice of asked.choices) {
    if (choice.mode !== "feat") {
      continue;
    }
    if (feats.some((feat) => textKey(feat) === textKey(choice.feat))) {
      // Taken once, but for the feat whose text allows another (feat-repeat.ts).
      const again = featRepeatRefusal({ ...sheet, feats }, choice.feat, featChoice(request.featChoices, choice.feat));
      if (again) {
        return refuse(again);
      }
    }
    const facts = context.featOf(choice.feat);
    if (!facts) {
      return refuse(`"${choice.feat}" is not a feat this table offers; pick one from the feat list.`);
    }
    const unmet = unmetPrerequisite(facts.prerequisite, {
      abilities,
      armor: sheet.proficiencies.armor,
      casts,
      raceId: sheet.race,
      raceName: sheet.race,
      skills: sheet.proficiencies.skills,
      tools: sheet.proficiencies.tools,
      weapons: sheet.proficiencies.weapons,
      level: target,
    });
    if (unmet) {
      return refuse(`${facts.name} requires ${unmet}, which ${sheet.name} does not have.`);
    }
    feats.push(facts.name);
    const raised = applyFeatIncrease(abilities, facts.name, choice.ability ?? null, facts.desc);
    if ("error" in raised) {
      return refuse(raised.error);
    }
    abilities = raised.abilities;
    // A workshop feat that runs as Resilient gives Resilient's save.
    const save = featSaveProficiency(facts.runsAs ?? facts.name, raised.raised, facts.desc);
    if (save) {
      featSaves.push(save);
    }
  }

  // Primal Champion (barbarian 20): +4 Strength and Constitution, to a
  // maximum of 24. Applied before the hit points, since the Constitution
  // counts for every level held.
  const primalChampion =
    textKey(leveled.id) === "barbarian" &&
    leveled.level === 20 &&
    !holdsFeature(sheet, "primal champion");
  if (primalChampion) {
    abilities = withPrimalChampion(abilities);
  }

  // ---- hit points ----
  const hpClasses = before.map((entry) => ({
    die: context.classOf(entry.id)?.hitDie ?? Number(sheet.hitDice.die.slice(1)),
    level: entry.level,
  }));
  const dwarf = hpBonusPerLevel(sheet.race) > 0;
  const bonusBefore = hpBonusPerLevelFor(dwarf, sheet.feats, sheet.campaignId);
  const bonusAfter = hpBonusPerLevelFor(dwarf, feats, sheet.campaignId);
  const rolls = context.hpMethod === "rolled" && request.hpChoice !== "average";
  const face = rolls
    ? Math.max(1, Math.min(klass.hitDie, context.rollDie(klass.hitDie)))
    : context.hpMethod === "max"
      ? klass.hitDie
      : fixedDieValue(klass.hitDie);
  const gain = levelHpGain(face, abilities.con, bonusAfter);
  // A Constitution that rose, or Tough, counts for the levels already held.
  const backPay = retroactiveHp(
    hpClasses,
    { con: sheet.abilities.con, perLevelBonus: bonusBefore },
    { con: abilities.con, perLevelBonus: bonusAfter },
  );
  // Draconic Resilience: one more hit point for each sorcerer level, the
  // ones already held included when the bloodline is taken now.
  const featureHp =
    featureHitPoints({ ...sheet, classes, class: classes[0].id, level: target }) -
    featureHitPoints(sheet);
  const hpGained = gain + Math.max(0, backPay) + Math.max(0, featureHp);
  const maxHp = Math.max(1, Math.min(500, sheet.maxHp + gain + backPay + featureHp));
  const currentHp = Math.min(maxHp, sheet.currentHp + hpGained);

  // ---- the held choices this level changes (level-up-changes.ts) ----
  // Before the training: an invocation swapped in brings its own picks (Book
  // of Ancient Secrets' two rituals, issue #1769), and one swapped out takes
  // its picks with it.
  const { features: featuresBefore, featChoices: recordedBefore, spellcasting: castingBefore } = sheet;
  if (request.levelUpChanges?.length) {
    const changed = applyLevelUpChanges(sheet, classId, request.levelUpChanges, {
      classLevel: (id) => classes.find((entry) => textKey(entry.id) === textKey(id))?.level ?? 0,
      cantrips: sheetCantrips(sheet),
    });
    if ("error" in changed) {
      return refuse(changed.error);
    }
    sheet = withoutChosenRituals({ ...sheet, features: changed.features });
  }

  // ---- training and expertise ----
  let proficiencies: Proficiencies = featSaves.length
    ? { ...sheet.proficiencies, saves: [...new Set([...sheet.proficiencies.saves, ...featSaves])] }
    : sheet.proficiencies;
  const union = (current: string[], more: string[]) => [
    ...current,
    ...more.filter((entry) => !current.some((held) => textKey(held) === textKey(entry))),
  ];
  if (isNewClass) {
    const grants = multiclassGrantsFor(klass.id);
    // A tool the grant leaves to the player (SRD 5.1, Multiclassing: a bard's
    // "one musical instrument of your choice") is the one named in
    // levelUpTools; the sheet held the sentence as a proficiency.
    const { fixed: fixedTools, choices: toolChoices } = splitToolGrants(grants.tools);
    const toolPicks = (request.levelUpTools ?? []).map((tool) => tool.trim()).filter(Boolean);
    if (toolPicks.length) {
      const problem = toolChoices.length ? toolPickProblem(toolChoices, toolPicks) : `${klass.name} leaves no tool to choose.`;
      if (problem) {
        return refuse(problem);
      }
    }
    proficiencies = {
      ...proficiencies,
      armor: union(proficiencies.armor, grants.armor),
      weapons: union(proficiencies.weapons, grants.weapons),
      tools: union(proficiencies.tools, toolPicks.length ? [...fixedTools, ...toolPicks] : grants.tools),
    };
    // The one skill some grants offer. A pick off the grant's list is not
    // taken; the level still is.
    const skillPick = (request.levelUpSkill ?? "").trim().toLowerCase();
    if (skillPick && grants.skillChoice) {
      const allowed = !grants.skillChoice.from.length || grants.skillChoice.from.includes(skillPick);
      if (findSkill(skillPick) && allowed && !proficiencies.skills.includes(skillPick)) {
        proficiencies = { ...proficiencies, skills: [...proficiencies.skills, skillPick] };
      }
    }
  }
  // What the feats taken with this level grant beyond their point
  // (src/lib/srd/feat-grants.ts): Linguist's three languages, Heavily
  // Armored's armor. Every pick the feat leaves open is named in the
  // request, or the level is refused with what is still to pick.
  const featsTaken = asked.choices.flatMap((choice) => (choice.mode === "feat" ? [choice.feat] : []));
  if (featsTaken.length) {
    const granted = applyFeatGrants({
      proficiencies,
      feats: featsTaken.map((name) => {
        const facts = context.featOf(name);
        return { name: facts?.name ?? name, desc: facts?.desc ?? "" };
      }),
      choices: request.featChoices ?? {},
      strict: true,
    });
    if (granted.problems.length) {
      return refuse(granted.problems[0], 400, granted.field);
    }
    proficiencies = granted.proficiencies;
  }
  // What a subclass trains its character in, arriving with this level: the
  // subclass chosen now (a Life Domain's heavy armor, a Lore bard's three
  // skills) or a feature at the class's new level (a Gloom Stalker's Iron
  // Mind at 7). Picks are named in the request as a feat's are, keyed by the
  // feature's name (issue 251).
  // A workshop subclass's choice made with this level trains in what its
  // option gives (issue #833): read from the sheet's picks and this one's.
  const pickedNow = (request.features ?? []).filter((feature) => feature.source === "choice");
  const trainedBefore = new Set(
    subclassGrants(before, context.subclassExtras, featuresBefore).map((grant) => `${grant.classId}|${textKey(grant.name)}`),
  );
  const freshTraining = grantsForHeldTraining(
    subclassGrants(classes, context.subclassExtras, [...sheet.features, ...pickedNow]).filter(
      (grant) => !trainedBefore.has(`${grant.classId}|${textKey(grant.name)}`),
    ),
    proficiencies,
  );
  const trainingChoices = context.autoPicks
    ? autoSubclassPicks(freshTraining, proficiencies, request.featChoices, sheetSpellNames(sheet))
    : (request.featChoices ?? {});
  if (freshTraining.length) {
    const trained = applySubclassTraining({
      proficiencies,
      grants: freshTraining,
      choices: trainingChoices,
      strict: true,
      abilities,
    });
    if (trained.problems.length) {
      return refuse(trained.problems[0], 400, trained.field);
    }
    proficiencies = trained.proficiencies;
  }
  // And the spells they teach (src/lib/srd/feat-spells.ts): every pick
  // named in the request, held to the feat's list, school and level.
  const raisedThisLevel = new Map(
    asked.choices.flatMap((choice) => (choice.mode === "feat" ? [[textKey(choice.feat), choice.ability ?? null] as const] : [])),
  );
  const taught = featSpellGrants({
    feats: [
      ...featsTaken.map((name) => {
        const facts = context.featOf(name);
        return { name: facts?.name ?? name, desc: facts?.desc ?? "" };
      }),
      ...taughtByGrants(freshTraining),
    ],
    choices: trainingChoices,
    raisedAbility: (feat) => raisedThisLevel.get(textKey(feat)) ?? null,
    spellOf: context.spellOf,
    strict: true,
  });
  if (taught.problems.length) {
    return refuse(taught.problems[0], 400, taught.field);
  }
  if (request.expertise) {
    const held = proficiencies.expertise ?? [];
    const picks = dedupeNames(request.expertise.map(lower)).filter((skill) => !held.includes(skill));
    const slots = classes.reduce((sum, entry) => sum + expertiseSlotsFor(entry.id, entry.level), 0);
    if (picks.length > Math.max(0, slots - held.length)) {
      return refuse(
        slots
          ? `${sheet.name} has earned expertise in ${slots} skills and holds ${held.length}; ${picks.length} more cannot be picked.`
          : "Expertise is a rogue's feature (1st and 6th level) and a bard's (3rd and 10th); this character has none to pick.",
      );
    }
    const unproficient = picks.filter((skill) => !expertiseAllowed(skill, proficiencies.skills, classes.map((entry) => entry.id)));
    if (unproficient.length) {
      return refuse(
        `Expertise doubles a proficiency the character has; ${unproficient.join(", ")} ${unproficient.length === 1 ? "is" : "are"} not among ${sheet.name}'s skills.`,
      );
    }
    proficiencies = { ...proficiencies, expertise: [...held, ...picks] };
  }

  // ---- features ----
  // The sheet's own features, and of the request's only the picks a class
  // feature opens; the regrant keeps as many of those as the classes have
  // slots for, the ones already held first.
  const heldNames = new Set(sheet.features.map((feature) => textKey(feature.name)));
  const picked: SheetFeature[] = (request.features ?? [])
    .filter(
      (feature) =>
        feature.source === "choice" &&
        isChoiceFeature(feature.name, context.subclassExtras) &&
        !heldNames.has(textKey(feature.name)),
    )
    .map((feature) => ({ name: feature.name, source: "choice" as const }));
  // A workshop subclass's choice names an option it offers, once, at its
  // level (issue #833): one it does not offer was dropped without a word.
  // Only what this level makes: a stored pick gone stale (its option since
  // deleted) is the regrant's to drop and never refuses a level.
  const heldPickNames = new Set(sheet.features.filter((feature) => feature.source === "choice").map((feature) => textKey(feature.name)));
  const choiceProblem = subclassChoicePickProblems(
    (request.features ?? []).filter((feature) => feature.source === "choice" && !heldPickNames.has(textKey(feature.name))),
    classes,
    context.subclassExtras,
  )[0];
  if (choiceProblem) {
    return refuse(choiceProblem);
  }
  // Spell Mastery and Signature Spells name spells in the spellbook (SRD
  // 5.1): one written there before, or with this level.
  // The book as it stands after this level: the sheet's, the lists the
  // single-class flow sends whole, and the multiclass path's new spells.
  const book = [
    ...sheetSpellbook(sheet),
    ...(request.spellcasting ? sheetSpellbook({ spellcasting: request.spellcasting }) : []),
    ...(request.levelUpSpells ?? []),
  ];
  const cantrips = [...sheetCantrips(sheet), ...(request.spellcasting ? sheetCantrips({ spellcasting: request.spellcasting }) : []), ...(request.levelUpSpells ?? [])];
  const featuresWithPicks = [...sheet.features, ...picked];
  for (const pick of picked) {
    const option = findOptionByFeatureName(pick.name);
    if (option && !pickInSpellbook(option, book)) {
      return refuse(`${option.n} is not in ${sheet.name}'s spellbook; ${pick.name.split(":")[0]} names a spell written there.`);
    }
    // An invocation's level, pact boon or cantrip (options.ts optionReqProblem),
    // by the class levels after this one.
    const unmet = option
      ? optionReqProblem(option, {
          classLevel: (id) => classes.find((entry) => textKey(entry.id) === textKey(id))?.level ?? 0,
          features: featuresWithPicks,
          cantrips,
        })
      : null;
    if (unmet) {
      return refuse(unmet);
    }
    // A new fighting style is one the slot's class offers (a paladin's four);
    // one the sheet holds stays (features.ts pruneChoiceFeatures).
    const [style] = chosenFightingStyles([pick]);
    if (style !== undefined) {
      // A feat taken now or before opens its own slot (Fighting Initiate).
      const after = styleSlotFeatures(classes, context.subclassExtras, [...(sheet.feats ?? []), ...featsTaken]);
      const heldStyles = chosenFightingStyles(featuresWithPicks.filter((feature) => feature.name !== pick.name));
      if (!newStyleFits(heldStyles, style, after)) {
        const open = fightingStyleChoices(after).filter((entry) => newStyleFits(heldStyles, entry.name, after));
        return refuse(`${style} is not a fighting style ${sheet.name}'s classes offer; pick one of ${open.map((entry) => entry.name).join(", ") || "none"}.`);
      }
    }
  }
  // A kind whose picks must hold one option (Elemental Attunement among a
  // Four Elements monk's disciplines), once this level's picks are made.
  for (const entry of classes) {
    for (const slot of openOptionSlots({ classId: entry.id, subclass: entry.subclass ?? "", level: entry.level, features: featuresWithPicks })) {
      const missing = picked.some((pick) => findOptionByFeatureName(pick.name)?.k === slot.kind) ? requiredPickProblem(slot) : null;
      if (missing) {
        return refuse(missing);
      }
    }
  }
  const freeCasts = featFeatures(featsTaken, request.featChoices, taught.grants, context.featOf);
  // A table's workshop copy of Martial Adept opens its slots as the feat it
  // runs as.
  const featsRun = featsAsRun(feats, sheet.campaignId);
  // With the table's subclasses: a workshop subclass's features, and what
  // its choice's option grants beside the pick (issue #833).
  let features = populateFeaturesForClasses([...sheet.features, ...picked, ...freeCasts], classes, sheet.race, featsRun, context.subclassExtras);
  const takenAfter = taken + asked.choices.length;
  if (target >= 4 || takenAfter > 0) {
    features = withAsiLedger(features, takenAfter);
  }

  // ---- spells ----
  const casting = castingClassesOf(classes, context.classOf, context.subclassExtras, sheet.spellcasting);
  const mine = casting.find((entry) => entry.entry.id.toLowerCase() === classId);
  let spellcasting: Spellcasting = sheet.spellcasting;
  if (casting.length && (mine || sheet.spellcasting)) {
    // The lists as the sheet holds them. A sheet with no per-class entries
    // keeps one list, and it belongs to the first of its classes that casts.
    const owner = castingClassesOf(before, context.classOf, context.subclassExtras, sheet.spellcasting)[0]?.entry;
    const views = ownedViews(sheet, owner, casting, context.subclassExtras);
    let nextViews = views;
    if (mine) {
      const held =
        views.find((view) => view.classId.toLowerCase() === classId) ??
        emptyView(
          klass.id,
          mine.ability,
          isThirdCaster(klass.id, leveled.subclass, mine.progression) ? "known" : emptyStyle(klass.id),
          mine.progression,
        );
      const picks: SpellPicks | null = request.levelUpSpells?.length || request.levelUpForget
        ? { kind: "picks", spells: request.levelUpSpells ?? [], forget: request.levelUpForget }
        : request.spellcasting && !multiclass
          ? { kind: "lists", lists: request.spellcasting }
          : null;
      const learned = levelUpSpells({
        before: {
          ...held,
          ability: mine.ability,
          level: leveled.level - 1,
          subclass: leveled.subclass,
          ...(mine.progression ? { progression: mine.progression } : {}),
          // A workshop subclass's always-prepared spells, free of the count.
          ...(context.subclassExtras ? { extras: context.subclassExtras } : {}),
        },
        level: leveled.level,
        subclass: leveled.subclass,
        list: mine.list,
        firstLevel: leveled.level === 1 || !views.some((view) => view.classId.toLowerCase() === classId),
        // The new scores as worn items leave them (spell-prep.ts countingScores).
        abilities: countingScores(sheet, abilities),
        freeCantrips: context.racialCantrips,
        // The feats already held teach spells known on top of the class's
        // (Fey Touched's misty step and its pick, Magic Initiate's cantrips).
        freeSpells: heldFeatSpellNames(sheet, (feat) => context.featOf(feat)?.desc ?? "", context.spellOf),
        // A pact boon picked with this level widens its lists now.
        features,
        spellOf: context.spellOf,
        picks,
      });
      if ("error" in learned) {
        return refuse(learned.error);
      }
      // An origin's spell replaced with this level is recorded on the sheet
      // (src/lib/dm/ar-ws-spell-swap-record.ts).
      features = carrySwapRecords(features, learned.view.features, (name) => ({ name, source: "story" as const }));
      nextViews = views.some((view) => view.classId.toLowerCase() === classId)
        ? views.map((view) => (view.classId.toLowerCase() === classId ? learned.view : view))
        : [...views, learned.view];
    }
    const written = writtenViews(sheet.spellcasting, nextViews, casting, multiclass);
    spellcasting = settleSlots(
      {
        class: classes[0].id,
        subclass: classes[0].subclass,
        race: sheet.race,
        level: target,
        xp: sheet.xp,
        classes: multiclass ? classes : [],
        features,
        feats: featsRun,
        hitDice: sheet.hitDice,
        hitDicePools: sheet.hitDicePools,
        spellcasting: { ...written, ability: casting[0].ability },
        loneClassBefore: sheet.classes.length ? null : sheet.class,
      },
      classes,
      context.subclassExtras,
    );
  }

  // The feat's spells join the lists, on top of the class's own; a
  // character with no Spellcasting gets a slotless block for them.
  spellcasting = withFeatSpells(spellcasting, taught.grants);
  // The picks this level applied, recorded beside the ones the sheet already
  // keeps: without them a feat taken in play went home, to a file and back
  // to the builder looking unpicked, and was asked for again (issue #430).
  // What a workshop choice's option gave with this level, recorded for an
  // edit to take off (subclass-training.ts withSubclassChoiceRecords).
  const choiceRecords = withSubclassChoiceRecords({}, freshTraining.filter((grant) => grant.choiceId));
  const recorded = Object.fromEntries(
    [...featsTaken.map((name) => context.featOf(name)?.name ?? name), ...freshTraining.map((grant) => grant.name)].flatMap((name) => {
      const picks = featChoice(trainingChoices, name) ?? featChoice(request.featChoices, name);
      return picks ? [[textKey(name), picks] as const] : [];
    }),
  );
  const patch: FullPatchSheetInput = {
    maxHp,
    currentHp,
    proficiencies,
    features,
    ...(Object.keys(recorded).length || Object.keys(choiceRecords).length || sheet.featChoices !== recordedBefore
      ? { featChoices: { ...(sheet.featChoices ?? {}), ...recorded, ...choiceRecords } }
      : {}),
    ...(asked.choices.length || primalChampion ? { abilities, feats } : {}),
    ...(spellcasting !== castingBefore ? { spellcasting } : {}),
    ...(multiclass ? { classes } : { level: target, subclass: classes[0].subclass }),
  };
  // A companion's and a drake's numbers follow the ranger's level (pet-level-logic.ts).
  const pets = petsAtLevel(sheet, { ...sheet, ...patch, level: target, ...(sheet.classes?.length || multiclass ? { classes } : {}) } as CharacterSheet);
  if (pets !== sheet.pets) {
    patch.pets = pets;
  }
  return { patch, hpGained, ...(rolls ? { rolled: { hp: face } } : {}) };
}

export function emptyStyle(classId: string): CasterView["style"] {
  return casterViewsOf({
    class: classId,
    subclass: "",
    level: 1,
    classes: [],
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    spellcasting: { ability: "int", slots: {}, prepared: [], known: [], cantrips: [] },
  })[0].style;
}
