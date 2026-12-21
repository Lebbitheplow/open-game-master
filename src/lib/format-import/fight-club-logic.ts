import type { PrintedEntry } from "../pdf-import/statblock-text-logic.ts";
import {
  applySaves,
  applySkills,
  blankMonster,
  crNumber,
  DAMAGE_TYPE_CODES,
  FILE_LIMITS,
  FileRefusal,
  monsterGaps,
  nameKey,
  nextTask,
  numberOf,
  readSpeed,
  SIZE_WORDS,
  type FileRead,
  type ForeignEntry,
  type ForeignItem,
  type ForeignSpell,
  type Pause,
} from "./format-logic.ts";
import { childText, childrenNamed, findAll, parseXml, XmlRefusal, type XmlNode } from "./xml-logic.ts";
import { backgroundOf, bareName, classOf, featOf, fightClub2024, raceOf, speciesName, type ClassChoice } from "./fight-club-options-logic.ts";
import { IMPORT_POOL_LIMITS, POOL_REF, poolSafe } from "./fivetools-pools-logic.ts";

// A Fight Club 5e (and Game Master 5e) XML compendium: <compendium> holding
// flat <monster>, <spell> and <item> elements. A creature's traits and
// actions are <name> plus one <text> per paragraph, and an action may carry
// <attack> lines ("Scimitar|4|1d6+2": name, attack bonus, damage), which
// say the numbers when its words do not. Its <class>, <race>, <background>
// and <feat> elements are read by fight-club-options-logic.ts, a class's
// subclasses as subclasses of their own. Pure.

const SCHOOLS: Record<string, string> = { A: "abjuration", C: "conjuration", D: "divination", EN: "enchantment", EV: "evocation", I: "illusion", N: "necromancy", T: "transmutation" };

const textOf = (node: XmlNode) => childrenNamed(node, "text").map((text) => text.text.trim()).filter(Boolean).join("\n");

// "2d6+3" -> 10, as a book prints the average beside the dice.
function averageOf(dice: string): number | null {
  const match = /^(\d+)d(\d+)([+-]\d+)?$/i.exec(dice);
  return match ? Math.floor((Number(match[1]) * (Number(match[2]) + 1)) / 2) + Number(match[3] ?? 0) : null;
}

// "Scimitar|4|1d6+2" as the words a block prints, for an action whose own
// text gives no attack roll.
function attackWords(node: XmlNode, desc: string): string {
  if (/to hit/i.test(desc)) return desc;
  const lines = childrenNamed(node, "attack")
    .map((attack) => attack.text.trim().split("|"))
    .filter((parts) => parts.length >= 3 && (parts[1] || parts[2]));
  if (!lines.length) return desc;
  const type = /\b(acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)\b/i.exec(desc)?.[1]?.toLowerCase() ?? "";
  const reach = /\b(ranged|range \d+)/i.test(desc) ? "Ranged" : "Melee";
  const rolls = lines.map(([, bonus, damage]) => {
    const dice = damage.replace(/\s+/g, "");
    const hit = bonus ? `${reach} Weapon Attack: ${/^[+-]/.test(bonus) ? bonus : `+${bonus}`} to hit, ${reach === "Melee" ? "reach 5 ft." : "range 30 ft."}, one target.` : "";
    const average = averageOf(dice);
    return [hit, dice ? `Hit: ${average !== null ? `${average} ` : ""}(${dice})${type ? ` ${type}` : ""} damage.` : ""].filter(Boolean).join(" ");
  });
  return [desc, ...rolls].filter(Boolean).join(" ");
}

const blocks = (node: XmlNode, name: string): PrintedEntry[] =>
  childrenNamed(node, name)
    .map((child) => ({ name: childText(child, "name"), desc: attackWords(child, textOf(child)) }))
    .filter((entry) => entry.name || entry.desc);

function monsterEntry(node: XmlNode, index: number): ForeignEntry {
  const unread: string[] = [];
  const monster = blankMonster(childText(node, "name"));
  const size = childText(node, "size").toUpperCase();
  monster.size = SIZE_WORDS[size[0] ?? "M"] ?? "Medium";
  // "humanoid (goblinoid), monster manual": the book after the comma is a
  // source, not part of the type.
  const type = /^([^,(]+?)\s*(?:\(([^)]*)\))?(?:,.*)?$/.exec(childText(node, "type"));
  monster.type = (type?.[1] ?? "").trim().toLowerCase();
  monster.subtype = (type?.[2] ?? "").trim();
  monster.alignment = childText(node, "alignment");
  const ac = /^(\d+)\s*(?:\((.*)\))?/.exec(childText(node, "ac"));
  monster.armor_class = ac ? Number(ac[1]) : 0;
  monster.armor_desc = ac?.[2] ?? "";
  const hp = /^(\d+)\s*(?:\((.*)\))?/.exec(childText(node, "hp"));
  monster.hit_points = hp ? Number(hp[1]) : 0;
  monster.hit_dice = hp?.[2] ?? "";
  monster.speed = readSpeed(childText(node, "speed"));
  for (const [short, long] of [["str", "strength"], ["dex", "dexterity"], ["con", "constitution"], ["int", "intelligence"], ["wis", "wisdom"], ["cha", "charisma"]] as const) {
    const score = numberOf(childText(node, short));
    if (score !== null) monster[long] = score;
  }
  const saves = applySaves(monster, childText(node, "save"));
  const skills = applySkills(monster, childText(node, "skill"));
  if (saves.length) unread.push(`These saves could not be read: ${saves.join(", ")}.`);
  if (skills.length) unread.push(`These skills could not be read: ${skills.join(", ")}.`);
  monster.damage_vulnerabilities = childText(node, "vulnerable");
  monster.damage_resistances = childText(node, "resist");
  monster.damage_immunities = childText(node, "immune");
  monster.condition_immunities = childText(node, "conditionimmune");
  const passive = childText(node, "passive");
  monster.senses = [childText(node, "senses"), passive && !/passive/i.test(childText(node, "senses")) ? `passive Perception ${passive}` : ""].filter(Boolean).join(", ");
  monster.languages = childText(node, "languages");
  monster.challenge_rating = childText(node, "cr");
  monster.cr = crNumber(monster.challenge_rating);
  monster.special_abilities = blocks(node, "trait");
  // The spells it casts, when its traits do not list them.
  const spells = childText(node, "spells");
  if (spells && !monster.special_abilities.some((entry) => /spellcasting/i.test(entry.name))) {
    const slots = childText(node, "slots");
    monster.special_abilities.push({ name: "Spellcasting", desc: [`Spells: ${spells}.`, slots ? `Slots by level: ${slots}.` : ""].filter(Boolean).join(" ") });
  }
  monster.actions = blocks(node, "action");
  monster.bonus_actions = blocks(node, "bonus");
  monster.reactions = blocks(node, "reaction");
  monster.legendary_actions = blocks(node, "legendary");
  monster.desc = childText(node, "description").slice(0, 8_000);
  return { id: `monster:${index}`, kind: "monster", name: monster.name.slice(0, 120), credit: "", edition: "2014", unread: [...unread, ...monsterGaps(monster)], notes: [], monster };
}

function spellEntry(node: XmlNode, index: number): ForeignEntry {
  const components = childText(node, "components");
  const material = /\bM\s*\(([^)]*)\)/.exec(components)?.[1] ?? "";
  const duration = childText(node, "duration");
  const text = textOf(node);
  const higher = /At Higher Levels[.:]?\s*([\s\S]*)$/i.exec(text);
  const spell: ForeignSpell = {
    level: Math.max(0, Math.min(9, numberOf(childText(node, "level")) ?? 0)),
    school: SCHOOLS[childText(node, "school").toUpperCase()] ?? childText(node, "school").toLowerCase(),
    classes: childText(node, "classes").split(",").map((klass) => klass.replace(/\(.*\)/, "").trim().toLowerCase()).filter(Boolean),
    casting_time: childText(node, "time"),
    range: childText(node, "range"),
    components: components.replace(/\s*\([^)]*\)/, ""),
    ...(material ? { material } : {}),
    duration,
    concentration: /concentration/i.test(duration),
    ritual: /^yes$/i.test(childText(node, "ritual")),
    desc: (higher ? text.slice(0, higher.index) : text).trim(),
    higher_level: higher?.[1]?.trim() ?? "",
  };
  return { id: `spell:${index}`, kind: "spell", name: childText(node, "name").slice(0, 120), credit: "", edition: "2014", unread: spell.desc ? [] : ["It has no description."], notes: [], spell };
}

const ITEM_TYPES: Record<string, ForeignItem["itemKind"]> = { M: "weapon", R: "weapon", LA: "armor", MA: "armor", HA: "armor", S: "armor" };
const ARMOR_CATEGORY: Record<string, string> = { LA: "light", MA: "medium", HA: "heavy", S: "shield" };
const PROPERTIES: Record<string, string> = { A: "ammunition", F: "finesse", H: "heavy", L: "light", LD: "loading", R: "reach", S: "special", T: "thrown", "2H": "two-handed", V: "versatile" };

function itemEntry(node: XmlNode, index: number): ForeignEntry {
  const unread: string[] = [];
  const type = childText(node, "type").toUpperCase();
  const detail = childText(node, "detail").toLowerCase();
  const magic = childText(node, "magic") === "1" || /\b(common|uncommon|rare|very rare|legendary|artifact)\b/.test(detail);
  const rarity = /\b(very rare|uncommon|common|rare|legendary|artifact)\b/.exec(detail)?.[1] ?? "";
  const modifiers = childrenNamed(node, "modifier").map((modifier) => modifier.text.trim().toLowerCase());
  const bonus = (pattern: RegExp) => numberOf(modifiers.find((line) => pattern.test(line))?.replace(pattern, "") ?? "") ?? 0;
  const value = numberOf(childText(node, "value"));
  const item: ForeignItem = {
    itemKind: magic ? "magic_item" : (ITEM_TYPES[type] ?? "gear"),
    type: type === "W" ? "Wondrous item" : "",
    base: "",
    rarity,
    requiresAttunement: /attunement/.test(detail),
    attunedBy: /attunement by ([^)]*)/.exec(detail)?.[1] ?? "",
    cost: value ? `${value} gp` : "",
    weight: numberOf(childText(node, "weight")),
    bonus: bonus(/^weapon (attack|damage) /),
    acBonus: bonus(/^ac /),
    saveBonus: bonus(/^saving throw /),
    resistances: [],
    desc: textOf(node),
  };
  const damage = childText(node, "dmg1");
  if (ITEM_TYPES[type] === "weapon" && damage) {
    const [normal, long] = childText(node, "range").split("/").map((part) => numberOf(part));
    item.weapon = {
      category: /martial/i.test(childText(node, "property") + detail) ? "martial" : "simple",
      kind: type === "R" ? "ranged" : "melee",
      damage: `${damage} ${DAMAGE_TYPE_CODES[childText(node, "dmgtype").toUpperCase()] ?? ""}`.trim(),
      properties: childText(node, "property").split(",").map((code) => PROPERTIES[code.trim().toUpperCase()]).filter((word): word is string => Boolean(word)),
      ...(normal ? { rangeFt: normal } : {}),
      ...(normal && long ? { longRangeFt: long } : {}),
    };
  }
  const ac = numberOf(childText(node, "ac"));
  if (ARMOR_CATEGORY[type]) {
    if (ac) item.armor = { category: ARMOR_CATEGORY[type], baseAc: ac, ...(type === "MA" ? { dexCap: 2 } : {}), ...(/^yes$/i.test(childText(node, "stealth")) ? { stealthDisadvantage: true } : {}) };
    else unread.push("Its armor class was not given.");
  }
  if (modifiers.some((line) => !/^(weapon (attack|damage)|ac|saving throw) /.test(line))) unread.push("Some of its modifiers are told in its text only.");
  return { id: `item:${index}`, kind: "item", name: childText(node, "name").slice(0, 120), credit: "", edition: "2014", unread, notes: [], item };
}

// A class's picks ("Fighting Style: Archery") as option pools it teaches,
// one pick at the level the file offers it; past the grants a class holds,
// the options are told in the words of the feature that offers them.
function choicePools(
  choices: ClassChoice[],
  className: string,
  index: number,
  base: Pick<ForeignEntry, "credit" | "edition">,
  data: Record<string, unknown>,
  unread: string[],
  notes: string[],
  add: (entry: ForeignEntry) => void,
  taken: Set<string>,
): Array<{ pool: string; gains: Record<string, number> }> {
  const grants: Array<{ pool: string; gains: Record<string, number> }> = [];
  for (const [place, choice] of choices.entries()) {
    const options = choice.options
      .map((option) => ({ name: poolSafe(option.name, IMPORT_POOL_LIMITS.name), d: option.desc.slice(0, IMPORT_POOL_LIMITS.text) }))
      .filter((option, at, all) => option.name && all.findIndex((other) => nameKey(other.name) === nameKey(option.name)) === at)
      .slice(0, IMPORT_POOL_LIMITS.options);
    if (grants.length >= IMPORT_POOL_LIMITS.grants || !options.length) {
      const levels = (data.levels ?? {}) as Record<string, Array<{ n: string; d: string }>>;
      const row = (levels[String(choice.level)] ??= []).find((feature) => nameKey(feature.n) === nameKey(choice.title));
      const words = choice.options.map((option) => `${option.name}: ${option.desc}`.trim()).join("\n");
      if (row) row.d = [row.d, `Options:\n${words}`].filter(Boolean).join("\n\n").slice(0, 1_500);
      unread.push(`It offers more than ${IMPORT_POOL_LIMITS.grants} lists of options; the ${choice.title} options are told in that feature's words.`);
      continue;
    }
    let name = poolSafe(choice.title, 80);
    if (taken.has(nameKey(name))) name = poolSafe(`${className} ${choice.title}`, 80);
    taken.add(nameKey(name));
    if (choice.options.length > options.length) unread.push(`Its ${choice.title} list holds ${choice.options.length} options; a pool holds ${IMPORT_POOL_LIMITS.options}, so the rest were left out.`);
    add({
      id: `option_pool:${index}.${place}`,
      kind: "option_pool",
      name,
      credit: base.credit,
      edition: base.edition,
      unread: [],
      notes: [`Taught by ${className} (level ${choice.level}). Keep it ticked beside it: a class teaches a pool that comes in with it.`],
      data: { desc: "", noun: poolSafe(choice.title, IMPORT_POOL_LIMITS.noun) || "Option", options },
    });
    grants.push({ pool: `${POOL_REF}${name}`, gains: { [String(choice.level)]: 1 } });
    notes.push(`Its ${choice.title} options come in as the option pool ${name}, one pick at level ${choice.level}.`);
  }
  return grants;
}

export async function readFightClub(fileName: string, text: string, pause: Pause = nextTask): Promise<FileRead> {
  let root: XmlNode;
  try {
    root = parseXml(text.replace(/^\uFEFF/, ""));
  } catch (error) {
    throw new FileRefusal(error instanceof XmlRefusal ? `That XML could not be read: ${error.message}` : "That XML could not be read.");
  }
  await pause();
  const found = [
    ...findAll(root, "monster").map((node) => ["monster", node] as const),
    ...findAll(root, "spell").map((node) => ["spell", node] as const),
    ...findAll(root, "item").map((node) => ["item", node] as const),
    ...findAll(root, "feat").map((node) => ["feat", node] as const),
    ...findAll(root, "background").map((node) => ["background", node] as const),
    ...findAll(root, "race").map((node) => ["race", node] as const),
    ...findAll(root, "class").map((node) => ["class", node] as const),
  ];
  if (!found.length) throw new FileRefusal("Nothing the workshop imports was found in that file: a Fight Club 5e compendium holds <monster>, <spell>, <item>, <feat>, <background>, <race> and <class> elements.");
  // The spells of the file that name a class, which make that class's own list.
  const spellsOf = new Map<string, string[]>();
  for (const node of findAll(root, "spell")) {
    for (const klass of childText(node, "classes").split(",")) {
      const key = klass.replace(/\(.*\)/, "").trim().toLowerCase();
      if (key) spellsOf.set(key, [...(spellsOf.get(key) ?? []), childText(node, "name")]);
    }
  }
  const notes: string[] = [];
  const entries: ForeignEntry[] = [];
  const seen = new Set<string>();
  let worked = 0;
  const poolNames = new Set<string>();
  const add = (entry: ForeignEntry) => {
    const key = `${entry.kind}:${nameKey(entry.name)}`;
    if (!entry.name || seen.has(key)) return;
    seen.add(key);
    if (entry.edition === "2024") entry.notes.unshift("Written for the 2024 rules: read as SRD 5.1, and matched to SRD 5.1 where it can be. Check its numbers.");
    entries.push(entry);
  };
  for (const [index, [kind, node]] of found.entries()) {
    if (entries.length >= FILE_LIMITS.entries) {
      notes.push(`Only the first ${FILE_LIMITS.entries} entries were read; split the file to import the rest.`);
      break;
    }
    const edition = fightClub2024(node) ? "2024" : "2014";
    const name = bareName(childText(node, "name")).slice(0, 120);
    const base = { id: `${kind}:${index}`, name, credit: "", edition, unread: [] as string[], notes: [] as string[] } as const;
    switch (kind) {
      case "monster":
      case "spell":
      case "item": {
        const entry = kind === "monster" ? monsterEntry(node, index) : kind === "spell" ? spellEntry(node, index) : itemEntry(node, index);
        add({ ...entry, name, edition });
        break;
      }
      case "feat": {
        const read = featOf(node);
        add({ ...base, kind: "feat", data: read.data, unread: read.unread });
        break;
      }
      case "background": {
        const read = backgroundOf(node, edition);
        add({ ...base, kind: "background", data: read.data, unread: read.unread });
        break;
      }
      case "race": {
        const full = speciesName(name);
        const read = raceOf(node, full);
        add({ ...base, kind: "race", name: full.slice(0, 80), data: read.data, unread: read.unread });
        break;
      }
      case "class": {
        const read = classOf(node, name, spellsOf.get(name.toLowerCase()) ?? []);
        const grants = choicePools(read.choices, name, index, base, read.data, read.unread, read.notes, add, poolNames);
        add({ ...base, kind: "class", data: { ...read.data, ...(grants.length ? { pools: grants } : {}) }, unread: read.unread, notes: read.notes });
        for (const [place, subclass] of read.subclasses.entries()) {
          add({ ...base, id: `archetype:${index}.${place}`, kind: "archetype", name: subclass.name.slice(0, 120), data: subclass.data, unread: subclass.unread });
        }
        break;
      }
    }
    worked += 1;
    if (worked % FILE_LIMITS.chunk === 0) await pause();
  }
  return { format: "fight-club", title: fileName.replace(/\.[^.]+$/, "").slice(0, 70) || "Compendium", credits: [], entries, notes };
}
