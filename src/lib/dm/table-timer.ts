import { randomUUID } from "node:crypto";
import { getActiveEncounter } from "@/lib/db/encounters";
import { latestEventOfType, publishPersisted } from "@/lib/events";
import { editTimer, timerFrom, type TableTimer, type TimerEdit, type TimerTurn } from "@/lib/dm/table-timer-logic";

// The GM's table timer on the server (the rules are in table-timer-logic.ts).
// The record is the latest `table_timer` event: persisted, so the snapshot
// hands it to a late joiner and a restart keeps it, and published whole, so
// every screen reads the same record.

export function tableTimerOn(campaignId: string): TableTimer | null {
  return timerFrom(latestEventOfType(campaignId, ["table_timer"])?.payload);
}

// The fight as the timer reads it, from the server's own record.
function turnNow(campaignId: string): TimerTurn | null {
  const fight = getActiveEncounter(campaignId);
  if (!fight || !fight.orderReady) {
    return null;
  }
  return {
    fightId: fight.id,
    ...(fight.turnSince !== undefined ? { since: fight.turnSince } : {}),
    enemies: Boolean(fight.legendary.due?.length),
  };
}

function publishTimer(campaignId: string, timer: TableTimer | null) {
  publishPersisted(campaignId, "table_timer", { timer, at: Date.now() });
}

export function changeTableTimer(campaignId: string, edit: TimerEdit): { timer: TableTimer | null } | { error: string } {
  const outcome = editTimer(tableTimerOn(campaignId), edit, { now: Date.now(), id: randomUUID(), turn: turnNow(campaignId) });
  if ("error" in outcome) {
    return outcome;
  }
  publishTimer(campaignId, outcome.timer);
  return outcome;
}

// A table break holds the timer where it stands and Resume lets it run on:
// nobody's turn runs out while the table is away (table-break.ts). A timer
// the GM had already held stays held after the break.
export function holdTimerForBreak(campaignId: string, at: number) {
  const timer = tableTimerOn(campaignId);
  if (!timer || timer.pausedAt !== null) {
    return;
  }
  publishTimer(campaignId, { ...timer, pausedAt: at, heldByBreak: true });
}

export function releaseTimerAfterBreak(campaignId: string) {
  const timer = tableTimerOn(campaignId);
  if (!timer?.heldByBreak) {
    return;
  }
  const outcome = editTimer(timer, { op: "resume" }, { now: Date.now(), id: timer.id, turn: turnNow(campaignId) });
  if (!("error" in outcome)) {
    publishTimer(campaignId, outcome.timer);
  }
}
