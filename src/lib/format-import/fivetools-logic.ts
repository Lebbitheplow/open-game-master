import { clean, FILE_LIMITS, FileRefusal, monsterGaps, nameKey, nextTask, type FileRead, type ForeignEntry, type Pause, type SourceCredit } from "./format-logic.ts";
import { resolveCopies } from "./fivetools-copy-logic.ts";
import { itemOf, monsterOf, spellOf } from "./fivetools-creature-logic.ts";
import { backgroundOf, classOf, featOf, featureKey, optionalFeatureOf, speciesOf, subclassOf, tableOf, type FeatureIndex } from "./fivetools-options-logic.ts";
import { poolGrantsOf, poolsOf } from "./fivetools-pools-logic.ts";
import { emptyRefs } from "./fivetools-text-logic.ts";

// A 5etools homebrew file (the `_meta` block and its entity arrays, as the
// 5etools homebrew schema lays them out) read into foreign entries.
//
// Its `_meta.sources` are the credit: authors, who converted it, version,
// address and release date ride on each entry's provenance. The schema has
// no licence field, so the licence is unknown unless the GM picks one, and
// an unknown licence keeps the entries the GM's own (provenance-logic.ts).
//
// Entries written for the 2024 rules (the 2024 core books' sources, an
// `edition: "one"` mark, the 2024 basic rules' flags, or that printing's
// attack words) are read as SRD 5.1 entries, never as the newer rules: the
// review offers each its SRD 5.1 match and says what was not read. Pure.

type Json = Record<string, unknown>;
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.filter((entry): entry is Json => Boolean(entry) && typeof entry === "object" && !Array.isArray(entry)) : []);

// The 2024 core books' source ids in 5etools.
const SOURCES_2024 = new Set(["xphb", "xdmg", "xmm", "xscreen", "xfrhof"]);

export function is2024(entity: Json, metaEdition: string): boolean {
  if (entity.edition === "one") return true;
  if (entity.edition === "classic") return false;
  if (entity.basicRules2024 || entity.srd52) return true;
  const source = String(entity.source ?? "").toLowerCase();
  if (SOURCES_2024.has(source)) return true;
  const copied = entity._copy && typeof entity._copy === "object" ? String((entity._copy as Json).source ?? "").toLowerCase() : "";
  if (SOURCES_2024.has(copied)) return true;
  if (metaEdition === "one") return true;
  // That printing's attack and save words.
  const text = JSON.stringify(entity.action ?? entity.trait ?? "");
  return /\{@(atkr|actSave|actSaveFail|actSaveSuccess)\b/.test(text);
}

function creditsOf(meta: Json): SourceCredit[] {
  return list(meta.sources).map((source) => ({
    key: clean(source.json).toLowerCase(),
    name: clean(source.full) || clean(source.abbreviation) || clean(source.json),
    authors: (Array.isArray(source.authors) ? source.authors : []).map(clean).filter(Boolean).slice(0, 8),
    convertedBy: (Array.isArray(source.convertedBy) ? source.convertedBy : []).map(clean).filter(Boolean).slice(0, 8),
    version: clean(source.version),
    url: clean(source.url),
    released: clean(source.dateReleased),
  }));
}

// The kinds the workshop takes, in the order a GM reads them.
const READ_KINDS = ["monster", "spell", "item", "baseitem", "feat", "optionalfeature", "background", "race", "subrace", "class", "subclass", "table"] as const;
// Arrays that hold parts of the kinds above, read with them.
const PART_KINDS = new Set(["classFeature", "subclassFeature", "monsterFluff", "itemFluff", "spellFluff", "raceFluff", "backgroundFluff", "featFluff", "legendaryGroup", "_meta", "$schema", "itemProperty", "itemType"]);

const KIND_WORDS: Record<string, string> = {
  deity: "gods",
  vehicle: "vehicles",
  object: "objects",
  trap: "traps",
  hazard: "hazards",
  reward: "rewards",
  variantrule: "variant rules",
  adventure: "adventures",
  adventureData: "adventure texts",
  book: "books",
  bookData: "book texts",
  condition: "conditions",
  disease: "diseases",
  status: "statuses",
  language: "languages",
  psionic: "psionics",
  cult: "cults",
  boon: "boons",
  deck: "card decks",
  card: "cards",
  recipe: "recipes",
  charoption: "character options",
  encounter: "encounters",
  name: "name tables",
  trapFluff: "trap notes",
  makebrewCreatureTrait: "creature traits",
  makebrewCreatureAction: "creature actions",
  magicvariant: "magic item variants",
};

// The same kinds when a file holds one of them: "1 god", not "1 gods".
const KIND_WORD_ONE: Record<string, string> = {
  deity: "god",
  vehicle: "vehicle",
  object: "object",
  trap: "trap",
  hazard: "hazard",
  reward: "reward",
  variantrule: "variant rule",
  adventure: "adventure",
  adventureData: "adventure text",
  book: "book",
  bookData: "book text",
  condition: "condition",
  disease: "disease",
  status: "status",
  language: "language",
  psionic: "psionic",
  cult: "cult",
  boon: "boon",
  deck: "card deck",
  card: "card",
  recipe: "recipe",
  charoption: "character option",
  encounter: "encounter",
  name: "name table",
  trapFluff: "trap note",
  makebrewCreatureTrait: "creature trait",
  makebrewCreatureAction: "creature action",
  magicvariant: "magic item variant",
};

export async function readFiveTools(fileName: string, text: string, pause: Pause = nextTask): Promise<FileRead> {
  let json: unknown;
  try {
    json = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new FileRefusal("That file is not readable JSON. Export it again and pick the .json file.");
  }
  if (!json || typeof json !== "object" || Array.isArray(json)) throw new FileRefusal("That file is not a 5etools homebrew file: it should open with { and hold lists such as \"monster\" or \"spell\".");
  const root = json as Json;
  const meta = (root._meta && typeof root._meta === "object" ? root._meta : {}) as Json;
  const credits = creditsOf(meta);
  const metaEdition = String(meta.edition ?? "");
  const creditFor = (entity: Json) => {
    const source = String(entity.source ?? "").toLowerCase();
    return credits.find((credit) => credit.key === source)?.key ?? (credits.length === 1 ? credits[0].key : "");
  };
  const notes: string[] = [];
  for (const [key, value] of Object.entries(root)) {
    if (!Array.isArray(value) || !value.length || PART_KINDS.has(key) || (READ_KINDS as readonly string[]).includes(key)) continue;
    // One of a kind is said as one: "1 god", not "1 gods". A kind with no
    // word is the file's own key, kept as written.
    const words = (value.length === 1 ? KIND_WORD_ONE[key] : KIND_WORDS[key]) ?? key;
    notes.push(`It also holds ${value.length} ${words}, which the workshop does not import.`);
  }
  // Lair groups, by name and source and by name alone, which the creatures
  // that point at them take into their lore.
  const groups = new Map<string, Json>();
  for (const group of resolveCopies(list(root.legendaryGroup)).map((copy) => copy.value)) {
    groups.set(`${clean(group.name).toLowerCase()}|${clean(group.source).toLowerCase()}`, group);
    if (!groups.has(clean(group.name).toLowerCase())) groups.set(clean(group.name).toLowerCase(), group);
  }

  const featureIndex: FeatureIndex = new Map();
  for (const feature of list(root.classFeature)) featureIndex.set(featureKey(clean(feature.name), clean(feature.className), Number(feature.level) || 1), feature);
  for (const feature of list(root.subclassFeature)) featureIndex.set(featureKey(clean(feature.name), clean(feature.className), Number(feature.level) || 1, clean(feature.subclassShortName)), feature);
  const classesInFile = new Set(list(root.class).map((klass) => clean(klass.name).toLowerCase()));
  // The option pools its optional features make, before the classes and
  // subclasses that teach them are read.
  const optionals = resolveCopies(list(root.optionalfeature)).map((copy) => copy.value);
  const listed = (entity: Json) => Array.isArray(entity.featureType) && entity.featureType.length > 0;
  const pools = poolsOf(optionals.filter(listed), [...list(root.class), ...list(root.subclass)], emptyRefs());
  const teachers = new Map<string, string[]>();
  const teach = (who: string, taught: Array<{ pool: string; levels: number[] }>) => {
    for (const { pool, levels } of taught) teachers.set(pool, [...(teachers.get(pool) ?? []), `${who} (level${levels.length === 1 ? "" : "s"} ${levels.join(", ")})`]);
  };
  const races = new Map(list(root.race).map((race) => [`${clean(race.name).toLowerCase()}|${String(race.source ?? "").toLowerCase()}`, race]));

  const entries: ForeignEntry[] = [];
  let worked = 0;
  let full = false;
  for (const kind of READ_KINDS) {
    if (full) break;
    const resolved = resolveCopies(list(root[kind]));
    for (const [index, copy] of resolved.entries()) {
      if (entries.length >= FILE_LIMITS.entries) {
        notes.push(`Only the first ${FILE_LIMITS.entries} entries were read; split the file to import the rest.`);
        full = true;
        break;
      }
      const entity = copy.value;
      const name = clean(entity.name);
      if (!name) continue;
      const refs = emptyRefs();
      const edition = is2024(entity, metaEdition) ? "2024" : "2014";
      const base: ForeignEntry = { id: `${kind}:${index}`, kind: "feat", name: name.slice(0, 120), credit: creditFor(entity), edition, unread: [...copy.unread], notes: [] };
      if (copy.missing) {
        base.basedOn = copy.missing;
        base.notes.push(`It is a copy of ${copy.missing}, which this file does not carry: only what it changes was read.`);
      }
      let entry: ForeignEntry | null = null;
      switch (kind) {
        case "monster": {
          const read = monsterOf(entity, refs, groups);
          entry = { ...base, kind: "monster", monster: read.monster, unread: [...base.unread, ...read.unread, ...(copy.missing ? [] : monsterGaps(read.monster))] };
          break;
        }
        case "spell": {
          const read = spellOf(entity, refs);
          entry = { ...base, kind: "spell", spell: read.spell, unread: [...base.unread, ...read.unread] };
          break;
        }
        // A new mundane weapon or armour is a "baseitem" in 5etools.
        case "item":
        case "baseitem": {
          const read = itemOf(entity, refs);
          entry = { ...base, kind: "item", item: read.item, unread: [...base.unread, ...read.unread] };
          break;
        }
        case "feat": {
          const read = featOf(entity, refs);
          entry = { ...base, kind: "feat", data: read.data, unread: [...base.unread, ...read.unread] };
          break;
        }
        case "optionalfeature": {
          // One of a list joins that list's pool, read above.
          if (listed(entity)) break;
          const read = optionalFeatureOf(entity, refs);
          entry = { ...base, kind: "feat", data: read.data, unread: [...base.unread, ...read.unread], notes: [...base.notes, ...read.notes] };
          break;
        }
        case "background": {
          const read = backgroundOf(entity, refs, edition);
          entry = { ...base, kind: "background", data: read.data, unread: [...base.unread, ...read.unread] };
          break;
        }
        case "race": {
          const read = speciesOf(entity, refs, null);
          entry = { ...base, kind: "race", data: read.data, unread: [...base.unread, ...read.unread] };
          break;
        }
        case "subrace": {
          const parentKey = `${clean(entity.raceName).toLowerCase()}|${String(entity.raceSource ?? "").toLowerCase()}`;
          const parent = races.get(parentKey) ?? [...races.values()].find((race) => clean(race.name).toLowerCase() === clean(entity.raceName).toLowerCase()) ?? null;
          const read = speciesOf(entity, refs, parent);
          // "Elf (Moon)", as the file's own pages name a subspecies.
          const full = `${clean(entity.raceName)} (${name})`.slice(0, 80);
          if (!parent) read.unread.push(`It is a kind of ${clean(entity.raceName)}, which this file does not carry: only its own traits were read.`);
          entry = { ...base, kind: "race", name: full, data: read.data, unread: [...base.unread, ...read.unread] };
          break;
        }
        case "class": {
          const ownSpells = list(root.spell)
            .filter((spell) => JSON.stringify((spell.classes as Json | undefined)?.fromClassList ?? []).toLowerCase().includes(`"${name.toLowerCase()}"`))
            .map((spell) => clean(spell.name))
            .filter(Boolean);
          const read = classOf(entity, refs, featureIndex, ownSpells);
          const granted = poolGrantsOf(entity, pools);
          teach(name, granted.taught);
          entry = { ...base, kind: "class", data: { ...read.data, ...(granted.grants.length ? { pools: granted.grants } : {}) }, unread: [...base.unread, ...read.unread, ...granted.unread] };
          break;
        }
        case "subclass": {
          const read = subclassOf(entity, refs, featureIndex, classesInFile);
          const granted = poolGrantsOf(entity, pools);
          teach(name, granted.taught);
          entry = { ...base, kind: "archetype", data: { ...read.data, ...(granted.grants.length ? { pools: granted.grants } : {}) }, unread: [...base.unread, ...read.unread, ...granted.unread] };
          break;
        }
        case "table": {
          const read = tableOf(entity, refs);
          entry = { ...base, kind: "table", rows: read.rows, unread: [...base.unread, ...read.unread] };
          break;
        }
      }
      if (!entry) continue;
      const spells = [...refs.spell];
      const creatures = [...refs.creature];
      if (spells.length || creatures.length) entry.refs = { ...(spells.length ? { spell: spells } : {}), ...(creatures.length ? { creature: creatures } : {}) };
      if (edition === "2024") entry.notes.unshift("Written for the 2024 rules: read as SRD 5.1, and matched to SRD 5.1 where it can be. Check its numbers.");
      entries.push(entry);
      worked += 1;
      if (worked % FILE_LIMITS.chunk === 0) await pause();
    }
  }
  for (const [index, pool] of [...pools.values()].entries()) {
    if (!pool.options.length || entries.length >= FILE_LIMITS.entries) continue;
    const by = teachers.get(pool.name) ?? [];
    entries.push({
      id: `option_pool:${index}`,
      kind: "option_pool",
      name: pool.name,
      credit: creditFor(pool.sources[0] ?? {}),
      edition: pool.sources.every((source) => is2024(source, metaEdition)) ? "2024" : "2014",
      unread: pool.unread,
      notes: [
        by.length
          ? `Taught by ${by.join(" and ")}. Keep it ticked beside them: a class teaches a pool that comes in with it.`
          : "No class or subclass in this file teaches it: add it to one's option pools in the editor.",
      ],
      data: { desc: "", noun: pool.noun, options: pool.options },
    });
  }
  if (!entries.length) throw new FileRefusal("Nothing the workshop imports was found in that file: it holds no creatures, spells, items, feats, option lists, backgrounds, species, classes, subclasses or tables.");
  const title = credits.length === 1 ? credits[0].name : credits.length > 1 ? credits.map((credit) => credit.name).slice(0, 3).join(", ") : fileName.replace(/\.[^.]+$/, "");
  return { format: "5etools", title: title.slice(0, 70) || "Imported file", credits, entries: dedupe(entries), notes };
}

// Two entries of one kind and name (a source's and its reprint) keep the
// first; the second is said.
function dedupe(entries: ForeignEntry[]): ForeignEntry[] {
  const seen = new Map<string, ForeignEntry>();
  const out: ForeignEntry[] = [];
  for (const entry of entries) {
    const key = `${entry.kind}:${nameKey(entry.name)}`;
    const first = seen.get(key);
    if (first) {
      first.notes.push(`The file holds a second ${entry.name}; the first was read.`);
      continue;
    }
    seen.set(key, entry);
    out.push(entry);
  }
  return out;
}
