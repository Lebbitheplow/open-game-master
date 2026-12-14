// Only generated workshop diagnostics use these templates. Prose and author
// fields never enter this matcher, and the validators keep their English API.
import templates from "./workshop-system-templates.json";
import { displayCreatureType, displayText } from "./display";
import { translate, type Locale } from "./translate";
import { contentName, speciesTraitName } from "@/lib/content/names";
import { skillLabel, SRD_SKILLS } from "@/lib/srd";
import { damageWords, damageTypeWord, DAMAGE_TYPES } from "@/lib/dm/damage-logic";
import { reviewedRulesText } from "./rules-display-logic";
import { LANGUAGES, TOOL_PROFICIENCIES } from "@/lib/workshop/pickers";
import { languageName } from "./game-terms-logic";
import { CONDITIONS } from "@/lib/bestiary/kit";
import { CREATURE_TYPES } from "@/lib/bestiary/creature-type";
import { CLASS_IDS } from "@/app/workshop/homebrew/types";
import { WEAPON_PROPERTY_BLURBS } from "@/lib/help/terms";
import { speciesSpellsSummary, type SpeciesSpellGroup } from "@/lib/content/species-spells";
import { sumAsi, variantSummary, BREATH_AREAS, type SpeciesVariantOption } from "@/lib/content/species-variants";
import type { Ability } from "@/lib/schemas/sheet";
import { subclassChoiceSummary, type SubclassChoiceOption } from "@/lib/content/subclass-choices";
import { traitParagraphs } from "@/lib/workshop/species-traits";
import { describeHomebrew } from "@/lib/homebrew/gear";
import type { HomebrewKind } from "@/lib/schemas/homebrew";
import type { SrdWeapon } from "@/lib/srd/weapons";
import type { SrdArmor } from "@/lib/srd/armor";
import type { MagicItemEffect } from "@/lib/srd/magic-items";
import { itemEffectText, itemRarityLabel, wornPlaceLabel } from "./item-display-logic";
import { isWornPlace } from "@/lib/srd/worn-places";
import { spellMetadataValueText } from "./spell-display-logic";
import { STANDARD_LANGUAGES } from "@/lib/content/mechanics";

const knownLanguages = new Set<string>([...LANGUAGES, ...STANDARD_LANGUAGES]);

// The workshop's suggestions omit elemental dialects that existing species
// can already carry. An unknown author-defined language remains literal.
export function workshopLanguageName(value: string, locale: Locale): string {
  return knownLanguages.has(value) ? languageName(value, locale) : value;
}

export function workshopHomebrewSummary(kind: HomebrewKind, data: Record<string, unknown>, locale: Locale): string {
  if (locale !== "ru") return describeHomebrew(kind, data);
  const t = (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars);
  const levels = Object.keys((data.levels ?? {}) as Record<string, unknown>);
  if (kind === "hazard") {
    const type = String(data.hazardKind ?? "hazard");
    const block = data[type] as { summary?: string } | undefined;
    // The optional summary is the author's prose, even if it is English.
    return [t(type, { context: "workshop.summary" }), block?.summary ?? ""].filter(Boolean).join(": ").slice(0, 200);
  }
  if (kind === "spell") {
    const level = Number(data.level ?? 0), mech = data.mech as { resolution?: string } | undefined;
    return [level === 0 ? t("Cantrip") : t("level {level}", { level }), spellMetadataValueText(locale, "school", String(data.school ?? "")), mech?.resolution ? t(mech.resolution, { context: "workshop.summary" }) : "", data.concentration ? t("concentration") : ""].filter(Boolean).join(", ");
  }
  if (kind === "race") return `${workshopOptionLabel(String(data.size ?? ""), locale)}, ${t("Speed: {feet} ft", { feet: (data.speed as { walk?: number } | undefined)?.walk ?? 30 })}`;
  if (kind === "archetype") return [contentName("classes", String(data.classSlug ?? ""), locale), levels.length ? t("Feature levels: {count}", { count: levels.length }) : ""].filter(Boolean).join(", ");
  if (kind === "class") {
    const casting = String(data.casterType ?? "none");
    return [`d${data.hitDie ?? 8}`, casting === "none" ? "" : `${t(casting, { context: "workshop.casting-profile" })}, ${t("Spell list: {name}", { name: data.spellListFrom === "custom" ? t("its own", { context: "workshop.summary" }) : contentName("classes", String(data.spellListFrom ?? ""), locale) })}`, levels.length ? t("Feature levels: {count}", { count: levels.length }) : ""].filter(Boolean).join(", ");
  }
  if (kind === "background") return String(data.skill_proficiencies ?? "").split(/,\s*/).map(value => workshopOptionLabel(value, locale)).join(", ");
  if (kind === "feat") return data.prerequisite ? t("Requires: {prerequisite}", { prerequisite: workshopPublishedText(data, String(data.prerequisite), locale) }) : "";
  if (kind !== "item") return describeHomebrew(kind, data);
  const parts: string[] = [], weapon = data.weapon as SrdWeapon | undefined, armor = data.armor as SrdArmor | undefined;
  if (weapon) parts.push(`${t(weapon.category, { context: "weapon.category" })}, ${t(weapon.kind)}`, weapon.damage === "special" ? t("Special") : damageWords(t(weapon.damage, { context: "workshop.weapon-damage" }), locale), ...(weapon.properties ?? []).map(value => t(value, { context: "weapon.property" })));
  if (armor) parts.push(armor.category === "shield" ? `${t("Shield")} +${armor.baseAc}` : `${t(`${armor.category[0].toUpperCase()}${armor.category.slice(1)} armor`)}, КД ${armor.baseAc}`);
  const riders = data.weaponRiders as { bonus?: number; extra?: Array<{ dice: string; type: string }> } | undefined;
  if (riders?.bonus) parts.push(t("+{bonus} to attack and damage rolls", { bonus: riders.bonus }));
  for (const extra of riders?.extra ?? []) parts.push(`+${extra.dice} ${extra.type === "weapon" ? t("damage") : damageTypeWord(extra.type, locale)}`);
  const armorBonus = (data.armorRiders as { bonus?: number } | undefined)?.bonus;
  if (armorBonus) parts.push(`+${armorBonus} КД`);
  for (const effect of (data.effects as MagicItemEffect[] | undefined) ?? []) parts.push(itemEffectText(effect, locale));
  const charges = data.charges as { max?: number | string } | undefined;
  if (charges?.max) parts.push(t("Charges: {count}", { count: charges.max }));
  const spells = (Array.isArray(data.spells) ? data.spells : []) as Array<{ spell: string }>;
  if (spells.length) parts.push(t("Spells: {list}", { list: spells.map(row => contentName("spells", row.spell, locale)).join(", ") }));
  if (!weapon && !armor && isWornPlace(data.wornOn)) parts.push(wornPlaceLabel(data.wornOn, locale));
  if (data.requiresAttunement) parts.push(t("attunement"));
  if (data.cursed) parts.push(t("cursed"));
  if (typeof data.rarity === "string" && data.rarity) parts.push(itemRarityLabel(data.rarity, locale));
  return parts.join(", ") || t(String(data.itemKind ?? "gear"), { context: "workshop.summary" });
}

export function workshopOptionLabel(english: string, locale: Locale): string {
  const skill = english.toLowerCase().replace(/ /g, "_");
  if (SRD_SKILLS.some(row => row.id === skill)) return skillLabel(skill, locale);
  if (locale !== "ru") return english;
  if (/^(str|dex|con|int|wis|cha)$/i.test(english)) return translate(locale, english.toUpperCase());
  if (english === "simple" || english === "martial") return translate(locale, english, { context: "weapon.category" });
  if ((CLASS_IDS as readonly string[]).includes(english.toLowerCase())) return contentName("classes", english, locale);
  if (knownLanguages.has(english)) return languageName(english, locale);
  const tool = TOOL_PROFICIENCIES.find(value => value.toLowerCase() === english.toLowerCase());
  if (tool) return displayText(locale, tool);
  if ((DAMAGE_TYPES as readonly string[]).includes(english)) return damageTypeWord(english, locale);
  if (Object.hasOwn(WEAPON_PROPERTY_BLURBS, english)) return translate(locale, english, { context: "weapon.property" });
  if ((CREATURE_TYPES as readonly string[]).includes(english)) return displayCreatureType(locale, english);
  if ((CONDITIONS as readonly string[]).includes(english)) return displayText(locale, english[0].toUpperCase() + english.slice(1));
  return displayText(locale, english);
}

// These are armor-training enum values, not weapon properties or sizes.
export function workshopArmorTrainingLabel(value: string, locale: Locale): string {
  if (locale !== "ru") return value;
  const heading = ({ light: "Light armor", medium: "Medium armor", heavy: "Heavy armor", shields: "Shields" } as Record<string, string>)[value];
  return heading ? translate(locale, heading) : value;
}

export function workshopPublishedText(data: Record<string, unknown>, value: string, locale: Locale): string {
  const origin = data.copiedFrom as { source?: string } | undefined;
  return origin?.source === "published" || origin?.source === "bundled" ? reviewedRulesText(locale, value) : value;
}

export function workshopTraitsText(data: Record<string, unknown>, value: string, locale: Locale): string {
  const origin = data.copiedFrom as { source?: string } | undefined;
  if (origin?.source === "homebrew") return value;
  if (origin) return workshopPublishedText(data, value, locale);
  // Borrowing a published trait inserts an exact named definition. Only an
  // entire reviewed field qualifies; mixed/edited author prose stays intact.
  const names = [...traitParagraphs(value).keys()];
  return names.length && names.every(name => speciesTraitName("", name, locale) !== name) ? reviewedRulesText(locale, value) : value;
}

export function workshopSpeciesSpells(group: SpeciesSpellGroup | null | undefined, locale: Locale): string {
  if (locale !== "ru" || !group) return speciesSpellsSummary(group);
  const spells = group.spells.map(row => {
    const from = row.level > 1 ? translate(locale, " from level {level}", { level: row.level }) : "";
    const name = contentName("spells", row.spell, locale);
    if (row.circle === 0) return `${name} (${translate(locale, "Cantrip")})${from}`;
    const uses = translate(locale, row.rest === "short" ? "{count} uses per short rest" : "{count} uses per long rest", { count: row.uses ?? 1 });
    return `${name}${from}, ${uses}${row.slots ? translate(locale, ", or with a spell slot") : ""}`;
  });
  return `${spells.join("; ")} (${translate(locale, group.ability.toUpperCase())})`;
}

function choiceParts(option: Pick<SpeciesVariantOption, "resistances" | "skills" | "languages" | "tools">, locale: Locale): string[] {
  const t = (key: string, list: string[]) => translate(locale, key, { list: list.join(", ") });
  return [
    option.resistances?.length ? t("resists {list} damage", option.resistances.map(value => damageTypeWord(value, locale))) : "",
    option.skills?.length ? t("proficient in {list}", option.skills.map(value => skillLabel(value, locale))) : "",
    option.tools?.length ? t("proficient with {list}", option.tools.map(value => workshopOptionLabel(value, locale))) : "",
    option.languages?.length ? t("speaks {list}", option.languages.map(value => languageName(value, locale))) : "",
  ].filter(Boolean);
}

export function workshopSpeciesChoice(option: SpeciesVariantOption, locale: Locale, baseAsi?: Partial<Record<Ability, number>>): string {
  if (locale !== "ru") return variantSummary(option, baseAsi);
  const asi = baseAsi ? sumAsi(baseAsi, option.asi) : option.asi ?? {};
  const parts = Object.entries(asi).filter(([, value]) => value).map(([ability, value]) => `+${value} ${translate(locale, ability.toUpperCase())}`);
  parts.push(...choiceParts(option, locale));
  if (option.breath) parts.push(translate(locale, "breath weapon: {type}, {area}, {ability} save", { type: damageTypeWord(option.breath.damageType, locale), area: displayText(locale, BREATH_AREAS[option.breath.shape]), ability: translate(locale, option.breath.save.toUpperCase()) }));
  if (option.spells?.spells.length) parts.push(workshopSpeciesSpells(option.spells, locale));
  // These are stored author/source lines; unknown text stays exactly as is.
  if (option.lines?.length) parts.push(...option.lines);
  return parts.join("; ") || translate(locale, "nothing beyond its words");
}

export function workshopSubclassChoice(option: SubclassChoiceOption, locale: Locale): string {
  if (locale !== "ru") return subclassChoiceSummary(option);
  const parts = choiceParts(option, locale);
  if (option.damageType) parts.unshift(translate(locale, "{type} is its element", { type: damageTypeWord(option.damageType, locale) }));
  for (const [level, names] of Object.entries(option.spells ?? {}).sort(([a], [b]) => Number(a) - Number(b))) {
    parts.push(translate(locale, "always prepared: {list} from level {level}", { list: names.map(name => contentName("spells", name, locale)).join(", "), level }));
  }
  return parts.join("; ") || translate(locale, "nothing beyond its words");
}

const escaped = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const patterns = templates.filter(key => /\{v\d+\}/.test(key)).map(key => {
  const names: string[] = [];
  const parts = key.split(/(\{v\d+\})/);
  const pattern = parts.map(part => {
    if (!/^\{v\d+\}$/.test(part)) return escaped(part);
    names.push(part.slice(1, -1));
    // Two adjacent slots are the engine's number and English plural suffix,
    // or a capital and the rest of a class id. Prefer the nonempty first.
    return "([\\s\\S]*?)";
  }).join("");
  return { key, names, pattern: new RegExp(`^${pattern}$`) };
});

function categoryWords(value: string, locale: Locale): string {
  return value.split(/( and |, )/).map(word => word === " and " ? " и " : displayText(locale, word)).join("");
}

export function workshopSystemText(text: string, locale: Locale): string {
  if (locale !== "ru") return text;
  if (templates.includes(text)) return translate(locale, text, { context: "workshop.system" });
  const exact = displayText(locale, text);
  if (exact !== text) return exact;
  for (const { key, names, pattern } of patterns) {
    const match = pattern.exec(text);
    if (!match) continue;
    const vars = Object.fromEntries(names.map((name, i) => [name, match[i + 1]]));
    if (key.startsWith("Grants {v0} skill{v1}")) { vars.v0 += vars.v1.replace(/s$/, ""); vars.v1 = ""; }
    if (key.startsWith("A feature before")) { vars.v0 += vars.v1.replace(/(?:st|nd|rd|th)$/, ""); vars.v1 = ""; vars.v2 = contentName("classes", vars.v2, locale); }
    if (key.startsWith("{v0}{v1} subclasses")) { vars.v0 = contentName("classes", vars.v0 + vars.v1, locale); vars.v1 = ""; }
    if (key.includes("takes their subclass") && vars.v2) vars.v2 = contentName("classes", vars.v2, locale);
    if (key.startsWith("Runs at the table as")) vars.v0 = contentName("feats", vars.v0, locale);
    if (key === "Heals: {v0}") vars.v0 = workshopSystemText(vars.v0, locale);
    if (key.startsWith("From its words")) vars.v0 = vars.v0.split("; ").map(grant => workshopGrantText(grant, locale)).join("; ");
    if (key.includes("playable races are")) vars.v0 = displayText(locale, vars.v0);
    if (key.includes("resists {v1}")) vars.v1 = categoryWords(vars.v1, locale);
    if (key.includes("raises {v1} by")) vars.v1 = displayText(locale, vars.v1);
    if (key.startsWith("DC {v0}: {v1}")) vars.v1 = displayText(locale, vars.v1);
    if (key.startsWith("A full caster")) vars.v0 = /^a d\d+ hit die$/.test(vars.v0) ? `костью хитов ${vars.v0.split(" ")[1]}` : displayText(locale, vars.v0);
    if (key.includes("averages")) vars.v0 = damageWords(vars.v0, locale);
    if (key.startsWith("A {v0} bonus")) vars.v0 = vars.v0 === "save" ? translate(locale, "Saving throw") : translate(locale, vars.v0);
    if (key.startsWith("Setting")) vars.v0 = translate(locale, vars.v0);
    if (key.includes("against {v1}")) vars.v1 = categoryWords(vars.v1, locale);
    if (key.startsWith("+{v0} to {v1}:")) vars.v1 = skillLabel(vars.v1.replace(/ /g, "_"), locale);
    if (key.startsWith("Casts {v0}")) { vars.v0 = contentName("spells", vars.v0, locale); vars.v2 = translate(locale, vars.v2, { context: "item.rarity" }); }
    if (key.includes("a {v3} spell")) vars.v3 = displayText(locale, vars.v3);
    if (key.includes("open tile{v1}")) { vars.v0 += vars.v1.replace(/s$/, ""); vars.v1 = ""; vars.v2 += vars.v3.replace(/s$/, ""); vars.v3 = ""; }
    return translate(locale, key, { ...vars, context: "workshop.system" });
  }
  return text;
}

// featGrantWords produces these closed shapes from parsed grants, not an
// author's sentence. Known skills/spells keep the same shared vocabulary.
export function workshopGrantText(text: string, locale: Locale): string {
  if (locale !== "ru") return text;
  const exact = displayText(locale, text);
  if (exact !== text) return exact;
  const count = /^(no|one|two|three|four|five|\d+) (skill|tool|language|weapon|cantrip)s? of the player's choice$/.exec(text);
  if (count) return translate(locale, "{count} {kind} of the player's choice", { count: ({ no: "0", one: "1", two: "2", three: "3", four: "4", five: "5" } as Record<string, string>)[count[1]] ?? count[1], kind: translate(locale, count[2], { context: "workshop.grant.kind" }) });
  const ability = /^\+1 to (.+)$/.exec(text);
  if (ability) return `+1: ${ability[1].split(" or ").map(value => displayText(locale, value)).join(" или ")}`;
  const list = (value: string, show: (part: string) => string) => value.split(/, | and | or /).map(show).join(", ");
  const training = /^proficiency (in|with) (.+)$/.exec(text);
  if (training) return `${translate(locale, "Proficiency")}: ${list(training[2], value => {
    const option = workshopOptionLabel(value, locale);
    return option !== value ? option : contentName("items", value, locale);
  })}`;
  const armor = /^(.+) training$/.exec(text);
  if (armor && armor[1].split(/, | and /).every(value => /^(?:light|medium|heavy) armor$|^shields$/.test(value))) return translate(locale, "Armor training: {list}", { list: list(armor[1], value => displayText(locale, value[0].toUpperCase() + value.slice(1))) });
  const weapons = /^(\d+) weapons$/.exec(text);
  if (weapons) return translate(locale, "Weapons: {count}", { count: weapons[1] });
  const spellChoice = /^(no|one|two|three|four|five|\d+) level (\d+) spells? of the player's choice$/.exec(text);
  if (spellChoice) return translate(locale, "Level {level} spells: {count}, chosen by the player", { level: spellChoice[2], count: ({ no: "0", one: "1", two: "2", three: "3", four: "4", five: "5" } as Record<string, string>)[spellChoice[1]] ?? spellChoice[1] });
  const taught = /^the (.+) (cantrips?|spells?)$/.exec(text);
  if (taught) return translate(locale, taught[2].startsWith("cantrip") ? "Cantrips: {list}" : "Spells: {list}", { list: list(taught[1], value => contentName("spells", value, locale)) });
  const damage = /^a choice of (.+) damage$/.exec(text);
  if (damage) return translate(locale, "Damage type choice: {list}", { list: list(damage[1], value => damageTypeWord(value, locale)) });
  const any = /^(no|one|two|three|four|five|\d+) (.+) in any combination$/.exec(text);
  if (any) return translate(locale, "{count} choices in any combination: {list}", { count: ({ no: "0", one: "1", two: "2", three: "3", four: "4", five: "5" } as Record<string, string>)[any[1]] ?? any[1], list: list(any[2], value => translate(locale, value, { context: "workshop.grant.kind" })) });
  const languages = text.split(/, | and /);
  if (languages.every(value => knownLanguages.has(value))) return languages.map(value => languageName(value, locale)).join(", ");
  return text;
}
