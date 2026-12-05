// What the GM is told about the dice players roll themselves: who, with
// which hand, for which kinds of roll, and how the game waits for them.
//
// One block for both reasons a roll parks (src/lib/dice/held-rolls.ts):
// physical dice, where the player enters the faces they rolled, and digital
// dice held for the player, where they press Roll and the server draws the
// number. Until issue 1239 the GM read one rule written for physical dice,
// whoever held the roll, and was told a player on digital dice would "enter
// the number they rolled".
//
// The block rides in the turn-to-turn part of the game state, never in the
// rules: who rolls their own dice is each player's own choice, changed at any
// moment from the Dice menu, and a rule in the cached start of the prompt
// rewrote the whole cache each time it changed (about 89K tokens on the
// reporter's table). The part after THIS_MOMENT_HEADING is read afresh every
// turn anyway, so a toggle costs only its own lines there.
//
// Pure: no database, no alias imports beyond the dice module, so
// scripts/test-real-dice-prompt.mjs reads it as the GM does.
import { ROLL_GROUPS, type HeldHand, type RollGroup } from "@/lib/dice/held-rolls";

export type HeldDiceSeat = {
  // The character's name and the player's, as the Party list says them.
  name: string;
  player: string;
  hands: readonly HeldHand[];
};

// The kinds of roll in the GM's words. An attack and its damage are one
// choice (held-rolls.ts ROLL_GROUPS), so they are named together.
const GROUP_WORDS: Record<RollGroup, string> = {
  initiative: "initiative",
  attack: "attacks and their damage",
  check: "checks",
  save: "saves",
  other: "other dice (healing, hit dice)",
};

export const HELD_DICE_HEADING = "Dice the players roll themselves";

function groupWords(groups: readonly RollGroup[]): string {
  if (groups.length === ROLL_GROUPS.length) {
    return "every roll";
  }
  return groups.map((group) => GROUP_WORDS[group]).join(", ");
}

function handWords(held: HeldHand): string {
  const kinds = groupWords(held.groups);
  return held.hand === "physical"
    ? `PHYSICAL dice for ${kinds} (their roll card waits until they enter the faces they rolled)`
    : `on-screen dice for ${kinds} (their roll card waits until they press Roll; the server draws the number)`;
}

export function heldDiceSeatLine(seat: HeldDiceSeat): string {
  const covered = new Set(seat.hands.flatMap((held) => held.groups));
  const rest = covered.size < ROLL_GROUPS.length ? "; the server rolls the rest at once" : "";
  return `- ${seat.name}, played by ${seat.player}: ${seat.hands.map(handWords).join("; ")}${rest}.`;
}

// Empty when every present character's dice are the server's, so such a
// table's prompt carries nothing of this.
export function heldDiceBlock(seats: readonly HeldDiceSeat[]): string {
  const held = seats.filter((seat) => seat.hands.length > 0);
  if (!held.length) {
    return "";
  }
  return [
    `${HELD_DICE_HEADING} (everyone else's dice roll on the server the moment they are called, so never ask anyone for a number):`,
    ...held.map(heldDiceSeatLine),
    `When a call of yours rolls for one of these characters (request_roll, pc_attack, a check or save a tool forces), the game shows that player their roll card and pauses until the roll is in. The card does the asking: send the call with no narration beside it, and narrate once the result is back. A pc_attack whose attack roll is theirs pauses twice: first for the d20, and on a hit again for the damage dice; the server adjudicates and applies both.`,
  ].join("\n");
}
