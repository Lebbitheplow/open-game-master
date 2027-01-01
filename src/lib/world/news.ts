import type { Campaign } from "@/lib/db/campaigns";
import { getFactById, listNewsFacts, markNewsHeard, retireUntoldNews, type WorldFact } from "@/lib/db/facts";
import { listFactions } from "@/lib/db/factions";
import { listLocations, type CampaignLocation } from "@/lib/db/locations";
import { listCastNpcs, listNpcs } from "@/lib/db/npcs";
import { textKey } from "@/lib/language/text-logic";
import { tableNote } from "@/lib/dm/between-io";
import { heardKey, namesHeard } from "@/lib/dm/cast-logic";
import { publishEphemeral } from "@/lib/events";
import { asTheyLie } from "@/lib/overworld/filing-logic";
import { placeTree } from "@/lib/overworld/places";
import { listShops } from "@/lib/db/shops";
import { hearPlaces } from "@/lib/world/place-changes";
import { peopleNow } from "@/lib/world/people-now";
import { arrivalNewsLine, freshNews, NEWS_FROM_ELSEWHERE, newsArrival, newsLineText, newsStands, overtakenPlaceNews, seenHere, sharedNewsLine, newsFeed, newsHeardOnArrival, untoldNews, wordReaches, type NewsFact, type NewsItem, type NewsPlace } from "@/lib/world/news-logic";

// Word around town, the rim (src/lib/world/news-logic.ts): what a seat's news
// view reads, what an arrival lets the party hear, and the GM letting the
// party hear one piece. Zero model calls: the party hears by code, and the
// facts it hears reach the storyteller the way every party fact does.

function asNews(fact: WorldFact): NewsFact {
  return {
    id: fact.id,
    category: fact.category,
    subject: fact.subject,
    fact: fact.fact,
    knownBy: fact.knownBy,
    news: Boolean(fact.news),
    heardAt: fact.news?.heardAt ?? "",
    createdAt: fact.createdAt,
    status: fact.status,
  };
}

// A fact's subject is stored folded ("millbrook"); the feed names the place,
// the person or the faction as the table spells them.
export function newsForSeat(campaignId: string, secrets: boolean): NewsItem[] {
  const factionNames = listFactions(campaignId).map((faction) => faction.name);
  const spelled = new Map<string, string>();
  for (const name of [...listLocations(campaignId).map((place) => place.name), ...listNpcs(campaignId).map((npc) => npc.name), ...factionNames]) {
    spelled.set(textKey(name), name);
  }
  return newsFeed(listNewsFacts(campaignId).map(asNews), { secrets, factionNames }).map((item) => ({
    ...item,
    subject: spelled.get(textKey(item.subject)) ?? item.subject,
  }));
}

// The bigger places a place is part of, the nearest first.
function placesAbove(places: readonly CampaignLocation[], tree: ReturnType<typeof placeTree>, id: string): CampaignLocation[] {
  const above: CampaignLocation[] = [];
  for (let at = tree.parentOf.get(id); at; at = tree.parentOf.get(at)) {
    above.push(...places.filter((place) => place.id === at));
  }
  return above;
}

function announce(campaignId: string) {
  publishEphemeral(campaignId, "facts_updated", {});
  publishEphemeral(campaignId, "news_updated", { at: Date.now() });
}

// A place as the news reads it (news-logic.ts wordReaches): its own kind, and
// the kinds and shops of the settlement it belongs to.
function newsPlaceOf(campaignId: string, places: readonly CampaignLocation[], location: CampaignLocation): NewsPlace {
  const tree = placeTree([...places]);
  const top = tree.topOf(location.id);
  const ids = new Set([top, ...tree.descendantsOf(top)]);
  const members = places.filter((place) => ids.has(place.id));
  const names = new Set(members.map((place) => textKey(place.name)));
  return {
    // The row passed in may be newer than the list (a kind stored a line ago).
    kind: location.ambience?.bed || null,
    isPart: top !== location.id,
    treeKinds: members.map((place) => (place.id === location.id ? location.ambience?.bed : place.ambience?.bed) || null),
    treeHasShop: listShops(campaignId).some((shop) => (shop.locationId ? ids.has(shop.locationId) : Boolean(textKey(shop.locationName)) && names.has(textKey(shop.locationName)))),
  };
}

// Whether word from elsewhere can reach the party where it stands: what a
// world spark waits for (src/lib/dm/world-tick.ts). A party that is nowhere
// yet is taken to be among people, as a place with no kind is.
export function wordReachesParty(campaignId: string): boolean {
  const places = asTheyLie(listLocations(campaignId));
  const here = places.find((place) => place.isCurrent);
  return here ? wordReaches(newsPlaceOf(campaignId, places, here)) : true;
}

// The whole party walked into a place (src/lib/dm/turn-location.ts,
// move_party), after the place was filed under the bigger place it is part of
// and given its kind: read before that, every new room was a place of its own
// that "may be a town", and a table heard the fishing fleet's news in nine
// rooms under a lake (run of 2026-12-26). What has happened there it sees for
// itself, and the news about the place is theirs. Where people come and go,
// word from elsewhere has reached it too: the few latest pieces
// (news-logic.ts wordReaches, newsArrival). One chronicle line tells it.
// `fromId` is where the party came from.
// Returns what the party heard, in the words the table's line shows, so
// move_party's result hands it to the storyteller in the same turn.
//
// What happened to the very place they walk into, or a bigger one it is part
// of, is no word brought: they see it. It is known to them from then on, and
// returned apart (`seen`) for the storyteller to show. News the table has
// played past since it was written (news-logic.ts newsStands), and a change to
// a place that a later one undid, is never told.
export function hearNewsOnArrival(campaign: Campaign, location: CampaignLocation, fromId: string | null): { news: string[]; seen: string[] } {
  const places = asTheyLie(listLocations(campaign.id));
  const tree = placeTree(places);
  const from = fromId ? places.find((place) => place.id === fromId) : null;
  const arrival = newsArrival({
    sameSettlement: Boolean(from) && tree.topOf(from!.id) === tree.topOf(location.id),
    reachesHere: wordReaches(newsPlaceOf(campaign.id, places, location)),
    reachedBefore: Boolean(from) && wordReaches(newsPlaceOf(campaign.id, places, from!)),
  });
  const top = places.find((place) => place.id === tree.topOf(location.id)) ?? location;
  const parts = tree.descendantsOf(top.id).flatMap((id) => places.find((place) => place.id === id) ?? []);
  const here = [top.name, ...parts.map((part) => part.name)];
  // What the simulation moved off-screen does not tell the party of a faction
  // or a god kept from them: a die would give the author's secret away, not
  // the story. The GM reads it, and may let them hear it. Who holds a place is
  // for anyone who comes there to see.
  // The same for a person the table has neither met nor heard named: an
  // imported adventure's whole cast is on file, and its names are the story's
  // to bring up (src/lib/dm/cast-logic.ts).
  const unheard = [...listFactions(campaign.id).filter((faction) => faction.hidden), ...listCastNpcs(campaign.id).filter((npc) => !npc.metAt && !npc.heardAt)];
  const everything = listNewsFacts(campaign.id).map(asNews);
  const untold = everything.filter(untoldNews);
  const people = untold.length ? peopleNow(campaign.id) : [];
  const stale = [...untold.filter((fact) => !newsStands(fact, people)).map((fact) => fact.id), ...overtakenPlaceNews(everything)];
  retireUntoldNews(campaign.id, stale);
  const standing = [location.name, ...placesAbove(places, tree, location.id).map((place) => place.name)];
  const kept = everything.filter((fact) => !stale.includes(fact.id));
  const seen = markNewsHeard(campaign.id, seenHere(kept, standing).map((fact) => fact.id));
  const facts = kept
    .filter((fact) => !seen.includes(fact.id))
    .filter((fact) => fact.category === "location" || !namesHeard(unheard, [heardKey(newsLineText(fact.fact))]).length);
  const ids =
    arrival.elsewhere === "fresh"
      ? freshNews(facts).slice(0, NEWS_FROM_ELSEWHERE).map((fact) => fact.id)
      : newsHeardOnArrival(
          facts,
          // Inside one settlement nothing about the place itself is new to see.
          arrival.local ? { name: top.name, parentName: null, partNames: parts.map((part) => part.name) } : { name: "", parentName: null, partNames: [] },
          arrival.elsewhere === "latest" ? NEWS_FROM_ELSEWHERE : 0,
        );
  const heard = arrival.local || arrival.elsewhere !== "none" ? markNewsHeard(campaign.id, ids) : [];
  // The places this news was about are known now too, as is the one they
  // stand in.
  const told = facts.filter((fact) => heard.includes(fact.id) && fact.category === "location").map((fact) => fact.subject);
  hearPlaces(campaign.id, arrival.local ? [...here, ...told] : seen.length ? [...standing, ...told] : told);
  const lines = [...new Set(facts.filter((fact) => heard.includes(fact.id)).map((fact) => newsLineText(fact.fact)))];
  if (heard.length) {
    tableNote(campaign, arrivalNewsLine(top.name, lines), "cue-bell");
  }
  if (heard.length || seen.length || stale.length) {
    announce(campaign.id);
  }
  return { news: lines, seen: kept.filter((fact) => seen.includes(fact.id)).map((fact) => newsLineText(fact.fact)) };
}

// The GM lets the party hear one piece of news. Refused for anything that is
// not the world's untold news.
export function shareNews(campaign: Campaign, factId: string): { error: string } | null {
  const fact = getFactById(factId);
  if (!fact || fact.campaignId !== campaign.id || !fact.news) {
    return { error: "That is not a piece of news in this campaign." };
  }
  if (!markNewsHeard(campaign.id, [factId]).length) {
    return { error: "The party has already heard that." };
  }
  if (fact.category === "location") {
    hearPlaces(campaign.id, [fact.subject]);
  }
  // Said at the table, where the storyteller reads it next turn: marked
  // heard alone, it waited in GAME STATE, and on the default local model the
  // storyteller made up other news at the tavern and never told it, even
  // when a player asked about that very place (live run 2026-12-21).
  tableNote(campaign, sharedNewsLine(newsLineText(fact.fact)), "cue-bell");
  announce(campaign.id);
  return null;
}
