import { clean, numberOf, SIZE_WORDS } from "./format-logic.ts";
import { SKILL_IDS, SRD_CLASSES, SRD_SPECIES } from "./fivetools-options-logic.ts";
import { childText, childrenNamed, type XmlNode } from "./xml-logic.ts";

// A Fight Club 5e compendium's character options in the Homebrew editor's
// own fields: a <class> with its <autolevel> features, slots and counters
// (its subclasses become subclasses of their own), a <race>, a <background>
// and a <feat>. Fight Club keeps most of these as named <trait> paragraphs,
// so the grants are read from the paragraphs the format names ("Languages",
// "Equipment", "Feature: ..."), and what the editor has no field for stays
// in the entry's text and is said. Pure.

type Json = Record<string, unknown>;

const ABILITY_IDS: Record<string, string> = { strength: "str", dexterity: "dex", constitution: "con", intelligence: "int", wisdom: "wis", charisma: "cha" };
const abilityId = (word: string) => ABILITY_IDS[word.trim().toLowerCase()] ?? (/^(str|dex|con|int|wis|cha)$/i.test(word.trim()) ? word.trim().toLowerCase() : null);
const SHORT_WORDS: Record<string, string> = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };
const skillId = (word: string) => word.trim().toLowerCase().replace(/[\s-]+/g, "_");
const isSkill = (word: string) => SKILL_IDS.includes(skillId(word));
const NUMBER_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
const countOf = (word: string | undefined) => (word ? (NUMBER_WORDS[word.toLowerCase()] ?? numberOf(word) ?? 0) : 0);

// "Light Armor, Medium Armor, Shields" and the like, split at commas, with
// "None" left out.
const parts = (text: string) =>
  clean(text)
    .split(/\s*[,;]\s*/)
    .map((part) => part.replace(/\.$/, "").trim())
    .filter((part) => part && !/^none$/i.test(part));

const paragraphs = (node: XmlNode) => childrenNamed(node, "text").map((text) => text.text.trim()).filter(Boolean).join("\n");

type Trait = { name: string; text: string };
const traitsOf = (node: XmlNode): Trait[] => childrenNamed(node, "trait").map((trait) => ({ name: childText(trait, "name"), text: paragraphs(trait) })).filter((trait) => trait.name || trait.text);
const traitLine = (trait: Trait) => (trait.name ? `${trait.name}. ${trait.text}` : trait.text).trim();

// A name written for the 2024 rules ("Rogue (2024)", "[2024]"), or a
// "Source:" line naming that year's books: read as SRD 5.1, never as the
// newer rules.
export function fightClub2024(node: XmlNode): boolean {
  if (/[([]\s*2024\s*[)\]]\s*$/.test(childText(node, "name"))) return true;
  const said = [paragraphs(node), ...childrenNamed(node, "trait").map(paragraphs), ...childrenNamed(node, "autolevel").flatMap((level) => childrenNamed(level, "feature").map(paragraphs))].join("\n");
  return /\bSource:[^\n]*\b2024\b/i.test(said);
}

export const bareName = (name: string) => clean(name.replace(/\s*[([]\s*2024\s*[)\]]\s*$/, ""));

// ---- species ----

// "flying speed of 30 feet", "a swimming speed equal to your walking speed".
export function speedsInText(text: string, walk: number): Record<string, number> {
  const out: Record<string, number> = {};
  const words: Record<string, string> = { flying: "fly", fly: "fly", swimming: "swim", swim: "swim", climbing: "climb", climb: "climb", burrowing: "burrow", burrow: "burrow" };
  for (const match of text.matchAll(/\b(flying|fly|swimming|swim|climbing|climb|burrowing|burrow)\s+speed\s+(?:of\s+(\d+)\s*(?:feet|ft)|equal to your (?:walking )?speed)/gi)) {
    out[words[match[1].toLowerCase()]] ??= match[2] ? Number(match[2]) : walk;
  }
  return out;
}

export function raceOf(node: XmlNode, name: string): { data: Json; unread: string[]; speeds: Record<string, number> } {
  const unread: string[] = [];
  const traits = traitsOf(node);
  const speedText = childText(node, "speed");
  const walk = numberOf(speedText) ?? 30;
  // Movement other than walking, in the speed line or in the traits' words.
  const speeds: Record<string, number> = {};
  for (const match of speedText.matchAll(/\b(fly|swim|climb|burrow)\w*\s+(\d+)/gi)) speeds[match[1].toLowerCase()] = Number(match[2]);
  Object.assign(speeds, { ...speedsInText(traits.map((trait) => trait.text).join("\n"), walk), ...speeds });
  delete speeds.burrow;
  const asi: Array<{ attributes: string[]; value: number }> = [];
  const unreadScores: string[] = [];
  for (const part of parts(childText(node, "ability"))) {
    const match = /^([a-z]+)\s*([+-]?\d+)$/i.exec(part);
    const id = match ? abilityId(match[1]) : null;
    if (match && id) asi.push({ attributes: [SHORT_WORDS[id]], value: Number(match[2]) });
    else unreadScores.push(part);
  }
  if (unreadScores.length) unread.push(`These ability scores could not be read: ${unreadScores.join(", ")}.`);
  let asiChoice: Json | null = null;
  const skills: string[] = [];
  const tools: string[] = [];
  const weapons: string[] = [];
  for (const part of parts(childText(node, "proficiency"))) {
    if (isSkill(part)) skills.push(skillId(part));
    else if (/tools?|kit|supplies|instrument/i.test(part)) tools.push(part);
    else weapons.push(part.toLowerCase());
  }
  weapons.push(...parts(childText(node, "weapons")).map((weapon) => weapon.toLowerCase()));
  const armor = parts(childText(node, "armor")).map((piece) => piece.toLowerCase().replace(/\s+armou?r$/, ""));
  let desc = "";
  let vision = "";
  const languages: string[] = [];
  let bonusLanguages = 0;
  const kept: string[] = [];
  for (const trait of traits) {
    const title = trait.name.toLowerCase();
    if (title === "description") desc = trait.text;
    else if (/^languages?$/.test(title)) {
      const named = /write\s+(.+?)(?:\.|$)/i.exec(trait.text)?.[1] ?? "";
      for (const word of named.split(/\s*,\s*|\s+and\s+/)) {
        if (/^[A-Z][a-z'-]+$/.test(word.trim())) languages.push(word.trim());
        else if (/(one|two|three|an?)\s+(?:extra|other|additional)\s+languages?/i.test(word)) bonusLanguages = countOf(/(one|two|three|an?)\s/i.exec(word)?.[1]);
      }
      const extra = /(one|two|three|an?)\s+(?:extra|other|additional)\s+languages?\s+of\s+your\s+choice/i.exec(trait.text);
      if (extra) bonusLanguages = countOf(extra[1]);
    } else if (/^ability score increases?$/.test(title)) {
      const choice = /(one|two|three)\s+(?:other\s+|different\s+)?ability\s+scores?\s+of\s+your\s+choice\s+(?:each\s+)?increases?\s+by\s+(\d)/i.exec(trait.text);
      if (choice) asiChoice = { count: countOf(choice[1]), amount: Number(choice[2]) };
      if (!asi.length && !choice) unread.push("Its ability score increase is told in its text only.");
    } else if (!/^(age|size|speed|alignment|source)$/.test(title)) {
      if (/^darkvision$/.test(title)) {
        const range = /(\d+)\s*(?:feet|ft)/i.exec(trait.text);
        if (range) vision = `Darkvision ${range[1]} ft.`;
      }
      kept.push(traitLine(trait));
    }
  }
  // A speed the line gives that no trait says, said as one.
  const unsaid = Object.entries(speeds).filter(([mode]) => !new RegExp(`\\b${mode}`, "i").test(kept.join(" ")));
  if (unsaid.length) kept.unshift(`Speed. You have a ${unsaid.map(([mode, feet]) => `${mode} speed of ${feet} feet`).join(" and a ")}.`);
  const modes = Object.keys(speeds);
  if (modes.length) unread.push(`Its ${modes.join(" and ")} speed is told in its traits; species movement other than walking is not a field on this server.`);
  if (childrenNamed(node, "modifier").length) unread.push(`Its modifiers (${childrenNamed(node, "modifier").map((modifier) => modifier.text.trim()).filter(Boolean).join(", ")}) are told in its text only.`);
  if (childText(node, "spellability") || /\bcantrip|\bspell\b/i.test(kept.join(" "))) unread.push("The spells it grants are told in its traits; add them under its spells in the editor.");
  if (!kept.length) unread.push("No traits were found in its text.");
  const size = SIZE_WORDS[childText(node, "size").toUpperCase()[0] ?? "M"] ?? "Medium";
  const data: Json = {
    desc,
    traits: kept.join("\n\n"),
    size,
    speed: { walk },
    languages,
    ...(bonusLanguages ? { bonusLanguages } : {}),
    vision,
    asi,
    ...(asiChoice ? { asiChoice } : {}),
    ...(skills.length ? { skills } : {}),
    ...(tools.length ? { tools } : {}),
    ...(weapons.length ? { weapons } : {}),
    ...(armor.length ? { armor } : {}),
  };
  // "Dwarf (Deep)": a kind of an SRD 5.1 species reads as it for a feat's prerequisite.
  const parent = (/^(.+?)\s*\(/.exec(name)?.[1] ?? "").toLowerCase();
  if (SRD_SPECIES.includes(parent)) data.parentRace = parent;
  return { data, unread, speeds };
}

// "Dwarf, Hill" is named "Dwarf (Hill)", as the builder names a subspecies.
export const speciesName = (name: string) => name.replace(/^([^,()]+),\s*([^,()]+)$/, "$1 ($2)");

// ---- backgrounds ----

export function backgroundOf(node: XmlNode, edition: "2014" | "2024"): { data: Json; unread: string[] } {
  const unread: string[] = [];
  const skills = parts(childText(node, "proficiency")).filter(isSkill).map(skillId);
  let tools: string[] = [];
  let languages = 0;
  const knownLanguages: string[] = [];
  const equipment: string[] = [];
  let purse = 0;
  let feature = "";
  let featureDesc = "";
  const desc: string[] = [];
  const characteristics: string[] = [];
  for (const trait of traitsOf(node)) {
    const title = trait.name.toLowerCase();
    if (title === "description") desc.unshift(trait.text);
    else if (/^skill proficienc/.test(title)) {
      if (!skills.length) skills.push(...parts(trait.text).filter(isSkill).map(skillId));
    } else if (/^tool proficienc/.test(title)) tools = parts(trait.text);
    else if (/^languages?$/.test(title)) {
      const choice = /(one|two|three|an?)\s+(?:of your choice|languages? of your choice)/i.exec(trait.text);
      languages = choice ? countOf(choice[1]) : 0;
      knownLanguages.push(...parts(trait.text.replace(/(one|two|three|an?)\s+(?:other\s+)?(?:languages?\s+)?of your choice/i, "")).filter((word) => /^[A-Z][a-z'-]+$/.test(word)));
    } else if (/^equipment$/.test(title)) {
      const coins = /(\d+)\s*gp\b/i.exec(trait.text);
      if (coins) purse = Number(coins[1]);
      for (const piece of trait.text.replace(/\s*,?\s*and\s+a\s+(?:belt\s+)?pouch\s+containing\s+\d+\s*gp\.?/i, "").split(/\s*,\s*(?:and\s+)?|\s+and\s+/)) {
        const item = piece.replace(/\.$/, "").trim();
        if (item && !/\d+\s*gp/i.test(item)) equipment.push(item);
      }
    } else if (!feature && /^feature:/.test(title)) {
      feature = trait.name.replace(/^feature:\s*/i, "");
      featureDesc = trait.text;
    } else if (/suggested characteristics/.test(title)) characteristics.push(trait.text);
    else if (/personality trait|^ideals?$|^bonds?$|^flaws?$/.test(title)) characteristics.push(traitLine(trait));
    else if (!/^source$/.test(title)) desc.push(traitLine(trait));
  }
  if (!feature) unread.push("No feature was found in its text.");
  if (edition === "2024") unread.push("Its ability score increase and origin feat are the 2024 rules' and were not read.");
  const data: Json = {
    desc: desc.join("\n\n"),
    feature,
    feature_desc: featureDesc,
    suggested_characteristics: characteristics.join("\n\n"),
    grants: { skills, tools, languages, knownLanguages, equipment, purse },
  };
  return { data, unread };
}

// ---- feats ----

export function featOf(node: XmlNode): { data: Json; unread: string[] } {
  const unread: string[] = [];
  const modifiers = childrenNamed(node, "modifier").map((modifier) => modifier.text.trim()).filter(Boolean);
  if (modifiers.some((line) => /^(strength|dexterity|constitution|intelligence|wisdom|charisma)\s*[+-]/i.test(line))) unread.push("Its ability score increase is told in its text; the editor has no field for it.");
  const others = modifiers.filter((line) => !/^(strength|dexterity|constitution|intelligence|wisdom|charisma)\s*[+-]/i.test(line));
  if (others.length) unread.push(`Its modifiers (${others.join(", ")}) are told in its text only.`);
  if (childText(node, "proficiency")) unread.push(`The proficiencies it grants (${childText(node, "proficiency")}) are told in its text only.`);
  const desc = paragraphs(node).replace(/\n?Source:[^\n]*$/i, "").trim();
  if (!desc) unread.push("It has no description.");
  return { data: { desc, prerequisite: clean(childText(node, "prerequisite")).slice(0, 200) }, unread };
}

// ---- classes ----

const ARMOR_WORDS: Record<string, string> = { "light armor": "light", "medium armor": "medium", "heavy armor": "heavy", shields: "shields", shield: "shields", light: "light", medium: "medium", heavy: "heavy" };
const LIST_FOR_ABILITY: Record<string, string> = { int: "wizard", wis: "cleric", cha: "sorcerer" };
// The words a class's subclass feature goes by in a compendium ("Martial
// Archetype: Champion", "Divine Domain: Life").
const SUBCLASS_TITLE = /archetype|path|domain|tradition|oath|patron|origin|college|circle|conclave|subclass|school|order|bloodline|specialist|calling|covenant/i;
const FEATURE_TEXT = 1_500;

export type ClassFeature = { level: number; n: string; d: string; uses?: Json };
// The options of one pick a class offers ("Fighting Style: Archery"), which
// the workshop holds in that feature's words.
export type ClassChoice = { title: string; level: number; options: Array<{ name: string; desc: string }> };
export type FightClubClass = { data: Json; unread: string[]; notes: string[]; subclasses: Array<{ name: string; data: Json; unread: string[] }>; choices: ClassChoice[] };

// How it casts, from its slot table, read from its early levels so a file
// that stops at level 5 still says: pact magic recovers on a short rest and
// moves its slots up a level rather than adding to the lower ones; a third
// caster has no slots before level 3; a full caster has 2nd-level slots by
// level 4 (or three 1st-level slots at level 2), a half caster later.
function casterOf(slots: Map<number, number[]>, reset: string): "none" | "full" | "half" | "pact" | "third" {
  const rows = [...slots.entries()].filter(([, row]) => row.slice(1).some((count) => count > 0)).sort((a, b) => a[0] - b[0]);
  if (!rows.length) return "none";
  const moved = rows.some(([, row]) => !(row[1] > 0) && row.slice(2).some((count) => count > 0));
  if (/^s/i.test(reset) || moved) return "pact";
  const first = rows[0][0];
  if (first >= 3) return "third";
  const top = Math.max(...rows.map(([, row]) => row.reduce((high, count, index) => (index > 0 && count > 0 ? index : high), 0)));
  const second = rows.find(([, row]) => (row[2] ?? 0) > 0)?.[0];
  if (top >= 6 || (second !== undefined && second <= 4) || (slots.get(2)?.[1] ?? 0) >= 3) return "full";
  return "half";
}

const usesAction = (text: string) => (/as a bonus action/i.test(text) ? "bonus" : /as a reaction|use your reaction/i.test(text) ? "reaction" : /as an action|use your action/i.test(text) ? "action" : "none");

export function classOf(node: XmlNode, className: string, ownSpells: string[]): FightClubClass {
  const unread: string[] = [];
  const notes: string[] = [];
  const proficiencies = parts(childText(node, "proficiency"));
  const saves = proficiencies.map(abilityId).filter((id): id is string => Boolean(id)).slice(0, 2);
  if (saves.length !== 2) unread.push("It does not name two saving throws; pick them in the editor.");
  const from = proficiencies.filter(isSkill).map(skillId);
  const count = numberOf(childText(node, "numskills")) ?? 2;
  const hitDie = numberOf(childText(node, "hd"));
  if (![6, 8, 10, 12].includes(hitDie ?? 0)) unread.push(`Its hit die (${childText(node, "hd") || "none"}) is not a d6, d8, d10 or d12; it was set to a d8.`);
  const armor = parts(childText(node, "armor")).map((piece) => ARMOR_WORDS[piece.toLowerCase()]).filter(Boolean);
  const weapons = parts(childText(node, "weapons")).map((weapon) => weapon.toLowerCase().replace(/\s+weapons$/, "").replace(/s$/, ""));
  const tools = parts(childText(node, "tools")).slice(0, 8);

  const features: ClassFeature[] = [];
  const slots = new Map<number, number[]>();
  const counters = new Map<string, Array<{ level: number; count: number; reset: string }>>();
  type Optional = { level: number; order: number; name: string; desc: string };
  const optional: Optional[] = [];
  let order = 0;
  for (const level of childrenNamed(node, "autolevel")) {
    const at = Math.max(1, Math.min(20, numberOf(level.attrs.level) ?? 1));
    if (/^yes$/i.test(level.attrs.scoreimprovement ?? "")) features.push({ level: at, n: "Ability Score Improvement", d: "Raise one ability score by 2, or two by 1, or take a feat." });
    const slotLine = childText(level, "slots");
    if (slotLine) slots.set(at, slotLine.split(",").map((count) => numberOf(count) ?? 0));
    for (const counter of childrenNamed(level, "counter")) {
      const name = childText(counter, "name");
      if (name) (counters.get(name.toLowerCase()) ?? counters.set(name.toLowerCase(), []).get(name.toLowerCase())!).push({ level: at, count: numberOf(childText(counter, "value")) ?? 1, reset: childText(counter, "reset") });
    }
    for (const feature of childrenNamed(level, "feature")) {
      const name = childText(feature, "name");
      const desc = paragraphs(feature).replace(/\n?Source:[^\n]*$/i, "").trim();
      if (!name) continue;
      if (/^yes$/i.test(feature.attrs.optional ?? "")) optional.push({ level: at, order: order++, name, desc });
      else features.push({ level: at, n: name, d: desc });
    }
  }

  // Its subclasses: "Title: Name" openers whose title is a subclass's word
  // or whose name leads later features; their features follow as "Name:
  // Feature", "Feature (Name)", or unprefixed after the opener in one level.
  const split = (name: string) => /^([^:]+):\s*(.+)$/.exec(name);
  const prefixes = new Set(optional.map((entry) => split(entry.name)?.[1]?.trim().toLowerCase()).filter(Boolean));
  const suffixes = new Set(optional.map((entry) => /\(([^)]+)\)\s*$/.exec(entry.name)?.[1]?.trim().toLowerCase()).filter(Boolean));
  const candidates = optional.filter((entry) => {
    const parts = split(entry.name);
    if (!parts) return false;
    const sub = parts[2].trim().toLowerCase();
    return SUBCLASS_TITLE.test(parts[1]) || prefixes.has(sub) || suffixes.has(sub);
  });
  // "Oath of the Reef: Living Reef" leads with a subclass's name: one of
  // its features, not a subclass of its own.
  const named = new Set(candidates.map((entry) => split(entry.name)![2].trim().toLowerCase()));
  const openers = candidates.filter((entry) => !named.has(split(entry.name)![1].trim().toLowerCase()));
  const subclassNames = new Map(openers.map((entry) => [split(entry.name)![2].trim().toLowerCase(), split(entry.name)![2].trim()]));
  const subFeatures = new Map<string, ClassFeature[]>([...subclassNames.keys()].map((key) => [key, []]));
  const choices = new Map<string, ClassChoice>();
  let current: { key: string; level: number } | null = null;
  for (const entry of optional) {
    const parts = split(entry.name);
    if (openers.includes(entry)) {
      const key = parts![2].trim().toLowerCase();
      subFeatures.get(key)!.push({ level: entry.level, n: subclassNames.get(key)!, d: entry.desc });
      current = { key, level: entry.level };
      continue;
    }
    const prefixed = parts && subclassNames.has(parts[1].trim().toLowerCase()) ? { key: parts[1].trim().toLowerCase(), n: parts[2].trim() } : null;
    const bracket = /^(.+?)\s*\(([^)]+)\)\s*$/.exec(entry.name);
    const suffixed = bracket && subclassNames.has(bracket[2].trim().toLowerCase()) ? { key: bracket[2].trim().toLowerCase(), n: bracket[1].trim() } : null;
    const owner = prefixed ?? suffixed ?? (!parts && current && current.level === entry.level ? { key: current.key, n: entry.name } : null);
    if (owner) {
      subFeatures.get(owner.key)!.push({ level: entry.level, n: owner.n, d: entry.desc });
      continue;
    }
    if (parts) {
      const title = parts[1].trim();
      const choice = choices.get(title.toLowerCase()) ?? { title, level: entry.level, options: [] };
      choice.options.push({ name: parts[2].trim(), desc: entry.desc });
      choices.set(title.toLowerCase(), choice);
      continue;
    }
    unread.push(`Its optional feature ${entry.name} (level ${entry.level}) could not be placed under a subclass or a pick; it was left out.`);
  }

  // Counters ("Rage", 2 per long rest) become the feature's limited uses.
  for (const [key, steps] of counters) {
    const feature = features.find((row) => row.n.toLowerCase() === key) ?? [...subFeatures.values()].flat().find((row) => row.n.toLowerCase() === key);
    if (!feature) continue;
    const first = steps.sort((a, b) => a.level - b.level)[0];
    feature.uses = { count: Math.max(1, Math.min(10, first.count)), recharge: /^s/i.test(first.reset) ? "short" : "long", action: usesAction(feature.d), effect: { kind: "none" } };
    if (steps.some((step) => step.count !== first.count)) unread.push(`${feature.n}'s uses grow with its level in the file; the editor keeps its first count (${first.count}).`);
  }

  // A pick's options are told in the words of the feature that offers it.
  for (const choice of choices.values()) {
    const words = choice.options.map((option) => `${option.name}: ${option.desc}`.trim()).join("\n");
    const holder = features.find((row) => row.n.toLowerCase() === choice.title.toLowerCase());
    if (holder) holder.d = [holder.d, `Options:\n${words}`].filter(Boolean).join("\n\n");
    else features.push({ level: choice.level, n: choice.title, d: `Choose one of these options.\n${words}` });
    notes.push(`Its ${choice.options.length} ${choice.title} options are told in the ${choice.title} feature's words: the workshop has no option lists on this server yet.`);
  }

  const levels = levelsOf(features, unread);
  const subclassAt = openers.length ? Math.min(...openers.map((entry) => entry.level)) : null;
  if (subclassAt !== null && subclassAt > 3) unread.push(`It takes its subclass at level ${subclassAt}; a workshop class takes one by level 3, so it was set to 3.`);

  const kind = casterOf(slots, childText(node, "slotsreset"));
  const ability = abilityId(childText(node, "spellability")) ?? "";
  const casterType = kind === "third" ? "none" : kind;
  if (kind === "third") unread.push("It casts as a third caster, which a workshop class does not; its spellcasting was left out.");
  if (casterType !== "none") notes.push(`It casts as a ${casterType === "pact" ? "pact magic" : `${casterType}`} caster, read from its slot table, and uses that caster's slots.`);
  if (casterType === "none" && [...slots.values()].some((row) => (row[0] ?? 0) > 0) && kind !== "third") unread.push("It knows cantrips but has no spell slots; its spellcasting was left out.");
  const custom = casterType !== "none" && ownSpells.length > 0;
  if (casterType !== "none" && !custom) unread.push(`No spell in this file names it among its classes; it casts from the ${LIST_FOR_ABILITY[ability] ?? "wizard"} list until you pick its spells.`);
  const data: Json = {
    desc: traitsOf(node).map((trait) => (trait.name.toLowerCase() === className.toLowerCase() ? trait.text : traitLine(trait))).join("\n\n"),
    hitDie: [6, 8, 10, 12].includes(hitDie ?? 0) ? hitDie : 8,
    saves,
    skillChoices: { count: Math.min(count, from.length || SKILL_IDS.length), from: from.length ? from : SKILL_IDS },
    armor: [...new Set(armor)],
    weapons: [...new Set(weapons)].slice(0, 24),
    tools,
    casterType,
    ...(casterType !== "none" ? { spellAbility: ability in LIST_FOR_ABILITY ? ability : "int", spellListFrom: custom ? "custom" : (LIST_FOR_ABILITY[ability] ?? "wizard") } : {}),
    ...(custom ? { spellList: ownSpells.slice(0, 400) } : {}),
    subclassLevel: Math.max(1, Math.min(3, subclassAt ?? 3)),
    levels,
  };
  const classSlug = SRD_CLASSES.includes(className.toLowerCase()) ? className.toLowerCase() : `homebrew:@class:${className}`;
  const subclasses = [...subclassNames].map(([key, name]) => {
    const own: string[] = [];
    return { name, data: { desc: "", classSlug, levels: levelsOf(subFeatures.get(key) ?? [], own) }, unread: own };
  });
  return { data, unread, notes, subclasses, choices: [...choices.values()] };
}

// Features by level as the editor keeps them: eight to a level, each held
// to a feature's length, with what was cut said.
function levelsOf(features: ClassFeature[], unread: string[]): Record<string, Array<{ n: string; d: string; uses?: Json }>> {
  const levels: Record<string, Array<{ n: string; d: string; uses?: Json }>> = {};
  for (const feature of [...features].sort((a, b) => a.level - b.level)) {
    const kept = (levels[String(feature.level)] ??= []);
    if (kept.length >= 8) {
      unread.push(`Level ${feature.level} has more than 8 features; ${feature.n} was left out.`);
      continue;
    }
    if (feature.d.length > FEATURE_TEXT) unread.push(`The text of ${feature.n} is longer than a feature holds; its end was left out.`);
    kept.push({ n: feature.n.slice(0, 80), d: feature.d.slice(0, FEATURE_TEXT), ...(feature.uses ? { uses: feature.uses } : {}) });
  }
  return levels;
}
