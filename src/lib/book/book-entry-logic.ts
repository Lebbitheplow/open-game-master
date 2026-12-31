import { speciesSpellsSummary, readSpeciesSpells } from "../content/species-spells.ts";
import { readSpeciesVariants, variantSummary } from "../content/species-variants.ts";
import { storedSubclassChoices, subclassChoiceSummary } from "../content/subclass-choices.ts";
import { AI_LINE, clearanceOf, SRD_ATTRIBUTION } from "../entry-export/export-entry-logic.ts";
import { featWords, itemLines, itemWords, spellWords } from "../entry-export/entry-text-logic.ts";
import type { AdventureBook, BookEntry, BookEntryLine, BookEntryPart, BookStatBlock } from "./book-model.ts";

// A shelf entry as a book prints it: every kind the workshop's Homebrew
// builds, not only the ones whose rules sit in their description. A class is
// its features by level, a species its traits, an option list its options, so
// each kind says here which of its fields are the page. Labels and section
// titles are English sources the browser translates; the author's words stay
// as written. Pure.

type Raw = Record<string, unknown>;

const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const raw = (value: unknown): Raw => (value && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : {});
const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(str).filter(Boolean) : []);
const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const words = (value: string) => capital(value.replace(/_/g, " "));

const ABILITY: Record<string, string> = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };

const line = (label: string, text: string): BookEntryLine[] => (text.trim() ? [{ label, text }] : []);

// "Pick 2 from Stealth, Arcana": a choice the builder offers.
function choice(value: unknown): string {
  const group = raw(value);
  const count = num(group.count);
  if (!count) return "";
  const from = list(group.from).map(words);
  return from.length ? `Choose ${count} from ${from.join(", ")}` : `Choose any ${count}`;
}

const sentences = (...parts: Array<string | undefined>) => parts.map((part) => part?.trim() ?? "").filter(Boolean).map((part) => (/[.!?]$/.test(part) ? part : `${part}.`)).join(" ");
const both = (...parts: string[]) => parts.filter(Boolean).join("; ");

// Features kept by the level they come at ({"3": [{ n, d }]}).
function featuresByLevel(levels: unknown): BookEntryPart[] {
  return Object.entries(raw(levels))
    .map(([key, rows]) => ({ level: Math.floor(Number(key)), rows: Array.isArray(rows) ? rows.map(raw) : [] }))
    .filter((entry) => entry.level >= 1 && entry.level <= 20)
    .sort((a, b) => a.level - b.level)
    .flatMap((entry) => entry.rows.filter((row) => str(row.n) || str(row.d)).map((row) => ({ name: str(row.n), text: str(row.d), level: entry.level })));
}

const CASTING: Record<string, string> = { full: "Full caster", half: "Half caster", pact: "Pact magic" };

type Body = Partial<Omit<BookEntry, "name" | "kind">>;

function classBody(data: Raw): Body {
  const caster = CASTING[str(data.casterType)];
  const own = str(data.spellListFrom) === "custom";
  return {
    lines: [
      ...line("Hit Die:", num(data.hitDie) ? `d${num(data.hitDie)}` : ""),
      ...line("Saving Throws:", list(data.saves).map((save) => ABILITY[save] ?? save).join(", ")),
      ...line("Skills:", choice(data.skillChoices)),
      ...line("Armor:", list(data.armor).map(words).join(", ")),
      ...line("Weapons:", list(data.weapons).map(words).join(", ")),
      ...line("Tools:", list(data.tools).join(", ")),
      ...line("Spellcasting:", caster ? [caster, ABILITY[str(data.spellAbility)] ?? "", own || !str(data.spellListFrom) ? "" : `from the ${str(data.spellListFrom)} spell list`].filter(Boolean).join(", ") : ""),
      ...line("Spell list:", own ? list(data.spellList).join(", ") : ""),
      ...line("Subclass at level:", num(data.subclassLevel) ? String(num(data.subclassLevel)) : ""),
    ],
    parts: featuresByLevel(data.levels),
  };
}

function subclassBody(data: Raw): Body {
  // A subclass of a class built here names it "homebrew:@class:Name".
  const parent = str(data.classSlug).replace(/^homebrew:@class:/, "");
  const spells = Object.entries(raw(data.spells))
    .map(([level, names]) => ({ level: Math.floor(Number(level)), names: list(names) }))
    .filter((row) => row.level >= 1 && row.names.length)
    .sort((a, b) => a.level - b.level);
  return {
    line: parent && !/^homebrew[:-]/.test(parent) ? words(parent.replace(/-/g, " ")) : "",
    lines: spells.map((row) => ({ label: "Spells at level {level}:", level: row.level, text: row.names.join(", ") })),
    parts: [
      ...featuresByLevel(data.levels),
      ...storedSubclassChoices(data.choices).flatMap((choice) =>
        choice.options.map((option) => ({ name: `${choice.label}: ${option.name}`, text: sentences(option.description, subclassChoiceSummary(option)), level: choice.level })),
      ),
    ],
  };
}

function abilityBonuses(data: Raw): string {
  const fixed = (Array.isArray(data.asi) ? data.asi.map(raw) : []).flatMap((row) => {
    const names = list(row.attributes);
    const value = num(row.value);
    return names.length && value ? [`${names.join(", ")} ${value > 0 ? "+" : "−"}${Math.abs(value)}`] : [];
  });
  const pick = raw(data.asiChoice);
  const count = num(pick.count);
  const amounts = Array.isArray(pick.amounts) ? pick.amounts.map(num).filter(Boolean) : [];
  const from = list(pick.from).map((ability) => ABILITY[ability] ?? ability);
  const free = count
    ? `${(amounts.length ? amounts : Array.from({ length: count }, () => num(pick.amount) || 1)).map((amount) => `+${amount}`).join(", ")} to ${count === 1 ? "one ability" : `${count} different abilities`} of your choice${from.length ? ` (${from.join(", ")})` : ""}`
    : "";
  return both(fixed.join(", "), free);
}

function speciesBody(data: Raw): Body {
  const speed = raw(data.speed);
  const speeds = Object.entries(speed)
    .filter(([, feet]) => num(feet) > 0)
    .map(([kind, feet]) => (kind === "walk" ? `${num(feet)} ft.` : `${kind} ${num(feet)} ft.`));
  const languages = Array.isArray(data.languages) ? list(data.languages).join(", ") : str(data.languages);
  const variants = readSpeciesVariants(data.variants);
  return {
    lines: [
      ...line("Ability Scores:", abilityBonuses(data)),
      ...line("Size:", words(str(data.size))),
      ...line("Speed:", speeds.join(", ")),
      ...line("Senses:", str(data.vision)),
      ...line("Languages:", both(languages, choice(data.languageChoice), num(data.bonusLanguages) ? `${num(data.bonusLanguages)} more of your choice` : "")),
      ...line("Skills:", both(list(data.skills).map(words).join(", "), choice(data.skillChoice))),
      ...line("Tools:", both(list(data.tools).join(", "), choice(data.toolChoice))),
      ...line("Armor:", list(data.armor).map(words).join(", ")),
      ...line("Weapons:", both(list(data.weapons).map(words).join(", "), choice(data.weaponChoice))),
      ...line("Spells:", speciesSpellsSummary(readSpeciesSpells(data.spells))),
    ],
    after: str(data.traits),
    parts: (variants?.options ?? []).map((option) => ({ name: `${variants!.label}: ${option.name}`, text: sentences(option.description, variantSummary(option)) })),
  };
}

function backgroundBody(data: Raw): Body {
  return {
    lines: [
      ...line("Skills:", str(data.skill_proficiencies)),
      ...line("Tools:", str(data.tool_proficiencies)),
      ...line("Languages:", str(data.languages)),
      ...line("Equipment:", str(data.equipment)),
    ],
    parts: str(data.feature) || str(data.feature_desc) ? [{ name: str(data.feature), text: str(data.feature_desc) }] : [],
    after: str(data.suggested_characteristics),
  };
}

function poolBody(data: Raw): Body {
  const options = Array.isArray(data.options) ? data.options.map(raw) : [];
  return {
    line: str(data.noun) ? capital(str(data.noun)) : "",
    parts: options.filter((option) => str(option.name)).map((option) => {
      const level = num(raw(option.req).level);
      return { name: str(option.name), text: str(option.d), ...(level ? { level } : {}) };
    }),
  };
}

const HAZARD: Record<string, string> = { trap: "Trap", poison: "Poison", disease: "Disease" };

function hazardBody(data: Raw): Body {
  const kind = str(data.hazardKind);
  const spec = raw(data[kind]);
  const spot = raw(spec.spot);
  const disarm = raw(spec.disarm);
  const detail = kind === "trap" ? str(spec.kind) : kind === "poison" ? str(spec.type) : "";
  return {
    line: [HAZARD[kind] ?? "", detail].filter(Boolean).join(", "),
    lines: [
      ...line("Trigger:", str(spec.trigger)),
      ...line("To notice:", num(spot.dc) ? `DC ${num(spot.dc)} ${words(str(spot.skill))}` : ""),
      ...line("To disarm:", num(disarm.dc) ? `DC ${num(disarm.dc)}, ${str(disarm.how)}` : ""),
      ...line("Price:", num(spec.priceGp) ? `${num(spec.priceGp)} gp` : ""),
      // The rule in one line, as the engine runs it.
      ...line("In play:", str(spec.summary)),
    ],
  };
}

const TARGET: Record<string, string> = { melee: "a melee weapon", ranged: "a ranged weapon", armor: "a suit of armor", shield: "a shield", magic: "a magic item", any: "any item", body: "the body (no item)" };

function enhancementBody(data: Raw): Body {
  return { line: capital(str(data.noun)), lines: line("Goes on:", list(data.appliesTo).map((target) => TARGET[target] ?? target).join(", ")) };
}

function languageBody(data: Raw): Body {
  return {
    lines: [...line("Spoken by:", str(data.speakers)), ...line("Sounds like:", str(data.sound))],
    parts: [
      ...(str(data.dictionary) ? [{ name: "Dictionary", text: str(data.dictionary), own: true }] : []),
      ...(str(data.guide) ? [{ name: "Speaking it", text: str(data.guide), own: true }] : []),
    ],
  };
}

function bodyOf(kind: string, data: Raw): Body {
  switch (kind) {
    case "spell": {
      const spell = spellWords(data);
      return {
        line: spell.line,
        lines: [
          ...line("Casting Time:", spell.castingTime),
          ...line("Range:", spell.range),
          ...line("Components:", spell.components),
          ...line("Duration:", spell.duration),
          ...line("Classes:", spell.classes.filter((name) => !/^homebrew[:-]/.test(name)).map(words).join(", ")),
        ],
        higher: spell.higher,
      };
    }
    case "item": {
      const item = itemWords(data);
      return { line: item.line, lines: itemLines(item).map((entry) => ({ label: `${entry.label}:`, text: entry.text })) };
    }
    case "feat": {
      const feat = featWords(data);
      return { lines: line("Prerequisite:", feat.prerequisite), after: feat.uses };
    }
    case "class":
      return classBody(data);
    case "archetype":
      return subclassBody(data);
    case "race":
      return speciesBody(data);
    case "background":
      return backgroundBody(data);
    case "option_pool":
      return poolBody(data);
    case "hazard":
      return hazardBody(data);
    case "enhancement":
      return enhancementBody(data);
    case "language":
      return languageBody(data);
    default:
      return {};
  }
}

// The small lines an entry ends on: what its licence asks a copy to say, and
// a model's part in it. The SRD's own notice is left to the credits page,
// which every book ends on.
export function entryCredit(name: string, data: Raw): string[] {
  const clearance = clearanceOf({ name, data });
  if (!clearance.ok) return [];
  return [clearance.notice === SRD_ATTRIBUTION ? "" : clearance.notice, clearance.ai ? AI_LINE : ""].filter(Boolean);
}

export function entryOf(entry: { kind: string; name: string; data: unknown }, credit: string[] = []): BookEntry {
  const data = raw(entry.data);
  const body = bodyOf(entry.kind, data);
  return { name: entry.name, kind: entry.kind, line: body.line ?? "", lines: body.lines ?? [], text: str(data.desc), after: body.after ?? "", parts: body.parts ?? [], higher: body.higher ?? "", credit };
}

// The kinds in the order a rulebook prints them, each under its own heading.
export const ENTRY_GROUPS: ReadonlyArray<{ kind: string; title: string }> = [
  { kind: "race", title: "Species" },
  { kind: "class", title: "Classes" },
  { kind: "archetype", title: "Subclasses" },
  { kind: "background", title: "Backgrounds" },
  { kind: "feat", title: "Feats" },
  { kind: "option_pool", title: "Option Lists" },
  { kind: "spell", title: "Spells" },
  { kind: "item", title: "Items" },
  { kind: "enhancement", title: "Enhancements" },
  { kind: "hazard", title: "Hazards" },
  { kind: "language", title: "Languages" },
];

export function groupedEntries(entries: BookEntry[]): Array<{ title: string; entries: BookEntry[] }> {
  const known = new Set(ENTRY_GROUPS.map((group) => group.kind));
  return [
    ...ENTRY_GROUPS.map((group) => ({ title: group.title, entries: entries.filter((entry) => entry.kind === group.kind) })),
    { title: "More Homebrew", entries: entries.filter((entry) => !known.has(entry.kind)) },
  ].filter((group) => group.entries.length);
}

// Homebrew on its own as a book: the entries and creatures somebody picked
// from their shelf, with no adventure around them.
export function collectionOf(
  entries: Array<{ kind: string; name: string; data: unknown }>,
  creatures: BookStatBlock[],
  about: { title: string; author: string },
): AdventureBook {
  return {
    form: "collection",
    title: about.title,
    blurb: "",
    author: about.author,
    version: "",
    homepage: "",
    inspiredBy: "",
    rightsHolder: "",
    premise: "",
    houseRules: "",
    party: { size: 0, level: 0 },
    cover: "",
    background: [],
    hooks: [],
    scenes: [],
    places: [],
    fights: [],
    cast: [],
    factions: [],
    handouts: [],
    gmLore: [],
    tables: [],
    shops: [],
    creatures,
    entries: entries.map((entry) => entryOf(entry, entryCredit(entry.name, raw(entry.data)))),
    pregens: [],
    maps: [],
    clues: [],
    clocks: [],
    drawn: {},
  };
}
