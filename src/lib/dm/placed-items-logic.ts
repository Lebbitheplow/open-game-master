// The items an author places on one creature of a prepared fight (issue
// 1500, magic items on enemies, step 1: "Placed by the author only, as a
// picked catalog item"), as they are stored: the name the catalog gave, and
// its slug when it has one, so a workshop item is found again by its entry
// and not by a name it may share.
//
// What a creature does with each (src/lib/dm/carried-logic.ts) is decided
// when the fight is made, never here: this is only what the author picked.
//
// Pure and import-free: encounter-template-logic.ts cleans a plan with it,
// and that file is read where no path alias is.

export type PlacedItem = { name: string; slug?: string };

// A creature carries a few things, not a pack: the list is read at a glance
// in the form, and each is a name in the line that says what the fallen left.
export const PLACED_ITEMS_MAX = 3;
export const PLACED_ITEM_NAME_MAX = 80;

// The picked items as stored: named ones only, each once, the first few.
export function placedItems(raw: unknown): PlacedItem[] {
  const items: PlacedItem[] = [];
  const seen = new Set<string>();
  for (const entry of Array.isArray(raw) ? raw : []) {
    const row = (entry && typeof entry === "object" ? entry : {}) as { name?: unknown; slug?: unknown };
    const name = typeof row.name === "string" ? row.name.trim().slice(0, PLACED_ITEM_NAME_MAX) : "";
    const slug = typeof row.slug === "string" ? row.slug.trim().slice(0, 120) : "";
    if (!name || seen.has(name)) {
      continue;
    }
    seen.add(name);
    items.push(slug ? { name, slug } : { name });
    if (items.length >= PLACED_ITEMS_MAX) {
      break;
    }
  }
  return items;
}

// A plan's stored overrides with each placed item changed: renamed with its
// workshop entry, or written for another table to find (prep-refs.ts,
// workshop-bundle-refs.ts, import-monsters.ts). What is no list stays as it is.
export function withPlacedItems(overrides: unknown, change: (item: PlacedItem) => PlacedItem): unknown {
  if (!Array.isArray(overrides)) {
    return overrides;
  }
  return overrides.map((entry) => {
    const items = placedItems((entry as { items?: unknown } | null)?.items);
    return items.length ? { ...(entry as Record<string, unknown>), items: placedItems(items.map(change)) } : entry;
  });
}

// A magic weapon is picked as the weapon it is, with a bonus beside it: the
// catalog lists "Weapon, +1, +2, or +3" as one row that names no weapon,
// and a creature is handed a particular one. The name is written as an item
// list writes it ("Longsword +1"), which is how every reader of a bonus
// finds it (src/lib/srd/item-row.ts magicItemBonus).
export const PLACED_BONUSES = [1, 2, 3] as const;

// The bonus the end of a placed name says, or 0.
export function placedBonus(name: string): number {
  const match = /\s\+([123])$/.exec(name.trim());
  return match ? Number(match[1]) : 0;
}

// The name with that bonus at its end, in place of the one it had.
export function withPlacedBonus(name: string, bonus: number): string {
  const bare = name.trim().replace(/\s\+[123]$/, "");
  return (PLACED_BONUSES as readonly number[]).includes(bonus) ? `${bare} +${bonus}` : bare;
}
