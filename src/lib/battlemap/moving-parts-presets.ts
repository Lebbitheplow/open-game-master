import { normalizeMovingParts, type MovingPart, type PartAfter, type PartEffect, type PartStyle, type PartTrigger } from "@/lib/battlemap/moving-parts";
import type { XY } from "@/lib/battlemap/types";

// The moving parts a GM picks by name. A preset is a whole part, made of
// good defaults: pick it, tap its squares, done. "Custom" opens the same
// fields a preset fills (MovingPartFields.tsx), so nothing here is a kind of
// its own to the engine.
//
// The words are the dictionaries' keys, passed through t() where they are
// shown.

export const PART_PRESETS = [
  "trapdoor", "flipping", "crumbling", "ice", "illusionFloor", "illusionWall",
  "lever", "plates", "platform", "turning", "water", "walls",
  "mimic", "statue", "trap", "way", "custom",
] as const;
export type PartPreset = (typeof PART_PRESETS)[number];

type Shape = {
  does: PartEffect;
  on: PartTrigger;
  after?: PartAfter;
  rounds?: number;
  delay?: number;
  shown?: boolean;
  spot?: number;
  leap?: number;
  style?: PartStyle;
};

const step = (who: "any" | "party" = "any"): PartTrigger => ({ kind: "step", who, all: false });
const lever: PartTrigger = { kind: "use", check: null };

const SHAPES: Record<PartPreset, Shape> = {
  trapdoor: { does: { kind: "ground", to: "pit", each: false }, on: step("party"), spot: 15, style: "flip" },
  flipping: { does: { kind: "ground", to: "pit", each: false }, on: step(), after: "returns", rounds: 1, spot: 15, leap: 13, style: "flip" },
  crumbling: { does: { kind: "ground", to: "chasm", each: true }, on: step(), delay: 1, spot: 12, style: "crumble" },
  ice: { does: { kind: "ground", to: "water", each: true }, on: step(), shown: true, leap: 10, style: "crumble" },
  illusionFloor: { does: { kind: "ground", to: "chasm", each: false }, on: step(), spot: 15, style: "fade" },
  illusionWall: { does: { kind: "ground", to: "floor", each: false }, on: { kind: "found" }, spot: 15, style: "fade" },
  lever: { does: { kind: "ground", to: "floor", each: false }, on: lever, after: "toggles", shown: true, style: "slide" },
  plates: { does: { kind: "ground", to: "floor", each: false }, on: { kind: "step", who: "any", all: true }, shown: true, style: "slide" },
  platform: { does: { kind: "move", dx: 3, dy: 0, leaves: "chasm" }, on: { kind: "round", round: 1, every: 1 }, after: "toggles", shown: true, style: "slide" },
  turning: { does: { kind: "turn" }, on: lever, after: "again", shown: true, style: "slide" },
  water: { does: { kind: "grow", to: "water" }, on: { kind: "round", round: 2, every: 1 }, after: "again", style: "flood" },
  walls: { does: { kind: "close", to: "wall" }, on: { kind: "round", round: 2, every: 1 }, after: "again", style: "rise" },
  // Kept from the players: a chest that offered them a button no other chest
  // has would give itself away. The storyteller springs it on a touch.
  mimic: { does: { kind: "creature", monster: "Mimic" }, on: { kind: "hand" }, spot: 15, style: "fade" },
  statue: { does: { kind: "creature", monster: "Animated Armor" }, on: step("party"), style: "fade" },
  trap: { does: { kind: "trap", trap: "Poison Darts" }, on: step("party"), style: "fade" },
  way: { does: { kind: "map", mapId: "", name: "" }, on: lever, spot: 15, style: "fade" },
  custom: { does: { kind: "ground", to: "pit", each: false }, on: { kind: "hand" } },
};

export const PRESET_LABELS: Record<PartPreset, string> = {
  trapdoor: "Trapdoor",
  flipping: "Flipping floor",
  crumbling: "Crumbling floor",
  ice: "Thin ice",
  illusionFloor: "Illusory floor or bridge",
  illusionWall: "Illusory wall",
  lever: "Gate or bridge on a lever",
  plates: "Pressure plates",
  platform: "Moving platform",
  turning: "Turning room",
  water: "Rising water",
  walls: "Closing walls",
  mimic: "Mimic",
  statue: "Statue that wakes",
  trap: "Trap",
  way: "Way to another map",
  custom: "Custom",
};

export const PRESET_HINTS: Record<PartPreset, string> = {
  trapdoor: "The floor drops open under the first hero to step on it, and they fall 10 feet into the pit.",
  flipping: "The floor flips under anyone who steps on it, then swings shut a round later.",
  crumbling: "Each square cracks when stepped on and falls away a round later.",
  ice: "Each square breaks into water under whoever steps on it.",
  illusionFloor: "It looks solid until someone steps on it and falls through.",
  illusionWall: "It looks solid until a search finds it out.",
  lever: "Anyone beside the lever can open it, and close it again.",
  plates: "It opens when every plate has weight on it at once.",
  platform: "It carries whoever stands on it back and forth, one trip each round.",
  turning: "The room makes a quarter turn, with everyone in it, each time the lever is pulled.",
  water: "It spreads one square further every round.",
  walls: "The room closes in from its edges, one square every round.",
  mimic: "The object is a monster. When someone touches it, choose Do it now.",
  statue: "The object comes alive when a hero comes near.",
  trap: "A trap from the rules or your workshop goes off under whoever steps on it.",
  way: "Hidden stairs, a hatch, a portal: once found, it takes the party to another of your maps.",
  custom: "Choose what changes, what sets it off and what happens after.",
};

// A new part of a preset's shape on these squares. A preset that still needs
// an answer only the GM has (which map a way leads to) comes back null until
// it is given; `set` gives it.
export function partFromPreset(preset: PartPreset, input: { id: string; name: string; tiles: XY[]; pads?: XY[]; set?: Partial<MovingPart> }, width: number, height: number): MovingPart | null {
  return normalizeMovingParts([{ ...SHAPES[preset], ...input, ...input.set }], width, height)[0] ?? null;
}

// What the second pick of squares is for this trigger: nothing, a handle to
// stand beside, or the squares that set it off.
export function padsNeeded(on: PartTrigger): "none" | "handle" | "plates" {
  return on.kind === "use" ? "handle" : on.kind === "step" || on.kind === "leave" ? "plates" : "none";
}
