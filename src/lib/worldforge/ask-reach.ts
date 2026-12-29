import { typeFor, type WorldDoc, type WorldType } from "./model.ts";
import { canonAdmits, canonRank } from "./canon.ts";
import { mentionSegments } from "./text.ts";
import { entryLinks } from "./web.ts";
import type { DigestEntity } from "./forge.ts";
import { tokenize } from "../dm/fusion-logic.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";

// How far a question reaches past the passages that share its words
// (ask.ts). A search by words answers a question about one thing. It does
// not answer one about many: "list every faction and who leads it" matches
// the word "faction" in sixty passages and reads thirty of them, whichever
// scored best; "how is Mira tied to the Grey Lantern?" reads the two it
// names and never the smuggler who stands between them.
//
// So the entries a question spans are worked out from the world itself, not
// from how its words score:
//   - the entries it names (as before);
//   - a type it names ("factions", "every deity"): every entry of that type;
//   - two entries it names: the entries on the shortest chain of links that
//     joins them;
//   - the entries linked to one it names, read as that entry's page reads
//     its links (web.ts entryLinks).
// Ask reads the cards of those entries in a budget of their own, so what a
// plain search finds keeps the room it had. Pure, and the same question on
// the same world always reaches the same entries in the same order.

// How long a chain between two named entries may be, in links, and between
// how many of the entries a question names a chain is looked for.
export const REACH_HOPS = 4;
export const REACH_NAMED = 3;

export type AskKind = { type: WorldType; refs: string[] };

export type AskReach = {
  // The entries the question names, in the order it names them.
  named: string[];
  // The types it names, each with every entry of the type: settled ones
  // first, then in the world's order.
  kinds: AskKind[];
  // The entries between two it names, in the order the chain runs.
  between: string[];
  // The entries linked to one it names: each named entry's in turn, in the
  // order its page lists them.
  near: string[];
};

// Every link under each of its two ends, read once, so a world at its caps
// (4,000 entries, 8,000 links) is not read through again for every entry.
export function linksByEnd(links: WorldDoc["links"]): Map<string, WorldDoc["links"]> {
  const at = new Map<string, WorldDoc["links"]>();
  const put = (ref: string, link: WorldDoc["links"][number]) => {
    const list = at.get(ref);
    if (list) list.push(link);
    else at.set(ref, [link]);
  };
  for (const link of links) {
    put(link.from, link);
    if (link.to !== link.from) put(link.to, link);
  }
  return at;
}

// The shortest chain of links from one entry to another, as the entries
// strictly between them: [] when they are linked directly, null when no
// chain of REACH_HOPS links or fewer joins them. A link joins its two ends
// whichever of them wrote it. Breadth first in the world's own link order,
// so of two chains as short as each other the same one is always found.
function chainBetween(from: string, to: string, linksAt: ReadonlyMap<string, WorldDoc["links"]>, live: ReadonlySet<string>): string[] | null {
  const cameFrom = new Map<string, string>([[from, ""]]);
  let frontier = [from];
  for (let hop = 0; hop < REACH_HOPS && frontier.length; hop += 1) {
    const next: string[] = [];
    for (const at of frontier) {
      for (const link of linksAt.get(at) ?? []) {
        const other = link.from === at ? link.to : link.from;
        if (cameFrom.has(other) || !live.has(other)) continue;
        cameFrom.set(other, at);
        if (other === to) {
          const chain: string[] = [];
          for (let step = cameFrom.get(to)!; step !== from; step = cameFrom.get(step)!) chain.unshift(step);
          return chain;
        }
        next.push(other);
      }
    }
    frontier = next;
  }
  return null;
}

export function askReach(doc: WorldDoc, entities: DigestEntity[], question: string, language: TableLanguage): AskReach {
  const handles = entities.map((entity) => ({ ref: entity.ref, name: entity.name, aliases: entity.aliases }));
  const segments = mentionSegments(question, handles);
  const named = [...new Set(segments.filter((segment) => segment.ref).map((segment) => segment.ref!))];
  const asked = new Set(named);

  // A type is named when the question holds every word of its name, read
  // as the search reads words (stemmed, so "factions" names Faction). The
  // words of an entry's own name are not counted: "the Faction of Ash" is
  // an entry, not a request for every faction.
  const plain = segments.filter((segment) => !segment.ref).map((segment) => segment.text).join(" ");
  const said = new Set(tokenize(plain, language));
  const members = new Map<string, { type: WorldType; list: DigestEntity[] }>();
  for (const entity of entities) {
    const type = typeFor(doc, entity.shelf, entity.entry.typeId);
    const key = `${type.shelf}:${type.id}`;
    const known = members.get(key);
    if (known) known.list.push(entity);
    else members.set(key, { type, list: [entity] });
  }
  const kinds: AskKind[] = [];
  for (const { type, list } of members.values()) {
    const words = tokenize(type.name, language);
    if (!words.length || !words.every((word) => said.has(word))) continue;
    const order = list.map((entity, at) => ({ entity, at })).sort((a, b) => canonRank(a.entity.entry.canon) - canonRank(b.entity.entry.canon) || a.at - b.at);
    kinds.push({ type, refs: order.map(({ entity }) => entity.ref) });
  }

  // A chain or a neighbour is what the world holds to be so: an entry that
  // is retired joins nothing and is nobody's neighbour here. It is still
  // read when the question's own words find it.
  const live = new Set(entities.filter((entity) => canonAdmits(entity.entry.canon, "play")).map((entity) => entity.ref));
  const linksAt = linksByEnd(doc.links);
  const between: string[] = [];
  const ends = named.slice(0, REACH_NAMED);
  for (let a = 0; a < ends.length; a += 1) {
    for (let b = a + 1; b < ends.length; b += 1) {
      for (const ref of chainBetween(ends[a], ends[b], linksAt, live) ?? []) {
        if (!asked.has(ref) && !between.includes(ref)) between.push(ref);
      }
    }
  }
  const near: string[] = [];
  const seen = new Set([...named, ...between]);
  for (const ref of named) {
    const { rows, told } = entryLinks(ref, linksAt.get(ref) ?? [], (other) => live.has(other));
    for (const other of [...rows.flatMap((row) => row.links.map((item) => item.other)), ...told.map((link) => link.from)]) {
      if (seen.has(other)) continue;
      seen.add(other);
      near.push(other);
    }
  }
  return { named, kinds, between, near };
}
