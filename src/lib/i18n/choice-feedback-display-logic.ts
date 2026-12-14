// Presentation of known rule-engine refusals. The original response remains
// the value used by the engine, and unrecognized author text stays literal.
import { contentName, subclassName, classFeatureName, speciesTraitName } from "@/lib/content/names";
import { displaySpellSchool, displayText } from "./display";
import { abilityDisplayName } from "./game-terms-logic";
import { translate, type Locale } from "./translate";

export function prerequisiteDisplayText(raw: string, locale: Locale): string {
  if (locale !== "ru") return raw;
  if (!/^(?:Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) \d+(?: (?:and|or) (?:Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) \d+)*$/.test(raw)) return displayText(locale, raw);
  return raw.replace(/Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma|\band\b|\bor\b/g, word => translate(locale, word));
}

export function choiceFeedbackText(raw: string, locale: Locale): string {
  if (locale !== "ru") return raw;
  const t = (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars);
  const school = /^(An Eldritch Knight|An Arcane Trickster|A Soulspy|An Underfoot) of level (\d+) learns (\w+) and (\w+) spells, and (\d+) from any other school; this would make (\d+)\. Pick an (\w+) or (\w+) spell instead\.$/.exec(raw);
  if (school && school[3] === school[7] && school[4] === school[8]) {
    const who = school[1].replace(/^(?:An?|The) /, "");
    const classId = who === "Eldritch Knight" ? "fighter" : "rogue";
    return t("{subclass} at level {level} learns spells from {first} and {second}, plus {allowed} from other schools; this selection would contain {actual}. Choose a spell from {first} or {second} instead.", { subclass: abilityDisplayName(subclassName(classId, who, locale), locale), level: school[2], first: displaySpellSchool(locale, school[3]), second: displaySpellSchool(locale, school[4]), allowed: school[5], actual: school[6] });
  }
  const into = /^Multiclassing into (.+) requires (.+)\.$/.exec(raw);
  if (into) return t("Multiclassing into {class} requires {prerequisite}.", { class: contentName("classes", into[1], locale), prerequisite: prerequisiteDisplayText(into[2], locale) });
  const leaving = /^Leaving (.+) for another class requires (.+) \(RAW checks both directions\)\.$/.exec(raw);
  if (leaving) return t("Leaving {class} for another class requires {prerequisite} (RAW checks both directions).", { class: contentName("classes", leaving[1], locale), prerequisite: prerequisiteDisplayText(leaving[2], locale) });
  const held = /^They already have levels in (.+)\.$/.exec(raw);
  if (held) return t("They already have levels in {class}.", { class: contentName("classes", held[1], locale) });
  const cap = /^At most (\d+) classes per character\.$/.exec(raw);
  if (cap) return t("At most {count} classes per character.", { count: cap[1] });
  const hp = /^\+(\d+) (hill dwarf toughness|Tough|Draconic Resilience|for the levels already held)$/.exec(raw);
  if (hp) return hp[2] === "for the levels already held"
    ? t("+{count} for the levels already held", { count: hp[1] })
    : `+${hp[1]} ${hp[2] === "hill dwarf toughness" ? speciesTraitName("hill-dwarf", "Dwarven Toughness", locale) : hp[2] === "Draconic Resilience" ? classFeatureName("sorcerer", hp[2], locale) : contentName("feats", hp[2], locale)}`;
  return displayText(locale, raw);
}
