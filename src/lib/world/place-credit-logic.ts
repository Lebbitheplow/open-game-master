// Credit and blame for what happens to a place, and for a faction brought
// down (the living world, Dec 2026): the pure half. When the party, or
// characters of it, caused a place's change, the factions with a stake in the
// place hear of it and their regard moves by code: the one that lost it, the
// one that gained it, the one whose siege was broken. A god weighs the act
// the way it weighs a deed (src/lib/dm/faction-ranks-logic.ts
// deedStandingDelta), on each worshipper who did it. Nothing here asks a
// model anything: the storyteller or the GM says who did it, the table below
// says what that is worth, and src/lib/dm/faction-ranks.ts setStanding moves
// it, ranks and all.
//
// Pure, with relative imports only, so scripts/test-place-credit.mjs loads it
// directly; the rim is src/lib/world/place-credit.ts.

import type { DeedKind, DeedSeverity } from "../dm/companion-values-logic.ts";
import { textKey } from "../language/text-logic.ts";
import { ownerOf, type PlaceHistoryEntry, type PlaceState, type PlaceStateKind } from "./place-state-logic.ts";
import type { Stance, WorkedTie } from "./standing-logic.ts";

// One faction's regard moving for one act: how far, and the line the table
// reads for it ("took Millbrook from them").
// `secret`: the regard moves for a reason the world does not know (a tie
// kept hidden), so the party is told nothing of why.
export type Stake = { factionId: string; delta: number; why: string; secret?: true };

type Named = { id: string; name: string };

// The same reach as adjust_reputation and a deed: two steps at most for one
// act, however many ways it touched them.
const STEP_CAP = 2;

function gather(parts: ReadonlyArray<Stake | null>): Stake[] {
  const byFaction = new Map<string, Stake>();
  for (const part of parts) {
    if (!part || !part.factionId || !part.delta) continue;
    const kept = byFaction.get(part.factionId);
    // The heavier line is the one worth saying.
    byFaction.set(part.factionId, kept ? { factionId: part.factionId, delta: kept.delta + part.delta, why: Math.abs(part.delta) > Math.abs(kept.delta) ? part.why : kept.why } : part);
  }
  return [...byFaction.values()]
    .map((stake) => ({ ...stake, delta: Math.max(-STEP_CAP, Math.min(STEP_CAP, stake.delta)) }))
    .filter((stake) => stake.delta !== 0);
}

// Whose a place is (issue 1776: "A place belongs to whoever holds it, or if
// nobody does, to whoever rules it"): the faction holding it, else its
// ruler. `ruler` is the one the world knows of (ruler-logic.ts, an open
// tie or the kingdom's): a place ruled in secret is nobody's to the world,
// so taking it is no act against a group nobody knows is there.
export function placeOwner(state: PlaceState | null, history: readonly PlaceHistoryEntry[], ruler: Named | null = null): Named | null {
  return ownerOf(state, history) ?? ruler;
}

const stake = (faction: Named | null, delta: number, why: string): Stake | null => (faction?.id ? { factionId: faction.id, delta, why } : null);
const other = (faction: Named | null, than: Named | null): Named | null => (faction && faction.id !== (than?.id ?? "") ? faction : null);

// What a place's change is worth to each faction with a stake in it, when the
// party caused it. Harm that can be undone (a siege, a plague, people driven
// out) is one step; a place lost, razed or left in ruins is two, as is a
// place won or a siege lifted.
//
//   it is now held by F      F gained it (+2); whoever had it lost it (-2);
//                            a besieger lost the prize (-1)
//   besieged by F            the party fights F's war (+1); its owner (-1)
//   razed (for F) / ruined   its owner (-2); F, whose work it was (+1)
//   plagued / abandoned      its owner (-1)
//   at peace again           held by P before: P lost it (-2), and it is its
//                            ruler's again (+2)
//                            besieged by B before: B (-1), its owner (+2)
//                            anything else before: its owner has it back (+1)
//
// A garrison keeps a place for the one it serves, so whatever its people gain
// or lose there that ruler does too (`keptFor`).
export function placeStakes(
  place: string,
  before: PlaceState | null,
  history: readonly PlaceHistoryEntry[],
  change: { kind: PlaceStateKind | null; factionId?: string; factionName?: string },
  // Who openly rules the place: its owner while nobody holds it.
  ruler: Named | null = null,
  // The ruler the owner keeps the place for, where the owner is its garrison
  // and not the one who has it now.
  keptFor: Named | null = null,
): Stake[] {
  const stakes = ownStakes(place, before, history, change, ruler);
  const theirs = keptFor && keptFor.id !== change.factionId ? stakes.find((entry) => entry.factionId === placeOwner(before, history, ruler)?.id) : undefined;
  if (!keptFor || !theirs || stakes.some((entry) => entry.factionId === keptFor.id)) return stakes;
  return [...stakes, { ...theirs, factionId: keptFor.id, why: change.kind === null && before?.kind === "held" ? `drove their garrison out of ${place}` : theirs.why }];
}

function ownStakes(
  place: string,
  before: PlaceState | null,
  history: readonly PlaceHistoryEntry[],
  change: { kind: PlaceStateKind | null; factionId?: string; factionName?: string },
  ruler: Named | null,
): Stake[] {
  const owner = placeOwner(before, history, ruler);
  const behind: Named | null = change.factionId ? { id: change.factionId, name: change.factionName ?? "" } : null;
  const besieger: Named | null = before?.kind === "besieged" && before.factionId ? { id: before.factionId, name: before.factionName } : null;
  switch (change.kind) {
    case "held":
      return gather([
        stake(other(behind, owner), 2, `won ${place} for them`),
        stake(other(owner, behind), -2, `took ${place} from them`),
        stake(other(other(besieger, behind), owner), -1, `cost them ${place}, which they had under siege`),
      ]);
    case "besieged":
      return gather([stake(other(behind, owner), 1, `joined their siege of ${place}`), stake(other(owner, behind), -1, `laid siege to ${place}, which is theirs`)]);
    case "razed":
    case "ruined":
      return gather([
        stake(other(owner, behind), -2, `${change.kind === "razed" ? "razed" : "left in ruins"} ${place}, which was theirs`),
        stake(change.kind === "razed" ? other(behind, owner) : null, 1, `razed ${place} at their side`),
      ]);
    case "plagued":
      return gather([stake(owner, -1, `brought plague on ${place}, which is theirs`)]);
    case "abandoned":
      return gather([stake(owner, -1, `emptied ${place}, which is theirs`)]);
    case null:
      if (!before) return [];
      if (before.kind === "held") return gather([stake(owner, -2, `freed ${place} from them`), stake(other(ruler, owner), 2, `won ${place} back for them`)]);
      if (before.kind === "besieged") {
        return gather([stake(other(besieger, owner), -1, `broke their siege of ${place}`), stake(other(owner, besieger), 2, `lifted the siege of ${place}`)]);
      }
      return gather([stake(owner, 1, `set ${place} right again`)]);
  }
}

// The deed a god reads the act as, where it is one: freeing a place from a
// holder or a siege frees its people; razing, ruining or plaguing one is
// cruelty on the scale of a town. A hold, a siege and an emptied village are
// war and politics, which no god's list of deeds names.
export function placeDeed(before: PlaceState | null, kind: PlaceStateKind | null): { beat: DeedKind; severity: DeedSeverity } | null {
  if (kind === null) {
    return before && (before.kind === "held" || before.kind === "besieged") ? { beat: "freed_captives", severity: "serious" } : null;
  }
  if (kind === "razed" || kind === "ruined") return { beat: "cruelty", severity: "atrocity" };
  if (kind === "plagued") return { beat: "cruelty", severity: "serious" };
  return null;
}

// ---- a faction brought down ----

// A faction has fallen when its power is spent: the number the agency pass
// already reads to send its people looking for a new home
// (src/lib/dm/npc-allegiance-logic.ts).
export function hasFallen(power: number): boolean {
  return power <= 0;
}

// `ruler`: the faction that openly rules the place (placeOwner).
export type TiePlace = { state: PlaceState | null; history: readonly PlaceHistoryEntry[]; ruler?: Named | null };
export type TieNpc = { name: string; factionId: string; relations: ReadonlyArray<{ npcName: string; score: number }> };

// How sour or warm the people of two factions must be with one another, all
// their relations added up, before the factions themselves are enemies or
// allies: the grudge the agency pass breaks an NPC away over.
export const TIE_SCORE = 2;

const pair = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

// What the table works out between every two factions, read once from what
// it already holds (factions keep no list of either). A war: one took,
// besieged or razed a place that was the other's. And how their people feel
// about one another, every relation between them added up. Both are the
// pair's, the same from either side. `heard`: the party has heard of one of
// the deeds.
export type TableTies = { wars: ReadonlyMap<string, { heard: boolean }>; warmth: ReadonlyMap<string, number> };

// `sameSide`: whether one of two factions openly serves the other (src/lib/
// world/law.ts garrison). Holding a town for the one it serves is a garrison,
// not a town taken; a siege or a razing is war whoever serves whom.
export function tableTies(places: readonly TiePlace[], npcs: readonly TieNpc[], sameSide: (a: string, b: string) => boolean = () => false): TableTies {
  const wars = new Map<string, { heard: boolean }>();
  for (const place of places) {
    const sequence = [...place.history, ...(place.state ? [place.state] : [])];
    sequence.forEach((entry, index) => {
      if (!entry.kind || !entry.factionId || !["held", "besieged", "razed"].includes(entry.kind)) return;
      // Whose it was is kept with the deed (place-state-logic.ts against). A
      // deed from before that was kept is read by who rules there now.
      const owner = entry.against ?? placeOwner(null, sequence.slice(0, index), place.ruler ?? null);
      if (!owner?.id || owner.id === entry.factionId) return;
      if (!entry.against && entry.kind === "held" && sameSide(owner.id, entry.factionId)) return;
      const key = pair(owner.id, entry.factionId);
      wars.set(key, { heard: entry.heard || wars.get(key)?.heard === true });
    });
  }
  const factionOf = new Map(npcs.filter((npc) => npc.factionId).map((npc) => [textKey(npc.name), npc.factionId]));
  const warmth = new Map<string, number>();
  for (const npc of npcs) {
    if (!npc.factionId) continue;
    for (const relation of npc.relations) {
      const theirs = factionOf.get(textKey(relation.npcName));
      if (!theirs || theirs === npc.factionId) continue;
      const key = pair(npc.factionId, theirs);
      warmth.set(key, (warmth.get(key) ?? 0) + relation.score);
    }
  }
  return { wars, warmth };
}

// What that says of one pair, for the one reader of a tie between groups
// (standing-logic.ts standingOf). An enemy by deed is never also an ally by
// friendship.
export function workedTie(ties: TableTies, a: string, b: string): WorkedTie {
  const war = ties.wars.get(pair(a, b));
  const score = ties.warmth.get(pair(a, b)) ?? 0;
  const people: Stance | null = score <= -TIE_SCORE ? "enemy" : score >= TIE_SCORE && !war ? "ally" : null;
  return { war: Boolean(war), warHeard: war?.heard === true, people };
}

// A faction's enemies and allies as the table works them out. Enemies:
// whoever took, besieged or razed a place that was theirs, or whose place
// they did that to; and a faction whose people bear theirs a grudge. Allies:
// a faction whose people are bound to theirs.
export function factionTies(factionId: string, places: readonly TiePlace[], npcs: readonly TieNpc[]): { enemies: string[]; allies: string[] } {
  const ties = tableTies(places, npcs);
  const others = new Set<string>();
  for (const key of [...ties.wars.keys(), ...ties.warmth.keys()]) {
    const [a, b] = key.split("|");
    if (a === factionId) others.add(b);
    else if (b === factionId) others.add(a);
  }
  const enemies: string[] = [];
  const allies: string[] = [];
  for (const other of others) {
    const worked = workedTie(ties, factionId, other);
    if (worked.war || worked.people === "enemy") enemies.push(other);
    else if (worked.people === "ally") allies.push(other);
  }
  return { enemies, allies };
}

// What bringing a faction down is worth: what is left of it hates whoever
// did it, its enemies are glad of it, its allies are not.
// `views`: every other faction that counts the fallen one an ally or an
// enemy (standing-logic.ts standingOf, that faction's own view), and whether
// it does so in secret.
export function fallStakes(fallen: Named, views: ReadonlyArray<{ id: string; stance: Stance; secret: boolean }>): Stake[] {
  const secretly = (view: { secret: boolean }, made: Stake | null): Stake | null => (made && view.secret ? { ...made, secret: true } : made);
  return gather([
    stake(fallen, -2, "brought them down"),
    ...views.map((view) =>
      secretly(view, view.stance === "enemy" ? stake({ id: view.id, name: "" }, 1, `brought down ${fallen.name}, their enemy`) : stake({ id: view.id, name: "" }, -1, `brought down ${fallen.name}, their ally`)),
    ),
  ]);
}
