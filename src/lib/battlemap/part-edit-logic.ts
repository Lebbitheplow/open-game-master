import { PART_LIMITS, type MovingPart } from "@/lib/battlemap/moving-parts";
import { padsNeeded, partFromPreset, type PartPreset } from "@/lib/battlemap/moving-parts-presets";
import { tileIndex, type XY } from "@/lib/battlemap/types";
import { textKey } from "@/lib/language/text-logic";

// The map editor's moving-part tool, as decisions with no React in them
// (useMovingParts.tsx holds the state): which squares a drag means, what it
// adds to the part in hand, and which squares a new part still wants.

// The squares of a drag from one tile to another, inside the map's border
// for the squares that change; a lever may be set in the border itself.
export function dragSquares(from: XY, to: XY, width: number, height: number, border: boolean): XY[] {
  const edge = border ? 0 : 1;
  const out: XY[] = [];
  for (let y = Math.max(edge, Math.min(from.y, to.y)); y <= Math.min(height - 1 - edge, Math.max(from.y, to.y)); y += 1) {
    for (let x = Math.max(edge, Math.min(from.x, to.x)); x <= Math.min(width - 1 - edge, Math.max(from.x, to.x)); x += 1) {
      out.push({ x, y });
    }
  }
  return out;
}

// A drag over squares that are all picked already takes them away; any other
// drag adds. The same rule for a tap, which is a drag of one square.
export function pickSquares(picked: readonly XY[], dragged: readonly XY[], width: number): XY[] {
  const key = (at: XY) => tileIndex(width, at.x, at.y);
  const had = new Set(picked.map(key));
  if (dragged.length && dragged.every((at) => had.has(key(at)))) {
    const gone = new Set(dragged.map(key));
    return picked.filter((at) => !gone.has(key(at)));
  }
  return [...picked, ...dragged.filter((at) => !had.has(key(at)))];
}

// A new part still wants its handle, or every plate of a set that must all
// be covered. A trapdoor with no plates is its own plate.
export const wantsPads = (part: MovingPart): boolean =>
  part.pads.length === 0 && (padsNeeded(part.on) === "handle" || (part.on.kind === "step" && part.on.all));

export const partAt = (parts: readonly MovingPart[], at: XY): MovingPart | null =>
  parts.find((part) => [...part.pads, ...part.tiles].some((tile) => tile.x === at.x && tile.y === at.y)) ?? null;

// The next free "Name", "Name 2", "Name 3".
export function freshName(name: string, parts: readonly MovingPart[]): string {
  const taken = new Set(parts.map((part) => textKey(part.name)));
  for (let n = 1; ; n += 1) {
    // Cut before its number, or a long name would lose what sets it apart.
    const next = n === 1 ? name.slice(0, PART_LIMITS.name) : `${name.slice(0, PART_LIMITS.name - 3)} ${n}`;
    if (!taken.has(textKey(next))) {
      return next;
    }
  }
}

export function addPart(
  parts: readonly MovingPart[],
  input: { preset: PartPreset; name: string; id: string; tiles: XY[]; set?: Partial<MovingPart> },
  width: number,
  height: number,
): { parts: MovingPart[]; part: MovingPart } | { error: "full" | "squares" | "answer" } {
  if (parts.length >= PART_LIMITS.parts) {
    return { error: "full" };
  }
  if (!input.tiles.length || input.tiles.length > PART_LIMITS.tiles) {
    return { error: "squares" };
  }
  const part = partFromPreset(input.preset, { id: input.id, name: freshName(input.name, parts), tiles: input.tiles, set: input.set }, width, height);
  return part ? { parts: [...parts, part], part } : { error: "answer" };
}
