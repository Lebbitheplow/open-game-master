import { SRD_ARMOR } from "@/lib/srd/armor";
import { SRD_GEAR, SRD_GOODS, matchGear, type SrdGear } from "@/lib/srd/adventuring-gear";
import { bundledPriceCopper } from "@/lib/srd/starting-wealth";
import { ARTISANS_TOOLS, GAMING_SETS, MUSICAL_INSTRUMENTS } from "@/lib/srd/tool-choices";
import { SRD_WEAPONS, SRD_WEAPON_WEIGHT_LB } from "@/lib/srd/weapons";
import { bundledGearText } from "@/lib/rulebook/catalog-rows";
import { searchNamed, textKey } from "@/lib/language/text-logic";

// SRD 5.1's mundane equipment with no content pack installed: the Weapons,
// Armor and Adventuring Gear tables ODM bundles (src/lib/srd/weapons.ts,
// armor.ts, adventuring-gear.ts), as catalog rows. The workshop can start a
// copy of a longsword or a backpack from one and the copy weighs and costs
// what the book says (docs/workshop-rulebook-audit-pr169.md F08, F09); the
// weapon and armour blocks come from the same tables (catalog-mechanics.ts
// itemMechanicsOf). A gear row carries the book's own paragraph on it, where
// the equipment chapter writes one.

const BOOK = "System Reference Document 5.1";

export type BundledGearRow = {
  slug: string;
  name: string;
  source: "srd";
  documentSlug: "wotc-srd";
  document: string;
  kind: "weapon" | "armor" | "gear";
  rarity: "";
  cost: string;
  category: string;
  weight: number;
  data: Record<string, unknown>;
};

const slugOf = (name: string) => `srd-gear:${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;

// "15 gp", "2 sp", "5 cp" as the book prints a price.
function costText(copper: number | null): string {
  if (copper === null) return "";
  if (copper % 100 === 0) return `${copper / 100} gp`;
  if (copper % 10 === 0) return `${copper / 10} sp`;
  return `${copper} cp`;
}

const weightText = (pounds: number | null) => (pounds ? `${pounds} lb.` : "");

function row(name: string, kind: BundledGearRow["kind"], category: string, pounds: number | null, extra: Record<string, unknown> = {}): BundledGearRow {
  const cost = costText(bundledPriceCopper(name));
  return {
    slug: slugOf(name),
    name,
    source: "srd",
    documentSlug: "wotc-srd",
    document: BOOK,
    kind,
    rarity: "",
    cost,
    category,
    weight: pounds ?? 0,
    data: { desc: "", type: category, cost, weight: weightText(pounds), ...extra },
  };
}

// The names the equipment chapter may head a gear row's paragraph with: its
// own, without its bracket ("Oil (flask)" is "Oil"), the bracket ("Orb
// (arcane focus)" is an arcane focus), the noun before its comma ("Rope,
// Hempen (50 feet)" is "Rope"), its other spellings, and the kind of tool
// it is ("Lute" is a musical instrument).
function bookNames(gear: SrdGear): string[] {
  const bare = gear.name.replace(/\s*\([^)]*\)\s*$/, "");
  const bracket = /\(([^)]+)\)\s*$/.exec(gear.name)?.[1];
  const key = textKey(gear.name);
  const kind = MUSICAL_INSTRUMENTS.some((tool) => textKey(tool) === key)
    ? "Musical Instrument"
    : ARTISANS_TOOLS.some((tool) => textKey(tool) === key)
      ? "Artisan's Tools"
      : GAMING_SETS.some((tool) => textKey(tool) === key)
        ? "Gaming Set"
        : null;
  return [gear.name, bare, ...(bracket ? [bracket] : []), bare.split(",")[0], ...(gear.aliases ?? []), ...(kind ? [kind] : [])];
}

function gearRow(gear: SrdGear, category: string): BundledGearRow {
  const entry = row(gear.name, "gear", category, gear.weightLb);
  return { ...entry, data: { ...entry.data, desc: bundledGearText(bookNames(gear)) } };
}

let rows: BundledGearRow[] | null = null;

function allRows(): BundledGearRow[] {
  if (rows) return rows;
  rows = [
    // The SRD's own weapons: the ones its table prices (the genre weapons
    // are ODM's, not the book's).
    ...SRD_WEAPONS.filter((weapon) => (weapon.category === "simple" || weapon.category === "martial") && bundledPriceCopper(weapon.name) !== null).map((weapon) =>
      row(weapon.name, "weapon", `${weapon.category === "simple" ? "Simple" : "Martial"} ${weapon.kind === "melee" ? "Melee" : "Ranged"} Weapons`, SRD_WEAPON_WEIGHT_LB[weapon.name] ?? null, {
        damage: weapon.damage,
        properties: weapon.properties ?? [],
      }),
    ),
    ...SRD_ARMOR.filter((armor) => !armor.genres?.length).map((armor) =>
      row(armor.name, "armor", armor.category === "shield" ? "Shield" : `${armor.category[0].toUpperCase()}${armor.category.slice(1)} Armor`, armor.weightLb, {
        ac: armor.baseAc,
        ...(armor.strengthRequirement ? { strength_requirement: armor.strengthRequirement } : {}),
        ...(armor.stealthDisadvantage ? { stealth_disadvantage: true } : {}),
      }),
    ),
    ...SRD_GEAR.map((gear) => gearRow(gear, "Adventuring Gear")),
  ];
  return rows;
}

export function bundledGearRows(q = "", kind?: string): BundledGearRow[] {
  return searchNamed(allRows().filter((entry) => !kind || entry.kind === kind), q, (entry) => [entry.name]);
}

export function bundledGearRow(slug: string): BundledGearRow | null {
  return allRows().find((entry) => entry.slug === slug) ?? null;
}

// The table each of SRD_GOODS's categories is printed in.
const GOODS_TABLES: Record<(typeof SRD_GOODS)[number]["category"], string> = {
  "equipment pack": "Equipment Packs",
  ammunition: "Ammunition",
  mount: "Mounts and Other Animals",
  "adventuring gear": "Adventuring Gear",
};

// The gear row a carried item is, by the name on the sheet or the slug its
// ⓘ chip asks for ("druidic-focus", "oil-flask"), through every spelling the
// gear table knows (adventuring-gear.ts matchGear), the packs and ammunition
// it prices among them. A class kit hands out the book's words ("Druidic
// Focus", "Arcane Focus", "Holy Symbol", "Oil (flask)", "Arrows"), which the
// content pack files under other names ("Sprig of mistletoe", "Crystal",
// "Amulet", "Lamp oil (flask)", "Arrows (20)") or not at all (vestments, an
// alms box), so their card read "No details available" with the pack and
// without it (issue 1480). Null for a name the table does not know.
export function bundledGearRowNamed(nameOrSlug: string): BundledGearRow | null {
  // A slug spells "Climber's Kit" "climber-s-kit": the apostrophe's "s"
  // rejoins its word.
  const gear = matchGear(nameOrSlug) ?? matchGear(nameOrSlug.replace(/-+/g, " ")) ?? matchGear(nameOrSlug.replace(/-s(?=-|$)/g, "s").replace(/-+/g, " "));
  if (!gear) {
    return null;
  }
  const goods = SRD_GOODS.find((entry) => entry.name === gear.name);
  if (goods) {
    return gearRow(goods, GOODS_TABLES[goods.category]);
  }
  return allRows().find((entry) => entry.kind === "gear" && entry.name === gear.name) ?? null;
}
