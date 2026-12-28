// What the narration that stands told of the fight, carried out by the
// server when no call was left to make it (issue 1316).
//
// The turn loop sends a reply back once when its prose ends the fight or runs
// a foe out of it with no end_encounter or enemy_flees behind it, but only
// while a call with tools is left (src/lib/dm/turn.ts). On the turn's last
// replies none is: the story told the table the drill was stopped, or the
// goblin gone into the trees, and the board kept the encounter, the foe and
// its turn. The end-of-turn guard reads the narration that stands for those
// claims (src/lib/dm/narration-guard.ts), and this makes the calls the story
// already made, through the turn's own rails, as item hand-offs the story
// showed are carried out (src/lib/dm/item-claims.ts).
//
// end_encounter is never refused, and a fight called off with foes standing
// is a truce, as the outcome read off the roster has it (encounter-logic.ts
// resolveEncounterOutcome). enemy_flees holds its rules: a foe goes on its own
// turn and may be stopped on the way out, and a refusal leaves it where it
// stands, as the engine says. A claim that names a kind of foe several share
// ("goblin" for two goblins) names none of them in particular and is left.

import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { liveStateFor } from "@/lib/dm/claims";
import { cutKeepingEnough, type NarrationClaim } from "@/lib/dm/claims-logic";
import { fightEnded, fleeingFoes, UNSTARTED_FIGHT, unstartedFightNote } from "@/lib/dm/engine-boundary";
import { insertFact, listActiveFacts, setFactStatus } from "@/lib/db/facts";
import { normalizeSubject } from "@/lib/dm/fact-logic";
import { publishEphemeral } from "@/lib/events";

export type FightCall = { name: "end_encounter" | "enemy_flees"; args: Record<string, unknown> };

// Carries out the fight's end, or else each foe's going, that the narration
// told; returns how many calls the engine took.
export async function settleFightTold(
  campaign: Campaign,
  turn: Pick<DmTurn, "id"> & Partial<Pick<DmTurn, "narrationParts">>,
  claims: readonly NarrationClaim[],
  run: (call: FightCall) => Promise<Record<string, unknown>>,
): Promise<number> {
  if (!claims.length || !getActiveEncounter(campaign.id)) {
    return 0;
  }
  const failed = (result: Record<string, unknown>) => typeof result.error === "string";
  if (fightEnded(claims)) {
    const result = await run({ name: "end_encounter", args: { outcome: "truce" } });
    console.warn(`[fight-told] turn ${turn.id}: the story ended the fight with no end_encounter; the server ${failed(result) ? `could not end it (${String(result.error)})` : "ended it as a truce"}`);
    return failed(result) ? 0 : 1;
  }
  let gone = 0;
  for (const foe of fleeingFoes(claims, liveStateFor(campaign.id), campaign.gameSettings.tableLanguage)) {
    if (foe.enemyIds.length !== 1) {
      console.warn(`[fight-told] turn ${turn.id}: the story ran off one of ${foe.enemyIds.length} foes called "${foe.name}" with no enemy_flees; none of them is named, so none was moved`);
      continue;
    }
    const result = await run({ name: "enemy_flees", args: { enemyId: foe.enemyIds[0] } });
    if (failed(result)) {
      console.warn(`[fight-told] turn ${turn.id}: the story ran off ${foe.name} with no enemy_flees, and the engine kept it in the fight: ${String(result.error)}`);
      // The foe stays on the board with its turn in the order, so the
      // sentence that ran it off goes from what the table reads: "It retreats
      // into the dark water below the stair, gone." stood, and on its next
      // turn the thing that was gone struck (full arc run 2026-12-26). Cut
      // only while enough of the story is left to read.
      const cut = turn.narrationParts ? cutKeepingEnough(turn.narrationParts, [foe.quote]) : null;
      if (turn.narrationParts && cut && cut.how !== "whole" && cut.parts.join("").trim()) {
        turn.narrationParts.length = 0;
        turn.narrationParts.push(...cut.parts);
      }
    } else {
      gone += 1;
    }
  }
  return gone;
}

// By the subject, as the facts table keeps it (normalized).
function isFightNote(subject: string): boolean {
  return subject === normalizeSubject(UNSTARTED_FIGHT);
}

// Whether a fact is the note below while a fight runs: the prompt leaves it
// out then (turn.ts). A fight opened since the note was written, from the
// GM's console by whoever read the story and saw no board, is the fight it
// asks for; read in that fight, the note says no foe exists and sends the
// narrator to start_encounter, which is refused while one runs.
export function fightNoteAnswered(campaignId: string, subject: string): boolean {
  return isFightNote(subject) && Boolean(getActiveEncounter(campaignId));
}

// A fight the narration that stands started with no encounter behind it
// (engine-boundary.ts fightStartOwed): the server cannot start it, since the
// prose names no creature it could stat, so the GM reads a note on the next
// turn, as for a thing the story moved (item-claims.ts). A note lasts the one
// exchange it was written for, and none is left while a fight runs.
export function noteUnstartedFight(campaign: Campaign, turn: Pick<DmTurn, "id">, claims: readonly NarrationClaim[]): boolean {
  let changed = false;
  for (const fact of listActiveFacts(campaign.id).filter((entry) => isFightNote(entry.subject))) {
    setFactStatus(fact.id, "retired");
    changed = true;
  }
  const note = getActiveEncounter(campaign.id) ? null : unstartedFightNote(claims);
  if (note) {
    insertFact({ campaignId: campaign.id, category: "party", subject: UNSTARTED_FIGHT, fact: note, knownBy: "dm", source: "manual" });
    console.warn(`[fight-told] turn ${turn.id}: the story started a fight with no start_encounter on a reply that could no longer start it; the GM reads a note next turn`);
    changed = true;
  }
  if (changed) {
    publishEphemeral(campaign.id, "facts_updated", {});
  }
  return Boolean(note);
}
