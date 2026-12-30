import { getCurrentLocation, listLocations } from "@/lib/db/locations";
import { listFactions } from "@/lib/db/factions";
import { getHeroPlace } from "@/lib/db/hero-place";
import { listNpcs } from "@/lib/db/npcs";
import { kingdomFinder } from "@/lib/db/overworld-here";
import { listPlaceRecords } from "@/lib/db/place-states";
import { worldLinksWorded } from "@/lib/db/world-links";
import type { CompanionValue } from "@/lib/dm/companion-values-logic";
import type { Faction } from "@/lib/dm/faction-logic";
import { placeTree } from "@/lib/overworld/places";
import { factionTies } from "@/lib/world/place-credit-logic";
import { lawRefusal, rulerOf, rulerTies, RULER_WORDS, type LawRefusal, type Ruler, type RulerLink } from "@/lib/world/ruler-logic";

// Who rules where, at a table (src/lib/world/ruler-logic.ts is the pure
// half). Read from the campaign's own rows: its copy of the world's links,
// its places and its region maps. So a ruler set in play, a coup, changes
// this campaign and never the Workshop world it was made from. Nothing
// follows from a new ruler by itself: what a coup does to the people under
// it is the storyteller's to tell.

export type RulerHere = Ruler & { faction: Faction };

// Every place of a table asked in one read (the World editor lists them
// all); `marker` as kingdomFinder takes it.
export function rulerReader(
  campaignId: string,
  // The world's links, from a caller that has the document in hand.
  links: readonly RulerLink[] = worldLinksWorded(campaignId, RULER_WORDS),
): (locationId: string, marker?: boolean) => RulerHere | null {
  const factions = new Map(listFactions(campaignId).map((faction) => [faction.id, faction]));
  const ties = rulerTies(links);
  const tree = placeTree(listLocations(campaignId));
  const kingdomOf = kingdomFinder(campaignId);
  return (locationId, marker = false) => {
    const found = rulerOf({
      placeId: locationId,
      parentOf: (id) => tree.parentOf.get(id),
      ties,
      canRule: (id) => factions.get(id)?.kind === "faction",
      kingdom: kingdomOf(locationId, marker),
    });
    const faction = found ? factions.get(found.factionId) : undefined;
    return found && faction ? { ...found, faction } : null;
  };
}

// The ruler of where the party stands, or null where nobody has said. With
// `sheetId`, of where that one stands: a split leaves some of the party in
// another land (src/lib/db/hero-place.ts), and the party's marker on the map
// is the scene's, never theirs.
export function rulerHere(campaignId: string, sheetId?: string): RulerHere | null {
  const current = getCurrentLocation(campaignId);
  const place = sheetId ? getHeroPlace(campaignId, sheetId) : current;
  return place ? rulerReader(campaignId)(place.id, place.id === current?.id) : null;
}

// The ruler's name for the storyteller's line on where the party stands
// (src/lib/dm/prompt.ts): "" where nobody has said, and for a ruler that is
// a secret, by a hidden tie or as a faction the party has not heard of. The
// line is read aloud in effect, and the law below needs no word of it.
export function rulerNameHere(campaignId: string): string {
  const ruler = rulerHere(campaignId);
  return ruler && ruler.open && !ruler.faction.hidden ? ruler.faction.name : "";
}

// Who goes to the law: what it holds to, its own faction, and its sheet, for
// where it stands.
type Reporter = { values: readonly CompanionValue[]; factionId: string; sheetId: string };

// The law where a companion stands, for one who respects it and
// means to report the party (src/lib/dm/departure.ts): the local ruler.
// `ruler` null is a land nobody rules, where the caller keeps its own
// answer. `refused` says why this companion will not go to this ruler; then
// it reports to nobody. The enemies of the companion's faction are the ones
// the table already works out (place-credit-logic.ts factionTies).
function lawHere(
  campaignId: string,
  companion: Reporter,
): { ruler: RulerHere; refused: LawRefusal | null } | null {
  const ruler = rulerHere(campaignId, companion.sheetId);
  if (!ruler) {
    return null;
  }
  const enemies = companion.factionId
    ? factionTies(
        companion.factionId,
        listPlaceRecords(campaignId),
        listNpcs(campaignId).map((npc) => ({ name: npc.name, factionId: npc.factionId, relations: npc.agency.relations })),
      ).enemies
    : [];
  return { ruler, refused: lawRefusal({ id: ruler.faction.id, power: ruler.faction.power, honours: ruler.faction.values.honours }, { values: companion.values, enemies }) };
}

// The law a companion goes to when it reports or denounces the party
// (departure.ts reportFaction, pact-fire.ts): the ruler of where it
// stands, or nobody when it will not go to that ruler. Only in a land
// nobody has said who rules is the law still the strongest power the party
// has heard of, as it was before a place could name its ruler. The one
// answer for every reader of "the law", so no two of them can differ.
export function lawFor(campaignId: string, companion: Reporter): Faction | null {
  const law = lawHere(campaignId, companion);
  if (law) {
    return law.refused ? null : law.ruler.faction;
  }
  return listFactions(campaignId).filter((faction) => !faction.hidden).sort((a, b) => b.power - a.power)[0] ?? null;
}
