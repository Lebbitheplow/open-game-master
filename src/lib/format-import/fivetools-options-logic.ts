import { clean, numberOf, SIZE_WORDS, SHORT_ABILITY, type TableRow } from "./format-logic.ts";
import { entriesProse, entriesText, renderTags, rollRange, type TagRefs } from "./fivetools-text-logic.ts";

// 5etools character options in the Homebrew editor's own fields: a feat, a
// background (its grants as picks), a species, a class with its features by
// level, a subclass, an optional feature, and a roll table. What the
// editor has no field for stays in the entry's text and is said. Pure.

type Json = Record<string, unknown>;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);
const record = (value: unknown): Json => (value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {});
const titled = (value: string) => value.replace(/\b[a-z]/g, (letter) => letter.toUpperCase()).replace(/ Of /g, " of ");
const bare = (value: unknown) => clean(String(value ?? "").split("|")[0]);

// The classes and species of SRD 5.1, which a subclass or subspecies in a
// file may be built on.
export const SRD_CLASSES = ["barbarian", "bard", "cleric", "druid", "fighter", "monk", "paladin", "ranger", "rogue", "sorcerer", "warlock", "wizard"];
export const SRD_SPECIES = ["dwarf", "elf", "halfling", "human", "dragonborn", "gnome", "half-elf", "half-orc", "tiefling"];

const ABILITY_WORDS: Record<string, string> = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };

// "Level 4", "Strength 13 or higher", "Elf", "The ability to cast at least one spell".
export function prerequisiteText(value: unknown): string {
  const options = list(value).map((raw) => {
    const holder = record(raw);
    const parts: string[] = [];
    const level = holder.level;
    if (level !== undefined) {
      const at = typeof level === "number" ? level : numberOf(record(level).level);
      const klass = clean(record(record(level).class).name);
      parts.push(`${klass ? `${klass} ` : ""}level ${at}`);
    }
    for (const group of list(holder.ability)) {
      parts.push(Object.entries(record(group)).map(([key, score]) => `${ABILITY_WORDS[key] ?? key} ${score} or higher`).join(" or "));
    }
    const species = list(holder.race).map((race) => [clean(record(race).name), clean(record(race).subrace)].filter(Boolean).join(" ")).filter(Boolean);
    if (species.length) parts.push(species.map(titled).join(" or "));
    if (holder.spellcasting || holder.spellcasting2020 || holder.spellcastingFeature) parts.push("The ability to cast at least one spell");
    for (const proficiency of list(holder.proficiency)) parts.push(`Proficiency with ${Object.keys(record(proficiency)).map((key) => `${record(proficiency)[key]} ${key}`.trim()).join(", ")}`);
    if (holder.feat) parts.push(list(holder.feat).map((feat) => titled(bare(feat))).join(", "));
    if (holder.other) parts.push(renderTags(holder.other));
    if (holder.otherSummary) parts.push(renderTags(record(holder.otherSummary).entry));
    return parts.filter(Boolean).join(", ");
  });
  return options.filter(Boolean).join("; or ").slice(0, 200);
}

export function featOf(entity: Json, refs: TagRefs): { data: Json; unread: string[] } {
  const unread: string[] = [];
  const data: Json = { desc: entriesProse(entity.entries, refs), prerequisite: prerequisiteText(entity.prerequisite) };
  if (list(entity.ability).length) unread.push("Its ability score increase is told in its text; the editor has no field for it.");
  if (!data.desc) unread.push("It has no description.");
  return { data, unread };
}

// What one option of each 5etools optional feature list is called, by its
// featureType code: the noun of its pool (fivetools-pools-logic.ts).
export const FEATURE_TYPES: Record<string, string> = {
  EI: "Eldritch Invocation",
  "MV:B": "Maneuver",
  MV: "Maneuver",
  MM: "Metamagic",
  "FS:F": "Fighting Style",
  "FS:R": "Fighting Style",
  "FS:P": "Fighting Style",
  "FS:B": "Fighting Style",
  FS: "Fighting Style",
  PB: "Pact Boon",
  AI: "Artificer Infusion",
  ED: "Elemental Discipline",
  AS: "Arcane Shot",
  RN: "Rune",
};

// An optional feature that names no list of options (no featureType) as
// a feat; one that does joins its list's option pool (fivetools-pools-logic.ts).
export function optionalFeatureOf(entity: Json, refs: TagRefs): { data: Json; unread: string[]; notes: string[] } {
  const feat = featOf(entity, refs);
  feat.unread = feat.unread.filter((line) => !line.startsWith("Its ability score"));
  return { data: feat.data, unread: feat.unread, notes: ["An optional feature that names no list of options, brought in as a feat."] };
}

export const SKILL_IDS = [
  "acrobatics", "animal_handling", "arcana", "athletics", "deception", "history", "insight", "intimidation", "investigation",
  "medicine", "nature", "perception", "performance", "persuasion", "religion", "sleight_of_hand", "stealth", "survival",
];
const skillId = (key: string) => key.toLowerCase().replace(/[\s-]+/g, "_");

// [{ "history": true, "insight": true }] or [{ "choose": { "from": [...], "count": 2 } }]
function skillGrants(value: unknown): { skills: string[]; choice: { count: number; from: string[] } | null } {
  const first = record(list(value)[0]);
  const skills = Object.entries(first)
    .filter(([key, on]) => on === true && SKILL_IDS.includes(skillId(key)))
    .map(([key]) => skillId(key));
  const choose = record(first.choose);
  const from = list(choose.from).map((key) => skillId(String(key))).filter((key) => SKILL_IDS.includes(key));
  const any = numberOf(first.any);
  const count = numberOf(choose.count) ?? (from.length ? 1 : (any ?? 0));
  return { skills, choice: count ? { count, from: any && !from.length ? SKILL_IDS : from } : null };
}

const trueKeys = (value: unknown) =>
  Object.entries(record(list(value)[0]))
    .filter(([key, on]) => on === true && key !== "choose")
    .map(([key]) => titled(bare(key)));

export function backgroundOf(entity: Json, refs: TagRefs, edition: "2014" | "2024"): { data: Json; unread: string[] } {
  const unread: string[] = [];
  const skills = skillGrants(entity.skillProficiencies);
  const languages = record(list(entity.languageProficiencies)[0]);
  const known = Object.entries(languages).filter(([key, on]) => on === true && !key.startsWith("any")).map(([key]) => titled(key));
  const anyLanguages = numberOf(languages.anyStandard) ?? numberOf(languages.any) ?? numberOf(record(languages.choose).count) ?? 0;
  const tools = trueKeys(entity.toolProficiencies);
  const equipment: string[] = [];
  let purse = 0;
  for (const raw of list(record(list(entity.startingEquipment)[0])._)) {
    if (typeof raw === "string") equipment.push(renderTags(raw));
    else {
      const holder = record(raw);
      if (holder.value) purse += Math.round((numberOf(holder.value) ?? 0) / 100);
      else if (holder.item) {
        const quantity = numberOf(holder.quantity) ?? 1;
        const name = clean(holder.displayName) || titled(bare(holder.item));
        for (let count = 0; count < Math.min(quantity, 20); count += 1) equipment.push(name);
      } else if (holder.special) equipment.push(renderTags(holder.special));
      else if (holder.equipmentType) equipment.push(titled(clean(holder.equipmentType).replace(/([A-Z])/g, " $1")));
    }
  }
  if (list(entity.startingEquipment).length > 1) unread.push("It offers a choice of starting kit; the first choice was read.");
  // Its feature: the section the file marks as one, or named "Feature: ...".
  let feature = "";
  let featureDesc = "";
  const rest: unknown[] = [];
  for (const raw of list(entity.entries)) {
    const holder = record(raw);
    const name = renderTags(holder.name);
    if (!feature && (record(holder.data).isFeature || /^feature:/i.test(name))) {
      feature = name.replace(/^feature:\s*/i, "");
      featureDesc = entriesProse(holder.entries, refs);
    } else if (holder.type === "list" && list(holder.items).every((item) => /^(skill|tool|language|equipment)/i.test(renderTags(record(item).name)))) {
      // The proficiency summary the grants already say.
    } else rest.push(raw);
  }
  if (edition === "2024" && (entity.ability || entity.feats)) unread.push("Its ability score increase and origin feat are the 2024 rules' and were not read.");
  const data: Json = {
    desc: entriesProse(rest, refs),
    feature,
    feature_desc: featureDesc,
    grants: {
      skills: skills.skills,
      ...(skills.choice ? { skillChoice: skills.choice } : {}),
      tools,
      languages: anyLanguages,
      knownLanguages: known,
      equipment,
      purse,
    },
  };
  if (!feature) unread.push("No feature was found in its text.");
  return { data, unread };
}

// A species, with a subspecies laid over it when it is one.
export function speciesOf(entity: Json, refs: TagRefs, parent: Json | null): { data: Json; unread: string[] } {
  const unread: string[] = [];
  const merged = parent ? { ...parent, ...entity, entries: [...list(parent.entries), ...list(entity.entries)], ability: [...list(parent.ability), ...list(entity.ability)] } : entity;
  const size = SIZE_WORDS[String(list(merged.size)[0] ?? "M")] ?? "Medium";
  const speed = typeof merged.speed === "number" ? merged.speed : numberOf(record(merged.speed).walk) ?? 30;
  // Flying, swimming and climbing, each feet or `true` for its walking
  // speed (src/lib/homebrew/species-speeds.ts); burrowing has no field.
  const speeds: Json = {};
  for (const mode of ["fly", "swim", "climb"]) {
    const raw = record(merged.speed)[mode];
    const feet = raw === true ? "walk" : typeof raw === "number" ? raw : numberOf(record(raw).number);
    if (feet !== null && feet !== undefined && feet !== 0) speeds[mode] = feet;
  }
  if (record(merged.speed).burrow) unread.push("Its burrowing speed is told in its traits; a species has no burrowing speed field.");
  const asi: Array<{ attributes: string[]; value: number }> = [];
  let asiChoice: Json | null = null;
  for (const group of list(merged.ability)) {
    for (const [key, value] of Object.entries(record(group))) {
      if (key === "choose") {
        const choose = record(value);
        const from = list(choose.from).map(String).filter((ability) => ability in SHORT_ABILITY);
        asiChoice = { count: numberOf(choose.count) ?? 1, amount: numberOf(choose.amount) ?? 1, ...(from.length ? { from } : {}) };
      } else if (ABILITY_WORDS[key] && numberOf(value)) asi.push({ attributes: [ABILITY_WORDS[key]], value: numberOf(value) ?? 0 });
    }
  }
  const languages = record(list(merged.languageProficiencies)[0]);
  const skills = skillGrants(merged.skillProficiencies);
  const traits = list(merged.entries)
    .map((raw) => record(raw))
    .filter((entry) => !/^(age|size|speed|alignment|languages?)$/i.test(renderTags(entry.name)))
    .map((entry) => entriesText([entry], refs).join(" "))
    .filter(Boolean)
    .join("\n\n");
  const data: Json = {
    desc: entriesProse(record(merged.fluff).entries, refs),
    traits,
    size,
    speed: { walk: speed, ...speeds },
    languages: Object.entries(languages).filter(([key, on]) => on === true && !key.startsWith("any") && key !== "other").map(([key]) => titled(key)),
    ...(numberOf(languages.anyStandard) ? { bonusLanguages: numberOf(languages.anyStandard) } : {}),
    vision: numberOf(merged.darkvision) ? `Darkvision ${numberOf(merged.darkvision)} ft.` : "",
    asi,
    ...(asiChoice ? { asiChoice } : {}),
    ...(skills.skills.length ? { skills: skills.skills } : {}),
    ...(skills.choice ? { skillChoice: skills.choice } : {}),
    ...(trueKeys(merged.toolProficiencies).length ? { tools: trueKeys(merged.toolProficiencies) } : {}),
    ...(trueKeys(merged.weaponProficiencies).length ? { weapons: trueKeys(merged.weaponProficiencies) } : {}),
    ...(trueKeys(merged.armorProficiencies).length ? { armor: trueKeys(merged.armorProficiencies).map((armor) => armor.toLowerCase()) } : {}),
  };
  const parentName = clean(entity.raceName).toLowerCase();
  if (SRD_SPECIES.includes(parentName)) data.parentRace = parentName;
  if (!traits) unread.push("No traits were found in its text.");
  if (merged.additionalSpells) unread.push("The spells it grants are told in its traits; add them under its spells in the editor.");
  return { data, unread };
}

const ARMOR_WORDS: Record<string, string> = { light: "light", medium: "medium", heavy: "heavy", shield: "shields", shields: "shields" };
const CASTER: Record<string, string> = { full: "full", "1/2": "half", artificer: "half", pact: "pact" };
const LIST_FOR_ABILITY: Record<string, string> = { int: "wizard", wis: "cleric", cha: "sorcerer" };

export type FeatureIndex = Map<string, Json>;
export const featureKey = (name: string, className: string, level: number, subclass = "") => `${name}|${className}|${subclass}|${level}`.toLowerCase();

// A feature's rows: the feature itself when it has its own words, and each
// feature its text only points at ("refSubclassFeature"), as rows of their
// own at their own level.
function featureRows(entity: Json, refs: TagRefs, index: FeatureIndex, subclass: string, className: string, unread: string[]): Array<{ level: number; n: string; d: string }> {
  const rows: Array<{ level: number; n: string; d: string }> = [];
  const own = list(entity.entries).filter((entry) => !/^ref(Sub)?[cC]lassFeature$/.test(String(record(entry).type ?? "")));
  const level = numberOf(entity.level) ?? 1;
  const text = entriesProse(own, refs);
  if (text) rows.push({ level, n: renderTags(entity.name), d: text });
  for (const entry of list(entity.entries)) {
    const holder = record(entry);
    const pointer = String(holder.subclassFeature ?? holder.classFeature ?? "");
    if (!pointer) continue;
    const parts = pointer.split("|");
    const name = parts[0] ?? "";
    const at = Number(holder.subclassFeature ? parts[5] : parts[3]) || level;
    const found = index.get(featureKey(name, className, at, holder.subclassFeature ? (parts[3] ?? subclass) : ""));
    if (found) rows.push(...featureRows(found, refs, index, subclass, className, unread));
    else unread.push(`Its feature ${name} (level ${at}) is not in this file.`);
  }
  return rows;
}

const FEATURE_TEXT = 1_500;

function levelsOf(pointers: unknown, refs: TagRefs, index: FeatureIndex, className: string, subclass: string, unread: string[]): { levels: Record<string, Array<{ n: string; d: string }>>; subclassAt: number | null } {
  const levels: Record<string, Array<{ n: string; d: string }>> = {};
  let subclassAt: number | null = null;
  for (const raw of list(pointers)) {
    const pointer = typeof raw === "string" ? raw : String(record(raw).classFeature ?? record(raw).subclassFeature ?? "");
    if (!pointer) continue;
    const parts = pointer.split("|");
    const name = parts[0] ?? "";
    const level = Number(subclass ? parts[5] : parts[3]) || 1;
    if (typeof raw === "object" && record(raw).gainSubclassFeature && subclassAt === null) subclassAt = level;
    const found = index.get(featureKey(name, className, level, subclass ? (parts[3] ?? subclass) : ""));
    const rows = found ? featureRows(found, refs, index, subclass, className, unread) : [{ level, n: name, d: "" }];
    if (!found) unread.push(`Its feature ${name} (level ${level}) is not in this file; only its name came.`);
    for (const row of rows) {
      if (row.d.length > FEATURE_TEXT) unread.push(`The text of ${row.n} is longer than a feature holds; its end was left out.`);
      const at = String(Math.max(1, Math.min(20, row.level)));
      const kept = (levels[at] ??= []);
      if (kept.length >= 8) {
        unread.push(`Level ${at} has more than 8 features; ${row.n} was left out.`);
        continue;
      }
      kept.push({ n: row.n.slice(0, 80), d: row.d.slice(0, FEATURE_TEXT) });
    }
  }
  return { levels, subclassAt };
}

export function classOf(entity: Json, refs: TagRefs, index: FeatureIndex, ownSpells: string[]): { data: Json; unread: string[] } {
  const unread: string[] = [];
  const className = clean(entity.name);
  const start = record(entity.startingProficiencies);
  const skills = record(list(start.skills)[0]);
  const choose = record(skills.choose);
  const from = list(choose.from).map((key) => skillId(String(key))).filter((key) => SKILL_IDS.includes(key));
  const any = numberOf(skills.any);
  const saves = list(entity.proficiency).map(String).filter((key) => key in SHORT_ABILITY).slice(0, 2);
  if (saves.length !== 2) unread.push("It does not name two saving throws; pick them in the editor.");
  const progression = clean(entity.casterProgression);
  const casterType = CASTER[progression] ?? "none";
  if (progression === "1/3") unread.push("It casts as a third caster, which a workshop class does not; its spellcasting was left out.");
  const ability = clean(entity.spellcastingAbility);
  const { levels, subclassAt } = levelsOf(entity.classFeatures, refs, index, className, "", unread);
  if (subclassAt !== null && subclassAt > 3) unread.push(`It takes its subclass at level ${subclassAt}; a workshop class takes one by level 3, so it was set to 3.`);
  const custom = casterType !== "none" && ownSpells.length > 0;
  if (casterType !== "none" && !custom) unread.push(`It casts from a list of its own that this file does not carry; it casts from the ${LIST_FOR_ABILITY[ability] ?? "wizard"} list until you pick its spells.`);
  const data: Json = {
    desc: entriesProse(record(entity.fluff).entries, refs),
    hitDie: numberOf(record(entity.hd).faces) ?? 8,
    saves,
    skillChoices: { count: numberOf(choose.count) ?? any ?? 2, from: any && !from.length ? SKILL_IDS : from },
    armor: list(start.armor).map((armor) => ARMOR_WORDS[bare(renderTags(armor)).toLowerCase()]).filter(Boolean),
    weapons: list(start.weapons).map((weapon) => bare(renderTags(typeof weapon === "string" ? weapon : record(weapon).proficiency)).toLowerCase()).filter(Boolean).slice(0, 24),
    tools: list(start.tools).map((tool) => bare(renderTags(tool))).filter(Boolean).slice(0, 8),
    casterType,
    ...(casterType !== "none" ? { spellAbility: ability in SHORT_ABILITY ? ability : "int", spellListFrom: custom ? "custom" : (LIST_FOR_ABILITY[ability] ?? "wizard") } : {}),
    ...(custom ? { spellList: ownSpells } : {}),
    subclassLevel: Math.max(1, Math.min(3, subclassAt ?? 3)),
    levels,
  };
  return { data, unread };
}

export function subclassOf(entity: Json, refs: TagRefs, index: FeatureIndex, classesInFile: Set<string>): { data: Json; unread: string[] } {
  const unread: string[] = [];
  const className = clean(entity.className);
  const shortName = clean(entity.shortName) || clean(entity.name);
  const { levels } = levelsOf(entity.subclassFeatures, refs, index, className, shortName, unread);
  const classKey = className.toLowerCase();
  const classSlug = classesInFile.has(classKey) ? `homebrew:@class:${className}` : SRD_CLASSES.includes(classKey) ? classKey : classKey;
  if (!classesInFile.has(classKey) && !SRD_CLASSES.includes(classKey)) unread.push(`It is a subclass of the ${className}, which neither the SRD 5.1 nor this file has.`);
  // Spells always prepared, by class level ("prepared": {"3": ["bless", ...]}).
  const spells: Record<string, string[]> = {};
  for (const group of list(entity.additionalSpells)) {
    for (const [level, names] of Object.entries(record(record(group).prepared))) {
      spells[level] = list(names).map((name) => titled(bare(typeof name === "string" ? name : ""))).filter(Boolean);
    }
  }
  return { data: { desc: entriesProse(record(entity.fluff).entries, refs), classSlug, levels, ...(Object.keys(spells).length ? { spells } : {}) }, unread };
}

// A roll table: its first column the die's range, the rest the result.
export function tableOf(entity: Json, refs: TagRefs): { rows: TableRow[]; unread: string[] } {
  const unread: string[] = [];
  const rows: TableRow[] = [];
  const labels = list(entity.colLabels).map((label) => renderTags(label));
  const rolled = /^\s*d\d+/i.test(labels[0] ?? "");
  let next = 1;
  for (const raw of list(entity.rows)) {
    const cells = Array.isArray(raw) ? raw : list(record(raw).row);
    const texts = cells.map((cell) => {
      const holder = record(cell);
      if (holder.type === "cell" && holder.roll) {
        const roll = record(holder.roll);
        return roll.exact !== undefined ? String(roll.exact) : `${roll.min}-${roll.max}`;
      }
      return entriesText(cell, refs).join(" ");
    });
    const range = rolled ? rollRange(texts[0] ?? "") : null;
    const text = (range ? texts.slice(1) : texts).filter(Boolean).join(" | ");
    if (!text) continue;
    const min = range?.min ?? next;
    const max = range?.max ?? next;
    rows.push({ min, max, text: text.slice(0, 500) });
    next = max + 1;
  }
  if (rolled && rows.some((row, index) => index > 0 && row.min <= rows[index - 1].max)) unread.push("Some of its rows overlap; check their ranges.");
  if (!rows.length) unread.push("It has no rows that could be read.");
  return { rows: rows.slice(0, 200), unread };
}
