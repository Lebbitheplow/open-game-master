import { contentName } from "@/lib/content/names";
import { translate, type Locale } from "@/lib/i18n/translate";
// How the builder's class casts at the level being built, in one place for
// the three readers that decide it (useBuilderDerived.ts, reconcile.ts and
// submit.ts).
//
// Each of them read `klass.spellAbility`, which a fighter and a rogue do not
// have, so an Eldritch Knight or an Arcane Trickster was built with no spells
// at all while the server allows two cantrips and three spells at 3rd level
// (U:UB1). A third caster casts with Intelligence from the wizard's list and
// knows its spells; its counts and slots come from the engine's own tables
// (src/lib/srd/third-caster.ts through spell-prep.ts and spellSlotsFor).
import { cantripRulesClassFor, spellPoolKeyFor, spellRulesClassFor } from "@/lib/classes";
import { suggestedCantripCount, suggestedSpellCount } from "@/lib/content/mechanics";
import type { AbilityScores, ClassEntry } from "@/lib/schemas/sheet";
import { pactSlotsFor, slotTableFor } from "@/lib/srd/multiclass";
import { abilityMod, formatModifier, spellSlotsFor } from "@/lib/srd";
import { ABILITY_NAMES } from "@/lib/srd/legality/types";
import { cantripCapOf, spellCapOf } from "@/lib/srd/spell-prep";
import { mysticArcanumLevels } from "@/lib/srd/mystic-arcanum";
import { thirdCasterAbility, thirdCasterList, thirdCasterProfileOf, thirdCasterRequiredCantrip, type ThirdCasterProfile } from "@/lib/srd/third-caster";
import { subclassCastingProfileFor } from "@/lib/srd/features";

type CastingClass = {
  id: string;
  spellAbility?: string | null;
  casterType?: string;
};

export type BuilderCasting = {
  third: boolean;
  // Whose rules a third caster casts by: the Eldritch Knight's or the
  // Arcane Trickster's (its schools, its cantrips, its suggestions).
  profile: ThirdCasterProfile | null;
  ability: "int" | "wis" | "cha" | null;
  // The spell list searched (the borrowed SRD list for a setting class, a
  // workshop class by its own id: src/lib/classes/index.ts spellPoolKeyFor).
  list: string;
  // The published class whose tables count it (spellRulesClassFor): the
  // list itself, but for a workshop class with a list of its own.
  rules: string;
  maxSpellLevel: number;
  // A warlock's Mystic Arcanum levels (6th at 11th level up to 9th at 17th):
  // one spell of each, picked beside the spells known and above the slots
  // (src/lib/srd/mystic-arcanum.ts). Only the class's own feature: a setting
  // class on the warlock's tables has no arcanum to pick.
  arcanumLevels: number[];
  // The cantrip a third caster's Spellcasting names among its own (an Arcane
  // Trickster's Mage Hand), or null.
  requiredCantrip: string | null;
  cantripCap: number | null;
  // A class that casts, and has something to cast at this level. A level 1
  // paladin has an ability and nothing to cast yet.
  casts: boolean;
};

export function builderCasting(
  klass: CastingClass | undefined | null,
  subclass: string | undefined | null,
  level: number,
): BuilderCasting {
  if (!klass) {
    return { third: false, profile: null, ability: null, list: "", rules: "", maxSpellLevel: 0, arcanumLevels: [], requiredCantrip: null, cantripCap: null, casts: false };
  }
  const profile = thirdCasterProfileOf(klass.id, subclass, subclassCastingProfileFor(klass.id, subclass ?? ""));
  const third = profile !== null;
  const ability = (profile ? thirdCasterAbility(profile) : klass.spellAbility || null) as BuilderCasting["ability"];
  const list = profile ? thirdCasterList(profile) : spellPoolKeyFor(klass.id);
  const rules = profile ? list : spellRulesClassFor(klass.id);
  const maxSpellLevel =
    third || klass.casterType !== "none"
      ? Object.keys(spellSlotsFor(klass.id, level, subclass, profile)).reduce((top, slot) => Math.max(top, Number(slot)), 0)
      : 0;
  const cantripCap = !ability
    ? null
    : third
      ? cantripCapOf({ classId: klass.id, level, subclass: subclass ?? "", progression: profile })
      : suggestedCantripCount(profile ? rules : cantripRulesClassFor(klass.id), level, klass.casterType as Parameters<typeof suggestedCantripCount>[2]);
  const casts = Boolean(ability) && (maxSpellLevel > 0 || cantripCap !== null);
  const arcanumLevels = casts && !third ? mysticArcanumLevels({ classId: klass.id, level }) : [];
  const requiredCantrip = casts ? thirdCasterRequiredCantrip(klass.id, subclass, profile, level) : null;
  return { third, profile, ability, list, rules, maxSpellLevel, arcanumLevels, requiredCantrip, cantripCap: casts ? cantripCap : null, casts };
}

// How many levelled spells the class may hold at this level.
export function builderSpellAdvice(
  casting: BuilderCasting,
  klass: CastingClass,
  subclass: string | undefined | null,
  level: number,
  abilities: AbilityScores,
): { label: string; count: number; formula?: string; sum?: PreparedSum } | null {
  if (!casting.casts || !casting.ability) {
    return null;
  }
  // No slot to cast a levelled spell with yet (a setting half caster at
  // level 1 that borrows a full caster's list): nothing to hold, so nothing
  // to ask for. The spell step offers no level 1 spell until there is a slot.
  if (casting.maxSpellLevel === 0) {
    return null;
  }
  if (casting.third) {
    return spellCapOf(
      {
        classId: klass.id,
        ability: casting.ability,
        level,
        subclass: subclass ?? "",
        progression: casting.profile ?? undefined,
        style: "known",
        known: [],
        prepared: [],
        cantrips: [],
        pending: [],
        spellbook: [],
      },
      abilities,
    );
  }
  const mod = abilityMod(abilities[casting.ability]);
  const advice = suggestedSpellCount(casting.rules, level, mod);
  if (!advice || advice.label !== "spells prepared") {
    return advice;
  }
  return {
    ...advice,
    formula: preparedFormula(casting.ability, mod, casting.rules, level),
    sum: { ability: casting.ability, mod, level, levelPart: preparedLevelPart(casting.rules, level) },
  };
}

// The parts of a prepared caster's count: its casting modifier and the
// level part (the level, or half of it for a half caster).
export type PreparedSum = { ability: "int" | "wis" | "cha"; mod: number; level: number; levelPart: number };

// The level part, read back from the engine's own count with a modifier
// too large to hit the floor of one, so the half casters' rounding is
// never restated here.
function preparedLevelPart(list: string, level: number): number {
  return (suggestedSpellCount(list, level, 100)?.count ?? 100) - 100;
}

const ABILITY_SHORT: Record<PreparedSum["ability"], string> = { int: "INT", wis: "WIS", cha: "CHA" };

// The prepared cap as its sum, the way the spell desk shows it (backlog
// F13): "Wizard level 3 + INT +3 = 6", "Paladin level 5, halved (2) + CHA
// +3 = 5". The total is the count the save enforces.
export function preparedCapLine(className: string, sum: PreparedSum, count: number, words: Locale | ((key: string, vars?: Record<string, string | number>) => string) = "en"): string {
  const t = typeof words === "function" ? words : undefined;
  const locale = typeof words === "string" ? words : (words as { locale?: Locale }).locale ?? "en";
  if (locale === "ru") {
    const classLabel = contentName("classes", className, locale);
    const levelWords = translate(locale, sum.levelPart === sum.level ? "{class} level {level}" : "{class} level {level}, halved ({half})", { class: classLabel, level: sum.level, half: sum.levelPart });
    const line = `${levelWords} + ${translate(locale, ABILITY_SHORT[sum.ability])} ${formatModifier(sum.mod)} = ${count}`;
    return sum.mod + sum.levelPart < 1 ? `${line} (${translate(locale, "never fewer than 1")})` : line;
  }
  const level = t?.("{className} level {level}", { className, level: sum.level }) ?? `${className} level ${sum.level}`;
  const half = t?.("halved ({count})", { count: sum.levelPart }) ?? `halved (${sum.levelPart})`;
  const levelWords = sum.levelPart === sum.level ? level : `${level}, ${half}`;
  const line = `${levelWords} + ${t?.(ABILITY_NAMES[sum.ability]) ?? ABILITY_SHORT[sum.ability]} ${formatModifier(sum.mod)} = ${count}`;
  return sum.mod + sum.levelPart < 1 ? `${line} (never fewer than 1)` : line;
}

// How a prepared caster's count is worked out, said in the limit note so the
// number is not a mystery: "Wisdom modifier (+2) + level (3)". The level part
// is read back from the engine's own count with a modifier too large to hit
// the floor of one, so the half casters' rounding is never restated here.
export function preparedFormula(ability: "int" | "wis" | "cha", mod: number, list: string, level: number): string {
  const levelPart = preparedLevelPart(list, level);
  const levelWords = levelPart === level ? `level (${level})` : `half your level, rounded down (${levelPart})`;
  const sum = `${ABILITY_NAMES[ability]} modifier (${formatModifier(mod)}) + ${levelWords}`;
  return mod + levelPart < 1 ? `${sum}, and never fewer than 1` : sum;
}

// The slots a class list is saved with (backlog F9), as the server works
// them (src/lib/srd/legality/spells.ts derivedSlots): one class that casts
// keeps its own table at its own level, two share the multiclass table, and
// a warlock's pact slots sit apart.
export function builderClassListSlots(
  classList: ClassEntry[],
  rowOf: (classId: string) => CastingClass | undefined,
): { slots: Record<string, { max: number; used: number }>; pact: { level: number; max: number; used: number } | null } {
  const [first] = classList;
  if (!first) {
    return { slots: {}, pact: null };
  }
  const profileFor = (entry: ClassEntry) => builderCasting(rowOf(entry.id), entry.subclass, entry.level).profile ?? undefined;
  const table = slotTableFor({ class: first.id, classes: classList }, profileFor);
  const warlock = classList.find((entry) => rowOf(entry.id)?.casterType === "pact");
  const pact = warlock ? pactSlotsFor(warlock.level) : null;
  return {
    slots: Object.fromEntries(Object.entries(table).map(([slotLevel, max]) => [slotLevel, { max, used: 0 }])),
    pact: pact ? { level: pact.level, max: pact.max, used: 0 } : null,
  };
}

// The slots the sheet is saved with, {level: {max, used}}: the preview, the
// build math table and the save all read this one (submit.ts), so the slots
// shown are the slots stored.
export function builderSpellSlots(
  klass: CastingClass | undefined | null,
  subclass: string | undefined | null,
  level: number,
): Record<string, { max: number; used: number }> {
  if (!klass) {
    return {};
  }
  const casting = builderCasting(klass, subclass, level);
  return Object.fromEntries(
    Object.entries(spellSlotsFor(klass.id, level, subclass, casting.profile)).map(([slotLevel, max]) => [
      slotLevel,
      { max, used: 0 },
    ]),
  );
}
