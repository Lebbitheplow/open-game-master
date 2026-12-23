import type { Campaign } from "@/lib/db/campaigns";
import { getFactById, listNewsFacts, markNewsHeard, type WorldFact } from "@/lib/db/facts";
import { listFactions } from "@/lib/db/factions";
import { listLocations, type CampaignLocation } from "@/lib/db/locations";
import { listNpcs } from "@/lib/db/npcs";
import { textKey } from "@/lib/language/text-logic";
import { tableNote } from "@/lib/dm/between-io";
import { heardKey, namesHeard } from "@/lib/dm/cast-logic";
import { publishEphemeral } from "@/lib/events";
import { placeTree } from "@/lib/overworld/places";
import { sceneHoldsSettlement } from "@/lib/overworld/settlement";
import { hearPlaces } from "@/lib/world/place-changes";
import { arrivalNewsLine, NEWS_FROM_ELSEWHERE, sharedNewsLine, newsFeed, newsHeardOnArrival, newsText, type NewsFact, type NewsItem } from "@/lib/world/news-logic";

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

function announce(campaignId: string) {
  publishEphemeral(campaignId, "facts_updated", {});
  publishEphemeral(campaignId, "news_updated", { at: Date.now() });
}

// The whole party walked into a place (src/lib/dm/turn.ts, move_party). What
// has happened there it sees for itself, and the news about the place is
// theirs. Where people live, word from elsewhere has reached it too: the few
// latest pieces. One chronicle line says so, when there was anything.
// `fromId` is where the party came from: a walk from the inn to the market
// of the same town is no arrival, and hears nothing new.
// Returns what the party heard, in the words the News shows, so move_party's
// result can hand it to the storyteller the one time it is heard: as party
// facts alone it waited for a later turn, and a live run's storyteller never
// told the town's news even when a player asked the barkeep for it.
export function hearNewsOnArrival(campaign: Campaign, location: CampaignLocation, fromId: string | null): string[] {
  const places = listLocations(campaign.id);
  const tree = placeTree(places);
  if (fromId && tree.topOf(fromId) === tree.topOf(location.id)) {
    return [];
  }
  const top = places.find((place) => place.id === tree.topOf(location.id)) ?? location;
  const parts = tree.descendantsOf(top.id).flatMap((id) => places.find((place) => place.id === id) ?? []);
  const here = [top.name, ...parts.map((part) => part.name)];
  const settled = sceneHoldsSettlement(location.ambience?.bed ?? top.ambience?.bed);
  // What the simulation moved off-screen does not tell the party of a faction
  // or a god kept from them: a die would give the author's secret away, not
  // the story. The GM reads it, and may let them hear it. Who holds a place is
  // for anyone who comes there to see.
  const unheard = listFactions(campaign.id).filter((faction) => faction.hidden);
  const facts = listNewsFacts(campaign.id)
    .map(asNews)
    .filter((fact) => fact.category === "location" || !namesHeard(unheard, [heardKey(`${fact.subject}\n${fact.fact}`)]).length);
  const ids = newsHeardOnArrival(facts, { name: top.name, parentName: null, partNames: parts.map((part) => part.name) }, settled ? NEWS_FROM_ELSEWHERE : 0);
  const heard = markNewsHeard(campaign.id, ids);
  // The places this news was about are known now too, as is the one they
  // stand in.
  const told = facts.filter((fact) => heard.includes(fact.id) && fact.category === "location").map((fact) => fact.subject);
  hearPlaces(campaign.id, [...here, ...told]);
  if (heard.length) {
    tableNote(campaign, arrivalNewsLine(top.name, heard.length), "cue-bell");
    announce(campaign.id);
  }
  return facts.filter((fact) => heard.includes(fact.id)).map((fact) => newsText(fact.fact).slice(0, 240));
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
  tableNote(campaign, sharedNewsLine(newsText(fact.fact).slice(0, 240)), "cue-bell");
  announce(campaign.id);
  return null;
}
