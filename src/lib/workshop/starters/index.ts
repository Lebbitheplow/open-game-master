import type { Locale } from "@/lib/messages-logic";
import type { FightStarter, PersonStarter } from "@/lib/workshop/starters/fights-and-people";
import type { PlaceStarter } from "@/lib/workshop/starters/places";
import type { ShopStarter, TableStarter } from "@/lib/workshop/starters/shops-and-tables";

// Ready-made starters for the things the books hold none of: a prepared
// fight, a person, a shop, a roll table, a place. Picking one fills the form in front
// of the author and saves nothing, the way "start from" does for a monster
// or a spell. Loaded when the list is opened, with the reader's language, so
// the words ride in no page that does not show them.

export type Starters = { fight: FightStarter[]; person: PersonStarter[]; shop: ShopStarter[]; table: TableStarter[]; place: PlaceStarter[] };
export type StarterKind = keyof Starters;

type Words = Record<string, string>;
const LANGUAGES: Partial<Record<Locale, () => Promise<{ default: Words }>>> = {
  fr: () => import("./fr.json"),
  de: () => import("./de.json"),
  es: () => import("./es.json"),
  tr: () => import("./tr.json"),
  ru: () => import("./ru.json"),
  zh: () => import("./zh.json"),
};

// The fields the engines read by their English names, which no language
// changes: a creature, an item, a scene, a stat block, a role.
const KEPT = new Set(["id", "monster", "itemName", "role", "attitude", "statBlock", "kind", "size"]);

export function inWords<T>(value: T, words: Words, key = "", path: readonly string[] = []): T {
  if (typeof value === "string") {
    // A fight's `scene` is the ground it is drawn on; a person's is what
    // they want in it.
    const kept = KEPT.has(key) || (key === "scene" && path.includes("fight")) || value.startsWith("@");
    return (kept ? value : (words[value] ?? value)) as T;
  }
  if (Array.isArray(value)) return value.map((entry) => inWords(entry, words, key, path)) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([name, entry]) => [name, inWords(entry, words, name, [...path, name])])) as T;
  }
  return value;
}

export async function loadStarters(locale: Locale): Promise<Starters> {
  const [first, second, third, words] = await Promise.all([
    import("@/lib/workshop/starters/fights-and-people"),
    import("@/lib/workshop/starters/shops-and-tables"),
    import("@/lib/workshop/starters/places"),
    LANGUAGES[locale]?.().then((found) => found.default) ?? Promise.resolve({}),
  ]);
  const all: Starters = { fight: first.FIGHT_STARTERS, person: first.PERSON_STARTERS, shop: second.SHOP_STARTERS, table: second.TABLE_STARTERS, place: third.PLACE_STARTERS };
  return inWords(all, words);
}
