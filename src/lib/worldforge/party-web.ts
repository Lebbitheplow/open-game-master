// The web of what the party knows: the world's web cut down to the entries
// the players have received and the links the GM has marked as learned
// (WorldLink.partyKnows). Pure and free of "@/" imports, so
// scripts/test-party-web.mjs loads it directly.
//
// Which entries the party knows is not decided here. It is the players' own
// projection, "View as a player" (player-view-logic.ts playerWorld), turned
// into refs by partyKnownRefs: the lore they may read, the places on their
// map, the factions they have heard of, the people they have met or heard
// named. A secret is no entry of the web; one told in a lore entry is known
// through that entry.
//
// A link is drawn when both its ends are known and it is marked. Knowing
// Mira and knowing Ivo is not knowing they are married, so a link is never
// worked out from its ends.
//
// What partyWeb answers is fit to hand to a player as it stands, which is
// what the players' own view of this web will do: nothing in it names,
// types or points at an entry the party does not know, and a link says
// nothing of whether it is true (a false belief the party holds reads to
// them as any other link). The GM's view, which has the whole document,
// looks a link's truth up by its id.

import { refOf, withoutPartyMark, type Shelf, type WorldLink } from "./model.ts";

// The entries of a player's world, as playerWorld answers them.
export type PartyKnown = {
  lore: { entries: ReadonlyArray<{ id: string }> };
  places: ReadonlyArray<{ id: string }>;
  factions: ReadonlyArray<{ id: string }>;
  people: ReadonlyArray<{ id: string }>;
};

export function partyKnownRefs(world: PartyKnown): Set<string> {
  const refs = new Set<string>();
  const add = (shelf: Shelf, rows: ReadonlyArray<{ id: string }>) => rows.forEach((row) => refs.add(refOf(shelf, row.id)));
  add("lore", world.lore.entries);
  add("location", world.places);
  add("faction", world.factions);
  add("npc", world.people);
  return refs;
}

// A link the party knows, as it is drawn: no truth, and nothing of where an
// import brought it from.
export type PartyLink = Pick<WorldLink, "id" | "from" | "to" | "label" | "oneway" | "rank">;
// An entry the party does not know, one link beyond one they do: a blank
// ring. Its id is a number in the order the rings were found and is no ref
// (a view tells a ring from an entry by this list, never by reading the id);
// it has no name, type, shelf or picture to carry.
export type PartyOutline = { id: string };
// The line from a known entry to a ring: that something lies beyond, and no
// more (no words, no direction, no truth, and not whether it is marked).
export type PartyTie = { from: string; to: string };

export type PartyWeb = {
  // The world's entries the party knows, in the world's order.
  entries: string[];
  links: PartyLink[];
  outlines: PartyOutline[];
  ties: PartyTie[];
};

// `entries`: the refs of the world's entries (the caller leaves out any that
// should cast no ring). `known`: partyKnownRefs of the players' projection.
//
// A ring stands for an unknown entry tied to a known one by any link but a
// hidden truth nobody marked: the world itself does not know that tie, so
// even its outline would give it away. A marked link with one end unknown
// (the party knows Mira is married, not to whom) shows as the ring and its
// plain line, never with its words.
export function partyWeb(input: { entries: readonly string[]; links: readonly WorldLink[]; known: ReadonlySet<string> }): PartyWeb {
  const live = new Set(input.entries);
  const knows = (ref: string) => live.has(ref) && input.known.has(ref);
  const links: PartyLink[] = [];
  const rings = new Map<string, string>();
  const ties = new Map<string, PartyTie>();
  for (const link of input.links) {
    if (!live.has(link.from) || !live.has(link.to)) continue;
    const from = knows(link.from);
    const to = knows(link.to);
    if (from && to) {
      if (link.partyKnows) links.push({ id: link.id, from: link.from, to: link.to, label: link.label, oneway: link.oneway, rank: link.rank });
      continue;
    }
    if (from === to || (link.veracity === "hidden" && !link.partyKnows)) continue;
    const [near, far] = from ? [link.from, link.to] : [link.to, link.from];
    const ring = rings.get(far) ?? `beyond:${rings.size + 1}`;
    rings.set(far, ring);
    ties.set(`${near}|${ring}`, { from: near, to: ring });
  }
  return {
    entries: input.entries.filter(knows),
    links,
    outlines: [...rings.values()].map((id) => ({ id })),
    ties: [...ties.values()],
  };
}

// For the GM alone: the links between two entries the party knows, marked or
// not, that touch `ref`. These are the ones a mark would draw, which is what
// the GM's web offers to tick. Never part of what a player is sent.
export function partyLinksAt(ref: string, links: readonly WorldLink[], known: ReadonlySet<string>): WorldLink[] {
  return links.filter((link) => (link.from === ref || link.to === ref) && known.has(link.from) && known.has(link.to));
}

// How much of the world the party knows, for the GM's one line.
export function partyWebCount(input: { entries: readonly string[]; links: readonly WorldLink[] }, web: PartyWeb): { entries: number; ofEntries: number; links: number; ofLinks: number } {
  const live = new Set(input.entries);
  return {
    entries: web.entries.length,
    ofEntries: input.entries.length,
    links: web.links.length,
    ofLinks: input.links.filter((link) => live.has(link.from) && live.has(link.to)).length,
  };
}

// The same link with its mark set or taken off.
export function withPartyMark(link: WorldLink, on: boolean): WorldLink {
  return on ? { ...link, partyKnows: true } : withoutPartyMark(link);
}
