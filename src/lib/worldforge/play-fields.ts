import { parseRef, type Shelf, type Veracity, type WorldDoc, type WorldLink } from "@/lib/worldforge/model";

// The two places a World link and play's own columns say the same thing
// about a Cast member (audit finding WF-12): which faction they belong to
// ("member of") and where they live ("lives in", "located in"). Play reads
// the Cast's columns, not the links, so a link alone changes nothing at the
// table. Here each such link is set beside the column as a proposal, with
// what applying it would do; nothing is copied until the author picks one
// (src/lib/db/world-forge.ts applyPlayLink). Every other link stays story
// only. Pure.
//
// A place has the same two voices for the bigger place it lies in: the
// region map's "Part of" (the place's own column, which the map, the Codex
// and the storyteller read) and a "located in" link from the place to
// another place. They are adapted the same way ("parent"): play's value is
// shown on the place's entry beside what the link says, a link that agrees
// says so, one that differs says which of the two play goes by, and the
// author sets the link into play with one press. Nothing stored is moved.

export type PlayField = "faction" | "home" | "parent";

// A Cast member's columns, and a place's.
export const PLAY_FIELDS: PlayField[] = ["faction", "home"];
export const PLACE_FIELDS: PlayField[] = ["parent"];
export const ALL_PLAY_FIELDS: PlayField[] = [...PLAY_FIELDS, ...PLACE_FIELDS];

// The link words each column reads, and the shelf the link must reach. A
// faction's leader is one of its people (World Health counts them so), so
// "leads" is offered for the faction column as "member of" is, after it:
// an author who wrote both for two factions meant "member of" as the home.
export const PLAY_WORDS: Record<PlayField, readonly string[]> = {
  faction: ["member of", "leads"],
  home: ["lives in", "located in"],
  parent: ["located in"],
};

const TARGET: Record<PlayField, Shelf> = { faction: "faction", home: "location", parent: "location" };

// A link set beside the column:
// - "same": the column already says it.
// - "fills": the column is empty, and this would fill it.
// - "differs": the column says something else; applying it replaces that.
// - "false": a false belief. Play never takes it, because it is not true.
export type PlayState = "same" | "fills" | "differs" | "false";

export type PlayCandidate = {
  linkId: string;
  to: string;
  name: string;
  rank: string;
  // The link says they lead it ("leads"), not only that they belong.
  leads: boolean;
  veracity: Veracity;
  state: PlayState;
};

export type PlayAdapter = {
  field: PlayField;
  // What play uses now: the record it names ("" when the home is a place
  // name no World entry has), or null for nothing.
  current: { ref: string; name: string } | null;
  candidates: PlayCandidate[];
};

// The column a link speaks to, or null for a link that stays story only.
// `from` is the shelf the link starts on: a Cast member's by default, or a
// place's.
export function playFieldOf(label: string, shelf: Shelf | undefined, from: Shelf = "npc"): PlayField | null {
  const fields = from === "npc" ? PLAY_FIELDS : from === "location" ? PLACE_FIELDS : [];
  return fields.find((field) => PLAY_WORDS[field].includes(label) && TARGET[field] === shelf) ?? null;
}

// The links from one Cast member or place that could set this column.
function linksFor(doc: Pick<WorldDoc, "links">, fromRef: string, field: PlayField): WorldLink[] {
  const words = PLAY_WORDS[field];
  return doc.links
    .filter((link) => link.from === fromRef && words.includes(link.label) && parseRef(link.to)?.shelf === TARGET[field])
    .sort((a, b) => words.indexOf(a.label) - words.indexOf(b.label));
}

// The columns of one entry (a Cast member's two by default, a place's one
// with PLACE_FIELDS), for its page. A column no link speaks to is left out:
// there is nothing to review, and play's value shows with the rest.
export function playAdapters(
  doc: Pick<WorldDoc, "links">,
  npcRef: string,
  current: Partial<Record<PlayField, { ref: string; name: string } | null>>,
  names: ReadonlyMap<string, string>,
  fields: readonly PlayField[] = PLAY_FIELDS,
): PlayAdapter[] {
  const out: PlayAdapter[] = [];
  for (const field of fields) {
    const now = current[field] ?? null;
    const candidates = linksFor(doc, npcRef, field)
      .filter((link) => names.has(link.to))
      .map((link): PlayCandidate => ({
        linkId: link.id,
        to: link.to,
        name: names.get(link.to) ?? "",
        rank: link.rank,
        leads: link.label === "leads",
        veracity: link.veracity,
        state: link.veracity === "believed" ? "false" : !now ? "fills" : now.ref === link.to ? "same" : "differs",
      }));
    if (candidates.length) out.push({ field, current: now, candidates });
  }
  return out;
}

// Whether one link may set the column. A false belief never does; a
// hidden truth only when the author says to use the truth (`truth`).
export function playLink(doc: Pick<WorldDoc, "links">, npcRef: string, field: PlayField, linkId: string, truth: boolean): { link: WorldLink } | { error: string } {
  const link = linksFor(doc, npcRef, field).find((entry) => entry.id === linkId);
  if (!link) {
    return {
      error:
        field === "faction" ? "That is not one of their \"member of\" links to a faction."
        : field === "parent" ? "That is not one of this place's \"located in\" links to a place."
        : "That is not one of their links to a place they live.",
    };
  }
  if (link.veracity === "believed") return { error: "That link is a false belief, so play does not take it." };
  if (link.veracity === "hidden" && !truth) return { error: "That link is a hidden truth. Say to use the truth in play to apply it." };
  return { link };
}
