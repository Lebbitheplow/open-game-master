// An arrival the narration that stands told with nothing moving the party,
// on a reply no correction could follow (src/lib/dm/engine-boundary.ts
// unmovedArrivalNote): the next turn's GM reads one note, as for a fight the
// story started with no encounter behind it (src/lib/dm/fight-told.ts).

import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { insertFact, listActiveFacts, setFactStatus } from "@/lib/db/facts";
import { getCurrentLocation, listLocations } from "@/lib/db/locations";
import type { NarrationClaim } from "@/lib/dm/claims-logic";
import { UNMOVED_ARRIVAL, unmovedArrival, unmovedArrivalNote } from "@/lib/dm/engine-boundary";
import { normalizeSubject } from "@/lib/dm/fact-logic";
import { arrivedThisTurn } from "@/lib/dm/march-place";
import { publishEphemeral } from "@/lib/events";
import { containsPhrase } from "@/lib/language/text-logic";
import { placeTree } from "@/lib/overworld/places";

type ArrivalClaim = Extract<NarrationClaim, { kind: "arrived" }>;

// Whether words name a place on record that is neither where the party is,
// nor any part of it, nor where this turn brought it from: what an arrival
// must name to be told beside a move. The move's own arrival is the map's,
// and so is the road between, which is told in a dozen vague ways.
export function namesPlaceBeyond(campaignId: string, text: string): boolean {
  const here = getCurrentLocation(campaignId);
  if (!here) {
    return false;
  }
  const places = listLocations(campaignId);
  const tree = placeTree(places);
  const from = arrivedThisTurn(campaignId)?.from;
  const known = new Set([here.id, ...(from ? [from] : [])].map((id) => tree.topOf(id)));
  return places.some((place) => !known.has(tree.topOf(place.id)) && [place.name, ...place.aliases].some((name) => containsPhrase(text, name)));
}

// The arrival of a reading that nothing made: any, for a turn that moved
// nobody, and one at another place on record beside a move.
export function strayArrival(campaignId: string, claims: readonly NarrationClaim[], moved: boolean): ArrivalClaim | null {
  return unmovedArrival(moved ? claims.filter((claim) => claim.kind !== "arrived" || namesPlaceBeyond(campaignId, claim.place)) : claims);
}

const subjectFor = (here: string) => normalizeSubject(`${UNMOVED_ARRIVAL} ${here}`);

function isArrivalNote(subject: string): boolean {
  return subject.startsWith(normalizeSubject(UNMOVED_ARRIVAL));
}

// Whether a fact is the note below for a place the party has since left: a
// move made since (by the GM, by the console, by the players parting) is the
// move it asks for, and the prompt leaves it out (turn-open.ts).
export function arrivalNoteAnswered(campaignId: string, subject: string): boolean {
  if (!isArrivalNote(subject)) {
    return false;
  }
  const here = getCurrentLocation(campaignId)?.name;
  return !here || subjectFor(here) !== subject;
}

// A note lasts the one exchange it was written for: each end of a turn
// retires the one before, and writes a new one only for an arrival this
// turn's narration told.
export function noteUnmovedArrival(campaign: Campaign, turn: Pick<DmTurn, "id">, arrival: Extract<NarrationClaim, { kind: "arrived" }> | null): boolean {
  let changed = false;
  for (const fact of listActiveFacts(campaign.id).filter((entry) => isArrivalNote(entry.subject))) {
    setFactStatus(fact.id, "retired");
    changed = true;
  }
  const here = arrival ? getCurrentLocation(campaign.id)?.name : undefined;
  if (arrival && here) {
    insertFact({ campaignId: campaign.id, category: "party", subject: `${UNMOVED_ARRIVAL} ${here}`, fact: unmovedArrivalNote(arrival, here), knownBy: "dm", source: "manual" });
    console.warn(`[arrival-told] turn ${turn.id}: the story had the party arrive somewhere with no move_party on a reply that could no longer make it; the GM reads a note next turn`);
    changed = true;
  }
  if (changed) {
    publishEphemeral(campaign.id, "facts_updated", {});
  }
  return Boolean(arrival && here);
}
