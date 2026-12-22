import { getSeat } from "@/lib/db/session-recaps";
import { getSessionRecap, listSessions } from "@/lib/dm/session-recap";
import { partyIsEmpty } from "@/lib/dm/session-recap-logic";
import type { ExportItem } from "@/lib/export/export-model";
import { recapItems, type RecapForReader, type T } from "@/lib/export/export-sections-logic";
import type { ExportReader, ExportScope } from "@/lib/export/export-collect";

// The session recaps in the export, read through the recaps' own module
// (src/lib/dm/session-recap.ts) and cut to the reader the way the table's
// Sessions list cuts them (src/lib/dm/session-recap-view.ts): every seat
// reads the party's recap; a player's copy adds their own seat's recap and
// never another seat's; only the GM's copy carries the GM's track. A session
// with no recap written yet (or one being written for the first time) is
// left out, so the section holds only what can be read.
export function sessionRecapItems(campaignId: string, reader: ExportReader, scope: ExportScope, t: T, locale: string): ExportItem[] {
  const gmCopy = reader.gmCopy && reader.steersStory;
  const sessions: RecapForReader[] = [];
  for (const session of listSessions(campaignId)) {
    if (scope.kind === "session" && session.number !== scope.span.number) continue;
    const recap = getSessionRecap(campaignId, session.number);
    if (!recap?.party || partyIsEmpty(recap.party)) continue;
    const seat = gmCopy ? null : getSeat(campaignId, session.number, reader.userId);
    sessions.push({
      number: session.number,
      playedAt: session.startedAt || session.endedAt,
      attendees: recap.attendees.map((entry) => entry.characterName || entry.name).filter(Boolean),
      party: recap.party,
      mine: seat?.seat && seat.characterId && seat.seat.did.length ? { characterName: seat.characterName, did: seat.seat.did } : null,
      gm: gmCopy ? recap.gm : null,
    });
  }
  return recapItems(t, sessions, locale);
}
