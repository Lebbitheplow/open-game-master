import type { PrintedEntry } from "../pdf-import/statblock-text-logic.ts";
import { blankMonster, clean, crNumber, FILE_LIMITS, FileRefusal, monsterGaps, nameKey, namedCredit, nextTask, numberOf, readSpeed, readTypeLine, SHORT_ABILITY, type FileRead, type ForeignEntry, type ForeignSpell, type Pause } from "./format-logic.ts";

// Improved Initiative's JSON: one stat block, a list of them, or the whole
// library its settings export writes ("ImprovedInitiative.Creatures.<id>"
// keys beside "ImprovedInitiative.Spells.<id>"). Its fields are flat and
// close to a printed block (common/StatBlock.ts in that project): traits
// and actions are a name and their words, which the bestiary's own attack
// reader reads. Pure.

type Json = Record<string, unknown>;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const record = (value: unknown): Json => (value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {});

const looksLikeStatBlock = (value: unknown) => {
  const holder = record(value);
  return typeof holder.Name === "string" && ("HP" in holder || "AC" in holder || "Abilities" in holder);
};
const looksLikeSpell = (value: unknown) => {
  const holder = record(value);
  return typeof holder.Name === "string" && ("CastingTime" in holder || "Level" in holder) && "Description" in holder;
};

// Every stat block and spell the file holds, wherever it put them.
function collect(root: unknown): { creatures: Json[]; spells: Json[] } {
  const creatures: Json[] = [];
  const spells: Json[] = [];
  const visit = (value: unknown, depth: number) => {
    if (depth > 3) return;
    if (typeof value === "string" && depth > 0 && /^\s*\{/.test(value)) {
      // Its localStorage export writes each record as a JSON string.
      try {
        visit(JSON.parse(value), depth + 1);
      } catch {
        // Not a record: an id list or a setting.
      }
      return;
    }
    if (looksLikeStatBlock(value)) creatures.push(record(value));
    else if (looksLikeSpell(value)) spells.push(record(value));
    else if (Array.isArray(value)) value.forEach((entry) => visit(entry, depth + 1));
    else if (value && typeof value === "object") Object.values(value).forEach((entry) => visit(entry, depth + 1));
  };
  visit(root, 0);
  return { creatures, spells };
}

const named = (value: unknown): PrintedEntry[] =>
  list(value)
    .map((entry) => record(entry))
    .map((entry) => ({ name: clean(entry.Name), desc: [clean(entry.Content), clean(entry.Usage) ? `(${clean(entry.Usage)})` : ""].filter(Boolean).join(" ") }))
    .filter((entry) => entry.name || entry.desc);

const modifiers = (value: unknown) =>
  list(value)
    .map((entry) => record(entry))
    .map((entry) => ({ name: clean(entry.Name), modifier: numberOf(entry.Modifier) }))
    .filter((entry): entry is { name: string; modifier: number } => Boolean(entry.name) && entry.modifier !== null);

function creatureEntry(block: Json, index: number): ForeignEntry {
  const unread: string[] = [];
  const monster = blankMonster(clean(block.Name));
  const typeLine = readTypeLine(clean(block.Type));
  if (typeLine) Object.assign(monster, typeLine);
  else if (clean(block.Type)) unread.push(`Its type line "${clean(block.Type)}" could not be read into a size and a type.`);
  monster.armor_class = numberOf(record(block.AC).Value) ?? 0;
  monster.armor_desc = clean(record(block.AC).Notes).replace(/^\(|\)$/g, "");
  monster.hit_points = numberOf(record(block.HP).Value) ?? 0;
  monster.hit_dice = clean(record(block.HP).Notes).replace(/^\(|\)$/g, "");
  monster.speed = readSpeed(list(block.Speed).map(clean).join(", "));
  const abilities = record(block.Abilities);
  for (const [short, long] of Object.entries(SHORT_ABILITY)) {
    const score = numberOf(abilities[short[0].toUpperCase() + short.slice(1)]);
    if (score !== null) monster[long] = score;
  }
  for (const save of modifiers(block.Saves)) {
    const long = SHORT_ABILITY[save.name.slice(0, 3).toLowerCase()];
    if (long) monster[`${long}_save`] = save.modifier;
    else unread.push(`The save "${save.name}" is not an ability.`);
  }
  for (const skill of modifiers(block.Skills)) monster.skills[skill.name.toLowerCase().replace(/\s+/g, "_")] = skill.modifier;
  const join = (value: unknown) => list(value).map(clean).filter(Boolean).join(", ");
  monster.damage_vulnerabilities = join(block.DamageVulnerabilities);
  monster.damage_resistances = join(block.DamageResistances);
  monster.damage_immunities = join(block.DamageImmunities);
  monster.condition_immunities = join(block.ConditionImmunities);
  monster.senses = join(block.Senses);
  monster.languages = join(block.Languages);
  monster.challenge_rating = clean(block.Challenge);
  monster.cr = crNumber(block.Challenge);
  monster.special_abilities = named(block.Traits);
  monster.actions = named(block.Actions);
  monster.bonus_actions = named(block.BonusActions);
  monster.reactions = named(block.Reactions);
  monster.legendary_actions = [...named(block.LegendaryActions), ...named(block.MythicActions).map((entry) => ({ ...entry, name: `Mythic: ${entry.name}` }))];
  monster.desc = clean(block.Description).slice(0, 8_000);
  if (list(block.CustomFields ?? block.Extras).length) unread.push("Its custom fields are not read; add what they say in the editor.");
  return { id: `monster:${index}`, kind: "monster", name: monster.name.slice(0, 120), credit: clean(block.Source) ? nameKey(clean(block.Source)) : "", edition: "2014", unread: [...unread, ...monsterGaps(monster)], notes: [], monster };
}

function spellEntry(block: Json, index: number): ForeignEntry {
  const level = Math.max(0, Math.min(9, numberOf(block.Level) ?? 0));
  const duration = clean(block.Duration);
  const components = clean(block.Components);
  const material = /\bM\s*\(([^)]*)\)/.exec(components)?.[1] ?? "";
  const spell: ForeignSpell = {
    level,
    school: clean(block.School).toLowerCase(),
    classes: list(block.Classes).map((klass) => clean(klass).toLowerCase()).filter(Boolean),
    casting_time: clean(block.CastingTime),
    range: clean(block.Range),
    components: components.replace(/\s*\([^)]*\)/, ""),
    ...(material ? { material } : {}),
    duration,
    concentration: /concentration/i.test(duration),
    ritual: block.Ritual === true,
    desc: clean(block.Description).replace(/\s*At Higher Levels\.?.*$/i, ""),
    higher_level: /At Higher Levels\.?\s*(.*)$/i.exec(clean(block.Description))?.[1] ?? "",
  };
  return { id: `spell:${index}`, kind: "spell", name: clean(block.Name).slice(0, 120), credit: clean(block.Source) ? nameKey(clean(block.Source)) : "", edition: "2014", unread: spell.desc ? [] : ["It has no description."], notes: [], spell };
}

export async function readImprovedInitiative(fileName: string, text: string, pause: Pause = nextTask): Promise<FileRead> {
  let json: unknown;
  try {
    json = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new FileRefusal("That file is not readable JSON. Export it again from Improved Initiative and pick the .json file.");
  }
  const { creatures, spells } = collect(json);
  if (!creatures.length && !spells.length) throw new FileRefusal("No stat blocks were found in that file: an Improved Initiative creature has a Name, HP, AC and Abilities.");
  const entries: ForeignEntry[] = [];
  const notes: string[] = [];
  const seen = new Set<string>();
  const all = [...creatures.map((block) => ["monster", block] as const), ...spells.map((block) => ["spell", block] as const)];
  for (const [index, [kind, block]] of all.entries()) {
    if (entries.length >= FILE_LIMITS.entries) {
      notes.push(`Only the first ${FILE_LIMITS.entries} entries were read; split the file to import the rest.`);
      break;
    }
    const entry = kind === "monster" ? creatureEntry(block, index) : spellEntry(block, index);
    const key = `${entry.kind}:${nameKey(entry.name)}`;
    if (!entry.name || seen.has(key)) continue;
    seen.add(key);
    entries.push(entry);
    if (entries.length % FILE_LIMITS.chunk === 0) await pause();
  }
  const sources = [...new Set(all.map(([, block]) => clean(block.Source)).filter(Boolean))].slice(0, 40);
  return {
    format: "improved-initiative",
    title: (sources.length === 1 ? sources[0] : fileName.replace(/\.[^.]+$/, "")).slice(0, 70) || "Improved Initiative library",
    credits: sources.map(namedCredit),
    entries,
    notes,
  };
}
