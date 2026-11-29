// The words for who rolls a player's dice (src/lib/dice/held-rolls.ts), and
// what the dice picker sends. Apart from the picker itself (MyDiceDialog.tsx)
// so the table can say the choice, on its Dice menu and party card, without
// carrying the picker in its first load.

import { diceChoicesOf, diceFlagsOf, uniformDiceHand, type DiceChoices, type DiceHand, type HeldRollMember, type RollGroup } from "@/lib/dice/held-rolls";

type Translate = (key: string, vars?: Record<string, string | number>) => string;

// By value; the keys live with the picker.
export const DICE_HAND_WORDS: Record<DiceHand, string> = {
  server: "Server dice",
  digital: "Digital dice",
  physical: "Physical dice",
};
export const DICE_HAND_SHORT: Record<DiceHand, string> = {
  server: "Server",
  digital: "Digital",
  physical: "Physical",
};
export const DICE_HAND_HINTS: Record<DiceHand, string> = {
  server: "The server rolls for you, the moment a roll is called.",
  digital: "Your rolls wait for you, and you roll them on screen: press Roll, throw the die, or shake your phone.",
  physical: "You roll real dice and type what they show, or a Bluetooth die reports it.",
};
export const ROLL_GROUP_WORDS: Record<RollGroup, string> = {
  initiative: "Initiative",
  attack: "Attacks and damage",
  check: "Ability checks",
  save: "Saving throws",
  other: "Healing and other dice",
};
export const ROLL_GROUP_HINTS: Partial<Record<RollGroup, string>> = {
  check: "Skill checks included.",
  other: "Hit dice, potions, and the dice your features roll.",
};

// What a player's dice come to, in two or three words: after "My dice:" on
// the Dice menu and the party card, or `alone` beside a player's name in the
// lobby, where "By roll type" would not say what it is about.
export function diceChoiceLabel(
  t: Translate,
  member: Pick<HeldRollMember, "useRealDice" | "holdRolls" | "diceRolls"> | null | undefined,
  alone = false,
): string {
  const uniform = uniformDiceHand(diceChoicesOf(member));
  return uniform ? t(DICE_HAND_WORDS[uniform]) : alone ? t("Dice by roll type") : t("By roll type");
}

// What the picker sends. The two flags ride with the choice, so a host older
// than the picker still takes one that is the same for every kind of roll;
// a host that reads `diceRolls` leaves the flags unread (members/me route).
export function dicePatchBody(choices: DiceChoices) {
  return { diceRolls: choices, ...diceFlagsOf(choices) };
}
