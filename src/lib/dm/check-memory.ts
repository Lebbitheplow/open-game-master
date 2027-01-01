// The table's memory of its checks, read and written around a roll
// (check-memory-logic.ts has the rules and why): the DC a repeated try keeps,
// what a miss means once the same question has been missed before, and the
// record each check leaves.

import { getCampaignById, type Campaign } from "@/lib/db/campaigns";
import { getCheckMemory, setCheckMemory } from "@/lib/db/check-memory";
import { getClock } from "@/lib/db/clock";
import { turnClockMinutes } from "@/lib/db/clock-moves";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getCurrentLocation } from "@/lib/db/locations";
import { getSceneTracker } from "@/lib/db/scene-tracker";
import type { Light } from "@/lib/dm/notice-logic";
import { rollerLight } from "@/lib/dm/place-light";
import { goalFromReason } from "@/lib/dm/scene-tracker-logic";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { getDmTurn, type PendingRoll } from "@/lib/db/dm-turns";
import { insertCampaignMessage, listRecentMessages } from "@/lib/db/messages";
import { getRoll, type StoredRoll } from "@/lib/db/rolls";
import { dcForDifficulty } from "@/lib/srd/dc";
import { listRevelations, listStoryClues } from "@/lib/db/story-clues";
import { listSheets } from "@/lib/db/sheets";
import {
  asksQuestion,
  standingMiss,
  standsNote,
  checkKey,
  guardsBeat,
  keptDc,
  keptDcNote,
  missesBefore,
  overruledTry,
  priorTry,
  raisedDcLine,
  rememberCheck,
  taskStems,
  type AskedUnder,
  type CheckMemo,
  type DcRuling,
} from "@/lib/dm/check-memory-logic";
import { ladderReading, outcomeMeans } from "@/lib/dm/check-outcome-logic";
import { strictnessShift } from "@/lib/dm/safety-logic";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { activeBeat, openWaypoints } from "@/lib/dm/waypoint-logic";
import { publishWithSeq } from "@/lib/events";
import { stems } from "@/lib/language/language";
import { rollAbility, rollSkill } from "@/lib/roll-parts";
import { openClues } from "@/lib/story/clues-logic";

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
export function ruleDc(campaign: Campaign, task: { key: string; stems: string[] }, sent: number, harder: string | undefined): DcRuling & { note: string | null; repeated: boolean } {
  const prior = priorTry(checkMemory(campaign.id), task.key, task.stems);
  const ruling = keptDc(prior, sent, harder);
  return { ...ruling, note: keptDcNote(ruling), repeated: prior !== null };
}

// The DC of an AI GM's roll that named no difficulty, set before the dice are
// read: the one the same task stood at, else moderate with the table's
// strictness. Nine rolls of one campaign named none, and the number was
// judged after it was seen: a 9 opened one lock and a 14 failed at another.
export function assumedDc(campaign: Campaign, task: { key: string; stems: string[] } | null): { dc: number; note: string } {
  const prior = task ? priorTry(checkMemory(campaign.id), task.key, task.stems) : null;
  if (prior) {
    return { dc: prior.dc, note: `No difficulty was sent, so it was judged at DC ${prior.dc}, where the same task stood before ("${prior.reason}").` };
  }
  const dc = dcForDifficulty("moderate", strictnessShift(campaign.gameSettings.gm?.strictness ?? "standard"));
  return { dc, note: `No difficulty was sent, so it was judged at moderate (DC ${dc}). Send difficulty next time.` };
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

// What a success gives, with what the plan still has to tell beside it: the
// prepared clue nearest what was asked, else the current beat's next open
// step. The storyteller's own notes, and only where it fits.
function successMeans(campaign: Campaign, check: Checked, stemsAsked: readonly string[]): string | null {
  const learned = new Set(listRevelations(campaign.id).filter((entry) => entry.learnedAt).map((entry) => entry.id));
  const asked = new Set(stemsAsked);
  const near = (text: string) => stems(text, campaign.gameSettings.tableLanguage).filter((stem) => asked.has(stem)).length;
  const clue = openClues(listStoryClues(campaign.id), learned)
    .map((entry) => ({ entry, near: near(`${entry.text} ${entry.target?.name ?? ""}`) }))
    .sort((a, b) => b.near - a.near)[0]?.entry;
  const now = campaign.storyArc ? activeBeat(campaign.storyArc) : null;
  const step = now ? openWaypoints(now.beat)[0]?.text : undefined;
  const untold = clue
    ? `If it fits here, make it this prepared clue, then story_mark it: "${clue.text}" [clue ${clue.id}].`
    : step
      ? `If it fits here, let it point the way to the story's next step: "${step}".`
      : null;
  return outcomeMeans({ check, success: true, missesBefore: 0, guardsBeat: false, untold });
}

// How things stand as a question is asked (check-memory-logic.ts
// standingMiss): the place, the light they see it in, what ails or helps them,
// and the clock. Null for a check that asks nothing, one in a fight, where
// each try costs an action and every round is another moment, and one that
// counts toward a goal of several successes, which is tried again by design.
export function askedUnder(campaign: Campaign, sheet: CharacterSheet, check: Checked, roll: { reason: string; seenIn?: Light; eased: boolean; against?: string }): AskedUnder | null {
  const fight = getActiveEncounter(campaign.id);
  if (!asksQuestion(check) || (fight && fight.kind !== "scene") || getSceneTracker(campaign.id)?.status === "running" || goalFromReason(roll.reason)) {
    return null;
  }
  const scene = [getCurrentLocation(campaign.id)?.id ?? "", rollerLight(campaign.id, sheet, roll.seenIn) ?? "", ...sheet.conditions.map(textKey).sort()].join("|");
  return { scene, instant: getClock(campaign.id).instant, eased: roll.eased, ...(roll.against !== undefined ? { against: textKey(roll.against) } : {}) };
}

// The miss a question asked again is answered with, or null for a roll. It is
// put on record as this turn's asking: the third asking gets them through at
// a price as a third miss does (check-outcome-logic.ts), so a question that is
// never rolled again does not shut the story either.
export function standingAnswer(campaign: Campaign, turnId: string, characterId: string, check: Checked, task: { key: string; stems: string[] }, now: { reason: string; asked: AskedUnder; dc: number | null }): { total: number; dc: number; means: string | null; note: string } | null {
  const miss = standingMiss(checkMemory(campaign.id), { check: task.key, characterId, turnId, stems: task.stems, asked: now.asked, dc: now.dc, spent: turnClockMinutes(campaign.id, turnId) });
  if (!miss?.asked || miss.total === null) {
    return null;
  }
  const roll = { reason: now.reason, dc: miss.dc, success: false, total: miss.total, asked: { ...miss.asked, stood: true } };
  const means = miss.asked.against === undefined ? settleCheck(campaign, turnId, characterId, check, task, roll) : settleContest(campaign, turnId, characterId, check, task, roll);
  return { total: miss.total, dc: miss.dc, means, note: standsNote(miss) };
}

// A contest's question on record: how the other side rolled is no DC of the
// task's, so its miss means what any first miss does.
export function settleContest(campaign: Campaign, turnId: string, characterId: string, check: Checked, task: { key: string; stems: string[] }, roll: { reason: string; dc: number; success: boolean | null; total: number | null; asked: AskedUnder }): string | null {
  setCheckMemory(campaign.id, rememberCheck(checkMemory(campaign.id), { check: task.key, stems: task.stems, characterId, turnId, at: new Date().toISOString(), ...roll }));
  return roll.success === false ? outcomeMeans({ check, success: false, missesBefore: 0, guardsBeat: false }) : null;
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
  roll: { reason: string; dc: number; success: boolean | null; total: number | null; raisedFrom?: number; group?: boolean; asked?: AskedUnder },
): string | null {
  const memory = checkMemory(campaign.id);
  const means =
    roll.success === false
      ? outcomeMeans({ check, success: false, missesBefore: missesBefore(memory, task.key, task.stems), guardsBeat: standsInBeat(campaign, task.stems), ...(roll.group ? { group: true } : {}) })
      : roll.success
        ? successMeans(campaign, check, task.stems)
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
      ...(roll.asked ? { asked: roll.asked } : {}),
    }),
  );
  return means;
}

// A check a player rolled for a call that named no difficulty: the total read
// against the ladder, as a roll the server threw is (invoke-roll.ts).
export function ladderOfLanded(pending: Pick<PendingRoll, "campaignId" | "kind" | "dc">, total: number): string | null {
  if ((pending.kind !== "skill_check" && pending.kind !== "ability_check") || pending.dc !== null) {
    return null;
  }
  // Only a card dealt before every check had its DC (assumedDc above).
  return ladderReading(total, strictnessShift(getCampaignById(pending.campaignId)?.gameSettings.gm?.strictness ?? "standard"));
}

// What a landed card's result means. For a miss: the check was put on record when its card
// was dealt, so the misses before it are counted with that try left out.
export function meansOfLanded(pending: Pick<PendingRoll, "campaignId" | "characterId" | "kind" | "dc" | "reason" | "parts" | "detail" | "turnId" | "carry">, total: number): string | null {
  if ((pending.kind !== "skill_check" && pending.kind !== "ability_check") || pending.dc === null || !pending.characterId) {
    return null;
  }
  const campaign = getCampaignById(pending.campaignId);
  if (!campaign) {
    return null;
  }
  const partyNames = listSheets(campaign.id).map((sheet) => sheet.name);
  const check = { skill: rollSkill(pending), ability: rollAbility(pending), tool: pending.carry?.tool ?? null };
  const task = checkTask(campaign, partyNames, check, pending.reason);
  if (total >= pending.dc) {
    return successMeans(campaign, check, task.stems);
  }
  const memory = checkMemory(campaign.id);
  // The try this card was dealt for is the last one on record for it.
  const own = memory.findLastIndex((memo) => memo.turnId === pending.turnId && memo.characterId === pending.characterId && memo.check === task.key);
  const before = own >= 0 ? [...memory.slice(0, own), ...memory.slice(own + 1)] : memory;
  return outcomeMeans({ check, success: false, missesBefore: missesBefore(before, task.key, task.stems), guardsBeat: standsInBeat(campaign, task.stems) });
}

// The check a ruling the table overruled was rolled for, asked again
// (dispute-settle.ts marks it): the roll that stands, judged at the DC the
// table's ruling put it at, or how a new roll is to be made so that what the
// first one had is not lost. The mark is taken either way, and it holds only
// until the GM has told the moment again: a check of the same task rolled
// later in the story is a new one.
export function takeOverruled(
  campaign: Campaign,
  characterId: string,
  task: { key: string; stems: string[] },
): { stands: { total: number; dc: number; success: boolean } } | { redo: { advantage: boolean; dice: string[] } } | null {
  const memory = checkMemory(campaign.id);
  const memo = overruledTry(memory, characterId, task.key, task.stems);
  if (!memo?.overruled) {
    return null;
  }
  const mark = memo.overruled;
  setCheckMemory(
    campaign.id,
    memory.map((entry) => {
      if (entry !== memo) {
        return entry;
      }
      const { overruled: taken, ...rest } = entry;
      void taken;
      return rest;
    }),
  );
  if (listRecentMessages(campaign.id, 40).some((message) => message.authorType === "dm" && message.seq > mark.seq)) {
    return null;
  }
  return mark.stands && memo.total !== null ? { stands: { total: memo.total, dc: memo.dc, success: memo.total >= memo.dc } } : { redo: { advantage: mark.advantage, dice: mark.dice } };
}
