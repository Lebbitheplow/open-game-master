import { getCurrentLocation, listLocations } from "@/lib/db/locations";
import { listFactions } from "@/lib/db/factions";
import { getHeroPlace } from "@/lib/db/hero-place";
import { kingdomFinder } from "@/lib/db/overworld-here";
import { worldLinksWorded } from "@/lib/db/world-links";
import type { Faction } from "@/lib/dm/faction-logic";
import { placeTree } from "@/lib/overworld/places";
import { rulerOf, rulerTies, RULER_WORDS, type Ruler, type RulerLink } from "@/lib/world/ruler-logic";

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
// line is read aloud in effect, and the law (src/lib/world/law.ts lawFor)
// needs no word of it.
export function rulerNameHere(campaignId: string): string {
  const ruler = rulerHere(campaignId);
  return ruler && ruler.open && !ruler.faction.hidden ? ruler.faction.name : "";
}


