import type { PrintedEntry, PrintedMonster } from "../pdf-import/statblock-text-logic.ts";
import { blankMonster, clean, crNumber, DAMAGE_TYPE_CODES, numberOf, SHORT_ABILITY, SIZE_WORDS, type ForeignItem, type ForeignSpell } from "./format-logic.ts";
import { entriesProse, entriesText, renderTags, type TagRefs } from "./fivetools-text-logic.ts";

// A 5etools creature, spell and item in the shapes the PDF import and the
// paste read (format-logic.ts). Each says what it could not read. Pure.

type Json = Record<string, unknown>;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);
const record = (value: unknown): Json => (value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {});

const ALIGNMENT_WORDS: Record<string, string> = { L: "lawful", N: "neutral", C: "chaotic", G: "good", E: "evil", U: "unaligned", A: "any alignment", NX: "neutral", NY: "neutral" };

function alignmentOf(value: unknown): string {
  const codes = list(value);
  if (!codes.length) return "";
  if (codes.every((code) => typeof code === "string")) {
    const words = (codes as string[]).map((code) => ALIGNMENT_WORDS[code] ?? code.toLowerCase());
    if (words.length === 2 && words[0] === "neutral" && words[1] === "neutral") return "neutral";
    if (words.length >= 5) return "any alignment";
    return words.join(" ");
  }
  return codes.map((entry) => (typeof entry === "string" ? (ALIGNMENT_WORDS[entry] ?? entry) : alignmentOf(record(entry).alignment))).filter(Boolean).join(" or ");
}

function typeOf(value: unknown): { type: string; subtype: string } {
  if (typeof value === "string") return { type: value.toLowerCase(), subtype: "" };
  const holder = record(value);
  const raw = holder.type;
  const type = typeof raw === "string" ? raw : list(record(raw).choose).join(" or ");
  const tags = list(holder.tags).map((tag) => (typeof tag === "string" ? tag : [record(tag).prefix, record(tag).tag].filter(Boolean).join(" "))).filter(Boolean);
  const swarm = holder.swarmSize ? `swarm of ${SIZE_WORDS[String(holder.swarmSize)] ?? holder.swarmSize} ` : "";
  return { type: `${swarm}${type}`.toLowerCase(), subtype: tags.join(", ") };
}

// "resist": ["cold", {"resist": ["bludgeoning", "piercing"], "note": "from nonmagical attacks"}]
// The plain types first, as a book prints them, then each qualified group
// after a semicolon.
function defencesOf(value: unknown, key: string): string {
  const plain: string[] = [];
  const groups: string[] = [];
  for (const entry of list(value)) {
    if (typeof entry === "string") plain.push(entry);
    else if (entry && typeof entry === "object") {
      const holder = entry as Json;
      if (holder.special) groups.push(renderTags(holder.special));
      const inner = defencesOf(holder[key], key);
      if (inner) groups.push([renderTags(holder.preNote), inner, renderTags(holder.note)].filter(Boolean).join(" "));
    }
  }
  return [plain.join(", "), ...groups].filter(Boolean).join("; ");
}

function speedOf(value: unknown): Record<string, number | string> {
  if (typeof value === "number") return { walk: value };
  const out: Record<string, number | string> = {};
  for (const [mode, raw] of Object.entries(record(value))) {
    if (mode === "canHover") {
      if (raw) out.hover = "true";
      continue;
    }
    const number = typeof raw === "number" ? raw : numberOf(record(raw).number);
    if (number !== null && ["walk", "fly", "swim", "climb", "burrow"].includes(mode)) out[mode] = number;
    if (mode === "fly" && /hover/i.test(clean(record(raw).condition))) out.hover = "true";
  }
  return out;
}

function acOf(value: unknown): { ac: number; desc: string } {
  const first = list(value)[0];
  if (typeof first === "number") return { ac: first, desc: "" };
  const holder = record(first);
  const from = list(holder.from).map((part) => renderTags(part)).join(", ");
  return { ac: numberOf(holder.ac) ?? 0, desc: [from, renderTags(holder.condition)].filter(Boolean).join(" ") };
}

const named = (entries: unknown, refs: TagRefs, prefix = ""): PrintedEntry[] =>
  list(entries)
    .map((entry) => record(entry))
    .map((entry) => ({ name: `${prefix}${renderTags(entry.name, refs)}`.trim(), desc: entriesText(entry.entries ?? entry.headerEntries, refs).join(" ") }))
    .filter((entry) => entry.name || entry.desc);

const ORDINAL = ["Cantrips", "1st level", "2nd level", "3rd level", "4th level", "5th level", "6th level", "7th level", "8th level", "9th level"];

// A spellcasting block as the words a book prints, which the bestiary reads
// for its spells.
function spellcastingOf(block: Json, refs: TagRefs): PrintedEntry {
  const lines: string[] = [...entriesText(block.headerEntries, refs)];
  const names = (value: unknown) => list(value).map((spell) => renderTags(typeof spell === "string" ? spell : record(spell).entry, refs)).filter(Boolean).join(", ");
  if (block.will) lines.push(`At will: ${names(block.will)}`);
  for (const [key, spells] of Object.entries(record(block.daily))) {
    const each = key.endsWith("e");
    lines.push(`${parseInt(key, 10)}/day${each ? " each" : ""}: ${names(spells)}`);
  }
  for (const [level, raw] of Object.entries(record(block.spells))) {
    const holder = record(raw);
    const slots = numberOf(holder.slots);
    const label = ORDINAL[Number(level)] ?? `Level ${level}`;
    lines.push(`${label}${Number(level) === 0 ? " (at will)" : slots ? ` (${slots} slot${slots === 1 ? "" : "s"})` : ""}: ${names(holder.spells)}`);
  }
  lines.push(...entriesText(block.footerEntries, refs));
  return { name: renderTags(block.name, refs) || "Spellcasting", desc: lines.join("\n") };
}

// A lair group's actions and regional effects as sections of the
// creature's lore, under the headings the bestiary's parser reads a lair's
// options from (block-fields.ts lairOptionsOf): each option a "- " line.
export function lairSections(group: Json, refs: TagRefs): string {
  const section = (heading: string, value: unknown, lead: string) => {
    const intro: string[] = [];
    const options: string[] = [];
    for (const raw of list(value)) {
      const holder = record(raw);
      if (typeof raw === "string") intro.push(renderTags(raw, refs));
      else if (holder.type === "list") options.push(...list(holder.items).map((item) => entriesText([item], refs).join(" ").replace(/^[-•]\s*/, "")).filter(Boolean));
      else options.push(...entriesText([raw], refs));
    }
    if (!intro.length && !options.length) return "";
    const said = intro.join(" ") || lead;
    return [`## ${heading}`, said, ...options.map((option) => `- ${option}`)].join("\n");
  };
  return [
    section("Lair Actions", group.lairActions, "It takes a lair action to cause one of the following effects:"),
    section("Regional Effects", group.regionalEffects, "The region around its lair is changed by its presence:"),
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function monsterOf(entity: Json, refs: TagRefs, groups: Map<string, Json> = new Map()): { monster: PrintedMonster; unread: string[] } {
  const unread: string[] = [];
  const monster = blankMonster(clean(entity.name));
  monster.size = SIZE_WORDS[String(list(entity.size)[0] ?? "M")] ?? "Medium";
  Object.assign(monster, typeOf(entity.type));
  monster.alignment = alignmentOf(entity.alignment);
  const ac = acOf(entity.ac);
  monster.armor_class = ac.ac;
  monster.armor_desc = ac.desc;
  const hp = record(entity.hp);
  monster.hit_points = numberOf(hp.average) ?? 0;
  monster.hit_dice = clean(hp.formula);
  if (!monster.hit_points && hp.special) unread.push(`Its hit points read "${renderTags(hp.special)}", which is not a number.`);
  monster.speed = speedOf(entity.speed);
  for (const [short, long] of Object.entries(SHORT_ABILITY)) {
    const score = numberOf(entity[short]);
    if (score !== null) monster[long] = score;
  }
  for (const [ability, value] of Object.entries(record(entity.save))) {
    const long = SHORT_ABILITY[ability.toLowerCase()];
    const number = numberOf(value);
    if (long && number !== null) monster[`${long}_save`] = number;
  }
  for (const [skill, value] of Object.entries(record(entity.skill))) {
    const number = numberOf(value);
    if (number !== null && skill !== "other") monster.skills[skill.toLowerCase().replace(/\s+/g, "_")] = number;
  }
  monster.damage_vulnerabilities = defencesOf(entity.vulnerable, "vulnerable");
  monster.damage_resistances = defencesOf(entity.resist, "resist");
  monster.damage_immunities = defencesOf(entity.immune, "immune");
  monster.condition_immunities = defencesOf(entity.conditionImmune, "conditionImmune");
  const passive = numberOf(entity.passive);
  monster.senses = [...list(entity.senses).map((sense) => renderTags(sense)), passive !== null ? `passive Perception ${passive}` : ""].filter(Boolean).join(", ");
  monster.languages = list(entity.languages).map((language) => renderTags(language)).join(", ");
  const cr = typeof entity.cr === "object" && entity.cr ? record(entity.cr).cr : entity.cr;
  monster.challenge_rating = clean(cr);
  monster.cr = crNumber(cr);
  monster.special_abilities = [...named(entity.trait, refs), ...list(entity.spellcasting).map((block) => spellcastingOf(record(block), refs))];
  monster.actions = named(entity.action, refs);
  monster.bonus_actions = named(entity.bonus, refs);
  monster.reactions = named(entity.reaction, refs);
  monster.legendary_actions = [...named(entity.legendary, refs), ...named(entity.mythic, refs, "Mythic: ")];
  monster.legendary_desc = entriesText(entity.legendaryHeader, refs).join(" ");
  // The lore a file keeps beside the block, when it keeps it inline.
  monster.desc = entriesProse(record(entity.fluff).entries, refs).slice(0, 8_000);
  // Its lair, kept in the file as a group of its own: brought into its lore
  // as labelled sections, where the bestiary reads the lair's options.
  if (entity.legendaryGroup) {
    const pointer = record(entity.legendaryGroup);
    const group = groups.get(`${clean(pointer.name).toLowerCase()}|${clean(pointer.source).toLowerCase()}`) ?? groups.get(clean(pointer.name).toLowerCase());
    const lair = group ? lairSections(group, refs) : "";
    if (lair) monster.desc = [monster.desc, lair].filter(Boolean).join("\n\n").slice(0, 8_000);
    else unread.push(`Its lair actions and regional effects live in a group (${clean(pointer.name) || "unnamed"}) this file does not carry; add them in the editor.`);
    if (group && (group.mythicEncounter || group.mythicEncounters)) unread.push("Its mythic encounter text was not read.");
  }
  return { monster, unread };
}

const SCHOOLS: Record<string, string> = { A: "abjuration", C: "conjuration", D: "divination", E: "enchantment", V: "evocation", I: "illusion", N: "necromancy", T: "transmutation", P: "psionic" };
const TIME_UNITS: Record<string, string> = { action: "action", bonus: "bonus action", reaction: "reaction", minute: "minute", hour: "hour", round: "round" };

function rangeOf(value: unknown): string {
  const holder = record(value);
  const distance = record(holder.distance);
  const amount = numberOf(distance.amount);
  const unit = clean(distance.type);
  const span = unit === "self" ? "Self" : unit === "touch" ? "Touch" : unit === "sight" ? "Sight" : unit === "unlimited" ? "Unlimited" : amount !== null ? `${amount} ${unit === "miles" ? (amount === 1 ? "mile" : "miles") : "feet"}` : "";
  switch (holder.type) {
    case "point":
      return span;
    case "special":
      return "Special";
    default:
      // A shape around the caster: "Self (15-foot cone)".
      return amount !== null ? `Self (${amount}-${unit === "miles" ? "mile" : "foot"} ${clean(holder.type)})` : span;
  }
}

function durationOf(value: unknown): { text: string; concentration: boolean } {
  const first = record(list(value)[0]);
  switch (first.type) {
    case "instant":
      return { text: "Instantaneous", concentration: false };
    case "permanent":
      return { text: list(first.ends).includes("trigger") ? "Until dispelled or triggered" : "Until dispelled", concentration: false };
    case "special":
      return { text: "Special", concentration: false };
    case "timed": {
      const span = record(first.duration);
      const amount = numberOf(span.amount) ?? 1;
      const unit = `${clean(span.type)}${amount === 1 ? "" : "s"}`;
      const concentration = first.concentration === true;
      return { text: `${concentration ? "Concentration, up to " : ""}${amount} ${unit}`, concentration };
    }
    default:
      return { text: "", concentration: false };
  }
}

export function spellOf(entity: Json, refs: TagRefs): { spell: ForeignSpell; unread: string[] } {
  const unread: string[] = [];
  const time = record(list(entity.time)[0]);
  const components = record(entity.components);
  const material = components.m;
  const materialText = typeof material === "string" ? material : renderTags(record(material).text);
  const duration = durationOf(entity.duration);
  const classes = [
    ...list(record(entity.classes).fromClassList),
    ...list(record(entity.classes).fromClassListVariant),
  ].map((klass) => clean(record(klass).name).toLowerCase()).filter(Boolean);
  const higher = entriesText(entity.entriesHigherLevel, refs).join(" ").replace(/^(At Higher Levels|Using a Higher-Level Spell Slot|Cantrip Upgrade)\.\s*/i, "");
  const spell: ForeignSpell = {
    level: Math.max(0, Math.min(9, numberOf(entity.level) ?? 0)),
    school: SCHOOLS[String(entity.school ?? "").toUpperCase()] ?? clean(entity.school).toLowerCase(),
    classes: [...new Set(classes)],
    casting_time: `${numberOf(time.number) ?? 1} ${TIME_UNITS[clean(time.unit)] ?? clean(time.unit)}${(numberOf(time.number) ?? 1) > 1 && ["minute", "hour", "round"].includes(clean(time.unit)) ? "s" : ""}${time.condition ? `, ${renderTags(time.condition)}` : ""}`,
    range: rangeOf(entity.range),
    components: [components.v ? "V" : "", components.s ? "S" : "", material ? "M" : ""].filter(Boolean).join(", "),
    ...(materialText ? { material: materialText } : {}),
    duration: duration.text,
    concentration: duration.concentration,
    ritual: record(entity.meta).ritual === true,
    desc: entriesProse(entity.entries, refs),
    higher_level: higher,
  };
  const cost = numberOf(record(material).cost);
  if (cost) spell.materialCostGp = Math.round(cost / 100);
  if (record(material).consume === true) spell.materialConsumed = true;
  if (!spell.desc) unread.push("It has no description.");
  if (!spell.range) unread.push("Its range could not be read.");
  if (!spell.duration) unread.push("Its duration could not be read.");
  return { spell, unread };
}

const RARITIES = ["common", "uncommon", "rare", "very rare", "legendary", "artifact"];
// Item type codes, before a "|source" (the 2024 files write "M|XPHB").
const WEAPON_TYPES = new Set(["M", "R"]);
const ARMOR_TYPES: Record<string, string> = { LA: "light", MA: "medium", HA: "heavy", S: "shield" };
const PROPERTY_WORDS: Record<string, string> = {
  A: "ammunition", AF: "ammunition", F: "finesse", H: "heavy", L: "light", LD: "loading", R: "reach", RLD: "reload", S: "special", T: "thrown", "2H": "two-handed", V: "versatile", BF: "burst fire",
};

const bonusOf = (value: unknown) => numberOf(value) ?? 0;

export function itemOf(entity: Json, refs: TagRefs): { item: ForeignItem; unread: string[] } {
  const unread: string[] = [];
  const typeCode = String(entity.type ?? "").split("|")[0].toUpperCase();
  const rarity = clean(entity.rarity).toLowerCase();
  const magic = RARITIES.includes(rarity) || rarity === "varies" || Boolean(entity.wondrous) || Boolean(entity.reqAttune) || Boolean(entity.bonusWeapon || entity.bonusAc || entity.bonusSavingThrow);
  const base = clean(String(entity.baseItem ?? "").split("|")[0]);
  const weapon = WEAPON_TYPES.has(typeCode) || Boolean(entity.weaponCategory) || Boolean(entity.dmg1);
  const armorCategory = ARMOR_TYPES[typeCode];
  const attune = entity.reqAttune;
  const valueCp = numberOf(entity.value);
  const item: ForeignItem = {
    itemKind: magic ? "magic_item" : weapon ? "weapon" : armorCategory ? "armor" : "gear",
    type: entity.wondrous ? "Wondrous item" : weapon ? "Weapon" : armorCategory ? "Armor" : "",
    base,
    rarity: rarity === "none" || rarity === "unknown" || rarity === "unknown (magic)" ? "" : rarity === "varies" ? "rarity varies" : rarity,
    requiresAttunement: Boolean(attune),
    attunedBy: typeof attune === "string" ? renderTags(attune) : "",
    cost: valueCp ? (valueCp % 100 === 0 ? `${valueCp / 100} gp` : valueCp % 10 === 0 ? `${valueCp / 10} sp` : `${valueCp} cp`) : "",
    weight: numberOf(entity.weight),
    bonus: bonusOf(entity.bonusWeapon),
    acBonus: bonusOf(entity.bonusAc),
    saveBonus: bonusOf(entity.bonusSavingThrow),
    resistances: list(entity.resist).map((type) => clean(type).toLowerCase()).filter(Boolean),
    desc: entriesProse(entity.entries, refs),
  };
  if (weapon && entity.dmg1) {
    const properties = list(entity.property).map((code) => PROPERTY_WORDS[String(typeof code === "string" ? code : record(code).uid ?? "").split("|")[0].toUpperCase()]).filter((word): word is string => Boolean(word));
    const [normal, long] = String(entity.range ?? "").split("/").map((part) => numberOf(part));
    item.weapon = {
      category: clean(entity.weaponCategory).toLowerCase() || "simple",
      kind: typeCode === "R" ? "ranged" : "melee",
      damage: `${clean(entity.dmg1)} ${DAMAGE_TYPE_CODES[String(entity.dmgType ?? "").toUpperCase()] ?? ""}`.trim(),
      properties,
      ...(normal ? { rangeFt: normal } : {}),
      ...(normal && long ? { longRangeFt: long } : {}),
    };
  }
  if (armorCategory) {
    const ac = numberOf(entity.ac);
    if (ac) {
      item.armor = {
        category: armorCategory,
        baseAc: ac,
        ...(armorCategory === "medium" ? { dexCap: 2 } : {}),
        ...(numberOf(entity.strength) ? { strengthRequirement: numberOf(entity.strength) ?? 0 } : {}),
        ...(entity.stealth ? { stealthDisadvantage: true } : {}),
      };
    } else unread.push("Its armor class was not given.");
  }
  if (!item.desc && item.itemKind === "magic_item") unread.push("It has no description.");
  return { item, unread };
}
