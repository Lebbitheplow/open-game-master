// The two ties between groups that the game reads (the factions design,
// step 1; ruled in the dev chat, 2026-12-29: "Belonging: yes, but three
// kinds: serves (takes orders), member of (an alliance, no orders), and
// plain facts"). Both are WorldForge links between two entries of the
// Factions shelf, worded "serves" and "member of": words the link editor
// has always offered, so a world that already says "the Reed Clan serves
// the River Crown" says it to the game too. Every other wording stays a
// plain fact, read by nobody.
//
// A group may serve several; one is first. The first is the link its author
// marked (`first`), and with none marked the one whose served group comes
// first by name: a key that an export, an import and a campaign's copy all
// keep, where the order of rows and the ids do not.
//
// A tie counts when it is true: common knowledge or a hidden truth. A false
// belief ("the world thinks so, but it is not true") is no tie. What the
// server works out (an inherited fighting style) follows hidden ties too;
// what a person is shown goes through `shown`, which each caller cuts to
// what that person may know.
//
// Pure, no "@/" imports: the model's floor, the scripts and the browser all
// use the one reader. scripts/test-group-ties.mjs drives it directly.
import { compareNames, textKey } from "../language/text-logic.ts";
import { cultureShape } from "./culture-ties.ts";
import { parseRef, type WorldLink } from "./model.ts";

export const SERVES = "serves";
export const MEMBER_OF = "member of";

// How far up a chain of "serves first" anything is followed. No world needs
// a seventh overlord, and a cap bounds what one fight's start may read.
export const CHAIN_MAX = 6;

type TieLink = Pick<WorldLink, "from" | "to" | "label" | "veracity"> & { first?: true; partyKnows?: true; rank?: string };

export type GroupTie = {
  kind: "serves" | "member";
  // The group served, or the alliance belonged to.
  to: string;
  // Of a group's "serves" ties, the one it sits under. Never on "member".
  first: boolean;
  // A hidden truth: real, and the world does not know.
  hidden: boolean;
  partyKnows: boolean;
  // A "member of" tie's rank or title, as its link keeps it.
  rank: string;
};

const isGroup = (ref: string) => parseRef(ref)?.shelf === "faction";
// A link's words as its author wrote them, whatever the case.
export const servesWord = (label: string) => textKey(label) === SERVES;
// Two refs in the one order every reader gets: by name, then by the ref.
const inOrder = (nameOf: (ref: string) => string) => (a: string, b: string) => compareNames(nameOf(a), nameOf(b)) || (a < b ? -1 : a > b ? 1 : 0);

// Whether a link is one of the two ties: between two groups, so worded, true.
export function tieKind(link: TieLink): GroupTie["kind"] | null {
  if (link.veracity === "believed" || !isGroup(link.from) || !isGroup(link.to)) return null;
  return servesWord(link.label) ? "serves" : textKey(link.label) === MEMBER_OF ? "member" : null;
}

const byName = (nameOf: (ref: string) => string) => (a: { to: string }, b: { to: string }) => inOrder(nameOf)(a.to, b.to);

// A group's ties, the one it serves first leading, the rest by the other
// group's name. `shown`: which links this reader may know of; left out, all.
export function groupTies(links: readonly TieLink[], ref: string, nameOf: (ref: string) => string, shown: (link: TieLink) => boolean = () => true): GroupTie[] {
  const own = links.filter((link) => link.from === ref && tieKind(link) && shown(link));
  const serves = own.filter((link) => tieKind(link) === "serves").sort(byName(nameOf));
  const lead = serves.find((link) => link.first === true) ?? serves[0];
  const seen = new Set<string>();
  const ties: GroupTie[] = [];
  for (const link of [...(lead ? [lead] : []), ...serves, ...own.filter((entry) => tieKind(entry) === "member").sort(byName(nameOf))]) {
    const kind = tieKind(link);
    // One tie of a kind to one group, however many links say it.
    if (!kind || seen.has(`${kind}|${link.to}`)) continue;
    seen.add(`${kind}|${link.to}`);
    ties.push({ kind, to: link.to, first: link === lead, hidden: link.veracity === "hidden", partyKnows: link.partyKnows === true, rank: kind === "member" ? (link.rank ?? "") : "" });
  }
  return ties;
}

// The group a group serves first, or null for an independent one.
export function servesFirst(links: readonly TieLink[], ref: string, nameOf: (ref: string) => string, shown?: (link: TieLink) => boolean): string | null {
  return groupTies(links, ref, nameOf, shown).find((tie) => tie.first)?.to ?? null;
}

// The groups above a group by "serves first", nearest first. It ends at an
// independent group, at one already passed (a loop: A serves B serves A),
// and after CHAIN_MAX steps. "Member of" is never followed: an alliance
// gives no orders.
export function servesChain(links: readonly TieLink[], ref: string, nameOf: (ref: string) => string, shown?: (link: TieLink) => boolean): string[] {
  const chain: string[] = [];
  const passed = new Set([ref]);
  for (let at = servesFirst(links, ref, nameOf, shown); at && !passed.has(at) && chain.length < CHAIN_MAX; at = servesFirst(links, at, nameOf, shown)) {
    chain.push(at);
    passed.add(at);
  }
  return chain;
}

export type TreeRow = { ref: string; depth: number };

// The groups as a tree by who serves whom first: an independent group at
// the top, each of the rest under the one it serves first, brothers by
// name. `refs` is every group this reader is shown; a group whose first
// tie leads to one not among them sits at the top, as an independent one
// does, with nothing to say it has an overlord.
// A loop has no top of its own: the member that comes first by name is
// taken as one, so each group of it shows once and the walk ends.
// `rankOf`: an order that comes before the name (the shelf's: widest reach
// first), for the tops and for brothers alike.
export function groupTree(refs: readonly string[], links: readonly TieLink[], nameOf: (ref: string) => string, shown?: (link: TieLink) => boolean, rankOf: (ref: string) => number = () => 0): TreeRow[] {
  const listed = new Set(refs);
  const order = [...refs].sort((a, b) => rankOf(a) - rankOf(b) || inOrder(nameOf)(a, b));
  const above = new Map<string, string>();
  for (const ref of order) {
    const first = servesFirst(links, ref, nameOf, shown);
    if (first && listed.has(first)) above.set(ref, first);
  }
  const under = new Map<string, string[]>();
  for (const ref of order) {
    const parent = above.get(ref);
    if (parent) under.set(parent, [...(under.get(parent) ?? []), ref]);
  }
  const rows: TreeRow[] = [];
  const placed = new Set<string>();
  const place = (ref: string, depth: number) => {
    if (placed.has(ref)) return;
    placed.add(ref);
    rows.push({ ref, depth });
    for (const child of under.get(ref) ?? []) place(child, depth + 1);
  };
  // Groups that serve in a circle have no top of their own: of each circle
  // the first by name is taken as one, and the rest of it, with whoever
  // serves them, falls under that one.
  const tops = new Set<string>();
  const circled = new Set<string>();
  for (const ref of order) {
    if (circled.has(ref)) continue;
    const circle = [ref];
    let at = above.get(ref);
    for (; at && at !== ref && circle.length <= order.length; at = above.get(at)) circle.push(at);
    if (at !== ref) continue;
    tops.add(ref);
    for (const member of circle) circled.add(member);
  }
  for (const ref of order) {
    if (!above.has(ref) || tops.has(ref)) place(ref, 0);
  }
  return rows;
}

// A group's tie as the Factions shelf reads it: the other group by id and
// name. `hidden` goes to whoever steers the story alone.
export type TieView = { kind: GroupTie["kind"]; id: string; name: string; first: boolean; rank: string; hidden?: true };

// The Factions shelf for one reader: the tree, and each group's ties.
// `groups` is every group that reader is shown. Whoever steers the story
// reads every true tie. A player reads the ties the party knows: common
// knowledge, marked "the party knows" at the table (knowing both ends is
// not knowing the tie, as on the party's web: src/lib/worldforge/
// party-web.ts), and between two groups they are shown. So a group whose
// overlord is a hidden truth, or one nobody has told the party of, sits at
// the top with no tie on its card: an independent group, for all they know.
// `rank`: a group's place before its name, read for whoever steers the
// story alone: a player's shelf is by name, so its order says nothing of a
// size they are not told.
export function groupShelf(groups: ReadonlyArray<{ id: string; name: string; rank?: number }>, links: readonly TieLink[], dm: boolean): { tree: Array<{ id: string; depth: number }>; ties: Record<string, TieView[]> } {
  const names = new Map(groups.map((group) => [`faction:${group.id}`, group.name]));
  const nameOf = (ref: string) => names.get(ref) ?? "";
  const shown = (link: TieLink) => names.has(link.from) && names.has(link.to) && (dm || (link.veracity === "known" && link.partyKnows === true));
  const ties: Record<string, TieView[]> = {};
  for (const group of groups) {
    const own = groupTies(links, `faction:${group.id}`, nameOf, shown);
    if (own.length) ties[group.id] = own.map((tie) => ({ kind: tie.kind, id: tie.to.slice("faction:".length), name: nameOf(tie.to), first: tie.first, rank: tie.rank, ...(dm && tie.hidden ? { hidden: true as const } : {}) }));
  }
  const ranks = new Map(groups.map((group) => [`faction:${group.id}`, dm ? (group.rank ?? 0) : 0]));
  const tree = groupTree([...names.keys()], links, nameOf, shown, (ref) => ranks.get(ref) ?? 0).map((row) => ({ id: row.ref.slice("faction:".length), depth: row.depth }));
  return { tree, ties };
}

// Of which of its kind a link may be first: the groups a group serves, or
// someone's cultures (culture-ties.ts). Null for every other link.
function firstKind(link: TieLink): "serves" | "culture" | null {
  return tieKind(link) === "serves" ? "serves" : cultureShape(link) ? "culture" : null;
}

// The world's links with one saved in the editor. One group is served first,
// and one culture is first: marking this link takes the mark off the others
// of its kind from the same entry, and leaves the mark of the other kind
// alone. Only a tie that counts can be first, so a link saved as a false
// belief keeps no mark and leaves the one the game reads where it is.
export function linksWith<L extends TieLink & { id: string }>(links: readonly L[], saved: L): L[] {
  const kind = saved.first === true ? firstKind(saved) : null;
  const other = kind === "serves" ? "culture" : "serves";
  const rest = links.filter((link) => link.id !== saved.id);
  return [...(kind ? rest.map((link) => (link.first && link.from === saved.from && firstKind(link) !== other ? withoutFirst(link) : link)) : rest), saved.first && !kind ? withoutFirst(saved) : saved];
}

// A link with its "served first" mark taken off: another was marked.
export function withoutFirst<L extends { first?: true }>(link: L): L {
  return Object.fromEntries(Object.entries(link).filter(([key]) => key !== "first")) as L;
}
