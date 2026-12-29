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
  // So many bursts of this size, each on a point of its own; a creature in
  // more than one is caught once (Meteor Swarm's four).
  bursts?: number;
  // A burst that grows this many feet for each slot level above the spell's
  // own (Confusion: 5 above 4th).
  perSlot?: { feet: number; above: number };
};

const COUNTS = ["two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

// "Up to ten 10-foot cubes", each touching another: how many, or null.
function cubesFromText(text: string): number | null {
  const several = /\b(\w+) \d+-foot[- ]cubes\b/i.exec(text);
  const count = several ? COUNTS.indexOf(several[1].toLowerCase()) + 2 : 1;
  return count > 1 && /\b(?:adjacent|contiguous)\b/i.test(text) ? count : null;
}

// "At four different points you can see", a burst on each: how many, or null.
function burstsFromText(text: string): number | null {
  const several = /\b(\w+) different points\b/i.exec(text);
  const count = several ? COUNTS.indexOf(several[1].toLowerCase()) + 2 : 1;
  return count > 1 ? count : null;
}

// The size of a thing, not of an area: Disintegrate's "10-foot cube portion"
// of a wall, Teleport's object that must "fit entirely inside a 10-foot
// cube", an object "no larger than a 200-foot cube".
const OBJECT_SIZES = [
  /\b(?:no larger than|fits?(?: entirely)? (?:inside|within|in)|contained within|up to)\s+an?\s+\d+-foot[- ]cube\b/gi,
  /\b\d+-foot[- ]cube\s+(?:portion|section|hole|opening)\b/gi,
];

type Printed = { shape: AreaShape["shape"]; feet: number; index: number };

// The first area a text prints, and where. The two last wordings are a
// burst's as well: Call Lightning's "each creature within 5 feet of that
// point", and "a 20-foot radius centered on a point you choose".
function printedArea(all: string): Printed | null {
  const read = (match: RegExpExecArray | null, shape: string | undefined, feet: string | undefined): Printed | null =>
    match && shape && feet ? { shape: shape.toLowerCase() as AreaShape["shape"], feet: Number(feet), index: match.index } : null;
  const radius = /(\d+)-foot[- ]radius(?:,?\s*\d+-foot[- ](?:high|tall))?\s+(sphere|cylinder)/i.exec(all);
  if (radius) return read(radius, radius[2], radius[1]);
  // "a 20-foot-tall cylinder with a 40-foot radius" (Sleet Storm).
  const tall = /\b(cylinder|sphere)\s+with\s+an?\s+(\d+)-foot[- ]radius/i.exec(all);
  if (tall) return read(tall, tall[1], tall[2]);
  const sized = /(\d+)-foot[- ](cube|cone|line|sphere|cylinder)/i.exec(all);
  if (sized) return read(sized, sized[2], sized[1]);
  const line = /\bline\s+(\d+)\s+feet\s+long/i.exec(all) ?? /\b(\d+)-foot-long(?:,?\s*\d+-foot-wide)?\s+line/i.exec(all);
  if (line) return read(line, "line", line[1]);
  const around =
    /\b(?:each|every)\s+(?:other\s+)?creature\s+(?:that is\s+)?within\s+(\d+)\s+feet\s+of\s+(?:that|the|a)\s+(?:point|spot)\b/i.exec(all) ??
    /(\d+)-foot[- ]radius\s+(?:area\s+)?centered\s+on\b/i.exec(all);
  return around ? read(around, "sphere", around[1]) : null;
}

// Whether the caster picks among the creatures in the area: the sentence that
// prints it says so (Slow's "up to six creatures of your choice in a 40-foot
// cube"), or one does that says who is affected ("Each creature you choose
// within 30 feet"). Read from any words of the text, Calm Emotions' "creatures
// of your choice that it is hostile toward" spared the caster's friends from
// the save the spell gives everyone in it.
function choosesIn(all: string, index: number): boolean {
  const from = all.lastIndexOf(". ", index) + 1;
  const to = all.indexOf(". ", index);
  return (
    /\bcreatures? (?:of your choice|you choose)\b/i.test(all.slice(from, to < 0 ? undefined : to)) ||
    /\b(?:each|every|any|up to \w+) creatures? (?:of your choice|you choose)\b/i.test(all)
  );
}

// The area a spell or an ability's text prints: "a 20-foot-radius sphere",
// "a 15-foot cone", "a line 100 feet long and 5 feet wide", "a 10-foot-radius,
// 40-foot-high cylinder", "Self (15-foot cube)".
export function areaShapeFromText(text: string, rangeText = ""): AreaShape | null {
  const words = OBJECT_SIZES.reduce((kept, size) => kept.replace(size, "that size"), text);
  const all = `${rangeText} ${words}`;
  // A spell's range says whether its area starts at the caster ("Self (15-
  // foot cone)"). Read from its text as well, Cloudkill's "hold their
  // breath" and its fog that "moves 10 feet away from you" made it a self
  // area that could not be cast at a point 120 feet off (issue 659). The
  // words are for a line with no range: a monster's breath, a feature.
  const self = rangeText.trim()
    ? /\bself\b/i.test(rangeText)
    : /\b(?:exhales?|breath|from you|originat\w* from you|you (?:emit|unleash|send))\b/i.test(words);
  const printed = printedArea(all);
  if (!printed) {
    return null;
  }
  // Creatures chosen, not a point: Fireball's "a point you choose" spares
  // nobody.
  const choose = choosesIn(all, printed.index) ? { choose: true } : {};
  const cubes = printed.shape === "cube" ? cubesFromText(words) : null;
  const bursts = printed.shape === "sphere" ? burstsFromText(words) : null;
  return {
    shape: printed.shape,
    feet: printed.feet,
    self: self || printed.shape === "cone" || printed.shape === "line",
    ...choose,
    ...(cubes ? { cubes } : {}),
    ...(bursts ? { bursts } : {}),
  };
}

// The area at the slot it is cast from.
export function areaAtSlot(area: AreaShape, slotLevel: number | null | undefined): AreaShape {
  const more = area.perSlot && slotLevel ? Math.max(0, slotLevel - area.perSlot.above) * area.perSlot.feet : 0;
  return more ? { ...area, feet: area.feet + more } : area;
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
  "call lightning": { shape: "sphere", feet: 5, self: false },
  "calm emotions": { shape: "sphere", feet: 20, self: false },
  "zone of truth": { shape: "sphere", feet: 15, self: false },
  confusion: { shape: "sphere", feet: 10, self: false, perSlot: { feet: 5, above: 4 } },
  "freezing sphere": { shape: "sphere", feet: 60, self: false },
  sunbeam: { shape: "line", feet: 60, self: true },
  "reverse gravity": { shape: "cylinder", feet: 50, self: false },
  "meteor swarm": { shape: "sphere", feet: 40, self: false, bursts: 4 },
  "storm of vengeance": { shape: "sphere", feet: 360, self: false },
  weird: { shape: "sphere", feet: 30, self: false },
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
      if (area.bursts) return `${area.bursts} bursts of ${area.feet} feet; the one picked, and the rest where the GM puts them`;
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
