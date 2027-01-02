// Where a group is outlawed (the factions design, step 3; ruled in the dev
// chat, 2026-12-29: "You're outlawed where the ruler is your enemy. An
// 'outlawed in' or 'welcome in' link overrides that for one land", and in
// issue 1776): the pure half. It is a word for the storyteller and a mark on
// the shelf. Nothing acts on it but a companion, who will not take the
// party's deeds to a ruler that has outlawed its own group (ruler-logic.ts
// lawRefusal).
//
// It is the ruler's view that counts, and only what the world knows: the
// ruler's public stance toward the group is "enemy" (standing-logic.ts
// Standing.open: an authored tie that is common knowledge, or a war between
// the two). A secret enmity outlaws nobody, and neither does a ruler the
// world does not know of or one whose power is spent.
//
// The author may say otherwise for one land: a World link from the group to
// a place, worded "outlawed in" or "welcome in". Only a true link counts. A
// hidden one is a secret warrant or a secret welcome: real, told to the
// storyteller as a secret, and never shown to a player.
//
// The nearest answer wins, as with rulers (ruler-logic.ts rulerOf): the
// place's own link, then its own ruler, then the bigger place it is part
// of, and last the kingdom painted under it. So a free city inside a land
// has its own law, and the land's "outlawed in" does not reach into it. A
// town whose ruler is the land's own ruler is no free city: naming the Crown
// on every town of the Crown's land changes nothing in any of them. A ruler
// the world does not know of is no answer either: the town's law is still
// the one everybody there knows.
//
// Nobody is outlawed in a place it holds: "A place belongs to whoever holds
// it" (issue 1776). Its enemy may still rule the town on paper, but no guard
// there takes the occupier in. For the same reason the occupier's word is the
// law there until it is driven out: whoever it openly counts an enemy is
// outlawed, and the ruler's own warrants wait outside the walls. A garrison,
// a holder that keeps the place for its ruler, changes nothing.
//
// `lawKeeperOf` is the one answer to "whose law is it here", for a companion
// with something to report as for the mark.
//
// `outlawryOf` is the one answer to "is this group outlawed here, and why".
//
// Pure, with relative imports only, so scripts/test-standing.mjs loads it
// directly; the rim is src/lib/world/law.ts.

import { textKey } from "../language/text-logic.ts";
import { parseRef } from "../worldforge/model.ts";
import type { RulerTie } from "./ruler-logic.ts";

export const OUTLAWED_IN = "outlawed in";
export const WELCOME_IN = "welcome in";
export const LAW_WORDS: readonly string[] = [OUTLAWED_IN, WELCOME_IN];

type LawLink = { from: string; to: string; label: string; veracity: string; partyKnows?: true };

// What a link's words say of a group in a land, or null for every other
// wording.
export function lawOfWords(label: string): LandLaw["status"] | null {
  const word = textKey(label);
  return word === OUTLAWED_IN ? "outlawed" : word === WELCOME_IN ? "welcome" : null;
}

// Whether a link with these words between these two shelves says where a
// group is outlawed or welcome. The World editor says so under such a link.
export function isLawTie(label: string, fromShelf: string, toShelf: string): boolean {
  return lawOfWords(label) !== null && fromShelf === "faction" && toShelf === "location";
}

// One link's word on a group in a place. `open`: common knowledge.
export type LandLaw = { status: "outlawed" | "welcome"; open: boolean; partyKnows: boolean };

const lawKey = (placeId: string, factionId: string) => `${placeId}|${factionId}`;

// The "outlawed in" and "welcome in" links of a world, by "<place id>|
// <faction id>". Where a place has two for one group, the one the world
// knows of comes first, then "outlawed" before "welcome": a warrant is not
// undone by a courtesy.
export function landLaws(links: readonly LawLink[]): Map<string, LandLaw[]> {
  const laws = new Map<string, LandLaw[]>();
  for (const link of links) {
    if (link.veracity === "believed") continue;
    const status = lawOfWords(link.label);
    const group = parseRef(link.from);
    const place = parseRef(link.to);
    if (!status || group?.shelf !== "faction" || place?.shelf !== "location") continue;
    const key = lawKey(place.id, group.id);
    laws.set(key, [...(laws.get(key) ?? []), { status, open: link.veracity === "known", partyKnows: link.partyKnows === true }]);
  }
  for (const list of laws.values()) {
    list.sort((a, b) => Number(b.open) - Number(a.open) || Number(b.status === "outlawed") - Number(a.status === "outlawed"));
  }
  return laws;
}

// The places a group's links name, for what its entry shows: every one, the
// world's and the secret ones apart.
export function landsNamed(laws: ReadonlyMap<string, readonly LandLaw[]>, factionId: string): Array<{ placeId: string; law: LandLaw }> {
  const out: Array<{ placeId: string; law: LandLaw }> = [];
  for (const [key, list] of laws) {
    const [placeId, group] = key.split("|");
    if (group === factionId && list[0]) out.push({ placeId, law: list[0] });
  }
  return out;
}

export type Outlawry = {
  // "welcome": a "welcome in" link stands against an answer that would have
  // outlawed the group here. A welcome with nothing to override is no answer.
  status: "outlawed" | "welcome";
  // What said so: a link on a place, or the ruler's enmity.
  by: "link" | "ruler";
  // The place whose link or whose ruler it is, "" for the kingdom's ruler.
  placeId: string;
  // The ruler that counts the group an enemy, "" for a link.
  rulerId: string;
  // The world does not know it: a hidden link. Never true of a ruler's
  // enmity, since a secret one outlaws nobody.
  secret: boolean;
  // A secret welcome in a land that openly outlaws the group: both are true,
  // and both are told.
  openlyOutlawed?: true;
  // The ruler whose enmity a welcome stands against, where it is one's.
  overRuler?: string;
  // The party knows what it rests on: the link (and, for a welcome, what it
  // stands against), or the tie or war behind the ruler's enmity. Whether it
  // has heard of the groups is the caller's.
  partyKnows: boolean;
};

// Whose law a place is under: where it is, who rules, who holds it.
export type LandInput = {
  placeId: string;
  // The bigger place a place is part of, or null (src/lib/overworld/places.ts).
  parentOf: (id: string) => string | null | undefined;
  // Who rules: the same ties, and the same test of who can rule, as the
  // ruler's own reader takes (ruler-logic.ts rulerOf).
  ties: ReadonlyMap<string, readonly RulerTie[]>;
  canRule: (factionId: string) => boolean;
  // The ruler of the kingdom painted where the place stands, or "".
  kingdomRuler: string;
  // The faction holding a place now (place-state-logic.ts "held"), or "".
  holder?: (placeId: string) => string;
  // Whether one of two groups openly serves the other (src/lib/world/law.ts).
  garrison?: (holderId: string, rulerId: string) => boolean;
};

export type OutlawInput = LandInput & {
  factionId: string;
  laws: ReadonlyMap<string, readonly LandLaw[]>;
  // A ruler whose power is spent: it rules on paper and outlaws nobody.
  fallen: (rulerId: string) => boolean;
  // Whether a ruler publicly counts the group an enemy (standing-logic.ts
  // Standing.open), and whether the party knows what that rests on.
  enemyOf: (rulerId: string) => { enemy: boolean; partyKnows: boolean };
  // true: every true link, for whoever steers the story. false: the world's
  // view, where a hidden link is not seen at all.
  secrets: boolean;
};

// A place and every bigger place it is part of, nearest first, each with the
// group whose law begins there, "" where it is the bigger place's: an occupier,
// else an open ruler of its own. `kingdom`: the painted kingdom's ruler, for a
// place that none of them answers for.
function lawOfLand(input: LandInput): { places: string[]; keepers: string[]; kingdom: string } {
  const openRuler = (placeId: string) => input.ties.get(placeId)?.find((entry) => entry.open && input.canRule(entry.factionId))?.factionId ?? "";
  const kingdom = input.kingdomRuler && input.canRule(input.kingdomRuler) ? input.kingdomRuler : "";
  // A loop of places (a hand-edited world) ends at the place met twice.
  const places: string[] = [];
  for (let at: string | null | undefined = input.placeId; at && !places.includes(at); at = input.parentOf(at)) places.push(at);
  const rulers = places.map(openRuler);
  const rulerFrom = (index: number) => rulers.slice(index).find(Boolean) ?? kingdom;
  const keepers = places.map((at, index) => {
    const holder = input.holder?.(at) ?? "";
    const ruler = rulerFrom(index);
    if (holder && input.canRule(holder) && holder !== ruler && !(ruler && input.garrison?.(holder, ruler))) return holder;
    return rulers[index] && rulers[index] !== rulerFrom(index + 1) ? rulers[index] : "";
  });
  return { places, keepers, kingdom };
}

// Whose law it is in a place, "" where nobody has said: a ruler the world does
// not know of is no answer, since nobody there would know to go to it.
export function lawKeeperOf(input: LandInput): string {
  const { keepers, kingdom } = lawOfLand(input);
  return keepers.find(Boolean) ?? kingdom;
}

export function outlawryOf(input: OutlawInput): Outlawry | null {
  const found = answerOf(input, input.secrets);
  if (!found?.secret) return found;
  // A secret link never hides what everybody knows: a secret warrant where
  // the group is openly outlawed is no secret, and a secret welcome leaves
  // the open law standing beside it.
  const known = answerOf(input, false);
  if (known?.status !== "outlawed") return found;
  return found.status === "outlawed" ? known : { ...found, openlyOutlawed: true };
}

// `secrets`: hidden links among the answers.
function answerOf(input: OutlawInput, secrets: boolean): Outlawry | null {
  const { places, keepers, kingdom } = lawOfLand(input);
  const byRuler = (rulerId: string, placeId: string): Outlawry | null => {
    if (!rulerId || rulerId === input.factionId || input.fallen(rulerId)) return null;
    const view = input.enemyOf(rulerId);
    return view.enemy ? { status: "outlawed", by: "ruler", placeId, rulerId, secret: false, partyKnows: view.partyKnows } : null;
  };
  // The answer from a place upward. `past`: the place's own link is passed
  // over, to learn what a welcome there stands against.
  const from = (start: number, past: boolean): Outlawry | null => {
    for (let index = start; index < places.length; index += 1) {
      const at = places[index];
      if (input.holder?.(at) === input.factionId) return null;
      const law = past && index === start ? undefined : input.laws.get(lawKey(at, input.factionId))?.find((entry) => secrets || entry.open);
      if (law) {
        const said = { by: "link" as const, placeId: at, rulerId: "", secret: !law.open, partyKnows: law.partyKnows };
        if (law.status === "outlawed") return { status: "outlawed", ...said };
        const against = from(index, true);
        return against?.status === "outlawed" ? { status: "welcome", ...said, partyKnows: law.partyKnows && against.partyKnows, ...(against.rulerId ? { overRuler: against.rulerId } : {}) } : null;
      }
      if (keepers[index]) return byRuler(keepers[index], at);
    }
    return byRuler(kingdom, "");
  };
  return from(0, false);
}

// The mark on a group's line of the factions block, and on its card:
// "outlawed here", "welcome here", with "(secretly)" for a hidden link.
export function outlawSaid(outlawry: Outlawry | null): string {
  if (outlawry?.openlyOutlawed) return "outlawed here, secretly welcome";
  return outlawry ? `${outlawry.status} here${outlawry.secret ? " (secretly)" : ""}` : "";
}
