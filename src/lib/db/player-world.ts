import { codexMarks, markKey } from "@/lib/db/codex";
import { hiddenFactionIds, listFactions } from "@/lib/db/factions";
import { listLocations } from "@/lib/db/locations";
import { listLoreEntries } from "@/lib/db/lore";
import { listNpcs } from "@/lib/db/npcs";
import { ordinaryPlayerAtlas } from "@/lib/db/party-atlas";
import { listPlaceRecords } from "@/lib/db/place-states";
import { getWorldDoc, withPlayLearned, worldEntities } from "@/lib/db/world-forge";
import { publishEphemeral } from "@/lib/events";
import { writtenIn } from "@/lib/language/table-dictionaries";
import { placeStateForSeat } from "@/lib/world/place-state-logic";
import { linksAsHeard } from "@/lib/world/war-ends";
import type { WorldDoc } from "@/lib/worldforge/model";
import { partyWebAnswer, type PartyWebAnswer } from "@/lib/worldforge/party-web";
import { playerWorld, type PlayerWorld } from "@/lib/worldforge/player-view-logic";
import { saysOnShelf, withSay } from "@/lib/worldforge/say";

// The world as an ordinary player of this table receives it: one written
// nothing by name. src/lib/worldforge/player-view-logic.ts says what each
// part is and which projection it reuses. Two readers: the GM's "View as a
// player" (/world/player-view), and the party's web below.
export function ordinaryPlayerWorld(campaignId: string): PlayerWorld {
  // A secret worked out in play is one the party knows, as everywhere else.
  const doc = withPlayLearned(campaignId, getWorldDoc(campaignId));
  const hidden = hiddenFactionIds(campaignId);
  const heard = new Map(listPlaceRecords(campaignId).map((record) => [record.locationId, placeStateForSeat(record.state, record.history, false, hidden).state]));
  const says = saysOnShelf(doc.entries, "lore");
  const marks = codexMarks(campaignId);
  return playerWorld({
    lore: listLoreEntries(campaignId).map((entry) => withSay(entry, says)),
    original: writtenIn(campaignId),
    // Each place with what the party has heard happened to it, and no more.
    places: listLocations(campaignId).map((place) => ({ ...place, state: heard.get(place.id) ?? null })),
    factions: listFactions(campaignId),
    npcs: listNpcs(campaignId).map((npc) => ({ ...npc, hidden: Boolean(marks.get(markKey("person", npc.id))?.hidden) })),
    secrets: doc.secrets,
    atlas: ordinaryPlayerAtlas(campaignId),
    maps: doc.maps.length,
  });
}

// The web of what the party knows, as every seat's own request is answered
// (/world/party-web): src/lib/worldforge/party-web.ts cuts it from the
// world's entries, the links marked as learned and the projection above. It
// is the party's web, not one player's: an entry written for one player by
// name is no part of it. `links`: the document's, or the ones it held before
// a change. An alliance ended by a war the party has not heard of is drawn as
// they knew it.
export function partyWebFor(campaignId: string, links: WorldDoc["links"] = getWorldDoc(campaignId).links): PartyWebAnswer {
  return partyWebAnswer({ entries: worldEntities(campaignId).map((entity) => entity.ref), links: linksAsHeard(campaignId, links), world: ordinaryPlayerWorld(campaignId) });
}

// After a change to the world's links: tells every seat when the party's web
// changed, and only then, as partyAtlasChanged does for the party's Atlas.
// The ping carries nothing, so each seat asks for its own answer. What else
// moves the web (lore shown, a person met, a faction heard of, a place
// reached) already tells every seat by its own event.
export function partyWebChanged(campaignId: string, before: Pick<WorldDoc, "links">) {
  if (JSON.stringify(partyWebFor(campaignId, before.links)) !== JSON.stringify(partyWebFor(campaignId))) {
    publishEphemeral(campaignId, "party_web_updated", { at: Date.now() });
  }
}
