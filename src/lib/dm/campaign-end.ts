import { setCampaignStatus } from "@/lib/db/campaigns";
import { syncProgressToLibrary } from "@/lib/db/characters";
import { listSheets } from "@/lib/db/sheets";
import { resumeDmQueue } from "@/lib/dm/queue";
import { SESSION_REASON } from "@/lib/dm/session-hold-logic";
import { publishPersisted } from "@/lib/events";

// Closing the book on a campaign, for good: the one way the app marks a
// story finished. Every seat flips to "ended" (the composer closes, the
// transcript stays to read), a queue held between sessions is let go, since
// nothing waits for a next one, and each sheet's durable progress goes home
// to the library character it came from (level, XP, gold, gear, spells;
// never HP or conditions). Two doors reach it: the settings' End the
// campaign (the owner or the GM), and the party lead's answer when the story
// has reached its end (src/lib/dm/story-ending.ts).
export function endCampaign(campaignId: string) {
  setCampaignStatus(campaignId, "ended");
  publishPersisted(campaignId, "campaign_updated", { status: "ended" });
  resumeDmQueue(campaignId, SESSION_REASON);
  for (const sheet of listSheets(campaignId)) {
    if (sheet.libraryCharacterId) {
      syncProgressToLibrary(sheet.id);
    }
  }
}
