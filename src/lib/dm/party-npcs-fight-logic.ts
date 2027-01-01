// Everyone who travels with the party is at its fights (user decision after
// live play: a fight with Brakk alone on the board while the captain, her
// guards and two chained prisoners stood beside him read as broken). Each
// tracked NPC following the party takes the field on the party's side as an
// enemy row (src/lib/dm/combat-sides-logic.ts lets any row stand there),
// with a plain stat block; a prisoner in bonds is on the board, can be
// struck, and has no turn (turn-seats.ts). A friend the scene has beside the party is there
// too: a fight around the woman the party came to free had no token for her
// while a hero held her hand (arc run 2026-12-28). The other half is
// src/lib/dm/party-npcs-fight.ts.
//
// Pure, so scripts/test-party-npcs-fight.mjs can drive it.

import { commonWords, containsPhrase, textKey, words } from "../language/text-logic.ts";
import type { NpcState } from "./npc-state-logic.ts";

// A free person with their weapons fights as the plain soldier the party's
// level calls for (SRD 5.1, Nonplayer Characters); someone disarmed or a
// prisoner as a commoner. An NPC with their own stat block keeps it, and one
// the plan made a creature for fights as that. Every ally was a guard with
// 11 hit points before, at any level: one stray blow killed the captain the
// whole story stood on.
export const UNARMED_ALLY_BLOCK = "commoner";
const ALLY_LADDER: ReadonlyArray<{ from: number; block: string }> = [
  { from: 9, block: "gladiator" },
  { from: 6, block: "veteran" },
  { from: 4, block: "bandit-captain" },
  { from: 2, block: "scout" },
  { from: 1, block: "guard" },
];

export function allyBlockAt(level: number): string {
  return (ALLY_LADDER.find((rung) => level >= rung.from) ?? ALLY_LADDER.at(-1)!).block;
}

// Whether the block of what they do (a priest, a knight, a mage) stands in
// for the ladder's: when it is at least as strong, and not past the party.
export function roleBlockServes(role: { cr: number }, ladder: { cr: number }, level: number): boolean {
  return role.cr >= ladder.cr && role.cr <= Math.max(ladder.cr, level);
}

// The most friends of the scene a fight fields beside those who travel with
// the party: a square full of well-wishers is not twelve turns a round.
export const MOST_FRIENDS = 4;

// The words of these people's names that single one of them out in this
// story: not a word two of them share, nor one the text writes in lower case
// somewhere ("captain", "mother"), which marks a title and nobody.
function ownWords(person: { names: readonly string[] }, others: ReadonlyArray<{ names: readonly string[] }>, common: ReadonlySet<string>): string[] {
  // As written with a capital: the "the" of "the ferryman" names nobody.
  const wordsOf = (names: readonly string[]) =>
    new Set(names.flatMap((name) => words(name)).filter((word) => word.length >= 3 && word[0] !== word[0].toLowerCase()).map((word) => textKey(word)));
  const shared = new Set(others.flatMap((other) => [...wordsOf(other.names)]));
  return [...wordsOf(person.names)].filter((word) => !shared.has(word) && !common.has(word));
}

// Whom of the cast the scene has just spoken of, by a name, an alias or the
// one word of it that is theirs alone ("Quill" for Mother Quill).
export function spokenOf<Person extends { names: readonly string[] }>(cast: readonly Person[], scene: readonly string[]): Array<{ person: Person; as: string[] }> {
  const text = scene.join("\n");
  const common = commonWords(scene);
  return cast.flatMap((person) => {
    const others = cast.filter((other) => other !== person);
    const as = [...person.names, ...ownWords(person, others, common)].filter((name) => Boolean(textKey(name)) && containsPhrase(text, name));
    return as.length ? [{ person, as }] : [];
  });
}

export type AllyField = {
  // The block they need whoever they are (the disarmed, a prisoner), or null
  // for the one the party's level calls for.
  block: string | null;
  // Conditions the row opens with: a prisoner in bonds is restrained and
  // can take no action; one lying senseless is down.
  conditions: string[];
  down: boolean;
};

// How a tracked NPC following the party takes the field, or null when they
// do not (the dead).
export function allyField(state: NpcState): AllyField | null {
  if (state.condition === "dead") {
    return null;
  }
  const bound = state.custody === "captive" && state.restraint !== "none";
  const block = state.custody === "captive" || state.disarmed ? UNARMED_ALLY_BLOCK : null;
  const down = state.condition === "unconscious";
  const conditions = [...(bound ? ["restrained", "incapacitated"] : []), ...(down ? ["unconscious"] : [])];
  return { block, conditions, down };
}

// What the fight left an NPC who fought on the party's side as, for their
// record (npc_state): killed, knocked out, back on their feet, or as they
// were. Healed in the fight and still down in the record, they fell again as
// the next one opened; cut loose in it, they were in bonds again.
export function stateAfterFight(state: NpcState, row: { status: string; currentHp: number; conditions?: readonly string[] }): NpcState {
  const bound = allyField(state)?.conditions.includes("restrained");
  if (bound && row.status === "alive" && row.conditions && !row.conditions.includes("restrained")) {
    return stateAfterFight({ ...state, restraint: "none" }, row);
  }
  if (row.status === "dead") {
    return { ...state, condition: "dead" };
  }
  if (row.status === "alive" && row.currentHp <= 0) {
    return { ...state, condition: "unconscious" };
  }
  if (row.status === "alive" && state.condition === "unconscious") {
    return { ...state, condition: "up" };
  }
  return state;
}

// What the fight left a tracked NPC who fought against the party as, for
// their record: dead when it killed them, and otherwise as they were. A foe
// knocked out for capture, one who fled and one who yielded are alive, and
// what becomes of them is the story's to say (npc_state). Without this the
// record of an NPC the party killed stayed "up", and the roster listed them
// alive once the day the last fight's own line lasts was over.
export function foeStateAfterFight(state: NpcState, row: { status: string }): NpcState {
  return row.status === "dead" ? { ...state, condition: "dead" } : state;
}
