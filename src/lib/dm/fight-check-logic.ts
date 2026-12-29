// A check sent with request_roll in a fight that is really an action of the
// character's turn. Hide and Grapple each have their rules in take_action:
// the hidden condition and who it holds against, the contest the server
// rolls both sides of, the action or the attack it costs. Sent as a bare
// Stealth or Athletics check they rolled a d20 against a DC the model made
// up: nobody hidden, nobody held, nothing spent (audit of 2026-12-06, B11).
//
// Read narrowly, by the call's fields and never its words. Only the
// character's own turn has an action to take, a Stealth check aimed at one
// creature is the contest request_roll rolls (prompt-rules.ts), and an
// Athletics check against a DC is a climb or a jump. Pure, for
// scripts/test-wrong-tool-routing.mjs.
import type { ToolError } from "@/lib/dm/tool-errors";

export type FightCheck = { kind: string; skillId: string | null; againstEnemyId?: string; againstMonster?: string };

export function fightActionRefusal(check: FightCheck, who: string, ownTurn: boolean): ToolError | null {
  if (!ownTurn || check.kind !== "skill_check") {
    return null;
  }
  const aimed = Boolean(check.againstEnemyId?.trim());
  if (check.skillId === "stealth" && !aimed && !check.againstMonster?.trim()) {
    return {
      error: `In a fight, hiding is ${who}'s action: call take_action with characterId and action "hide". It rolls their Stealth against the enemies, makes them hidden on a success and spends the action. Nothing was rolled.`,
      retry: true,
    };
  }
  if (check.skillId === "athletics" && aimed) {
    return {
      error: `In a fight, an Athletics contest against an enemy is an action of ${who}'s turn: call take_action with action "grapple" or "shove" and targetEnemyId (action "improvise" for any other contest). The server rolls both sides and applies the result. Nothing was rolled.`,
      retry: true,
    };
  }
  return null;
}

// A skill check request_roll did roll for a character on their own turn,
// with the turn's action still theirs. The roll is free on purpose: lore
// recalled, a thing noticed and a save are all rolled this way. But a deed
// rolled the same way cost nothing either: a rite spoken each round of a
// fight was a free check, told as the round's work, with the action still
// there to spend (arc run 2026-12-26). The answer says the check was free and
// names the door for a deed that takes the action (SRD 5.1, Improvising an
// Action), so the GM can tell which of the two it rolled.
export function freeCheckNote(check: FightCheck, who: string, ownTurn: boolean, actionUnspent: boolean): string | null {
  if (!ownTurn || !actionUnspent || check.kind !== "skill_check") {
    return null;
  }
  return `This check spent no action: ${who} still has theirs this turn. Knowing or noticing something costs none. A deed that takes the action (a rite spoken, a lever pulled, a thing forced) is take_action with action "improvise", which rolls the check and spends it.`;
}
