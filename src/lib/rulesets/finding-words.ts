import { itemEngineSummary, type Finding } from "./validate";
import { pluralOf } from "@/lib/messages-logic";
import { contentName } from "@/lib/content/names";
import { workshopOptionLabel } from "@/lib/workshop/option-labels";
import { skillLabel } from "@/lib/srd/skill-labels";
import { damageTypeWord, damageWords } from "@/lib/dm/damage-logic";
import { hasMessage, hasPlural, translatePlural, type Locale } from "@/lib/i18n/translate";
type T = ((key: string, vars?: Record<string, string | number>) => string) & { locale?: Locale };

// Diagnostic writers keep their canonical text and an uninterpolated key.
// Translate only the typed parameters of those known messages, never an
// author's description or names quoted as the subject of a diagnostic.
export function findingWords(finding: Finding, t: T): string {
  const locale = t.locale ?? "en";
  if (finding.itemSummary && hasMessage(locale, "The engine runs {effects}. Anything else the description says is the GM's to run.")) {
    return itemEngineSummary(finding.itemSummary, {
      t, tp: pluralOf(t), damage: value => damageWords(value, locale),
      spell: value => contentName("spells", value, locale),
    }) ?? finding.text;
  }
  const message = finding.message;
  if (message?.plural && hasPlural(locale, message.key, message.plural)) {
    return translatePlural(locale, message.key, message.plural, { ...message.vars, count: Number(message.vars?.count) });
  }
  const keyText = message?.key ?? finding.text;
  if (!hasMessage(locale, keyText, "workshop.system") && !hasMessage(locale, keyText)) return finding.text;
  if (!finding.message) return t(finding.text, { context: "workshop.system" });
  const { key } = finding.message;
  const vars = { ...finding.message.vars };
  const option = (value: string | number | undefined) => workshopOptionLabel(String(value ?? ""), locale);
  const categories = (value: string | number | undefined) => String(value ?? "").split(/( and |, )/).map(part => part === " and " ? t(" and ") : option(part)).join("");
  // Slot names identify system values. Unrecognized slots, quoted source
  // examples and names supplied by an author are interpolated verbatim.
  if (message?.publication) {
    vars.name = contentName(message.publication, String(vars.name), locale);
    if (vars.feat) vars.feat = vars.feat === "the feat" ? t("the feat") : contentName("feats", String(vars.feat), locale);
  }
  if (vars.grants) vars.grants = String(vars.grants).split("; ").map(grant => generatedGrantWords(grant, t)).join("; ");
  if (vars.className) vars.className = contentName("classes", String(vars.className), locale);
  if (vars.publishedFeat) {
    vars.publishedFeat = contentName("feats", String(vars.publishedFeat), locale);
    if (!vars.authorName) vars.authorName = t("this feat", { context: "workshop.system" });
  }
  if (vars.creatureTypes) vars.creatureTypes = categories(vars.creatureTypes);
  if (vars.damageTypes) vars.damageTypes = String(vars.damageTypes).split(" and ")
    .map(type => damageTypeWord(type, locale)).join(t(" and "));
  for (const slot of ["size", "ability", "severity", "targets", "spellGroup"]) {
    if (vars[slot]) vars[slot] = option(vars[slot]);
  }
  if (vars.training) {
    const die = /^a (d\d+) hit die$/.exec(String(vars.training));
    vars.training = die ? t("a {die} hit die", { die: die[1] }) : option(vars.training);
  }
  if (vars.bonusType) vars.bonusType = vars.bonusType === "save" ? t("Saving throw") : option(vars.bonusType);
  if (vars.skill) vars.skill = skillLabel(String(vars.skill).replaceAll(" ", "_"), locale);
  if (vars.spell) vars.spell = contentName("spells", String(vars.spell), locale);
  if (vars.rarity) vars.rarity = t(String(vars.rarity), { context: "item.rarity" });
  if (vars.damage) {
    const damage = /^(\d*d\d+(?:[+-]\d+)?) (\w+)$/.exec(String(vars.damage));
    if (damage) vars.damage = `${damage[1]} ${damageTypeWord(damage[2], locale)}`;
  }
  return t(key, { ...vars, context: "workshop.system" });
}

// featGrantWords emits these closed phrases from parsed grants. This input
// is never the feat's authored description; names and mechanical text stay
// in the original draft. Unknown phrases remain literal.
function generatedGrantWords(text: string, t: T): string {
  const locale = t.locale ?? "en";
  const option = (value: string) => workshopOptionLabel(value, locale);
  const list = (value: string, show: (part: string) => string) => value.split(/, | and | or /).map(show).join(", ");
  const number = (word: string) => ["no", "one", "two", "three", "four", "five"].includes(word) ? ["no", "one", "two", "three", "four", "five"].indexOf(word) : word;
  const count = /^(no|one|two|three|four|five|\d+) (skill|tool|language|weapon|cantrip)s? of the player's choice$/.exec(text);
  if (count) return t("{count} {kind} of the player's choice", { count: number(count[1]), kind: t(count[2], { context: "workshop.grant.kind" }) });
  if (text === "+1 to an ability score of the player's choice") return t(text, { context: "workshop.system" });
  const ability = /^\+1 to (.+)$/.exec(text);
  if (ability) return t("+1: {abilities}", { abilities: list(ability[1], option) });
  const training = /^proficiency (?:in|with) (.+)$/.exec(text);
  if (training) return t("Proficiency: {list}", { list: list(training[1], value => {
    const word = option(value);
    return word !== value ? word : contentName("items", value, locale);
  }) });
  const armor = /^(.+) training$/.exec(text);
  if (armor && armor[1].split(/, | and /).every(value => /^(?:light|medium|heavy) armor$|^shields$/.test(value))) return t("Armor training: {list}", { list: list(armor[1], value => option(value.charAt(0).toUpperCase() + value.slice(1))) });
  const weapons = /^(\d+) weapons$/.exec(text);
  if (weapons) return t("Weapons: {count}", { count: weapons[1] });
  const spellChoice = /^(no|one|two|three|four|five|\d+) level (\d+) spells? of the player's choice$/.exec(text);
  if (spellChoice) return t("Level {level} spells: {count}, chosen by the player", { level: spellChoice[2], count: number(spellChoice[1]) });
  const taught = /^the (.+) (cantrips?|spells?)$/.exec(text);
  if (taught) return t(taught[2].startsWith("cantrip") ? "Cantrips: {list}" : "Spells: {list}", { list: list(taught[1], value => contentName("spells", value, locale)) });
  const damage = /^a choice of (.+) damage$/.exec(text);
  if (damage) return t("Damage type choice: {list}", { list: list(damage[1], value => damageTypeWord(value, locale)) });
  const any = /^(no|one|two|three|four|five|\d+) (.+) in any combination$/.exec(text);
  if (any) return t("{count} choices in any combination: {list}", { count: number(any[1]), list: list(any[2], value => t(value, { context: "workshop.grant.kind" })) });
  return option(text);
}
