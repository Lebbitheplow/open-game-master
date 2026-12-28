// What the spell areas on the live board answer for the rest of the engine,
// one small question each, so every call site outside the zone files is a
// line or two: what a mover's step costs, whether a creature can see
// another through a cloud, whether a caster stands in Silence, what cover a
// Blade Barrier gives, whether a Wind Wall turns an arrow, and the sight
// terrain and patches of light the board's fog of war reads.
//
// Off the map there are no areas: every answer is "nothing to add".
// Must not import encounter-tools, map-tools, pc-attack or mutations.

import { seeThroughUnseenWalls } from "@/lib/battlemap/unseen";
import { getBattleMapForEncounter, getTokenByRef, type BattleMap } from "@/lib/db/battle-maps";
import { getActiveBoard, getActiveEncounter, getEnemy } from "@/lib/db/encounters";
import { getSheetById } from "@/lib/db/sheets";
import { sheetSize } from "@/lib/srd";
import { barredByShell, barredCells, ignoresZoneSteps, moverSpellTraits, withBarred, withEdges, type ZoneMover } from "@/lib/battlemap/zones-movers";
import { effectiveTerrain, type LightZone } from "@/lib/battlemap/scene";
import { tileIndex, type MapLight, type MoveTraits, type XY } from "@/lib/battlemap/types";
import {
  missileDeflectedBy,
  silentAt,
  zoneBlocksSight,
  zoneCover,
  zoneLights,
  zoneSightTerrain,
  zoneStepCost,
  type SpellZone,
  type ZoneSenses,
} from "@/lib/battlemap/zones";
import { liveZones } from "@/lib/dm/zone-store";
import { zoneRowFor } from "@/lib/battlemap/zones-spells";
import type { SpellFacts } from "@/lib/srd/spell-facts";
import type { ToolError } from "@/lib/dm/tool-errors";
import { silenceRefusal } from "@/lib/dm/cast-rules";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { sheetCreatureType } from "@/lib/dm/summon-rules";
import { withWallOfMuscle } from "@/lib/dm/genre-b-mystery-wall";
import { withHoldTheLine } from "@/lib/dm/genre-b-steampunk-hold";

function zonesOf(map: BattleMap | null): SpellZone[] {
  if (!map?.spellZones.length) {
    return [];
  }
  const board = getActiveBoard(map.campaignId);
  return liveZones(map, board && board.id === map.encounterId ? board : null);
}

// The mover a walk is for, as the zone rules read it: its size, whether it
// flies, and the spells on it (src/lib/battlemap/zones-movers.ts).
function moverOf(map: BattleMap, moverKind: string, moverRef: string | undefined): ZoneMover | null {
  if (!moverRef) {
    return null;
  }
  const token = getTokenByRef(map.id, moverRef);
  const flying = token?.movement === "fly";
  if (moverKind === "enemy") {
    const enemy = getEnemy(moverRef);
    return enemy ? { size: enemy.stats.size ?? null, flying, conditions: enemy.conditions, ref: moverRef, type: enemy.stats.type ?? null } : null;
  }
  const sheet = getSheetById(moverRef);
  // A summoned creature is what its stat block says (a skeleton is undead),
  // a shaped one what its form is (summon-rules.ts sheetCreatureType).
  return sheet ? { size: sheetSize(sheet), flying, conditions: sheet.conditions, ref: moverRef, type: sheetCreatureType(sheet) } : null;
}

// A mover's walking traits with the spell areas' say on each step, and what
// spells on the mover change of its walk (Freedom of Movement, Spider Climb,
// Water Walk; a Wind Wall barring a small flyer). `moverRef` names the
// mover; without it only the areas' own costs apply.
export function withZoneSteps(traits: MoveTraits, map: BattleMap, moverKind: string, moverRef?: string): MoveTraits {
  const mover = moverOf(map, moverKind, moverRef);
  const zones = zonesOf(map);
  const own = moverSpellTraits(mover);
  const anyGround = typeof traits === "object" && traits.anyGround === true;
  // The ground a Wall of Muscle or a Hold the Line makes difficult slows no
  // mover that difficult terrain never slows (Master of the High Wire).
  const areas = zoneStepCost(zones, map.width, moverKind, anyGround);
  const step = withEdges(withBarred(ignoresZoneSteps(mover) ? null : anyGround ? areas : withHoldTheLine(map, moverKind, moverRef, withWallOfMuscle(map, moverKind, moverRef, areas)), barredCells(zones, mover)), zones, mover);
  if (!step && !Object.keys(own).length) {
    return traits;
  }
  return { ...(typeof traits === "object" ? traits : { swims: traits }), ...own, ...(step ? { zoneStep: step } : {}) };
}

// The same for an encounter's board, when the caller holds no map.
export function zoneStepsFor(traits: MoveTraits, encounterId: string, moverKind: string, moverRef?: string): MoveTraits {
  const map = getBattleMapForEncounter(encounterId);
  return map ? withZoneSteps(traits, map, moverKind, moverRef) : traits;
}

// Whether the spell areas keep a viewer from seeing a creature on the board
// (a cloud, magical darkness, an opaque wall on the line). False off it.
export function zoneHidesFrom(
  map: BattleMap,
  viewer: XY,
  subject: XY & { movement?: string },
  senses: ZoneSenses,
): boolean {
  const zones = zonesOf(map);
  return zones.length > 0 && zoneBlocksSight(zones, map.width, viewer, { ...subject, flying: subject.movement === "fly" }, senses);
}

// The patches of light the board's vision reads, with the spells' own:
// Daylight's bright light, Darkness's magical dark.
export function lightsWithZones(map: BattleMap, viewer?: string): LightZone[] {
  const zones = zonesOf(map);
  return zones.length ? [...(map.zones ?? []), ...zoneLights(zones, map.width, viewer)] : (map.zones ?? []);
}

// The lights the lit set is cast from: the board's own, and a spell area's
// dim light past its bright squares, shed from the point it was laid at
// (Daylight: "The sphere is bright light and sheds dim light for an
// additional 60 feet", issue #570). Without it the sphere's edge was where
// the dark began.
export function lightSourcesWithZones(map: BattleMap): MapLight[] {
  const glows = zonesOf(map).flatMap((zone) => {
    const row = zoneRowFor(zone);
    return row?.light && row.dimFeet && zone.cells.length
      ? [{ x: zone.origin.x, y: zone.origin.y, brightRadius: Math.floor(row.feet / 5), dimRadius: Math.floor((row.feet + row.dimFeet) / 5) }]
      : [];
  });
  return glows.length ? [...map.lights, ...glows] : map.lights;
}

// The terrain a viewer's sight is cast over: clouds and opaque walls stop
// it, a wall of force does not, magical darkness does unless the viewer
// sees into it.
// An unseen wall stops no line of sight (as a wall of force does not): it is
// rock to the engine and the ground it looks like to the eye
// (src/lib/battlemap/unseen.ts).
export function sightTerrainFor(map: BattleMap, senses: ZoneSenses = {}): string {
  const zones = zonesOf(map);
  const sight = zones.length
    ? zoneSightTerrain(map.terrain, effectiveTerrain(map.drawnTerrain, map.width, map.doors), zones, senses)
    : map.terrain;
  return seeThroughUnseenWalls(sight, map.drawnTerrain, map.width, map.height);
}

// Silence around a caster: no spell with a verbal component (SRD 5.1).
// The refusal, or null.
export function silenceProblem(campaignId: string, casterId: string, casterName: string, facts: SpellFacts | null): ToolError | null {
  if (!facts?.verbal) {
    return null;
  }
  const encounter = getActiveEncounter(campaignId) ?? getActiveBoard(campaignId);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  const token = map ? getTokenByRef(map.id, casterId) : null;
  if (!map || !token) {
    return null;
  }
  const hush = silentAt(zonesOf(map), tileIndex(map.width, token.x, token.y));
  return hush ? silenceRefusal(casterName, hush.casterName || null, facts.name) : null;
}

// Who cast the Silence a creature stands in ("" for one nobody named), or
// null when it stands in none: the board view sends it for the viewer's own
// token, so the Hand shuts a verbal spell's card in silenceRefusal's words.
export function silenceAround(campaignId: string, refId: string): string | null {
  const encounter = getActiveEncounter(campaignId) ?? getActiveBoard(campaignId);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  const token = map ? getTokenByRef(map.id, refId) : null;
  const hush = map && token ? silentAt(zonesOf(map), tileIndex(map.width, token.x, token.y)) : null;
  return hush ? hush.casterName : null;
}

// ", thunder" for a creature standing inside Silence, which is immune to
// thunder damage there; "" otherwise. Appended to its immunities.
export function silencedImmunity(campaignId: string, refId: string): string {
  const board = getActiveBoard(campaignId);
  const map = board ? getBattleMapForEncounter(board.id) : null;
  const token = map ? getTokenByRef(map.id, refId) : null;
  if (!map || !token) {
    return "";
  }
  return silentAt(zonesOf(map), tileIndex(map.width, token.x, token.y)) ? ", thunder" : "";
}

// Blade Barrier's three-quarters cover between two combatants: 5 or 0.
export function zoneCoverBetween(encounterId: string, attackerRef: string, targetRef: string, at?: XY, targetAt?: XY): 0 | 5 {
  const map = getBattleMapForEncounter(encounterId);
  // A strike made from another square than the attacker's (issue 659), or at
  // a walker on the square it left a reach from (an opportunity attack).
  const from = at ?? (map ? getTokenByRef(map.id, attackerRef) : null);
  const to = targetAt ?? (map ? getTokenByRef(map.id, targetRef) : null);
  return map && from && to ? zoneCover(zonesOf(map), map.width, from, to) : 0;
}

// The same from a square an effect starts at (a Fireball's point).
export function zoneCoverFromPoint(encounterId: string, at: { x: number; y: number }, targetRef: string): 0 | 5 {
  const map = getBattleMapForEncounter(encounterId);
  const to = map ? getTokenByRef(map.id, targetRef) : null;
  return map && to ? zoneCover(zonesOf(map), map.width, at, to) : 0;
}

// A Wind Wall between a shooter and its target (SRD 5.1): arrows, bolts and
// other ordinary projectiles at targets behind it are deflected and
// automatically miss. The attack is made, and spent, and misses: the reason,
// or null.
export function missileDeflection(encounterId: string, attackerRef: string, targetRef: string, targetName: string): string | null {
  const map = getBattleMapForEncounter(encounterId);
  const from = map ? getTokenByRef(map.id, attackerRef) : null;
  const to = map ? getTokenByRef(map.id, targetRef) : null;
  const wall = map && from && to ? missileDeflectedBy(zonesOf(map), map.width, from, to) : null;
  return wall
    ? `${wall.casterName ? `${wall.casterName}'s ` : ""}Wind Wall stands between them: the shot at ${targetName} is deflected upward and misses.`
    : null;
}

// A creature standing in an obscured area sees poorly (SRD 5.1, Vision and
// Light): a Wisdom (Perception) check that relies on sight is made at
// disadvantage, and its passive Perception is 5 lower. The note naming the
// area, or null.
export function obscuredFor(campaignId: string, refId: string): string | null {
  const board = getActiveBoard(campaignId);
  const map = board ? getBattleMapForEncounter(board.id) : null;
  const token = map ? getTokenByRef(map.id, refId) : null;
  if (!map || !token) {
    return null;
  }
  const cell = tileIndex(map.width, token.x, token.y);
  const veil = zonesOf(map).find((zone) => {
    const row = zoneRowFor(zone);
    return Boolean(row && (row.obscured || row.darkness) && zone.cells.includes(cell));
  });
  if (!veil) {
    return null;
  }
  const heavy = zoneRowFor(veil)?.obscured === "heavy";
  return `${heavy ? "heavily" : "lightly"} obscured in ${veil.spell}: disadvantage on Perception by sight`;
}

// Globe of Invulnerability (SRD 5.1): a spell of 5th level or lower (one
// level more for each slot level above 6th the globe was cast from) cast
// from outside the barrier "can target creatures and objects within the
// barrier, but the spell has no effect on them", "even if the spell is cast
// using a higher level spell slot". An Antimagic Field: a spell at a creature
// in it has no effect, and "a slot expended to cast a suppressed spell is
// consumed". Either way the spell is cast, and spent, and does nothing to
// the target: the reason, or null. `spellLevel` is the spell's own level.
export function spellWard(encounterId: string, casterRef: string, targetRef: string, targetName: string, spell: string, spellLevel: number): string | null {
  const map = getBattleMapForEncounter(encounterId);
  const caster = map ? getTokenByRef(map.id, casterRef) : null;
  const target = map ? getTokenByRef(map.id, targetRef) : null;
  if (!map || !caster || !target) {
    return null;
  }
  const at = tileIndex(map.width, target.x, target.y);
  const from = tileIndex(map.width, caster.x, caster.y);
  const globe = zonesOf(map).find((zone) => {
    const row = zoneRowFor(zone);
    // An Antimagic Field stops every spell from outside, whatever its level.
    const ward = row?.antimagic ? 9 : row?.wardsSpellsUpTo;
    if (!ward || !zone.cells.includes(at) || zone.cells.includes(from)) {
      return false;
    }
    return spellLevel <= ward + (row?.antimagic ? 0 : Math.max(0, (zone.slotLevel ?? 6) - 6));
  });
  if (globe && zoneRowFor(globe)?.antimagic) {
    return `${targetName} stands inside ${globe.casterName ? `${globe.casterName}'s ` : ""}Antimagic Field: ${spell} is cast and has no effect on them.`;
  }
  return globe
    ? `${targetName} stands inside ${globe.casterName ? `${globe.casterName}'s ` : ""}Globe of Invulnerability: ${spell}, ${spellLevel === 0 ? "a cantrip" : `a level ${spellLevel} spell`} cast from outside it, has no effect on them.`
    : null;
}

// Antilife Shell between a living attacker and its target in melee: the
// refusal (the attack cannot reach through the barrier), or null.
export function reachThroughProblem(encounterId: string, attackerRef: string, targetRef: string, attackerType: string | null | undefined, attackerName: string): ToolError | null {
  if (!barredByShell(attackerType)) {
    return null;
  }
  const map = getBattleMapForEncounter(encounterId);
  const from = map ? getTokenByRef(map.id, attackerRef) : null;
  const to = map ? getTokenByRef(map.id, targetRef) : null;
  if (!map || !from || !to) {
    return null;
  }
  const a = tileIndex(map.width, from.x, from.y);
  const b = tileIndex(map.width, to.x, to.y);
  const shell = zonesOf(map).find((zone) => zoneRowFor(zone)?.barsLiving && zone.casterId !== attackerRef && zone.cells.includes(a) !== zone.cells.includes(b));
  return shell
    ? { error: `${shell.casterName ? `${shell.casterName}'s ` : ""}Antilife Shell stands between them: ${attackerName} cannot reach through it with a melee attack. It may attack at range, cast, or take another action.`, retry: true }
    : null;
}

// Imprisonment's chains: "it can't move or be moved by any means until then".
export const CHAINED_IN_PLACE = "the chains of Imprisonment hold it where it stands";
export function chainedInPlace(refId: string): boolean {
  const { conditions } = getEnemy(refId) ?? getSheetById(refId) ?? { conditions: [] };
  return conditions.some((entry) => isConditionNamed(entry, "imprisoned (chaining)"));
}

// "Teleportation and planar travel fail to work in the sphere, whether the
// sphere is the destination or the departure point for such magical travel"
// (SRD 5.1, Antimagic Field): why a teleport from one square to the other
// fails, or null. Every door that places a teleported token asks it before
// anything is paid (map-tools.ts teleportSquareRefusal, feature-move.ts,
// ar-ws-transposition.ts, mt-fb-echo.ts, distant-strike.ts, protective-bond.ts).
// A swap or a carried friend names its creature by its token, so one held by
// Imprisonment's chains stays where it is too.
type Mover = XY & { refId?: string; name?: string };
export function antimagicTravel(map: BattleMap, from: Mover, to: Mover): string | null {
  const chained = [from, to].find((at) => at.refId && chainedInPlace(at.refId));
  if (chained) {
    return `${chained.name} cannot be moved: ${CHAINED_IN_PLACE}.`;
  }
  const inField = (at: XY) => zonesOf(map).find((zone) => zoneRowFor(zone)?.antimagic && zone.cells.includes(tileIndex(map.width, at.x, at.y)));
  const left = inField(from);
  const field = left ?? inField(to);
  return field
    ? `(${left ? `${from.x},${from.y}` : `${to.x},${to.y}`}) is inside ${field.casterName ? `${field.casterName}'s ` : ""}Antimagic Field, and no teleport works into it or out of it.`
    : null;
}

// A caster standing in an Antimagic Field casts nothing: the refusal, or
// null.
export function antimagicProblem(campaignId: string, casterId: string, casterName: string): ToolError | null {
  const encounter = getActiveEncounter(campaignId) ?? getActiveBoard(campaignId);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  const token = map ? getTokenByRef(map.id, casterId) : null;
  if (!map || !token) {
    return null;
  }
  const cell = tileIndex(map.width, token.x, token.y);
  const field = zonesOf(map).find((zone) => zoneRowFor(zone)?.antimagic && zone.cells.includes(cell));
  return field
    ? { error: `${casterName} stands inside ${field.casterName ? `${field.casterName}'s ` : ""}Antimagic Field, where no spell can be cast. Step out of it first. Nothing was spent.`, refused: "rules" }
    : null;
}
