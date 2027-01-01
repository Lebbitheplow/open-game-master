import { listFactions } from "@/lib/db/factions";
import { getHeroPlace } from "@/lib/db/hero-place";
import { getCurrentLocation, listLocations } from "@/lib/db/locations";
import { listNpcs } from "@/lib/db/npcs";
import { kingdomFinder } from "@/lib/db/overworld-here";
import { listPlaceRecords } from "@/lib/db/place-states";
import { worldLinksWorded } from "@/lib/db/world-links";
import type { CompanionValue } from "@/lib/dm/companion-values-logic";
import type { Faction } from "@/lib/dm/faction-logic";
import { placeTree } from "@/lib/overworld/places";
import { LAW_WORDS, landLaws, landsNamed, outlawryOf, type LandLaw, type Outlawry } from "@/lib/world/outlaw-logic";
import { tableTies, workedTie, type TableTies } from "@/lib/world/place-credit-logic";
import { placeStateForSeat } from "@/lib/world/place-state-logic";
import { rulerHere } from "@/lib/world/ruler";
import { lawRefusal, rulerOf, rulerTies, RULER_WORDS, type Ruler } from "@/lib/world/ruler-logic";
import { ALLIED_WITH, authoredTie, standingOf, standingTies, STANDING_WORDS, type Stance, type Standing } from "@/lib/world/standing-logic";
import { linksAsHeard } from "@/lib/world/war-ends";
import { pastWords } from "@/lib/worldforge/formerly";
import { MEMBER_OF, SERVES, servesChain, tieKind } from "@/lib/worldforge/group-ties";
import { refOf, type WorldLink } from "@/lib/worldforge/model";

// How groups stand with one another and where one is outlawed, at a table
// (the factions design, step 3; issue 1776). The pure halves are
// standing-logic.ts and outlaw-logic.ts. Everything is read from the
// campaign's own rows: its copy of the world's links, its places, its
// people. So a war in play changes this campaign and never the Workshop
// world it was made from.
//
// One book answers every reader, so no two of them can differ: what the tie
// between two groups is, whether a group is outlawed in a place and why,
// and whose a place is.

const BOOK_WORDS: readonly string[] = [...RULER_WORDS, ...STANDING_WORDS, ...LAW_WORDS, SERVES, MEMBER_OF];

type BookLink = Pick<WorldLink, "id" | "from" | "to" | "label" | "veracity" | "oneway"> & { partyKnows?: true };

export type LawBook = {
  // One group's standing toward another (standing-logic.ts standingOf).
  standing: (fromId: string, toId: string) => Standing;
  // Whether a group is outlawed in a place, and why. `party`: only what a
  // player may be shown: what the world knows, where the party knows the
  // tie behind it and has heard of both groups. `marker` as kingdomFinder
  // takes it. `atLarge`: the law of the land itself, for a place the group
  // holds (a companion asks whether that ruler would take it in).
  outlawry: (factionId: string, placeId: string, options?: { party?: boolean; marker?: boolean; atLarge?: boolean }) => Outlawry | null;
  // The faction that openly rules a place, for whose the place is
  // (place-credit-logic.ts placeOwner): never a ruler the world does not
  // know of.
  openRuler: (placeId: string) => { id: string; name: string } | null;
  // Whether one of two groups openly serves the other, or is a member of it:
  // a town one holds for the other is garrisoned, not taken.
  garrison: (a: string, b: string) => boolean;
  // The places an "outlawed in" or "welcome in" link of a group names.
  lands: (factionId: string) => Array<{ placeId: string; law: LandLaw }>;
};

// `links`: the world's links, from a caller that has the document in hand.
export function lawBook(campaignId: string, links: readonly BookLink[] = worldLinksWorded(campaignId, BOOK_WORDS)): LawBook {
  const factions = new Map(listFactions(campaignId).map((faction) => [faction.id, faction]));
  const authored = standingTies(links);
  const laws = landLaws(links);
  const ruling = rulerTies(links);
  const canRule = (id: string) => factions.get(id)?.kind === "faction";
  // The places and the maps are read only for a question about a place.
  let land: { parentOf: (id: string) => string | null | undefined; kingdomOf: ReturnType<typeof kingdomFinder> } | null = null;
  const places = () => (land ??= { parentOf: ((tree) => (id: string) => tree.parentOf.get(id))(placeTree(listLocations(campaignId))), kingdomOf: kingdomFinder(campaignId) });
  const rulerAt = (placeId: string, marker = false): Ruler | null => {
    const { parentOf, kingdomOf } = places();
    return rulerOf({ placeId, parentOf, ties: ruling, canRule, kingdom: kingdomOf(placeId, marker) });
  };
  const openRuler = (placeId: string) => {
    const ruler = rulerAt(placeId);
    const faction = ruler?.open ? factions.get(ruler.factionId) : undefined;
    return faction ? { id: faction.id, name: faction.name } : null;
  };
  const serves = (low: string, high: string) => {
    const [from, to] = [refOf("faction", low), refOf("faction", high)];
    const open = (link: Pick<WorldLink, "veracity">) => link.veracity === "known";
    return links.some((link) => link.from === from && link.to === to && open(link) && tieKind(link) !== null) || servesChain(links, from, (ref) => ref, open).includes(to);
  };
  const garrison = (a: string, b: string) => serves(a, b) || serves(b, a);
  // What has become of each place, and who holds it: as the party has heard
  // it for the party's own view.
  let records: ReturnType<typeof listPlaceRecords> | null = null;
  const placeRecords = () => (records ??= listPlaceRecords(campaignId));
  const holderOf = (placeId: string, party: boolean) => {
    const record = placeRecords().find((entry) => entry.locationId === placeId);
    const state = record && party ? placeStateForSeat(record.state, record.history, false).state : record?.state;
    return state?.kind === "held" ? state.factionId : "";
  };
  // What the table works out, read once and only when a pair has no word
  // from an author on both of its questions.
  let worked: TableTies | null = null;
  const table = () =>
    (worked ??= tableTies(
      placeRecords().map((record) => ({ state: record.state, history: record.history, ruler: openRuler(record.locationId) })),
      listNpcs(campaignId).map((npc) => ({ name: npc.name, factionId: npc.factionId, relations: npc.agency.relations })),
      garrison,
    ));
  const standing = (fromId: string, toId: string): Standing => {
    const tie = authoredTie(authored, fromId, toId);
    // A public tie settles both questions. The table is read for the rest,
    // and for whether the party has seen an enmity it was never told of.
    const settled = tie?.open && (tie.open.stance === "ally" || tie.open.partyKnows);
    return settled ? standingOf(tie) : standingOf(tie, workedTie(table(), fromId, toId));
  };
  const outlawry: LawBook["outlawry"] = (factionId, placeId, options = {}) => {
    const { parentOf, kingdomOf } = places();
    const found = outlawryOf({
      factionId,
      placeId,
      parentOf,
      laws,
      ties: ruling,
      canRule,
      kingdomRuler: kingdomOf(placeId, options.marker === true)?.ruler ?? "",
      fallen: (rulerId) => (factions.get(rulerId)?.power ?? 0) <= 0,
      enemyOf: (rulerId) => {
        const view = standing(rulerId, factionId);
        return { enemy: view.open === "enemy", partyKnows: view.partyKnows };
      },
      holder: options.atLarge ? undefined : (at) => holderOf(at, options.party === true),
      secrets: !options.party,
    });
    if (!found || !options.party) return found;
    const heard = (id: string) => factions.get(id)?.hidden === false;
    const rulers = [found.rulerId, found.overRuler ?? ""].filter(Boolean);
    return found.partyKnows && heard(factionId) && rulers.every(heard) ? found : null;
  };
  return { standing, outlawry, openRuler, garrison, lands: (factionId) => landsNamed(laws, factionId) };
}

// The same book as the party knows it, for the words a player reads: an
// alliance ended by a war the party has not heard of still stands in it
// (src/lib/world/war-ends.ts linksAsHeard).
export function partyLawBook(campaignId: string, links: readonly BookLink[] = worldLinksWorded(campaignId, [...BOOK_WORDS, pastWords(ALLIED_WITH)])): LawBook {
  return lawBook(campaignId, linksAsHeard(campaignId, links));
}

// How a group stands, as the Factions shelf reads it: the other group by id
// and name. `secret` goes to whoever steers the story alone.
export type StandView = { id: string; name: string; stance: Stance; secret?: true };
// Whether it is outlawed where the party stands, and what says so: the
// ruler that counts it an enemy, or the place a link names.
export type LawView = { status: "outlawed" | "welcome"; ruler?: string; place?: string; secret?: true };

// The Factions shelf's word on each group for one reader (the factions
// design, step 3): its allies and enemies among the groups that reader is
// shown, and whether it is outlawed where the party stands. Whoever steers
// the story reads what the game goes by, a secret tie marked as one beside
// the public one. A player reads what the world knows, and of that only
// what the party has learned: a tie marked "the party knows", a war it has
// heard of, a warrant it knows, between groups it has heard of. The answer
// is cut here, so what a player may not know is not in it at all.
export function standingShelf(campaignId: string, listed: ReadonlyArray<Pick<Faction, "id" | "name">>, dm: boolean, links?: readonly BookLink[]): Record<string, { stands: StandView[]; law?: LawView }> {
  const book = (dm ? lawBook : partyLawBook)(campaignId, links);
  const here = getCurrentLocation(campaignId);
  const names = new Map(listed.map((faction) => [faction.id, faction.name]));
  let placeNames: Map<string, string> | null = null;
  const placeName = (id: string) => (placeNames ??= new Map(listLocations(campaignId).map((place) => [place.id, place.name]))).get(id) ?? "";
  const shelf: Record<string, { stands: StandView[]; law?: LawView }> = {};
  for (const faction of listed) {
    const stands: StandView[] = [];
    for (const other of listed) {
      if (other.id === faction.id) continue;
      const view = book.standing(faction.id, other.id);
      const known = dm ? view.open : view.partyKnows ? view.open : null;
      if (known && (!dm || view.secret || !view.acts)) stands.push({ id: other.id, name: other.name, stance: known });
      if (dm && view.acts) stands.push({ id: other.id, name: other.name, stance: view.acts, ...(view.secret ? { secret: true as const } : {}) });
    }
    const outlawry = here ? book.outlawry(faction.id, here.id, { party: !dm, marker: true }) : null;
    const lawView: LawView | undefined = outlawry
      ? {
          status: outlawry.status,
          ...(outlawry.rulerId && names.has(outlawry.rulerId) ? { ruler: names.get(outlawry.rulerId) } : {}),
          ...(outlawry.by === "link" && placeName(outlawry.placeId) ? { place: placeName(outlawry.placeId) } : {}),
          ...(outlawry.secret ? { secret: true as const } : {}),
        }
      : undefined;
    if (stands.length || lawView) shelf[faction.id] = { stands, ...(lawView ? { law: lawView } : {}) };
  }
  return shelf;
}

// Who goes to the law: what it holds to, its own faction, and its sheet, for
// where it stands.
type Reporter = { values: readonly CompanionValue[]; factionId: string; sheetId: string };

// The law a companion goes to when it reports or denounces the party
// (departure.ts reportFaction, pact-fire.ts): the ruler of where it stands,
// or nobody when it will not go to that ruler (ruler-logic.ts lawRefusal):
// one whose power is spent, one its own group counts an enemy, one in whose
// land its own group is outlawed, one that honours what it cannot stand.
// Where it stands is its own place: a split leaves some of the party in
// another land (src/lib/db/hero-place.ts). Only in a land nobody has
// said who rules is the law still the strongest power the party has heard
// of, as it was before a place could name its ruler. The one answer for
// every reader of "the law", so no two of them can differ.
export function lawFor(campaignId: string, companion: Reporter): Faction | null {
  const ruler = rulerHere(campaignId, companion.sheetId);
  const current = getCurrentLocation(campaignId);
  const place = getHeroPlace(campaignId, companion.sheetId);
  if (!ruler || !place) {
    return listFactions(campaignId).filter((faction) => !faction.hidden).sort((a, b) => b.power - a.power)[0] ?? null;
  }
  const own = companion.factionId;
  const book = own ? lawBook(campaignId) : null;
  const refused = lawRefusal(
    { id: ruler.faction.id, power: ruler.faction.power, honours: ruler.faction.values.honours },
    {
      values: companion.values,
      enemies: book?.standing(own, ruler.faction.id).acts === "enemy" ? [ruler.faction.id] : [],
      outlawed: book?.outlawry(own, place.id, { marker: place.id === current?.id, atLarge: true })?.status === "outlawed",
    },
  );
  return refused ? null : ruler.faction;
}
