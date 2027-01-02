// aoe_damage: one save-or-damage effect on many creatures (a player's area
// spell planned by aoe-spell.ts, an enemy's breath or spell by enemy-casting.ts,
// a trap). Split out of encounter-tools-extra.ts; never imports encounter-tools.

import { storySpellHint } from "@/lib/dm/story-saves";
import { petNamedOn, petOfRef } from "@/lib/dm/pet-on-board";
import { petCreatureType } from "@/lib/dm/pet-build";
import { tilesApart } from "@/lib/dm/board-reach";
import { outsiderRefusal, takenOutLine } from "@/lib/dm/cast-foes";
import { hostileTo } from "@/lib/dm/combatant";
import { noFightRefusal } from "@/lib/dm/cast-foes-scene";
import { sheetIntelligence, sparedByIntelligence } from "@/lib/dm/spell-spares-logic";
import { proofUnresisted } from "@/lib/dm/genre-gh-proof";
import { echoAreaSave } from "@/lib/dm/mt-fb-echo";
import { beguilingBroken } from "@/lib/dm/mt-fb-arrow-riders";
import { duelBroken } from "@/lib/dm/compelled-duel";
import { magicImmunityNote } from "@/lib/dm/monster-traits";
import { abilityAreaShape, areaProblem, spellAreaShape, type AreaShape } from "@/lib/dm/aoe-shape";
import { aimAtHero, aimsAtNamed } from "@/lib/dm/enemy-found";
import { spellFactsFor } from "@/lib/content";
import { bindsWorthResisting } from "@/lib/dm/legendary-logic";
import { elementalAdeptApplies, flamesOfPhlegethosApplies, floorDamageDice, rerollOnesDice } from "@/lib/srd/feat-combat";
import { z } from "zod";
import { immuneToCondition } from "@/lib/dm/damage-logic";
import { allyCreatureConditionAura } from "@/lib/dm/aura";
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter, getEnemy, listEnemies, type EncounterEnemy } from "@/lib/db/encounters";
import type { RollAttacker } from "@/lib/db/rolls";
import { recordRoll } from "@/lib/dm/roll-record";
import { sourceDamageThrown } from "@/lib/dm/roll-card";
import { harmSource } from "@/lib/roll-sources";
import { getBattleMapForEncounter, getTokenByRef, listHiddenRefIds } from "@/lib/db/battle-maps";
import { actionUsed, areaParts, damageNote, effectUsed, foeTarget, keptTarget, type NamedTarget, saveSaid, sheetTarget, spellUsed, thrownSaid } from "@/lib/roll-parts";
import type { DmTurn } from "@/lib/db/dm-turns";
import { rollExpression } from "@/lib/dice";
import { spendWrath, wrathApplies, WRATH_NOTE } from "@/lib/dm/destructive-wrath";
import { expressionMaximum } from "@/lib/dm/destructive-wrath-logic";
import type { SaveAbility } from "@/lib/bestiary/statblock";
import { trackEnemyConcentration } from "@/lib/dm/cast-tools";
import { prepareEnemyUse, type EnemyUse } from "@/lib/dm/enemy-casting";
import { layEnemyCondition, layFailedSaveExtras } from "@/lib/dm/cast-at-player";
import { layEnemyConditionInstance } from "@/lib/dm/enemy-condition-lay";
import { layEnemyUseOnEnemy } from "@/lib/dm/enemy-use-on-enemy";
import { enemySpellPool } from "@/lib/dm/enemy-spell-pool";
import { wakesOnDamage } from "@/lib/dm/condition-logic";
import { canonicalCondition, castBarred } from "@/lib/dm/mutations";
import { conditionNameRefusal } from "@/lib/dm/set-condition";
import { charmedBy } from "@/lib/dm/enemy-profile";
import { planAoeSpell, type AoeSpellPlan } from "@/lib/dm/aoe-spell";
import { cardAimOf } from "@/lib/dm/card-aim";
import { boardCatch, freeRepeatOf, layNamedArea, markRepeatStruck, repeatStrikesProblem } from "@/lib/dm/area-casting";
import { aoePool } from "@/lib/dm/spell-pool";
import { commanderOf } from "@/lib/dm/companion-command";
import { spellConditionMeta } from "@/lib/dm/spell-effects";
import { afterEnemySave, concentrationShaken, layAreaConditions, spellAutoSave, spellSaveOptions } from "@/lib/dm/spell-riders";
import { applyEnemyDamage, publishEncounter, resolveEnemyRef } from "@/lib/dm/enemy-damage";
import { getSheetById } from "@/lib/db/sheets";
import { HEIGHTENED_LINE, empoweredLine, empoweredRoll, extendedMeta, factsAsCast, heightenedOne, heightenedSave, metamagicPaid } from "@/lib/dm/mt-srd-metamagic";
import { rollEnemySave, settleFailedSave } from "@/lib/dm/forced-save";
import { aoeOnCharacters } from "@/lib/dm/aoe-characters";
import { normalizeAbility } from "@/lib/dm/arg-coerce";
import { resolveSheetRef } from "@/lib/dm/rolls";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { curseBurn } from "@/lib/dm/spell-retort";
import { holdEnemyAreaConcentration, placementReachProblem, placeSpellZone } from "@/lib/dm/zone-cast";
import { commitZoneMove, planZoneMove } from "@/lib/dm/zone-move";
import { zoneArgsSchema, zonePlacement } from "@/lib/dm/zone-args";
import { coverFor, coverFromPoint } from "@/lib/dm/attack-spatial";
import { zoneRowFor } from "@/lib/battlemap/zones-spells";
import { spellEngineName, spellMechanicsFor } from "@/lib/content";
import { sheetCreatureType } from "@/lib/dm/summon-rules";
import { textKey } from "@/lib/language/text-logic";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { spellReachProblem, spellWardOn } from "@/lib/dm/cast-reach";
import { areaEffectProblem, partsTaken, partsTotal, splitDamageExpression, type DamagePart } from "@/lib/dm/aoe-parts";
import { endingOf, landTypedParts } from "@/lib/dm/enemy-blow";
import { moraleAfterBlow } from "@/lib/dm/morale";
import { castingHold, outOfReach } from "@/lib/dm/spell-planes";
import { castPrismaticSpray, isPrismaticSpray } from "@/lib/dm/prismatic";
import { badArguments, unknownRef, type ToolResult } from "@/lib/dm/tool-errors";
import { swallowCover } from "@/lib/dm/swallow";
import { markSpellDamage } from "@/lib/dm/spell-damage-mark";
import { spellKill } from "@/lib/dm/ar-ws-harvest";
import { fallLines } from "@/lib/dm/foe-falls";
import { spellBombardment } from "@/lib/dm/ar-ws-bombardment";
import { captureAreaFx, publishResolvedAreaFx } from "@/lib/dm/resolved-area-fx";
import { tracksPlayed } from "@/lib/dm/level-up-tracks";

export { aoeDamageTool } from "@/lib/dm/aoe-damage-tool";
const aoeArgsSchema = z.object({
  // Optional for a player's spell that deals none (Entangle); a spell the
  // server knows rolls its own dice whatever is sent.
  damage: z.union([z.string().max(30), z.number().int().min(0).max(300)]).optional(),
  type: z.string().optional(),
  // Optional when a player's spell (casterCharacterId + spell) or an enemy's block
  // sets them; an effect that names neither must send both (refused below).
  saveAbility: z.preprocess(normalizeAbility, z.enum(["str", "dex", "con", "int", "wis", "cha"])).optional(),
  dc: z.coerce.number().int().min(1).max(30).optional(),
  halfOnSave: z.boolean().optional(),
  // What a failed save lays, for an effect with no rules of its own (a
  // class feature's spend, a trap): a spell or an enemy's block lays its own.
  condition: z.string().max(40).optional(),
  rounds: z.coerce.number().int().min(1).max(100).optional(),
  enemyIds: z.array(z.string()).optional(),
  characterIds: z.array(z.string()).optional(),
  targets: z.string().max(400).optional(),
  casterCharacterId: z.string().optional(),
  casterEnemyId: z.string().optional(),
  enemyAbility: z.string().max(80).optional(),
  spell: z.string().max(80).optional(),
  level: z.coerce.number().int().min(1).max(9).optional(),
  // A wizard's Overchannel and an evoker's Sculpt Spells (aoe-spell.ts).
  overchannel: z.coerce.boolean().optional(),
  sparedCharacterIds: z.array(z.string()).max(10).optional(),
  reason: z.string().optional(),
  ...zoneArgsSchema,
});

export function handleAoeDamage(
  campaign: Campaign,
  turn: DmTurn,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolResult {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter) {
    return noFightRefusal(campaign.id, `No active encounter: aoe_damage hits creatures in a fight. Call start_encounter first.${storySpellHint(campaign, rawArguments)}`, rawArguments);
  }
  let args: z.infer<typeof aoeArgsSchema>;
  try {
    args = aoeArgsSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: aoe_damage needs targets, and saveAbility and dc unless a caster's spell or an enemy's ability sets them.", error, rawArguments);
  }
  // A trap or a collapsing ceiling names no spell and no caster: its save
  // and DC are the caller's, and nothing else could supply them.
  if (!args.spell && !args.casterEnemyId && (!args.saveAbility || !args.dc)) {
    return {
      error: "aoe_damage needs saveAbility and dc for an effect that names no spell; a player's spell (casterCharacterId and spell) or an enemy's (casterEnemyId) brings its own.",
      retry: true,
    };
  }

  if (args.condition && (args.spell || args.casterEnemyId)) {
    return { error: "aoe_damage: condition is for an effect that names no spell and no enemy; a spell or an enemy's block lays its own. Leave condition out. Nothing was spent.", retry: true };
  }
  const misnamed = args.condition ? conditionNameRefusal(args.condition) : null;
  if (misnamed) {
    return misnamed;
  }
  const laysCondition = args.condition ? canonicalCondition(args.condition) : null;
  if (laysCondition === "exhaustion") {
    return { error: "aoe_damage does not lay exhaustion, which goes up by levels: use set_condition for each creature that failed. Nothing was spent.", retry: true };
  }

  // The area a player's spell lays is the one of the published spell a
  // table's workshop copy runs as (src/lib/content/index.ts spellEngineName).
  const engineSpell = args.spell
    ? { spell: args.spell, runsAs: args.casterEnemyId ? undefined : spellEngineName(args.spell, spellAuthorsFor(campaign)) }
    : "";

  // Resolve targets: each ref may be an enemy or a character, from the id
  // arrays or the comma-separated fallback.
  const enemyTargets: EncounterEnemy[] = [];
  const pcTargets: CharacterSheet[] = [];
  // The pets caught on squares of their own, by board ref (pet-token.ts).
  const petTargets: string[] = [];
  const unmatched: string[] = [];
  const addRef = (ref: string) => {
    const enemy = resolveEnemyRef(encounter.id, ref);
    if (enemy && enemy.status === "alive") {
      if (!enemyTargets.some((entry) => entry.id === enemy.id)) {
        enemyTargets.push(enemy);
      }
      return;
    }
    const sheet = resolveSheetRef(ref, sheets, sheetsById);
    if (sheet) {
      if (!pcTargets.some((entry) => entry.id === sheet.id)) {
        pcTargets.push(sheet);
      }
      return;
    }
    const pet = petNamedOn(sheets, ref);
    if (pet) {
      if (!petTargets.includes(pet)) {
        petTargets.push(pet);
      }
      return;
    }
    unmatched.push(ref);
  };
  for (const ref of args.enemyIds ?? []) {
    addRef(ref);
  }
  for (const ref of args.characterIds ?? []) {
    addRef(ref);
  }
  for (const ref of (args.targets ?? "").split(",").map((part) => part.trim()).filter(Boolean)) {
    addRef(ref);
  }
  // A player's blast laid on the battle map that names nobody catches
  // everyone standing in it (issue 570): the engine reads the board where it
  // used to check a list the model wrote. So does a lasting area that
  // catches whoever stands in it as it appears (Ice Storm's hail, Entangle,
  // a Wall of Fire); one that bites only later (a Web) is laid by its zone
  // row and catches nobody when cast (area-casting.ts boardCatch).
  const named = Boolean(args.enemyIds?.length || args.characterIds?.length || args.targets?.trim());
  const blastCaster = !named && args.spell && args.casterCharacterId && !args.casterEnemyId
    ? resolveSheetRef(args.casterCharacterId, sheets, sheetsById)
    : null;
  const onBoard = blastCaster && args.spell && engineSpell
    ? boardCatch({ authors: spellAuthorsFor(campaign), encounterId: encounter.id, caster: blastCaster, spell: args.spell, runsAs: engineSpell.runsAs, slotLevel: args.level, placement: zonePlacement(args) })
    : null;
  let caughtByArea = false;
  // The Echo Knight's echoes the blast's squares hold (mt-fb-echo.ts echoAreaSave).
  let echoesCaught: string[] = [];
  if (blastCaster && onBoard && args.spell) {
    const { caught, blast: blastArea } = onBoard;
    // What bars the cast itself (no slot, not their turn) is said before a
    // question about where it lands (src/lib/dm/tool-errors.ts).
    const barred = caught && ("error" in caught || !(caught.enemyIds.length + caught.characterIds.length + caught.petRefs.length))
      ? castBarred(campaign, turn.id, { characterId: blastCaster.id, spell: args.spell, ...(args.level ? { level: args.level } : {}), ...(args.type ? { swapType: args.type } : {}), via: "aoe" }, sheets, sheetsById)
      : null;
    if (barred) {
      return barred;
    }
    if (caught && "error" in caught) {
      return caught;
    }
    if (caught) {
      // A blast on nobody is refused, to be aimed again; Ice Storm's hail
      // laid on empty ground is still cast, for the area it leaves.
      if (!caught.enemyIds.length && !caught.characterIds.length && !caught.petRefs.length && blastArea && !zoneRowFor(engineSpell)) {
        return { error: `${args.spell} laid there catches nobody: no creature stands in its ${blastArea.feet}-foot ${blastArea.shape}. Ask the player where to aim it. Nothing was spent.`, retry: true };
      }
      caughtByArea = Boolean(caught.enemyIds.length || caught.characterIds.length || caught.petRefs.length);
      echoesCaught = caught.echoes;
      petTargets.push(...caught.petRefs);
      for (const id of [...caught.enemyIds, ...caught.characterIds]) {
        addRef(id);
      }
    }
  }
  // A player's area whose call names creatures is laid on the board all the
  // same (area-lay.ts): who stands outside it is left out, and an area that
  // misses the foes it names is refused before anything is spent. A held area
  // coming again strikes the creatures named where they stand.
  const laidNotes: string[] = [];
  // Whom the call named, where the board then caught others beside them.
  const aimedAt = new Set<string>();
  // Only friends named for a spell whose card aims at a foe: the card's own
  // aim is the player's, and is read off it (card-aim.ts).
  if (named && !enemyTargets.length && pcTargets.length && args.spell && args.casterCharacterId && !args.casterEnemyId) {
    const caster = resolveSheetRef(args.casterCharacterId, sheets, sheetsById);
    const aim = caster ? cardAimOf(campaign.id, caster.id, args.spell) : null;
    aim?.enemyIds.forEach(addRef);
    if (aim?.at && args.atX === undefined) {
      [args.atX, args.atY] = [aim.at.x, aim.at.y];
    }
    if (aim?.toward && args.towardX === undefined) {
      [args.towardX, args.towardY] = [aim.toward.x, aim.toward.y];
    }
  }
  const laidBy = named && args.spell && args.casterCharacterId && !args.casterEnemyId ? resolveSheetRef(args.casterCharacterId, sheets, sheetsById) : null;
  if (laidBy && args.spell && engineSpell && !freeRepeatOf(campaign, laidBy.id, args.spell)) {
    const placement = zonePlacement(args);
    const picked = cardAimOf(campaign.id, laidBy.id, args.spell)?.at;
    const map = getBattleMapForEncounter(encounter.id);
    const laid = layNamedArea(campaign, encounter, {
      caster: getSheetById(laidBy.id) ?? laidBy,
      spell: args.spell,
      named: engineSpell,
      slotLevel: args.level ?? null,
      enemies: enemyTargets,
      characters: pcTargets,
      // One with no square of its own (a ridden drake) is where its owner is.
      pets: petTargets.filter((ref) => map && getTokenByRef(map.id, ref)?.refId === ref).map((ref) => ({ id: ref, name: petOfRef(ref)?.pet.name ?? ref })),
      placement,
      chosen: Boolean(picked && placement.at && picked.x === placement.at.x && picked.y === placement.at.y),
      spared: args.sparedCharacterIds,
    });
    if (laid && "error" in laid) {
      return castBarred(campaign, turn.id, { characterId: laidBy.id, spell: args.spell, ...(args.level ? { level: args.level } : {}), ...(args.type ? { swapType: args.type } : {}), via: "aoe" }, sheets, sheetsById) ?? laid;
    }
    if (laid) {
      caughtByArea = true;
      [...enemyTargets, ...pcTargets].forEach((entry) => aimedAt.add(entry.id));
      echoesCaught = laid.echoes;
      laidNotes.push(...laid.notes);
      enemyTargets.splice(0, enemyTargets.length);
      pcTargets.splice(0, pcTargets.length);
      petTargets.splice(0, petTargets.length, ...laid.petRefs);
      for (const id of [...laid.enemyIds, ...laid.characterIds]) {
        addRef(id);
      }
      if (laid.at) {
        [args.atX, args.atY] = [laid.at.x, laid.at.y];
      }
      if (laid.toward) {
        [args.towardX, args.towardY] = [laid.toward.x, laid.toward.y];
      }
    }
  }
  // The dead are beyond an area's harm: no save, no damage, no condition,
  // and no place on its card (apply_damage refuses them anyway).
  const skippedDead = pcTargets.filter((sheet) => sheet.deathSaves?.dead).map((sheet) => sheet.name);
  if (skippedDead.length) {
    pcTargets.splice(0, pcTargets.length, ...pcTargets.filter((sheet) => !sheet.deathSaves?.dead));
    // A spell that lays its area (a Web over the fallen) is still cast.
    if (!enemyTargets.length && !pcTargets.length && !petTargets.length && !(args.spell && zoneRowFor(engineSpell))) {
      return { error: `${skippedDead.join(", ")} ${skippedDead.length === 1 ? "is" : "are"} dead; the area catches nobody it can harm. Ask the player where to aim it instead. Nothing was spent.`, retry: true };
    }
  }
  // A creature Blink, Etherealness, Maze or a Resilient Sphere took away is
  // beyond the area's reach, and a caster off the Material Plane reaches
  // nobody (src/lib/dm/spell-planes.ts).
  const awayCaster = args.casterCharacterId ? resolveSheetRef(args.casterCharacterId, sheets, sheetsById) : null;
  const casterAway = awayCaster ? castingHold(awayCaster) : null;
  if (casterAway) {
    return casterAway;
  }
  const beyondReach = [
    ...enemyTargets.filter((enemy) => outOfReach({ name: enemy.displayName, conditions: enemy.conditions })).map((enemy) => enemy.displayName),
    ...pcTargets.filter((sheet) => outOfReach(sheet)).map((sheet) => sheet.name),
  ];
  if (beyondReach.length) {
    enemyTargets.splice(0, enemyTargets.length, ...enemyTargets.filter((enemy) => !beyondReach.includes(enemy.displayName)));
    pcTargets.splice(0, pcTargets.length, ...pcTargets.filter((sheet) => !beyondReach.includes(sheet.name)));
    if (!enemyTargets.length && !pcTargets.length && !petTargets.length) {
      // A character's spell is the player's to hear about; an enemy's or a
      // trap's is the DM's own call, to aim elsewhere.
      const error = `${beyondReach.join(", ")} ${beyondReach.length === 1 ? "is" : "are"} out of reach of the Material Plane; the area catches nobody. Nothing was spent; aim it elsewhere.`;
      return args.casterCharacterId ? { error, refused: "rules" } : { error, retry: true };
    }
  }
  // Swallowed (src/lib/dm/swallow.ts): an area from outside reaches nobody
  // inside a creature, and a swallowed caster's reaches only that creature.
  // A blast laid on the board leaves them out; one named is refused, to be
  // aimed again.
  const coverFrom = args.casterEnemyId
    ? { kind: "enemy" as const, id: resolveEnemyRef(encounter.id, args.casterEnemyId)?.id ?? args.casterEnemyId }
    : args.casterCharacterId
      ? { kind: "sheet" as const, id: resolveSheetRef(args.casterCharacterId, sheets, sheetsById)?.id ?? args.casterCharacterId }
      : null;
  const covered = [
    ...enemyTargets.filter((enemy) => swallowCover(coverFrom, { kind: "enemy", id: enemy.id })),
    ...pcTargets.filter((sheet) => swallowCover(coverFrom, { kind: "sheet", id: sheet.id })),
  ];
  if (covered.length && !caughtByArea) {
    const first = covered[0];
    const why = swallowCover(coverFrom, "displayName" in first ? { kind: "enemy", id: first.id } : { kind: "sheet", id: first.id });
    return { error: `${why} Aim the area without ${covered.map((entry) => ("displayName" in entry ? entry.displayName : entry.name)).join(", ")}. Nothing was spent.`, retry: true };
  }
  if (covered.length) {
    enemyTargets.splice(0, enemyTargets.length, ...enemyTargets.filter((enemy) => !covered.includes(enemy)));
    pcTargets.splice(0, pcTargets.length, ...pcTargets.filter((sheet) => !covered.includes(sheet)));
  }
  // A Globe of Invulnerability or an Antimagic Field keeps the creatures
  // inside it out of a spell's area from outside (src/lib/dm/zone-rules.ts):
  // the spell is cast all the same, and catches only the others, or nobody.
  const areaCasterRef = args.casterEnemyId ?? args.casterCharacterId;
  const shielded: string[] = [];
  if (args.spell && areaCasterRef) {
    const caster = args.casterEnemyId ? resolveEnemyRef(encounter.id, args.casterEnemyId)?.id : resolveSheetRef(args.casterCharacterId ?? "", sheets, sheetsById)?.id;
    const facts = spellFactsFor(args.spell, spellAuthorsFor(campaign));
    const wardOn = (id: string, name: string) => (caster ? spellWardOn({ encounterId: encounter.id, casterId: caster, targetId: id, targetName: name, facts }) : null);
    for (const enemy of [...enemyTargets]) {
      const ward = wardOn(enemy.id, enemy.displayName);
      if (ward) {
        shielded.push(ward);
        enemyTargets.splice(enemyTargets.indexOf(enemy), 1);
      }
    }
    for (const target of [...pcTargets]) {
      const ward = wardOn(target.id, target.name);
      if (ward) {
        shielded.push(ward);
        pcTargets.splice(pcTargets.indexOf(target), 1);
      }
    }
    for (const refId of [...petTargets]) {
      const ward = wardOn(refId, petOfRef(refId)?.pet.name ?? "the pet");
      if (ward) {
        shielded.push(ward);
        petTargets.splice(petTargets.indexOf(refId), 1);
      }
    }
  }
  // An area that affects some creature types alone (Calm Emotions: "each
  // humanoid") passes over the others caught in it: a satyr, centaur or
  // fairy is fey (summon-rules.ts sheetCreatureType). A stat block that names
  // no type is not passed over on a guess.
  const areaTypes = args.spell ? spellMechanicsFor({ spell: args.spell, userIds: spellAuthorsFor(campaign) })?.mech.targetTypes : undefined;
  if (areaTypes?.length) {
    const fits = (type: string) => !type || areaTypes.some((wanted) => textKey(type).includes(textKey(wanted)));
    for (const enemy of [...enemyTargets]) {
      const type = String(enemy.stats.type ?? "");
      if (!fits(type)) {
        shielded.push(`${args.spell} affects only ${areaTypes.join(" or ")} creatures; ${enemy.displayName} is ${textKey(type)} and is passed over.`);
        enemyTargets.splice(enemyTargets.indexOf(enemy), 1);
      }
    }
    for (const target of [...pcTargets]) {
      const type = sheetCreatureType(target);
      if (!fits(type)) {
        shielded.push(`${args.spell} affects only ${areaTypes.join(" or ")} creatures; ${target.name} is ${textKey(type)} and is passed over.`);
        pcTargets.splice(pcTargets.indexOf(target), 1);
      }
    }
  }
  // Hideous Laughter named here passes over an Intelligence of 4 or less, a
  // wolf or a polymorphed hero, as on cast_at_enemy (spell-spares-logic.ts).
  const intFloor = args.spell ? spellMechanicsFor({ spell: args.spell, userIds: spellAuthorsFor(campaign) })?.mech.sparesIntAtMost : undefined;
  if (intFloor !== undefined) {
    for (const enemy of [...enemyTargets]) {
      const spared = sparedByIntelligence(args.spell!, intFloor, { name: enemy.displayName, int: enemy.stats.abilities?.int });
      if (spared) {
        shielded.push(spared);
        enemyTargets.splice(enemyTargets.indexOf(enemy), 1);
      }
    }
    for (const target of [...pcTargets]) {
      const spared = sparedByIntelligence(args.spell!, intFloor, { name: target.name, int: sheetIntelligence(target) });
      if (spared) {
        shielded.push(spared);
        pcTargets.splice(pcTargets.indexOf(target), 1);
      }
    }
  }
  // A spell that only lays its area (an enemy's Darkness, a Web with nobody
  // in it yet) catches nobody (src/lib/dm/zone-cast.ts).
  const areaOnly = Boolean(args.spell && zoneRowFor(engineSpell));
  if (!enemyTargets.length && !pcTargets.length && !petTargets.length && !areaOnly && !shielded.length) {
    // Only ids that named nobody: refused with the creatures there are, as
    // every other id is (tool-errors.ts unknownRef).
    if (unmatched.length) {
      const outside = unmatched.map((ref) => outsiderRefusal(campaign.id, encounter, ref)).find(Boolean);
      if (outside) {
        return outside;
      }
      const living = listEnemies(encounter.id).filter((enemy) => enemy.status === "alive");
      return unknownRef("target", unmatched.join(", "), [
        ...living.map((enemy) => ({ id: enemy.id, name: enemy.displayName })),
        ...sheets.map((sheet) => ({ id: sheet.id, name: sheet.name })),
      ], unmatched.map((ref) => takenOutLine(encounter, ref)).filter(Boolean).join(" "));
    }
    return {
      error:
        "aoe_damage needs at least one valid target: enemyIds and/or characterIds from GAME STATE.",
      retry: true,
    };
  }

  // SRD 5.1, Charmed: no harmful magic at the charmer (monsters workstream).
  const charmedCaster = args.casterCharacterId ? resolveSheetRef(args.casterCharacterId, sheets, sheetsById) : null;
  const charmer = charmedCaster
    ? enemyTargets.find((enemy) => charmedBy(charmedCaster.conditions, charmedCaster.conditionMeta, enemy.id))
    : null;
  if (charmedCaster && charmer) {
    return { error: `${charmedCaster.name} is charmed by ${charmer.displayName} and cannot catch it in harmful magic. Nothing was spent; leave it out of the area.`, refused: "rules" };
  }
  // "The target of a spell must be within the spell's range" (SRD 5.1,
  // Casting a Spell: Range), held here as use_spell_slot and cast_buff hold
  // it: a Web or a Flaming Sphere laid by atX/atY went on any square of the
  // board, and Acid Splash's enemyIds were taken 100 feet off, though the
  // card said 60 ft. Asked before the slot is spent; what bars the cast
  // itself (no slot, not their turn) is said first (tool-errors.ts).
  if (args.spell && !args.casterEnemyId && charmedCaster) {
    const facts = factsAsCast(getSheetById(charmedCaster.id) ?? charmedCaster, spellFactsFor(args.spell, spellAuthorsFor(campaign)));
    const at = zonePlacement(args).at;
    const laid = at
      ? placementReachProblem(campaign, { casterId: charmedCaster.id, casterName: charmedCaster.name, spell: args.spell, runsAs: engineSpell ? engineSpell.runsAs : null, facts, at })
      : null;
    // A spell with no area of its own names its targets in range; an area's
    // reach is held by aoe-spell.ts (its range plus its size).
    const named = !laid && !spellAreaShape(args.spell, spellAuthorsFor(campaign))
      ? [...enemyTargets.map((enemy) => ({ id: enemy.id, name: enemy.displayName })), ...pcTargets.map((sheet) => ({ id: sheet.id, name: sheet.name }))]
          .map((target) => spellReachProblem({ encounterId: encounter.id, casterId: charmedCaster.id, casterName: charmedCaster.name, targetId: target.id, targetName: target.name, facts }))
          .find(Boolean) ?? null
      : null;
    const beyond = laid ?? named;
    if (beyond) {
      return castBarred(campaign, turn.id, { characterId: charmedCaster.id, spell: args.spell, ...(args.level ? { level: args.level } : {}), ...(args.type ? { swapType: args.type } : {}), via: "aoe" }, sheets, sheetsById) ?? beyond;
    }
  }
  // A named player spell is cast and paid for, and its own numbers apply
  // (src/lib/dm/aoe-spell.ts): the slot, the save, the DC, the dice, the
  // conditions. A spell named with no caster is refused, not cast for free.
  // An enemy's spell (casterEnemyId) keeps the caller's numbers.
  const corrections: string[] = [...laidNotes];
  let plan: AoeSpellPlan | null = null;
  // A held area coming again strikes each creature once a turn, where it
  // stands (src/lib/dm/area-casting.ts).
  const repeating = args.spell && !args.casterEnemyId ? freeRepeatOf(campaign, charmedCaster?.id, args.spell) : null;
  const struck = repeating && charmedCaster
    ? repeatStrikesProblem(encounter, repeating, charmedCaster.id, [...enemyTargets.map((enemy) => ({ id: enemy.id, name: enemy.displayName })), ...pcTargets.map((sheet) => ({ id: sheet.id, name: sheet.name }))])
    : null;
  if (struck) {
    return struck;
  }
  // A held area that moves (Moonbeam's beam) goes onto the creature or the
  // square the call names, within its own move and for its own part of the
  // turn (src/lib/dm/zone-move.ts, issue 659).
  const firstRef = enemyTargets[0]?.id ?? pcTargets[0]?.id;
  const zoneMove = repeating && charmedCaster
    ? planZoneMove({ encounter, caster: charmedCaster, spell: repeating, repeatCost: "free", toward: { ...(args.atX !== undefined && args.atY !== undefined ? { at: { x: args.atX, y: args.atY } } : {}), ...(firstRef ? { refId: firstRef } : {}) } })
    : null;
  if (zoneMove && "refused" in zoneMove) {
    return zoneMove.refused;
  }
  if (args.spell && !args.casterEnemyId) {
    const planned = planAoeSpell(campaign, turn, sheets, sheetsById, {
      encounterId: encounter.id,
      spell: args.spell,
      casterCharacterId: args.casterCharacterId,
      level: args.level,
      damage: args.damage,
      laysZone: areaOnly,
      overchannel: args.overchannel,
      sparedCharacterIds: args.sparedCharacterIds,
      ...(args.saveAbility ? { saveAbility: args.saveAbility as SaveAbility } : {}),
      ...(args.dc ? { dc: args.dc } : {}),
      halfOnSave: args.halfOnSave,
      type: args.type,
      reason: args.reason,
      enemies: enemyTargets,
      characters: pcTargets,
      ...zonePlacement(args),
      ...(caughtByArea ? { caughtByArea: true } : {}),
    });
    if ("error" in planned) {
      return planned;
    }
    plan = planned;
    // Prismatic Spray rolls a ray for each creature (prismatic.ts).
    if (isPrismaticSpray(planned.runsAs ?? planned.spell)) {
      const { results, after } = castPrismaticSpray({ campaign, turn, caster: planned.caster, dc: planned.dc, slotLevel: planned.slotLevel, enemies: enemyTargets, characters: pcTargets.filter((sheet) => !planned.sculpted.includes(sheet.id)), sheets, sheetsById });
      return { ok: true, spell: planned.spell, caster: planned.caster.name, dc: planned.dc, saveAbility: "dex", results, ...(planned.corrections.length ? { corrected: planned.corrections } : {}), ...(skippedDead.length ? { skippedDead } : {}), ...after };
    }
    // Limited Magic Immunity (the rakshasa): the area washes over it.
    const level = args.level ?? spellFactsFor(planned.spell)?.level ?? 0;
    for (const enemy of [...enemyTargets]) {
      const shrugged = magicImmunityNote(enemy, planned.spell, level);
      if (shrugged) {
        enemyTargets.splice(enemyTargets.indexOf(enemy), 1);
        corrections.push(shrugged);
      }
    }
    args.damage = planned.damage ?? undefined;
    args.saveAbility = planned.saveAbility;
    args.dc = planned.dc;
    args.halfOnSave = planned.halfOnSave;
    args.type = planned.type;
    corrections.push(...planned.corrections);
  }
  // An enemy's area ability or spell (casterEnemyId) is its action for the
  // round (or the legendary action bought for it) with its block's numbers:
  // the save, DC and dice it prints, its recharge, its spell slots
  // (src/lib/dm/enemy-casting.ts). Only a block that lists nothing keeps the
  // caller's numbers.
  let enemyUse: EnemyUse | null = null;
  let laidArea: AreaShape | null = null;
  if (args.casterEnemyId) {
    const casterRow = resolveEnemyRef(encounter.id, args.casterEnemyId);
    const prepared = prepareEnemyUse(campaign, {
      casterEnemyId: args.casterEnemyId,
      enemyAbility: args.enemyAbility,
      spell: args.spell,
      targetIds: pcTargets.map((sheet) => sheet.id),
      atOthers: enemyTargets.some((target) => target.id !== casterRow?.id),
      sent: { save: args.saveAbility, dc: args.dc, damage: typeof args.damage === "string" ? args.damage : undefined },
      turn,
    });
    if ("error" in prepared) {
      return prepared;
    }
    enemyUse = prepared;
    if (prepared.fromBlock) {
      args.damage = prepared.damage;
      args.type = prepared.damageType ?? args.type;
      args.halfOnSave = Boolean(prepared.halfOnSave);
    }
    args.saveAbility = prepared.save ?? args.saveAbility;
    args.dc = prepared.dc ?? args.dc;
    corrections.push(...prepared.corrections);
    // What paying for it adds (the caster given away) is said after these.
    const said = prepared.corrections.length;
    // Sleep and Color Spray ask for no save: a pool of hit points (below).
    if (!prepared.hitPointPool && (!args.saveAbility || !args.dc) && (enemyTargets.length || pcTargets.length || petTargets.length)) {
      return { error: `${prepared.enemy.displayName}'s block gives ${prepared.name} no save and DC; send saveAbility and dc with it. Nothing was spent.`, retry: true };
    }
    if (args.damage === undefined && !prepared.condition && !(prepared.strain && tracksPlayed(campaign)) && !prepared.hitPointPool && !zoneRowFor(prepared.name)) {
      return { error: `${prepared.name} forces no save with damage or a condition on ${prepared.enemy.displayName}'s block; narrate what it does, or use its attacks.`, retry: true };
    }
    // Asked before it pays: a block that lists nothing keeps the caller's
    // dice, and dice the server cannot read cost the creature its action.
    const unread = prepared.hitPointPool ? null : areaEffectProblem(args.damage, Boolean(prepared.condition || (prepared.strain && tracksPlayed(campaign)) || laysCondition || areaOnly));
    if (unread) {
      return unread;
    }
    // One breath, one cone: everyone caught fits one placement of the shape
    // the block prints (src/lib/dm/aoe-shape.ts).
    const area = laidArea = args.enemyAbility ? abilityAreaShape(prepared.enemy.stats, args.enemyAbility) : args.spell ? spellAreaShape(args.spell, spellAuthorsFor(campaign)) : null;
    // With no area on its block it names its targets, the same act as
    // cast_at_player by another door: not at a hero the caster's side has
    // not found (issue 1501, enemy-found.ts). A block that lists nothing
    // keeps the caller's own area, and an area catches whoever stands in it.
    if (!area && prepared.fromBlock && aimsAtNamed(campaign, prepared.enemy, { ability: args.spell ? undefined : prepared.name, spell: args.spell })) {
      for (const sheet of pcTargets) {
        const aim = aimAtHero(campaign, turn, encounter, prepared.enemy, sheet);
        if (aim && "refused" in aim) {
          return aim.refused;
        }
        if (aim) {
          corrections.push(aim.sighted);
        }
      }
    }
    if (area) {
      const problem = areaProblem({
        encounterId: encounter.id,
        casterId: prepared.enemy.id,
        casterName: prepared.enemy.displayName,
        label: prepared.name,
        area,
        rangeFeet: args.spell ? (spellFactsFor(args.spell)?.range.kind === "feet" ? (spellFactsFor(args.spell)?.range as { feet: number }).feet : null) : null,
        creatures: [...enemyTargets.map((enemy) => ({ id: enemy.id, name: enemy.displayName })), ...pcTargets.map((sheet) => ({ id: sheet.id, name: sheet.name })), ...petTargets.map((id) => ({ id, name: petOfRef(id)?.pet.name ?? "the pet" }))].filter((entry) => entry.id !== prepared.enemy.id),
        ...zonePlacement(args),
      });
      if (problem) {
        return problem;
      }
    }
    if (prepared.hitPointPool) {
      const pooled = enemySpellPool(campaign, turn, prepared, { sheets: pcTargets, enemies: enemyTargets });
      corrections.push(...prepared.corrections.slice(said));
      return corrections.length && !("error" in pooled) ? { ...pooled, corrected: corrections } : pooled;
    }
    const waits = prepared.commit();
    if (waits) {
      return waits;
    }
    corrections.push(...prepared.corrections.slice(said));
  }
  // Every branch above has set the save and the DC by now, or caught nobody
  // who would roll against them (an enemy's Darkness laid on empty ground).
  const saveDc = args.dc ?? 0;
  if (plan?.mech?.hitPointPool) {
    return aoePool(campaign, encounter.id, plan, enemyTargets, corrections);
  }
  if (!plan && !enemyUse) {
    const problem = areaEffectProblem(args.damage, Boolean(laysCondition || areaOnly));
    if (problem) {
      return problem;
    }
  }

  // The damage rolls once for the whole effect; a spell that deals none
  // rolls nothing and harms nobody. A spell of two damage types rolls each
  // apart (Meteor Swarm: src/lib/dm/aoe-parts.ts).
  let total = 0;
  const rolled: DamagePart[] = [];
  // The roll's card names who made the area and every creature it can harm:
  // not an ally Sculpt Spells shapes it around, and not an enemy whose token
  // the players cannot see (the rule activePublicEncounter applies).
  const map = getBattleMapForEncounter(encounter.id);
  const unseen = map ? listHiddenRefIds(map.id) : [];
  const caughtTargets: NamedTarget[] = [
    ...enemyTargets.filter((enemy) => !unseen.includes(enemy.id)).map((enemy) => foeTarget(enemy)),
    ...pcTargets.filter((sheet) => !plan?.sculpted.includes(sheet.id)).map((sheet) => sheetTarget(sheet)),
    ...petTargets.flatMap((refId) => petOfRef(refId)?.pet ?? []).map((pet) => keptTarget("pet", pet)),
  ];
  // A character's area that names no spell (a dragonborn's breath) is still
  // theirs. A caster whose token is hidden is not named, as a hidden
  // creature it catches is not (the tracker's word for it).
  let wrathNote: string | null = null;
  let empoweredNote: string | null = null;
  let bombardNote: string | null = null;
  const areaBy: RollAttacker | null = plan
    ? { kind: "sheet", id: plan.caster.id, name: plan.caster.name }
    : enemyUse
      ? { kind: "enemy", id: enemyUse.enemy.id, name: unseen.includes(enemyUse.enemy.id) ? "Someone unseen" : enemyUse.enemy.displayName }
      : awayCaster
        ? { kind: "sheet", id: awayCaster.id, name: awayCaster.name }
        : null;
  const areaName = plan ? plan.spell : enemyUse?.name || null;
  // What the area is, for its roll's words: a character's spell, a creature's
  // own action or spell by the name its use gives, else what nobody named.
  const areaUsed = plan ? spellUsed(plan.spell) : enemyUse?.name ? actionUsed({ name: enemyUse.name }) : effectUsed("area");
  if (typeof args.damage === "number") {
    total = args.damage;
  } else if (args.damage) {
    // A creature's spell as well as a character's (a mage's Ice Storm).
    const secondType = plan?.secondType ?? plan?.mech?.secondType ?? enemyUse?.secondType;
    // A character's plan split its dice before the riders' joined (aoe-spell.ts).
    const split = plan?.damageParts ?? splitDamageExpression(args.damage, secondType);
    // Elemental Adept: a spell that deals the chosen type has every 1 on its
    // damage dice count as 2 (the feat's text: "their damage dice"), both
    // types' dice; resistance is set aside for the chosen type alone, below.
    const adept = plan ? elementalAdeptApplies(plan.caster, args.type) || Boolean(split && elementalAdeptApplies(plan.caster, secondType)) : false;
    const parts = (split ?? [args.damage]).map((expression, index) => ({ expression, type: index === 0 ? args.type : secondType }));
    // Destructive Wrath, held from before the cast (destructive-wrath.ts): the
    // area's lightning and thunder dice at their maximum and the other type's
    // rolled, one use for the whole casting. Decided once, so a spell whose
    // two types are lightning and thunder has both at their maximum.
    // A character's area that names no spell (a blue dragonborn's breath) too.
    const owner = plan?.caster ?? awayCaster;
    const holder = owner ? (getSheetById(owner.id) ?? owner) : null;
    const wrathParts = holder ? parts.map((part) => wrathApplies(holder, part.type)) : [];
    if (holder && wrathParts.includes(true)) {
      spendWrath(campaign.id, holder.id);
      wrathNote = WRATH_NOTE;
    }
    // Empowered Spell paid for this cast throws the low dice of its damage
    // again (mt-srd-metamagic.ts): the spell's first roll takes it.
    const empowered = plan ? empoweredRoll(campaign, plan.caster.id) : {};
    if (empowered.empower) {
      empoweredNote = empoweredLine(empowered.empower);
    }
    for (const [index, { expression, type }] of parts.entries()) {
      // Flames of Phlegethos: a character's fire part rolls its 1s again, before the floor.
      const flamed = plan && flamesOfPhlegethosApplies(plan.caster, type) ? rerollOnesDice(expression) : expression;
      const thrown = rollExpression(wrathParts[index] ? String(expressionMaximum(expression)) : adept ? floorDamageDice(flamed) : flamed, undefined, index === 0 ? empowered : {});
      // Spell Bombardment: a die at its highest number is rolled again, once
      // a turn, on the roll's own card (src/lib/dm/ar-ws-bombardment.ts).
      const burst = plan ? spellBombardment({ campaign, turn, sheet: plan.caster, outcome: thrown, spell: plan.spell, card: false }) : null;
      const outcome = burst?.outcome ?? thrown;
      bombardNote = burst?.note ?? bombardNote;
      rolled.push({ amount: outcome.total, type });
      if (!areaBy) {
        // An area no creature made is the roll of the spell it is, else of
        // the words the GM gave for it, else the GM's own dice, and says
        // what it threw, as every source's roll does.
        sourceDamageThrown(campaign, turn, harmSource(args.spell, args.reason), { targets: caughtTargets }, thrownSaid("plain", expression, { type }), outcome);
        continue;
      }
      recordRoll({
        campaignId: campaign.id,
        characterId: null,
        requestedBy: "dm",
        kind: "damage",
        // The type tells a two-type spell's rolls apart.
        parts: areaParts(areaUsed, caughtTargets, (split || !areaName) && damageNote(type)),
        result: outcome,
        attacker: areaBy,
        turn,
        // Thrown here, on the server's dice.
        landing: null,
      });
    }
    total = partsTotal(rolled);
  }
  if (args.damage !== undefined && args.damage !== 0 && args.damage !== "0") {
    // No floor of 1 (SRD 5.1 gives damage none): a total a penalty brings to
    // 0 or less deals nothing, as every attack door leaves it.
    total = Math.max(0, total + (plan?.flat ?? 0) + (plan?.flatSecond ?? 0));
  }
  // The blast as it lands: one part, or the first type with the caster's
  // flat bonus and the second type's own roll with its own (Elemental
  // Affinity's cold on Ice Storm).
  const secondShare = rolled.length > 1 ? rolled[1].amount + (plan?.flatSecond ?? 0) : 0;
  const blast: DamagePart[] = rolled.length > 1 ? [{ ...rolled[0], amount: total - secondShare }, { ...rolled[1], amount: secondShare }] : [{ amount: total, type: args.type }];
  const halfOnSave = args.halfOnSave ?? true;
  const ability = (args.saveAbility ?? "dex") as SaveAbility;
  // What a failed save lays on an enemy, recorded with the spell and caster.
  // Extended Spell paid for this cast doubles it (mt-srd-metamagic.ts).
  const conditionMeta = plan?.mech?.condition
    ? extendedMeta(plan.caster, spellConditionMeta(
        plan.mech.condition,
        { spell: plan.spell, casterId: plan.caster.id, slotLevel: plan.slotLevel },
        { ability, dc: saveDc },
      ))
    : null;

  const results: Array<Record<string, unknown>> = [];
  let encounterOver: Record<string, unknown> = {};
  // Each enemy the blast hurt, as it stood when the blast reached it.
  const blasted: EncounterEnemy[] = [];

  // Cover between a creature and the area's origin (its point, or the
  // caster for a cone, a line or an area sent with no point) counts on a
  // Dexterity save, unless the spell says it does not (SRD 5.1, Cover).
  const origin = zonePlacement(args).at;
  const originRef = plan?.caster.id ?? enemyUse?.enemy.id;
  // Snapshot the validated placement and token anchors before resolving harm.
  // The results below retain enemy and character order, before echo rows.
  const areaFx = args.spell && originRef && !repeating
    ? captureAreaFx({
        campaign,
        encounterId: encounter.id,
        casterId: originRef,
        spell: args.spell,
        authors: spellAuthorsFor(campaign),
        placement: zonePlacement(args),
        boardPlaced: Boolean(onBoard?.blast && onBoard.caught && !("error" in onBoard.caught)),
        refs: [...enemyTargets.map((enemy) => enemy.id), ...pcTargets.map((sheet) => sheet.id), ...petTargets],
      })
    : null;
  const saveCover = (refId: string): number =>
    plan?.mech?.ignoresCover ? 0 : origin ? coverFromPoint(encounter.id, origin, refId) : originRef ? coverFor(encounter.id, originRef, refId) : 0;

  // Radiant Soul's bonus rides the first creature's damage alone (aoe-spell.ts oneTarget).
  const blastFor = (index: number): DamagePart[] => {
    const one = index === 0 && args.damage !== undefined && args.damage !== 0 && args.damage !== "0" ? plan?.oneTarget : null;
    if (!one || (!one.first && !one.second)) {
      return blast;
    }
    return blast.map((part, at) => ({ ...part, amount: part.amount + (at === 0 ? one.first + (blast.length === 1 ? one.second : 0) : one.second) }));
  };
  // Heightened Spell paid for this cast: "give one target of the spell
  // disadvantage on its first saving throw made against the spell"
  // (mt-srd-metamagic.ts). One of the caster's foes if it caught any, and of
  // those one the player named before whoever else stands in the area.
  const heightenedId = (() => {
    const caster = plan && !plan.noSave ? getSheetById(plan.caster.id) : null;
    if (!plan || !caster || repeating || !metamagicPaid(caster).heightened) {
      return null;
    }
    const savers = [
      ...enemyTargets.filter((enemy) => !spellAutoSave(plan.mech, enemy)).map((enemy) => ({ id: enemy.id, maxHp: enemy.maxHp, foe: hostileTo(encounter, { kind: "sheet", id: caster.id }, { kind: "enemy", id: enemy.id }) })),
      ...pcTargets
        .filter((sheet) => !plan.sculpted.includes(sheet.id) && !plan.careful.includes(sheet.id))
        .map((sheet) => ({ id: sheet.id, maxHp: sheet.maxHp, foe: hostileTo(encounter, { kind: "sheet", id: caster.id }, { kind: "sheet", id: sheet.id }) })),
    ];
    const foes = savers.filter((entry) => entry.foe);
    const aimed = foes.filter((entry) => aimedAt.has(entry.id));
    const one = aimed.length ? heightenedOne(aimed, true) : heightenedOne(foes.length ? foes : savers, !caughtByArea);
    return one && heightenedSave(campaign, caster.id).disadvantage ? one : null;
  })();
  // A harmful area that catches anyone but the foe of the caster's duel ends it.
  const duelEnded = plan && !repeating ? duelBroken(campaign, turn.id, plan.caster.id, enemyTargets.map((enemy) => enemy.id)) : null;
  // Enemy saves roll silently from stat blocks; results ride the table.
  for (const [index, enemy] of enemyTargets.entries()) {
    // A Beguiling Arrow's charm ends on its ally's damage or forced save.
    if (charmedCaster) beguilingBroken(campaign.id, charmedCaster.id, enemy.id);
    // The creature's conditions decide the save as a character's would.
    // Stinking Cloud cannot touch a creature immune to poison.
    const untouched = plan ? spellAutoSave(plan.mech, enemy) : null;
    const save = plan?.noSave || untouched
      ? null
      : rollEnemySave(campaign.id, enemy, ability, saveDc, {
          magical: Boolean(plan) || Boolean(enemyUse?.magical),
          // A legendary creature spends a resistance on an area's binding
          // condition, as it would on one cast at it alone (legendary-logic.ts).
          // Proof's spell is not resisted (genre-gh-proof.ts).
          resist: proofUnresisted(
            plan?.conditions.length
              ? bindsWorthResisting(plan.conditions, Boolean(plan.mech?.condition?.endsWith))
              : Boolean(laysCondition) && bindsWorthResisting([laysCondition ?? ""], false),
            plan?.caster,
          ),
          against: plan?.conditions ?? (enemyUse?.condition ? [enemyUse.condition] : laysCondition ? [laysCondition] : []),
          cover: saveCover(enemy.id),
          // The spell's damage types, for a save that leans only against some
          // (Corona of Light: fire and radiant).
          ...(plan ? { damageType: [args.type, plan.secondType ?? plan.mech?.secondType].filter(Boolean).join(", ") } : {}),
          ...(plan ? spellSaveOptions(plan.mech, enemy) : {}),
          ...(heightenedId === enemy.id ? { disadvantage: true } : {}),
          ...(plan ? { record: { turn, save: saveSaid("against", plan.spell) } } : {}),
        });
    const success = untouched ? true : save ? save.success : false;
    const taken = partsTaken(blastFor(index), success ? (halfOnSave ? "half" : "none") : "full");
    const damageTaken = partsTotal(taken);
    const row: Record<string, unknown> = {
      target: enemy.displayName,
      ...(!save ? { noSave: true } : save.autoFailed ? { autoFailed: save.notes.join("; ") } : { save: save.total }),
      success,
      damage: damageTaken,
      ...(heightenedId === enemy.id ? { heightened: HEIGHTENED_LINE } : {}),
    };
    if (save?.legendaryResistance) {
      row.legendaryResistance = `${enemy.displayName} spends a Legendary Resistance: the failed save becomes a success.`;
    }
    let laid: string[] = [];
    if (!success && plan?.conditions.length) {
      // Aura of Courage or Devotion over a creature fighting for the party
      // keeps its condition off (aura.ts).
      const landed = layAreaConditions({ ...plan, conditions: plan.conditions.filter((name) => !allyCreatureConditionAura(campaign.id, enemy, name)) }, enemy.id, { ability, dc: saveDc });
      laid = landed;
      if (landed.length) {
        row.conditionApplied = landed.join(", ");
        publishEncounter(campaign.id);
      }
    }
    if (!success && laysCondition) {
      // Its own immunities, and a petrified creature's to poison.
      const shielded = allyCreatureConditionAura(campaign.id, enemy, laysCondition);
      if (immuneToCondition(enemy, laysCondition)) {
        row.conditionRefused = `${enemy.displayName} is immune to ${laysCondition}.`;
      } else if (shielded) {
        row.conditionRefused = `${shielded} keeps ${laysCondition} off ${enemy.displayName}.`;
      } else {
        const incoming = {
          ...(awayCaster ? { source: awayCaster.id } : {}),
          ...(args.rounds ? { rounds: args.rounds } : { saveEnds: { ability, dc: saveDc } }),
          // A sleep the area lays by name wakes when hurt, as set_condition's
          // does on a creature and as the same area's does on a character.
          ...(wakesOnDamage(laysCondition, enemy.currentHp) ? { endsOnDamage: true } : {}),
        };
        if (layEnemyConditionInstance(campaign, getEnemy(enemy.id) ?? enemy, laysCondition, incoming)) {
          laid = [laysCondition];
          row.conditionApplied = laysCondition;
        }
      }
    }
    if (!success && !plan && enemyUse?.condition) {
      const used = layEnemyUseOnEnemy(campaign, getEnemy(enemy.id) ?? enemy, enemyUse, { ability, dc: saveDc });
      if (used.laid.length) {
        laid = [...laid, ...used.laid];
        row.conditionApplied = laid.join(", ");
      }
      if (used.refused.length) {
        row.conditionRefused = `${enemy.displayName} is immune to ${used.refused.join(" and ")}.`;
      }
    }
    const hpBefore = enemy.currentHp;
    const noteLanded = (applied: Record<string, unknown>) => {
      if (applied.damageNote) {
        row.note = [row.note, applied.damageNote].filter(Boolean).join(" ");
      }
      if (applied.damageByType) {
        row.damageByType = applied.damageByType;
      }
      // `damage` is what the save left, before resistance. Alone it read as
      // what landed: a live model told the table 29 when the goblin lost 19.
      if (typeof applied.damageApplied === "number" && applied.damageApplied !== row.damage) {
        row.damageApplied = applied.damageApplied;
      }
      row.health = applied.health;
      if (applied.dead) {
        row.dead = true;
      }
      // What its fall set off (foe-falls.ts).
      if (fallLines(applied).length) {
        row.subclassFeatures = fallLines(applied);
      }
      encounterOver = { ...encounterOver, ...endingOf(applied) };
    };
    const landing = taken.filter((entry) => entry.amount > 0);
    const [firstPart, secondPart] = landing;
    // A character's spell that hurt the creature: Power Surge reads it
    // (spell-damage-mark.ts).
    if (plan && landing.length) {
      markSpellDamage(campaign.id, plan.caster.id, enemy.id, plan.spell);
    }
    const now = getEnemy(enemy.id) ?? enemy;
    if (firstPart) {
      blasted.push(now);
    }
    if (firstPart && secondPart && now.status === "alive") {
      // Two types are one wound, each meeting its own resistance. Landed one
      // at a time, an enemy concentrating saved twice at the lower DCs.
      noteLanded(
        landTypedParts({
          campaign,
          turn,
          encounter,
          enemy: now,
          parts: landing.map((part) => ({ amount: part.amount, type: part.type ?? "" })),
          sheets,
          sheetsById,
          weapon: { magical: true, ...(plan && elementalAdeptApplies(plan.caster, firstPart.type) ? { ignoreResistanceBy: "Elemental Adept" } : {}) },
          ...(plan && secondPart.type && elementalAdeptApplies(plan.caster, secondPart.type) ? { ignoreTypes: { types: [secondPart.type], by: "Elemental Adept" } } : {}),
          spell: true,
          holdMorale: true,
        }),
      );
    } else if (firstPart && now.status === "alive") {
      noteLanded(
        applyEnemyDamage(
          campaign,
          turn,
          encounter,
          now,
          firstPart.amount,
          sheets,
          sheetsById,
          firstPart.type,
          // An enemy's spell is a spell's damage too (casterEnemyId).
          { holdMorale: true, ...(plan || args.spell ? { magical: true, spell: true, ...(plan && elementalAdeptApplies(plan.caster, firstPart.type) ? { ignoreResistance: true } : {}) } : {}) },
        ),
      );
    }
    // A character's spell killed it: Grim Harvest (ar-ws-harvest.ts).
    const onKill = plan && row.dead ? spellKill(campaign, encounter, enemy, plan.caster.id, { spell: plan.spell, spellLevel: plan.spellLevel, slotLevel: plan.slotLevel }) : [];
    if (onKill.length) {
      row.subclassFeatures = [...fallLines(row), ...onKill];
    }
    // What the failure cost, so legendary_resist can settle it as a success
    // (src/lib/dm/legendary-tools.ts): the conditions and the hit points a
    // success would have spared.
    if (save && !success) {
      const lost = Math.max(0, hpBefore - (getEnemy(enemy.id)?.currentHp ?? hpBefore));
      settleFailedSave(campaign.id, enemy.id, {
        conditions: laid,
        ...(plan ? { spell: plan.spell, source: plan.caster.id } : {}),
        refund: halfOnSave ? lost - Math.floor(lost / 2) : lost,
      });
    }
    // Bestow Curse's necrotic on its caster's spell (src/lib/dm/spell-retort.ts).
    const cursed = plan && damageTaken > 0 && !row.dead ? curseBurn(campaign, turn, enemy.id, plan.caster.id, sheets, sheetsById) : null;
    if (cursed) {
      row.curse = cursed;
    }
    // A push, a lost action, Divine Word's tiers (src/lib/dm/spell-riders.ts).
    if (plan) {
      const effects = afterEnemySave({
        campaign,
        turn,
        mech: plan.mech,
        spell: plan.spell,
        caster: plan.caster,
        enemy,
        saved: success,
        taken: Math.max(0, hpBefore - (getEnemy(enemy.id)?.currentHp ?? hpBefore)),
        dc: saveDc,
        sheets,
        sheetsById,
      });
      if (effects.length) {
        row.effects = effects;
      }
    }
    if (untouched) {
      row.note = untouched;
    }
    results.push(row);
  }

  // The nerve of those the blast left standing (morale.ts), tested once.
  const morale = encounterOver.encounterOver ? null : moraleAfterBlow(campaign, turn, encounter, blasted);
  if (morale) {
    publishEncounter(campaign.id);
  }

  // Character saves use real sheet modifiers and publish dice cards; the
  // damage rides apply_damage so audit, undo, and the death engine apply
  // (src/lib/dm/aoe-characters.ts).
  // The pets it catches: those it was found or said to hold, and with none
  // said, one at the heel of a character it caught, where the placement the
  // call names holds it too and the spell affects its kind. One ridden has
  // no square of its own, and is caught with its rider.
  const atHeel = (refId: string): boolean => {
    const token = map ? getTokenByRef(map.id, refId) : null;
    const ridden = Boolean(token) && token?.refId !== refId;
    const found = (petTargets.length || caughtByArea) && !ridden ? null : petOfRef(refId);
    const leader = found && map ? getTokenByRef(map.id, found.owner.id) : null;
    if (!found || (areaTypes?.length && !areaTypes.some((wanted) => textKey(petCreatureType(found.pet)).includes(textKey(wanted))))) {
      return false;
    }
    if (!token || !leader) {
      return true;
    }
    const held = { id: refId, name: found.pet.name };
    return tilesApart(token, leader) <= 1 && !(laidArea && enemyUse && areaProblem({ encounterId: encounter.id, casterId: enemyUse.enemy.id, casterName: enemyUse.enemy.displayName, label: enemyUse.name, area: laidArea, rangeFeet: null, creatures: [...pcTargets.map((sheet) => ({ id: sheet.id, name: sheet.name })), held], ...zonePlacement(args) }));
  };
  results.push(
    ...aoeOnCharacters({
      campaign,
      turn,
      pcTargets,
      petRefs: petTargets,
      petAtHeel: atHeel,
      plan,
      enemyUse,
      conditionMeta,
      ability,
      dc: saveDc,
      halfOnSave,
      blast,
      total,
      type: args.type,
      spell: args.spell,
      reason: args.reason,
      sheets,
      sheetsById,
      coverOf: saveCover,
      heightenedId,
      named: laysCondition ? { condition: laysCondition, rounds: args.rounds } : null,
    }),
  );

  for (const refId of echoesCaught) {
    const echo = echoAreaSave(campaign, turn, refId, { ability, dc: saveDc, damage: total, halfOnSave, label: args.spell ?? "the area", from: args.spell ? (enemyUse?.name ? actionUsed({ name: args.spell }) : spellUsed(args.spell)) : effectUsed("the_area") });
    if (echo) results.push(echo);
  }

  // Sleet Storm: whoever concentrates in it saves or loses the spell.
  const shaken = plan
    ? concentrationShaken(campaign, turn, plan.mech, saveDc, { enemies: enemyTargets, characters: pcTargets.filter((sheet) => !plan?.sculpted.includes(sheet.id)) })
    : [];

  // Casting an area spell is the character's action, not their whole turn:
  // a caster a person plays, a commanded companion included, may still move
  // or use a bonus action, so only end_turn advances past them (issue 761).
  // A companion the GM plays resolves here so the auto-act backstop cannot
  // act it a second time.
  if (args.casterCharacterId) {
    const caster = resolveSheetRef(args.casterCharacterId, sheets, sheetsById);
    if (caster?.isCompanion && !commanderOf(campaign, caster) && !turn.resolvedCharacterIds.includes(caster.id)) {
      turn.resolvedCharacterIds.push(caster.id);
    }
  }

  // An enemy ability's condition (Frightful Presence, Wing Attack's prone)
  // lands on each character who failed, tied to the creature so it ends
  // with it; a repeatable save re-rolls each round.
  // The conditions listed with it and one a failure by a margin adds land
  // the same way (cast-at-player.ts layFailedSaveExtras).
  if (enemyUse?.condition || enemyUse?.failBy || enemyUse?.strain) {
    for (const sheet of pcTargets) {
      const row = results.find((entry) => entry.target === sheet.name);
      const standing = getSheetById(sheet.id);
      if (!row || row.success || !standing || standing.currentHp <= 0) {
        continue;
      }
      const reason = `${enemyUse.enemy.displayName}'s ${enemyUse.name}`;
      const timing = { rounds: enemyUse.rounds, saveEnds: Boolean(enemyUse.saveEnds) };
      const applied = enemyUse.condition
        ? layEnemyCondition(campaign, turn, sheet, enemyUse, enemyUse.condition, { ability, dc: saveDc }, timing, reason, sheets, sheetsById)
        : null;
      const extras = enemyUse.fromBlock
        ? layFailedSaveExtras(campaign, turn, sheet, enemyUse, { ability, dc: saveDc, total: typeof row.save === "number" ? row.save : null }, timing, reason, sheets, sheetsById)
        : [];
      const landed = [
        ...(applied && !("error" in applied) && enemyUse.condition ? [enemyUse.condition, ...(Array.isArray(applied.alsoApplied) ? applied.alsoApplied : [])] : []),
        ...extras,
      ];
      if (landed.length) {
        row.conditionApplied = landed.join(", ");
      }
      if (applied && "error" in applied) {
        row.conditionRefused = String(applied.error);
      }
    }
  }
  // A condition the caller named lands on each character who failed as an
  // enemy's would, timed or ended by a save each turn (cast-at-player.ts).
  if (laysCondition) {
    for (const sheet of pcTargets) {
      const row = results.find((entry) => entry.target === sheet.name);
      const standing = getSheetById(sheet.id);
      if (!row || row.success || !standing || standing.currentHp <= 0) {
        continue;
      }
      const applied = layEnemyCondition(campaign, turn, sheet, null, laysCondition, { ability, dc: saveDc }, { rounds: args.rounds, saveEnds: !args.rounds }, args.reason || "the effect", sheets, sheetsById);
      if ("error" in applied) {
        row.conditionRefused = String(applied.error);
      } else {
        row.conditionApplied = laysCondition;
      }
    }
  }
  // An enemy caster's concentration spell (Web, Cloud of Daggers) is
  // tracked so damage to the caster can end the effect.
  const enemyConcentration =
    trackEnemyConcentration(campaign, args.casterEnemyId, enemyUse?.spell ?? args.spell) ??
    (enemyUse && args.spell ? holdEnemyAreaConcentration(campaign, enemyUse.enemy.id, enemyUse.name) : null);
  // The spell's area on the board, where it was cast (src/lib/dm/zone-cast.ts).
  const areaCaster = plan ? { kind: "pc" as const, id: plan.caster.id, name: plan.caster.name } : enemyUse && args.spell ? { kind: "enemy" as const, id: enemyUse.enemy.id, name: enemyUse.enemy.displayName } : null;
  // A held area coming again stays where it is, or moves as its spell
  // moves it; it is laid around the creatures caught only when it is cast.
  const area = zoneMove && "move" in zoneMove && charmedCaster
    ? commitZoneMove(encounter, charmedCaster, zoneMove.move)
    : areaCaster ? placeSpellZone(campaign, { spell: plan?.spell ?? enemyUse?.name ?? "", runsAs: plan?.runsAs, caster: areaCaster, slotLevel: plan?.slotLevel, dc: saveDc, caught: [...enemyTargets.map((enemy) => enemy.id), ...pcTargets.map((sheet) => sheet.id)], repeat: Boolean(repeating), ...(plan && !repeating ? { heightened: heightenedSave(campaign, plan.caster.id).disadvantage, paidBy: plan.caster } : {}), ...zonePlacement(args) }) : null;
  // This turn's strike of a recurring area, cast or come again.
  if (plan?.mech?.repeat === "free") {
    markRepeatStruck(campaign, plan.spell, plan.caster.id, [...enemyTargets.map((enemy) => enemy.id), ...pcTargets.map((sheet) => sheet.id)]);
  }

  publishResolvedAreaFx(campaign.id, areaFx, results, halfOnSave, args.type);

  return {
    ok: true,
    ...(plan ? { spell: plan.spell, caster: plan.caster.name } : {}),
    ...(plan?.counterspell ? { counterspell: plan.counterspell } : {}),
    ...(wrathNote ? { destructiveWrath: wrathNote } : {}),
    ...(empoweredNote ? { empowered: empoweredNote } : {}),
    ...(bombardNote ? { spellBombardment: bombardNote } : {}),
    ...(plan?.mech?.note ? { spellNote: plan.mech.note } : {}),
    ...(shaken.length ? { concentration: shaken } : {}),
    damageRolled: total,
    dc: saveDc,
    saveAbility: ability,
    halfOnSave,
    results,
    ...(corrections.length ? { corrected: corrections } : {}),
    ...(duelEnded ? { duelEnded } : {}),
    ...(unmatched.length ? { unmatchedTargets: unmatched } : {}),
    ...(skippedDead.length ? { skippedDead } : {}),
    ...(enemyConcentration ? { enemyConcentration } : {}),
    ...(area ? { area } : {}),
    ...(beyondReach.length ? { outOfReach: `${beyondReach.join(", ")} ${beyondReach.length === 1 ? "is" : "are"} off the Material Plane; the spell does not touch them.` } : {}),
    ...(shielded.length ? { noEffect: shielded.join(" ") } : {}),
    // The second save the same use forces (src/lib/dm/ability-entries.ts).
    ...(enemyUse?.followUp
      ? { next: `${enemyUse.name} also forces a second save on the creatures its text names: resolve it with aoe_damage or cast_at_player, casterEnemyId ${enemyUse.enemy.id} and enemyAbility "${enemyUse.followUp}".` }
      : {}),
    ...(morale ? { morale } : {}),
    ...encounterOver,
  };
}
