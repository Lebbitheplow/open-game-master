// The heading that closes the campaign-static part of the DM's system prompt.
// src/lib/dm/prompt.ts buildDmSystem puts it after the rules that change only
// with the campaign's settings, as a paragraph of its own; below it come the
// DM-cover countdown, the rules that switch on and off during play and the
// game state. To every model it is a plain heading; the Claude Code adapter
// (src/lib/harness/adapters/claude.ts) swaps it for Claude Code's cache
// boundary, so the text above it is cached across turns.
// Renaming it is safe; removing it from prompt.ts silently turns that caching
// off, which scripts/test-harness-logic.mjs catches. No imports, so the DM and
// harness tiers share it without importing each other.
export const THIS_TURN_HEADING = "=== THIS TURN ===";

// Opens the part of the game state that changes from one turn to the next
// (src/lib/dm/prompt.ts buildGameStateBlock); it runs to the end of the
// system prompt, so the rules and the standing state before it stay the same
// from turn to turn. Every model reads that part last: an agent program after
// the transcript (src/lib/harness/render.ts renderTurn), a chat model after
// the history (prompt.ts momentAfterHistory). It repeats the game state's
// framing, so the part still reads as authoritative there.
export const THIS_MOMENT_HEADING = "=== GAME STATE, THIS MOMENT (authoritative; never contradict) ===";

// In a fight, for a narrator whose server keeps the prompt it read, the state
// that every round changes is told after the transcript, right before the
// lines the turn answers (prompt.ts fightStateLast). This opens it; it ends
// on FIGHT_STATE_CUE, which hands the turn to those lines.
export const THIS_ROUND_HEADING = "=== GAME STATE, THIS ROUND (authoritative; never contradict) ===";
export const FIGHT_STATE_CUE =
  "What the table did since your last narration follows. Resolve it with your tools, then write the narration.";

// Out of a fight, for the same narrator, the whole state stands before the
// transcript, and this opens the few lines told after it, right before the
// lines the turn answers (prompt.ts nowLast): the date and time, what is said
// once, and what the table's newest lines bring up. It ends on FIGHT_STATE_CUE
// too. Short on purpose: with the whole moment there the default local model
// wrote about twice as much before answering a plain question (live test of
// 2026-12-27).
export const RIGHT_NOW_HEADING = "=== RIGHT NOW ===";

// Opens a fight's own rules (src/lib/dm/prompt.ts fightRulesText). A chat
// model reads them as a message of their own after the rules, and a turn whose
// fight began mid-turn reads them after FIGHT_BEGUN_NOTE; the guard against a
// blow landed in prose (src/lib/dm/engine-boundary.ts unrolledFigure) skips
// both, as it skips the game state: the numbers in the rules (5 feet, DC 12,
// a 20) are no figure the turn dealt.
export const THIS_FIGHT_HEADING = "=== THIS FIGHT ===";
export const FIGHT_BEGUN_NOTE = "[GAME STATE UPDATE] A fight has begun. Its rules hold until it ends:\n\n";

// Closes the turn-to-turn part when a chat model reads it after the history:
// the newest player line is then no longer the last thing the model reads,
// and on the default local model (Qwen3.6-35B) that cost the roll on an
// explicit search in two of three scripted runs, narrated as found or not
// found with no dice. An agent program's opening message ends on the same
// instruction (src/lib/harness/render.ts renderTurn).
export const MOMENT_INSTRUCTION =
  "It is your turn as the Game Master. Resolve what the players just did with your tools, then write the narration.";

// A system prompt cut at THIS_MOMENT_HEADING: the text before it, and the
// turn-to-turn part from the heading on ("" when the prompt has none).
export function splitAtMoment(text: string): { standing: string; moment: string } {
  const at = text.indexOf(THIS_MOMENT_HEADING);
  return at < 0 ? { standing: text, moment: "" } : { standing: text.slice(0, at).trimEnd(), moment: text.slice(at) };
}

// A fight's turn-to-turn part cut the same way: what outlasts a round (""
// when it is only the heading), and the round.
export function splitAtRound(moment: string): { standing: string; round: string } {
  const at = moment.indexOf(THIS_ROUND_HEADING);
  if (at < 0) {
    return { standing: moment, round: "" };
  }
  const standing = moment.slice(0, at).trimEnd();
  return { standing: standing === THIS_MOMENT_HEADING ? "" : standing, round: moment.slice(at) };
}

// The turn-to-turn part out of a fight, cut at RIGHT_NOW_HEADING: the state
// as it stands, and the lines told after the transcript ("" when there are
// none).
export function splitAtNow(moment: string): { standing: string; now: string } {
  const at = moment.indexOf(RIGHT_NOW_HEADING);
  return at < 0 ? { standing: moment, now: "" } : { standing: moment.slice(0, at).trimEnd(), now: moment.slice(at) };
}
