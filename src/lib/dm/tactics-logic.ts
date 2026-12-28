// How a creature fights, in its author's words (issue 1500, step 2's "a
// capped Tactics field on homebrew monsters can follow, read the same way").
// A prepared fight's notes already reach the storyteller while that fight is
// on (encounter-template-logic.ts fightNote). A creature made in the
// Workshop may fight in any fight, most of them not prepared, so its author
// had nowhere to say "shoots from cover and runs when cornered" that the
// storyteller would ever read.
//
// The text goes with the creature's block (statblock.ts EnemyStats.tactics),
// so a fight's copy of the creature carries it, and so does a bundle, an
// earlier version and a copy made from it. It is the table's prep: the
// storyteller reads it and no player is shown it.
//
// Pure: no database. scripts/test-tactics-logic.mjs drives it directly.
import { fightNote } from "@/lib/dm/encounter-template-logic";
import { unnumbered } from "@/lib/dm/encounter-logic";

// Short on purpose: a fight may field several kinds of creature, and the
// whole line is held to what one fight's notes may cost (fightNote). At
// this length three kinds with names of twenty letters fit whole; past
// that the line is cut at a word and shows it.
export const MONSTER_TACTICS_MAX = 160;

// The text as it is stored: one line (an author's own line breaks cannot
// then pass for another block of the game state), held to the cap.
export function creatureTactics(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, MONSTER_TACTICS_MAX).trimEnd() : "";
}

type Fighting = { displayName: string; stats: { tactics?: string } };

// What the storyteller reads of them while the fight is on: each kind once,
// under its name without the number a copy carries ("Ash Hound 2" is an Ash
// Hound), in the order they stand in the fight. Empty when none of them
// says how it fights, so a fight of creatures from the books costs nothing.
// It says whose words these are and that the table must not hear them, as a
// fight's own notes do.
export function tacticsLine(creatures: readonly Fighting[]): string {
  // Copies of one kind hold the same block, so the same words: said once.
  const said = new Set(
    creatures.flatMap((creature) => {
      const tactics = creatureTactics(creature.stats.tactics);
      return tactics ? [`${unnumbered(creature.displayName).base}: ${tactics}`] : [];
    }),
  );
  return said.size
    ? `How these creatures fight, from the table's prep (secret: play them by it, and never read it out): ${fightNote([...said].join(" | "))}`
    : "";
}
