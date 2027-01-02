// Who rules a place, and whether a companion takes the party's deeds to
// that ruler (the factions design, step 2; ruled in the dev chat,
// 2026-12-29): the pure half. Land and government are separate: a place or a
// painted kingdom is the land, a faction is the government, and a tie says
// who rules. "Held by" (place-state-logic.ts) is another thing: a place
// occupied, which this never reads.
//
// The tie on a place is a World link, worded "ruled by" from the place to a
// faction or "rules" from the faction to the place. Only a true link is a
// tie: common knowledge or a hidden truth. A false belief is what the world
// thinks, not who rules. A painted kingdom has no entry a link could reach,
// so it keeps its ruler itself (src/lib/overworld/kingdoms.ts Kingdom.ruler).
//
// The nearest answer wins: the place's own tie, then each bigger place it is
// part of, then the kingdom painted under it. So a land's ruler reaches the
// places inside it, and a place with its own ruler (a free city, a kingdom
// under the sea) overrides the map.
//
// Pure, with relative imports only, so scripts/test-ruler.mjs loads it
// directly; the rim is src/lib/world/ruler.ts.

import { deedVerdict, type CompanionValue } from "../dm/companion-values-logic.ts";
import { textKey } from "../language/text-logic.ts";
import { parseRef } from "../worldforge/model.ts";

export const RULED_BY = "ruled by";
export const RULES = "rules";
export const RULER_WORDS: readonly string[] = [RULED_BY, RULES];

export type RulerLink = { from: string; to: string; label: string; veracity: string };

// Whether a link with this word between these two shelves names a ruler:
// "ruled by" from a place to a faction, "rules" from a faction to a place.
// The World editor says so under such a link.
export function isRulerTie(label: string, fromShelf: string, toShelf: string): boolean {
  const word = textKey(label);
  if (word === RULED_BY) return fromShelf === "location" && toShelf === "faction";
  return word === RULES && fromShelf === "faction" && toShelf === "location";
}

// `open`: common knowledge. A hidden truth is a ruler the world does not
// know of.
export type RulerTie = { factionId: string; open: boolean };

// The ruler ties of a world, by place id. An open tie before a hidden one,
// then the document's order: where a place names two rulers, the one the
// world knows of is the one it answers to.
export function rulerTies(links: readonly RulerLink[]): Map<string, RulerTie[]> {
  const ties = new Map<string, RulerTie[]>();
  for (const link of links) {
    // True links only, as the group ties read them (worldforge/group-ties.ts
    // tieKind): a false belief is no tie.
    if (link.veracity === "believed") continue;
    const label = textKey(link.label);
    const [land, crown] = label === RULED_BY ? [link.from, link.to] : label === RULES ? [link.to, link.from] : ["", ""];
    const place = parseRef(land);
    const faction = parseRef(crown);
    if (place?.shelf !== "location" || faction?.shelf !== "faction") continue;
    const list = ties.get(place.id) ?? [];
    if (!list.some((tie) => tie.factionId === faction.id)) {
      list.push({ factionId: faction.id, open: link.veracity === "known" });
    }
    ties.set(place.id, list);
  }
  for (const list of ties.values()) {
    list.sort((a, b) => Number(b.open) - Number(a.open));
  }
  return ties;
}

export type Ruler = {
  factionId: string;
  // Where the answer came from: the place's own tie, a bigger place it is
  // part of, or the kingdom painted under it.
  from: "place" | "above" | "kingdom";
  // The place whose tie it is, "" for a kingdom's.
  placeId: string;
  // The kingdom's name, "" for a place's tie.
  kingdom: string;
  open: boolean;
};

export type RulerInput = {
  placeId: string;
  // The bigger place a place is part of, or null (src/lib/overworld/places.ts).
  parentOf: (id: string) => string | null | undefined;
  ties: ReadonlyMap<string, readonly RulerTie[]>;
  // A faction of this table that can rule. A god cannot (a church that rules
  // is a faction its people serve), and a faction since deleted rules
  // nothing: a tie to either is passed over, and the walk goes on.
  canRule: (factionId: string) => boolean;
  // The kingdom painted where the place stands on its region map.
  kingdom: { name: string; ruler?: string } | null;
  // Only a ruler the world knows of: a hidden tie is passed over too.
  openOnly?: true;
};

export function rulerOf(input: RulerInput): Ruler | null {
  const seen = new Set<string>();
  let at: string | null | undefined = input.placeId;
  // A loop of places (a hand-edited world) ends at the place met twice.
  while (at && !seen.has(at)) {
    seen.add(at);
    const tie = input.ties.get(at)?.find((entry) => input.canRule(entry.factionId) && (entry.open || !input.openOnly));
    if (tie) {
      return { factionId: tie.factionId, from: at === input.placeId ? "place" : "above", placeId: at, kingdom: "", open: tie.open };
    }
    at = input.parentOf(at);
  }
  const crown = input.kingdom?.ruler;
  return crown && input.canRule(crown) ? { factionId: crown, from: "kingdom", placeId: "", kingdom: input.kingdom?.name ?? "", open: true } : null;
}

// ---- the local ruler is the law ----

// Why a companion who respects the law will not take what the party did to
// the ruler of the land, or null when it will:
//   fallen   the ruler's power is spent; it rules on paper and hears nobody
//   enemy    the companion's own faction counts the ruler an enemy
//   outlawed the companion's own faction is outlawed in that land (issue
//            1776; outlaw-logic.ts): it would be handing itself in
//   values   the ruler honours a deed that breaks something the companion
//            holds to (a crown that honours slaving, to one who hates tyranny)
export type LawRefusal = "fallen" | "enemy" | "outlawed" | "values";

export function lawRefusal(
  ruler: { id: string; power: number; honours: readonly string[] },
  companion: { values: readonly CompanionValue[]; enemies: readonly string[]; outlawed?: boolean },
): LawRefusal | null {
  if (ruler.power <= 0) return "fallen";
  if (companion.enemies.includes(ruler.id)) return "enemy";
  if (companion.outlawed) return "outlawed";
  if (ruler.honours.some((deed) => deedVerdict(companion.values, deed, "serious").broken.length > 0)) return "values";
  return null;
}

// A place's ruler in a sentence, from what its entry shows (world-forge.ts
// ruledFacts): who, and where that was said when it is not the place's own
// tie. For the readers that answer from a place's card alone: Ask and the
// storyteller's search_lore. "" for a place nobody rules.
export function ruledSentence(table: Readonly<Record<string, unknown>> | undefined): string {
  if (!table?.ruledBy) return "";
  const within = table.ruledWithin ? `, as part of ${table.ruledWithin}` : table.ruledOnMap ? `, as land of ${table.ruledOnMap} on the region map` : "";
  return `Ruled by ${table.ruledBy}${within}.`;
}
