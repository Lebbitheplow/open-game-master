// What a failed save lays of the Level Up add-on's own (issue #1586): "or
// gain a level of strife" (a shadow dragon's Frightful Presence), "is rattled
// for 1 minute" (an intellect devourer's Ego Whip). Read beside the save's
// other effects and kept apart from them, because only a table that plays
// the add-on lays it (cast-at-player.ts layStrain): anywhere else the block
// plays exactly as it did. Pure.

export type Strain = { name: "fatigue" | "strife" | "rattled"; levels?: number; rounds?: number };

const COUNTS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4 };
const GAINS = /\b(?:gain|suffer|take)(?:s|ing)?\s+(a|an|one|two|three|four|[1-4]) levels? of (fatigue|strife)(?: and (?:(a|an|one|two|three|four|[1-4]) levels? of )?(fatigue|strife))?/gi;
const RATTLES = /\b(?:is|are|be|becom(?:e|es|ing))\s+(?:(?:also|instead)\s+)?rattled\b/gi;
// Whose outcome a clause of the save's own sentence is: "becoming rattled
// until the end of its next turn on a success" is no failure.
const ON_SUCCESS = /^[^;]*?\bon a (success|fail)/i;

const countOf = (word: string | undefined) => (word ? (COUNTS[word.toLowerCase()] ?? Number(word)) : 1);

// `clauses` are what a failure brings, in order: the save's own sentence from
// the save on, then the sentences that say "on a failure". `rounds` reads a
// clause's duration (save-effect.ts roundsIn).
export function readStrain(clauses: string[], rounds: (clause: string) => number | null): Strain[] {
  const out: Strain[] = [];
  const add = (entry: Strain) => {
    if (!out.some((held) => held.name === entry.name)) {
      out.push(entry);
    }
  };
  for (const clause of clauses) {
    const spared = (from: number) => ON_SUCCESS.exec(clause.slice(from))?.[1].toLowerCase() === "success";
    for (const found of clause.matchAll(GAINS)) {
      if (spared(found.index + found[0].length)) {
        continue;
      }
      add({ name: found[2].toLowerCase() as Strain["name"], levels: countOf(found[1]) });
      if (found[4]) {
        add({ name: found[4].toLowerCase() as Strain["name"], levels: countOf(found[3]) });
      }
    }
    for (const found of clause.matchAll(RATTLES)) {
      const after = clause.slice(found.index + found[0].length);
      if (!spared(found.index + found[0].length)) {
        const lasts = rounds(after);
        add({ name: "rattled", ...(lasts ? { rounds: lasts } : {}) });
      }
    }
  }
  return out;
}
