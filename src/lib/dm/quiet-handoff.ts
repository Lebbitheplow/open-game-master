import { getCampaignById } from "@/lib/db/campaigns";
import { listPendingPlayerWhispers } from "@/lib/db/dm-whispers";
import { getActiveEncounter } from "@/lib/db/encounters";
import { hasArmedFightEvents } from "@/lib/db/fight-events";
import { listRecentMessages } from "@/lib/db/messages";
import { isCompanionUserId } from "@/lib/db/users";
import { sheetsOnSide, standingOn } from "@/lib/dm/combatant";
import { DOMINATED_TURN, turnUserId } from "@/lib/dm/companion-command";
import { enemiesDue, enemiesOwedTurn } from "@/lib/dm/enemies-due";
import { enemiesAheadOf } from "@/lib/dm/held-turn";
import { isNarration } from "@/lib/dm/ooc-question";
import { handOffNeedsNoTelling } from "@/lib/dm/quiet-handoff-logic";

// Where the fight stood as End Turn was pressed, read before the pointer
// moves (quiet-handoff-logic.ts).
export type FightMoment = { encounterId: string; round: number };

export function fightMoment(campaignId: string): FightMoment | null {
  const encounter = getActiveEncounter(campaignId);
  return encounter ? { encounterId: encounter.id, round: encounter.round } : null;
}

// How far back the log is read for the GM's last passage: a fight's turn
// holds a few lines, and a log with no passage in reach is not a quiet one.
const LOG_REACH = 30;

// Whether the End Turn just made handed the fight straight to another
// player's hero with nothing for the storyteller to tell: the route then
// leaves the GM asleep, and the next player acts at once.
export function passedStraightToPlayer(campaignId: string, before: FightMoment | null): boolean {
  const campaign = getCampaignById(campaignId);
  const encounter = getActiveEncounter(campaignId);
  if (!campaign || !before || !encounter || encounter.id !== before.encounterId || encounter.kind !== "fight" || !encounter.orderReady) {
    return false;
  }
  const current = encounter.order[encounter.turnIndex];
  if (current?.kind !== "pc") {
    return false;
  }
  const runner = turnUserId(campaign, current);
  const state = encounter.legendary;
  const log = listRecentMessages(campaignId, LOG_REACH);
  const told = log.findLastIndex((line) => isNarration(line));
  const since = told < 0 ? null : log.slice(told + 1);
  return handOffNeedsNoTelling({
    roundBefore: before.round,
    round: encounter.round,
    playerUp: runner !== DOMINATED_TURN && !isCompanionUserId(runner),
    foesOwed:
      enemiesOwedTurn(encounter).length > 0 ||
      enemiesDue(encounter).length > 0 ||
      enemiesAheadOf(encounter, current.characterId).length > 0 ||
      Object.values(state.pools).some((pool) => pool.actions > 0) ||
      state.lairDue !== undefined ||
      Boolean(state.handoff || state.backstop || state.rest || state.heldMove || state.turnStart || state.lost?.length),
    foeStanding: standingOn(campaignId, encounter, "foe").length > 0,
    heroDown: sheetsOnSide(campaignId, encounter, "party").some((sheet) => sheet.currentHp <= 0),
    eventsArmed: hasArmedFightEvents(encounter.id),
    linesSince: since ? since.length : LOG_REACH,
    playerSpoke: since ? since.some((line) => line.authorType === "player") : true,
    whisperWaits: listPendingPlayerWhispers(campaignId).length > 0,
  });
}
