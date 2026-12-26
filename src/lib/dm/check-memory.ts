// The table's memory of its checks, read and written around a roll
// (check-memory-logic.ts has the rules and why): the DC a repeated try keeps,
// what a miss means once the same question has been missed before, and the
// record each check leaves.

import { getCampaignById, type Campaign } from "@/lib/db/campaigns";
import { getCheckMemory, setCheckMemory } from "@/lib/db/check-memory";
import { getDmTurn, type PendingRoll } from "@/lib/db/dm-turns";
import { insertCampaignMessage } from "@/lib/db/messages";
import { getRoll, type StoredRoll } from "@/lib/db/rolls";
import { listSheets } from "@/lib/db/sheets";
import {
  checkKey,
  guardsBeat,
  keptDc,
  keptDcNote,
  missesBefore,
  priorTry,
  raisedDcLine,
  rememberCheck,
  taskStems,
  type CheckMemo,
  type DcRuling,
} from "@/lib/dm/check-memory-logic";
import { outcomeMeans } from "@/lib/dm/check-outcome-logic";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { activeBeat, openWaypoints } from "@/lib/dm/waypoint-logic";
import { publishWithSeq } from "@/lib/events";
import { rollAbility, rollSkill } from "@/lib/roll-parts";

type Checked = { skill?: string | null; ability?: string | null; tool?: string | null };

// The memory with every try whose dice were out read from the roll they
// landed as: a card a player rolled after the call was answered.
export function checkMemory(campaignId: string): CheckMemo[] {
  const memory = getCheckMemory(campaignId);
  if (!memory.some((memo) => memo.success === null)) {
    return memory;
  }
  const settled = memory.map((memo) => {
    if (memo.success !== null) {
      return memo;
    }
    const landed = (getDmTurn(memo.turnId)?.rollIds ?? [])
      .map((id) => getRoll(id))
      .find((roll): roll is StoredRoll => roll !== null && roll.characterId === memo.characterId && roll.dc === memo.dc && roll.createdAt >= memo.at && checkKey({ skill: rollSkill(roll), ability: rollAbility(roll) }) === memo.check);
    return landed ? { ...memo, success: landed.total >= memo.dc, total: landed.total } : memo;
  });
  if (settled.some((memo, index) => memo !== memory[index])) {
    setCheckMemory(campaignId, settled);
  }
  return settled;
}

// A check as the memory reads it: what it rolls, and the words of its task.
export function checkTask(campaign: Campaign, partyNames: readonly string[], check: Checked, reason: string | undefined) {
  return { key: checkKey(check), stems: taskStems(reason ?? "", campaign.gameSettings.tableLanguage, partyNames) };
}

// The DC an AI GM's check is rolled at: a repeated try at the same task
// keeps the DC it had, unless the call says what made it harder, and then
// the table is told.
export function ruleDc(campaign: Campaign, task: { key: string; stems: string[] }, sent: number, harder: string | undefined): DcRuling & { note: string | null } {
  const ruling = keptDc(priorTry(checkMemory(campaign.id), task.key, task.stems), sent, harder);
  return { ...ruling, note: keptDcNote(ruling) };
}

// The line the table reads when a task got harder, posted as the roll is made.
export function tellRaisedDc(campaign: Campaign, ruling: DcRuling) {
  const line = raisedDcLine(ruling);
  if (!line) {
    return;
  }
  const seq = tableNoteSeq(campaign.id);
  const message = insertCampaignMessage({ campaignId: campaign.id, seq, authorType: "system", glyph: "die-d20", content: line });
  publishWithSeq(campaign.id, seq, "message_added", { message });
}

// Whether a task stands in the way of the story's current beat.
function standsInBeat(campaign: Campaign, stems: readonly string[]): boolean {
  const now = campaign.storyArc ? activeBeat(campaign.storyArc) : null;
  return now ? guardsBeat(stems, [now.beat.text, ...openWaypoints(now.beat).map((waypoint) => waypoint.text)], campaign.gameSettings.tableLanguage) : false;
}

// What a check's result means (check-outcome-logic.ts), read against the
// misses the memory holds, and the check put on record. Called once, as the
// result is known or as its card is dealt (`success` null).
export function settleCheck(
  campaign: Campaign,
  turnId: string,
  characterId: string,
  check: Checked,
  task: { key: string; stems: string[] },
  roll: { reason: string; dc: number; success: boolean | null; total: number | null; raisedFrom?: number; group?: boolean },
): string | null {
  const memory = checkMemory(campaign.id);
  const means =
    roll.success === false
      ? outcomeMeans({ check, success: false, missesBefore: missesBefore(memory, task.key, task.stems), guardsBeat: standsInBeat(campaign, task.stems), ...(roll.group ? { group: true } : {}) })
      : null;
  setCheckMemory(
    campaign.id,
    rememberCheck(memory, {
      check: task.key,
      reason: roll.reason,
      stems: task.stems,
      dc: roll.dc,
      success: roll.success,
      total: roll.total,
      characterId,
      turnId,
      at: new Date().toISOString(),
      ...(roll.raisedFrom !== undefined ? { raisedFrom: roll.raisedFrom } : {}),
    }),
  );
  return means;
}

// What a landed card's miss means: the check was put on record when its card
// was dealt, so the misses before it are counted with that try left out.
export function meansOfLanded(pending: Pick<PendingRoll, "campaignId" | "characterId" | "kind" | "dc" | "reason" | "parts" | "detail" | "turnId" | "carry">, total: number): string | null {
  if ((pending.kind !== "skill_check" && pending.kind !== "ability_check") || pending.dc === null || total >= pending.dc || !pending.characterId) {
    return null;
  }
  const campaign = getCampaignById(pending.campaignId);
  if (!campaign) {
    return null;
  }
  const partyNames = listSheets(campaign.id).map((sheet) => sheet.name);
  const check = { skill: rollSkill(pending), ability: rollAbility(pending), tool: pending.carry?.tool ?? null };
  const task = checkTask(campaign, partyNames, check, pending.reason);
  const memory = checkMemory(campaign.id);
  // The try this card was dealt for is the last one on record for it.
  const own = memory.findLastIndex((memo) => memo.turnId === pending.turnId && memo.characterId === pending.characterId && memo.check === task.key);
  const before = own >= 0 ? [...memory.slice(0, own), ...memory.slice(own + 1)] : memory;
  return outcomeMeans({ check, success: false, missesBefore: missesBefore(before, task.key, task.stems), guardsBeat: standsInBeat(campaign, task.stems) });
}
