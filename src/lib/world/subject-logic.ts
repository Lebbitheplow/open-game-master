// Whose subject a Cast member is (the factions design, step 5; ruled in the
// dev chat, 2026-12-29: "Facts: A. Worked out, with the optional homeland
// field for refugees, diplomats and so on"): the pure half. Nobody types
// it. A person lives somewhere, a land has a ruler (ruler-logic.ts), and the
// person is that ruler's subject. So it stays right when a land changes
// hands.
//
// The homeland is the one thing an author may say: a World link worded
// "homeland is" from the Cast member to a place. With one set, the person is
// the subject of whoever rules the homeland, wherever they live now; and of
// nobody when nobody rules it: a refugee is not made the subject of the land
// that took them in. Only a true link counts: common knowledge or a hidden
// truth. A false belief is where the world thinks they are from.
//
// It is a plain fact: nothing in play acts on it. It is shown on the entry
// and told to Ask and the storyteller's lore search.
//
// Pure, with relative imports only, so scripts/test-subject.mjs loads it
// directly; the rim is src/lib/db/world-forge.ts.
import { compareNames, textKey } from "../language/text-logic.ts";
import { parseRef } from "../worldforge/model.ts";

export const HOMELAND_IS = "homeland is";

type HomelandLink = { from: string; to: string; label: string; veracity: string };

// Whether a link with this word between these two shelves names a homeland.
// The World editor says so under such a link.
export function isHomelandTie(label: string, fromShelf: string, toShelf: string): boolean {
  return textKey(label) === HOMELAND_IS && fromShelf === "npc" && toShelf === "location";
}

// `open`: common knowledge. A hidden truth is a homeland the world does not
// know of.
export type Homeland = { placeId: string; open: boolean };

// A Cast member's homeland, or null. Where two links name one, the one the
// world knows of, then the place first by name: a key an export, an import
// and a campaign's copy all keep. `nameOf` gives "" for a place this table
// does not have, which is no homeland.
export function homelandOf(links: readonly HomelandLink[], npcRef: string, nameOf: (placeId: string) => string): Homeland | null {
  const named: Array<Homeland & { name: string }> = [];
  for (const link of links) {
    if (link.from !== npcRef || link.veracity === "believed") continue;
    const place = parseRef(link.to);
    if (!place || !isHomelandTie(link.label, "npc", place.shelf)) continue;
    const name = nameOf(place.id);
    if (name) named.push({ placeId: place.id, open: link.veracity === "known", name });
  }
  named.sort((a, b) => Number(b.open) - Number(a.open) || compareNames(a.name, b.name) || (a.placeId < b.placeId ? -1 : a.placeId > b.placeId ? 1 : 0));
  return named[0] ? { placeId: named[0].placeId, open: named[0].open } : null;
}

// The place whose ruler a Cast member answers to: the homeland when one is
// set, else where they live, else nowhere.
export function subjectPlace(homeland: Homeland | null, homeId: string | null): { placeId: string; through: "homeland" | "home" } | null {
  if (homeland) return { placeId: homeland.placeId, through: "homeland" };
  return homeId ? { placeId: homeId, through: "home" } : null;
}

// What a Cast member's entry shows of it (world-forge.ts worldEntities): the
// homeland, whose subject they are, and through which place. `secret`: the
// homeland tie or the ruler is one the world does not know of, so a reader
// that speaks to the table marks it.
export function subjectFacts(input: {
  homeland: { name: string; open: boolean } | null;
  ruler: { name: string; open: boolean } | null;
  through: "homeland" | "home" | null;
  place: string;
}): Record<string, string | boolean> {
  return {
    ...(input.homeland ? { homeland: input.homeland.name } : {}),
    ...(input.homeland && !input.homeland.open ? { homelandSecret: true } : {}),
    ...(input.ruler && input.through
      ? {
          subjectOf: input.ruler.name,
          ...(input.through === "homeland" ? { subjectByHomeland: input.place } : { subjectByHome: input.place }),
          ...(!input.ruler.open || (input.through === "homeland" && input.homeland && !input.homeland.open) ? { subjectSecret: true } : {}),
        }
      : {}),
  };
}

// The same in a sentence, from what the entry shows: for the readers that
// answer from a Cast member's card alone, Ask and the storyteller's
// search_lore. "" for someone who is nobody's subject.
export function subjectSentence(table: Readonly<Record<string, unknown>> | undefined): string {
  if (!table?.subjectOf) return "";
  const why = table.subjectByHomeland ? `who rules their homeland, ${table.subjectByHomeland}` : `who rules ${table.subjectByHome}, where they live`;
  return `A subject of ${table.subjectOf}, ${why}.`;
}
