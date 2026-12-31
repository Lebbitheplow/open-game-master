import { LIMITS, linkFingerprint, withoutPartyMark, type WorldLink } from "@/lib/worldforge/model";

// Links brought in again by a second import of the same world (a WorldForge
// file, or another workshop copied over), merged with the links already
// here (docs/workshop-rulebook-audit-pr169.md F15). Each imported link
// remembers which source link it is and how that link read when it came in
// (WorldLink.importedFrom, importedAs), so:
//
//   - a source link not seen before is added;
//   - one that changed at the source (its truth, its rank, its direction,
//     its label) and was not touched here is updated to match;
//   - one changed here and not at the source keeps the local edit;
//   - one changed on both sides keeps the local edit and is reported as a
//     conflict to review;
//   - one the source dropped is removed if nobody changed it here, and
//     reported if somebody did.
//
// Whether the party knows a link is this table's own play: a link arrives
// unmarked whatever the source said of its own party, and a mark set here
// stands through every later import (it is no part of linkFingerprint, so
// it is neither a change to report nor one to overwrite).
//
// A source link that comes under another id than before is the same link when
// its ends and its words are, as they stand here or as they came in: a WorldForge file has no ids for links, so one
// is made for each, and a second link between the same two entries changes
// the first one's (worldforge/format.ts linksApart).
//
// A link imported before links carried their source is matched by its ends
// and label, and the source's reading wins (nobody can tell it was edited).
// Pure: the callers write the document.

export type LinkMerge = { links: WorldLink[]; added: number; updated: number; removed: number; conflicts: string[] };

const keyOf = (link: Pick<WorldLink, "from" | "to" | "label">) => `${link.from}|${link.to}|${link.label.toLowerCase()}`;

export function mergeImportedLinks(
  own: WorldLink[],
  incoming: WorldLink[],
  source: string,
  nameOf: (ref: string) => string = (ref) => ref,
  // Other names the same source went by: a WorldForge file was known by
  // its world's name before it carried an id of its own.
  formerly: string[] = [],
): LinkMerge {
  const links = own.map((link) => ({ ...link }));
  const conflicts: string[] = [];
  let added = 0;
  let updated = 0;
  let removed = 0;
  const describe = (link: WorldLink) => `${nameOf(link.from)} ${link.label} ${nameOf(link.to)}`;
  const sources = [source, ...formerly];
  const seen = new Set(incoming.map((theirs) => `${source}:${theirs.id}`));
  const known = new Set(incoming.flatMap((theirs) => sources.map((name) => `${name}:${theirs.id}`)));
  const renamed = (link: WorldLink) => sources.some((name) => link.importedFrom?.startsWith(`${name}:`)) && !known.has(link.importedFrom!);
  for (const theirs of incoming) {
    const from = `${source}:${theirs.id}`;
    const print = linkFingerprint(theirs);
    const mine =
      links.find((link) => link.importedFrom === from) ??
      links.find((link) => formerly.some((name) => link.importedFrom === `${name}:${theirs.id}`)) ??
      links.find((link) => renamed(link) && (keyOf(link) === keyOf(theirs) || link.importedAs?.startsWith(`${keyOf(theirs)}|`))) ??
      links.find((link) => !link.importedFrom && keyOf(link) === keyOf(theirs));
    // Its id now, so a local edit the source never answered is not taken
    // for a link the source dropped.
    if (mine) mine.importedFrom = from;
    if (!mine) {
      if (links.length >= LIMITS.links) continue;
      // Cut first: an id is held to 80 letters, and one cut back to a taken
      // id is a row the document drops.
      links.push({ ...withoutPartyMark(theirs), id: links.some((link) => link.id === theirs.id) ? `${theirs.id.slice(0, 70)}-${links.length}` : theirs.id, importedFrom: from, importedAs: print });
      added += 1;
      continue;
    }
    const local = linkFingerprint(mine);
    const untouched = !mine.importedAs || local === mine.importedAs;
    if (local === print) {
      mine.importedAs = print;
    } else if (untouched) {
      Object.assign(mine, {
        from: theirs.from,
        to: theirs.to,
        label: theirs.label,
        veracity: theirs.veracity,
        oneway: theirs.oneway,
        rank: theirs.rank,
        importedAs: print,
      });
      // Served first, as the source now says (group-ties.ts): a mark, so it
      // is set or gone, never false.
      if (theirs.first) mine.first = true;
      else delete mine.first;
      // And a past tie's years and note (formerly.ts), the same way.
      if (theirs.past) mine.past = { ...theirs.past };
      else delete mine.past;
      updated += 1;
    } else if (mine.importedAs !== print) {
      // Changed here and at the source: the local edit stands, said aloud.
      conflicts.push(`${describe(mine)}: changed here and in the import (which says ${theirs.veracity}${theirs.rank ? `, ${theirs.rank}` : ""}${theirs.oneway ? ", one way" : ""}); yours was kept.`);
    }
  }
  // What the source no longer has.
  const kept: WorldLink[] = [];
  for (const link of links) {
    if (link.importedFrom?.startsWith(`${source}:`) && !seen.has(link.importedFrom)) {
      if (!link.importedAs || linkFingerprint(link) === link.importedAs) {
        removed += 1;
        continue;
      }
      conflicts.push(`${describe(link)}: gone from the import, but changed here; yours was kept.`);
    }
    kept.push(link);
  }
  return { links: kept, added, updated, removed, conflicts };
}
