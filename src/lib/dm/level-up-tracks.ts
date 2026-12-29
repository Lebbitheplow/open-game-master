// Fatigue and strife landing and easing, the Level Up add-on's two tracks
// (issue #1586; src/lib/srd/level-up-logic.ts). What a level does to rolls,
// speed and turns is its registry row's (src/lib/srd/level-up-conditions.ts);
// here is what a level brings once, as it is reached: a madness at strife 5
// and 7, doom at fatigue 7. The madness is the engine's own SRD 5.1 one, the
// nearest a 5.1 table has to Level Up's mental stress effects.
//
// Every door asks tracksPlayed first: a table without the add-on keeps
// "fatigued" as the story condition it always was.
//
// The import of afflictions.ts closes a ring (it lays its conditions through
// set-condition.ts, which calls here), so nothing of it is read at load.

import { allocateSeq, type Campaign } from "@/lib/db/campaigns";
import { getEnemy, patchEnemyConditions, type EncounterEnemy } from "@/lib/db/encounters";
import { insertSheetAudit } from "@/lib/db/sheet-audit";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { rollExpression } from "@/lib/dice";
import { inflictMadness } from "@/lib/dm/afflictions";
import { breakConcentration } from "@/lib/dm/concentration";
import { pruneMeta, type ConditionMeta, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import { killOutright } from "@/lib/dm/death";
import { MAX_CONDITIONS } from "@/lib/dm/set-condition";
import type { ToolError, ToolResult } from "@/lib/dm/tool-errors";
import { publishPersisted } from "@/lib/events";
import type { CharacterSheet, FullPatchSheetInput } from "@/lib/schemas/sheet";
import { conditionEffectsFor } from "@/lib/srd/condition-effects";
import { DOOMED, isLevelUpCondition, trackLevel, TRACK_MAX, withTrackLevel, type LevelTrack } from "@/lib/srd/level-up-logic";

const ROUNDS_PER_HOUR = 600;
// "Within 13 (2d12) hours": rolled as the doom lands, and kept from the
// table, who know only that it is coming.
const DOOM_HOURS = "2d12";

export function tracksPlayed(campaign: Pick<Campaign, "gameSettings">): boolean {
  return campaign.gameSettings.levelUp === true;
}

// Why a name kept for the add-on is refused at a table without it, or null.
// Laid there, it would vanish from every list the moment it was written.
export function addOnRefusal(campaign: Pick<Campaign, "gameSettings">, condition: string): ToolError | null {
  return isLevelUpCondition(condition) && !tracksPlayed(campaign)
    ? { error: `${condition} belongs to the Level Up add-on, which this campaign has switched off. SRD 5.1's own condition for being worn down is exhaustion.`, refused: "rules" }
    : null;
}

function write(campaign: Campaign, turnId: string, before: CharacterSheet, patch: FullPatchSheetInput, kind: "set_condition" | "clear_condition", delta: Record<string, unknown>, reason: string) {
  const updated = patchSheet(before.id, patch);
  const entry = insertSheetAudit({
    campaignId: campaign.id,
    characterId: before.id,
    turnId,
    kind,
    delta,
    reason,
    seq: allocateSeq(campaign.id),
    before,
    patch: patch as Record<string, unknown>,
  });
  publishPersisted(campaign.id, "sheet_audit", { entry, characterName: before.name });
  if (updated) {
    publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
  }
}

const says = (condition: string) => conditionEffectsFor(condition)?.summary ?? condition;

// The hours a doom runs, as the condition's own count.
export function doomMeta(): ConditionMeta {
  return { rounds: rollExpression(DOOM_HOURS).total * ROUNDS_PER_HOUR };
}

// One more level of a track on a character, with what the level brings. The
// immunities are asked by the caller (set-condition.ts), as exhaustion's are.
export function raiseTrack(campaign: Campaign, turnId: string, sheet: CharacterSheet, track: LevelTrack, reason: string): ToolResult {
  if (sheet.deathSaves?.dead) {
    return { error: `${sheet.name} is dead; ${track} has nothing left to take.`, retry: true };
  }
  const held = trackLevel(sheet.conditions, track);
  if (held >= TRACK_MAX) {
    return { ok: true, note: `${sheet.name} is already at ${track} ${TRACK_MAX}, the worst of it.` };
  }
  if (!held && sheet.conditions.length >= MAX_CONDITIONS) {
    return {
      error: `${sheet.name} already holds ${MAX_CONDITIONS} conditions, the most a sheet keeps, so ${track} was NOT applied. Clear one that has ended with clear_condition, then set it again.`,
      retry: true,
      currentConditions: sheet.conditions,
    };
  }
  const level = held + 1;
  const condition = `${track} ${level}`;
  const doomed = track === "fatigue" && level === TRACK_MAX && !sheet.conditions.includes(DOOMED);
  const conditions = [...withTrackLevel(sheet.conditions, track, level), ...(doomed ? [DOOMED] : [])];
  const meta = pruneMeta(conditions, sheet.conditionMeta as ConditionMetaMap);
  write(campaign, turnId, sheet, { conditions, conditionMeta: doomed ? { ...meta, [DOOMED]: doomMeta() } : meta }, "set_condition", { condition, ...(doomed ? { also: DOOMED } : {}) }, reason);
  const mad = track === "strife" && (level === 5 || level === TRACK_MAX)
    ? inflictMadness(campaign, turnId, getSheetById(sheet.id) ?? sheet, level === 5 ? "short" : "indefinite", {})
    : null;
  return {
    ok: true,
    condition,
    level,
    effects: says(condition),
    ...(mad ? { madness: mad } : {}),
    ...(doomed ? { doomed: `${sheet.name} is doomed: they die within a day, unless magic as strong as a 7th-level spell ends it (clear_condition "doomed").` } : {}),
    note: `A long rest eases ${track} by one level.`,
  };
}

// One level off, as clear_condition takes one of exhaustion.
export function easeTrack(campaign: Campaign, turnId: string, sheet: CharacterSheet, track: LevelTrack, reason: string): ToolResult {
  const held = trackLevel(sheet.conditions, track);
  if (!held) {
    return { error: `${sheet.name} has no ${track}.`, retry: true, currentConditions: sheet.conditions };
  }
  const conditions = withTrackLevel(sheet.conditions, track, held - 1);
  write(campaign, turnId, sheet, { conditions, conditionMeta: pruneMeta(conditions, sheet.conditionMeta as ConditionMetaMap) }, "clear_condition", { condition: track, level: held - 1 }, reason);
  return { ok: true, cleared: held === 1 ? `${track} (fully recovered)` : `one level (now ${track} ${held - 1})` };
}

// A creature's level, set as its exhaustion is (enemy-exhaustion.ts): one more
// than it has when none is named, 0 taking it off. Neither madness nor the
// hours of a doom are rolled for one: a fight is over long before either.
export function setEnemyTrack(enemy: EncounterEnemy, track: LevelTrack, level: number | undefined): Record<string, unknown> {
  const fresh = getEnemy(enemy.id) ?? enemy;
  const next = Math.max(0, Math.min(TRACK_MAX, level ?? trackLevel(fresh.conditions, track) + 1));
  const conditions = withTrackLevel(fresh.conditions, track, next);
  patchEnemyConditions(fresh.id, conditions, pruneMeta(conditions, fresh.conditionMeta as ConditionMetaMap));
  return next === 0
    ? { ok: true, name: enemy.displayName, cleared: track }
    : { ok: true, name: enemy.displayName, condition: `${track} ${next}`, effects: says(`${track} ${next}`) };
}

// Whether a stat block's line of condition immunities keeps this off it. A
// 5.1 block says exhaustion where Level Up's says fatigue, and what cannot be
// stunned cannot be rattled.
export function blockResistsLevelUp(conditionImmune: string, name: LevelTrack | "rattled"): boolean {
  const listed = conditionImmune.toLowerCase();
  const also = { fatigue: "exhaustion", strife: "strife", rattled: "stunned" }[name];
  return listed.includes(name) || listed.includes(also);
}

// A doom whose hours have run out: the character dies of it, on the clock or
// in a fight. The line for the table, or null when they are dead already.
export function settleDoom(campaign: Campaign, turnId: string | null, sheetId: string): string | null {
  const sheet = getSheetById(sheetId);
  if (!sheet || sheet.deathSaves?.dead) {
    return null;
  }
  breakConcentration(campaign, turnId, sheet.id, "died of their doom");
  killOutright(campaign, turnId, getSheetById(sheet.id) ?? sheet, "the doom upon them");
  return `${sheet.name}'s doom comes for them: they die.`;
}
