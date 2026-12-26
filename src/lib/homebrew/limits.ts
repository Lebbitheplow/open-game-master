import { CLASS_LIST_LIMITS, CUSTOM_LIST_MAX, CUSTOM_SPELL_LIST, FEATURE_LIMITS, SUBCLASS_SPELLS_PER_LEVEL, distinctSpellNames, levelOfKey } from "@/lib/homebrew/class-data";
import { RACE_LIMITS } from "@/lib/homebrew/race-data";
import { SPECIES_APPEARANCE_MAX } from "@/lib/homebrew/species-pictures-logic";
import { BACKGROUND_LIMITS } from "@/lib/homebrew/background-data";
import { GEAR_LIMITS } from "@/lib/homebrew/item-data";
import { DICTIONARY_LIMITS } from "@/lib/language/dictionary-logic";
import { HOMEBREW_NAME_MAX, type HomebrewKind } from "@/lib/schemas/homebrew";

// The lists and texts a homebrew entry holds more of than it keeps, each
// named by its field. The normalizers cut to these sizes without a word,
// which a campaign import, a rename carried to other entries and the rules
// comparison all rely on; a save is different, because whoever wrote the
// ninth feature at a level means it. So the routes refuse an entry with a
// problem here (src/app/api/homebrew), and the editor says the same before
// it is sent (src/app/workshop/homebrew/draft.ts). Pure.

export type LimitProblem = { field: string; text: string; message?: import("@/lib/rulesets/validate").FindingMessage };

type Raw = Record<string, unknown>;
const record = (value: unknown): Raw => (value && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : {});
const count = (value: number) => value.toLocaleString("en-US");
// A long name, shortened to say which one is meant.
const quoted = (name: string) => `"${name.length > 40 ? `${name.slice(0, 40)}...` : name}"`;

// The entries of a list once blanks are dropped and repeats folded, as the
// normalizers read them.
function distinct(value: unknown, length: number): string[] {
  return Array.isArray(value) ? [...new Set(value.map((entry) => String(entry ?? "").trim().slice(0, length)).filter(Boolean))] : [];
}

// The named features at each level of a class's or a subclass's table, as
// the normalizers merge them: "3" and "3.0" are one level, and a row with no
// name is not a feature.
export function featureCounts(levels: unknown): Map<number, number> {
  const out = new Map<number, number>();
  for (const [key, rows] of Object.entries(record(levels))) {
    const level = levelOfKey(key);
    if (level === null || !Array.isArray(rows)) continue;
    const named = rows.filter((row) => String(record(row).n ?? "").trim()).length;
    if (named) out.set(level, (out.get(level) ?? 0) + named);
  }
  return out;
}

function featureProblems(levels: unknown): LimitProblem[] {
  const out: LimitProblem[] = [];
  for (const [level, features] of [...featureCounts(levels)].sort(([a], [b]) => a - b)) {
    if (features > FEATURE_LIMITS.perLevel) {
      out.push({
        field: `levels.${level}`,
        text: `Level ${level} has ${features} features, and a level keeps ${FEATURE_LIMITS.perLevel} at most. Move one to another level or fold two into one.`, message: { key: "Level {level} has {count} features, and a level keeps {maximum} at most. Move one to another level or fold two into one.", vars: { level: String(level), count: String(features), maximum: String(FEATURE_LIMITS.perLevel) } },
      });
    }
  }
  // The editor holds a name and its words to these as they are typed; an
  // entry sent another way is told which feature is too long.
  for (const [key, rows] of Object.entries(record(levels))) {
    const level = levelOfKey(key);
    if (level === null || !Array.isArray(rows)) continue;
    for (const row of rows) {
      const name = String(record(row).n ?? "").trim();
      const words = String(record(row).d ?? "").trim();
      if (name.length > FEATURE_LIMITS.name) {
        out.push({ field: `levels.${level}`, text: `${quoted(name)} at level ${level} is a name of ${name.length} letters, and a feature's name keeps ${FEATURE_LIMITS.name} at most.`, message: { key: "{label} at level {level} is a name of {length} letters, and a feature's name keeps {maximum} at most.", vars: { label: String(quoted(name)), level: String(level), length: String(name.length), maximum: String(FEATURE_LIMITS.name) } } });
      }
      if (name && words.length > FEATURE_LIMITS.text) {
        out.push({ field: `levels.${level}`, text: `${quoted(name)} at level ${level} runs to ${count(words.length)} characters, and a feature's words keep ${count(FEATURE_LIMITS.text)} at most. Shorten them.`, message: { key: "{label} at level {level} runs to {length} characters, and a feature's words keep {maximum} at most. Shorten them.", vars: { label: String(quoted(name)), level: String(level), length: String(count(words.length)), maximum: String(count(FEATURE_LIMITS.text)) } } });
      }
    }
  }
  return out;
}

// A subclass's always-prepared spells: six at a level, each named whole.
// `field`: the subclass's always-prepared spells, or the ones it adds to its
// class's list (issue #833), held to the same per-level number.
function spellProblems(spells: unknown, field: "spells" | "expanded" = "spells"): LimitProblem[] {
  const out: LimitProblem[] = [];
  const byLevel = new Map<number, Set<string>>();
  for (const [key, names] of Object.entries(record(spells))) {
    const level = levelOfKey(key);
    if (level === null || !Array.isArray(names)) continue;
    for (const entry of names) {
      const name = typeof entry === "string" ? entry.trim() : "";
      if (!name) continue;
      if (name.length > HOMEBREW_NAME_MAX) {
        out.push({ field: `${field}.${level}`, text: `${quoted(name)} at level ${level} is a spell name of ${name.length} letters, and a name keeps ${HOMEBREW_NAME_MAX} at most.`, message: { key: "{label} at level {level} is a spell name of {length} letters, and a name keeps {maximum} at most.", vars: { label: String(quoted(name)), level: String(level), length: String(name.length), maximum: String(HOMEBREW_NAME_MAX) } } });
      }
      (byLevel.get(level) ?? byLevel.set(level, new Set()).get(level)!).add(name.slice(0, HOMEBREW_NAME_MAX));
    }
  }
  for (const [level, held] of [...byLevel].sort(([a], [b]) => a - b)) {
    if (held.size > SUBCLASS_SPELLS_PER_LEVEL) {
      out.push({
        field: `${field}.${level}`,
        text: `Level ${level} has ${held.size} ${field === "spells" ? "always-prepared spells" : "spells added to the class's list"}, and a level keeps ${SUBCLASS_SPELLS_PER_LEVEL} at most. Move one to another level.`, message: { key: "Level {level} has {count} {spellGroup}, and a level keeps {maximum} at most. Move one to another level.", vars: { level: String(level), count: String(held.size), spellGroup: String(field === "spells" ? "always-prepared spells" : "spells added to the class's list"), maximum: String(SUBCLASS_SPELLS_PER_LEVEL) } },
      });
    }
  }
  return out;
}

// Every list or text of this entry over what its kind keeps, in the order
// the editor shows the fields. Empty when the save keeps it whole.
export function homebrewLimitProblems(kind: HomebrewKind, raw: unknown): LimitProblem[] {
  const data = record(raw);
  const out: LimitProblem[] = [];
  if (kind === "class") {
    const tools = distinct(data.tools, 60).length;
    if (tools > CLASS_LIST_LIMITS.tools) {
      out.push({ field: "tools", text: `The class names ${tools} tools, and a class keeps ${CLASS_LIST_LIMITS.tools} at most. Remove one.`, message: { key: "The class names {count} tools, and a class keeps {maximum} at most. Remove one.", vars: { count: String(tools), maximum: String(CLASS_LIST_LIMITS.tools) } } });
    }
    const weapons = distinct(data.weapons, 60).length;
    if (weapons > CLASS_LIST_LIMITS.weapons) {
      out.push({ field: "weapons", text: `The class names ${weapons} weapons, and a class keeps ${CLASS_LIST_LIMITS.weapons} at most: tick simple or martial instead of naming each.`, message: { key: "The class names {count} weapons, and a class keeps {maximum} at most: tick simple or martial instead of naming each.", vars: { count: String(weapons), maximum: String(CLASS_LIST_LIMITS.weapons) } } });
    }
    out.push(...featureProblems(data.levels));
    // A list of its own (issue #833): every name whole, and no more than a
    // list keeps.
    if (data.spellListFrom === CUSTOM_SPELL_LIST && Array.isArray(data.spellList)) {
      // Counted as the save keeps them: one name per spell, by its name key.
      const names = distinctSpellNames(data.spellList, HOMEBREW_NAME_MAX + 1);
      const long = names.find((name) => name.length > HOMEBREW_NAME_MAX);
      if (long) {
        out.push({ field: "spellList", text: `${quoted(long)} is a spell name of ${long.length} letters, and a name keeps ${HOMEBREW_NAME_MAX} at most.`, message: { key: "{label} is a spell name of {length} letters, and a name keeps {maximum} at most.", vars: { label: String(quoted(long)), length: String(long.length), maximum: String(HOMEBREW_NAME_MAX) } } });
      }
      if (names.length > CUSTOM_LIST_MAX) {
        out.push({ field: "spellList", text: `The class's list holds ${names.length} spells, and a list keeps ${CUSTOM_LIST_MAX} at most. Take some off.`, message: { key: "The class's list holds {count} spells, and a list keeps {maximum} at most. Take some off.", vars: { count: String(names.length), maximum: String(CUSTOM_LIST_MAX) } } });
      }
    }
  }
  if (kind === "archetype") {
    out.push(...featureProblems(data.levels), ...spellProblems(data.spells), ...spellProblems(data.expanded, "expanded"));
  }
  if (kind === "race") {
    const skills = distinct(data.skills, 30).length;
    if (skills > RACE_LIMITS.skills) {
      out.push({ field: "skills", text: `The species grants ${skills} skills, and a species keeps ${RACE_LIMITS.skills} at most. Untick one.`, message: { key: "The species grants {count} skills, and a species keeps {maximum} at most. Untick one.", vars: { count: String(skills), maximum: String(RACE_LIMITS.skills) } } });
    }
    const traits = typeof data.traits === "string" ? data.traits.trim().length : 0;
    if (traits > RACE_LIMITS.traits) {
      out.push({ field: "traits", text: `The traits run to ${count(traits)} characters, and a species keeps ${count(RACE_LIMITS.traits)} at most. Shorten them.`, message: { key: "The traits run to {count} characters, and a species keeps {maximum} at most. Shorten them.", vars: { count: String(count(traits)), maximum: String(count(RACE_LIMITS.traits)) } } });
    }
    const appearance = typeof data.appearance === "string" ? data.appearance.trim().length : 0;
    if (appearance > SPECIES_APPEARANCE_MAX) {
      out.push({ field: "appearance", text: `What they look like runs to ${count(appearance)} characters, and a species keeps ${count(SPECIES_APPEARANCE_MAX)} at most. Shorten it.`, message: { key: "What they look like runs to {count} characters, and a species keeps {maximum} at most. Shorten it.", vars: { count: String(count(appearance)), maximum: String(count(SPECIES_APPEARANCE_MAX)) } } });
    }
  }
  if (kind === "background") {
    const grants = record(data.grants);
    const skills = distinct(grants.skills, 40).length;
    if (skills > BACKGROUND_LIMITS.skills) {
      out.push({ field: "grants.skills", text: `The background grants ${skills} skills, and a background keeps ${BACKGROUND_LIMITS.skills} at most. Untick one.`, message: { key: "The background grants {count} skills, and a background keeps {maximum} at most. Untick one.", vars: { count: String(skills), maximum: String(BACKGROUND_LIMITS.skills) } } });
    }
    const kit = Array.isArray(grants.equipment) ? grants.equipment.filter((line) => typeof line === "string" && line.trim()).length : 0;
    if (kit > BACKGROUND_LIMITS.kit) {
      out.push({ field: "grants.equipment", text: `The starting kit holds ${kit} items, and a kit keeps ${BACKGROUND_LIMITS.kit} at most. Remove some.`, message: { key: "The starting kit holds {count} items, and a kit keeps {maximum} at most. Remove some.", vars: { count: String(kit), maximum: String(BACKGROUND_LIMITS.kit) } } });
    }
  }
  if (kind === "language") {
    const dictionary = typeof data.dictionary === "string" ? data.dictionary.trim().length : 0;
    if (dictionary > DICTIONARY_LIMITS.dictionary) {
      out.push({ field: "dictionary", text: `The dictionary runs to ${count(dictionary)} characters, and a language keeps ${count(DICTIONARY_LIMITS.dictionary)} at most. Shorten it.`, message: { key: "The dictionary runs to {count} characters, and a language keeps {maximum} at most. Shorten it.", vars: { count: String(count(dictionary)), maximum: String(count(DICTIONARY_LIMITS.dictionary)) } } });
    }
    const guide = typeof data.guide === "string" ? data.guide.trim().length : 0;
    if (guide > DICTIONARY_LIMITS.guide) {
      out.push({ field: "guide", text: `The notes on speaking it run to ${count(guide)} characters, and a language keeps ${count(DICTIONARY_LIMITS.guide)} at most. Shorten them.`, message: { key: "The notes on speaking it run to {count} characters, and a language keeps {maximum} at most. Shorten them.", vars: { count: String(count(guide)), maximum: String(count(DICTIONARY_LIMITS.guide)) } } });
    }
  }
  // Every kind's description, which "Start from the books" copies whole.
  const desc = typeof data.desc === "string" ? data.desc.trim().length : 0;
  if (desc > GEAR_LIMITS.descMax) {
    out.push({ field: "desc", text: `The description runs to ${count(desc)} characters, and a description keeps ${count(GEAR_LIMITS.descMax)} at most. Shorten it.`, message: { key: "The description runs to {count} characters, and a description keeps {maximum} at most. Shorten it.", vars: { count: String(count(desc)), maximum: String(count(GEAR_LIMITS.descMax)) } } });
  }
  return out;
}
