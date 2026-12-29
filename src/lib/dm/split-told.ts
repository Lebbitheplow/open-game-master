// Whose line the reply that split the party had already played out (arc run
// 2026-12-28, #13).
//
// A reply that parts the party answers everyone's lines often enough: the
// wound is healed, the coin paid and the errand told before the others walk
// off. Those left behind kept every line since the GM's last reply as
// unanswered, so the scene cut to them and played the same lines again: a
// second Cure Wounds and its slot, a second two silver, the finds granted
// twice. A line is answered when a call of the turn was made for its
// character, or the telling names them and takes up what they wrote.

import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { listRecentMessages } from "@/lib/db/messages";
import { getParty, updateParty } from "@/lib/db/party";
import { listSheets } from "@/lib/db/sheets";
import { lineToldIn } from "@/lib/dm/left-out-logic";
import { heardOf } from "@/lib/dm/party-split-logic";
import { turnCalls } from "@/lib/dm/turn-context";
import { stopWordsFor } from "@/lib/language/language";

// Who a call acts for. Never the one it is aimed at: a heal for somebody is
// no answer to what they wrote.
const ACTS_FOR = ["characterId", "casterCharacterId", "casterId", "attackerCharacterId"] as const;
// Calls that say who is where, not what became of a line.
const NOT_AN_ANSWER = new Set(["move_party", "update_location", "send_whisper"]);

export function markToldLines(campaign: Campaign, turn: Pick<DmTurn, "conversation" | "createdAt">, narration: string): void {
  const away = getParty(campaign.id).away;
  if (!away.length) {
    return;
  }
  const acted = new Set(
    turnCalls(turn.conversation, [])
      .filter((call) => !NOT_AN_ANSWER.has(call.name) && call.result && !("error" in call.result))
      .flatMap((call) => ACTS_FOR.map((key) => call.args[key]).filter((id): id is string => typeof id === "string")),
  );
  const sheets = new Map(listSheets(campaign.id).map((sheet) => [sheet.id, sheet.name]));
  const stop = stopWordsFor(campaign.gameSettings.tableLanguage);
  // The lines this turn's prompt read; one posted while it ran is still owed.
  const read = listRecentMessages(campaign.id, 60).filter((message) => message.authorType === "player" && !message.content.startsWith("(ooc)") && message.createdAt <= turn.createdAt);
  let changed = false;
  const next = away.map((group) => {
    const told: Record<string, number> = { ...group.told };
    for (const id of group.ids) {
      const waiting = read.filter((message) => message.characterId === id && message.seq > heardOf(group, id));
      const newest = waiting.at(-1);
      if (newest && (acted.has(id) || lineToldIn(narration, { name: sheets.get(id) ?? "", content: waiting.map((message) => message.content).join("\n") }, stop))) {
        told[id] = newest.seq;
        changed = true;
      }
    }
    return Object.keys(told).length ? { ...group, told } : group;
  });
  if (changed) {
    updateParty(campaign.id, (current) => ({ ...current, away: next }));
  }
}
