// The people of a campaign as the off-screen world and the news about it read
// them (news-logic.ts PersonNow): who is dead, taken or with the party, and
// when the table last heard each of them speak.
import { listNpcs, type Npc } from "@/lib/db/npcs";
import { listSheets } from "@/lib/db/sheets";
import { stageRecords, type StageRecord } from "@/lib/dm/stage";
import type { PersonNow } from "@/lib/world/news-logic";

// Whether nothing befalls them out of the party's sight. A lasting companion's
// row is the party's own while its sheet is at the table (`sheetIds`); one who
// has left lives a life of its own again.
export function outOfTheWorld(npc: Pick<Npc, "state" | "companionSheetId">, sheetIds: ReadonlySet<string>): boolean {
  return npc.state.condition === "dead" || npc.state.custody === "captive" || npc.state.withParty || sheetIds.has(npc.companionSheetId);
}

export function peopleNow(campaignId: string, stage: ReadonlyMap<string, StageRecord> = stageRecords(campaignId)): PersonNow[] {
  const sheetIds = new Set(listSheets(campaignId).map((sheet) => sheet.id));
  return listNpcs(campaignId).map((npc) => ({
    names: [npc.name, ...npc.aliases],
    out: outOfTheWorld(npc, sheetIds),
    lastOnStage: stage.get(npc.id)?.at ?? "",
  }));
}
