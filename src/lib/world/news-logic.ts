import { asSentence, clipText, textKey } from "../language/text-logic.ts";
import { GATHERING_SCENES, UNSETTLED_SCENES } from "../overworld/settlement.ts";

// Word around town (the living world, Dec 2026): the news the party has
// heard, and how word reaches them. Pure, so scripts/test-world-news.mjs
// loads it directly; the rim is src/lib/world/news.ts.
//
// News is a world fact marked as news (world_facts.news): a world arc's rung
// reached, an NPC's goal won or rivalry settled, a faction gaining or losing
// ground, a place changing hands, an NPC changing sides. The world writes
// each as the GM's secret (known_by "dm"). The party hears it by code, never
// by a model remembering to say so: arriving at a settlement brings the news
// about that place and the latest news from elsewhere, and the GM can let
// the party hear any of it from the news view.

export type NewsFact = {
  id: string;
  category: string;
  subject: string;
  fact: string;
  // "party", "dm", "storyteller" or a list of character ids (fact-logic.ts).
  knownBy: unknown;
  news: boolean;
  // When the party heard it; "" while it is still the GM's.
  heardAt: string;
  createdAt: string;
  status: string;
};

export type NewsKind = "place" | "people" | "faction" | "world";

export type NewsItem = {
  id: string;
  kind: NewsKind;
  subject: string;
  text: string;
  // The party has heard it. A player's feed holds only these.
  heard: boolean;
  // Newest first by this: when it was heard, or when it happened.
  at: string;
};

// How many items from elsewhere one arrival brings: enough that a town is
// worth asking around in, few enough that a day's walk is not a newspaper.
export const NEWS_FROM_ELSEWHERE = 3;

// A fact the world wrote as the GM's and that word could carry. The
// storyteller's own secrets and what one character alone knows never
// travel as news.
export function untoldNews(fact: NewsFact): boolean {
  return fact.news && fact.knownBy === "dm" && fact.status !== "retired";
}

function sameName(one: string, other: string): boolean {
  return Boolean(one) && textKey(one) === textKey(other);
}

// What arriving at a settlement lets the party hear: every untold piece of
// news about the place itself (or the bigger place it is part of, or one of
// its parts), and the few latest from elsewhere. Ids, place news first.
export function newsHeardOnArrival(
  facts: readonly NewsFact[],
  place: { name: string; parentName: string | null; partNames: readonly string[] },
  fromElsewhere = NEWS_FROM_ELSEWHERE,
): string[] {
  const names = [place.name, place.parentName ?? "", ...place.partNames].filter(Boolean);
  const untold = facts.filter(untoldNews).sort((one, other) => other.createdAt.localeCompare(one.createdAt));
  const local = untold.filter((fact) => names.some((name) => sameName(fact.subject, name)));
  const elsewhere = untold.filter((fact) => !local.includes(fact)).slice(0, Math.max(0, fromElsewhere));
  return [...local, ...elsewhere].map((fact) => fact.id);
}

function kindOf(fact: NewsFact, factionKeys: Set<string>): NewsKind {
  if (fact.category === "location") return "place";
  if (fact.category === "npc") return "people";
  if (factionKeys.has(textKey(fact.subject))) return "faction";
  return "world";
}

// The world writes its news for the GM ("Off-screen, the Iron Hand ...");
// the party reads what happened, not where it happened from.
export function newsText(fact: string): string {
  const told = fact.replace(/^Off-screen,\s*/i, "");
  return told.charAt(0).toUpperCase() + told.slice(1);
}

// The feed a seat reads: news only, the party's or (for whoever runs the
// story) everything, newest first. A secret item says so, so the GM can let
// the party hear it.
export function newsFeed(
  facts: readonly NewsFact[],
  options: { secrets: boolean; factionNames?: readonly string[]; limit?: number },
): NewsItem[] {
  const factionKeys = new Set((options.factionNames ?? []).map(textKey));
  return facts
    .filter((fact) => fact.news && fact.status !== "retired")
    .filter((fact) => fact.knownBy === "party" || (options.secrets && fact.knownBy === "dm"))
    .map((fact) => ({
      id: fact.id,
      kind: kindOf(fact, factionKeys),
      subject: fact.subject,
      text: newsText(fact.fact),
      heard: fact.knownBy === "party",
      at: fact.knownBy === "party" && fact.heardAt ? fact.heardAt : fact.createdAt,
    }))
    .sort((one, other) => other.at.localeCompare(one.at) || one.id.localeCompare(other.id))
    .slice(0, options.limit ?? 60);
}

// An NPC card's "Lately": the latest news about them, by any name they go by.
export function lately(items: readonly NewsItem[], names: readonly string[], limit = 3): NewsItem[] {
  return items.filter((item) => names.some((name) => sameName(item.subject, name))).slice(0, limit);
}

// Where word from elsewhere can reach the party: among people who come and
// go. The place's own kind, the kinds of every place of the settlement it
// belongs to (its top place and all that place's parts), and whether a shop
// stands anywhere in that settlement.
export type NewsPlace = {
  kind: string | null;
  // The place is part of a bigger one.
  isPart: boolean;
  treeKinds: ReadonlyArray<string | null>;
  treeHasShop: boolean;
};

// Underground, in the wild, at sea or in a ruin nobody brings news, whatever
// town lies above. A street, a market, a harbour or a tavern has it. A
// building (a temple, a keep) or a place nobody gave a kind has it when it
// belongs to a settlement: some place of its tree is such a street, or a shop
// stands there. A place of its own with no kind and nothing said about its
// parts may be a town, so it has it, as before.
export function wordReaches(place: NewsPlace): boolean {
  if (place.kind && UNSETTLED_SCENES.includes(place.kind)) {
    return false;
  }
  if (place.kind && GATHERING_SCENES.includes(place.kind)) {
    return true;
  }
  if (place.treeHasShop || place.treeKinds.some((kind) => Boolean(kind) && GATHERING_SCENES.includes(kind as string))) {
    return true;
  }
  return !place.kind && !place.isPart && !place.treeKinds.some(Boolean);
}

// How a move brings the party to the news. From another place of its own,
// the party sees what happened here and, among people, hears the latest from
// elsewhere. Inside one settlement, coming up from where no word reaches (its
// cellars, its sewers) into its streets hears the latest too; a walk between
// two of its peopled places hears only what is newer than the last news the
// party heard, so the inn and the market do not each recite the backlog.
export type NewsArrival = { local: boolean; elsewhere: "latest" | "fresh" | "none" };

export function newsArrival(input: { sameSettlement: boolean; reachesHere: boolean; reachedBefore: boolean }): NewsArrival {
  if (!input.sameSettlement) {
    return { local: true, elsewhere: input.reachesHere ? "latest" : "none" };
  }
  if (!input.reachesHere) {
    return { local: false, elsewhere: "none" };
  }
  return { local: false, elsewhere: input.reachedBefore ? "fresh" : "latest" };
}

// The untold news written after the party last heard any: what a walk inside
// one settlement can still bring. All of it when the party has heard nothing
// yet.
export function freshNews(facts: readonly NewsFact[]): NewsFact[] {
  const lastHeard = facts.reduce((latest, fact) => (fact.heardAt > latest ? fact.heardAt : latest), "");
  return facts.filter((fact) => untoldNews(fact) && fact.createdAt > lastHeard);
}

// One piece as the table's line and the storyteller's note carry it.
export function newsLineText(fact: string): string {
  return asSentence(clipText(newsText(fact), 240));
}

// The one chronicle line an arrival writes when the party heard something:
// the news itself, in its own words. A line that only counted ("3 pieces of
// news") left the telling to the storyteller, who told none of it in a
// flooded hall, and the players never read what the line promised.
export function arrivalNewsLine(place: string, heard: readonly string[]): string {
  const head = heard.length === 1 ? `Word reaches you in ${place}:` : `Word reaches you in ${place}, ${heard.length} pieces of news:`;
  return `${head} ${heard.join(" ")}`;
}

// The table's line when the GM lets the party hear one piece: the news in
// its own words, since no tool result carries it to the storyteller the way
// move_party's carries an arrival's.
export function sharedNewsLine(text: string): string {
  return `Word reaches you: ${text}`;
}
