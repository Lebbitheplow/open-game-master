// The ⓘ card of a starting kit's gear that no table lists: a background's
// keepsake ("Favor of an admirer") or setting gear ("Burner phone", "Beaked
// mask"), and a setting class's kit ("Hacking Rig"). The card asked the
// content pack and the bundled tables, found nothing, and said "No details
// available. The content pack may not be installed, or this item was added
// by hand", which was wrong on both counts (issue 1480). It now says where
// the item came from, and for a keepsake what it is and that it has no
// rules of its own.
//
// Server only: it reads every bundled background and class kit
// (src/app/api/content/[kind]/[slug]/route.ts serves it).
import { srdBackgroundOptions, srdClassOptions } from "@/lib/characters/options";
import { textKey } from "@/lib/language/text-logic";
import { expandBackgroundGear } from "@/lib/srd/gear-choices";
import { GENRE_KITS } from "@/lib/srd/genre-kits";
import { keepsakeNote } from "@/lib/srd/keepsakes";
import { CLASS_KITS } from "@/lib/srd/starting-kit-data";

export type KitGearCard = {
  slug: string;
  name: string;
  source: "srd";
  documentSlug: "odm";
  data: { desc: string; category: { name: string } };
};

// A name and the slug a chip asks for it by ("favor-of-an-admirer") read
// the same.
const slugKey = (text: string) => textKey(text.replace(/[^\p{L}\p{N}]+/gu, " "));

type Source = { name: string; backgrounds: string[]; classes: string[] };

let sources: Map<string, Source> | null = null;

function kitSources(): Map<string, Source> {
  if (sources) {
    return sources;
  }
  const found = new Map<string, Source>();
  const note = (item: string, kind: "backgrounds" | "classes", from: string) => {
    const key = slugKey(item);
    const entry = found.get(key) ?? { name: item, backgrounds: [], classes: [] };
    if (!entry[kind].includes(from)) {
      entry[kind].push(from);
    }
    found.set(key, entry);
  };
  for (const background of srdBackgroundOptions()) {
    // Every alternative of an either-or line, not only the book's first.
    const kit = expandBackgroundGear(background.equipment, { tools: [], backgroundTools: background.tools ?? [], picks: [] });
    const names = [...kit.names, ...kit.choices.flatMap((choice) => choice.alternatives.flatMap((entry) => entry.items.map((item) => item.name)))];
    for (const name of names) {
      note(name, "backgrounds", background.name);
    }
  }
  const classNames = new Map(srdClassOptions().map((option) => [option.id, option.name]));
  for (const [id, kit] of Object.entries({ ...CLASS_KITS, ...GENRE_KITS })) {
    for (const option of kit.lines.flatMap((line) => line.options)) {
      for (const item of option.items) {
        note(item.name, "classes", classNames.get(id) ?? id);
      }
    }
  }
  sources = found;
  return found;
}

// "the Entertainer", "the Sailor or Pirate", "the Netrunner, Rigger and
// other": two names in full, more as the first two and the rest.
function listed(names: string[]): string {
  if (names.length <= 2) {
    return names.join(" or ");
  }
  return `${names.slice(0, 2).join(", ")} and other`;
}

// The card for a kit's item by the name on the sheet or the slug its chip
// sends; null for a name no bundled kit hands out. A name a table lists
// (a backpack, a druidic focus) never reaches here: the content pack's row
// or the bundled gear row answers first.
export function kitGearCard(nameOrSlug: string): KitGearCard | null {
  const source = kitSources().get(slugKey(nameOrSlug));
  if (!source) {
    return null;
  }
  const keepsake = keepsakeNote(source.name);
  const from = [
    ...(source.backgrounds.length
      ? [`Starting equipment of the ${listed(source.backgrounds)} background${source.backgrounds.length > 1 ? "s" : ""}.`]
      : []),
    ...(source.classes.length
      ? [`Starting equipment of the ${listed(source.classes)} class${source.classes.length > 1 ? "es" : ""}.`]
      : []),
  ];
  const desc = keepsake
    ? [keepsake, ...from, "A keepsake: it has no rules of its own, and it is never used up. The storyteller plays it as part of your story."]
    : from;
  return {
    slug: textKey(source.name).replace(/\s+/g, "-"),
    name: source.name,
    source: "srd",
    documentSlug: "odm",
    data: { desc: desc.join(" "), category: { name: keepsake ? "Keepsake" : "Adventuring gear" } },
  };
}
