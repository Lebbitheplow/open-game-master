import { iconSlug, iconPath, isPainted, itemArtSlug, type IconRef } from "@/lib/icon-files";
import inventoryArt from "./inventory-art.json";
import { textKey } from "@/lib/language/text-logic";
import itemScales from "./inventory-genre-scales.json";
import { isWorkshopRow, magicItemBonus, rowName, withoutBonus } from "@/lib/srd/item-row";
import { matchWeapon, weaponNamed } from "@/lib/srd/weapons";
import { matchArmor, armorNamed } from "@/lib/srd/armor";
import { matchMagicItem, type MagicItemDef, type MagicItemEffect } from "@/lib/srd/magic-items";
import { compositeGearNamed, gearDefOfRow, type GearDef, type WeaponRiders } from "@/lib/srd/magic-gear";
import { matchGear } from "@/lib/srd/adventuring-gear";
import { itemCategory, itemCategoryIcon, type CategoryItem } from "@/lib/srd/item-category-logic";

const PAINTINGS = new Set(Object.keys(inventoryArt));
const MAGIC_FORMS: Record<string, string> = {
  amulet: "amulet", periapt: "amulet", medallion: "amulet", necklace: "necklace", brooch: "brooch",
  boots: "boots", slippers: "boots", gloves: "gloves", gauntlets: "gauntlets", bracers: "bracers",
  belt: "belt", robe: "robe", hat: "hat", helm: "helm", helmet: "helm", circlet: "circlet",
  headband: "headband", goggles: "goggles", eyes: "goggles", cloak: "cloak", mantle: "cloak", cape: "cloak",
  ring: "ring", wand: "wand", staff: "staff", rod: "rod", orb: "orb", gem: "gem", pearl: "pearl",
  stone: "stone", book: "book", tome: "book", manual: "book", bag: "bag", haversack: "bag",
  figurine: "figurine", horn: "horn", pipes: "pipes", deck: "deck", broom: "broom", carpet: "carpet",
  lantern: "lantern", bottle: "bottle", decanter: "bottle", candle: "candle", shackles: "shackles", feather: "feather",
  fan: "fan", mirror: "mirror", bowl: "bowl", censer: "censer", brazier: "brazier", cube: "cube", horseshoes: "horseshoes",
  quiver: "quiver", lute: "lute", drum: "drum",
  boot: "boots", slipper: "boots", glove: "gloves", gauntlet: "gauntlets", bracer: "bracers",
  pendant: "amulet", girdle: "belt", cap: "hat", codex: "book", purse: "bag",
};
const MAGIC_NAMES: Record<string, string> = {
  "crystal-ball": "orb", "dimensional-shackles": "shackles", "efreeti-bottle": "bottle",
  "eversmoking-bottle": "bottle", "wind-fan": "fan", "ioun-stone": "stone", "sending-stones": "stone",
  "handy-haversack": "bag", "instant-fortress": "cube", "scarab-of-protection": "brooch",
  "efficient-quiver": "quiver", "dust-of-disappearance": "dust",
  "dust-of-dryness": "dust", "dust-of-sneezing-and-choking": "dust",
  "cubic-gate": "cube", "feather-token": "feather",
};
const GEAR_NAMES: Record<string, string> = {
  "acid-vial": "gear-acid", "alchemists-fire-flask": "gear-alchemists-fire",
  "holy-water-flask": "gear-holy-water", "oil-flask": "gear-oil", "antitoxin-vial": "gear-antitoxin",
  "lantern-hooded": "gear-hooded-lantern", "lantern-bullseye": "magic-lantern",
  "rope-hempen-50-feet": "gear-rope", "rope-silk-50-feet": "gear-rope",
  "ball-bearings-bag-of-1000": "gear-ball-bearings", "caltrops-bag-of-20": "gear-caltrops",
  "mirror-steel": "magic-mirror", manacles: "magic-shackles", pouch: "magic-bag", candle: "magic-candle",
  "arcane-focus-wand": "magic-wand", "arcane-focus-rod": "magic-rod", "arcane-focus-staff": "magic-staff",
  "arcane-focus-orb": "magic-orb", "arcane-focus-crystal": "magic-gem",
  quiver: "gear-quiver", lute: "gear-lute", drum: "gear-drum",
  "arcane-focus": "magic-gem", "wooden-staff-druidic-focus": "magic-staff",
  "yew-wand-druidic-focus": "magic-wand", spellbook: "magic-book", robes: "magic-robe",
  vestments: "magic-robe", "playing-card-set": "magic-deck", sack: "magic-bag",
  "little-bag-of-sand": "magic-bag", "ink-1-ounce-bottle": "magic-bottle",
  "rations-1-day": "gear-rations",
};

// Match a physical form at the start of a name, never a word hidden inside
// another one: a Signet Ring is not a Net and a Ring Mail is armor first.
function magicPainting(name: string, known = false): string | null {
  const key = iconSlug(name);
  const special = Object.entries(MAGIC_NAMES).find(([prefix]) => key === prefix || key.startsWith(`${prefix}-`))?.[1];
  // The first word is the form only while it is the thing itself: alone, or
  // before "of", a comma or a bracket (Ring of Keys, Bottle, glass, Gem (50
  // gp)). Before another word it only describes that word: a Boot Knife is a
  // knife, a Stone Tablet no ioun stone and a Stone Staff a staff.
  const head = /^\s*[^\s,(]+(?:\s*$|\s*[,(]|\s+(?:of|de|du|des)\s|\s+d['’])/i.test(name);
  // Published names also put the form last (Aurochs Bracers, Alliance
  // Rings). Only a resolved catalog row gets this extra interpretation.
  const last = key.split("-").at(-1)!;
  const suffix = known ? MAGIC_FORMS[last] ?? MAGIC_FORMS[last.replace(/s$/, "")] : undefined;
  const form = special ?? (head ? MAGIC_FORMS[key.split("-")[0]] : undefined) ?? suffix;
  return form ? GEAR_NAMES[form] ?? `magic-${form}` : null;
}

// The looks a growing item's stage may take (src/lib/homebrew/item-growth.ts):
// every painted wondrous form, by its painting's key.
export const MAGIC_LOOKS: readonly string[] = [...PAINTINGS].filter((key) => key.startsWith("magic-")).sort();

type ArtItem = CategoryItem & { enhanced?: { weaponRiders?: WeaponRiders; effects?: MagicItemEffect[] } };

// Stock keeps the same canonical row through a rename and a purchase.
export function stockItemIcon(line: { itemName: string; srdName?: string }): IconRef {
  return inventoryItemIcon({ name: line.itemName, srdName: line.srdName });
}

const GLOWS = new Map(Object.entries({
  cold: "#65e5ff", fire: "#ff742d", lightning: "#929bff", acid: "#bef34a",
  poison: "#64ec86", radiant: "#ffdb66", necrotic: "#be80ff", thunder: "#acacff",
  psychic: "#ff83d2", force: "#d2a2ff", vicious: "#ff5360",
}));
const SIGNATURES = new Map([
  ["Dagger of Venom", "poison"], ["Vicious Weapon", "vicious"],
  ["Hammer of Thunderbolts", "lightning"],
]);

// A family slug can accompany a concrete weapon or suit. Look for an
// exact base, never a word buried in a nickname. A fixed artifact wins.
function selectedBase(item: ArtItem, def: GearDef | null): GearDef["base"] {
  if (!def?.base || isWorkshopRow(item)) return;
  const name = rowName(item);
  if (!def.base.any && !def.base.of) {
    return compositeGearNamed(name)?.def.name === def.name ? def.base : undefined;
  }
  const kind = def.base.kind;
  for (const candidate of item.srdName ? [name, withoutBonus(item.name)] : [name]) {
    const composite = compositeGearNamed(candidate)?.def;
    if (composite?.name === def.name) return composite.base;
    const base = kind === "weapon" ? weaponNamed(candidate) : armorNamed(candidate);
    if (base) return { kind, name: base.name };
  }
}

// Display aliases never grant mechanics. Match whole names only, and
// preserve the authored base when a shop lists the item under a nickname.
function visualAlias(item: ArtItem) {
  if (isWorkshopRow(item)) return;
  const name = withoutBonus(item.name).replace(/^(?:mithr[ai]l|adamantine)\s+/i, "");
  const ice = /^ice\s?brand(?:\s+\(([^()]+)\)|\s+(.+))?$/i.exec(name);
  if (ice) {
    const base = ice[1] ?? ice[2];
    if (!base || weaponNamed(base) || armorNamed(base)) return { base: base ?? "Frost Brand", hue: "cold" };
  }
  const shield = /^((?:wooden )?shield) of (\S+) resistance$/i.exec(name);
  if (shield) {
    const hue = textKey(shield[2]);
    if (GLOWS.has(hue)) return { base: shield[1], hue };
  }
}

// A metal changes the surface, independently of any magic. Keep the
// published armor definitions intact. Resolve a metal prefix on other
// known bases for display only, including the alternate spelling mithril.
function surfaceOf(row: ArtItem): { item: ArtItem; material?: IconRef["material"] } {
  const tagged = row.tags?.includes("adamantine") || row.gear?.tags?.includes("adamantine") ? "adamantine" : undefined;
  if (isWorkshopRow(row)) return { item: row, material: tagged };
  const prefix = /^(mithr[ai]l|adamantine)\s+(.+)$/i;
  const match = prefix.exec(withoutBonus(rowName(row)));
  const visible = match ?? prefix.exec(withoutBonus(row.name));
  if (!visible) return { item: row, material: tagged };
  const material = tagged ?? (/^mith/i.test(visible[1]) ? "mithral" : "adamantine");
  if (!match) return { item: row, material };
  if (gearDefOfRow(row)?.base) return { item: row, material };
  const base = visualAlias(row)?.base ?? match[2];
  const armor = material === "mithral" ? "Mithral Armor" : "Adamantine Armor";
  const plain = { ...row, srdName: /^armou?r$/i.test(base) ? armor : base };
  if (weaponNamed(base) || armorNamed(base) || gearDefOfRow(plain)?.base) return { item: plain, material };
  return { item: row, material: tagged };
}

export function inventoryItemIcon(row: ArtItem): IconRef {
  // Neither a canonical name nor a hidden homebrew block may identify loot.
  if (row.identified === false) return itemCategoryIcon("gear");
  const surface = surfaceOf(row);
  const alias = visualAlias(surface.item);
  const item = alias && !surface.item.srdName && !row.slug ? { ...row, srdName: alias.base } : surface.item;
  const category = itemCategory(item);
  const magic = matchMagicItem(item);
  const def = gearDefOfRow(item);
  const name = withoutBonus(rowName(item));
  const base = selectedBase(item, def);
  // A list of tiers is a catalogue illustration, never a +1.
  const named = withoutBonus(item.name) !== item.name.trim() ? magicItemBonus(item.name) : 0;
  if (named && /^(weapon|armor)$/i.test(name) && !item.gear && !base && (!def?.base || def.base.any)) {
    const key = /^armor$/i.test(name) ? "item-armor" : "cue-sword-clash";
    return { kind: "glyph", key, enchantment: { bonus: named, glow: "#ffffff" } };
  }
  const painting = paintingFor(item, category, magic, base ?? def?.base, Boolean(base));
  if (category !== "melee" && category !== "ranged" && category !== "armor" && !def?.base) return painting;
  const metal = def?.name === "Mithral Armor" ? "mithral" : def?.name === "Adamantine Armor" ? "adamantine" : undefined;
  const material = surface.material ?? metal;
  const icon = material ? { ...painting, material } : painting;

  const weapon = def?.weapon ?? item.enhanced?.weaponRiders;
  const bonus = Math.max(named, weapon?.bonus ?? 0, def?.armor?.bonus ?? 0);
  // Offensive damage takes precedence over resistance (Frost Brand resists
  // fire). A conditional attack/AC bonus never becomes a permanent badge.
  const ownMagic = item.gear?.magic as { effects?: MagicItemEffect[] } | undefined;
  const effects = [...(ownMagic?.effects ?? magic?.effects ?? []), ...(item.enhanced?.effects ?? [])];
  const resistance = effects.find((e) => e.kind === "resistance" && e.types.length === 1);
  const hue = [
    weapon?.damageType, ...(weapon?.extra ?? []).map((die) => die.type),
    alias?.hue, resistance?.kind === "resistance" ? resistance.types[0] : undefined,
    def && !isWorkshopRow(item) ? SIGNATURES.get(def.name) : undefined,
  ].find((type) => type && GLOWS.has(type));
  if (!bonus && !hue && (!base || metal)) return icon;
  const glow = (hue && GLOWS.get(hue)) || "#ffffff";
  return { ...icon, enchantment: { glow, ...(hue ? { element: hue } : {}), ...(bonus ? { bonus } : {}) } };
}

function paintingFor(
  item: ArtItem, category: ReturnType<typeof itemCategory>, magic: MagicItemDef | null,
  base: GearDef["base"], composite: boolean,
): IconRef {
  const family = `item-${category === "armor" ? "armor" : category === "melee" || category === "ranged" ? "weapon" : category === "magic" ? "magic_item" : "gear"}`;
  const painting = (key: string | null): IconRef | null => key && PAINTINGS.has(key) ? { kind: "inventory", key, family } : null;
  // A grown item's new form shows the look its author picked for it.
  const looks = painting(typeof item.gear?.looks === "string" ? item.gear.looks : null);
  if (looks) return looks;
  const name = withoutBonus(rowName(item));
  // A chosen base overrides a family's representative painting. Fixed
  // artifacts and catalogue entries still use their dedicated artwork.
  if (!composite && !isWorkshopRow(item) && !item.gear?.weapon && !item.gear?.armor) {
    const named = itemArtSlug(magic?.name ?? rowName(item));
    if (Object.hasOwn(itemScales.named, named)) return { kind: "item", key: named, family };
  }
  // Magic staves may also be quarterstaffs mechanically, but the focus is
  // what the inventory picture identifies, whether the name begins with it
  // (Staff of Fire) or ends with it (Stone Staff). Other magic weapons use
  // their base.
  const focus = magic && /^(staff|wand|rod)(?:\s|$)|\sstaff$/i.test(magic.name) ? painting(magicPainting(magic.name, true)) : null;
  if (focus) return focus;
  const ownName = (value: unknown) => typeof value === "object" && value !== null && "name" in value && typeof value.name === "string" ? value.name : "";
  const weapon = (item.gear?.weapon ? weaponNamed(ownName(item.gear.weapon)) : composite ? null : matchWeapon(item))
    ?? (base?.kind === "weapon" ? weaponNamed(base.name) : null);
  const armor = (item.gear?.armor ? armorNamed(ownName(item.gear.armor)) : composite ? null : matchArmor(item))
    ?? (base?.kind === "armor" ? armorNamed(base.name) : null);
  if (weapon || armor) {
    const canonical = (weapon ?? armor)!.name;
    const key = armor?.category === "shield" && /^wooden shields?$/i.test(name) ? "armor-wooden-shield" : `${weapon ? "weapon" : "armor"}-${iconSlug(canonical)}`;
    const circular = painting(key);
    if (circular) return circular;
    // Named genre equipment already has approved paintings of its own.
    if (isPainted(iconPath("item", canonical))) return { kind: "item", key: canonical, family };
    return itemCategoryIcon(category);
  }
  // Unknown weapons/armor keep their honest category rather than being
  // mistaken for a necklace or ring because of a decorative name.
  if (category === "melee" || category === "ranged" || category === "armor") return itemCategoryIcon(category);
  const knownGear = matchGear(name);
  const gearName = knownGear?.name ?? name;
  const withGenre = (icon: IconRef): IconRef => knownGear ? { ...icon, genreItem: gearName } : icon;
  const gear = iconSlug(gearName);
  const direct = painting(GEAR_NAMES[gear] ?? `gear-${gear}`);
  if (direct) return withGenre(direct);
  // "Healing potion" is how a GM often writes the Potion of Healing.
  if (/(?:^|-)potions?(?:-|$)/.test(gear)) return withGenre(painting("gear-potion-of-healing")!);
  if (/^(?:spell-)?scrolls?(?:-|$)/.test(gear)) return withGenre(painting("gear-spell-scroll")!);
  if (/^ropes?(?:-|$)/.test(gear)) return withGenre(painting("gear-rope")!);
  // A gear alias can name a more specific visible form than its catalog row
  // (Amulet belongs to Holy Symbol); retain that painting when the row has none.
  return withGenre(painting(magicPainting(magic?.name ?? gearName, Boolean(magic))) ?? painting(magicPainting(name)) ?? itemCategoryIcon(category));
}
