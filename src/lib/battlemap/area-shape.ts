// The area an instant spell blasts (Fireball's sphere, Burning Hands' cone,
// Lightning Bolt's line, Thunderwave's cube) and where it lands on the battle
// map for a pick: one placement of the template the board draws and the
// engine catches creatures in (issue 570). Lasting areas (Web, a wall) are
// laid by their zone rows instead (zones-spells.ts).
//
// Pure, so the Hand's preview and the engine's catch read the same squares:
// src/lib/battlemap/hand-area.ts draws them, src/lib/dm/aoe-shape.ts
// creaturesInBlast catches whoever stands on them.
import { cubeRun } from "@/lib/battlemap/area-cubes";
import { templateTiles, type TemplateMap, type TemplateSpec } from "@/lib/battlemap/template";
import { inBounds, sealsPassage, tileIndex, type XY } from "@/lib/battlemap/types";
import { textKey } from "@/lib/language/text-logic";
import { rangeFrom } from "@/lib/srd/spell-facts";
import type { SpellMech } from "@/lib/srd/spell-mech-types";

export type AreaShape = {
  shape: "sphere" | "cube" | "cone" | "line" | "cylinder";
  feet: number;
  // The area starts at the caster (a Self spell, a breath weapon).
  self: boolean;
  // The caster picks the creatures in it (Slow's six "of your choice",
  // Destructive Wave's "you choose"): their own side is spared.
  choose?: boolean;
  // So many of these cubes, laid face to face as the caster wishes (Fire
  // Storm's ten): area-cubes.ts.
  cubes?: number;
};

const COUNTS = ["two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

// "Up to ten 10-foot cubes", each touching another: how many, or null.
function cubesFromText(text: string): number | null {
  const several = /\b(\w+) \d+-foot[- ]cubes\b/i.exec(text);
  const count = several ? COUNTS.indexOf(several[1].toLowerCase()) + 2 : 1;
  return count > 1 && /\b(?:adjacent|contiguous)\b/i.test(text) ? count : null;
}

// The area a spell or an ability's text prints: "a 20-foot-radius sphere",
// "a 15-foot cone", "a line 100 feet long and 5 feet wide", "a 10-foot-radius,
// 40-foot-high cylinder", "Self (15-foot cube)".
export function areaShapeFromText(text: string, rangeText = ""): AreaShape | null {
  const all = `${rangeText} ${text}`;
  // Creatures chosen, not a point: Fireball's "a point you choose" spares
  // nobody.
  const choose = /\bcreatures? (?:of your choice|you choose)\b/i.test(text) ? { choose: true } : {};
  // A spell's range says whether its area starts at the caster ("Self (15-
  // foot cone)"). Read from its text as well, Cloudkill's "hold their
  // breath" and its fog that "moves 10 feet away from you" made it a self
  // area that could not be cast at a point 120 feet off (issue 659). The
  // words are for a line with no range: a monster's breath, a feature.
  const self = rangeText.trim()
    ? /\bself\b/i.test(rangeText)
    : /\b(?:exhales?|breath|from you|originat\w* from you|you (?:emit|unleash|send))\b/i.test(text);
  const radius = /(\d+)-foot[- ]radius(?:,?\s*\d+-foot[- ]high)?\s+(sphere|cylinder)/i.exec(all);
  if (radius) {
    return { shape: radius[2].toLowerCase() as AreaShape["shape"], feet: Number(radius[1]), self, ...choose };
  }
  const sized = /(\d+)-foot[- ](cube|cone|line|sphere|cylinder)/i.exec(all);
  if (sized) {
    const cubes = sized[2].toLowerCase() === "cube" ? cubesFromText(text) : null;
    return { shape: sized[2].toLowerCase() as AreaShape["shape"], feet: Number(sized[1]), self: self || sized[2].toLowerCase() === "cone", ...choose, ...(cubes ? { cubes } : {}) };
  }
  const line = /\bline\s+(\d+)\s+feet\s+long/i.exec(all);
  if (line) {
    return { shape: "line", feet: Number(line[1]), self: true, ...choose };
  }
  return null;
}

// The SRD's instant blasts, for a server with no content pack to read the
// text from. Lasting areas are laid on the board by their zone rows.
export const SRD_AREAS: Record<string, AreaShape> = {
  "burning hands": { shape: "cone", feet: 15, self: true },
  "color spray": { shape: "cone", feet: 15, self: true },
  thunderwave: { shape: "cube", feet: 15, self: true },
  shatter: { shape: "sphere", feet: 10, self: false },
  fireball: { shape: "sphere", feet: 20, self: false },
  "lightning bolt": { shape: "line", feet: 100, self: true },
  fear: { shape: "cone", feet: 30, self: true },
  "hypnotic pattern": { shape: "cube", feet: 30, self: false },
  sleep: { shape: "sphere", feet: 20, self: false },
  slow: { shape: "cube", feet: 40, self: false, choose: true },
  "faerie fire": { shape: "cube", feet: 20, self: false },
  "ice storm": { shape: "cylinder", feet: 20, self: false },
  "cone of cold": { shape: "cone", feet: 60, self: true },
  "flame strike": { shape: "cylinder", feet: 10, self: false },
  "circle of death": { shape: "sphere", feet: 60, self: false },
  "fire storm": { shape: "cube", feet: 10, self: false, cubes: 10 },
  "delayed blast fireball": { shape: "sphere", feet: 20, self: false },
  "prismatic spray": { shape: "cone", feet: 60, self: true },
  sunburst: { shape: "sphere", feet: 60, self: false },
  "destructive wave": { shape: "sphere", feet: 30, self: true, choose: true },
};

// A spell's blast from its own words, else the SRD row of its name.
export function blastShape(name: string, text?: { desc?: string; range?: string }): AreaShape | null {
  return (text?.desc ? areaShapeFromText(text.desc, text.range ?? "") : null) ?? SRD_AREAS[textKey(name)] ?? null;
}

// The area a workshop spell's block gives it: the shape the DM picked and
// its size in feet. Without it an area read only from the words or an SRD
// name, so a homebrew blast whose words named no shape had no template, on
// the card or the board. A cone or a line starts at the caster, as every
// published one does; a sphere, cube or cylinder does when the range is Self.
// A shape kept after "Fills an area" was unticked is not an area: the picker
// hides it, so the DM can no longer see it to clear it.
export function authoredAreaShape(mech: Pick<SpellMech, "area" | "areaShape" | "areaFeet"> | null | undefined, rangeText = ""): AreaShape | null {
  if (!mech?.area || !mech.areaShape || !mech.areaFeet) {
    return null;
  }
  const self = mech.areaShape === "cone" || mech.areaShape === "line" || rangeFrom(rangeText).kind === "self";
  return { shape: mech.areaShape, feet: mech.areaFeet, self };
}

// The area a copy that runs as a published spell lays: that spell's shape,
// at the size the copy's own block gives, else the size its words give for
// that same shape, else the published size. A "Greater Fireball" that runs
// as Fireball and says 40 feet is a 40-foot sphere; read as the published
// row alone it was laid and judged at 20.
export function runsAsAreaShape(
  runsAs: string,
  mech: Pick<SpellMech, "area" | "areaFeet"> | null | undefined,
  text?: { desc?: string; range?: string },
): AreaShape | null {
  const base = blastShape(runsAs);
  if (!base) {
    return null;
  }
  const worded = text?.desc ? areaShapeFromText(text.desc, text.range ?? "") : null;
  const feet = (mech?.area ? mech.areaFeet : undefined) ?? (worded?.shape === base.shape ? worded.feet : undefined);
  return feet ? { ...base, feet } : base;
}

// What the caster picks for a blast: the point a burst or a cube is centred
// on, the way a cone, a line or a cube from the caster points, the first
// square and the last of a storm of cubes (picked as a wall is), or nothing
// for a burst around the caster (Destructive Wave).
export type BlastPick = "point" | "wall" | "direction" | "none";

export function blastPickOf(area: AreaShape): BlastPick {
  if (area.cubes && !area.self) {
    return "wall";
  }
  if (area.self) {
    return area.shape === "sphere" || area.shape === "cylinder" ? "none" : "direction";
  }
  return area.shape === "cone" || area.shape === "line" ? "direction" : "point";
}

const step = (value: number) => Math.sign(value);

// The template for one placement, or null while the pick does not fix it
// yet (a burst with no centre, a cone with no direction). A burst or a
// cylinder is laid around its point; a cube picked on a point is centred
// on it; a cube from the caster sits against the caster's square on the
// side it is aimed at; a cone and a line start at the caster's square,
// which they never take in.
export function blastTemplate(area: AreaShape, place: { caster: XY | null; at?: XY; toward?: XY }): TemplateSpec | null {
  const shape = area.shape === "cylinder" ? "sphere" : area.shape;
  const tiles = Math.max(1, Math.round(area.feet / 5));
  const half = Math.floor((tiles - 1) / 2);
  const pick = blastPickOf(area);
  if (pick === "none") {
    return place.caster ? { shape, origin: place.caster, target: place.caster, sizeFeet: area.feet } : null;
  }
  if (pick === "point" || pick === "wall") {
    const at = place.at;
    if (!at) return null;
    if (shape === "cube") {
      const origin = { x: Math.max(0, at.x - half), y: Math.max(0, at.y - half) };
      return { shape, origin, target: { x: origin.x + 1, y: origin.y + 1 }, sizeFeet: area.feet };
    }
    return { shape, origin: at, target: at, sizeFeet: area.feet };
  }
  // A direction: from the caster, or from the square picked for a cone or a
  // line some text places away from its caster.
  const from = area.self ? place.caster : (place.at ?? place.caster);
  const toward = place.toward;
  if (!from || !toward || (toward.x === from.x && toward.y === from.y)) return null;
  if (shape !== "cube") {
    return { shape, origin: from, target: toward, sizeFeet: area.feet };
  }
  // Thunderwave: the cube against the caster's square, centred across the
  // way it is aimed, or out from the caster's corner on a diagonal.
  const dx = toward.x - from.x;
  const dy = toward.y - from.y;
  const straight = Math.abs(dx) > Math.abs(dy) * 2 ? "x" : Math.abs(dy) > Math.abs(dx) * 2 ? "y" : null;
  if (straight === "x") {
    const origin = { x: from.x + step(dx), y: Math.max(0, from.y - half) };
    return { shape, origin, target: { x: origin.x + step(dx), y: origin.y + 1 }, sizeFeet: area.feet };
  }
  if (straight === "y") {
    const origin = { x: Math.max(0, from.x - half), y: from.y + step(dy) };
    return { shape, origin, target: { x: origin.x + 1, y: origin.y + step(dy) }, sizeFeet: area.feet };
  }
  const origin = { x: from.x + step(dx), y: from.y + step(dy) };
  return { shape, origin, target: { x: origin.x + step(dx), y: origin.y + step(dy) }, sizeFeet: area.feet };
}

// The squares one placement covers, or null while the pick does not fix it:
// the template's, or every cube's of a storm of them.
export function blastCells(map: TemplateMap, area: AreaShape, place: { caster: XY | null; at?: XY; toward?: XY }): number[] | null {
  if (blastPickOf(area) !== "wall") {
    const spec = blastTemplate(area, place);
    return spec ? templateTiles(map, spec) : null;
  }
  if (!place.at || !area.cubes) return null;
  const side = Math.max(1, Math.round(area.feet / 5));
  const cells = new Set<number>();
  for (const first of cubeRun(place.at, place.toward, area.cubes, side)) {
    for (let y = first.y; y < first.y + side; y += 1) {
      for (let x = first.x; x < first.x + side; x += 1) {
        if (inBounds(map.width, map.height, x, y) && !sealsPassage(map.terrain[tileIndex(map.width, x, y)] ?? "#")) cells.add(tileIndex(map.width, x, y));
      }
    }
  }
  return [...cells];
}

// The template's measure in words, for the card and the aim bar.
export function blastSummary(area: AreaShape): string {
  switch (area.shape) {
    case "sphere":
      return `${area.feet}-foot-radius sphere${area.self ? " around you" : ""}`;
    case "cylinder":
      return `${area.feet}-foot-radius cylinder`;
    case "cube":
      return area.cubes ? `up to ${area.cubes} ${area.feet}-foot cubes side by side` : `${area.feet}-foot cube${area.self ? " from you" : ""}`;
    case "cone":
      return `${area.feet}-foot cone from you`;
    case "line":
      return `${area.feet}-foot line from you`;
  }
}
