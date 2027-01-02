// How two groups stand with one another (the factions design, step 3; ruled
// in issue 1776: "The authored tie wins over how people feel, and 'nothing
// set' means 'use what the game works out'"): the pure half. A group is
// another's ally, its enemy, or nothing is set, and each side has its own
// answer.
//
// The authored tie is a World link between two entries of the Factions
// shelf, worded "allied with" or "enemy of": words the link editor has
// always offered. A link is both groups' stance unless its author ticked
// "One way", which makes it its own group's alone. Only a true link is a
// tie: common knowledge is the public one, a hidden truth the secret one,
// and the two may stand side by side (publicly allies, secretly enemies). A
// false belief is what the world thinks, not how they stand. "Friend of"
// and "rival of" stay plain facts.
//
// Where nobody wrote a tie, the table's own reading stands
// (place-credit-logic.ts tableTies): a war between the two, or how their
// people feel about one another.
//
// `standingOf` is the one answer to "what is the tie between these two
// groups". The game acts on the secret tie where there is one; what the
// world knows is the public tie or a war, and that alone makes an outlaw
// (outlaw-logic.ts).
//
// Pure, with relative imports only, so scripts/test-standing.mjs loads it
// directly; the rim is src/lib/world/law.ts.

import { textKey } from "../language/text-logic.ts";
import { PAST_NOTE_MAX, PAST_YEAR_MAX, isPast, liveWords, pastWords, type PastMark } from "../worldforge/formerly.ts";
import { parseRef } from "../worldforge/model.ts";

export const ALLIED_WITH = "allied with";
export const ENEMY_OF = "enemy of";
export const STANDING_WORDS: readonly string[] = [ALLIED_WITH, ENEMY_OF];

export type Stance = "ally" | "enemy";

type StandingLink = { id?: string; from: string; to: string; label: string; veracity: string; oneway?: boolean; partyKnows?: true; past?: PastMark };

// The stance a link's words name, or null for every other wording: a tie
// that has ended ("formerly allied with") is other words, so it names none.
export function stanceOfWords(label: string): Stance | null {
  const word = textKey(label);
  return word === ALLIED_WITH ? "ally" : word === ENEMY_OF ? "enemy" : null;
}

// Whether a link with these words between these two shelves is a tie the
// game reads. The World editor says so under such a link.
export function isStandingTie(label: string, fromShelf: string, toShelf: string): boolean {
  return stanceOfWords(label) !== null && fromShelf === "faction" && toShelf === "faction";
}

// One side's authored stance toward the other. `partyKnows`: the party has
// learned the link (WorldLink.partyKnows).
export type SideTie = { stance: Stance; partyKnows: boolean };
// What one group's side of a pair says: the tie the world knows of, and the
// secret one.
export type AuthoredTie = { open?: SideTie; hidden?: SideTie };

const groupId = (ref: string) => {
  const parsed = parseRef(ref);
  return parsed?.shelf === "faction" ? parsed.id : "";
};

// A link's two ends when it is a standing tie that counts: between two
// groups, so worded, true. Null for every other link.
function tieEnds(link: StandingLink): { from: string; to: string; stance: Stance } | null {
  const stance = stanceOfWords(link.label);
  if (!stance || link.veracity === "believed") return null;
  const from = groupId(link.from);
  const to = groupId(link.to);
  return from && to && from !== to ? { from, to, stance } : null;
}

const pairKey = (from: string, to: string) => `${from}|${to}`;

// Every authored stance of a world, by "<from id>|<to id>": that group's
// stance toward the other. A link speaks for its own group, and for the
// other too unless it is one way. Where two links speak for one side (a file
// may carry both; the editor ends the older), the group's own link is read
// before the other side's, and an enemy before an ally: a quarrel on record
// is not undone by a courtesy.
export function standingTies(links: readonly StandingLink[]): Map<string, AuthoredTie> {
  const best = new Map<string, { tie: SideTie; weight: number }>();
  const offer = (from: string, to: string, hidden: boolean, tie: SideTie, own: boolean) => {
    const key = `${pairKey(from, to)}|${hidden ? "h" : "o"}`;
    const weight = (own ? 0 : 2) + (tie.stance === "enemy" ? 0 : 1);
    const kept = best.get(key);
    if (!kept || weight < kept.weight) best.set(key, { tie, weight });
  };
  for (const link of links) {
    const ends = tieEnds(link);
    if (!ends) continue;
    const tie: SideTie = { stance: ends.stance, partyKnows: link.partyKnows === true };
    const hidden = link.veracity === "hidden";
    offer(ends.from, ends.to, hidden, tie, true);
    if (!link.oneway) offer(ends.to, ends.from, hidden, tie, false);
  }
  const ties = new Map<string, AuthoredTie>();
  for (const [key, { tie }] of best) {
    const pair = key.slice(0, -2);
    ties.set(pair, { ...ties.get(pair), ...(key.endsWith("|h") ? { hidden: tie } : { open: tie }) });
  }
  return ties;
}

export function authoredTie(ties: ReadonlyMap<string, AuthoredTie>, from: string, to: string): AuthoredTie | undefined {
  return ties.get(pairKey(from, to));
}

// What the table works out for a pair with no word from an author
// (place-credit-logic.ts tableTies). `war`: one besieged, took or razed a
// place that was the other's; `warHeard`: the party has heard of it.
// `people`: how their people feel about one another, all added up.
export type WorkedTie = { war: boolean; warHeard: boolean; people: Stance | null };

export const NOTHING_WORKED: WorkedTie = { war: false, warHeard: false, people: null };

export type Standing = {
  // What the game goes by: the secret tie, else the public one, else what
  // the table works out.
  acts: Stance | null;
  // What the world knows: the public tie, else a war. Never a secret tie and
  // never a grudge between their people.
  open: Stance | null;
  // The game goes by a tie the world does not know of.
  secret: boolean;
  // The party knows what `open` rests on: the link is marked as one it has
  // learned, or it has heard of the war.
  partyKnows: boolean;
};

// One group's standing toward another: the answer every reader of a tie
// between groups asks for. An authored tie wins over what the table works
// out, on the side it speaks for.
export function standingOf(tie: AuthoredTie | undefined, worked: WorkedTie = NOTHING_WORKED): Standing {
  const workedOpen: Stance | null = worked.war ? "enemy" : null;
  const open = tie?.open?.stance ?? workedOpen;
  const acts = tie?.hidden?.stance ?? tie?.open?.stance ?? workedOpen ?? worked.people;
  return {
    acts,
    open,
    secret: Boolean(tie?.hidden) && tie?.hidden?.stance !== open,
    partyKnows: tie?.open ? tie.open.partyKnows || (open === "enemy" && worked.war && worked.warHeard) : worked.war && worked.warHeard,
  };
}

// ---- one tie per side ----

// The sides a link speaks for: "<from>|<to>" for its own group, and the
// other way round too unless it is one way.
function sidesOf(link: StandingLink): string[] {
  const ends = tieEnds(link);
  if (!ends) return [];
  return [pairKey(ends.from, ends.to), ...(link.oneway ? [] : [pairKey(ends.to, ends.from)])];
}

// The world's links after one was saved in the editor ("One public tie per
// pair, and a new one ends the old"): every other live standing tie of the
// same kind of knowledge (public with public, secret with secret) that
// speaks for a side the saved one speaks for and says otherwise has ended,
// and is kept as history ("formerly allied with"). One that says the same is
// left: an older world often has the enmity on both groups' pages, and two
// enemies are not "formerly enemies" because one page was touched. A secret tie beside a public one is left
// standing: that is the point of it. `links` already holds the saved link.
export function standingSaved<L extends StandingLink & { id: string }>(links: readonly L[], saved: L): L[] {
  const sides = new Set(sidesOf(saved));
  const stance = stanceOfWords(saved.label);
  if (!sides.size) return [...links];
  return links.map((link) => {
    if (link.id === saved.id || link.veracity !== saved.veracity || stanceOfWords(link.label) === stance || !sidesOf(link).some((side) => sides.has(side))) return link;
    return { ...link, label: pastWords(link.label) };
  });
}

// ---- a war at the table ----

const year = (when: string) => when.trim().slice(0, PAST_YEAR_MAX);

// The world's links after one group made war on another at a table (it
// besieged, took or razed a place that was the other's): every live true
// "allied with" between the two, whichever way it points and whether or not
// the world knew of it, has ended. It is kept as "formerly allied with",
// with when it ended and why. A false belief is no tie and is left as it
// is. `ended`: how many ties that was; none leaves the list as it came.
export function linksAfterWar<L extends StandingLink>(links: readonly L[], a: string, b: string, when: string, why: string): { links: L[]; ended: number; endedIds: string[] } {
  let ended = 0;
  const endedIds: string[] = [];
  const next = links.map((link) => {
    const ends = tieEnds(link);
    if (!ends || ends.stance !== "ally" || !((ends.from === a && ends.to === b) || (ends.from === b && ends.to === a))) return link;
    ended += 1;
    if (link.id) endedIds.push(link.id);
    const past: PastMark = { ...(year(when) ? { until: year(when) } : {}), ...(why.trim() ? { note: why.trim().slice(0, PAST_NOTE_MAX) } : {}) };
    return { ...link, label: pastWords(link.label), ...(Object.keys(past).length ? { past } : {}) };
  });
  return { links: ended ? next : [...links], ended, endedIds };
}

// An alliance a deed of play ended, as it was before the deed.
function standingAgain<L extends StandingLink>(link: L): L {
  const before = { ...link, label: liveWords(link.label) };
  delete before.past;
  return before;
}
const endedAlly = (link: StandingLink, ids: ReadonlySet<string>) => Boolean(link.id && ids.has(link.id) && isPast(link.label) && stanceOfWords(liveWords(link.label)) === "ally");

// The links as a party that has not heard of the deeds behind `ids` knows
// them: the alliance still stands, as a town razed in secret still reads as
// the town they knew (place-state-logic.ts placeStateForSeat).
export function linksBeforeNews<L extends StandingLink>(links: readonly L[], ids: ReadonlySet<string>): L[] {
  return ids.size ? links.map((link) => (endedAlly(link, ids) ? standingAgain(link) : link)) : [...links];
}

// The links once the deeds that ended `ids` are undone (a turn taken back, a
// chapter rewound): each alliance stands again, unless a tie written since
// speaks for one of its sides. A link its author has reopened, reworded or
// deleted since is left as they left it.
export function linksAfterUndo<L extends StandingLink>(links: readonly L[], ids: ReadonlySet<string>): { links: L[]; revived: number } {
  const taken = new Set(links.flatMap((link) => sidesOf(link).map((side) => `${link.veracity}|${side}`)));
  let revived = 0;
  const next = links.map((link) => {
    if (!endedAlly(link, ids)) return link;
    const again = standingAgain(link);
    if (sidesOf(again).some((side) => taken.has(`${link.veracity}|${side}`))) return link;
    revived += 1;
    return again;
  });
  return { links: revived ? next : [...links], revived };
}

// ---- what is told ----

// A group's stance toward another, with the other's name: a row of what its
// card and the storyteller are told.
export type StandingRow = { id: string; name: string; standing: Standing };

// What the storyteller is told on a group's line of another group in the
// scene: "enemy of X", "allied with X", and where the game goes by a tie
// the world does not know of, "secretly enemy of X", with the face they show
// beside it ("openly allied with X, secretly its enemy"): told the secret
// alone, a storyteller plays two open allies as open enemies. "" with nothing
// set.
// `forTable`: the words are read by the players too, so only what the party
// knows of what the world knows.
export function standingSaid(row: StandingRow, forTable = false): string {
  const words = (stance: Stance) => `${stance === "ally" ? ALLIED_WITH : ENEMY_OF} ${row.name}`;
  if (forTable) return row.standing.open && row.standing.partyKnows ? words(row.standing.open) : "";
  if (!row.standing.acts) return "";
  if (!row.standing.secret) return words(row.standing.acts);
  return row.standing.open ? `openly ${words(row.standing.open)}, secretly its ${row.standing.acts}` : `secretly ${words(row.standing.acts)}`;
}

// What a group's entry shows of how it stands (world-forge.ts
// worldEntities): its allies and enemies as the world knows them, the ones
// only the game knows, and where it is outlawed or welcome. Each part is
// there only when it has something to say.
export function standingFacts(input: {
  rows: readonly StandingRow[];
  // Lands an "outlawed in" or "welcome in" link names, by name.
  outlawedIn: readonly string[];
  welcomeIn: readonly string[];
  secretlyOutlawedIn: readonly string[];
  secretlyWelcomeIn: readonly string[];
  // Rulers that publicly count it an enemy: it is outlawed wherever they rule.
  outlawedUnder: readonly string[];
}): Record<string, string> {
  const names = (pick: (standing: Standing) => boolean) => input.rows.filter((row) => pick(row.standing)).map((row) => row.name).join(", ");
  const facts: Record<string, string> = {
    allies: names((standing) => (standing.secret ? standing.open : standing.acts) === "ally"),
    enemies: names((standing) => (standing.secret ? standing.open : standing.acts) === "enemy"),
    secretAllies: names((standing) => standing.secret && standing.acts === "ally"),
    secretEnemies: names((standing) => standing.secret && standing.acts === "enemy"),
    outlawedIn: input.outlawedIn.join(", "),
    outlawedUnder: input.outlawedUnder.join(", "),
    welcomeIn: input.welcomeIn.join(", "),
    secretlyOutlawedIn: input.secretlyOutlawedIn.join(", "),
    secretlyWelcomeIn: input.secretlyWelcomeIn.join(", "),
  };
  return Object.fromEntries(Object.entries(facts).filter(([, value]) => value));
}

// The same in sentences, from what the entry shows: for the readers that
// answer from a group's card alone, Ask and the storyteller's search_lore.
// `open` is what the world knows, `secret` what only the game does; either
// may be "".
export function standingSentences(table: Readonly<Record<string, unknown>> | undefined): { open: string; secret: string } {
  const said = (lead: string, key: string) => (table?.[key] ? `${lead} ${String(table[key])}.` : "");
  return {
    open: [said("Allied with", "allies"), said("Enemy of", "enemies"), said("Outlawed in", "outlawedIn"), said("Outlawed wherever these rule:", "outlawedUnder"), said("Welcome in", "welcomeIn")].filter(Boolean).join(" "),
    secret: [said("Allied with", "secretAllies"), said("Enemy of", "secretEnemies"), said("Outlawed in", "secretlyOutlawedIn"), said("Welcome in", "secretlyWelcomeIn")].filter(Boolean).join(" "),
  };
}
