import { creatureOf, type ExportCreature } from "./creature-logic.ts";
import { AI_LINE, type Clearance, type ExportEntry, type Written } from "./export-entry-logic.ts";
import { featWords, itemWords, paragraphs, spellWords } from "./entry-text-logic.ts";
import { actionLine } from "./action-text-logic.ts";
import { actionsOf } from "./foundry-actions-logic.ts";
import { FEATURE_TYPES } from "../format-import/fivetools-options-logic.ts";
import { textKey } from "../language/text-logic.ts";

// 5etools homebrew JSON: one file with a `_meta` block and an array per kind
// (monster, spell, item, feat), each entry naming the source it belongs to.
// The sources carry the credit from each entry's provenance (authors,
// version, address); the format gives a source no licence field, so a
// licence's notice is the entry's last line, where a reader sees it, and a
// file with a model's words in it says so in `_meta.ai`, the format's own
// flag. Dice and attack rolls are written in the site's tags ({@hit 5},
// {@damage 2d6 + 3}) so they roll there. Pure.

type Json = Record<string, unknown>;

export type FivetoolsSource = { json: string; abbreviation: string; full: string; authors: string[]; version: string; url?: string; convertedBy?: string[] };

export type FivetoolsContext = { title: string; author: string; now: Date };

const SIZE_CODES: Record<string, string> = { tiny: "T", small: "S", medium: "M", large: "L", huge: "H", gargantuan: "G" };
const SCHOOL_CODES: Record<string, string> = { abjuration: "A", conjuration: "C", divination: "D", enchantment: "E", evocation: "V", illusion: "I", necromancy: "N", transmutation: "T" };
const DAMAGE_CODES: Record<string, string> = { acid: "A", bludgeoning: "B", cold: "C", fire: "F", force: "O", lightning: "L", necrotic: "N", piercing: "P", poison: "I", psychic: "Y", radiant: "R", slashing: "S", thunder: "T" };
const PROPERTY_CODES: Record<string, string> = { ammunition: "A", finesse: "F", heavy: "H", light: "L", loading: "LD", reach: "R", special: "S", thrown: "T", "two-handed": "2H", versatile: "V" };
const SRD_CLASSES = new Set(["barbarian", "bard", "cleric", "druid", "fighter", "monk", "paladin", "ranger", "rogue", "sorcerer", "warlock", "wizard"]);

// A source key the format accepts: letters and digits.
export function sourceKey(name: string): string {
  const key = name.replace(/[^A-Za-z0-9]+/g, "").slice(0, 24);
  return key || "OGMHomebrew";
}

// The site's roll tags over a book's words: attack kinds, to-hit, the dice
// in brackets and save DCs.
export function tagRolls(text: string): string {
  return text
    .replace(/Melee or Ranged Weapon Attack:/g, "{@atk mw,rw}")
    .replace(/Melee Weapon Attack:/g, "{@atk mw}")
    .replace(/Ranged Weapon Attack:/g, "{@atk rw}")
    .replace(/Melee Spell Attack:/g, "{@atk ms}")
    .replace(/Ranged Spell Attack:/g, "{@atk rs}")
    .replace(/([+−-])(\d+) to hit/g, (_, sign: string, value: string) => `{@hit ${sign === "+" ? "" : "-"}${value}} to hit`)
    .replace(/\bHit:\s*/g, "{@h}")
    .replace(/\((\d+d\d+(?:\s*[+−-]\s*\d+)?)\)/g, (_, dice: string) => `({@damage ${dice.replace(/−/g, "-")}})`)
    .replace(/\bDC (\d+)\b/g, "{@dc $1}");
}

const ALIGNMENT_CODES: Record<string, string> = { lawful: "L", neutral: "N", chaotic: "C", good: "G", evil: "E" };

export function alignmentCodes(text: string): unknown[] {
  const words = text.toLowerCase().trim();
  if (!words || words === "unaligned") return ["U"];
  if (/^any( alignment)?$/.test(words)) return ["A"];
  const parts = words.split(/\s+/);
  if (parts.every((part) => ALIGNMENT_CODES[part])) return parts.map((part) => ALIGNMENT_CODES[part]);
  return [{ special: text }];
}

// "fire, poison; bludgeoning, piercing, and slashing from nonmagical attacks"
function defences(text: string): unknown[] {
  return text
    .split(";")
    .map((group) => group.trim())
    .filter(Boolean)
    .flatMap((group): unknown[] => {
      const plain = group.split(/,\s*(?:and\s+)?|\s+and\s+/).map((part) => part.trim().toLowerCase());
      return plain.every((part) => DAMAGE_CODES[part] || /^(blinded|charmed|deafened|exhaustion|frightened|grappled|incapacitated|invisible|paralyzed|petrified|poisoned|prone|restrained|stunned|unconscious)$/.test(part)) ? plain : [{ special: group }];
    });
}

const named = (entries: Array<{ name: string; text: string }>) =>
  entries.map((entry) => ({ name: entry.name || "Trait", entries: paragraphs(entry.text).map(tagRolls) }));

// The lines an entry ends on: the licence's notice, and the model's part.
function closing(clearance: Clearance & { ok: true }): string[] {
  return [clearance.notice ? `{@i ${clearance.notice}}` : "", clearance.ai ? `{@i ${AI_LINE}}` : ""].filter(Boolean);
}

export function fivetoolsMonster(creature: ExportCreature, source: string, clearance: Clearance & { ok: true }): Written<Json> {
  const lost: string[] = [];
  const speed: Json = { walk: creature.speed.walk };
  for (const mode of ["fly", "swim", "climb", "burrow"] as const) {
    const feet = creature.speed[mode];
    if (feet) speed[mode] = mode === "fly" && creature.speed.hover ? { number: feet, condition: "(hover)" } : feet;
  }
  if (creature.speed.hover) speed.canHover = true;
  const traits = named(creature.traits);
  if (creature.lair.length) {
    traits.push({ name: "Lair Actions", entries: [{ type: "list", items: creature.lair.map((entry) => tagRolls(`${entry.name ? `${entry.name}. ` : ""}${entry.text}`)) } as unknown as string] });
    lost.push("Lair actions: 5etools keeps them in a separate legendary group, so they are written as a trait.");
  }
  const tail = closing(clearance);
  if (tail.length) traits.push({ name: "Credit", entries: tail });
  const value: Json = {
    name: creature.name,
    source,
    size: [SIZE_CODES[creature.size.toLowerCase()] ?? "M"],
    type: creature.subtype ? { type: creature.type, tags: creature.subtype.split(/,\s*/) } : creature.type,
    alignment: alignmentCodes(creature.alignment),
    ac: [creature.ac],
    hp: { average: creature.hp, formula: creature.hitDice || String(creature.hp) },
    speed,
    ...creature.abilities,
    ...(Object.keys(creature.saves).length ? { save: Object.fromEntries(Object.entries(creature.saves).map(([ability, mod]) => [ability, mod >= 0 ? `+${mod}` : `${mod}`])) } : {}),
    ...(Object.keys(creature.skills).length ? { skill: Object.fromEntries(Object.entries(creature.skills).map(([skill, mod]) => [skill.replace(/_/g, " ").toLowerCase(), mod >= 0 ? `+${mod}` : `${mod}`])) } : {}),
    ...(creature.vulnerable ? { vulnerable: defences(creature.vulnerable) } : {}),
    ...(creature.resist ? { resist: defences(creature.resist) } : {}),
    ...(creature.immune ? { immune: defences(creature.immune) } : {}),
    ...(creature.conditionImmune ? { conditionImmune: defences(creature.conditionImmune) } : {}),
    ...(Object.keys(creature.senses).length ? { senses: Object.entries(creature.senses).map(([sense, feet]) => `${sense} ${feet} ft.`) } : {}),
    passive: creature.passive,
    ...(creature.languages && creature.languages !== "none" && creature.languages !== "—" ? { languages: creature.languages.split(/,\s*/) } : {}),
    cr: creature.crText,
    ...(traits.length ? { trait: traits } : {}),
    ...(creature.actions.length ? { action: named(creature.actions) } : {}),
    ...(creature.bonus.length ? { bonus: named(creature.bonus) } : {}),
    ...(creature.reactions.length ? { reaction: named(creature.reactions) } : {}),
    ...(creature.legendary.length ? { legendary: named(creature.legendary) } : {}),
    ...(creature.legendaryIntro ? { legendaryHeader: [creature.legendaryIntro] } : {}),
    ...(creature.lore ? { fluff: { entries: paragraphs(creature.lore) } } : {}),
  };
  return { value, lost };
}

const TIME_UNITS: Record<string, string> = { action: "action", "bonus action": "bonus", reaction: "reaction", minute: "minute", minutes: "minute", hour: "hour", hours: "hour", round: "round", rounds: "round" };

export function castingTime(text: string): { value: Json; read: boolean } {
  const match = /^(\d+)\s+(bonus action|action|reaction|minutes?|hours?|rounds?)(?:,\s*(.*))?$/i.exec(text.trim());
  if (!match) return { value: { number: 1, unit: "action" }, read: false };
  return { value: { number: Number(match[1]), unit: TIME_UNITS[match[2].toLowerCase()], ...(match[3] ? { condition: match[3] } : {}) }, read: true };
}

export function spellRange(text: string): { value: Json; read: boolean } {
  const words = text.trim();
  const point = (type: string, amount?: number) => ({ type: "point", distance: amount === undefined ? { type } : { type, amount } });
  if (/^self$/i.test(words)) return { value: point("self"), read: true };
  if (/^touch$/i.test(words)) return { value: point("touch"), read: true };
  if (/^sight$/i.test(words)) return { value: point("sight"), read: true };
  if (/^unlimited$/i.test(words)) return { value: point("unlimited"), read: true };
  const shape = /^self\s*\((\d+)-(foot|mile)[- ](cone|cube|line|sphere|radius|cylinder|hemisphere)\)$/i.exec(words);
  if (shape) return { value: { type: shape[3].toLowerCase(), distance: { type: shape[2].toLowerCase() === "mile" ? "miles" : "feet", amount: Number(shape[1]) } }, read: true };
  const far = /^(\d+)\s*(feet|foot|ft\.?|miles?)$/i.exec(words);
  if (far) return { value: point(/mile/i.test(far[2]) ? "miles" : "feet", Number(far[1])), read: true };
  return { value: { type: "special" }, read: false };
}

export function spellDuration(text: string): { value: Json[]; read: boolean } {
  const words = text.trim();
  if (/^instantaneous$/i.test(words)) return { value: [{ type: "instant" }], read: true };
  if (/^until dispelled or triggered$/i.test(words)) return { value: [{ type: "permanent", ends: ["dispel", "trigger"] }], read: true };
  if (/^until dispelled$/i.test(words)) return { value: [{ type: "permanent", ends: ["dispel"] }], read: true };
  const timed = /^(concentration,\s*up to\s*)?(\d+)\s*(round|minute|hour|day|week|year)s?$/i.exec(words);
  if (timed) return { value: [{ type: "timed", duration: { type: timed[3].toLowerCase(), amount: Number(timed[2]) }, ...(timed[1] ? { concentration: true } : {}) }], read: true };
  return { value: [{ type: "special" }], read: false };
}

export function fivetoolsSpell(entry: ExportEntry, source: string, clearance: Clearance & { ok: true }): Written<Json> {
  const words = spellWords(entry.data);
  const lost: string[] = [];
  const time = castingTime(words.castingTime);
  const range = spellRange(words.range);
  const duration = spellDuration(words.duration);
  if (!time.read) lost.push(`Casting time "${words.castingTime}" is written as 1 action; its own words stay in the text.`);
  if (!range.read) lost.push(`Range "${words.range}" is written as special.`);
  if (!duration.read) lost.push(`Duration "${words.duration}" is written as special.`);
  const material = /\bM\b/.test(words.components) ? (/\(([^)]*)\)/.exec(words.components)?.[1] ?? (typeof entry.data.material === "string" ? entry.data.material : "") ?? "") : "";
  const cost = typeof entry.data.materialCostGp === "number" ? entry.data.materialCostGp : 0;
  const classes = words.classes.filter((klass) => SRD_CLASSES.has(klass.toLowerCase()));
  if (classes.length < words.classes.length) lost.push("Classes made in the workshop are left off its class list.");
  const value: Json = {
    name: entry.name,
    source,
    level: words.level,
    school: SCHOOL_CODES[words.school] ?? "V",
    time: [time.value],
    range: range.value,
    components: {
      ...(/\bV\b/.test(words.components) ? { v: true } : {}),
      ...(/\bS\b/.test(words.components) ? { s: true } : {}),
      ...(material ? { m: cost ? { text: material, cost: cost * 100, ...(entry.data.materialConsumed === true ? { consume: true } : {}) } : material } : {}),
    },
    duration: duration.value,
    entries: [...paragraphs(words.desc).map(tagRolls), ...closing(clearance)],
    ...(words.higher ? { entriesHigherLevel: [{ type: "entries", name: "At Higher Levels", entries: paragraphs(words.higher).map(tagRolls) }] } : {}),
    ...(classes.length ? { classes: { fromClassList: classes.map((klass) => ({ name: klass.charAt(0).toUpperCase() + klass.slice(1).toLowerCase(), source: "PHB" })) } } : {}),
    ...(words.ritual ? { meta: { ritual: true } } : {}),
  };
  return { value, lost };
}

function coins(cost: string): number | null {
  const match = /^([\d,.]+)\s*(cp|sp|ep|gp|pp)$/i.exec(cost.trim());
  if (!match) return null;
  const rate: Record<string, number> = { cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 };
  return Math.round(Number(match[1].replace(/,/g, "")) * rate[match[2].toLowerCase()]);
}

export function fivetoolsItem(entry: ExportEntry, source: string, clearance: Clearance & { ok: true }): Written<Json> {
  const words = itemWords(entry.data);
  const lost: string[] = [];
  const value: Json = { name: entry.name, source, rarity: words.rarity || "none" };
  if (words.weapon) {
    value.type = words.weapon.ranged ? "R" : "M";
    value.weaponCategory = words.weapon.category === "martial" ? "martial" : "simple";
    if (!["simple", "martial"].includes(words.weapon.category)) lost.push(`Its ${words.weapon.category} weapon category is written as simple.`);
    if (words.weapon.dice) value.dmg1 = words.weapon.dice;
    if (DAMAGE_CODES[words.weapon.type]) value.dmgType = DAMAGE_CODES[words.weapon.type];
    const properties = words.weapon.properties.map((property) => PROPERTY_CODES[property.toLowerCase()]).filter(Boolean);
    if (properties.length) value.property = properties;
    if (words.weapon.range) value.range = `${words.weapon.range.normal}/${words.weapon.range.long}`;
    if (words.bonus) value.bonusWeapon = `+${words.bonus}`;
  } else if (words.armor) {
    value.type = words.armor.category === "shield" ? "S" : words.armor.category === "heavy" ? "HA" : words.armor.category === "medium" ? "MA" : "LA";
    value.ac = words.armor.ac;
    if (words.armor.strength) value.strength = String(words.armor.strength);
    if (words.armor.stealth) value.stealth = true;
    if (words.acBonus) value.bonusAc = `+${words.acBonus}`;
  } else if (words.kind === "magic_item") {
    value.wondrous = true;
  } else {
    value.type = "G";
  }
  if (words.attunement) value.reqAttune = true;
  const cp = words.cost ? coins(words.cost) : null;
  if (cp) value.value = cp;
  else if (words.cost) lost.push(`Cost "${words.cost}" is not in coins, so it stays in the text.`);
  if (words.weight) value.weight = words.weight;
  const effects = Array.isArray(entry.data.effects) ? entry.data.effects : [];
  if (effects.length) lost.push("Its magic effects are written only in its text: 5etools reads an item's bonuses, not effects.");
  value.entries = [...paragraphs(words.desc).map(tagRolls), ...actionEntries(entry.data, lost), ...(cp || !words.cost ? [] : [`Cost: ${words.cost}.`]), ...closing(clearance)];
  if (!(value.entries as unknown[]).length) value.entries = [""];
  return { value, lost };
}

export function fivetoolsFeat(entry: ExportEntry, source: string, clearance: Clearance & { ok: true }): Written<Json> {
  const words = featWords(entry.data);
  const lost: string[] = [];
  if (words.uses) lost.push("Its limited uses are written in its text: 5etools has no field for them.");
  if (Array.isArray(entry.data.effects) && entry.data.effects.length) lost.push("Its standing effects are written only in its text.");
  return {
    value: {
      name: entry.name,
      source,
      ...(words.prerequisite ? { prerequisite: [{ other: words.prerequisite }] } : {}),
      entries: [...paragraphs(words.desc).map(tagRolls), ...(words.uses ? [words.uses] : []), ...actionEntries(entry.data, lost), ...closing(clearance)],
    },
    lost,
  };
}

// A feature's actions (src/lib/srd/feature-actions.ts) as named entries of
// words: the format keeps an entry's rules as text, so they roll nothing
// there, and the lost list says so.
function actionEntries(data: Record<string, unknown>, lost: string[]): Json[] {
  const actions = actionsOf(data);
  if (actions.length) lost.push("Its actions are written as text: 5etools rolls none of them.");
  return actions.map((action) => ({ type: "entries", name: action.name, entries: [tagRolls(actionLine(action))] }));
}

// The format's own codes for the lists the books keep (Eldritch
// Invocation is EI), so our own import and the site file the options under
// the same list; a list of the workshop's own takes a code from its noun.
function featureTypeOf(noun: string): string {
  const known = Object.entries(FEATURE_TYPES).find(([, kind]) => textKey(kind) === textKey(noun));
  return known ? known[0] : `OGM${sourceKey(noun).toUpperCase().slice(0, 12)}`;
}

// An option pool (homebrew kind "option_pool") as the format's optional
// features: one per option, each under the pool's list code, with the level
// and the spell it asks for as prerequisites; anything else it asks for,
// its uses and its effects stay in its words.
export function fivetoolsPool(entry: ExportEntry, source: string, clearance: Clearance & { ok: true }): Written<Json[]> {
  const lost: string[] = [];
  const noun = typeof entry.data.noun === "string" ? entry.data.noun : "Option";
  const code = featureTypeOf(noun);
  const options = Array.isArray(entry.data.options) ? (entry.data.options as Array<Record<string, unknown>>) : [];
  if (!FEATURE_TYPES[code]) lost.push(`Its list is filed under the code ${code}: 5etools names only its own lists, so a reader there sees the code.`);
  const value = options.map((option) => {
    const req = (option.req ?? {}) as Record<string, unknown>;
    const prerequisite: Json = {};
    if (typeof req.level === "number") prerequisite.level = req.level;
    if (typeof req.spell === "string" && req.spell) prerequisite.spell = [req.spell.toLowerCase()];
    const told = ["classId", "subclass", "option", "feature"].filter((key) => typeof req[key] === "string" && req[key]).map((key) => `${key === "classId" ? "class" : key}: ${String(req[key])}`);
    if (told.length) lost.push(`${String(option.name)} asks for ${told.join(", ")}: written in its words, as 5etools keeps that prerequisite.`);
    if (option.uses) lost.push(`${String(option.name)}'s limited uses are written in its words: 5etools has no field for them.`);
    if (Array.isArray(option.effects) && option.effects.length) lost.push(`${String(option.name)}'s effects are written only in its words.`);
    const actions = actionEntries(option, []);
    if (actions.length) lost.push(`${String(option.name)}'s actions are written as text: 5etools rolls none of them.`);
    return {
      name: String(option.name ?? ""),
      source,
      featureType: [code],
      ...(Object.keys(prerequisite).length ? { prerequisite: [prerequisite] } : {}),
      entries: [...(told.length ? [`Prerequisite: ${told.join(", ")}.`] : []), ...paragraphs(typeof option.d === "string" ? option.d : "").map(tagRolls), ...actions, ...closing(clearance)],
    };
  });
  return { value, lost };
}

// The file: every entry, each under the source its credit names.
export function fivetoolsFile(
  rows: Array<{ entry: ExportEntry; clearance: Clearance & { ok: true } }>,
  context: FivetoolsContext,
): { json: Json; lost: Array<{ name: string; what: string[] }> } {
  const home: FivetoolsSource = { json: sourceKey(`OGM${context.title}`), abbreviation: sourceKey(context.title).slice(0, 8) || "OGM", full: context.title, authors: context.author ? [context.author] : [], version: "1.0.0" };
  const sources = new Map<string, FivetoolsSource>([[home.json, home]]);
  // An entry whose credit names someone else's work sits under that source.
  const sourceFor = (clearance: Clearance & { ok: true }): string => {
    const provenance = clearance.provenance;
    if (!provenance || (!provenance.source && !provenance.authors?.length) || provenance.origin === "made" || provenance.origin === "drafted") return home.json;
    const full = provenance.source || `${provenance.authors?.join(", ")}'s work`;
    const json = sourceKey(full);
    if (!sources.has(json)) {
      sources.set(json, { json, abbreviation: json.slice(0, 8), full, authors: provenance.authors ?? [], version: provenance.version ?? "1.0.0", ...(provenance.url ? { url: provenance.url } : {}), convertedBy: ["Open Game Master"] });
    }
    return json;
  };
  const arrays: Record<"monster" | "spell" | "item" | "feat" | "optionalfeature", Json[]> = { monster: [], spell: [], item: [], feat: [], optionalfeature: [] };
  const lost: Array<{ name: string; what: string[] }> = [];
  for (const { entry, clearance } of rows) {
    const source = sourceFor(clearance);
    if (entry.kind === "option_pool") {
      const pool = fivetoolsPool(entry, source, clearance);
      arrays.optionalfeature.push(...pool.value);
      if (pool.lost.length) lost.push({ name: entry.name, what: pool.lost });
      continue;
    }
    const written =
      entry.kind === "monster" && entry.monster
        ? fivetoolsMonster(creatureOf(entry.name, entry.monster.stats, typeof entry.data.desc === "string" ? entry.data.desc : ""), source, clearance)
        : entry.kind === "spell"
          ? fivetoolsSpell(entry, source, clearance)
          : entry.kind === "item"
            ? fivetoolsItem(entry, source, clearance)
            : fivetoolsFeat(entry, source, clearance);
    // Only the kinds this format holds get here (export-run-logic.ts).
    arrays[entry.kind as "monster" | "spell" | "item" | "feat"].push(written.value);
    if (written.lost.length) lost.push({ name: entry.name, what: written.lost });
  }
  const stamp = Math.floor(context.now.getTime() / 1000);
  const json: Json = {
    _meta: {
      sources: [...sources.values()].map((source) => Object.fromEntries(Object.entries(source).filter(([, value]) => !(Array.isArray(value) && !value.length)))),
      dateAdded: stamp,
      dateLastModified: stamp,
      edition: "classic",
      ...(rows.some((row) => row.clearance.ai) ? { ai: true } : {}),
    },
    ...Object.fromEntries(Object.entries(arrays).filter(([, list]) => list.length)),
  };
  return { json, lost };
}
