// What the battle map says about an attack beyond range and cover: who
// stands next to whom. Reads the live board; the geometry itself is pure
// and lives in attack-rules.ts. With no map (theatre of the mind) every
// answer is "nothing to add", never a guess.
//
// Must not import encounter-tools, pc-attack or action-tools: all three
// call in here.

import { oneWithTheRuins } from "@/lib/dm/genre-gb-ruins";
import { fortifiedCover } from "@/lib/dm/cannon-board-dra";
import { getBattleMapForEncounter, getTokenByRef, listStandings, listTokens } from "@/lib/db/battle-maps";
import { isPetToken } from "@/lib/battlemap/pet-ref";
import { petOfRef, petThreatens } from "@/lib/dm/pet-on-board";
import { getEncounter, getEnemy, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { otherSide, type CombatSide } from "@/lib/dm/combat-sides-logic";
import { sideOf } from "@/lib/dm/combatant";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { holdsFeature, isConditionNamed } from "@/lib/srd/feature-names";
import { coverBetweenSpaces, hasLineOfSightBetween } from "@/lib/battlemap/los";
import { blockedLines, type XY } from "@/lib/battlemap/sight-lines";
import { footprintTiles, type Footprint } from "@/lib/battlemap/footprint";
import type { BattleToken } from "@/lib/battlemap/types";
import { spaceOf, spotOf, tilesApart, tokenFootprint } from "@/lib/dm/board-reach";
import { isIncapacitated } from "@/lib/dm/condition-logic";

import { hostileWithinFiveFeet, isFlanking } from "@/lib/dm/attack-rules";
import { zoneCoverBetween, zoneCoverFromPoint } from "@/lib/dm/zone-rules";
import { GROVELING } from "@/lib/srd/authored-conditions-mt-species";

const lowered = (conditions: string[]) => conditions.map((entry) => entry.toLowerCase());
const blind = (conditions: string[]) => lowered(conditions).includes("blinded");
const unseen = (conditions: string[]) =>
  lowered(conditions).some((entry) => entry === "invisible" || entry === "hidden");

// A creature that threatens: alive, able to act, and able to see.
const enemyThreatens = (enemy: EncounterEnemy) =>
  enemy.status === "alive" && !isIncapacitated(enemy.conditions) && !blind(enemy.conditions);

function characterThreatens(characterId: string): boolean {
  const sheet = getSheetById(characterId);
  return Boolean(
    sheet &&
      sheet.currentHp > 0 &&
      !sheet.deathSaves?.dead &&
      !isIncapacitated(sheet.conditions) &&
      !blind(sheet.conditions),
  );
}

// Tiles between two combatants, nearest square to nearest square (an ogre
// fills four, src/lib/dm/board-reach.ts), or null when either is off the
// board.
export function tilesBetween(encounterId: string, refA: string, refB: string): number | null {
  const map = getBattleMapForEncounter(encounterId);
  const a = map ? getTokenByRef(map.id, refA) : null;
  const b = map ? getTokenByRef(map.id, refB) : null;
  return map && a && b ? tilesApart(a, b) : null;
}


// A wall between two combatants on the board. Melee inside its reach never
// asked this before, so a glaive reached through a wall square.
export function wallBetween(encounterId: string, refA: string, refB: string): boolean {
  const map = getBattleMapForEncounter(encounterId);
  const a = map ? getTokenByRef(map.id, refA) : null;
  const b = map ? getTokenByRef(map.id, refB) : null;
  if (!map || !a || !b) {
    return false;
  }
  return walledApart(map, a, b);
}

const walledApart = (map: { terrain: string; width: number }, a: BattleToken, b: BattleToken) =>
  !hasLineOfSightBetween(map.terrain, map.width, spaceOf(a), spaceOf(b));

// The creatures within 5 feet of a combatant that a wall stands between, by
// wallBetween's own check, for the board view's facts on the viewer's square
// (view-tactics.ts ownSquareFacts). Help, a grapple and a shake awake are
// refused there (combat-actions.ts, shake-awake.ts), so the Hand reads it not
// to deal a card the engine turns back. Within 5 feet the only such wall is
// the diagonal run pinching the corner two squares share.
export function wallsBeside(encounterId: string, ref: string): string[] {
  const map = getBattleMapForEncounter(encounterId);
  const self = map ? getTokenByRef(map.id, ref) : null;
  if (!map || !self) {
    return [];
  }
  return listStandings(map.id)
    .filter((token) => token.id !== self.id && tilesApart(self, token) <= 1 && walledApart(map, self, token))
    .map((token) => token.refId);
}


// A wall between a reach and the square a walker left it from (or entered
// it at): total cover, which "can't be targeted directly by an attack"
// (SRD 5.1, Cover), so no opportunity attack is made through it, as
// pc_attack refuses a reach weapon through the wall square between
// (map-tools.ts checkPcAttackRange). The reaction measured the distance
// alone and a glaive struck through the wall. Toe to toe nothing stands
// between.
export function reachWalled(encounterId: string, reactorRef: string, walkerRef: string, walkerAt: XY): boolean {
  const map = getBattleMapForEncounter(encounterId);
  const reactor = map ? getTokenByRef(map.id, reactorRef) : null;
  const token = map ? getTokenByRef(map.id, walkerRef) : null;
  if (!map || !reactor || !token) {
    return false;
  }
  const walker = { ...token, x: walkerAt.x, y: walkerAt.y };
  return tilesApart(reactor, walker) > 1 && !hasLineOfSightBetween(map.terrain, map.width, spaceOf(reactor), spaceOf(walker));
}

// The side a token's creature fights on while it threatens (alive, able to
// act and to see), or null for one that does not threaten or is no
// combatant (an object, a DM's hand-added slot). Sides are the encounter's
// (src/lib/dm/combatant.ts): a companion turned on the party threatens the
// party, a creature the party dominates threatens its old allies.
function threateningSide(encounter: Pick<Encounter, "id" | "sides">, token: Pick<BattleToken, "kind" | "refId">): CombatSide | null {
  if (token.kind === "pc") {
    return characterThreatens(token.refId) ? sideOf(encounter, "sheet", token.refId) : null;
  }
  if (token.kind === "enemy") {
    const enemy = getEnemy(token.refId);
    return enemy && enemyThreatens(enemy) ? sideOf(encounter, "enemy", enemy.id, enemy) : null;
  }
  // A familiar or a companion on its own square, with its owner's side.
  const pet = isPetToken(token) ? petOfRef(token.refId)?.pet : null;
  if (pet && petThreatens(pet)) {
    return sideOf(encounter, "sheet", token.refId);
  }
  return null;
}

function sidesOf(encounterId: string): Pick<Encounter, "id" | "sides"> {
  return getEncounter(encounterId) ?? { id: encounterId, sides: {} };
}

// The squares of the creatures on `side` that threaten, but `except`.
function threatSpots(encounterId: string, mapId: string, side: CombatSide, except: string[]) {
  const encounter = sidesOf(encounterId);
  // A mount under a rider threatens from the pair's space in its own right:
  // it does when its rider cannot (listStandings).
  return listStandings(mapId)
    .filter((token) => !except.includes(token.refId) && threateningSide(encounter, token) === side)
    .map(spotOf);
}

// A character shooting with a hostile creature within 5 feet that can see
// them and can act.
export function characterShootsInMelee(
  encounterId: string,
  characterId: string,
  attackerConditions: string[],
): boolean {
  const map = getBattleMapForEncounter(encounterId);
  const attacker = map ? getTokenByRef(map.id, characterId) : null;
  if (!map || !attacker || unseen(attackerConditions)) {
    return false;
  }
  const mine = sideOf(sidesOf(encounterId), "sheet", characterId);
  return hostileWithinFiveFeet(spotOf(attacker), threatSpots(encounterId, map.id, otherSide(mine), [characterId]));
}


// The same for an enemy with a bow and a creature of the other side at its
// elbow.
export function enemyShootsInMelee(
  encounterId: string,
  enemyId: string,
  attackerConditions: string[],
): boolean {
  const map = getBattleMapForEncounter(encounterId);
  const attacker = map ? getTokenByRef(map.id, enemyId) : null;
  if (!map || !attacker || unseen(attackerConditions)) {
    return false;
  }
  const mine = sideOf(sidesOf(encounterId), "enemy", enemyId);
  return hostileWithinFiveFeet(spotOf(attacker), threatSpots(encounterId, map.id, otherSide(mine), [enemyId]));
}


// The Flanking variant for a character's melee attack: another creature of
// their side who can act stands on the far side of the target.
export function characterFlanks(
  encounterId: string,
  characterId: string,
  enemyId: string,
): boolean {
  const map = getBattleMapForEncounter(encounterId);
  const attacker = map ? getTokenByRef(map.id, characterId) : null;
  const target = map ? getTokenByRef(map.id, enemyId) : null;
  if (!map || !attacker || !target) {
    return false;
  }
  const mine = sideOf(sidesOf(encounterId), "sheet", characterId);
  return isFlanking(spotOf(attacker), spotOf(target), threatSpots(encounterId, map.id, mine, [characterId, enemyId]));
}


// Pack Tactics (a kobold): an ally of the attacker, up and able, within 5
// feet of the target. The attacker and the target are not counted.
export function characterHasPackmate(encounterId: string, characterId: string, enemyId: string): boolean {
  const map = getBattleMapForEncounter(encounterId);
  const target = map ? getTokenByRef(map.id, enemyId) : null;
  if (!map || !target) {
    return false;
  }
  const mine = sideOf(sidesOf(encounterId), "sheet", characterId);
  return hostileWithinFiveFeet(spotOf(target), threatSpots(encounterId, map.id, mine, [characterId, enemyId]));
}
// Grovel, Cower, and Beg (a kobold, mt-species-spends.ts): the name of a
// pleading creature of the attacker's side, not the attacker, within 10
// feet of the target, which can see it (not blinded, the kobold neither
// invisible nor hidden, no wall between them). Null for none.
export function grovelingAllyNear(encounterId: string, characterId: string, enemyId: string): string | null {
  const map = getBattleMapForEncounter(encounterId);
  const target = map ? getTokenByRef(map.id, enemyId) : null;
  const enemy = getEnemy(enemyId);
  if (!map || !target || !enemy || blind(enemy.conditions)) {
    return null;
  }
  const encounter = sidesOf(encounterId);
  const mine = sideOf(encounter, "sheet", characterId);
  for (const ally of listSheets(map.campaignId)) {
    if (ally.id === characterId || !lowered(ally.conditions).includes(GROVELING) || unseen(ally.conditions)) {
      continue;
    }
    const token = getTokenByRef(map.id, ally.id);
    if (!token || sideOf(encounter, "sheet", ally.id) !== mine || tilesApart(token, target) * 5 > 10) {
      continue;
    }
    if (hasLineOfSightBetween(map.terrain, map.width, spaceOf(token), spaceOf(target))) {
      return ally.name;
    }
  }
  return null;
}

// And for an enemy's melee attack on a creature of the other side.
// `at`: the square the character stands on as the swing is made, when the
// token has gone on (an opportunity attack, struck as they left the reach).
export function enemyFlanks(encounterId: string, enemyId: string, characterId: string, at?: { x: number; y: number }): boolean {
  const map = getBattleMapForEncounter(encounterId);
  const attacker = map ? getTokenByRef(map.id, enemyId) : null;
  const token = map ? getTokenByRef(map.id, characterId) : null;
  const target = token && at ? { ...token, x: at.x, y: at.y } : token;
  if (!map || !attacker || !target) {
    return false;
  }
  // One With the Ruins: a scavenger in ruins is never flanked (genre-gb-ruins.ts).
  const struck = getSheetById(characterId);
  if (struck && oneWithTheRuins(struck)) {
    return false;
  }
  const mine = sideOf(sidesOf(encounterId), "enemy", enemyId);
  return isFlanking(spotOf(attacker), spotOf(target), threatSpots(encounterId, map.id, mine, [enemyId, characterId]));
}


// Cover a target has against an attacker, as the AC bonus: 0, +2 (half) or
// +5 (three-quarters). The terrain's (a wall, a low wall), and a creature
// standing in the line between them, which gives half cover (SRD 5.1,
// Cover); covers do not add up, the best one counts. The same reading
// pc_attack takes for an enemy behind a wall, asked for a character.
// `targetAt`: the square the target stands on as the swing is made, when its
// token has gone on (an opportunity attack, struck where it left the reach).
export function coverFor(encounterId: string, attackerRef: string, targetRef: string, targetAt?: XY): 0 | 2 | 5 {
  const map = getBattleMapForEncounter(encounterId);
  const attacker = map ? getTokenByRef(map.id, attackerRef) : null;
  const token = map ? getTokenByRef(map.id, targetRef) : null;
  const target = token && targetAt ? { ...token, x: targetAt.x, y: targetAt.y } : token;
  if (!map || !attacker || !target) {
    return 0;
  }
  const terrain = coverBetweenSpaces(map.terrain, map.width, map.height, spaceOf(attacker), spaceOf(target));

  // Blade Barrier gives three-quarters cover to what stands behind it (zone-rules.ts).
  const blades = zoneCoverBetween(encounterId, attackerRef, targetRef, undefined, targetAt);
  // Fortified Position: half cover within 10 feet of the artificer's cannon (cannon-board-dra.ts).
  return terrain === 5 || blades === 5 ? 5 : creatureCover(encounterId, attackerRef, targetRef, undefined, targetAt) || twilightShroudCover(map, targetRef) || fortifiedCover(map, targetRef) ? 2 : terrain;
}

// Twilight Shroud (Twilight Domain 17): the cleric and their allies have half
// cover while in the sphere of their Twilight Sanctuary, 30 feet around the
// cleric. The sanctuary ends with the cleric incapacitated (authored-turns.ts
// ends it at the next turn's end), so it shelters nobody from then. Before this
// the GM had to remember the +2 with set_effect.
function twilightShroudCover(map: { id: string; campaignId: string }, targetRef: string): boolean {
  const target = getSheetById(targetRef);
  const token = target ? getTokenByRef(map.id, target.id) : null;
  if (!target || !token || target.campaignId !== map.campaignId) {
    return false;
  }
  return listSheets(map.campaignId).some((stale) => {
    const cleric = getSheetById(stale.id) ?? stale;
    if (!holdsFeature(cleric, "twilight shroud") || !cleric.conditions.some((entry) => isConditionNamed(entry, "twilight sanctuary"))) {
      return false;
    }
    if (cleric.currentHp <= 0 || cleric.deathSaves?.dead || isIncapacitated(cleric.conditions)) {
      return false;
    }
    const at = getTokenByRef(map.id, cleric.id);
    return Boolean(at) && tilesApart(at!, token) <= 6;
  });
}

// The cover a creature has against an effect that starts at a square (a
// Fireball's point, a trap's dart wall), as a save reads it (SRD 5.1, Cover:
// "against an attack or effect that originates on the opposite side of the
// cover"): the terrain between them, Blade Barrier, and a creature standing
// on the line, "whether that creature is an enemy or a friend", as half
// cover. Before, a point read the terrain alone. 0 with no board or token.
export function coverFromPoint(encounterId: string, at: { x: number; y: number }, targetRef: string): 0 | 2 | 5 {
  const map = getBattleMapForEncounter(encounterId);
  const target = map ? getTokenByRef(map.id, targetRef) : null;
  if (!map || !target) {
    return 0;
  }
  const to = spaceOf(target);
  const terrain = coverBetweenSpaces(map.terrain, map.width, map.height, [at], to);
  const blades = zoneCoverFromPoint(encounterId, at, targetRef);
  return terrain === 5 || blades === 5 ? 5 : creatureOnLine(map.id, [at], to, [targetRef]) || twilightShroudCover(map, targetRef) ? 2 : terrain;
}

// Whether a creature's squares stop any line from a space to the target, from
// the attacker's best corner. Half cover at most, however many lines it stops:
// the SRD names a creature among the obstacles of half cover (SRD 5.1, Cover).
function screens(from: XY[], to: XY[], creature: XY, footprint: Footprint): boolean {
  const squares = footprintTiles(creature, footprint);
  return blockedLines(from, to, (x, y) => squares.some((square) => square.x === x && square.y === y)) > 0;
}

// The first creature (a character, an enemy, an NPC) standing in the lines,
// leaving out the ones named; its name, or null.
function creatureOnLine(mapId: string, from: XY[], to: XY[], leaving: string[]): string | null {
  const blocker = listTokens(mapId).find(
    (token) =>
      !leaving.includes(token.refId) &&
      (token.kind === "pc" || token.kind === "enemy" || token.kind === "npc") &&
      screens(from, to, token, tokenFootprint(token)),
  );
  return blocker ? blocker.name : null;
}

// Whether one creature stands in the line between an attacker and its target,
// giving the target cover against it (Misdirection: "a creature within 5 feet
// that is giving you cover"). Toe to toe nobody does. With no board, or no
// token for the attacker or the target, there is nothing to measure and the
// fiction decides.
export function coversAgainst(encounterId: string, attackerRef: string, targetRef: string, coverRef: string): boolean {
  const map = getBattleMapForEncounter(encounterId);
  const attacker = map ? getTokenByRef(map.id, attackerRef) : null;
  const target = map ? getTokenByRef(map.id, targetRef) : null;
  if (!map || !attacker || !target) {
    return true;
  }
  const cover = getTokenByRef(map.id, coverRef);
  if (!cover || tilesApart(attacker, target) <= 1) {
    return false;
  }
  return screens(spaceOf(attacker), spaceOf(target), cover, tokenFootprint(cover));
}

// The creature standing in the line between an attacker and its target,
// which gives the target half cover (SRD 5.1: "another creature"), or null.
// Toe to toe nothing stands between them.
// `from`: a strike made from another square than the attacker's (Spiritual
// Weapon's weapon, issue 659); the attacker standing in that line covers
// the target like anyone else.
// `to`: the square the target stands on as the swing is made (coverFor).
export function creatureCover(encounterId: string, attackerRef: string, targetRef: string, from?: { x: number; y: number }, to?: { x: number; y: number }): string | null {
  const map = getBattleMapForEncounter(encounterId);
  const own = map ? getTokenByRef(map.id, attackerRef) : null;
  const attacker = own && from ? { ...own, x: from.x, y: from.y } : own;
  const standing = map ? getTokenByRef(map.id, targetRef) : null;
  const target = standing && to ? { ...standing, x: to.x, y: to.y } : standing;
  if (!map || !attacker || !target || tilesApart(attacker, target) <= 1) {
    return null;
  }
  // From a square the attacker is not standing on, its own token may be in
  // the way like any other creature's.
  return creatureOnLine(map.id, spaceOf(attacker), spaceOf(target), from ? [targetRef] : [attackerRef, targetRef]);
}
