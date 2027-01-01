import { getCurrentLocation } from "@/lib/db/locations";
import { getNpcByName, listNpcs, setNpcPlace, setNpcState } from "@/lib/db/npcs";
import type { ArcDelta } from "@/lib/dm/arc-logic";
import { publishEphemeral } from "@/lib/events";
import { containsPhrase, textKey } from "@/lib/language/text-logic";

// Who goes on with the party at a chapter's end. A crew that sailed with the
// party for an act was never set down as travelling with it, so the first
// port after it left them out of the story for good, mate and all (full epic
// run, #40). The chapter's own read is asked once (arc.ts REFRESH_SYSTEM), and
// what it says is weighed against the record here.

// The record as the read is shown it.
export function companyLine(campaignId: string): string {
  const names = listNpcs(campaignId)
    .filter((npc) => npc.state.withParty && !npc.archived && npc.state.condition !== "dead")
    .map((npc) => npc.name);
  return `Travelling with the party, as the record has it: ${names.join(", ") || "nobody"}.`;
}

// Whoever stayed behind no longer goes where the party goes, and is found
// where they stayed. Whoever came along is where the party is now. That and
// no more: `withParty` would put a ship's cook in every fight ashore, and
// only the GM says who fights at the party's side (npc_state). Nobody is
// moved whom the chapter does not name, and no prisoner: who holds them is on
// their own record.
export function settleCompany(campaignId: string, company: ArcDelta["company"], chapterText: string): string[] {
  const here = getCurrentLocation(campaignId)?.name ?? "";
  const moved: string[] = [];
  for (const entry of company ?? []) {
    const npc = getNpcByName(campaignId, entry.name);
    if (!npc || npc.companionSheetId || npc.archived || npc.state.condition === "dead" || npc.state.custody === "captive") {
      continue;
    }
    if (![npc.name, ...npc.aliases].some((name) => containsPhrase(chapterText, name))) {
      continue;
    }
    if (!entry.with) {
      if (npc.state.withParty && entry.where && !containsPhrase(entry.where, "party")) {
        setNpcState(npc.id, { ...npc.state, withParty: false });
        setNpcPlace(npc.id, { location: entry.where });
        moved.push(npc.name);
      }
      continue;
    }
    if (!npc.state.withParty && npc.metAt && npc.attitude !== "hostile" && here && textKey(npc.location) !== textKey(here)) {
      setNpcPlace(npc.id, { location: here });
      moved.push(npc.name);
    }
  }
  if (moved.length) {
    publishEphemeral(campaignId, "npc_updated", { at: Date.now() });
  }
  return moved;
}
