// The lines a narration put in a player character's mouth that the players
// never gave it (play-test 2026-12-19, Qwen3.6-35B). The prompt forbids
// inventing a player character's words (prompt-rules.ts), and a small model
// does it all the same: the player offered help and asked three questions,
// and the story answered for her, "Wir nehmen den Auftrag an." The claims
// reader already says who speaks each quoted line (claims-logic.ts speaker),
// so this costs no model call.
//
// A line is the player's when it shares a word with what the players wrote
// this turn: the player's own quote told back, or what they declared put
// into speech ("Sera fragt den Wirt nach Arbeit" told as "Habt Ihr Arbeit?").
// Words are compared by their first five letters, so "fragt" and "frage"
// are one, and stop words never count. A companion the GM plays is the GM's
// to voice. Pure, for the test suite.

import { searchWords } from "../language/text-logic.ts";
import type { SpokenLine } from "./speech.ts";

const STEM = 5;

export function unsaidPlayerLines(
  spoken: readonly SpokenLine[],
  players: ReadonlySet<string>,
  playerWords: readonly string[],
  stopWords: ReadonlySet<string>,
): SpokenLine[] {
  const said = new Set(playerWords.flatMap((text) => searchWords(text, stopWords)).map((word) => word.slice(0, STEM)));
  return spoken.filter(
    (entry) =>
      entry.speaker.kind === "pc" &&
      players.has(entry.speaker.id) &&
      !searchWords(entry.line, stopWords).some((word) => said.has(word.slice(0, STEM))),
  );
}
