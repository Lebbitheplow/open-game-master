// Leaders the party has to find, run by the engine (issue 1501, step 5). The
// rules say whether a leader shows and what a study finds
// (src/lib/dm/leader-logic.ts); this reads the fight for them, rolls the
// hero's Insight as every check a tool makes is rolled (contest-roll.ts),
// and keeps what the party has read on the fight's own row.
//
// Reached three ways. A hero's take_action "search" with skill "insight"
// (action-tools.ts), which the Hand's Study card sends: no new tool and no
// new word in the action list. A leader's rally (rally.ts), which a hero's
// passive Perception may catch. And the fight's view (encounter-view.ts),
// which asks only what the party knows.
//
// Imported by rally.ts, so it must not import enemy-actions, encounter-tools,
// map-tools or rally-turn.

import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { activePublicEncounter } from "@/lib/db/encounter-view";
import { getEncounterLeaderRead, listEnemies, setEncounterLeaderRead, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { getSheetById } from "@/lib/db/sheets";
import { publishPersisted } from "@/lib/events";
import { hiddenNow } from "@/lib/dm/board-hidden";
import { passiveScore } from "@/lib/dm/check-tools";
import { sheetsOnSide } from "@/lib/dm/combatant";
import { sheetOutOfFight } from "@/lib/dm/combat-sides-logic";
import { rollCharacterCheck } from "@/lib/dm/contest-roll";
import {
  LEADER_DC,
  leaderFacts,
  rallyNoticeNote,
  rallyNoticedBy,
  readAfterStudy,
  studyBar,
  studyNote,
  studyOutcome,
  studyRefusal,
} from "@/lib/dm/leader-logic";
import { ledSide, ledWays, partyLeaderFacts } from "@/lib/dm/leader-side";
import type { ToolResult } from "@/lib/dm/tool-errors";
import { silenceAround } from "@/lib/dm/zone-rules";
import { checkSaid } from "@/lib/roll-parts";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { isConditionNamed } from "@/lib/srd/feature-names";

// The party has learned who leads the side, or that nobody does: kept, and
// every screen told, so the mark is drawn and the card leaves the Hand.
function keepRead(campaign: Campaign, encounterId: string, read: string) {
  setEncounterLeaderRead(encounterId, read);
  publishPersisted(campaign.id, "encounter_updated", { encounter: activePublicEncounter(campaign.id) });
}

// A hero studies the enemy for its leader: their action, and an Insight
// check the engine rolls. `spend` pays for the action, called once the study
// is known to have something to read and before the die is thrown: a refusal
// spends nothing.
export function studyFoes(campaign: Campaign, turn: DmTurn, sheet: CharacterSheet, encounter: Encounter | null, spend: () => void): ToolResult {
  if (!encounter || (encounter.kind ?? "fight") !== "fight") {
    return { error: "Search is a Perception or an Investigation check. With Insight it studies the enemy for its leader, which needs a fight. Nothing was spent.", retry: true };
  }
  const rows = listEnemies(encounter.id);
  const side = ledSide(encounter, rows, hiddenNow(encounter.id));
  const ways = ledWays(encounter, rows);
  const read = getEncounterLeaderRead(encounter.id);
  const bar = studyBar(side, read, ways);
  if (bar) {
    const { leaderId } = leaderFacts(side, read, ways);
    return studyRefusal(sheet.name, bar, side.find((creature) => creature.id === leaderId)?.name ?? null);
  }
  spend();
  const check = rollCharacterCheck(campaign, sheet, { skill: "insight", dc: LEADER_DC }, checkSaid("search", { named: true }), turn);
  const outcome = studyOutcome(side, read, check.total, ways);
  const learned = readAfterStudy(outcome, side);
  if (learned !== null) {
    keepRead(campaign, encounter.id, learned);
  }
  return {
    ok: true,
    action: "Search",
    skill: "insight",
    total: check.total,
    dc: LEADER_DC,
    ...(outcome.found === "leader" ? { leaderId: outcome.id } : {}),
    ...(check.notes.length ? { notes: check.notes } : {}),
    note: studyNote(sheet.name, check.total, outcome),
  };
}

// A hero as a rally's call reaches them: hearing as the rally reads it of
// its own side (rally.ts unhearing): not deafened, not unconscious, and no
// Silence where they stand.
function listener(campaign: Campaign, stale: CharacterSheet) {
  const sheet = getSheetById(stale.id) ?? stale;
  const deaf = sheet.conditions.some((entry) => isConditionNamed(entry, "deafened") || isConditionNamed(entry, "unconscious"));
  return {
    name: sheet.name,
    passive: passiveScore(campaign, sheet, "perception"),
    hears: !sheetOutOfFight(sheet) && !deaf && silenceAround(campaign.id, sheet.id) === null,
  };
}

// A rally has been called by `rallier`. When it is the side's leader and the
// party had not found it, each hero who heard the call may catch who made
// it (passive Perception). Returns what the rally's result adds for the GM,
// and whether the party now knows; null when there was nothing to catch: the
// leader was known already, is kept off the party's board, or the caller is
// an officer a person running the table named, who leads nobody here.
export function noticeRally(campaign: Campaign, encounter: Encounter, rallier: EncounterEnemy): { note: string; known: boolean } | null {
  const rows = listEnemies(encounter.id);
  const side = ledSide(encounter, rows, hiddenNow(encounter.id));
  const facts = leaderFacts(side, getEncounterLeaderRead(encounter.id), ledWays(encounter, rows));
  const leader = side.find((creature) => creature.id === facts.leaderId);
  if (!leader || leader.id !== rallier.id || facts.known || !leader.seen) {
    return null;
  }
  const heroes = sheetsOnSide(campaign.id, encounter, "party").filter((sheet) => !encounter.awayIds.includes(sheet.id));
  const noticed = rallyNoticedBy(heroes.map((sheet) => listener(campaign, sheet)));
  if (noticed.length) {
    keepRead(campaign, encounter.id, leader.id);
  }
  return { note: rallyNoticeNote(leader.name, noticed), known: noticed.length > 0 };
}

// Whether the party knows this creature leads its side now: the name a line
// the table reads may give a rally's caller (rally-turn.ts).
export function partyKnowsLeader(encounter: Pick<Encounter, "id" | "sides">, enemyId: string): boolean {
  const facts = partyLeaderFacts(encounter, listEnemies(encounter.id), hiddenNow(encounter.id));
  return facts.known && facts.leaderId === enemyId;
}
