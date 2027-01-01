import { getCampaignById } from "@/lib/db/campaigns";
import { listPlaceRecords } from "@/lib/db/place-states";
import { getWorldDoc, hasWorldDoc, saveWorldDoc } from "@/lib/db/world-forge";
import { publishEphemeral } from "@/lib/events";
import type { PlaceStateKind } from "@/lib/world/place-state-logic";
import { linksAfterUndo, linksAfterWar, linksBeforeNews } from "@/lib/world/standing-logic";
import type { WorldLink } from "@/lib/worldforge/model";

type Named = { id: string; name: string };

const WAR_WORDS: Partial<Record<PlaceStateKind, string>> = { held: "took", besieged: "besieged", razed: "razed" };

// The war a change of a place is: who did it to whom, or null. `owner`: whose
// the place was before the change (place-credit-logic.ts placeOwner).
export function warOf(kind: PlaceStateKind | null, aggressor: Named, owner: Named | null): Named | null {
  return kind && WAR_WORDS[kind] && aggressor.id && owner?.id && owner.id !== aggressor.id ? owner : null;
}

// A war at the table ends an alliance (issue 1776: "If one group besieges,
// takes or razes the other's place during the campaign, any authored tie
// that says otherwise ends and the two are enemies"). The alliance is kept
// as history, "formerly allied with", with the day and the deed; the two are
// enemies from here by what the table works out (place-credit-logic.ts
// tableTies), and a tie written after this wins again, so peace can be
// made. Only at a table: a campaign plays on its own copy of the world, so
// the Workshop world it came from keeps its alliance, and a place changed in
// a workshop is its author's history, who wrote the ties to match. Returns
// the storyteller's line, or none, and the links it ended, which the change
// keeps (place-state-logic.ts endedTies): a turn taken back or a chapter
// rewound puts the place back and never touches the World document (src/lib/
// db/turn-journal.ts), so the alliance is put back by reviveTies below.
export function warEnds(campaignId: string, place: string, kind: PlaceStateKind | null, aggressor: Named, foe: Named | null, when: string): { said: string[]; endedTies: string[] } {
  const deed = kind ? WAR_WORDS[kind] : undefined;
  if (!deed || !foe || !hasWorldDoc(campaignId) || getCampaignById(campaignId)?.kind === "workshop") {
    return { said: [], endedTies: [] };
  }
  const doc = getWorldDoc(campaignId);
  const after = linksAfterWar(doc.links, aggressor.id, foe.id, when, `Ended when ${aggressor.name} ${deed} ${place}.`);
  if (!after.ended) return { said: [], endedTies: [] };
  saveWorldDoc(campaignId, { ...doc, links: after.links });
  return {
    said: [`${aggressor.name} ${deed} ${place}, which was ${foe.name}'s: the alliance between them is over, and they are enemies now. By the server; the tie is kept as "formerly allied with".`],
    endedTies: after.endedIds,
  };
}

// Every seat asks again for its own shelf and its own web. The pings carry
// nothing, so a party that has not heard learns nothing from them.
export function tiesMoved(campaignId: string): void {
  publishEphemeral(campaignId, "factions_updated", { at: Date.now() });
  publishEphemeral(campaignId, "party_web_updated", { at: Date.now() });
}

// The links ended by what has happened to the places of a table. `unheard`:
// only by deeds the party has not heard of.
export function tiesEndedInPlay(campaignId: string, unheard = false): Set<string> {
  return new Set(
    listPlaceRecords(campaignId).flatMap((record) =>
      [...record.history, ...(record.state ? [record.state] : [])].flatMap((entry) => (unheard && entry.heard ? [] : (entry.endedTies ?? []))),
    ),
  );
}

// The world's links as the party knows them: an alliance ended by a war no
// word of which has reached it still stands. For every reader that answers a
// player: the party's web, the Factions shelf, the block read to the table.
export function linksAsHeard<L extends Pick<WorldLink, "id" | "from" | "to" | "label" | "veracity">>(campaignId: string, links: readonly L[]): L[] {
  return linksBeforeNews(links, tiesEndedInPlay(campaignId, true));
}

// After places were put back (a turn taken back, a chapter rewound): the
// alliances ended by deeds that no longer happened stand again. `before`:
// tiesEndedInPlay as it was before the places were put back.
export function reviveTies(campaignId: string, before: ReadonlySet<string>): void {
  if (!before.size || !hasWorldDoc(campaignId)) return;
  const still = tiesEndedInPlay(campaignId);
  const undone = new Set([...before].filter((id) => !still.has(id)));
  if (!undone.size) return;
  const doc = getWorldDoc(campaignId);
  const after = linksAfterUndo(doc.links, undone);
  if (!after.revived) return;
  saveWorldDoc(campaignId, { ...doc, links: after.links });
  tiesMoved(campaignId);
}
