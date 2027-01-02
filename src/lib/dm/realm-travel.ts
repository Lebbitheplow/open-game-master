import { containsPhrase, textKey } from "@/lib/language/text-logic";
import { rowName } from "@/lib/srd/item-row";
import type { Campaign } from "@/lib/db/campaigns";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { ToolError } from "@/lib/dm/tool-errors";
import { getClock, setArrival, setJourney } from "@/lib/db/clock";
import { getCurrentLocation, getLocationByName, insertKnownLocation, listLocations } from "@/lib/db/locations";
import {
  createCrossing,
  createRealm,
  crossingsBetween,
  discoverRealm,
  getCrossing,
  getRealm,
  getRealmByName,
  listCrossings,
  listRealms,
  partyRealm,
  updateCrossing,
} from "@/lib/db/realms";
import {
  HIRED_VESSEL,
  crossingFloorMiles,
  crossingKindOf,
  crossingRefusal,
  passageCopper,
  voyageDay,
  type Crossing,
} from "@/lib/realms/realm-logic";
import { CONVEYANCES, paceSpeed, vesselMph, type Conveyance, type TravelPace } from "@/lib/srd/travel";
import { restMinutes } from "@/lib/dm/calendar";
import { patchSheetAudited } from "@/lib/dm/audited-patch";
import { addCopper, formatPrice } from "@/lib/srd/currency";
import { placeTree } from "@/lib/overworld/places";
import { publishEphemeral } from "@/lib/events";

// Crossing from one realm to another by travel (issue 1352): a voyage, a
// pass, or a step through a known portal. The rules of what may join what
// are src/lib/realms/realm-logic.ts; this decides one call's crossing and
// settles what the days covered. travel (src/lib/dm/world-tools.ts) runs the
// days themselves through its own day-and-camp chain, so a voyage rests,
// rolls the weather and meets what finds it exactly as a march does.
//
// What keeps it honest:
// - the miles of a route are fixed the first time anyone sails it, never
//   below its floor (no continent an afternoon away);
// - passage is paid at the SRD's 1 sp a mile for each traveller, unless the
//   party sails its own ship;
// - the party reaches the far place only when the miles are gone: a call
//   that stops short leaves the journey open on the clock, and move_party
//   to the far side is refused until then (src/lib/dm/turn.ts).

// What travel was asked, in the parts a crossing reads.
export type CrossingArgs = {
  to?: string;
  realm?: string;
  by?: string;
  days?: number;
  miles?: number;
  aboard?: Conveyance;
  pace?: TravelPace;
};

export type CrossingPlan = {
  journey: { to: string; toRealm: string; crossing: string; milesLeft: number; vessel?: string };
  // Days this call travels: 0 for a step through a portal.
  days: number;
  dailyMiles: number;
  aboard?: Conveyance;
  // What the call did before the first day: a route charted, a fare paid.
  lines: string[];
};

type Refusal = ToolError;

const NOTHING_MOVED = "Nothing moved: the clock and the march are as they were.";

// The vessel one of the travellers owns: a line of their equipment whose row
// (its srdName, else its own name) holds the vessel's name as whole words, so
// a "Barque" the GM filed as the SRD's Rowboat is one and "Galleyware" is no
// galley.
function ownVessel(travellers: CharacterSheet[], asked: Conveyance | undefined): Conveyance | null {
  if (!asked || !vesselMph(asked)) {
    return null;
  }
  const owns = travellers.some((sheet) => (sheet.equipment ?? []).some((item) => containsPhrase(rowName(item), asked)));
  return owns ? asked : null;
}

// Whether the travellers carry what a portal asks: an item whose name holds
// the words of the requirement as whole words, so a "key" is the "Iron key"
// and never a "Monkey wrench".
function meetsRequirement(travellers: CharacterSheet[], requirement: string): boolean {
  return !textKey(requirement) || travellers.some((sheet) => (sheet.equipment ?? []).some((item) => containsPhrase(item.name, requirement)));
}

// The end of a crossing away from a realm: where it lands a party setting out
// from that realm.
function farEndFrom(crossing: Crossing, realm: string): string {
  return crossing.fromRealm === realm ? crossing.toPlace : crossing.fromPlace;
}

function pay(campaignId: string, sheet: CharacterSheet, copper: number, why: string) {
  const paid = addCopper({ gold: sheet.gold, copper: sheet.copper ?? 0 }, -copper).purse;
  patchSheetAudited(campaignId, sheet.id, { gold: paid.gold, copper: paid.copper }, {
    kind: "modify_gold",
    reason: `${formatPrice(copper)} for ${why}`,
    delta: { delta: -copper / 100, gold: paid.gold },
  });
}

const purseOf = (sheet: CharacterSheet) => Math.round((sheet.gold ?? 0) * 100) + (sheet.copper ?? 0);

// The place of its own the party sets out from: where a new route's near end
// is charted.
function setOutPlace(campaignId: string): string {
  const current = getCurrentLocation(campaignId);
  if (!current) {
    return "";
  }
  const places = listLocations(campaignId);
  const top = placeTree(places).topOf(current.id);
  return places.find((place) => place.id === top)?.name ?? current.name;
}

function dailyMilesOf(campaign: Campaign, crossing: Crossing, vessel: Conveyance | undefined, pace: TravelPace | undefined): number {
  if (crossing.kind === "sea") {
    const restHours = restMinutes("long", campaign.gameSettings.variantRules.restVariant) / 60;
    return voyageDay(vessel ?? HIRED_VESSEL, Math.min(8, restHours)).miles;
  }
  return paceSpeed(pace ?? "normal").milesPerDay;
}

// Whether `realm` is no other land but the country the party is in: a place on
// record here, or a land nobody has heard of for which they board a coach. A
// storyteller that filled the field with the town they set out from had a
// day's ride to the next one charted as a sea voyage, and nobody was on the
// road or left behind (live session, 2027-01-02).
function inThisLand(campaignId: string, here: string, args: CrossingArgs): boolean {
  const place = getLocationByName(campaignId, args.realm ?? "");
  return (place !== null && place.realmId === here) || (!args.by && args.aboard !== undefined && !vesselMph(args.aboard));
}

// The crossing this travel call makes, or null when it is an ordinary
// journey in the party's own realm (or no journey is asked of a crossing).
// Charts a new route and pays a fare as it plans, so call it only once the
// call's own arguments are known to be good.
export function planCrossing(campaign: Campaign, args: CrossingArgs, travellers: CharacterSheet[]): CrossingPlan | Refusal | null {
  const open = getClock(campaign.id).journey;
  const to = args.to?.replace(/\s+/g, " ").trim().slice(0, 80) ?? "";
  if (!to && !open) {
    return null;
  }
  if (open && (!to || textKey(to) === textKey(open.to))) {
    const crossing = getCrossing(campaign.id, open.crossing);
    if (!crossing) {
      setJourney(campaign.id, null);
      return { error: `The crossing to ${open.to} is no longer charted (the GM removed it). ${NOTHING_MOVED}`, refused: "rules" };
    }
    const vessel = CONVEYANCES.find((entry) => entry === open.vessel);
    const daily = dailyMilesOf(campaign, crossing, vessel, args.pace);
    const needed = Math.max(1, Math.ceil(open.milesLeft / Math.max(1, daily)));
    return { journey: open, days: Math.min(args.days ?? needed, needed, 30), dailyMiles: daily, ...(vessel ? { aboard: vessel } : {}), lines: [] };
  }
  if (open) {
    return {
      error: `The party is crossing to ${open.to} with ${Math.ceil(open.milesLeft)} miles still to go: they cannot set out for ${to} from the middle of it. Go on with travel (to "${open.to}"), or the GM ends the voyage. ${NOTHING_MOVED}`,
      refused: "rules",
    };
  }
  const here = partyRealm(campaign.id);
  const lines: string[] = [];
  const dest = getLocationByName(campaign.id, to);
  let destRealm = dest?.realmId ?? here;
  if (!dest && args.realm?.trim()) {
    const known = getRealmByName(campaign.id, args.realm);
    if (known) {
      destRealm = known.id;
    } else if (!inThisLand(campaign.id, here, args)) {
      const made = createRealm(campaign.id, { name: args.realm, kind: "realm" });
      if ("error" in made) {
        return { error: `${made.error} ${NOTHING_MOVED}`, retry: true };
      }
      destRealm = made.id;
      lines.push(`${made.name} is a new realm on the table's map.`);
    }
  }
  // A far end named only on a crossing (a portal's arch the GM charted, a
  // port at the end of a known route) is found through the crossing.
  if (!dest && destRealm === here) {
    const far = listCrossings(campaign.id).find(
      (crossing) => (crossing.fromRealm === here || crossing.toRealm === here) && textKey(farEndFrom(crossing, here)) === textKey(to),
    );
    if (far) {
      destRealm = far.fromRealm === here ? far.toRealm : far.fromRealm;
    }
  }
  // `to` names a place in another land, as the tool says, but a small model
  // leaves out `realm`: a live table on the 20B model sent
  // { to: "Isle of Vey", aboard: "longship", days: 3 }, and the three days
  // passed as a walk at home with no fare and no landing. An unknown `to`
  // that is a realm's own name, or one the party sets sail for aboard a
  // vessel, is a land of that name, landed at a place named the same. A walk
  // to an unknown `to` stays a journey in this land.
  if (!dest && destRealm === here) {
    const named = getRealmByName(campaign.id, to);
    if (named && named.id !== here) {
      destRealm = named.id;
    } else if (!named && vesselMph(args.aboard)) {
      const made = createRealm(campaign.id, { name: to, kind: "realm" });
      if ("error" in made) {
        return { error: `${made.error} ${NOTHING_MOVED}`, retry: true };
      }
      destRealm = made.id;
      lines.push(`${made.name} is a new realm on the table's map.`);
    }
  }
  if (destRealm === here) {
    return null;
  }
  const realms = listRealms(campaign.id);
  const destName = getRealm(campaign.id, destRealm)?.name || "the far realm";
  const asked = crossingKindOf(args.by);
  // Of several ways between the two realms, the one that ends at the place
  // asked for, by its whole name; else the first (a known one first), which
  // lands at its own far end.
  const between = crossingsBetween(campaign.id, here, destRealm, asked ?? undefined);
  let crossing = between.find((entry) => textKey(farEndFrom(entry, here)) === textKey(dest?.name ?? to)) ?? between[0] ?? null;
  if (!crossing) {
    const kind = asked ?? "sea";
    if (kind === "portal" || kind === "circle") {
      return {
        error: `No ${kind === "portal" ? "portal" : "teleportation circle"} to ${destName} is known. A portal is found in play (the GM charts it); a circle is reached by casting Teleportation Circle. ${NOTHING_MOVED}`,
        refused: "rules",
      };
    }
    const refused = crossingRefusal(realms, kind, here, destRealm);
    if (refused) {
      return { error: `${refused} ${NOTHING_MOVED}`, refused: "rules" };
    }
    const sketch = { kind, miles: 0 } as Crossing;
    const vessel = kind === "sea" ? (ownVessel(travellers, args.aboard) ?? HIRED_VESSEL) : undefined;
    const daily = dailyMilesOf(campaign, sketch, vessel, args.pace);
    // The distance the story gives it, once: what the GM said in miles or in
    // days at this vessel's run, and never under the floor.
    const said = args.miles ?? (args.days ? args.days * daily : 0);
    const toKind = realms.find((realm) => realm.id === destRealm)?.kind ?? "realm";
    const made = createCrossing(campaign.id, {
      kind,
      fromRealm: here,
      toRealm: destRealm,
      fromPlace: setOutPlace(campaign.id),
      toPlace: to,
      miles: Math.max(crossingFloorMiles(kind, toKind), said),
    });
    if ("error" in made) {
      return { error: `${made.error} ${NOTHING_MOVED}`, refused: "rules" };
    }
    crossing = made;
    lines.push(`The route to ${destName} is charted: ${Math.round(crossing.miles)} miles ${kind === "sea" ? "by sea" : "overland"}. Every later crossing on it is as far.`);
  }
  if (crossing.kind === "circle") {
    return { error: `A teleportation circle is crossed by casting Teleportation Circle, not by travel. ${NOTHING_MOVED}`, refused: "rules" };
  }
  if (crossing.requirement && !meetsRequirement(travellers, crossing.requirement)) {
    return { error: `The way to ${destName} asks for ${crossing.requirement}, and none of the travellers carries it. ${NOTHING_MOVED}`, refused: "rules" };
  }
  // The far end is a place of the far realm from now on, so the arrival
  // lands there and nowhere else.
  const outbound = crossing.fromRealm === here;
  const landing = dest?.name ?? (outbound ? crossing.toPlace : crossing.fromPlace) ?? to;
  if (!getLocationByName(campaign.id, landing || to)) {
    insertKnownLocation({ campaignId: campaign.id, name: landing || to, realmId: destRealm });
  }
  let vessel: Conveyance | undefined;
  if (crossing.kind === "sea") {
    const own = ownVessel(travellers, args.aboard);
    vessel = own ?? HIRED_VESSEL;
    if (!own) {
      const fare = passageCopper("sea", crossing.miles);
      const short = travellers.filter((sheet) => purseOf(sheet) < fare);
      if (short.length) {
        return {
          error: `Passage to ${destName} is ${formatPrice(fare)} a head (1 sp a mile for ${Math.round(crossing.miles)} miles), and ${short.map((sheet) => sheet.name).join(", ")} cannot pay it. A ship of their own, work aboard or a patron is a story to play first. ${NOTHING_MOVED}`,
          refused: "rules",
        };
      }
      for (const sheet of travellers) {
        pay(campaign.id, sheet, fare, `passage to ${destName}`);
      }
      lines.push(`Each traveller paid ${formatPrice(fare)} for passage aboard a ${HIRED_VESSEL}.`);
    }
  }
  const journey = {
    to: landing || to,
    toRealm: destRealm,
    crossing: crossing.id,
    milesLeft: crossing.kind === "portal" ? 0 : crossing.miles,
    ...(vessel ? { vessel } : {}),
  };
  setJourney(campaign.id, journey);
  if (crossing.kind === "portal") {
    return { journey, days: 0, dailyMiles: 0, lines };
  }
  const daily = dailyMilesOf(campaign, crossing, vessel, args.pace);
  const needed = Math.max(1, Math.ceil(journey.milesLeft / Math.max(1, daily)));
  return { journey, days: Math.min(args.days ?? needed, needed, 30), dailyMiles: daily, ...(vessel ? { aboard: vessel } : {}), lines };
}

// What the days covered: the journey stays open with the miles left, or it
// is over and the party may step ashore (`arriveAt`, which the dispatcher
// turns into the move itself).
export function settleCrossing(campaign: Campaign, plan: CrossingPlan, travelledDays: number): { note: string; arriveAt?: string; milesLeft: number } {
  const milesLeft = Math.max(0, plan.journey.milesLeft - travelledDays * plan.dailyMiles);
  const realmName = getRealm(campaign.id, plan.journey.toRealm)?.name || "the far realm";
  const head = plan.lines.length ? `${plan.lines.join(" ")} ` : "";
  if (milesLeft > 0) {
    setJourney(campaign.id, { ...plan.journey, milesLeft });
    const days = Math.ceil(milesLeft / Math.max(1, plan.dailyMiles));
    return {
      milesLeft,
      note: `${head}${Math.ceil(milesLeft)} miles of the crossing to ${plan.journey.to} remain, about ${days} more day${days === 1 ? "" : "s"}: the next travel call (to "${plan.journey.to}") goes on from here. The party is not there yet.`,
    };
  }
  setJourney(campaign.id, null);
  setArrival(campaign.id, { realm: plan.journey.toRealm, place: plan.journey.to });
  updateCrossing(campaign.id, plan.journey.crossing, { known: true });
  if (discoverRealm(campaign.id, plan.journey.toRealm)) {
    publishEphemeral(campaign.id, "realms_updated", { at: Date.now() });
  }
  return {
    milesLeft: 0,
    arriveAt: plan.journey.to,
    note: `${head}The crossing is over: the party reaches ${plan.journey.to}, in ${realmName}.`,
  };
}

// Whether a move into another realm is allowed: a credit for that realm
// (and that place, when the credit names one) from a finished crossing or a
// travel spell. A place that is part of the credited one counts as it.
export function arrivalAllows(campaignId: string, realmId: string, place: string): boolean {
  const credit = getClock(campaignId).arrival;
  if (!credit || credit.realm !== realmId) {
    return false;
  }
  if (!credit.place || textKey(credit.place) === textKey(place)) {
    return true;
  }
  const places = listLocations(campaignId);
  const target = places.find((entry) => textKey(entry.name) === textKey(place));
  const credited = places.find((entry) => textKey(entry.name) === textKey(credit.place));
  return Boolean(target && credited && placeTree(places).topOf(target.id) === placeTree(places).topOf(credited.id));
}

// The refusal for a move into another realm with no way there: what to do
// instead, in the words of the tools.
export function crossingNeeded(campaignId: string, place: string, realmId: string): string {
  const realm = getRealm(campaignId, realmId);
  const here = getRealm(campaignId, partyRealm(campaignId));
  const realmName = realm?.name || "another realm";
  const hereName = here?.name ? ` (the party is in ${here.name})` : "";
  return `${place} lies in ${realmName}${hereName}: nothing moved. Getting there is a crossing: travel with to "${place}" (a voyage or a known way, which takes its days), or a spell that carries the party, cast first.`;
}
