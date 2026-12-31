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
// has its own law, and the land's "outlawed in" does not reach into it.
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
  // The party knows what it rests on: the link, or the tie or war behind
  // the ruler's enmity. Whether it has heard of the groups is the caller's.
  partyKnows: boolean;
};

export type OutlawInput = {
  factionId: string;
  placeId: string;
  // The bigger place a place is part of, or null (src/lib/overworld/places.ts).
  parentOf: (id: string) => string | null | undefined;
  laws: ReadonlyMap<string, readonly LandLaw[]>;
  // Who rules: the same ties, and the same test of who can rule, as the
  // ruler's own reader takes (ruler-logic.ts rulerOf).
  ties: ReadonlyMap<string, readonly RulerTie[]>;
  canRule: (factionId: string) => boolean;
  // The ruler of the kingdom painted where the place stands, or "".
  kingdomRuler: string;
  // A ruler whose power is spent: it rules on paper and outlaws nobody.
  fallen: (rulerId: string) => boolean;
  // Whether a ruler publicly counts the group an enemy (standing-logic.ts
  // Standing.open), and whether the party knows what that rests on.
  enemyOf: (rulerId: string) => { enemy: boolean; partyKnows: boolean };
  // true: every true link, for whoever steers the story. false: the world's
  // view, where a hidden link is not seen at all.
  secrets: boolean;
};

export function outlawryOf(input: OutlawInput): Outlawry | null {
  const byRuler = (rulerId: string, open: boolean, placeId: string): Outlawry | null => {
    if (!open || rulerId === input.factionId || input.fallen(rulerId)) return null;
    const view = input.enemyOf(rulerId);
    return view.enemy ? { status: "outlawed", by: "ruler", placeId, rulerId, secret: false, partyKnows: view.partyKnows } : null;
  };
  // The answer from a place upward. `past`: the place's own link is passed
  // over, to learn what a welcome there stands against.
  const from = (start: string, past: boolean): Outlawry | null => {
    const seen = new Set<string>();
    let at: string | null | undefined = start;
    // A loop of places (a hand-edited world) ends at the place met twice.
    while (at && !seen.has(at)) {
      seen.add(at);
      const law = past && at === start ? undefined : input.laws.get(lawKey(at, input.factionId))?.find((entry) => input.secrets || entry.open);
      if (law) {
        const said = { by: "link" as const, placeId: at, rulerId: "", secret: !law.open, partyKnows: law.partyKnows };
        if (law.status === "outlawed") return { status: "outlawed", ...said };
        return from(at, true)?.status === "outlawed" ? { status: "welcome", ...said } : null;
      }
      const ruler = input.ties.get(at)?.find((entry) => input.canRule(entry.factionId));
      if (ruler) return byRuler(ruler.factionId, ruler.open, at);
      at = input.parentOf(at);
    }
    return input.kingdomRuler && input.canRule(input.kingdomRuler) ? byRuler(input.kingdomRuler, true, "") : null;
  };
  return from(input.placeId, false);
}

// The mark on a group's line of the factions block, and on its card:
// "outlawed here", "welcome here", with "(secretly)" for a hidden link.
export function outlawSaid(outlawry: Outlawry | null): string {
  return outlawry ? `${outlawry.status} here${outlawry.secret ? " (secretly)" : ""}` : "";
}
