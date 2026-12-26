import { padsOf, type MovingPart } from "@/lib/battlemap/moving-parts";
import { goesBySquare, partKnown } from "@/lib/battlemap/part-state";
import type { Brush } from "@/lib/battlemap/paint";
import type { XY } from "@/lib/battlemap/types";

// A board's moving parts in the storyteller's words (moving-parts.ts): one
// short line each, so the model knows the trapdoor it must not mention, and
// that the server springs it. Pure, and written only for a board that has
// some: every other prompt costs nothing more.

const LINES = 10;

const GROUND_WORDS: Record<Brush, string> = {
  floor: "clear floor",
  wall: "wall",
  water: "water",
  difficult: "rough ground",
  door: "a doorway",
  lowwall: "a low wall",
  climb: "a climb",
  pit: "a pit",
  chasm: "a chasm",
  platform: "an unseen platform",
  unseenwall: "an unseen wall",
  mirrorwall: "a mirror wall",
  mirrorpool: "a mirror pool",
};

function squares(tiles: readonly XY[]): string {
  const xs = tiles.map((tile) => tile.x);
  const ys = tiles.map((tile) => tile.y);
  const from = { x: Math.min(...xs), y: Math.min(...ys) };
  const to = { x: Math.max(...xs), y: Math.max(...ys) };
  return from.x === to.x && from.y === to.y ? `(${from.x},${from.y})` : `(${from.x},${from.y}) to (${to.x},${to.y})`;
}

function doesWhat(part: MovingPart): string {
  const { does } = part;
  switch (does.kind) {
    case "ground":
      return `${does.each ? "each square becomes" : "becomes"} ${GROUND_WORDS[does.to]}`;
    case "grow":
      return `${GROUND_WORDS[does.to]} that spreads a square each time`;
    case "close":
      return `${GROUND_WORDS[does.to]} closing in from its edges`;
    case "move":
      return "carries whoever stands on it";
    case "turn":
      return "makes a quarter turn with everyone in it";
    case "prop":
      return `the object becomes ${does.name}`;
    case "creature":
      return `the object is a ${does.monster}`;
    case "trap":
      return `springs ${does.trap}`;
    case "map":
      return `leads to the map ${does.name || "it is linked to"}`;
  }
}

function whenItGoes(part: MovingPart): string {
  const { on } = part;
  const who = on.kind === "step" || on.kind === "leave" ? { any: "anyone", party: "a character", enemy: "an enemy", large: "something Large" }[on.who] : "";
  switch (on.kind) {
    case "step":
      return on.all ? "when every plate is covered" : `when ${who} steps on it`;
    case "leave":
      return `when ${who} steps off it`;
    case "use":
      return `when worked by hand at ${squares(padsOf(part))}${on.check ? ` (${on.check.skill.replace(/_/g, " ")} DC ${on.check.dc})` : ""}`;
    case "round":
      return `from round ${on.round}${on.every ? ` every ${on.every === 1 ? "round" : `${on.every} rounds`}` : ""}`;
    case "found":
      return "when found";
    case "broken":
      return "when smashed";
    case "hand":
      return "when you say";
  }
}

function stateNow(part: MovingPart): string {
  if (part.state.off) {
    return "switched off";
  }
  const seen = partKnown(part) ? "" : "HIDDEN from the players";
  const done = part.state.due !== null || part.state.waiting.length ? "about to go" : part.state.on && !goesBySquare(part.does) ? "has gone off" : "";
  return [seen, done].filter(Boolean).join(", ");
}

export function describeParts(parts: readonly MovingPart[]): string[] {
  if (!parts.length) {
    return [];
  }
  const lines = parts.slice(0, LINES).map((part) => {
    const now = stateNow(part);
    return `- ${part.name} at ${squares(part.tiles)}: ${doesWhat(part)}, ${whenItGoes(part)}${now ? ` [${now}]` : ""}`;
  });
  return [
    "Moving parts of this map. The server sets them off and reports it: narrate that, and never hint at a hidden one. To set one off yourself: apply_hazard type trap, with trap set to its name.",
    ...lines,
    ...(parts.length > LINES ? [`- and ${parts.length - LINES} more`] : []),
  ];
}
