// What the GM's state says of realms on a table of several (issue 1352,
// Phase 4): the line under the current place, and which places and people
// are of the party's realm. Nothing here is asked on a table of one realm
// (turn.ts reads realmScope first), so its prompt is the one it always was.
import { getClock } from "@/lib/db/clock";
import { getRealm, listCrossings, listRealms } from "@/lib/db/realms";
import { realmStateLine } from "@/lib/realms/realm-scope-logic";
import { textKey } from "@/lib/language/text-logic";

// "Realm: Isle of Vey (island). Ways onward: ship to home from Port Vey.
// Under way: 52 miles to Port Vey." A crossing under way is told only when
// it sets out from this realm, which is the only one it can.
export function realmLineFor(campaignId: string, scope: string): string {
  const realm = getRealm(campaignId, scope);
  if (!realm) {
    return "";
  }
  const journey = getClock(campaignId).journey;
  return realmStateLine({ realm, realms: listRealms(campaignId), crossings: listCrossings(campaignId), journey: journey ?? null });
}

// Whether a name (an NPC's place) is a place of another realm than the
// party's. An unknown place, or none, is not: it is nowhere to rank down.
export function awayFrom(scope: string, placeRealms: ReadonlyMap<string, string>, place: string): boolean {
  if (!place) {
    return false;
  }
  const realm = placeRealms.get(textKey(place));
  return realm !== undefined && realm !== scope;
}
