// Whether a tag sent for an invented item fits the thing its name says it is.
//
// The tags field is a closed list, and a model that decodes against it cannot
// write a word outside it: one that meant "rope" for a coil of tarred rope
// was left with "rod", the nearest listed tag, and the rope went into a pack
// as a rod, which the casting rules read as a focus held in the hand (arc run
// 2026-12-26, F21). "armor" has "arrows" beside it the same way, "letter" has
// "lantern", "ring" has "rod".
//
// An item's name is never read to GIVE it a kind (src/lib/srd/item-tags.ts):
// a name is the table's own words in any language. Here it is read only to
// withhold one, and only on evidence the lists themselves give: a word of the
// name that the item lists use for things, none of which is ever that kind.
// A rope is in the lists eight times and never as a rod. A name whose words
// no list knows ("Pitch brand" as a torch, "Fackel" at a German table) is
// believed, as before.
//
// Pure, so the test scripts read it directly.

import itemTagsJson from "@/lib/classes/item-tags.json";
import { stopWordsFor } from "@/lib/language/language";
import type { ItemTag } from "@/lib/schemas/item-tags";

// The tags that say what kind of thing an item is. The rest say how it is
// used (consumable, kept, durable, carried), what it is made of or what it is
// worth, and fit anything.
const KIND_TAGS: ReadonlySet<ItemTag> = new Set<ItemTag>([
  "potion", "healing_potion", "scroll", "food", "water",
  "everburning_light", "bullseye_lantern", "lantern", "torch", "candle", "lamp_oil", "lamp",
  "cold_weather_gear", "heavy_clothing",
  "component_pouch", "arcane_focus", "holy_symbol", "druidic_focus", "instrument", "tools",
  "wand", "staff", "rod",
  "arrows", "bolts", "bullets", "needles",
]);

const TABLE = itemTagsJson as unknown as {
  items: Array<[string, string, ItemTag[]]>;
  added: Array<[string, ItemTag[]]>;
  potions: Array<[string, ItemTag[], unknown]>;
};

const STOP = stopWordsFor("english");

// A name's words as the lists are compared by: lower case, three letters or
// more, no joining words, and a plural's "s" off, so "ropes" is "rope".
function nameWords(name: string): string[] {
  return (name.toLowerCase().match(/\p{L}{3,}/gu) ?? []).filter((word) => !STOP.has(word)).map((word) => (word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word));
}

// Every tag the lists give a thing whose name holds the word, and how many
// listed things hold it.
const TAGS_BY_WORD = new Map<string, { rows: number; tags: Set<ItemTag> }>();
for (const [name, tags] of [...TABLE.items.map(([name, , tags]) => [name, tags] as const), ...TABLE.added, ...TABLE.potions.map(([name, tags]) => [name, tags] as const)]) {
  for (const word of new Set(nameWords(name))) {
    const known = TAGS_BY_WORD.get(word) ?? { rows: 0, tags: new Set<ItemTag>() };
    known.rows += 1;
    tags.forEach((tag) => known.tags.add(tag));
    TAGS_BY_WORD.set(word, known);
  }
}

// A word the lists use for a kind of thing: several rows hold it. A word of
// one row's name alone says nothing of a kind ("brand" is one sword's name,
// and a pitch brand is a torch all the same).
const KIND_WORD_ROWS = 3;

// The sent tags that do not fit the item, by the lists' own evidence: a kind
// tag is left off when a word of the name is a listed thing's and no listed
// thing of that word, nor of any other word of the name, is ever that kind.
// The tag's own word in the name always fits ("Dagger (holy symbol)").
export function misfitTags(names: readonly string[], tags: readonly ItemTag[]): ItemTag[] {
  const words = names.flatMap(nameWords);
  const listed = words.filter((word) => (TAGS_BY_WORD.get(word)?.rows ?? 0) >= KIND_WORD_ROWS);
  if (!listed.length) {
    return [];
  }
  return tags.filter((tag) => {
    if (!KIND_TAGS.has(tag)) {
      return false;
    }
    const own = nameWords(tag.replaceAll("_", " "));
    return !own.some((word) => words.includes(word)) && !words.some((word) => TAGS_BY_WORD.get(word)?.tags.has(tag));
  });
}
