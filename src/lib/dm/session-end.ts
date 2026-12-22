import type { Campaign } from "@/lib/db/campaigns";
import { ensureDiscordRecapPosts, skipRecapPost } from "@/lib/discord/recap-post";
import { returnLentCharacters } from "@/lib/dm/lend-character";
import type { SessionHold } from "@/lib/dm/session-hold-logic";
import { queueSessionProposals } from "@/lib/dm/session-proposals";
import { resumeTable, tableBreakOn } from "@/lib/dm/table-break";
import { settleTableWait } from "@/lib/dm/table-wait";

// What follows a session ending, wherever it ended: End session at the
// table (src/app/api/campaigns/[campaignId]/session/route.ts) and a session
// brought in from elsewhere (src/lib/session-upload/commit.ts). Anything
// that should happen once per ended session goes here, so both get it.
export function afterSessionEnded(
  campaign: Campaign,
  by: { id: string; username: string },
  hold: SessionHold,
  options: { already: boolean; discordRecap?: boolean },
): void {
  // A break gives way to the end of the session: the hold already keeps
  // play stopped, and the table should not come back to a break nobody is
  // on. Lifted after, so the queue is never open between.
  if (!options.already && tableBreakOn(campaign.id)) {
    resumeTable(campaign.id, by);
  }
  // Whoever played a character for its own player tonight gives it back
  // (issue 997): nobody is still playing somebody else's hero next week.
  if (!options.already) {
    returnLentCharacters(campaign);
  }
  // A table waiting for everyone stops its clock until the next session.
  settleTableWait(campaign.id);
  // The channel hears how the session went once its recap is written
  // (src/lib/discord/recap-post.ts), unless asked not to this time. Marked
  // here, with no await since endSession: the post is decided a tick
  // after the recap is ready, so this always lands first.
  ensureDiscordRecapPosts();
  if (!options.already && options.discordRecap === false) {
    skipRecapPost(campaign.id, hold.number);
  }
  // What the session added to the world is read now, apart from any turn,
  // and waits in the World tab for the GM to tick (src/lib/dm/
  // session-proposals.ts).
  if (!options.already) {
    queueSessionProposals(campaign.id, hold.number);
  }
}
