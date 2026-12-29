// Where a called creature appears (arc run 2026-12-28, G117): "two dire
// wolves shoulder out of the fog on either side of Sarn" set both wolves
// beside the druid who called them, nine squares from Sarnivax. SRD 5.1,
// Conjure Animals: the creatures "appear in unoccupied spaces that you can
// see within range", so the place is the caster's to say: a square, a
// creature to stand beside, or one the table's own words name.
//
// Pure: the words and the board in, a name or squares out.

import { hasLineOfSightBetween } from "@/lib/battlemap/los";
import { openSpace } from "@/lib/battlemap/tactics";
import { footprintDistance, footprintTiles, type Footprint } from "@/lib/battlemap/footprint";
import type { XY } from "@/lib/battlemap/types";
import { containsPhrase, textKey, words } from "@/lib/language/text-logic";

export type Fighter = { ref: string; name: string };
export type Standing = XY & { footprint: Footprint };

// The shortest piece of a name a table calls somebody by ("Sarn", "Ode").
const SHORT_NAME = 4;

// The creature a text names first by its whole name, else by the front of a
// name that is nobody else's ("Sarn" for Sarnivax). A piece of a name is read
// only where it is written as a name: the druid who "drives her staff into
// the glass" names no Glass Soldier.
function firstNamed(text: string, fighters: readonly Fighter[]): Fighter | null {
  const written = words(text);
  const spoken = written.map(textKey);
  const whole = (fighter: Fighter): number => {
    const parts = words(fighter.name).map(textKey);
    return spoken.findIndex((_, from) => parts.length > 0 && parts.every((part, step) => spoken[from + step] === part));
  };
  const piece = (fighter: Fighter): number => {
    const first = textKey(words(fighter.name)[0] ?? "");
    const others = fighters.filter((other) => other !== fighter);
    return spoken.findIndex((word, index) =>
      word.length >= SHORT_NAME && written[index] !== word && first.startsWith(word) &&
      !others.some((other) => words(other.name).some((part) => textKey(part).startsWith(word))));
  };
  for (const read of [whole, piece]) {
    const [found] = fighters.map((fighter) => ({ fighter, place: read(fighter) })).filter((entry) => entry.place >= 0).sort((a, b) => a.place - b.place);
    if (found) {
      return found.fighter;
    }
  }
  return null;
}

// Who the called creatures are told to stand by: read off the call's reason,
// which is about this casting, then off the player's sentences that name the
// spell or the creature. A sentence about something else ("Isk keeps to the
// shadows") places nobody. `creature` is the form's name; its kind is matched
// by the front of the word, so "wolves" is the wolf.
export function placeSaid(reason: string, lines: readonly string[], spell: string, creatures: readonly string[], fighters: readonly Fighter[]): Fighter | null {
  const stems = creatures.map((name) => textKey(words(name).at(-1) ?? "")).filter(Boolean).map((word) => word.slice(0, Math.max(3, word.length - 2)));
  const about = lines
    .flatMap((line) => line.split(/[.!?\n]+/u))
    .filter((sentence) => containsPhrase(sentence, spell) || words(sentence).some((word) => stems.some((stem) => textKey(word).startsWith(stem))));
  for (const text of [reason, ...about]) {
    const named = firstNamed(text, fighters);
    if (named) {
      return named;
    }
  }
  return null;
}

type Board = { terrain: string; width: number; height: number };

// Squares for creatures of `sizes`, in order: as near `goal` as the board
// lets them stand, in sight of the caster and within the spell's range of
// them. Of the squares equally near, the one nearest a foe, so a wolf called
// to a friend's side has the friend's foe in its jaws, and then the one
// farthest from those already set down: two arrive on either side, not as a
// queue. Short when the board has no such room left for one of them.
export function placesNear(
  board: Board,
  occupied: ReadonlySet<number>,
  goal: Standing & { square?: boolean },
  sizes: readonly number[],
  foes: readonly Standing[],
  caster: Standing | null,
  rangeSquares: number | null,
): XY[] {
  const taken = new Set(occupied);
  const placed: Standing[] = [];
  const from = caster ? footprintTiles(caster, caster.footprint) : [];
  for (const wanted of sizes) {
    const size = Math.max(1, wanted) as Footprint;
    let best: { at: XY; score: number[]; squares: number[] } | null = null;
    for (let y = 0; y < board.height; y += 1) {
      for (let x = 0; x < board.width; x += 1) {
        const squares = openSpace(board.terrain, board.width, board.height, taken, x, y, size);
        if (!squares) {
          continue;
        }
        const at = { x, y };
        if (caster && rangeSquares !== null && footprintDistance(at, size, caster, caster.footprint) > rangeSquares) {
          continue;
        }
        const gapTo = (other: Standing) => footprintDistance(at, size, other, other.footprint);
        const score = [
          gapTo(goal),
          // A square picked on the board is the creature's own corner square.
          goal.square ? Math.abs(goal.x - x) + Math.abs(goal.y - y) : 0,
          foes.length ? Math.min(...foes.map(gapTo)) : 0,
          placed.length ? -Math.min(...placed.map((other) => Math.abs(other.x - x) + Math.abs(other.y - y))) : 0,
        ];
        const step = best ? score.findIndex((value, index) => value !== best!.score[index]) : 0;
        if (best && (step < 0 || score[step] > best.score[step])) {
          continue;
        }
        // The sight line last: it is the dear one of the questions.
        if (caster && !hasLineOfSightBetween(board.terrain, board.width, from, footprintTiles(at, size))) {
          continue;
        }
        best = { at, score, squares };
      }
    }
    if (!best) {
      break;
    }
    placed.push({ ...best.at, footprint: size });
    best.squares.forEach((square) => taken.add(square));
  }
  return placed.map(({ x, y }) => ({ x, y }));
}
