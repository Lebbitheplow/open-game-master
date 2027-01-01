import { GOES, partingSpoken, type PostLine } from "@/lib/dm/parting-words";
import { GROUP_GOES } from "@/lib/dm/party-split-logic";
import { spokenAside } from "@/lib/dm/spoken-aside";
import { textKey, words as wordsOf } from "@/lib/language/text-logic";

// When the reader that tells who parts (party-split-logic.ts partingReading)
// is asked, at an English table. It was asked before every round of play, 108
// times in three acts of the full epic run of 2027-01-01, and each of those
// rounds waited eleven seconds for its first word.
//
// No round the reader could part is given up for that. What it finds tells in
// three places, and it is asked where the first of them is that can matter:
//
//   - "first": the storyteller is told of it as it writes. Before the turn, as
//     ever, where a post speaks of a parting in so many words or sets off for
//     a place the story has on record;
//   - "move": a move_party that names nobody takes only those who go. Asked
//     when such a move is sent. Whatever words the players parted in, the
//     reader reads them then;
//   - "end": the server makes the move nobody sent, which it does only to a
//     place on record the players named. Asked once the passage is written;
//   - "never": no post has anybody set off, beside "we go" and its like. The
//     checks on an answer (parseParting) ask for more than that to part anybody.
//
// Pure.

export type PartingAsk = "never" | "move" | "end" | "first";

// Whether the acts set off anywhere in words that are not the whole group's.
function setsOff(acts: string): boolean {
  const all = (pattern: RegExp) => [...acts.matchAll(new RegExp(pattern.source, "gi"))].map((found) => [found.index, found.index + found[0].length]);
  const group = all(GROUP_GOES);
  return all(GOES).some(([from, to]) => !group.some(([start, end]) => from >= start && to <= end));
}

// `places`: the names on record of every place but the one they stand in.
export function partingAsk(lines: readonly PostLine[], party: readonly { id: string; name: string }[], places: readonly string[]): PartingAsk {
  const acts = lines.map((line) => spokenAside(line.text));
  if (!acts.some(setsOff)) {
    return "never";
  }
  const named = places.map((place) => wordsOf(place).map(textKey)).filter((words) => words.length > 0);
  const namesOne = (text: string) => {
    const said = new Set(wordsOf(text).map(textKey));
    return named.some((words) => words.every((word) => said.has(word)));
  };
  if (partingSpoken(lines, party) || acts.some((text) => text.split(/(?<=[.!?;\n])\s+/).some((sentence) => setsOff(sentence) && namesOne(sentence)))) {
    return "first";
  }
  return namesOne(lines.map((line) => line.text).join("\n")) ? "end" : "move";
}
