import { ENEMY_TURN_NAME } from "@/lib/dm/turn-owner";

type T = (key: string, vars?: Record<string, string | number>) => string;

// "Mira's turn", in the reader's language. The enemy side is no combatant's
// name but the server's own English (turn-owner.ts ENEMY_TURN_NAME), and the
// translations of "{name}'s turn" are shaped for a character's name (Russian
// and Turkish say "the character {name}"), so it has whole lines of its own.
export function turnWords(t: T, name: string): string {
  return name === ENEMY_TURN_NAME ? t("The enemy's turn") : t("{name}'s turn", { name });
}

export function turnAndRoundWords(t: T, name: string, round: number): string {
  return name === ENEMY_TURN_NAME ? t("The enemy's turn · Round {round}", { round }) : t("{name}'s turn · Round {round}", { name, round });
}
