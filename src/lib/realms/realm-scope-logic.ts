// Each realm its own world, and memory kept in its realm (issue 1352, Phase
// 4 of docs/audits/multi-realm-2026-12-13.md). Pure: the rules here decide
// what the GM is told and what the world rolls while the party stands in one
// realm of several; src/lib/realms/realm-here.ts reads the rows they need.
//
// Everything here is asked only on a table with more than its home realm.
// A single-realm table never reaches it, so its prompt and its dice stay
// exactly as they were.

import { CLIMATES, climateForGenre, type Climate } from "@/lib/srd/weather";
import { HOME_REALM, type Crossing, type CrossingKind, type Realm, type RealmKind } from "@/lib/realms/realm-logic";

// Whether a row of memory (a fact, a lore entry, a calendar event) reaches
// the GM where the party is: a world-wide row ('') always does, a row of a
// realm only while the party is in it. `partyRealm` null is a table of one
// realm, where every row is the party's.
export function inRealm(rowRealm: string | undefined | null, partyRealm: string | null): boolean {
  return partyRealm === null || !rowRealm || rowRealm === partyRealm;
}

// The realm a new row of memory belongs to, as the GM's tools write it: the
// party's realm when the party is away from home and what the row is about
// is a place of that realm; world-wide otherwise. Kept narrow on purpose: a
// fact about a person, a promise or the party may matter in every land, and
// a row wrongly kept to one realm would vanish from the GM's view the moment
// the party crossed, while a row wrongly left world-wide only costs a line.
export function realmTag(partyRealm: string | null, subjectRealm: string | null | undefined): string {
  if (partyRealm === null || partyRealm === HOME_REALM || subjectRealm === null || subjectRealm === undefined) {
    return HOME_REALM;
  }
  return subjectRealm === partyRealm ? partyRealm : HOME_REALM;
}

// The sky a realm plays under: its own climate when it names a real one,
// else the climate of the world pack it carries, else the campaign's genre.
export function realmClimate(climate: string, packGenre: string | null, campaignGenre: string | undefined): Climate {
  if ((CLIMATES as readonly string[]).includes(climate)) {
    return climate as Climate;
  }
  return climateForGenre(packGenre ?? campaignGenre);
}

const WAY_WORDS: Record<CrossingKind, string> = { sea: "ship", road: "road", portal: "portal", circle: "circle" };
const WAYS_SHOWN = 3;
const NAME_MAX = 28;

const clip = (text: string) => (text.length <= NAME_MAX ? text : `${text.slice(0, NAME_MAX - 1).trimEnd()}.`);

// How a realm is named to the GM: the home realm the table never named is
// "home".
export function realmName(realm: Pick<Realm, "id" | "name"> | undefined): string {
  return clip(realm?.name || (realm?.id === HOME_REALM ? "home" : "another realm"));
}

const KIND_SHOWN: ReadonlySet<RealmKind> = new Set(["world", "continent", "island", "plane", "demiplane"]);

// The GM's one line about the realm the party is in: its name and kind, the
// known ways out of it (by what, to where, from which place), and a crossing
// under way with its miles left. A few ways at most, so a realm with many
// crossings costs the same short line; the rest are counted.
export function realmStateLine(input: {
  realm: Pick<Realm, "id" | "name" | "kind">;
  realms: ReadonlyArray<Pick<Realm, "id" | "name">>;
  crossings: ReadonlyArray<Pick<Crossing, "kind" | "fromRealm" | "toRealm" | "fromPlace" | "toPlace">>;
  journey?: { to: string; milesLeft: number } | null;
}): string {
  const { realm } = input;
  const byId = new Map(input.realms.map((entry) => [entry.id, entry]));
  const kind = KIND_SHOWN.has(realm.kind) ? ` (${realm.kind})` : "";
  const ways = input.crossings
    .filter((crossing) => crossing.fromRealm === realm.id || crossing.toRealm === realm.id)
    .map((crossing) => {
      const out = crossing.fromRealm === realm.id;
      const other = realmName(byId.get(out ? crossing.toRealm : crossing.fromRealm));
      const from = out ? crossing.fromPlace : crossing.toPlace;
      return `${WAY_WORDS[crossing.kind]} to ${other}${from ? ` from ${clip(from)}` : ""}`;
    });
  const more = ways.length > WAYS_SHOWN ? `; ${ways.length - WAYS_SHOWN} more` : "";
  const parts = [`Realm: ${realmName(realm)}${kind}.`];
  if (ways.length) {
    parts.push(`Ways onward: ${ways.slice(0, WAYS_SHOWN).join("; ")}${more}.`);
  }
  if (input.journey && input.journey.milesLeft > 0) {
    parts.push(`Under way: ${Math.ceil(input.journey.milesLeft)} miles to ${clip(input.journey.to)}.`);
  }
  return parts.join(" ");
}
