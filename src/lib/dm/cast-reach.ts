// Whether a spell reaches its target on a mapped fight: its range, and a
// clear line to the target (a creature behind total cover cannot be
// targeted, SRD 5.1 Cover and Spellcasting, "A Clear Path to the Target").
// A swallowed creature's total cover holds with or without a board: nothing
// outside its swallower reaches it, and it reaches nothing outside
// (swallow.ts).
//
// Reads the live board through attack-spatial.ts. With no map, or a token
// off it, there is nothing to measure and the answer is "it reaches"
// (theatre of the mind, docs/rules-coverage.md). A spell whose range is
// Self spreads from the caster (a cone, a line, an aura): it reaches as far
// as its area when the range line prints one, and never through a wall.

import { getBattleMapForEncounter, getTokenByRef, listStandings } from "@/lib/db/battle-maps";
import { chebyshev, TERRAIN, tileIndex } from "@/lib/battlemap/types";
import { spellRangeFactor } from "@/lib/srd/feat-combat";
import { holdsFeature } from "@/lib/srd/feature-names";
import { textKey } from "@/lib/language/text-logic";
import type { Campaign } from "@/lib/db/campaigns";
import { spellDamageFor, spellFactsFor } from "@/lib/content";
import type { AttackProfile } from "@/lib/dm/attack-logic";
import { tilesBetween, wallBetween } from "@/lib/dm/attack-spatial";
import { factsAsCast } from "@/lib/dm/mt-srd-metamagic-logic";
import { spellWard } from "@/lib/dm/zone-rules";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { swallowCoverBetween } from "@/lib/dm/swallow";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { SpellFacts } from "@/lib/srd/spell-facts";
import type { ToolError } from "@/lib/dm/tool-errors";
import { getSheetById } from "@/lib/db/sheets";
import { featureSpellReachFeet } from "@/lib/dm/ar-wbf-bard-casting-logic";
import { castFromElsewhere } from "@/lib/dm/cast-origin";
import { splitDamageExpression } from "@/lib/dm/aoe-parts";
import type { DiceTarget } from "@/lib/srd/target-dice-logic";

const FEET_PER_TILE = 5;

// The farthest a spell reaches, in tiles, or null when range is not a
// distance the board can hold it to.
export function spellReachTiles(facts: SpellFacts | null): number | null {
  if (!facts) {
    return null;
  }
  if (facts.range.kind === "touch") {
    return 1;
  }
  if (facts.range.kind === "feet") {
    return Math.max(1, Math.floor(facts.range.feet / FEET_PER_TILE));
  }
  return null;
}

export function spellReachProblem(input: {
  encounterId: string;
  casterId: string;
  casterName: string;
  targetId: string;
  targetName: string;
  facts: SpellFacts | null;
  // Dispel Magic, aimed at what seals the creature in (swallow.ts swallowCover).
  dispels?: boolean;
}): ToolError | null {
  // Asked of every spell that names its target, heal and cast_buff among
  // them: a Cure Wounds by touch from outside reached a hero inside a purple
  // worm, and a cleric inside healed an ally outside with Healing Word.
  const inside = input.casterId === input.targetId ? null : swallowCoverBetween(input.casterId, input.targetId, input.dispels);
  if (inside) {
    return { error: `${inside} Nothing was spent.`, refused: "rules" };
  }
  const { facts } = input;
  if (!facts || input.casterId === input.targetId) {
    return null;
  }
  const own = reachFrom(input, facts, input.casterId);
  // A spell cast from another square when it does not reach from their own
  // (cast-origin.ts: a Scribes wizard's spellbook mind, a wildfire spirit).
  return own && castFromElsewhere({ encounterId: input.encounterId, casterId: input.casterId, facts, reachesFrom: (from) => reachFrom(input, facts, from.refId) === null }) ? null : own;
}

// The spell's range and clear path measured from `fromRef`'s token: the
// caster's own, or a square their spell is cast from.
function reachFrom(
  input: { encounterId: string; casterId: string; casterName: string; targetId: string; targetName: string },
  facts: SpellFacts,
  fromRef: string,
): ToolError | null {
  const apart = tilesBetween(input.encounterId, fromRef, input.targetId);
  if (apart === null) {
    return null;
  }
  // A feature's own reach for this caster and spell (a Spirits bard's
  // Guidance at 60 feet): asked here, so every tool that names a target
  // measures the same distance.
  const featureFeet = featureSpellReachFeet(getSheetById(input.casterId), facts);
  const reach =
    featureFeet !== null
      ? Math.floor(featureFeet / FEET_PER_TILE)
      : facts.range.kind === "self"
        ? facts.range.areaFeet
          ? Math.max(1, Math.floor(facts.range.areaFeet / FEET_PER_TILE))
          : null
        : spellReachTiles(facts);
  if (reach !== null && apart > reach) {
    return { error: facts.range.kind === "touch" && featureFeet === null
      ? `${facts.name} is a touch spell and ${input.targetName} is ${apart * FEET_PER_TILE} ft from ${input.casterName}. They must move next to them first. Nothing was spent.`
      : `${input.targetName} is ${apart * FEET_PER_TILE} ft from ${input.casterName}, beyond ${facts.name}'s reach of ${facts.range.kind === "feet" ? facts.range.feet : reach * FEET_PER_TILE} ft. They must move closer or pick another target. Nothing was spent.`, retry: true };
  }
  if (apart > 1 && wallBetween(input.encounterId, fromRef, input.targetId)) {
    return { error: `${input.targetName} is behind total cover from ${input.casterName}: a spell needs a clear path to its target. They must move to a clear line first or pick another target. Nothing was spent.`, retry: true };
  }
  return null;
}

// One answer for a spell cast on several creatures (cast_buff: Bless, Aid,
// Fly from a higher slot). Asked one creature at a time, the refusal named
// the first one out of reach and nobody else (arc run F160: Bless on three,
// "Grusha is 35 ft from Tobin"; the GM walked Tobin 15 feet, which brought
// Grusha in and left the other two out, and stopped there). It says who is in
// reach, who is not and by how much, and the square within a turn's walk that
// reaches the most of them.
const WALK_TILES = 6;

export function spellReachProblemAll(input: {
  encounterId: string;
  casterId: string;
  casterName: string;
  facts: SpellFacts | null;
  targets: ReadonlyArray<{ id: string; name: string }>;
}): ToolError | null {
  const asked = input.targets.map((target) => ({
    target,
    problem: spellReachProblem({ encounterId: input.encounterId, casterId: input.casterId, casterName: input.casterName, targetId: target.id, targetName: target.name, facts: input.facts }),
  }));
  const out = asked.filter((entry) => entry.problem);
  if (!out.length) {
    return null;
  }
  const others = input.targets.filter((target) => target.id !== input.casterId);
  const reach = input.facts ? (featureReachTiles(input.casterId, input.facts) ?? spellReachTiles(input.facts)) : null;
  if (others.length < 2 || reach === null || !input.facts) {
    return out[0].problem;
  }
  const feet = (id: string) => {
    const apart = tilesBetween(input.encounterId, input.casterId, id);
    return apart === null ? "" : ` (${apart * FEET_PER_TILE} ft)`;
  };
  const inReach = asked.filter((entry) => !entry.problem && entry.target.id !== input.casterId).map((entry) => `${entry.target.name}${feet(entry.target.id)}`);
  const outOfReach = out.map((entry) => `${entry.target.name}${feet(entry.target.id)}`);
  const best = bestCastSquare(input.encounterId, input.casterId, others, reach);
  const better =
    best && best.reached.length > inReach.length
      ? ` From (${best.x},${best.y}), ${best.walk * FEET_PER_TILE} ft from where ${input.casterName} stands, ${best.reached.length === others.length ? "all of them" : best.reached.join(" and ")} would be within it.`
      : "";
  return {
    error: `${input.facts.name} reaches ${reach * FEET_PER_TILE} ft from ${input.casterName}. In reach: ${inReach.length ? inReach.join(", ") : "nobody named"}. Out of reach: ${outOfReach.join(", ")}.${better} Ask the player whether ${input.casterName} moves first or casts it on those in reach, and name only the creatures it is cast on. Nothing was spent.`,
    retry: true,
  };
}

// A feature's own reach for this caster and spell, in tiles, or null.
function featureReachTiles(casterId: string, facts: SpellFacts): number | null {
  const featureFeet = featureSpellReachFeet(getSheetById(casterId), facts);
  return featureFeet === null ? null : Math.floor(featureFeet / FEET_PER_TILE);
}

// The open square within a turn's walk of the caster from which the most of
// these creatures are within `reach` tiles; the nearest such square. By
// distance alone: a wall in the way is said when the cast is tried there.
function bestCastSquare(encounterId: string, casterId: string, targets: ReadonlyArray<{ id: string; name: string }>, reach: number): { x: number; y: number; walk: number; reached: string[] } | null {
  const map = getBattleMapForEncounter(encounterId);
  const caster = map ? getTokenByRef(map.id, casterId) : null;
  if (!map || !caster) {
    return null;
  }
  const placed = targets.flatMap((target) => {
    const token = getTokenByRef(map.id, target.id);
    return token ? [{ name: target.name, x: token.x, y: token.y }] : [];
  });
  const taken = new Set(listStandings(map.id).filter((token) => token.id !== caster.id).map((token) => `${token.x},${token.y}`));
  let best: { x: number; y: number; walk: number; reached: string[] } | null = null;
  for (let y = Math.max(0, caster.y - WALK_TILES); y <= Math.min(map.height - 1, caster.y + WALK_TILES); y += 1) {
    for (let x = Math.max(0, caster.x - WALK_TILES); x <= Math.min(map.width - 1, caster.x + WALK_TILES); x += 1) {
      if (taken.has(`${x},${y}`) || map.terrain[tileIndex(map.width, x, y)] === TERRAIN.wall) {
        continue;
      }
      const reached = placed.filter((token) => chebyshev(x, y, token.x, token.y) <= reach).map((token) => token.name);
      const walk = chebyshev(caster.x, caster.y, x, y);
      if (!best || reached.length > best.reached.length || (reached.length === best.reached.length && walk < best.walk)) {
        best = { x, y, walk, reached };
      }
    }
  }
  return best && best.walk > 0 ? best : null;
}

// A ward around the target that the spell, once cast, does nothing through
// (a Globe of Invulnerability, an Antimagic Field: src/lib/dm/zone-rules.ts):
// the note for the result, or null. Asked before the cast, said after it.
export function spellWardOn(input: { encounterId: string; casterId: string; targetId: string; targetName: string; facts: SpellFacts | null }): string | null {
  return input.facts ? spellWard(input.encounterId, input.casterId, input.targetId, input.targetName, input.facts.name, input.facts.level) : null;
}

// A spell cast, and spent, to no effect: the reason, and the narration the
// DM is held to.
export function castToNoEffect(reason: string) {
  return { noEffect: reason, note: `${reason} Narrate exactly this.` };
}

// An attack-roll spell's profile held to the spell: its own range in feet
// (Fire Bolt 120, Chill Touch 120, Guiding Bolt 120, Ray of Frost 60) and no
// long range beyond it, since a spell has none (SRD 5.1, Range). A touch
// spell keeps ODM's reach (attack-logic.ts spellAttackProfile). Cast from a
// higher slot, the dice are the slot's.
export function spellAttackReach(
  campaign: Campaign,
  sheet: Pick<CharacterSheet, "level"> & Partial<Pick<CharacterSheet, "feats" | "features" | "conditions">>,
  spell: string,
  profile: AttackProfile,
  slotLevel: number | null,
  // Who it is aimed at, for a spell whose dice follow its target.
  creature?: DiceTarget,
): AttackProfile {
  const authors = spellAuthorsFor(campaign);
  // Distant Spell paid for this cast doubles the range, and gives a touch
  // spell 30 feet (mt-srd-metamagic.ts).
  const printed = spellFactsFor(spell, authors);
  const facts = factsAsCast(sheet.conditions ? { conditions: sheet.conditions } : null, printed);
  // Spell Sniper doubles an attack-roll spell's range (feat-combat.ts).
  const factor = spellRangeFactor(sheet);
  // SRD 5.1, Eldritch Spear (a warlock invocation): "When you cast eldritch
  // blast, its range is 300 feet."
  const spear = holdsFeature(sheet, "Invocation: Eldritch Spear") && textKey(facts?.runsAs ?? facts?.name ?? spell) === textKey("Eldritch Blast");
  const feet = spear ? 300 : facts?.range.kind === "feet" ? facts.range.feet : null;
  const rangeTiles = feet !== null ? Math.max(1, Math.floor((feet * factor) / FEET_PER_TILE)) : profile.rangeTiles * factor;
  let damageExpression = profile.damageExpression;
  if (facts && slotLevel && slotLevel > facts.level) {
    // The spell's own type alone: dice the target adds under another type ride
    // the profile apart (pc-attack-profile.ts).
    const diceAt = (level: number) => {
      const rolled = spellDamageFor({ spell, userIds: authors, casterLevel: sheet.level, slotLevel: level, target: creature });
      return splitDamageExpression(rolled?.dice ?? "", rolled?.secondType)?.[0] ?? rolled?.dice;
    };
    const base = diceAt(facts.level);
    const upcast = diceAt(slotLevel);
    if (base && upcast && damageExpression.startsWith(base)) {
      damageExpression = `${upcast}${damageExpression.slice(base.length)}`;
    }
  }
  // A touch made at 30 feet is the melee spell attack it was, with a longer
  // reach: its text still says "make a melee spell attack", so a foe beside
  // the caster takes nothing from it.
  const reachTiles = printed?.range.kind === "touch" && facts?.range.kind === "feet" && !profile.ranged ? Math.floor(facts.range.feet / FEET_PER_TILE) : profile.reachTiles;
  return { ...profile, reachTiles, rangeTiles, longRangeTiles: rangeTiles, damageExpression };
}
