// Whose culture someone is of (the factions design, step 5; ruled in the dev
// chat, 2026-12-29: "Culture: several, with one first. Same rule as
// allegiances"). The tie is a WorldForge link worded "culture is", from a
// Cast member or a group to a lore entry filed as a culture. Culture is how
// someone was raised: it carries no duty, so enemies can share one.
//
// One may have several; one is first, by the rule a group's "serves" ties
// follow (group-ties.ts): the link its author marked (`first`), and with
// none marked the culture that comes first by name. A tie counts when it is
// true: common knowledge or a hidden truth. A false belief is no tie.
//
// Whether the far end is filed as a culture, and of this table, is its
// row's to say: each caller passes `isCulture`. A god is no group that has
// a culture (it keeps no fighting style either): callers leave gods out.
//
// Pure, no "@/" imports. scripts/test-culture-ties.mjs drives it directly.
import { compareNames, textKey } from "../language/text-logic.ts";
import { parseRef, type WorldLink } from "./model.ts";

export const CULTURE_IS = "culture is";

type CultureLink = Pick<WorldLink, "from" | "to" | "label" | "veracity"> & { first?: true };

// Whether a link has the shape of the tie: so worded, true, from a Cast
// member or a group, to a lore entry. What only the rows know (that the
// entry is filed as a culture) is `isCulture`, asked by cultureTies.
export function cultureShape(link: CultureLink): boolean {
  if (link.veracity === "believed" || textKey(link.label) !== CULTURE_IS) return false;
  const from = parseRef(link.from)?.shelf;
  return (from === "npc" || from === "faction") && parseRef(link.to)?.shelf === "lore";
}

export type CultureTie = {
  // The culture's entry.
  to: string;
  first: boolean;
  // A hidden truth: real, and the world does not know.
  hidden: boolean;
};

// The cultures of one Cast member or group, the first leading, the rest by
// the culture's name; one tie to one culture, however many links say it.
export function cultureTies(links: readonly CultureLink[], ref: string, nameOf: (ref: string) => string, isCulture: (ref: string) => boolean): CultureTie[] {
  const own = links
    .filter((link) => link.from === ref && cultureShape(link) && isCulture(link.to))
    .sort((a, b) => compareNames(nameOf(a.to), nameOf(b.to)) || (a.to < b.to ? -1 : a.to > b.to ? 1 : 0));
  const lead = own.find((link) => link.first === true) ?? own[0];
  const seen = new Set<string>();
  const ties: CultureTie[] = [];
  for (const link of lead ? [lead, ...own] : []) {
    if (seen.has(link.to)) continue;
    seen.add(link.to);
    ties.push({ to: link.to, first: link === lead, hidden: link.veracity === "hidden" });
  }
  return ties;
}

// The first culture of the nearest in a line that names one: a group, then
// the groups it serves, nearest first (group-ties.ts servesChain). Null when
// none of them names a culture.
export function cultureOfLine(links: readonly CultureLink[], line: readonly string[], nameOf: (ref: string) => string, isCulture: (ref: string) => boolean): string | null {
  for (const ref of line) {
    const first = cultureTies(links, ref, nameOf, isCulture)[0];
    if (first) return first.to;
  }
  return null;
}

// Someone's cultures in words, for the storyteller's lore search: what the
// world knows, and apart from it what only the truth holds, which that
// reader marks as a secret. The first is said to be so where there are
// several. "" for a part with nothing in it.
export function culturesSaid(ties: readonly CultureTie[], nameOf: (ref: string) => string): { open: string; secret: string } {
  const said = (part: readonly CultureTie[]) =>
    part.length ? `${part.length === 1 ? "Culture" : "Cultures"}: ${part.map((tie) => `${nameOf(tie.to)}${tie.first && ties.length > 1 ? " (first)" : ""}`).join(", ")}.` : "";
  return { open: said(ties.filter((tie) => !tie.hidden)), secret: said(ties.filter((tie) => tie.hidden)) };
}
