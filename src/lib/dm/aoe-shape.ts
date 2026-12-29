// Whether one area holds every creature an area spell or ability names
// (docs/dnd-rules-audit-2026-10-09-extent.md, F13). A sphere, cube, cone,
// line or cylinder is laid once: from its point of origin (a point within
// range, or the caster for a Self spell) and, for a cone, a line or a cube,
// a direction. Every creature named must have a square inside that one
// shape. Reach from the caster alone let Burning Hands catch creatures on
// both sides of its caster and Fireball creatures 100 feet apart.
//
// On the battle map only: a fight with no board is theatre of the mind, and
// the DM's word places the area there.

import { isPetToken } from "@/lib/battlemap/pet-ref";
import { cubesReach } from "@/lib/battlemap/area-cubes";
import { getEnemy } from "@/lib/db/encounters";
import { getBattleMapForEncounter, listStandings } from "@/lib/db/battle-maps";
import { findSpellByName } from "@/lib/content";
import { authoredSpellRow } from "@/lib/srd/spell-mechanics";
import { templateTiles, type TemplateShape } from "@/lib/battlemap/template";
import { footprintDistance, enemyFootprint, footprintTiles } from "@/lib/battlemap/footprint";
import { tokenFootprint } from "@/lib/dm/board-reach";
import { layZone } from "@/lib/battlemap/zones";
import { zoneRowFor, type ZoneNamed } from "@/lib/battlemap/zones-spells";
import { tileIndex, type BattleToken, type XY } from "@/lib/battlemap/types";
import type { ToolError } from "@/lib/dm/tool-errors";
import { areaShapeFromText, authoredAreaShape, blastCells, blastPickOf, blastTemplate, runsAsAreaShape, SRD_AREAS, type AreaShape } from "@/lib/battlemap/area-shape";
import { normalizeSpellMech } from "@/lib/homebrew/gear";
import { textKey } from "@/lib/language/text-logic";
import { echoOwnerOf } from "@/lib/dm/mt-fb-echo";

export type { AreaShape } from "@/lib/battlemap/area-shape";

const FEET_PER_TILE = 5;

// Read in the order the Hand's card reads it (hand-area.ts blastAreaFor), so
// the card and the engine lay one template: a workshop spell's own block, the
// published spell it runs as, then its words. The engine read the words
// first and never the block or the spell a copy runs as, so a copy whose
// words named another shape was laid one way on the card and judged another.
export function spellAreaShape(spell: string, authors?: string | string[]): AreaShape | null {
  const entry = findSpellByName(spell, authors);
  if (entry) {
    const homebrew = entry.source === "homebrew";
    const runsAs = homebrew && typeof entry.data.runsAs === "string" ? entry.data.runsAs.trim() : "";
    const mech = homebrew ? normalizeSpellMech(entry.data.mech) : null;
    const text = { desc: String(entry.data.desc ?? ""), range: String(entry.data.range ?? "") };
    const found =
      authoredAreaShape(mech, text.range) ??
      (runsAs ? runsAsAreaShape(runsAs, mech, text) : null) ??
      areaShapeFromText(String(entry.data.desc ?? ""), String(entry.data.range ?? ""));
    if (found) {
      return found;
    }
  }
  const authored = authoredSpellRow(spell);
  return (authored ? areaShapeFromText(authored.desc) : null) ?? SRD_AREAS[textKey(spell)] ?? null;
}

// A monster's area ability, read from the line its block prints.
export function abilityAreaShape(stats: { traits?: string[] }, ability: string): AreaShape | null {
  const key = ability.trim().toLowerCase();
  const line = (stats.traits ?? []).find((entry) => entry.toLowerCase().replace(/^[a-z ]+:\s*/, "").startsWith(key));
  return line ? areaShapeFromText(line) : null;
}

type Creature = { id: string; name: string };

// The squares one placement of an area covers: from `origin`, pointed at
// `target`, for a caster filling `casterSpace`. areaProblem judges a named
// list against these, and the turn the server plays for a creature aims its
// breath over the same ones (enemy-special.ts), so what it picks is never a
// placement the check below refuses.
export function placementCells(map: { terrain: string; width: number; height: number }, area: AreaShape, casterSpace: XY[], origin: XY, target: XY): number[] {
  const shape: TemplateShape = area.shape === "cylinder" ? "sphere" : area.shape;
  // A burst around a creature larger than a square spreads from its whole
  // space: every square within reach of any square it fills.
  const around = area.self && shape === "sphere" && casterSpace.length > 1 ? casterSpace : null;
  // A cube from its caster (Thunderwave) sits against the caster's side, the
  // caster outside it, as the Hand's aim lays it (area-shape.ts
  // blastTemplate). Laid from the caster's own square it reached two
  // squares out, and a creature 15 feet off was refused.
  const fromSide = area.self && shape === "cube";
  const laid = (from: XY) => {
    if (fromSide) {
      const spec = blastTemplate(area, { caster: from, toward: target });
      return spec ? templateTiles(map, spec) : [];
    }
    return templateTiles(map, { shape, origin: from, target: around ? from : target, sizeFeet: area.feet });
  };
  return (around ?? [origin]).flatMap(laid);
}

// Feet from the nearest square a caster fills to a point (SRD 5.1, Range), as
// every other range on the board is measured. From a Large caster's top-left
// square a point 60 feet from its side read 65 and was refused.
export function feetFromCaster(caster: Pick<BattleToken, "x" | "y" | "kind" | "refId">, at: XY): number {
  return footprintDistance(caster, tokenFootprint(caster), at, 1) * FEET_PER_TILE;
}

export const beyondRange = (label: string, at: XY, rangeFeet: number, casterName: string): ToolError => ({
  error: `${label}'s point of origin (${at.x}, ${at.y}) is beyond its ${rangeFeet}-foot range from ${casterName}. Nothing was spent.`,
  retry: true,
});

// The squares a burst centred near this one still reaches it from: the square
// itself, and the edges and corners of the box its radius draws.
function centresNear(at: XY, reach: number): XY[] {
  const steps = [0, -reach, reach, -Math.floor(reach / 2), Math.floor(reach / 2)];
  return steps.flatMap((dy) => steps.map((dx) => ({ x: at.x + dx, y: at.y + dy })));
}

// Null when one placement of the area holds everyone named (or there is no
// board to judge on); the refusal otherwise.
export function areaProblem(input: {
  encounterId: string;
  casterId: string;
  casterName: string;
  label: string;
  area: AreaShape;
  // The spell's range in feet, for where a point of origin may sit.
  rangeFeet: number | null;
  creatures: Creature[];
  at?: XY;
  toward?: XY;
}): ToolError | null {
  const map = getBattleMapForEncounter(input.encounterId);
  if (!map || !input.creatures.length) {
    return null;
  }
  const tokens = listStandings(map.id);
  const caster = tokens.find((token) => token.refId === input.casterId);
  const placed = input.creatures
    .map((creature) => {
      const token = tokens.find((entry) => entry.refId === creature.id);
      if (!token) return null;
      const cells = footprintTiles({ x: token.x, y: token.y }, tokenFootprint(token)).map((cell) => tileIndex(map.width, cell.x, cell.y));
      return { ...creature, at: { x: token.x, y: token.y }, cells };
    })
    .filter((entry): entry is Creature & { at: XY; cells: number[] } => Boolean(entry));
  if (!placed.length || (input.area.self && !caster)) {
    return null;
  }
  const shape: TemplateShape = input.area.shape === "cylinder" ? "sphere" : input.area.shape;
  // The caster's space: a Large dragon fills four squares, a Huge one nine.
  const casterSpace = caster
    ? footprintTiles({ x: caster.x, y: caster.y }, tokenFootprint(caster))
    : [];
  // A burst around a creature larger than a square is laid once, from its
  // whole space (placementCells).
  const around = input.area.self && shape === "sphere" && casterSpace.length > 1 ? casterSpace : null;
  const holds = (origin: XY, target: XY) => {
    const cells = new Set(placementCells(map, input.area, casterSpace, origin, target));
    return placed.every((creature) => creature.cells.some((cell) => cells.has(cell)));
  };
  const reach = Math.max(1, Math.round(input.area.feet / FEET_PER_TILE));
  // A storm of cubes laid as its caster wishes: from the square named toward
  // the other when both are, else in any arrangement that reaches them all.
  if (input.area.cubes && !input.area.self) {
    if (caster && input.at && input.rangeFeet !== null && feetFromCaster(caster, input.at) > input.rangeFeet) {
      return beyondRange(input.label, input.at, input.rangeFeet, input.casterName);
    }
    const run = input.at && input.toward ? new Set(blastCells(map, input.area, { caster: null, at: input.at, toward: input.toward })) : null;
    const held = run
      ? placed.every((creature) => creature.cells.some((cell) => run.has(cell)))
      : cubesReach(map, [...placed.map((creature) => creature.cells), ...(input.at ? [[tileIndex(map.width, input.at.x, input.at.y)]] : [])], input.area.cubes, reach);
    return held
      ? null
      : { error: `${input.label}'s ${input.area.cubes} cubes of ${input.area.feet} feet, each touching the next, cannot reach ${placed.map((creature) => creature.name).join(", ")}${run ? " from the first square to the second" : ""}. Name fewer creatures, or ones closer together. Nothing was spent.`, retry: true };
  }
  // Meteor Swarm: every creature named inside one of its bursts, each burst
  // laid where it takes in the most of those still left.
  if (input.area.bursts && !input.area.self) {
    let left = placed;
    for (let burst = 0; burst < input.area.bursts && left.length; burst += 1) {
      let most: typeof placed = [];
      const centres = burst === 0 && input.at ? [input.at] : left.map((creature) => creature.at);
      for (const centre of centres.flatMap((at) => (burst === 0 && input.at ? [at] : centresNear(at, reach)))) {
        if (centre.x < 0 || centre.y < 0 || centre.x >= map.width || centre.y >= map.height || (caster && input.rangeFeet !== null && feetFromCaster(caster, centre) > input.rangeFeet)) continue;
        const cells = new Set(placementCells(map, input.area, casterSpace, centre, centre));
        const held = left.filter((creature) => creature.cells.some((cell) => cells.has(cell)));
        if (held.length > most.length) most = held;
        if (most.length === left.length) break;
      }
      left = left.filter((creature) => !most.includes(creature));
    }
    return left.length
      ? { error: `${input.label}'s ${input.area.bursts} bursts of ${input.area.feet} feet cannot reach ${left.map((creature) => creature.name).join(", ")} as well. Name fewer creatures, or ones closer together. Nothing was spent.`, retry: true }
      : null;
  }
  const directions = (origin: XY): XY[] => {
    if (input.toward) return [input.toward];
    const aims = placed.map((creature) => creature.at);
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (dx || dy) aims.push({ x: origin.x + dx * reach, y: origin.y + dy * reach });
      }
    }
    return aims;
  };
  // A Self area starts at the caster; any other at a point within range.
  let origins: XY[];
  if (input.area.self && caster) {
    // A breath or a cone from a creature larger than a square starts at the
    // edge of its space, not its top-left square: a Huge dragon's 60-foot
    // cone breathed east from that corner lost the two squares of its own
    // body and fell 10 feet short of a hero standing 60 feet off.
    origins = around ? [{ x: caster.x, y: caster.y }] : casterSpace;
  } else if (input.at) {
    if (caster && input.rangeFeet !== null && feetFromCaster(caster, input.at) > input.rangeFeet) {
      return beyondRange(input.label, input.at, input.rangeFeet, input.casterName);
    }
    origins = [input.at];
  } else {
    // Any square that could be the centre: near every creature named, and
    // within range of the caster.
    const xs = placed.map((creature) => creature.at.x);
    const ys = placed.map((creature) => creature.at.y);
    origins = [];
    for (let y = Math.max(0, Math.max(...ys) - reach - 1); y <= Math.min(map.height - 1, Math.min(...ys) + reach + 1); y += 1) {
      for (let x = Math.max(0, Math.max(...xs) - reach - 1); x <= Math.min(map.width - 1, Math.min(...xs) + reach + 1); x += 1) {
        if (!caster || input.rangeFeet === null || feetFromCaster(caster, { x, y }) <= input.rangeFeet) {
          origins.push({ x, y });
        }
      }
    }
  }
  for (const origin of origins) {
    const aims = shape === "sphere" ? [origin] : directions(origin);
    if (aims.some((target) => holds(origin, target))) {
      return null;
    }
  }
  const names = placed.map((creature) => creature.name).join(", ");
  const where = input.area.self ? `from ${input.casterName}` : input.at ? `at (${input.at.x}, ${input.at.y})` : "anywhere in its range";
  return { error: `${input.label}'s ${input.area.feet}-foot ${input.area.shape} cannot hold ${names} in one placement ${where}: an area catches only the creatures inside it. Name the creatures one ${input.area.shape} reaches${input.area.self ? " (towardX/towardY aims it)" : " (atX/atY places it)"}. Nothing was spent.`, retry: true };
}

// Who a blast laid on the battle map catches (issue 570): every creature
// with a square inside the one placement the caster picked
// (src/lib/battlemap/area-shape.ts blastTemplate, the squares the Hand drew
// while they aimed), the party's own included, since a Fireball burns a
// friend standing in it, unless the spell lets its caster choose. The caster
// of a cone, a line or a burst around them is never in it. The model used to
// list the creatures and the engine only checked the list fit one
// placement; the engine now reads the board itself. Null with no board, or
// no caster on it for an area that starts at them: the DM's word places the
// area there.
export function creaturesInBlast(input: {
  encounterId: string;
  casterId: string;
  casterName: string;
  label: string;
  area: AreaShape;
  rangeFeet: number | null;
  at?: XY;
  toward?: XY;
}): Standing | ToolError | null {
  const map = getBattleMapForEncounter(input.encounterId);
  if (!map) {
    return null;
  }
  const tokens = listStandings(map.id);
  const casterToken = tokens.find((token) => token.refId === input.casterId);
  const caster = casterToken ? { x: casterToken.x, y: casterToken.y } : null;
  const pick = blastPickOf(input.area);
  const placed = pick === "point" || pick === "wall";
  if (!caster && (input.area.self || !placed)) {
    return null;
  }
  if (placed && input.at && casterToken && input.rangeFeet !== null && feetFromCaster(casterToken, input.at) > input.rangeFeet) {
    return beyondRange(input.label, input.at, input.rangeFeet, input.casterName);
  }
  const cells = blastCells(map, input.area, { caster, ...(input.at ? { at: input.at } : {}), ...(input.toward ? { toward: input.toward } : {}) });
  if (!cells) {
    const needs = pick === "wall" ? "its first square (atX, atY) and the square it reaches to (towardX, towardY)" : pick === "point" ? "the square it is centred on (atX, atY)" : "the way it points (towardX, towardY)";
    return { error: `${input.label}'s ${input.area.feet}-foot ${input.area.shape} needs ${needs} to be laid on the battle map, or the creatures it catches in enemyIds and characterIds. Nothing was spent.`, retry: true };
  }
  return standingIn(map.width, tokens, new Set(cells), {
    skip: input.area.self || !placed ? input.casterId : null,
    spareParty: Boolean(input.area.choose),
  });
}

// `petRefs`: the pets standing there, by their board refs (pet-ref.ts); one
// its owner rides is on the owner's token, and has no entry of its own.
export type Standing = { enemyIds: string[]; characterIds: string[]; petRefs: string[]; echoes: string[] };

// The creatures with a square among `cells`: an enemy by every square of
// its size, a character by its own.
export function standingIn(
  width: number,
  tokens: ReturnType<typeof listStandings>,
  cells: ReadonlySet<number>,
  options: { skip: string | null; spareParty: boolean },
): Standing {
  const enemyIds: string[] = [];
  const characterIds: string[] = [];
  const petRefs: string[] = [];
  // An Echo Knight's echo in the area: no creature, but it makes the save
  // with its knight's bonus (mt-fb-echo.ts echoAreaSave).
  const echoes: string[] = [];
  // The caster an area leaves out is left out with the creature it shares a
  // token with: a rider's cone starts at the edge of the space the pair
  // fills, so it holds neither the rider nor the mount under them.
  const skipped = options.skip ? (tokens.find((token) => token.refId === options.skip)?.id ?? null) : null;
  for (const token of tokens) {
    if (echoOwnerOf(token) && cells.has(tileIndex(width, token.x, token.y))) {
      echoes.push(token.refId);
      continue;
    }
    if (token.refId === options.skip || token.id === skipped) {
      continue;
    }
    if (token.kind === "enemy") {
      const enemy = getEnemy(token.refId);
      if (!enemy || enemy.status !== "alive") continue;
      const covered = footprintTiles({ x: token.x, y: token.y }, enemyFootprint(enemy)).some((cell) => cells.has(tileIndex(width, cell.x, cell.y)));
      if (covered) enemyIds.push(enemy.id);
    } else if (token.kind === "pc" && !options.spareParty && footprintTiles({ x: token.x, y: token.y }, tokenFootprint(token)).some((cell) => cells.has(tileIndex(width, cell.x, cell.y)))) {
      characterIds.push(token.refId);
    } else if (isPetToken(token) && !options.spareParty && footprintTiles({ x: token.x, y: token.y }, tokenFootprint(token)).some((cell) => cells.has(tileIndex(width, cell.x, cell.y)))) {
      petRefs.push(token.refId);
    }
  }
  return { enemyIds, characterIds, petRefs, echoes };
}

// Who a lasting area catches as it appears when its text prints no burst to
// read (SRD 5.1: Entangle's and Grease's squares, a wall "When the wall
// appears, each creature within its area"; zones-spells.ts catchesWhenLaid):
// every creature standing on the squares its zone row lays at the point the
// call names, as placeSpellZone (zone-cast.ts) lays them. Laid with nobody
// named, these caught nobody, so Entangle restrained no one standing in it.
// Null with no board or no such row; with no square named the area would go
// down where nobody chose, so the call is asked for one. The cast guard
// holds the square to the spell's range.
export function creaturesInLaidZone(input: {
  encounterId: string;
  casterId: string;
  label: string;
  spell: ZoneNamed;
  slotLevel?: number | null;
  at?: XY;
  toward?: XY;
}): Standing | ToolError | null {
  const row = zoneRowFor(input.spell);
  const map = row?.catchesWhenLaid ? getBattleMapForEncounter(input.encounterId) : null;
  if (!row || !map) {
    return null;
  }
  const tokens = listStandings(map.id);
  const casterToken = tokens.find((token) => token.refId === input.casterId);
  const caster = casterToken ? { x: casterToken.x, y: casterToken.y } : null;
  const fromCaster = row.shape === "aura" || row.shape === "line" || Boolean(row.self);
  const origin = fromCaster ? caster : input.at && input.at.x >= 0 && input.at.y >= 0 && input.at.x < map.width && input.at.y < map.height ? input.at : null;
  if (!origin) {
    return fromCaster
      ? null
      : { error: `${input.label} needs the square it is laid on (atX, atY) on the battle map, or the creatures standing there in enemyIds and characterIds. Nothing was spent.`, retry: true };
  }
  const toward = row.shape === "line" ? (input.toward ?? input.at ?? null) : (input.toward ?? null);
  const { cells } = layZone(row, { origin, toward, caster, slotLevel: input.slotLevel ?? null }, map);
  return standingIn(map.width, tokens, new Set(cells), { skip: fromCaster ? input.casterId : null, spareParty: false });
}
