// The words a book prints for a homebrew spell, item or feat, read from the
// workshop's own fields: the line under its name, its labelled lines and its
// text. Shared by the exporters that write prose (Homebrewery, Improved
// Initiative, Foundry's descriptions) and by the printed card. Pure.

const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

const ORDINALS = ["", "1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th"];

export type SpellWords = {
  level: number;
  school: string;
  // "2nd-level evocation (ritual)", "Evocation cantrip"
  line: string;
  castingTime: string;
  range: string;
  components: string;
  duration: string;
  desc: string;
  higher: string;
  classes: string[];
  ritual: boolean;
  concentration: boolean;
};

const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

export function spellWords(data: Record<string, unknown>): SpellWords {
  const level = Math.max(0, Math.min(9, num(data.level) ?? 0));
  const school = str(data.school).toLowerCase() || "evocation";
  const ritual = data.ritual === true;
  const concentration = data.concentration === true;
  const base = level === 0 ? `${capital(school)} cantrip` : `${ORDINALS[level]}-level ${school}`;
  const material = str(data.material);
  const components = str(data.components) || "V, S";
  let duration = str(data.duration) || "Instantaneous";
  if (concentration && !/concentration/i.test(duration)) duration = `Concentration, up to ${duration.charAt(0).toLowerCase()}${duration.slice(1)}`;
  return {
    level,
    school,
    line: ritual ? `${base} (ritual)` : base,
    castingTime: str(data.casting_time) || "1 action",
    range: str(data.range) || "Self",
    components: material && /\bM\b/.test(components) && !components.includes("(") ? `${components} (${material})` : components,
    duration,
    desc: str(data.desc),
    higher: str(data.higher_level),
    classes: Array.isArray(data.classes) ? data.classes.map(str).filter(Boolean) : [],
    ritual,
    concentration,
  };
}

export type ItemWords = {
  // "Weapon (longsword), rare (requires attunement)"
  line: string;
  rarity: string;
  attunement: boolean;
  kind: "weapon" | "armor" | "gear" | "magic_item";
  // "1d8 slashing", a weapon's properties and its range, as a book's table
  // prints them.
  weapon: { damage: string; dice: string; type: string; category: string; ranged: boolean; properties: string[]; range?: { normal: number; long: number } } | null;
  armor: { category: string; ac: number; dexCap?: number; strength?: number; stealth: boolean } | null;
  bonus: number;
  acBonus: number;
  cost: string;
  weight: number | null;
  desc: string;
};

function weaponOf(raw: unknown): ItemWords["weapon"] {
  if (!raw || typeof raw !== "object") return null;
  const weapon = raw as Record<string, unknown>;
  const damage = str(weapon.damage);
  const match = /^(\d+d\d+(?:\s*[+-]\s*\d+)?|\d+)\s*(.*)$/i.exec(damage);
  const normal = num(weapon.rangeFt);
  return {
    damage,
    dice: match ? match[1].replace(/\s+/g, "") : "",
    type: match ? match[2].trim().toLowerCase() : "",
    category: str(weapon.category) || "simple",
    ranged: weapon.kind === "ranged",
    properties: Array.isArray(weapon.properties) ? weapon.properties.map(str).filter(Boolean) : [],
    ...(normal ? { range: { normal, long: num(weapon.longRangeFt) ?? normal * 4 } } : {}),
  };
}

function armorOf(raw: unknown): ItemWords["armor"] {
  if (!raw || typeof raw !== "object") return null;
  const armor = raw as Record<string, unknown>;
  const ac = num(armor.baseAc);
  if (ac === null) return null;
  return {
    category: str(armor.category) || "light",
    ac,
    ...(num(armor.dexCap) !== null ? { dexCap: num(armor.dexCap)! } : {}),
    ...(num(armor.strengthRequirement) ? { strength: num(armor.strengthRequirement)! } : {}),
    stealth: armor.stealthDisadvantage === true,
  };
}

export function itemWords(data: Record<string, unknown>): ItemWords {
  const kindRaw = str(data.itemKind);
  const kind = (["weapon", "armor", "gear", "magic_item"].includes(kindRaw) ? kindRaw : "gear") as ItemWords["kind"];
  const weapon = weaponOf(data.weapon);
  const armor = armorOf(data.armor);
  const rarity = str(data.rarity).toLowerCase();
  const attunement = data.requiresAttunement === true || data.requires_attunement === true;
  const bonus = num((data.weaponRiders as { bonus?: unknown } | undefined)?.bonus) ?? 0;
  const acBonus = num((data.armorRiders as { bonus?: unknown } | undefined)?.bonus) ?? 0;
  const base = weapon
    ? `Weapon${str((data.weapon as Record<string, unknown>).base) ? ` (${str((data.weapon as Record<string, unknown>).base).toLowerCase()})` : ""}`
    : armor
      ? armor.category === "shield"
        ? "Armor (shield)"
        : `Armor (${armor.category})`
      : kind === "magic_item"
        ? "Wondrous item"
        : "Adventuring gear";
  const tail = [rarity, attunement ? "(requires attunement)" : ""].filter(Boolean).join(" ");
  return {
    line: tail ? `${base}, ${tail}` : base,
    rarity,
    attunement,
    kind,
    weapon,
    armor,
    bonus,
    acBonus,
    cost: str(data.cost),
    weight: num(data.weight),
    desc: str(data.desc),
  };
}

// Labelled lines a book prints under an item's name: its damage, its armour
// class, its cost and weight.
export function itemLines(words: ItemWords): Array<{ label: string; text: string }> {
  const lines: Array<{ label: string; text: string }> = [];
  if (words.weapon) {
    const bonus = words.bonus ? ` + ${words.bonus}` : "";
    lines.push({ label: "Damage", text: `${words.weapon.dice}${bonus} ${words.weapon.type}`.trim() });
    const properties = [...words.weapon.properties, ...(words.weapon.range ? [`range ${words.weapon.range.normal}/${words.weapon.range.long}`] : [])];
    if (properties.length) lines.push({ label: "Properties", text: properties.join(", ") });
    if (words.bonus) lines.push({ label: "Bonus", text: `+${words.bonus} to attack and damage rolls` });
  }
  if (words.armor) {
    const dex = words.armor.category === "shield" ? "" : words.armor.dexCap === 0 ? "" : words.armor.dexCap ? ` + Dex modifier (max ${words.armor.dexCap})` : " + Dex modifier";
    lines.push({ label: "Armor Class", text: `${words.armor.category === "shield" ? "+" : ""}${words.armor.ac + words.acBonus}${dex}` });
    if (words.armor.strength) lines.push({ label: "Strength", text: `Str ${words.armor.strength}` });
    if (words.armor.stealth) lines.push({ label: "Stealth", text: "Disadvantage" });
  }
  if (words.cost) lines.push({ label: "Cost", text: words.cost });
  if (words.weight) lines.push({ label: "Weight", text: `${words.weight} lb.` });
  return lines;
}

export type FeatWords = { prerequisite: string; desc: string; uses: string };

const RECHARGE_WORDS: Record<string, string> = { short: "short or long rest", long: "long rest" };

export function featWords(data: Record<string, unknown>): FeatWords {
  const uses = data.uses && typeof data.uses === "object" ? (data.uses as Record<string, unknown>) : null;
  const count = num(uses?.count);
  return {
    prerequisite: str(data.prerequisite),
    desc: str(data.desc),
    uses: count ? `${count === 1 ? "Once" : count === 2 ? "Twice" : `${count} times`}, regained on a ${RECHARGE_WORDS[str(uses?.recharge)] ?? "long rest"}.` : "",
  };
}

// Text split into paragraphs, blank lines between, as every format writes them.
export function paragraphs(text: string): string[] {
  return text
    .split(/\n\s*\n|\r\n\s*\r\n/)
    .map((part) => part.replace(/\s*\n\s*/g, " ").trim())
    .filter(Boolean);
}

// The ordinal a book prints for a spell level.
export function levelOrdinal(level: number): string {
  return ORDINALS[level] ?? `${level}th`;
}
