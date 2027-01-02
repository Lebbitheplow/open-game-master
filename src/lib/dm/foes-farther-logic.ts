import { textKey, words } from "@/lib/language/text-logic";

// Which enemies of a fight are the second group its opening words tell of: two
// guards on the dock, and two more in a boat out on the water. All of them
// opened at the one distance, a few steps from the heroes (player report, discussion
// 1819). The app's question names the group in the story's words
// (fight-placement-logic.ts), before anybody knows what the narrator will
// call its creatures, so the two are matched here, once they stand in a row.
//
// Pure, and careful: a group that fits nobody, or everybody, moves nobody.

// Enemies as the story counts them: "two guards in a rowing boat".
export type FoeGroup = { who: string; count: number };

export type FarGroup = { who: string; count?: number; feet: number };

// Words too short to tell one creature from another ("the", "of", "sul").
const TELLING = 4;
// How much of a word's end may differ: guard and guards, guardia and guardie.
const ENDING = 2;

const tellingWords = (text: string) => words(text).map(textKey).filter((word) => word.length >= TELLING);

function alike(one: string, other: string): boolean {
  let same = 0;
  while (same < one.length && one[same] === other[same]) {
    same += 1;
  }
  return same >= TELLING && Math.max(one.length, other.length) - same <= ENDING;
}

// The enemies who stand farther off, by id, with how many feet from the
// nearest hero. `rows`: everyone fielded against the party, in the order the
// narrator listed them, each under every name it goes by. Creatures the words
// do not tell apart are taken from the end of the list, which is where a
// narrator puts whoever is not at hand.
// "some are left out": the far group may be the one nobody fielded, so only a
// creature whose own name is all in the group's words is taken for it: two
// dock guards stood out on the water for a boat's crew the roster had forgotten.
export function foesFartherOff(rows: ReadonlyArray<{ id: string; names: readonly string[] }>, groups: readonly FarGroup[], someLeftOut = false): Map<string, number> {
  const found = new Map<string, number>();
  for (const group of groups) {
    const asked = [...new Set(tellingWords(group.who))];
    const fits = rows
      .filter((row) => !found.has(row.id) && (!someLeftOut || tellingWords(row.names[0] ?? "").every((word) => asked.some((each) => alike(word, each)))))
      .map((row) => {
        const own = tellingWords(row.names.join(" "));
        return { id: row.id, shared: asked.filter((word) => own.some((each) => alike(word, each))).length };
      });
    const most = Math.max(0, ...fits.map((each) => each.shared));
    const named = most ? fits.filter((each) => each.shared === most) : [];
    for (const { id } of group.count ? named.slice(-group.count) : named) {
      found.set(id, group.feet);
    }
  }
  return found.size < rows.length ? found : new Map();
}

// The enemies the story has here, when they are more than were fielded, or null.
// Two guards who came running from their boat were left out of a fight with the
// three who stayed on the dock (player report, discussion 1819).
export type LeftOut = { told: number; line: string };
export function foesLeftOut(groups: readonly FoeGroup[], fielded: number): LeftOut | null {
  const told = groups.reduce((sum, group) => sum + group.count, 0);
  return told > fielded ? { told, line: groups.map((group) => `${group.who} (${group.count})`).join("; ") } : null;
}

// Asked before the fight opens, so that everybody gets their own place on the
// board: one who joins later comes in beside the others. Asked once a turn. The
// count is a reading, and the narrator may know that the rest keep out of it.
const MORE_ENEMIES = "The story has more enemies here than this call fields";
export const askedForTheRest = (replies: readonly unknown[]): boolean => replies.some((reply) => typeof reply === "string" && reply.includes(MORE_ENEMIES));
export function leftOutRefusal({ told, line }: LeftOut, fielded: number): string {
  return `${MORE_ENEMIES}: ${line}. That is ${told}, and the call has ${fielded}. No fight was started. Call start_encounter again with all of them, those who stand far off too, each group under its own name. If the rest really keep out of the fight, send the same call again.`;
}
export function leftOutNote({ told, line }: LeftOut, fielded: number): string {
  return `The story has ${told} enemies here (${line}) and ${fielded} ${fielded === 1 ? "is" : "are"} in the fight. Say where the others are and why they keep out of it.`;
}
