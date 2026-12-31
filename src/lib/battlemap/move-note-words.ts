// The engine's lines about a walk, in the reader's language. The move route
// and the opportunity engine (src/lib/dm/opportunity.ts, opportunity-pets.ts,
// opportunity-sides.ts) write them in English because the model reads the
// same lines; the board's notes (BoardMoveNotes) and the table's feed
// (MessageParts translateSystemNote) map them here at display time, the
// boundary the engineRefusalKey pattern sets (api/campaigns/[campaignId]/
// actions/route.ts). A line whose wording is not one of these keeps the
// engine's English, so a new engine sentence shows as written until it is
// added here.

import { damageTypeWord } from "@/lib/dm/damage-logic";
import { translateZoneNote } from "@/lib/battlemap/zone-note-words";
import type { WordsT } from "@/lib/battlemap/zone-words";

type T = (key: string, vars?: Record<string, string | number>) => string;

// "{attacker} takes an opportunity attack as {walker} pulls away[ with
// {owner}]" then ": [a critical hit|hit] for {damage} damage[ ({detail})]."
// or " and misses ({roll} vs AC {ac})." The rest of the note (a rider
// condition, a ward, a retort such as Hellish Rebuke) is the engine's own
// further sentences: what an area or a fall did reads in the language too
// (zone-note-words.ts), the others stay as written.
const OPPORTUNITY =
  /^(.+?) takes an opportunity attack as (.+?) pulls away(?: with (.+?))?(?:: (a critical hit|hit) for (\d+) damage(?: \(((?:[^()]|\([^()]*\))*)\))?| and misses \((\d+) vs AC (\d+)\))\.(?= |$)/;

// What landed by type (pc-damage.ts damageByType: "7 slashing, 3 fire
// (resistant to fire damage: halved)"): the type is a word of the rules, what
// a defense did to it stays as written.
const typed = (t: WordsT, detail: string): string =>
  detail.replace(/(?<=^|, )(\d+) ([a-z]+)(?=, | \(|$)/g, (_, amount: string, type: string) => `${amount} ${damageTypeWord(type, t.locale ?? "en")}`);

function opportunityLead(t: WordsT, m: RegExpExecArray): string {
  const [, attacker, walker, owner, outcome, damage, landed, roll, ac] = m;
  const detail = landed === undefined ? undefined : typed(t, landed);
  if (roll !== undefined) {
    return owner
      ? t("{attacker} takes an opportunity attack as {walker} pulls away with {owner} and misses ({roll} vs AC {ac}).", { attacker, walker, owner, roll, ac })
      : t("{attacker} takes an opportunity attack as {walker} pulls away and misses ({roll} vs AC {ac}).", { attacker, walker, roll, ac });
  }
  const crit = outcome === "a critical hit";
  if (owner) {
    // The pets' line carries no damage detail (opportunity-pets.ts).
    if (detail !== undefined) return m[0];
    return crit
      ? t("{attacker} takes an opportunity attack as {walker} pulls away with {owner}: a critical hit for {damage} damage.", { attacker, walker, owner, damage })
      : t("{attacker} takes an opportunity attack as {walker} pulls away with {owner}: hit for {damage} damage.", { attacker, walker, owner, damage });
  }
  if (detail !== undefined) {
    return crit
      ? t("{attacker} takes an opportunity attack as {walker} pulls away: a critical hit for {damage} damage ({detail}).", { attacker, walker, damage, detail })
      : t("{attacker} takes an opportunity attack as {walker} pulls away: hit for {damage} damage ({detail}).", { attacker, walker, damage, detail });
  }
  return crit
    ? t("{attacker} takes an opportunity attack as {walker} pulls away: a critical hit for {damage} damage.", { attacker, walker, damage })
    : t("{attacker} takes an opportunity attack as {walker} pulls away: hit for {damage} damage.", { attacker, walker, damage });
}

// One engine line about a walk, translated where its wording is known.
export function translateMoveLine(t: WordsT, raw: string, fromStart = false): string {
  const m = OPPORTUNITY.exec(raw);
  if (!m) return translateZoneNote(t, raw, fromStart);
  return `${opportunityLead(t, m)}${translateZoneNote(t, raw.slice(m[0].length))}`;
}

export type JumpReport = { feet: number; landed: string; highJumpFeet?: number; highJumpDie?: number };

// The landing the jump engine reports (src/lib/dm/jump-move.ts): on their
// feet, or the Acrobatics check difficult terrain asks for.
const LANDED_CHECKED = /^on their feet \(Acrobatics (-?\d+) against DC 10\)$/;
const LANDED_PRONE = /^prone \(Acrobatics (-?\d+) against DC 10 in difficult terrain\)$/;

function landedLine(t: T, feet: number, landed: string): string | null {
  if (landed === "on their feet") return t("Jumped {feet} feet and landed on their feet.", { feet });
  let m = LANDED_CHECKED.exec(landed);
  if (m) return t("Jumped {feet} feet and landed on their feet (Acrobatics {roll} against DC 10).", { feet, roll: m[1] });
  m = LANDED_PRONE.exec(landed);
  if (m) return t("Jumped {feet} feet and landed prone (Acrobatics {roll} against DC 10 in difficult terrain).", { feet, roll: m[1] });
  return null;
}

// The board's note for a long jump: where it came down, and the high jump
// the same leap reaches (a jump die such as Mirthful Leaps' is added to a
// high jump too). A landing worded otherwise (Mirthful Leaps' own note on
// it) keeps the English sentence whole.
export function jumpNoteLine(t: T, jump: JumpReport): string {
  const high =
    typeof jump.highJumpFeet === "number"
      ? typeof jump.highJumpDie === "number"
        ? t("A high jump reaches {feet} feet, plus 1d{die} for a high jump of its own.", { feet: jump.highJumpFeet, die: jump.highJumpDie })
        : t("A high jump reaches {feet} feet.", { feet: jump.highJumpFeet })
      : "";
  const lead = landedLine(t, jump.feet, jump.landed);
  if (lead) return high ? `${lead} ${high}` : lead;
  const englishHigh =
    typeof jump.highJumpFeet === "number"
      ? ` A high jump reaches ${jump.highJumpFeet} feet${typeof jump.highJumpDie === "number" ? `, plus 1d${jump.highJumpDie} for a high jump of its own` : ""}.`
      : "";
  return `Jumped ${jump.feet} feet and landed ${jump.landed}.${englishHigh}`;
}
