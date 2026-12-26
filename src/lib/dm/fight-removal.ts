import type { Campaign } from "@/lib/db/campaigns";
import { getBattleMapForEncounter, getTokenByRef, removeTokenByRef } from "@/lib/db/battle-maps";
import { getDatabase } from "@/lib/db/core";
import { closeStandInTurn, getAwaitingTurn, openStandInTurn, saveDmTurn } from "@/lib/db/dm-turns";
import {
  deleteEnemy,
  getActiveEncounter,
  getEnemy,
  listEnemies,
  saveEncounter,
  setEncounterDeclarations,
  setEncounterSides,
  turnKey,
  type Encounter,
  type EncounterEnemy,
} from "@/lib/db/encounters";
import { recordRemoval, type RemovalSnapshot } from "@/lib/db/fight-removals";
import { insertCampaignMessage } from "@/lib/db/messages";
import { getNpcById } from "@/lib/db/npcs";
import { listSheets } from "@/lib/db/sheets";
import { dissolveTurn, holdPrune, listKeptRows, releasePrune } from "@/lib/db/turn-rows";
import { publishWithSeq } from "@/lib/events";
import { hiddenNow } from "@/lib/dm/board-hidden";
import { standingOn } from "@/lib/dm/combatant";
import { openTurnHeldForNobody, settleTurn, turnHolder } from "@/lib/dm/encounter-tools";
import { publishEncounter } from "@/lib/dm/enemy-damage";
import { partPair } from "@/lib/dm/enemy-riders";
import { asEventTurn } from "@/lib/dm/fight-events";
import { letGoOfEverything } from "@/lib/dm/fight-removal-holds";
import { removalRows, tracesOf, withoutCombatant } from "@/lib/dm/fight-removal-logic";
import { runInTurnScope } from "@/lib/dm/job-control";
import { forgetHitsOf } from "@/lib/dm/last-hit";
import { forgetTriggersOf } from "@/lib/dm/last-save";
import { publishBattleMapUpdate } from "@/lib/dm/map-tools";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { withdrawRollsAbout } from "@/lib/dm/pending-roll-land";

// "Take out of the fight": a creature that should not be in this fight (the
// GM fielded one too many, the storyteller brought a prisoner into it) goes,
// as a miniature is picked up off the table. enemy_flees is not that: it
// waits for the creature's turn, draws opportunity attacks, refuses the
// restrained and records an escape.
//
// The creature's row leaves the fight whole, so nothing that reads the fight
// later (its experience, its summary, who won it, an NPC's record, GAME
// STATE) has to know; what its going changed is kept for as long as the fight
// runs, and puts it back (src/lib/dm/fight-return.ts). It is a person's
// correction, never a tool the storyteller is given.

// Whether damage was dealt to it or by it in this fight: then taking it out
// is asked about first. One that arrived hurt (a prisoner fielded down, a foe
// back from an earlier fight) was not hurt here.
export function foughtHere(enemy: EncounterEnemy): boolean {
  if (enemy.currentHp < enemy.maxHp && !enemy.carriedFrom && !enemy.npcId) {
    return true;
  }
  return Boolean(
    getDatabase()
      .prepare(
        `SELECT 1 FROM rolls WHERE campaign_id = ? AND roll_kind = 'damage' AND total > 0
           AND ((applied = 1 AND target_enemy_id = ?) OR json_extract(attacker_json, '$.id') = ?) LIMIT 1`,
      )
      .get(enemy.campaignId, enemy.id, enemy.id),
  );
}

// Whom the table's own line names. A name in the transcript counts as heard
// (cast.ts noteNamesHeard) and is written to that NPC's record, so one the
// party has not met is not named by a correction that says they were never
// here.
export function nameForTheTable(enemy: { displayName: string; npcId?: string }): string {
  const npc = enemy.npcId ? getNpcById(enemy.npcId) : null;
  return npc && !npc.metAt && !npc.heardAt ? "One combatant" : enemy.displayName;
}

export function sayAtTheFight(campaign: Campaign, content: string) {
  const seq = tableNoteSeq(campaign.id);
  const message = insertCampaignMessage({ campaignId: campaign.id, seq, authorType: "system", glyph: "cue-battle", content });
  publishWithSeq(campaign.id, seq, "message_added", { message });
}

// The storyteller's turn that waits on dice reads the fight as it was when
// it parked: what a person has changed under it since goes into its
// conversation before it goes on.
export function tellWaitingTurn(campaign: Campaign, line: string) {
  const turn = getAwaitingTurn(campaign.id);
  if (turn && turn.actor !== "human_dm") {
    turn.conversation.push({ role: "user", content: `[GAME STATE UPDATE] ${line}` });
    saveDmTurn(turn);
  }
}

// The fight's own row, its sides and its declarations, each by its writer.
export function saveFight(fight: Encounter) {
  saveEncounter(fight);
  setEncounterSides(fight.id, fight.sides);
  setEncounterDeclarations(fight.id, fight);
}

// The spell each caster holds now ("<caster id>" -> spell): a hold laid on
// the creature by one of them ends if the caster has let go of it by the
// time the creature is back.
export function spellsHeld(campaignId: string, encounterId: string): Record<string, string> {
  return Object.fromEntries([
    ...listSheets(campaignId).flatMap((sheet) => (sheet.concentratingOn ? [[sheet.id, sheet.concentratingOn]] : [])),
    ...listEnemies(encounterId).flatMap((enemy) => (enemy.concentration ? [[enemy.id, enemy.concentration]] : [])),
  ]);
}

// Everything its going changes, done under a turn opened for it alone, so
// the turn journal keeps each row as it was (src/lib/db/turn-journal.ts). The
// turn is dissolved again: this is nobody's turn, and no revert is owed it.
function lift(campaign: Campaign, fight: Encounter, enemy: EncounterEnemy): RemovalSnapshot {
  const map = getBattleMapForEncounter(fight.id);
  const token = map ? getTokenByRef(map.id, enemy.id) : null;
  const traces = tracesOf(fight, enemy.id);
  const spells = spellsHeld(campaign.id, fight.id);
  const turn = openStandInTurn(campaign.id);
  holdPrune(turn.id);
  try {
    runInTurnScope(turn.id, () => {
      letGoOfEverything(campaign, enemy);
      partPair(campaign, getEnemy(enemy.id) ?? enemy, true);
      saveFight(withoutCombatant(getActiveEncounter(campaign.id) ?? fight, enemy.id));
      if (map) {
        removeTokenByRef(map.id, enemy.id);
      }
      deleteEnemy(enemy.id);
    });
    closeStandInTurn(turn);
    return {
      traces,
      spells,
      rows: removalRows(listKeptRows(turn.id), enemy.id),
      stood: map && token ? { mapId: map.id, x: token.x, y: token.y } : null,
      turn: "",
    };
  } finally {
    dissolveTurn(campaign.id, turn.id);
    releasePrune(campaign.id, turn.id);
  }
}

export type TakenOut = {
  name: string;
  hidden: boolean;
  // No foe is left standing: the fight stays open, and whoever runs it is
  // offered to call it off with no experience.
  lastFoe: boolean;
};

export function takeOutOfFight(campaign: Campaign, enemyId: string): TakenOut | null {
  const fight = getActiveEncounter(campaign.id);
  const enemy = getEnemy(enemyId);
  if (!fight || !enemy || enemy.encounterId !== fight.id) {
    return null;
  }
  const hidden = hiddenNow(fight.id).has(enemy.id);
  const holder = turnHolder(campaign.id);
  const snapshot = lift(campaign, fight, enemy);
  forgetHitsOf(campaign.id, enemy.id);
  forgetTriggersOf(campaign.id, enemy.id);
  const gone = `${enemy.displayName} was taken out of the fight.`;
  tellWaitingTurn(campaign, `${gone} It was never part of it: do not narrate it, its leaving or its death.`);
  if (!hidden) {
    sayAtTheFight(campaign, `${nameForTheTable(enemy)} was taken out of the fight.`);
  }
  // The turn passes on outside the snapshot, as an End Turn passes it: it is
  // a turn of the fight, not something the creature's return takes back.
  asEventTurn(campaign.id, () => {
    if (snapshot.traces.due) {
      openTurnHeldForNobody(campaign);
    }
    settleTurn(campaign, holder);
  });
  const after = getActiveEncounter(campaign.id);
  if (after) {
    snapshot.turn = turnKey(after);
    recordRemoval({ campaignId: campaign.id, encounterId: after.id, enemyId: enemy.id, name: enemy.displayName, hidden, snapshot });
  }
  // The cards last: closing one may run what it held back, and that finds
  // the creature gone.
  withdrawRollsAbout(campaign, { id: enemy.id, name: enemy.displayName }, `${gone} Nothing is rolled against it, and nothing lands.`);
  publishEncounter(campaign.id);
  publishBattleMapUpdate(campaign.id);
  return { name: enemy.displayName, hidden, lastFoe: Boolean(after) && !foeStanding(campaign.id) };
}

// Whether anyone still fights the party, as the fight's own end reads it: a
// foe lying knocked out does not, and a character turned on the party does.
// Read off the rows' status, the lead who took out the last goblin on its
// feet was not asked whether the fight was over while another lay senseless.
export function foeStanding(campaignId: string): boolean {
  const fight = getActiveEncounter(campaignId);
  return Boolean(fight && standingOn(campaignId, fight, "foe").length);
}
