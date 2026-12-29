// What a spell area does to a creature (SRD 5.1), at the three moments the
// spells name: entering it for the first time on a turn (or every 5 feet
// moved in it, Spike Growth), starting a turn in it, and ending one there.
// The row (src/lib/battlemap/zones-spells.ts) says which moments, who, the
// save, the damage and what a failure lays down; the caster's DC and slot
// level ride the stored zone.
//
//   zonesAfterMove: the move route, move_token, an enemy's approach and a
//     companion's walk call it with the squares walked.
//   zoneTurnStart:  the pointer's turn starts (condition-tick.ts), after the
//     areas that ran out are cleared and the drifting clouds have moved.
//   zoneTurnEnd:    a turn ends (turn-end.ts).
//
// A character's save is a roll card and its damage goes through the damage
// path (resistances, concentration, death); an enemy's save is a DM-only
// roll row and its damage lands through spell-aura.ts hurtEnemy. Returns
// the lines for the table.

import { chainedInPlace } from "@/lib/dm/zone-rules";
import { mountMoved, wentWithMount } from "@/lib/dm/mount-moved";
import { pushedFromSaddle } from "@/lib/dm/pc-rider-push";
import { getMounts } from "@/lib/db/mounts";
import { forcedEnemyMove } from "@/lib/dm/enemy-rider-falls";
import { maskKeepsOut } from "@/lib/dm/genre-cc-a-drones";
import { bindsWorthResisting } from "@/lib/dm/legendary-logic";
import { getCampaignById, type Campaign } from "@/lib/db/campaigns";
import { pushedOnto } from "@/lib/battlemap/drop-logic";
import { pushedIntoPit } from "@/lib/dm/drops";
import { partsAfterMove } from "@/lib/dm/moving-parts";
import { landPush } from "@/lib/dm/push-landing";
import { closeStandInTurn, openStandInTurn, type DmTurn } from "@/lib/db/dm-turns";
import { getBattleMap, getBattleMapForEncounter, getTokenByRef, listHiddenRefIds, listStandings, listTokens, moveToken, petTokensOf, type BattleMap } from "@/lib/db/battle-maps";
import type { RollAttacker } from "@/lib/db/rolls";
import { wordedCard } from "@/lib/dm/roll-card";
import { spellBombardment } from "@/lib/dm/ar-ws-bombardment";
import { castParts, foeTarget, saveSaid, sheetTarget, zoneUsed } from "@/lib/roll-parts";
import { getActiveBoard, getActiveEncounter, getEnemy, patchEnemyConditions, setEnemyConcentration, turnKey, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { getSheetById } from "@/lib/db/sheets";
import { patchSheetAudited } from "@/lib/dm/audited-patch";
import { spellSaveDcFor } from "@/lib/srd";
import { conditionUntargetable } from "@/lib/srd/condition-effect-queries";
import { addDice } from "@/lib/srd/spell-scaling";
import { chebyshev, type BattleToken, type XY } from "@/lib/battlemap/types";
import { hostileTo, layZone, type SpellZone } from "@/lib/battlemap/zones";
import { zoneRowFor, type ZoneMoment, type ZoneRow, type ZoneTrigger } from "@/lib/battlemap/zones-spells";
import { holdGasesBack } from "@/lib/battlemap/zones-walls";
import { isQuake, quakeFissures, quakeShake } from "@/lib/dm/zone-quake";
import { rollCharacterSave, rollEnemySave } from "@/lib/dm/forced-save";
import { hostileTo as foes } from "@/lib/dm/combatant";
import { HEIGHTENED_LINE } from "@/lib/dm/mt-srd-metamagic-logic";
import { hurtEnemy } from "@/lib/dm/spell-aura";
import { bramblesAfterMove } from "@/lib/dm/mt-fb-arrow-riders";
import { runningSpellKill } from "@/lib/dm/ar-ws-harvest";
import { applyPcDamage } from "@/lib/dm/pc-damage";
import { classLevelOf, saveDamageTaken } from "@/lib/srd/trait-rules";
import { handleSetCondition } from "@/lib/dm/set-condition";
import { breakConcentration, clearSpellConditionsByName } from "@/lib/dm/concentration";
import { laySpellConditionsOnEnemy } from "@/lib/dm/spell-effects";
import { instancesOf, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import { petrifiedImmunities } from "@/lib/dm/damage-logic";
import { pcImmunities } from "@/lib/dm/pc-defenses";
import { liveZones, publishZones, saveZones } from "@/lib/dm/zone-store";
import type { CharacterSheet, SheetPet } from "@/lib/schemas/sheet";
import { saveAgainst } from "@/lib/dm/roll-about";
import { withActor } from "@/lib/dm/acting-party";
import { tokenFootprint } from "@/lib/dm/board-reach";
import { footprintIndexes, spaceRefusal } from "@/lib/battlemap/footprint";
import { occupiedTiles } from "@/lib/battlemap/view";

// Whether a creature standing at `at` is in an area: any square of its space
// inside it. A Large ogre with three of its four squares in a Moonbeam was
// read by its top-left square alone and walked out untouched; the blast
// catch (aoe-shape.ts standingIn) already reads every square of its size.
function spaceIn(width: number, mover: { kind: string; refId: string }, at: XY, cells: readonly number[] | undefined): boolean {
  return Boolean(cells?.length) && footprintIndexes(width, at, tokenFootprint({ kind: mover.kind as BattleToken["kind"], refId: mover.refId })).some((cell) => cells!.includes(cell));
}
import { textKey } from "@/lib/language/text-logic";
import { enterSetTrap, isSetTrap } from "@/lib/dm/set-traps";
import { strikePetsInZone } from "@/lib/dm/pet-zones";
import { petRef } from "@/lib/battlemap/pet-ref";
import { isConditionNamed } from "@/lib/srd/feature-names";

// A turn for a character's saves and damage, closed once used, as an
// opportunity attack's is (src/lib/dm/opportunity-strike.ts).
function withZoneTurn<T>(campaignId: string, run: (turn: DmTurn) => T): T {
  const turn = openStandInTurn(campaignId);
  try {
    return run(turn);
  } finally {
    closeStandInTurn(turn);
  }
}

type Victim = { kind: "pc" | "enemy"; id: string };

function victimOf(token: BattleToken): Victim | null {
  return token.kind === "pc" || token.kind === "enemy" ? { kind: token.kind, id: token.refId } : null;
}

function dcOf(zone: SpellZone): number {
  if (zone.dc) {
    return zone.dc;
  }
  const caster = zone.casterKind === "pc" ? getSheetById(zone.casterId) : null;
  return (caster && spellSaveDcFor(caster, zone.spell)) ?? 13;
}

function diceOf(trigger: ZoneTrigger, row: ZoneRow, zone: SpellZone, times: number): string | null {
  if (!trigger.dice) {
    return null;
  }
  const above = Math.max(0, (zone.slotLevel ?? row.level) - row.level);
  // A die that grows with its caster's class level (Spreading Spores).
  const ladder = trigger.byLevel;
  const casterSheet = ladder && zone.casterKind === "pc" ? getSheetById(zone.casterId) : null;
  const level = casterSheet && ladder ? classLevelOf(casterSheet, ladder.class) : 0;
  const grown = ladder ? ladder.dice.filter(([from]) => level >= from).at(-1)?.[1] ?? trigger.dice : trigger.dice;
  const one = trigger.perSlot ? addDice(grown, trigger.perSlot, above) : grown;
  if (times <= 1) {
    return one;
  }
  const match = /^(\d+)d(\d+)$/.exec(one);
  return match ? `${Number(match[1]) * times}d${match[2]}` : Array.from({ length: times }, () => one).join("+");
}

const holds = (conditions: string[], name: string) => conditions.some((entry) => entry.toLowerCase() === name);

// Pushes a creature `feet` along the line away from the zone's caster,
// square by square, stopping at a wall, the edge or another creature.
// `enemy` is the enemy pushed, which is not always whose token moves: a
// ridden mount stands on its rider's token.
function pushAlong(map: BattleMap, zone: SpellZone, token: BattleToken, feet: number, enemy: EncounterEnemy | null = null, saddle: Campaign | null = null): XY | null {
  if (chainedInPlace(enemy?.id ?? token.refId)) {
    return null;
  }
  const toward = zone.toward ?? token;
  const distance = Math.max(1, chebyshev(zone.origin.x, zone.origin.y, toward.x, toward.y));
  const ux = Math.round((toward.x - zone.origin.x) / distance);
  const uy = Math.round((toward.y - zone.origin.y) / distance);
  // Every other token's whole space, and the pushed one's own: a rider the
  // area caught (an enemy, or a character sent with `saddle`) goes alone, one
  // square; anyone else, a ridden mount with its rider, as wide as it stands. By corners alone a pushed Large
  // creature, or anyone pushed past one, came to rest half inside another.
  const taken = occupiedTiles(map, listTokens(map.id), token, tokenFootprint);
  const wide = saddle || (enemy?.ridesEnemyId && token.refId === enemy.id) ? 1 : tokenFootprint(token);
  let at: XY = { x: token.x, y: token.y };
  const path: XY[] = [];
  for (let step = 0; step < Math.floor(feet / 5); step += 1) {
    const next = { x: at.x + ux, y: at.y + uy };
    const onto = pushedOnto(map.terrain, map.width, map.height, at, next, wide);
    if (spaceRefusal(map, taken, next, wide, true) || onto === "wall") {
      break;
    }
    at = next;
    path.push(at);
    // Pushed out over the drop or into a pit, it goes no farther: it falls
    // there, once the push is done (push-landing.ts).
    if (onto === "falls") {
      break;
    }
  }
  if (at.x === token.x && at.y === token.y) {
    return null;
  }
  const from = { x: token.x, y: token.y };
  const moved = pushedTo(map, token, at, enemy, saddle);
  const campaign = moved ? getCampaignById(map.campaignId) : null;
  if (campaign) {
    landPush(campaign, enemy?.id ?? token.refId, from, path);
  }
  return moved;
}

function pushedTo(map: BattleMap, token: BattleToken, at: XY, enemy: EncounterEnemy | null, saddle: Campaign | null): XY | null {
  // An enemy is moved as the pair it may be half of (enemy-rider-falls.ts): a
  // rider the area caught goes alone, out of the saddle, and a mount goes with
  // its rider on it.
  if (enemy) {
    return forcedEnemyMove({ id: map.campaignId }, map.id, enemy, at)?.at ?? null;
  }
  // A character the area caught in the saddle, the same (pc-rider-push.ts).
  if (saddle) {
    return pushedFromSaddle(saddle, map, token.refId, at)?.at ?? null;
  }
  moveToken(token.id, at.x, at.y, token.movedThisRound);
  return at;
}

// One creature suffers one area once: the save, the damage, what a failure
// lays down. `times` multiplies the dice (Spike Growth's squares).
function strike(
  campaign: Campaign,
  encounter: Encounter,
  map: BattleMap,
  zone: SpellZone,
  victim: Victim,
  moment: ZoneMoment,
  times = 1,
): string[] {
  const row = zoneRowFor(zone);
  const trigger = row?.trigger;
  if (!row || !trigger) {
    return [];
  }
  const dc = dcOf(zone);
  const why = moment === "enter" ? `entering ${zone.spell}` : moment === "each5" ? `moving through ${zone.spell}` : `${zone.spell}`;
  const dice = diceOf(trigger, row, zone, times);
  const lines: string[] = [];
  // The zone's damage card names its caster, unless the players cannot see
  // an enemy caster's token (src/lib/dm/aoe-damage.ts names it the same way).
  const by: RollAttacker =
    zone.casterKind === "pc"
      ? { kind: "sheet", id: zone.casterId, name: zone.casterName }
      : { kind: "enemy", id: zone.casterId, name: listHiddenRefIds(map.id).includes(zone.casterId) ? "Someone unseen" : zone.casterName };
  if (victim.kind === "enemy") {
    const enemy = getEnemy(victim.id);
    if (!enemy || enemy.status !== "alive") {
      return [];
    }
    // Already held by what the area lays and nothing more to roll: only a
    // concentration save is left to ask.
    const held = Boolean(trigger.condition && holds(enemy.conditions, trigger.condition) && !dice);
    if (held && !trigger.concentrationSave) {
      return [];
    }
    const immune = immuneSucceeds(trigger, [enemy.stats.immune ?? "", ...petrifiedImmunities(enemy.conditions)].join(", "));
    const heightened = trigger.save && !immune && !held ? takeHeightened(encounter, zone, victim) : false;
    const save = trigger.save && !immune && !held
      ? rollEnemySave(campaign.id, enemy, trigger.save, dc, { ...(heightened ? { disadvantage: true } : {}), magical: !row.mundane, resist: Boolean(trigger.condition) && bindsWorthResisting([trigger.condition ?? ""]), against: trigger.condition ?? [], record: { save: saveSaid("against", zoneUsed(zone, row)) } })
      : null;
    const failed = !held && (trigger.save ? !immune && !save?.success : true);
    if (trigger.save && !held) {
      lines.push(`${enemy.displayName} ${failed ? "fails" : "makes"} its ${trigger.save.toUpperCase()} save against ${zone.spell} (DC ${dc}).`);
    }
    let dealt = 0;
    if (dice && (failed || (trigger.half && !trigger.damageOnFail))) {
      const thrown = wordedCard(campaign, null, zone.casterKind === "pc" ? zone.casterId : null, "damage", castParts(zoneUsed(zone, row), foeTarget(enemy)), dice, by);
      // Spell Bombardment on a character's standing spell (src/lib/dm/ar-ws-bombardment.ts).
      const caster = zone.casterKind === "pc" ? getSheetById(zone.casterId) : null;
      const rolled = ((caster ? spellBombardment({ campaign, turn: null, sheet: caster, outcome: thrown, spell: zone.spell }) : null)?.outcome ?? thrown).total;
      dealt = failed ? rolled : Math.floor(rolled / 2);
      if (dealt > 0) {
        const before = enemy.currentHp;
        // The area's caster is whose damage it is (acting-party.ts).
        lines.push(withActor({ kind: zone.casterKind === "pc" ? "sheet" : "enemy", ref: zone.casterId }, () => hurtEnemy(campaign, encounter, enemy, dealt, trigger.type ?? "force", why, row.mundane)));
        dealt = Math.max(0, before - (getEnemy(enemy.id)?.currentHp ?? before));
        // A character's area killed it (Grim Harvest, ar-ws-harvest.ts).
        lines.push(...(zone.casterKind === "pc" && !row.mundane ? runningSpellKill(campaign, encounter, enemy, zone.casterId, { spell: zone.runsAs ?? zone.spell, slotLevel: zone.slotLevel }) : []));
      }
    }
    zone.dealt = (zone.dealt ?? 0) + dealt;
    lines.push(...afterStrike(row, trigger, zone, enemy));
    const standing = getEnemy(enemy.id);
    if (failed && standing?.status === "alive" && zoneStands(map, zone)) {
      lines.push(...afterFailOnEnemy(map, zone, trigger, standing));
    }
    // Sleet Storm's concentration save is its own, whatever the DEX save did.
    const holding = getEnemy(enemy.id);
    if (trigger.concentrationSave && holding?.status === "alive" && holding.concentration) {
      const kept = rollEnemySave(campaign.id, holding, "con", dc, { magical: true, record: { save: saveSaid("keep_in", zoneUsed(zone, row)), purpose: "concentration" } });
      if (!kept.success) {
        const spell = holding.concentration;
        setEnemyConcentration(holding.id, null);
        clearSpellConditionsByName(campaign, spell, undefined, holding.id);
        lines.push(`${holding.displayName} loses its concentration on ${spell}.`);
      }
    }
    return lines;
  }
  const sheet = getSheetById(victim.id);
  if (!sheet || sheet.deathSaves?.dead) {
    return [];
  }
  // Beaked Mask: a poison gas the plague doctor would breathe passes them by (genre-cc-a-drones.ts).
  if (maskKeepsOut(sheet, row.gas === true, trigger.type, trigger.condition, trigger.losesAction)) {
    return [`${sheet.name}'s beaked mask keeps out ${zone.spell}.`];
  }
  const held = Boolean(trigger.condition && holds(sheet.conditions, trigger.condition) && !dice);
  if (held && !trigger.concentrationSave) {
    return [];
  }
  // A character's own immunities as damage reads them, petrified's poison
  // included (pc-defenses.ts).
  const immune = immuneSucceeds(trigger, pcImmunities(sheet));
  return withZoneTurn(campaign.id, (turn) => {
    const heightened = trigger.save && !held && !immune ? takeHeightened(encounter, zone, victim) : false;
    const save = trigger.save && !held && !immune
      ? rollCharacterSave(campaign, turn, sheet, trigger.save, dc, saveSaid("against", zoneUsed(zone, row)), saveAgainst({ damageType: trigger.type, magical: !row.mundane }), null, heightened ? { advantage: "disadvantage", reason: HEIGHTENED_LINE } : null)
      : null;
    const failed = !held && (trigger.save ? !immune && !save?.success : true);
    if (trigger.save && !held) {
      lines.push(`${sheet.name} ${failed ? "fails" : "makes"} the ${trigger.save.toUpperCase()} save against ${zone.spell} (DC ${dc}).`);
    }
    if (dice && (failed || (trigger.half && !trigger.damageOnFail))) {
      const rolled = wordedCard(campaign, turn, sheet.id, "damage", castParts(zoneUsed(zone, row), sheetTarget(sheet)), dice, by).total;
      // The one save-for-half rule, Evasion included (src/lib/srd/trait-rules.ts).
      const taken = trigger.save
        ? saveDamageTaken({ total: rolled, saved: !failed, halfOnSave: Boolean(trigger.half && !trigger.damageOnFail), ability: trigger.save, sheet })
        : { damage: rolled, evasion: null };
      const amount = taken.damage;
      if (taken.evasion) {
        lines.push(`Evasion: ${sheet.name} takes ${taken.evasion}.`);
      }
      if (amount > 0) {
        const hurt = applyPcDamage(campaign, turn.id, getSheetById(sheet.id) ?? sheet, {
          amount,
          type: trigger.type,
          magical: !row.mundane,
          spell: !row.mundane,
          reason: why,
        });
        const taken = typeof hurt.damageApplied === "number" ? hurt.damageApplied : amount;
        zone.dealt = (zone.dealt ?? 0) + taken;
        lines.push(`${sheet.name} takes ${amount} ${trigger.type ?? ""} damage from ${why}.`.replace("  ", " "));
      }
    }
    lines.push(...afterStrike(row, trigger, zone, null));
    const standing = getSheetById(sheet.id);
    if (failed && standing && !standing.deathSaves?.dead && zoneStands(map, zone)) {
      lines.push(...afterFailOnCharacter(campaign, turn, map, zone, trigger, standing));
    }
    // Sleet Storm's concentration save is its own, whatever the DEX save did.
    const holding = getSheetById(sheet.id);
    if (trigger.concentrationSave && holding?.concentratingOn && !holding.deathSaves?.dead) {
      const kept = rollCharacterSave(campaign, turn, holding, "con", dc, saveSaid("keep_in", zoneUsed(zone, row)), undefined, null, null, false, { purpose: "concentration" });
      if (!kept.success) {
        const spell = breakConcentration(campaign, turn.id, holding.id, `lost in ${zone.spell}`);
        if (spell) {
          lines.push(`${holding.name} loses their concentration on ${spell}.`);
        }
      }
    }
    return lines;
  });
}

// Heightened Spell paid for the area before it had caught anybody: the first
// of its caster's foes to save against it takes it (mt-srd-metamagic.ts). A
// friend who walks in first does not: the caster gives it to "one target".
function takeHeightened(encounter: Encounter, zone: SpellZone, victim: Victim): boolean {
  const ref = (kind: "pc" | "enemy", id: string) => ({ kind: kind === "pc" ? ("sheet" as const) : ("enemy" as const), id });
  if (!zone.heightened || !foes(encounter, ref(zone.casterKind, zone.casterId), ref(victim.kind, victim.id))) {
    return false;
  }
  delete zone.heightened;
  return true;
}

// The pets of a character the area strikes, by name: the same moment, with
// the area's DC and dice, each making its own save (pet-zones.ts). A creature's area on the party's side
// ("hostile" only) spares them as it spares their owner.
function petsStruck(campaign: Campaign, encounter: Encounter, map: BattleMap, zone: SpellZone, ownerId: string, pets: readonly SheetPet[], moment: ZoneMoment, times = 1): string[] {
  const row = zoneRowFor(zone);
  const trigger = row?.trigger;
  if (!row || !trigger || (trigger.who === "hostile" && !hostileTo(zone, "pc"))) {
    return [];
  }
  const once = trigger.oncePerTurn ? turnKey(encounter) : null;
  const names = pets.map((pet) => pet.name).filter((name) => !once || zone.struck?.[`${ownerId}/${name}:turn`] !== once);
  if (!names.length) {
    return [];
  }
  if (once) {
    zone.struck = { ...(zone.struck ?? {}), ...Object.fromEntries(names.map((name) => [`${ownerId}/${name}:turn`, once])) };
  }
  const why = moment === "enter" ? `entering ${zone.spell}` : moment === "each5" ? `moving through ${zone.spell}` : `${zone.spell}`;
  const by: RollAttacker =
    zone.casterKind === "pc"
      ? { kind: "sheet", id: zone.casterId, name: zone.casterName }
      : { kind: "enemy", id: zone.casterId, name: listHiddenRefIds(map.id).includes(zone.casterId) ? "Someone unseen" : zone.casterName };
  return strikePetsInZone(campaign, ownerId, names, {
    zone,
    row,
    trigger,
    moment,
    dc: dcOf(zone),
    dice: diceOf(trigger, row, zone, times),
    by,
    why,
    immune: (immunities) => immuneSucceeds(trigger, immunities),
    stands: () => zoneStands(map, zone),
  });
}

// The pets standing in this square: a drake under its rider in its owner's,
// any other in its own (pet-token.ts).
function petsOnToken(map: BattleMap, ownerId: string, tokenRef: string): SheetPet[] {
  return (getSheetById(ownerId)?.pets ?? []).filter((pet) => pet.hp > 0 && !pet.pocketed && getTokenByRef(map.id, petRef(ownerId, pet.name))?.refId === tokenRef);
}

// A pet's own walk through the board's areas (pet-walk.ts): what it entered,
// and the feet it moved inside Spike Growth. One a web catches stops on the
// square it was caught on.
export function petZonesAfterMove(campaign: Campaign, encounterId: string, ownerId: string, petName: string, start: XY, walked: XY[]): string[] {
  const encounter = getActiveEncounter(campaign.id);
  const map = getBattleMapForEncounter(encounterId);
  const refId = petRef(ownerId, petName);
  if (!encounter || encounter.id !== encounterId || !map || !walked.length) {
    return [];
  }
  const zones = liveZones(map, encounter);
  const lines: string[] = [];
  const mover = { kind: "npc" as const, refId };
  const key = turnKey(encounter);
  let struck = false;
  let stopAt: XY | null = null;
  for (const zone of zones) {
    const trigger = zoneRowFor(zone)?.trigger;
    const pets = petsOnToken(map, ownerId, refId).filter((pet) => pet.name === petName);
    if (!trigger || isSetTrap(zone) || !pets.length) {
      continue;
    }
    const inside = walked.filter((step) => spaceIn(map.width, mover, step, zone.cells));
    if (!inside.length) {
      continue;
    }
    if (trigger.on.includes("each5")) {
      lines.push(...petsStruck(campaign, encounter, map, zone, ownerId, pets, "each5", inside.length));
      struck = true;
    }
    const path = [start, ...walked];
    const enteredAt = path.find((step, index) => index > 0 && spaceIn(map.width, mover, step, zone.cells) && !spaceIn(map.width, mover, path[index - 1], zone.cells));
    const mark = `${ownerId}/${petName}:enter`;
    if (trigger.on.includes("enter") && enteredAt && zone.struck?.[mark] !== key) {
      zone.struck = { ...(zone.struck ?? {}), [mark]: key };
      lines.push(...petsStruck(campaign, encounter, map, zone, ownerId, pets, "enter"));
      struck = true;
      const after = petsOnToken(map, ownerId, refId).find((pet) => pet.name === petName);
      if (after?.conditions?.some((entry) => isConditionNamed(entry, "restrained"))) {
        stopAt = stopAt ?? enteredAt;
      }
    }
  }
  const token = stopAt ? getTokenByRef(map.id, refId) : null;
  if (stopAt && token && (token.x !== stopAt.x || token.y !== stopAt.y)) {
    moveToken(token.id, stopAt.x, stopAt.y, token.movedThisRound);
    lines.push(`${petName} is held fast at (${stopAt.x},${stopAt.y}).`);
  }
  if (struck) {
    settle(campaign, map, zones);
  }
  return lines;
}

// What striking a creature does to the area and to the creature whatever
// the save: a sigil spent by its first (its budget used up, settle() clears
// it), a spirit seen as it comes in.
function afterStrike(row: ZoneRow, trigger: ZoneTrigger, zone: SpellZone, enemy: EncounterEnemy | null): string[] {
  if (trigger.firstOnly) {
    zone.dealt = Math.max(zone.dealt ?? 0, row.budget ?? 1);
  }
  const now = enemy && trigger.reveals ? getEnemy(enemy.id) : null;
  const shown = now ? now.conditions.filter((entry) => trigger.reveals!.some((name) => textKey(entry) === name)) : [];
  if (!now || !shown.length) {
    return [];
  }
  patchEnemyConditions(now.id, now.conditions.filter((entry) => !shown.includes(entry)), now.conditionMeta);
  return [`${now.displayName} is seen as it enters ${zone.spell}.`];
}

// "Creatures that ... are immune to poison automatically succeed on this
// saving throw" (Stinking Cloud): read against the creature's immunities as
// damage takes them, so a petrified creature, "immune to poison and
// disease" (SRD 5.1, Conditions, Petrified), is not touched either.
function immuneSucceeds(trigger: ZoneTrigger, immunities: string): boolean {
  return Boolean(trigger.immuneSucceeds) && new RegExp(`\\b${trigger.immuneSucceeds}\\b`, "i").test(immunities);
}

// What a failed save lays on an enemy: a condition (restrained is the
// spell's and ends with it; prone is the ground's and stays), a lost
// action, a push. (A concentration save is asked whatever the save did.)
function afterFailOnEnemy(map: BattleMap, zone: SpellZone, trigger: ZoneTrigger, enemy: EncounterEnemy): string[] {
  const lines: string[] = [];
  if (trigger.condition) {
    const meta = trigger.condition === "prone" ? {} : { spell: zone.spell, source: zone.casterId, ...(zone.slotLevel ? { slotLevel: zone.slotLevel } : {}) };
    if (laySpellConditionsOnEnemy(enemy.id, [trigger.condition], meta).length) {
      lines.push(`${enemy.displayName} is ${trigger.condition} by ${zone.spell}.`);
    }
  }
  if (trigger.losesAction && !holds(enemy.conditions, "retching")) {
    const meta: ConditionMetaMap = { ...(enemy.conditionMeta as ConditionMetaMap), retching: { spell: zone.spell, source: zone.casterId, untilTurnEndOf: enemy.id, turnBegun: true } };
    patchEnemyConditions(enemy.id, [...enemy.conditions, "retching"], meta);
    lines.push(`${enemy.displayName} spends its action this turn retching.`);
  }
  if (trigger.pushFeet) {
    // A ridden mount has no token of its own: the pair's is found for it.
    // Looked up by its own id, the mount an area pushed stood where it was.
    const token = getTokenByRef(map.id, enemy.id);
    const at = token ? pushAlong(map, zone, token, trigger.pushFeet, getEnemy(enemy.id) ?? enemy) : null;
    if (at) {
      lines.push(`${enemy.displayName} is pushed to (${at.x},${at.y}).`);
    }
  }
  return lines;
}

function afterFailOnCharacter(campaign: Campaign, turn: DmTurn, map: BattleMap, zone: SpellZone, trigger: ZoneTrigger, sheet: CharacterSheet): string[] {
  const lines: string[] = [];
  if (trigger.condition && !holds(sheet.conditions, trigger.condition)) {
    const spellEffect = trigger.condition === "prone" ? undefined : { spell: zone.spell, source: zone.casterId, ...(zone.slotLevel ? { slotLevel: zone.slotLevel } : {}) };
    const laid = handleSetCondition(campaign, turn.id, sheet, { condition: trigger.condition }, `${zone.spell}`, spellEffect ? { spellEffect } : undefined);
    if (!("error" in laid)) {
      lines.push(`${sheet.name} is ${trigger.condition} by ${zone.spell}.`);
    }
  }
  if (trigger.losesAction && !holds(sheet.conditions, "retching")) {
    // Audited: the turn that moved the pointer into it takes it back (#622).
    patchSheetAudited(
      campaign.id,
      sheet.id,
      {
        conditions: [...sheet.conditions, "retching"],
        conditionMeta: { ...(sheet.conditionMeta as ConditionMetaMap), retching: { spell: zone.spell, source: zone.casterId, untilTurnEndOf: sheet.id, turnBegun: true } },
      },
      { kind: "set_condition", reason: zone.spell, delta: { condition: "retching" } },
    );
    lines.push(`${sheet.name} spends their action this turn retching.`);
  }
  if (trigger.pushFeet) {
    // A character's mount with its rider on it stands on the rider's token
    // (getTokenByRef): a push that caught the mount moves the pair, and it is
    // the rider who saves to stay on. One that caught the rider takes them
    // alone out of the saddle (issue 1055, ruling 6), unless the mount it
    // caught a moment ago has already carried them.
    const token = getTokenByRef(map.id, sheet.id);
    const rides = Boolean(token && token.refId === sheet.id && getMounts(campaign.id)[sheet.id]);
    if (rides && wentWithMount(campaign.id, sheet.id)) {
      return lines;
    }
    const at = token ? pushAlong(map, zone, token, trigger.pushFeet, null, rides ? campaign : null) : null;
    if (at && rides) {
      lines.push(`${sheet.name} is pushed out of the saddle to (${at.x},${at.y}).`);
    } else if (at) {
      lines.push(`${sheet.name} is pushed to (${at.x},${at.y}).`);
      // Gust of Wind's push moves a rider's mount against its will: the save
      // to stay on is asked as the call finishes (mount-moved.ts).
      mountMoved(campaign.id, token?.kind === "pc" ? token.refId : sheet.id);
    }
  }
  return lines;
}

// The zone's creature filter: hostile-only areas spare the caster's side,
// and nobody suffers their own aura.
function touches(zone: SpellZone, trigger: ZoneTrigger, victim: Victim): boolean {
  // Not in the area at all, though its token keeps its square: hurled through
  // hell, banished, blinked away, or sealed in a sphere nothing passes.
  const caught = victim.kind === "enemy" ? getEnemy(victim.id) : getSheetById(victim.id);
  if (conditionUntargetable(caught?.conditions ?? [])) {
    return false;
  }
  if (victim.id === zone.casterId && (zoneRowFor(zone)?.shape === "aura" || trigger.others)) {
    return false;
  }
  if (trigger.types) {
    const type = victim.kind === "enemy" ? textKey(getEnemy(victim.id)?.stats.type ?? "") : "";
    if (!trigger.types.some((kind) => type.includes(kind))) {
      return false;
    }
  }
  return trigger.who !== "hostile" || hostileTo(zone, victim.kind);
}

// Whether the area is still on the board: its own damage may have broken
// the concentration holding it (the caster standing in her own Black
// Tentacles), and what ended with the spell is never laid again after it.
// Before, the tentacles' restraint was written on the caster after the
// spell's end had cleared it, and crushed her each turn from a spell that no
// longer existed (SRD 5.1, Concentration: "If you lose concentration, such
// a spell ends").
function zoneStands(map: BattleMap, zone: SpellZone): boolean {
  return (getBattleMap(map.id)?.spellZones ?? []).some((entry) => entry.id === zone.id);
}

// Writes the areas back after a pass: running totals, who was struck, and
// a Guardian of Faith that has spent itself gone. An area that ended during
// the pass stays ended.
function settle(campaign: Campaign, map: BattleMap, zones: SpellZone[]) {
  const kept = zones.filter((zone) => {
    const budget = zoneRowFor(zone)?.budget;
    return (!budget || (zone.dealt ?? 0) < budget) && zoneStands(map, zone);
  });
  saveZones(map.id, kept);
  publishZones(campaign.id);
}

// A creature walked `walked` from `start`: the areas it entered, and the
// feet it moved inside Spike Growth. A creature an area restrains stops on
// the square it was caught on. `careful` is a walk made at half speed, which
// enters caltrops and ball bearings with no save (zones-gear.ts).
export function zonesAfterMove(
  campaign: Campaign,
  encounterId: string,
  mover: { kind: string; refId: string },
  start: XY,
  walked: XY[],
  options: { careful?: boolean; forced?: boolean } = {},
): string[] {
  // What clings to the mover tears as it moves, area or none (Grasping
  // Arrow's brambles: mt-fb-arrow-riders.ts). Every walk and push comes here.
  const torn = mover.kind === "enemy" && walked.length ? bramblesAfterMove(campaign, encounterId, mover.refId) : [];
  // Pushed into a pit, it falls in; walking, it climbs down. Before the
  // areas: a pit trap that springs under it there has done its own fall.
  const pit = options.forced ? pushedIntoPit(campaign, mover.refId, start) : [];
  const areas = areasAfterMove(campaign, encounterId, mover, start, walked, options);
  // The board's moving parts it stepped on, as far as the areas let it walk.
  return [...torn, ...pit, ...areas, ...partsAfterMove(campaign, mover, start, walked, { forced: options.forced })];
}

function areasAfterMove(
  campaign: Campaign,
  encounterId: string,
  mover: { kind: string; refId: string },
  start: XY,
  walked: XY[],
  options: { careful?: boolean } = {},
): string[] {
  // On a scene only the traps lying on its squares: a spell's area runs on a
  // fight's turns.
  const encounter = getActiveBoard(campaign.id);
  const map = getBattleMapForEncounter(encounterId);
  const victim = mover.kind === "pc" || mover.kind === "enemy" ? { kind: mover.kind, id: mover.refId } as Victim : null;
  if (!encounter || encounter.id !== encounterId || !map || !victim || !walked.length) {
    return [];
  }
  const zones = liveZones(map, encounter);
  const armed = zones.filter((zone) => (encounter.kind !== "scene" || isSetTrap(zone)) && zoneRowFor(zone)?.trigger?.on.some((moment) => moment === "enter" || moment === "each5"));
  if (!armed.length) {
    return [];
  }
  const lines: string[] = [];
  const key = turnKey(encounter);
  let stopAt: XY | null = null;
  for (const zone of armed) {
    const trigger = zoneRowFor(zone)?.trigger as ZoneTrigger;
    // A trap set on a square springs by its own numbers (set-traps.ts).
    if (isSetTrap(zone)) {
      const sprung = withZoneTurn(campaign.id, (turn) => enterSetTrap(campaign, turn, encounter, map, zone, victim, start, walked));
      lines.push(...sprung.lines);
      stopAt = stopAt ?? sprung.stopAt;
      continue;
    }
    if (!touches(zone, trigger, victim)) {
      continue;
    }
    let wasIn = spaceIn(map.width, mover, start, zone.cells);
    let enteredAt: XY | null = null;
    let inside = 0;
    for (const step of walked) {
      const nowIn = spaceIn(map.width, mover, step, zone.cells);
      if (nowIn) {
        inside += 1;
      }
      if (nowIn && !wasIn && !enteredAt) {
        enteredAt = step;
      }
      wasIn = nowIn;
    }
    if (trigger.on.includes("each5") && inside > 0) {
      lines.push(...strike(campaign, encounter, map, zone, victim, "each5", inside));
      // A drake under its rider walked the same squares (pet-zones.ts).
      lines.push(...petsStruck(campaign, encounter, map, zone, victim.id, petsOnToken(map, victim.id, victim.id), "each5", inside));
    }
    const struckKey = `${victim.id}:enter`;
    // "A creature moving through the area at half speed doesn't need to make
    // the saving throw": nothing is rolled and nothing is spent, so the same
    // creature walking back in at full speed later this turn still saves.
    if (trigger.on.includes("enter") && enteredAt && options.careful && trigger.carefulSkips) {
      lines.push(`${victimName(victim)} moves carefully through ${zone.spell} at half speed and needs no save.`);
      continue;
    }
    // Burning oil: "A creature can take this damage only once per turn",
    // entering or ending its turn there alike.
    const spentThisTurn = Boolean(trigger.oncePerTurn && zone.struck?.[`${victim.id}:turn`] === key);
    if (trigger.on.includes("enter") && enteredAt && zone.struck?.[struckKey] !== key && !spentThisTurn) {
      zone.struck = { ...(zone.struck ?? {}), [struckKey]: key, ...(trigger.oncePerTurn ? { [`${victim.id}:turn`]: key } : {}) };
      // Caltrops: a failed save, seen as the condition it newly lays,
      // stops the move on the square entered (zones-gear.ts).
      const hadIt = Boolean(trigger.stopsOnFail && trigger.condition && victimHolds(victim, trigger.condition));
      lines.push(...strike(campaign, encounter, map, zone, victim, "enter"));
      lines.push(...petsStruck(campaign, encounter, map, zone, victim.id, petsOnToken(map, victim.id, victim.id), "enter"));
      if (trigger.condition === "restrained" && stillHeld(victim)) {
        stopAt = stopAt ?? enteredAt;
      }
      if (trigger.stopsOnFail && trigger.condition && !hadIt && victimHolds(victim, trigger.condition)) {
        stopAt = stopAt ?? enteredAt;
      }
    }
  }
  if (stopAt) {
    // The pair's token for a ridden mount, which has none of its own: a mount
    // the webs caught walked on to the square it was making for.
    const token = getTokenByRef(map.id, victim.id);
    if (token && (token.x !== stopAt.x || token.y !== stopAt.y)) {
      moveToken(token.id, stopAt.x, stopAt.y, token.movedThisRound);
      lines.push(`It is held fast at (${stopAt.x},${stopAt.y}).`);
    }
  }
  settle(campaign, map, zones);
  return lines;
}

// Whether this area's own casting restrains the creature (its instance of
// restrained names the spell and its caster).
function heldByZone(victim: Victim, zone: SpellZone): boolean {
  const holder = victim.kind === "enemy" ? getEnemy(victim.id) : getSheetById(victim.id);
  const held = holder?.conditions.find((entry) => entry.toLowerCase() === "restrained");
  const spells = [zone.spell, zone.heldBy ?? ""].map((name) => name.toLowerCase()).filter(Boolean);
  return Boolean(held && instancesOf((holder?.conditionMeta as ConditionMetaMap | undefined)?.[held]).some((entry) => entry.source === zone.casterId && spells.includes((entry.spell ?? "").toLowerCase())));
}

function victimName(victim: Victim): string {
  return (victim.kind === "enemy" ? getEnemy(victim.id)?.displayName : getSheetById(victim.id)?.name) ?? "The creature";
}

function victimHolds(victim: Victim, condition: string): boolean {
  const conditions = victim.kind === "enemy" ? getEnemy(victim.id)?.conditions : getSheetById(victim.id)?.conditions;
  return holds(conditions ?? [], condition);
}

function stillHeld(victim: Victim): boolean {
  const conditions = victim.kind === "enemy" ? getEnemy(victim.id)?.conditions : getSheetById(victim.id)?.conditions;
  return holds(conditions ?? [], "restrained");
}

// The areas at a turn's start: the ones that ran out are gone, a drifting
// cloud moves away from its caster when the caster's turn starts, and each
// creature whose turn starts inside an area suffers it.
export function zoneTurnStart(campaign: Campaign, encounter: Encounter, combatantIds: string[]): string[] {
  const map = getBattleMapForEncounter(encounter.id);
  if (!map?.spellZones.length || !combatantIds.length) {
    return [];
  }
  const zones = liveZones(map, encounter);
  const tokens = listStandings(map.id);
  const lines: string[] = [];
  for (const zone of zones) {
    const row = zoneRowFor(zone);
    const caster = tokens.find((token) => token.refId === zone.casterId);
    if (!row?.drifts || !caster || !combatantIds.includes(zone.casterId)) {
      continue;
    }
    const steps = Math.floor(row.drifts / 5);
    const dx = Math.sign(zone.origin.x - caster.x) || (zone.origin.y === caster.y ? 1 : 0);
    const dy = Math.sign(zone.origin.y - caster.y);
    const origin = {
      x: Math.max(0, Math.min(map.width - 1, zone.origin.x + dx * steps)),
      y: Math.max(0, Math.min(map.height - 1, zone.origin.y + dy * steps)),
    };
    zone.origin = origin;
    // A Wind Wall in its path holds it back (zones-walls.ts).
    zone.cells = holdGasesBack([...zones.filter((other) => other !== zone), { ...zone, cells: layZone(row, { origin, slotLevel: zone.slotLevel }, map).cells }], map.width).at(-1)?.cells ?? [];
    lines.push(`${zone.spell} drifts 10 feet away from ${zone.casterName} to (${origin.x},${origin.y}).`);
  }
  // The turns now starting, for the areas that strike as a turn ends: an
  // enemy's turn ends when the table has played it, which the pointer only
  // knows afterwards (src/lib/dm/turn-end.ts), so its end strikes once for
  // each turn it began.
  const key = turnKey(encounter);
  for (const zone of zones) {
    if (zoneRowFor(zone)?.trigger?.on.includes("end") || isQuake(zone)) {
      zone.struck = { ...(zone.struck ?? {}), ...Object.fromEntries(combatantIds.map((id) => [`${id}:begun`, key])) };
    }
  }
  // Earthquake's fissures open as its caster's next turn starts (zone-quake.ts).
  for (const zone of zones) {
    if (isQuake(zone) && combatantIds.includes(zone.casterId) && !zone.struck?.["quake:fissures"] && encounter.round > zone.castRound) {
      zone.struck = { ...(zone.struck ?? {}), "quake:fissures": key };
      lines.push(...quakeFissures(campaign, encounter, map, zone, dcOf(zone)));
    }
  }
  lines.push(...momentFor(campaign, encounter, map, zones, tokens, combatantIds, "start"));
  settle(campaign, map, zones);
  return lines;
}

// Each creature whose turn is ending inside an area that strikes then (and
// within 10 feet of a Wall of Fire's burning side).
export function zoneTurnEnd(campaign: Campaign, encounterId: string, combatantIds: string[]): string[] {
  const encounter = getActiveEncounter(campaign.id);
  const map = getBattleMapForEncounter(encounterId);
  if (!encounter || encounter.id !== encounterId || !map?.spellZones.length || !combatantIds.length) {
    return [];
  }
  const zones = liveZones(map, encounter);
  const lines = momentFor(campaign, encounter, map, zones, listStandings(map.id), combatantIds, "end");
  // Earthquake shakes the ground again as its caster's turn ends
  // (zone-quake.ts): once a turn, an enemy caster's once for each turn begun.
  let shook = false;
  for (const zone of zones.filter((entry) => isQuake(entry) && combatantIds.includes(entry.casterId))) {
    const turn = zone.casterKind === "enemy" ? zone.struck?.[`${zone.casterId}:begun`] : turnKey(encounter);
    if (!turn || zone.struck?.[`${zone.casterId}:quake`] === turn) {
      continue;
    }
    zone.struck = { ...(zone.struck ?? {}), [`${zone.casterId}:quake`]: turn };
    shook = true;
    lines.push(`The ground heaves under ${zone.spell}.`, ...quakeShake(campaign, map, zone, dcOf(zone)));
  }
  if (lines.length || shook) {
    settle(campaign, map, zones);
  }
  return lines;
}

function momentFor(
  campaign: Campaign,
  encounter: Encounter,
  map: BattleMap,
  zones: SpellZone[],
  tokens: BattleToken[],
  combatantIds: string[],
  moment: "start" | "end",
): string[] {
  const lines: string[] = [];
  for (const id of combatantIds) {
    // A ridden mount stands on its rider's token and suffers the area in its
    // own name, on its own turn (listStandings). Looked up among the pieces
    // on the board it had none, and its turn began and ended inside an area
    // untouched.
    const token = tokens.find((entry) => entry.refId === id);
    const victim = token ? victimOf(token) : null;
    if (!token || !victim) {
      continue;
    }
    for (const zone of zones) {
      const trigger = zoneRowFor(zone)?.trigger;
      if (!trigger?.on.includes(moment)) {
        continue;
      }
      const inArea = spaceIn(map.width, token, token, zone.cells) || (moment === "end" && spaceIn(map.width, token, token, zone.hot));
      const owner = (): string[] => {
        if (!touches(zone, trigger, victim)) {
          return [];
        }
        if (inArea && moment === "end" && victim.kind === "enemy") {
          const begun = zone.struck?.[`${id}:begun`];
          if (!begun || zone.struck?.[`${id}:end`] === begun) {
            return [];
          }
          zone.struck = { ...(zone.struck ?? {}), [`${id}:end`]: begun };
        }
        // Black Tentacles' hold crushes what THIS casting already restrains
        // at the start of its turn on its own (src/lib/dm/spell-aura.ts,
        // either kind of creature); it saves no more. Another restraint is no
        // hold of this area's.
        if (!inArea || (trigger.condition === "restrained" && trigger.dice && heldByZone(victim, zone))) {
          return [];
        }
        if (trigger.once) {
          if (zone.struck?.[`${id}:once`]) {
            return [];
          }
          zone.struck = { ...(zone.struck ?? {}), [`${id}:once`]: turnKey(encounter) };
        }
        if (trigger.oncePerTurn) {
          if (zone.struck?.[`${id}:turn`] === turnKey(encounter)) {
            return [];
          }
          zone.struck = { ...(zone.struck ?? {}), [`${id}:turn`]: turnKey(encounter) };
        }
        // The turn's start is this turn's event: an explicit call for the
        // same area in this turn finds it spent (src/lib/dm/area-casting.ts).
        if (moment === "start") {
          zone.struck = { ...(zone.struck ?? {}), [`${id}:start`]: turnKey(encounter) };
        }
        return strike(campaign, encounter, map, zone, victim, moment);
      };
      lines.push(...owner());
      // The character's pets start and end their turns with theirs, each in
      // the square it stands on, whatever the area did to their owner
      // (pet-zones.ts).
      if (victim.kind === "pc") {
        const standing = [{ token, pets: inArea ? petsOnToken(map, id, id) : [] }, ...petTokensOf(map.id, id).map((own) => ({ token: own, pets: petsOnToken(map, id, own.refId) }))];
        for (const { token: at, pets } of standing) {
          if (spaceIn(map.width, at, at, zone.cells) || (moment === "end" && spaceIn(map.width, at, at, zone.hot))) {
            lines.push(...petsStruck(campaign, encounter, map, zone, id, pets, moment));
          }
        }
      }
    }
  }
  return lines;
}
