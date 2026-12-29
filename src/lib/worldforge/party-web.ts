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

// ---- What a player is sent ----

// An entry the party knows, as their own web names it: its ref, and the name
// their projection already gives it (a lore entry's title, a place's, a
// faction's, a person's name). The shelf is read off the ref. Nothing else of
// the entry travels: no type, picture, field or note of the GM's document.
export type PartyEntry = { ref: string; name: string };
// A link as a player reads it: PartyLink without the rank, which a faction's
// own panel tells only the player it is about.
export type PlayerLink = Pick<PartyLink, "id" | "from" | "to" | "label" | "oneway">;
export type PartyWebAnswer = { entries: PartyEntry[]; links: PlayerLink[]; outlines: PartyOutline[]; ties: PartyTie[] };

// The entries of a player's world with the names it gives them.
export type PartyNamed = {
  lore: { entries: ReadonlyArray<{ id: string; title: string }> };
  places: ReadonlyArray<{ id: string; name: string }>;
  factions: ReadonlyArray<{ id: string; name: string }>;
  people: ReadonlyArray<{ id: string; name: string }>;
};

// The party's web as a player's own request is answered: partyWeb of the
// world, with each known entry named from the players' projection and from
// nowhere else. Built on the server; the document it is cut from never
// travels (src/app/api/campaigns/[campaignId]/world/party-web/route.ts).
export function partyWebAnswer(input: { entries: readonly string[]; links: readonly WorldLink[]; world: PartyNamed }): PartyWebAnswer {
  const names = new Map<string, string>();
  input.world.lore.entries.forEach((row) => names.set(refOf("lore", row.id), row.title));
  input.world.places.forEach((row) => names.set(refOf("location", row.id), row.name));
  input.world.factions.forEach((row) => names.set(refOf("faction", row.id), row.name));
  input.world.people.forEach((row) => names.set(refOf("npc", row.id), row.name));
  const web = partyWeb({ entries: input.entries, links: input.links, known: partyKnownRefs(input.world) });
  return {
    entries: web.entries.map((ref) => ({ ref, name: names.get(ref) ?? "" })),
    links: web.links.map((link) => ({ id: link.id, from: link.from, to: link.to, label: link.label, oneway: link.oneway })),
    outlines: web.outlines,
    ties: web.ties,
  };
}

// ---- How a party's web is drawn ----

// The most blank rings one web draws.
const RINGS_MAX = 60;
// The entries the party knows that no link they know touches stand in rows
// under the web, not in it: with nothing pulling them together a layout
// throws them to its walls. So many in all; `more` counts the rest.
const LOOSE_MAX = 24;

// What to draw of a party's web, for the GM's switch and the players' own
// view alike. `entries`: the known entries on show, in order (the whole web,
// or the neighbourhood of the one it is centred on). `links`: the drawn
// links among them. `whole`: not centred, so loose entries get their rows.
export function partyDrawing(input: { entries: readonly string[]; links: ReadonlyArray<{ from: string; to: string }>; ties: readonly PartyTie[]; whole: boolean }): {
  nodes: string[];
  ties: PartyTie[];
  loose: string[];
  more: number;
} {
  const set = new Set(input.entries);
  const reaching = input.ties.filter((tie) => set.has(tie.from));
  const rings = [...new Set(reaching.map((tie) => tie.to))].slice(0, RINGS_MAX);
  const ringed = new Set(rings);
  const ties = reaching.filter((tie) => ringed.has(tie.to));
  const tied = new Set([...input.links.filter((link) => set.has(link.from) && set.has(link.to)), ...ties].flatMap((edge) => [edge.from, edge.to]));
  const untied = input.whole ? input.entries.filter((ref) => !tied.has(ref)) : [];
  const apart = new Set(untied);
  return {
    nodes: [...input.entries.filter((ref) => !apart.has(ref)), ...rings],
    ties,
    loose: untied.slice(0, LOOSE_MAX),
    more: Math.max(0, untied.length - LOOSE_MAX),
  };
}
