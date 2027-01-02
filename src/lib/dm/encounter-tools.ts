import { layMindsOnRow } from "@/lib/dm/mind-hold";
import { fitWords } from "@/lib/srd/encounter-math";
import { takeSettledLines } from "@/lib/dm/after-roll-settle";
import { dominationOrderOf, otherSide } from "@/lib/dm/combat-sides-logic";
import { FIGHT_CAST_NOTE } from "@/lib/dm/foe-carry-logic";
import { layStandingWards } from "@/lib/dm/genre-gh-wards";
import { hiddenNow } from "@/lib/dm/board-hidden";
import { cannotBeSurprised } from "@/lib/dm/surprise-guard";
import { allyRowIds, resolveCombatant, sheetsOnSide, sideOf, standingOn, type Combatant } from "@/lib/dm/combatant";
import { attacksLeft, budgetApplies, type TurnBudget } from "@/lib/dm/action-budget";
import { turnStillOwes } from "@/lib/dm/turn-budget";
import { turnAllSpent } from "@/lib/dm/turn-spent";
import { resolveTargetFoe, sheetFoeView } from "@/lib/dm/sheet-foe";
import { lashOutTarget } from "@/lib/dm/confusion";
import type { SystemGlyph } from "@/lib/system-glyphs";
import { holdsOn } from "@/lib/dm/vitals-logic";
import { fieldedSheets } from "@/lib/dm/roster";
import { atTheFight, behindDoor, resolveAwayNames, withFollowers } from "@/lib/dm/fight-away-logic";
import { elsewhereBySheet } from "@/lib/dm/party-split";
import { arriveAtFight, comeThroughDoor } from "@/lib/dm/fight-away";
import { creatureTypeOf } from "@/lib/bestiary/creature-type";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { sceneIds } from "@/lib/ambience/catalog";
import { getClock, setTravelPace } from "@/lib/db/clock";
import { z } from "zod";
import {
  getCampaignById,
  latestSeq,
  listMembers,
  setFloor,
  getFloor,
  combatOwnsFloor,
  staleFightFloor,
  campaignSeats,
  type Campaign,
  type Floor,
  type InitiativeFloor,
} from "@/lib/db/campaigns";
import {
  fightNow,
  createEncounter,
  endEncounter,
  getActiveEncounter,
  getEnemy,
  getLatestEndedEncounter,
  insertEnemy,
  listEnemies,
  saveEncounter,
  type Encounter,
  type EncounterEnemy,
  orderEntryId,
  type OrderEntry,
  setEncounterAway,
  setEncounterEndReason,
} from "@/lib/db/encounters";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { feralInstinctOpening } from "@/lib/dm/mt-srd-barbarian";
import { getRoll } from "@/lib/db/rolls";
import { recordRoll } from "@/lib/dm/roll-record";
import { initiativeParts } from "@/lib/roll-parts";
import { getLatestDmMessage, insertCampaignMessage, listRecentMessages } from "@/lib/db/messages";
import { getDmStatus } from "@/lib/dm/status";
import { turnRequested } from "@/lib/dm/turn-requested";
import { endTurnAnsweringLine, ownLineWaiting } from "@/lib/dm/own-line-waits-logic";
import { turnEndLine, type TurnEndReason } from "@/lib/dm/turn-end-reason-logic";
import { keepDeeds } from "@/lib/dm/fight-deeds";
import { keptDeed, keptForGm, keptForTable } from "@/lib/dm/kept-deeds";
import { alliesFieldedNote, behindDoorLine, behindDoorNote, alliesHandedLine, allyHoldsLine, foeEndTurnRefusal, outOfOrderLine, awayNpcsArrive, notAtFightLine, takesPlaceLine } from "@/lib/dm/ally-turn-logic";
import { getNpcById, listNpcs } from "@/lib/db/npcs";
import { guessedPeople } from "@/lib/dm/npc-creature";
import { closeStandInTurn, getDmTurn, listOpenPendingRolls, listPendingForTurn, openStandInTurn, saveDmTurn, setPendingAttack, type DmTurn } from "@/lib/db/dm-turns";
import { currentTurnId, runInTurnScope } from "@/lib/dm/job-control";
import { endTurnToolLine, endTurnWaitsLine, attackRollWithPlayer } from "@/lib/dm/open-roll-logic";
import { rollExpression } from "@/lib/dice";
import { publishPersisted, publishWithSeq } from "@/lib/events";
import { computeSheetDerived } from "@/lib/srd";
import { fitStandIns, fittedLine, hostilesNotIn, unknownMonsterRefusal } from "@/lib/dm/cast-foes";
import { smallerRoster } from "@/lib/dm/foe-fit-logic";
import { fightOverRefusal, noFightRefusal } from "@/lib/dm/cast-foes-scene";
import { notInFightLine } from "@/lib/dm/cast-foes-logic";
import { repeatedWave } from "@/lib/dm/repeated-wave";
import { fightingParty, keepThePeople, MAX_COMBATANTS, rosterBudget } from "@/lib/dm/party-budget";
import { suggestEnemies } from "@/lib/bestiary";
import { paintFightingCast } from "@/lib/dm/fight-portraits";
import { arrivalSounds, carriedIndexes, enemyRequestSchema, enterHidden, fieldedCopies, fieldedStats, fitFoe, groupInitiatives, ledIndexes, pairLine, resolveEnemyRequests, UNSEEN_SPAWN_NOTE } from "@/lib/dm/encounter-spawn";
import { linkPairs, onOwnToken, seatFreedMounts, takingOwnTurn, unseatLedMounts } from "@/lib/dm/enemy-riders";
import { doubleInRoster } from "@/lib/dm/one-body";
import { arrivalsFor, unknownReturning } from "@/lib/dm/foe-return";
import { fieldPartyNpcs, partyNpcRows } from "@/lib/dm/party-npcs-fight";
import { foeHealth, isKnockedOut } from "@/lib/dm/knockout";
import { BUILDING_SIDES, MAX_OPENINGS, holdsBuilding } from "@/lib/battlemap/building";
import { fieldSheetFoes, sheetFoeIds, turnedFoes } from "@/lib/dm/sheet-foes";
import { askShares, conductGate } from "@/lib/dm/party-conduct";
import { registerFightStarter } from "@/lib/dm/turncoat";
import { askThoseTheOpeningLeft } from "@/lib/dm/fight-opening-ask";
import { releaseGrapplesHeldByAny } from "@/lib/dm/grapple";
import { hasHumanDm } from "@/lib/dm/viewer";
import { talkingFeet } from "@/lib/dm/talking-distance";
import { leavesBe } from "@/lib/dm/wits";
import { askedForTheRest, foesFartherOff, foesLeftOut, leftOutNote, leftOutRefusal } from "@/lib/dm/foes-farther-logic";
import { carryHides, decideAmbush, heroesInHiding, readyForTheFight, rollOpeningInitiative, rollUnseen } from "@/lib/dm/encounter-open";
import { textKey } from "@/lib/language/text-logic";
import { sceneFromWord } from "@/lib/dm/scene-word-logic";
import { heldRollUserIds, seatHolds } from "@/lib/dice/held-rolls";
import {
  advanceOrder,
  buildOrder,
  nameArrivals,
  passWaits,
  resolveEncounterOutcome,
  spliceIntoOrder,
  withoutReflexTurns,
  withReflexTurns,
} from "@/lib/dm/encounter-logic";
import { holdsThiefsReflexes } from "@/lib/dm/bonus-routes";
import {
  actingCombatantId,
  canEnemyAct,
  enemyActedThisRound,
  markEnemyActed,
  oweEnemiesAnAction,
} from "@/lib/dm/can-act";
import { characterInitiativeExpression } from "@/lib/dm/contest-roll";
import { followCombatAmbience } from "@/lib/dm/ambience-tools";
import {
  createBattleMapForEncounter,
  handleMoveToken,
  handleSetMovement,
  handleTeleportToken,
  moveTokenTool,
  publishBattleMapUpdate,
  setMovementTool,
} from "@/lib/dm/map-tools";
import {
  applyEnemyDamage,
  finishEncounter,
  publishEncounter,
  resolveEnemyRef,
  unknownEnemyRef,
} from "@/lib/dm/enemy-damage";
import { enemyFalls } from "@/lib/dm/enemy-fall";
import { rallyTurn } from "@/lib/dm/rally-turn";
import { potionTurn } from "@/lib/dm/carried";
import { fieldRolledItems } from "@/lib/dm/rolled-items";
import { searchTurn } from "@/lib/dm/enemy-search-turn";
import { enemyCallOutOfTurn, enemyTurnRefusal, onItsOwnTurn } from "@/lib/dm/enemy-turn-order";
import { forgetEnemyTurns } from "@/lib/dm/enemy-turn-logic";
import { approachTurn, fleeTurn } from "@/lib/dm/enemy-flight";
import { brokenTurn } from "@/lib/dm/morale-turn";
import { rankFoes } from "@/lib/dm/wits-turn";
import { settleFinding } from "@/lib/dm/enemy-found";
import { sightedLine } from "@/lib/dm/enemy-found-logic";
import { playStandInSpecial } from "@/lib/dm/enemy-special";
import { characterCallUnasked, playerEndsTurnInWords, sentMeanwhile } from "@/lib/dm/player-word";
import {
  applyExtraEncounterCall,
  EXTRA_ENCOUNTER_TOOL_NAMES,
  extraEncounterTools,
} from "@/lib/dm/encounter-tools-extra";
import { handlePcAttack, PC_ATTACK_PARKED, pcAttackTool } from "@/lib/dm/pc-attack";
import { handlePcAttackParts } from "@/lib/dm/pc-attack-parts";
import { companionShot, endTurnAsked } from "@/lib/dm/pc-attack-approach";
import { backstopAttack, handleEnemyAttack } from "@/lib/dm/enemy-attack";
import { landWaits } from "@/lib/dm/retort-wait";
import { isCompanionUserId } from "@/lib/db/users";
import { aiPlaysSheet, commanderOf, dmPlaysTurn, dominatedRefusal, turnUserId, gmCompanionTurn } from "@/lib/dm/companion-command";
import { setInitiativeFloor } from "@/lib/dm/initiative-floor";
import { wakeDm } from "@/lib/dm/wake";
import { resolveSheetRef, unknownSheetRef } from "@/lib/dm/rolls";
import {
  castAtEnemyTool,
  castAtPlayerTool,
  handleCastAtPlayer,
} from "@/lib/dm/cast-tools";
import {
  ACTION_TOOL_NAMES,
  actionTools,
  handleTakeAction,
  handleUseReaction,
} from "@/lib/dm/action-tools";
import { incapacitatedBy, isIncapacitated } from "@/lib/dm/condition-logic";
import { spellTurnHold } from "@/lib/srd/condition-effect-queries";
import { aimLine, attackLine, attackStopOf, standStillLine, stillFromStop, tableName, type StandStill } from "@/lib/dm/turn-lines-logic";
import { endTurnSaves, tickEncounterConditions } from "@/lib/dm/condition-tick";
import { endTurns } from "@/lib/dm/turn-end";
import { isHeldPark, registerNamedHeldRunner, runHeld } from "@/lib/dm/held-call";
import { BACKSTOP_CALL, backstopWaiting } from "@/lib/dm/backstop-calls";
import { beginFirstTurns, beginTurnsOf, carryStoredSaves, costLostTurns, keepingReactions } from "@/lib/dm/turns-begin";
import { castingTurnBudget } from "@/lib/dm/long-casting";
import { endEncounterTool, endTurnTool, enemyAttackTool, startEncounterTool, type ToolDef } from "@/lib/dm/encounter-tool-defs";
import { RUN_PREPARED_ENCOUNTER, runPreparedEncounter } from "@/lib/dm/prepared-encounter-tool";
import { asEventTurn, fireFightEvents } from "@/lib/dm/fight-events";
import { proneRiders, settleProneRiders } from "@/lib/dm/mount-thrown";
import { pronePairs, settleEnemyRiders } from "@/lib/dm/enemy-rider-falls";
import { settleMovedRiders } from "@/lib/dm/mount-tools";
import { onFoot, riderCarriedBy, takesOwnTurn } from "@/lib/dm/mount-link";
import { rollDeathSave } from "@/lib/dm/death";
import { risesWithVengeance } from "@/lib/dm/searing-vengeance";
import { getBattleMapForEncounter, getTokenByRef, listHiddenRefIds, resetRoundBudgets, resetTurnBudgets } from "@/lib/db/battle-maps";
import { tilesApart } from "@/lib/dm/board-reach";

import { initLegendaryPools } from "@/lib/dm/legendary-tools";
import { LEGENDARY_NOTE, legendaryOfferLine, openLegendaryOffer, spendLegendaryLeft } from "@/lib/dm/legendary-offer";
import { settleLegendaryFollowUp } from "@/lib/dm/legendary-purchase";
import { outOfOrder, seatRecovered, takeSeat } from "@/lib/dm/turn-seats";
import { keepsAside, lairCountPassed } from "@/lib/dm/legendary-logic";
import { publishTitleCard } from "@/lib/dm/scene-state";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { handleCastAtEnemyTargets } from "@/lib/dm/cast-at-enemy-targets";
import { beginHeldTurn, enemiesAhead, enemiesAheadOf, startHeldTurn } from "@/lib/dm/held-turn";
import { heldMoveLine, holdMoveForWatch } from "@/lib/dm/turn-hold";
import { sweepSummons } from "@/lib/dm/summon-store";
import { endConcentrationOnFadedSummons } from "@/lib/dm/concentration-upkeep";
import { afflictionsAtCombatStart } from "@/lib/dm/afflictions";
import { ENEMY_TURNS_CUE, enemiesDue, enemiesOwedTurn, holdForEnemies, noteLostTurns, personRunsTable, settleDue } from "@/lib/dm/enemies-due";
import { closeHitsAtTurnEnd } from "@/lib/dm/last-hit";
import { recordEnemyTurnEnds } from "@/lib/dm/last-save";
import { approachForCompanion } from "@/lib/dm/companion-approach";
import { tacticsLine } from "@/lib/dm/tactics-logic";
import { toolError, badArguments, type ToolError, type ToolResult } from "@/lib/dm/tool-errors";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { swallowTurnEnd } from "@/lib/dm/swallow";
import { beamTurnEnd } from "@/lib/dm/witch-bolt";
import { actorOfCall, withActor } from "@/lib/dm/acting-party";
import { takeToTheRoad } from "@/lib/dm/on-the-road";

// Server-authoritative combat: enemies spawn from real stat blocks, their
// HP changes only through these tools, and the initiative pointer is moved
// by the server (finalize/lead skip), never by the model.

export const ENCOUNTER_TOOL_NAMES = [
  "start_encounter",
  // A prepared fight started by name (src/lib/dm/prepared-encounter-tool.ts),
  // offered by the turn only when the table has one ready (#154).
  RUN_PREPARED_ENCOUNTER,
  "pc_attack",
  "cast_at_enemy",
  "cast_at_player",
  "damage_enemy",
  "enemy_attack",
  "move_token",
  "teleport_token",
  "set_movement",
  "end_turn",
  "end_encounter",
  ...EXTRA_ENCOUNTER_TOOL_NAMES,
  ...ACTION_TOOL_NAMES,
];

export const ENCOUNTER_CAP_PER_TURN = 12;
export const ENCOUNTER_CAP_REFUSAL: ToolError = { error: "Encounter action limit reached for this turn.", refused: "limit" };

export function encounterTools(hasActiveEncounter: boolean): ToolDef[] {
  return hasActiveEncounter
    ? [
        pcAttackTool,
        castAtEnemyTool,
        castAtPlayerTool,
        enemyAttackTool,
        moveTokenTool,
        setMovementTool,
        endTurnTool,
        endEncounterTool,
        ...extraEncounterTools,
        ...actionTools,
      ]
    : [startEncounterTool];
}

function crLabel(cr: number): string {
  if (cr === 0.125) return "1/8";
  if (cr === 0.25) return "1/4";
  if (cr === 0.5) return "1/2";
  return String(cr);
}

// ---- start_encounter ----


// Who is not at this fight. A weak caller's one string ("Alice" or "Alice,
// Bob") counts as the list; any other shape is refused, because dropping it
// would stage the very character the GM just said is not there.
const namesArg = z.preprocess((value) => (value === null ? undefined : typeof value === "string" ? [value] : value), z.array(z.string().max(200)).max(40).optional());
const absentArg = {
  absent: namesArg,
  // And who is at it, behind a door they can open (fight-away-logic.ts).
  behindDoor: namesArg,
};

// The party inside a building, the enemies outside (issue 743). Unlike the
// fields below, a wrong shape here is refused rather than read as none: a fight
// the story set behind walls would open on a meadow and nobody would be told.
// Null alone is how a weak caller leaves a field out.
const buildingArgSchema = z.preprocess(
  (value) => (value === null ? undefined : value),
  z.object({
    enemySide: z.enum(BUILDING_SIDES),
    openings: z.number().int().min(1).max(MAX_OPENINGS).nullish(),
    outside: z.preprocess((value) => (typeof value === "string" ? [value] : value), z.array(z.string().max(200)).max(40).nullish()),
  }).strict().optional(),
);

const startArgsSchema = z.object({
  enemies: z.array(enemyRequestSchema).min(1).max(8),
  summary: z.string().optional(),
  ...absentArg,
  // A side that is not one of these ("none", "both" from a weak caller) is
  // the same as none given: Qwen3.5 9B sent ambush "none" twice and the
  // whole fight was refused.
  surprised: z.preprocess((value) => (value === "none" || value === "enemies" || value === "party" ? value : undefined), z.enum(["none", "enemies", "party"]).optional()),
  ambush: z.preprocess((value) => (value === "enemies" || value === "party" ? value : undefined), z.enum(["enemies", "party"]).optional()),
  // Heroes who were ready before the fight began (encounter-open.ts
  // readyForTheFight). Anything that is no list of names is none given.
  readied: z.preprocess((value) => (Array.isArray(value) ? value.filter((entry) => typeof entry === "string").slice(0, 12) : undefined), z.array(z.string()).optional()),
  // Heroes no enemy has noticed as it opens, and heroes who stand farther off
  // than the rest: read from the story by the app (fight-placement-logic.ts
  // withPlacement), and in no tool's definition.
  unseen: z.array(z.string()).max(40).optional().catch(undefined),
  farther: z.array(z.object({ who: z.string(), feet: z.number().min(5).max(600) })).max(40).optional().catch(undefined),
  // Heroes noticed since they hid, and the enemies as the story counts them.
  noticed: z.array(z.string()).max(40).optional().catch(undefined),
  foeGroups: z.array(z.object({ who: z.string(), count: z.number().int().min(1).max(20) })).max(6).optional().catch(undefined),
  // Whoever stands away from the rest of the party, a hero or an NPC beside it.
  onTheirOwn: z.array(z.object({ who: z.string(), others: z.number().min(5).max(600).nullable(), foes: z.number().min(5).max(600).nullable() })).max(40).optional().catch(undefined),
  // And enemies well behind the nearest ones (foes-farther-logic.ts).
  foesFarther: z.array(z.object({ who: z.string(), count: z.number().int().min(1).optional(), feet: z.number().min(5).max(600) })).max(6).optional().catch(undefined),
  // How the words have the enemies lit (fight-light.ts).
  foeLight: z.enum(["bright", "dim", "dark"]).optional().catch(undefined),
  // A place the words make cramped or vast (battlemap/generate.ts boardForOpening).
  room: z.enum(["small", "large"]).optional().catch(undefined),
  scene: z.string().max(40).optional(),
  // Feet between the party and the nearest enemy as the fight opens. A
  // value that is no distance (null, "", 0 from a weak tool caller) is the
  // same as none given, never a reason to refuse the fight.
  distanceFeet: z.preprocess((value) => {
    const feet = Number(value);
    return value !== null && Number.isFinite(feet) && feet >= 5 ? Math.min(feet, 600) : undefined;
  }, z.number().optional()),
  lair: z.boolean().optional(),
  // Where the enemy comes from against the party's travel formation (issue
  // 230): ahead puts its front nearest them, behind its rear. Anything else
  // a weak caller sends reads as ahead.
  from: z.preprocess((value) => (value === "behind" || value === "ahead" ? value : undefined), z.enum(["ahead", "behind"]).optional()),
  building: buildingArgSchema,
});

// Accepts the documented {enemies:[...]} shape, or flat monster/name/count
// keys (the textual-salvage path cannot produce arrays). A refusal names the
// fields the documented shape rejected, so the next call can fix them.
function parseStartArgs(rawArguments: string): { args: z.infer<typeof startArgsSchema> } | { fields: string[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(rawArguments || "{}");
  } catch {
    return { fields: [] };
  }
  const nested = startArgsSchema.safeParse(raw);
  if (nested.success) {
    return { args: nested.data };
  }
  const flat = enemyRequestSchema
    .extend({ summary: z.string().optional(), ...absentArg, building: buildingArgSchema })
    .safeParse(raw);
  if (flat.success) {
    // Every field an enemy takes, so one added to enemyRequestSchema (a
    // race, a gender) is not dropped from a weak model's flat call; and every
    // field of the fight, an ambush or a distance beside the monster too.
    const { summary, absent, behindDoor: atDoor, building, ...enemy } = flat.data;
    const whole = startArgsSchema.safeParse({ ...(raw as object), enemies: [enemy] });
    return { args: whole.success ? whole.data : { enemies: [enemy], summary, absent, behindDoor: atDoor, building } };
  }
  return { fields: [...new Set(nested.error.issues.map((issue) => issue.path.join(".")).filter(Boolean))] };
}

function suggestionLines(campaign: Campaign, sheets: CharacterSheet[]): string {
  return suggestEnemies(campaign.gameSettings, sheets.map((sheet) => sheet.level), 5)
    .map((entry) => `${entry.slug} as "${entry.name}" (CR ${crLabel(entry.cr)})`)
    .join(", ");
}

function handleStartEncounter(
  campaign: Campaign,
  rawArguments: string,
  sheets: CharacterSheet[],
  // The AI's fight opens with its initiative rolled (the server rolls every
  // character it rolls for); a person's fight is asked for its rolls by the
  // console's façade (src/lib/dm/initiative-ask.ts), on the person's turn.
  actor: DmTurn["actor"] = "human_dm",
  // A fight a person prepared (prepared-encounter-tool.ts): its roster is
  // theirs, and is never taken for the last wave come again.
  prepared = false,
  // What the calls of this turn have been answered so far.
  answered: readonly unknown[] = [],
): ToolResult {
  const parsed = parseStartArgs(rawArguments);
  if (!("args" in parsed)) {
    return {
      error: `Invalid start_encounter arguments${parsed.fields.length ? ` (fix or leave out: ${parsed.fields.join(", ")})` : ""}. Send {"enemies":[{"monster":"goblin","count":3}],"summary":"..."}.${parsed.fields.some((field) => field.split(".")[0] === "absent") ? ' absent is a list of character names: {"absent":["Alice","Bob"]}. No fight was started.' : ""}${parsed.fields.some((field) => field.split(".")[0] === "building") ? ` building takes {"enemySide":"north","openings":2}: enemySide is north, east, south or west, openings is 1 to ${MAX_OPENINGS}, outside is a list of names. No fight was started.` : ""}`,
      retry: true,
    };
  }
  const args = parsed.args;
  // A word that is no scene never refuses the fight (scene-word-logic.ts).
  const sceneRead = sceneFromWord(args.scene, sceneIds());
  args.scene = sceneRead.scene;
  if (args.building && args.scene !== undefined && !holdsBuilding(args.scene)) {
    return {
      error: `A building is drawn on outdoor ground, and scene "${args.scene}" is already indoors or underground. Leave scene out, or name the ground outside the building.`,
      retry: true,
    };
  }
  if (getActiveEncounter(campaign.id)) {
    return {
      error:
        "An encounter is already active. Use apply_damage and enemy_attack, or end_encounter first.",
      retry: true,
    };
  }
  if (!sheets.length) {
    return { error: "No party characters to fight.", retry: true };
  }
  // The dead roll no initiative (recordInitiativeRoll), so with nobody alive
  // the order would never be collected.
  if (!fieldedSheets(campaign, sheets).some((sheet) => !sheet.deathSaves?.dead)) {
    return { error: "Every character in the party is dead: there is nobody to fight.", retry: true };
  }

  // Resolve every requested enemy before creating anything.
  const outcome = resolveEnemyRequests(campaign.gameSettings, args.enemies, spellAuthorsFor(campaign), campaign.id);
  const double = doubleInRoster(campaign, outcome);
  if (double) {
    return double;
  }
  if ("unknownMonster" in outcome) {
    return unknownMonsterRefusal(campaign, outcome.unknownMonster, args.enemies, fightingParty(campaign, sheets).map((sheet) => sheet.level), `Good blocks for this world: ${suggestionLines(campaign, sheets)}.`);
  }
  if ("unknownReturning" in outcome) {
    return unknownReturning(campaign.id, outcome.unknownReturning);
  }
  if ("badMount" in outcome) {
    return { error: `${outcome.badMount} No fight was started.`, refused: "rules" };
  }
  const resolved = outcome.resolved;
  // The AI's alone to be sent back: a person who runs another two rats at
  // the party means to (issue 1567).
  const again = actor === "ai" && !prepared ? repeatedWave(campaign, resolved, args.summary ?? "") : null;
  if (again && "refused" in again) {
    return again.refused;
  }
  // A character named as a foe fights as its own sheet (issue 503,
  // src/lib/dm/sheet-foes.ts): no enemy row, and not one of the party.
  const rows = resolved.filter((entry) => !entry.sheetFoe);
  // A creature from an earlier fight comes back as that fight left it:
  // hurt, still knocked out, worth only what it did not pay (issue #667).
  const arrivals = arrivalsFor(campaign, rows, null);
  if ("error" in arrivals) {
    return arrivals;
  }
  // One still lying knocked out is on the board but not in the fight: it
  // takes no place under the cap and costs nothing in the budget.
  const standingRoster = resolved.filter((entry) => {
    const rowIndex = rows.indexOf(entry);
    return rowIndex < 0 || !arrivals.carries[rowIndex]?.knockedOut;
  });
  if (!standingRoster.length) {
    return { error: "Every foe named is still lying knocked out from the last fight: there is nobody standing to fight.", refused: "rules" };
  }
  // A controlled mount takes no turn, so it is no combatant under the cap
  // (issue 1055, ruling 3).
  if (standingRoster.filter((entry) => !entry.led).length > MAX_COMBATANTS) {
    return { error: `Too many enemies; keep encounters to ${MAX_COMBATANTS} combatants or fewer.`, retry: true };
  }
  const named = resolved.flatMap((entry) => (entry.sheetFoe ? [entry.sheetFoe] : []));
  const namedIds = sheetFoeIds(named);
  const foes = [...named, ...turnedFoes(campaign.id).filter((foe) => foe.kind === "turned" && !namedIds.has(foe.sheetId))];
  const turnedIds = sheetFoeIds(foes);
  sheets = sheets.filter((sheet) => !turnedIds.has(sheet.id));
  // An NPC who goes with the party is as absent as a character can be (issue
  // 1787): one in the cellar was on the board and struck through the floor.
  const cast = listNpcs(campaign.id).filter((npc) => !npc.archived && !npc.companionSheetId);
  const away = resolveAwayNames(args.absent ?? [], sheets, cast);
  if ("error" in away) {
    return { error: away.error, retry: true };
  }
  // A shut door they can open keeps nobody out of the order (issue 740), so
  // one named here is no absentee, whatever `absent` says of them too.
  const atDoor = resolveAwayNames(args.behindDoor ?? [], sheets, cast, "behindDoor");
  if ("error" in atDoor) {
    return { error: atDoor.error, retry: true };
  }
  const awayNpcs = cast.filter((npc) => away.ids.includes(npc.id) && !atDoor.ids.includes(npc.id));
  // Whoever is elsewhere while the party is split up is not at it either
  // (issue 951), named in `absent` or not: the fight is where the scene is.
  const elsewhere = [...elsewhereBySheet(campaign.id, sheets).keys()];
  const awayIds = withFollowers([...new Set([...away.ids.filter((id) => !atDoor.ids.includes(id)), ...elsewhere])], sheets);
  const awaySheets = sheets.filter((sheet) => awayIds.includes(sheet.id));
  // A creature carrying a rider as a controlled mount fights under them; an
  // independent one rolls its own initiative (mount-link.ts takesOwnTurn).
  sheets = takesOwnTurn(campaign.id, sheets.filter((sheet) => !awayIds.includes(sheet.id)));
  // Nobody left would roll, so the order would never close.
  if (awayIds.length && !fightingParty(campaign, sheets).length) {
    return {
      error: "Every character who could fight is listed in absent, so nobody is at this fight and none was started. absent is for those shut off from the foes with no way through, or far from them: whoever faces the foes is not.",
      retry: true,
    };
  }
  // Who stands outside the building with the enemies, the walls between them
  // and the rest (issue 1787).
  const outsideNames = resolveAwayNames(args.building?.outside ?? [], [...sheets, ...awaySheets], cast, "building outside");
  if ("error" in outsideNames) {
    return { error: outsideNames.error, retry: true };
  }
  const outsideIds = new Set(outsideNames.ids);
  if (outsideIds.size && !fightingParty(campaign, sheets).some((sheet) => !outsideIds.has(sheet.id))) {
    return {
      error: "Everyone who fights is listed in building outside, so nobody is in the building. Leave building out for a fight in the open. No fight was started.",
      retry: true,
    };
  }
  // Those who come through a door on their own turn. With nobody else there
  // to face the foes the door is the fight's own way in, and they stand at it.
  const behind = new Set(withFollowers(atDoor.ids, sheets).filter((id) => !awayIds.includes(id) && !outsideIds.has(id)));
  if (!fightingParty(campaign, sheets).some((sheet) => !behind.has(sheet.id))) {
    behind.clear();
  }

  // 5e budget check: refuse fights the party cannot plausibly survive,
  // measured against the characters who fight it (src/lib/dm/party-budget.ts):
  // the dead and a player's benched characters do not.
  const partyLevels = fightingParty(campaign, sheets).map((sheet) => sheet.level);
  fitStandIns(campaign, partyLevels, standingRoster);
  const { evaluation, ceiling, stagedXp, tooDeadly } = rosterBudget(campaign, partyLevels, standingRoster);
  if (tooDeadly) {
    // The picks are a last resort: listed beside a way to keep the story's
    // foe, they had it swapped for a bandit.
    const smaller = smallerRoster(partyLevels, ceiling, standingRoster.map(fitFoe));
    return {
      error: `Too deadly for this party: adjusted XP ${stagedXp} vs an allowed ceiling of ${ceiling} (difficulty ${campaign.difficulty}). Use fewer or weaker enemies.${fitWords(partyLevels, ceiling, { asked: standingRoster.filter((entry) => !entry.led).length })}${keepThePeople(campaign, partyLevels, standingRoster)}${smaller || ` Good picks for this world: ${suggestionLines(campaign, sheets)}.`}`,
      retry: true,
    };
  }

  // Fewer than the story has here. Sent back once, when all of them would fit
  // (foes-farther-logic.ts). A prepared roster is its author's.
  const fielded = standingRoster.length;
  const leftOut = actor === "ai" && !prepared ? foesLeftOut(args.foeGroups ?? [], fielded) : null;
  if (leftOut && leftOut.told <= MAX_COMBATANTS && (stagedXp / fielded) * leftOut.told <= ceiling && !askedForTheRest(answered)) {
    return { error: leftOutRefusal(leftOut, fielded), retry: true };
  }

  const encounter = createEncounter(campaign.id, args.summary ?? "");
  if (!encounter) {
    return { error: "An encounter is already active.", retry: true };
  }
  if (awayIds.length) {
    encounter.awayIds = awayIds;
    setEncounterAway(encounter.id, awayIds);
  }

  // One run of numbers per kind, whatever the caller numbered itself
  // ("Hunter", "Hunter 1", "Hunter 2" are Hunter 1, 2 and 3: issue 98). A
  // creature back from an earlier fight keeps the name it had there ("Raider
  // 2" is still Raider 2), so it is numbered as one already here.
  const carriedAt = rows.flatMap((_entry, index) => (arrivals.carries[index] ? [index] : []));
  const freshAt = rows.flatMap((_entry, index) => (arrivals.carries[index] ? [] : [index]));
  const numbered = nameArrivals(carriedAt.map((index) => rows[index].name), freshAt.map((index) => rows[index].name));
  const names = rows.map((entry) => entry.name);
  freshAt.forEach((rowIndex, index) => {
    names[rowIndex] = numbered.names[index];
  });
  for (const { index, name } of numbered.renames) {
    names[carriedAt[index]] = name;
  }
  // Each one's kit (encounter-spawn.ts fieldedCopies), before anything names
  // it: the weapon a copy drew is part of its name.
  const copies = fieldedCopies(rows.map((entry, index) => ({ entry, name: names[index], carried: Boolean(arrivals.carries[index]) })));
  copies.forEach((copy, index) => {
    names[index] = copy.name;
  });
  // Enemy initiative rolls silently at spawn, once for each group of
  // identical creatures (encounter-spawn.ts); players roll on request. One
  // back from an earlier fight is no member of a group here and rolls alone.
  const initiatives = groupInitiatives(
    campaign.id,
    rows.map((entry, index) => (arrivals.carries[index] ? { ...entry, group: undefined } : entry)),
    names,
    ledIndexes(rows),
  );
  const inserted = rows.map((entry, index) => {
    const carry = arrivals.carries[index];
    return insertEnemy({
      encounterId: encounter.id,
      campaignId: campaign.id,
      slug: entry.slug,
      displayName: names[index],
      initiative: initiatives[index],
      stats: fieldedStats(entry, Boolean(carry), copies[index].stats),
      ...(entry.npcId ? { npcId: entry.npcId } : {}),
      race: entry.race,
      gender: entry.gender,
      revealed: entry.revealed,
      ...(carry ? { arrives: carry.arrives } : {}),
    });
  }).map((enemy) => layMindsOnRow(campaign.id, enemy));
  // What a creature new to the story's fights is found with (issue 1500,
  // magic items on enemies, step 2; rolled-items.ts): its lots after its
  // group's initiative die and its own hit dice, so those fall as they
  // always did. A prepared fight throws them once its plan is laid
  // (template-apply.ts), when it is known who its author armed and who
  // leads.
  const fresh = inserted.flatMap((enemy, index) => (!arrivals.carries[index] && !rows[index].npcId && !rows[index].sheetFoe ? [enemy.id] : []));
  const made = !prepared && fieldRolledItems(campaign, encounter.id, fresh) ? inserted.map((enemy) => getEnemy(enemy.id) ?? enemy) : inserted;
  // Each rider on its mount (issue 1055, enemy-riders.ts).
  const enemies = linkPairs(made, carriedIndexes(rows), rows.map((entry) => entry.led));
  // Surprise: the ambushed side loses its first turn. Stored as ids the
  // initiative pointer skips through round 1 and then forgets. An ambush is
  // decided per creature, Stealth against passive Perception; a side named
  // outright overrides it.
  let ambushLines: string[] = [];
  const unseen = new Set((args.unseen ?? []).map(textKey));
  const isUnseen = (sheet: CharacterSheet) => (unseen.has(textKey(sheet.id)) || unseen.has(textKey(sheet.name))) && !behind.has(sheet.id);
  const unseenHeroes = sheets.filter(isUnseen);
  const upright = enemies.filter((enemy) => !isKnockedOut(enemy));
  // Nobody is surprised by the GM's word where somebody was hiding: each of
  // the other side notices or does not, one by one (SRD 5.1, Surprise). Sent
  // as surprised "enemies", four heroes' rolls in the dark were thrown away,
  // a 4 among them, and every foe lost its turn (arc run 2027-01-01). A side
  // caught out by somebody in plain sight (a friend draws a knife) is the
  // story's to say, and a person at the console always has their say.
  const crept = actor === "ai" && args.surprised === "enemies" ? heroesInHiding(campaign, sheets.filter((sheet) => !behind.has(sheet.id)), new Set(unseenHeroes.map((sheet) => sheet.id))) : [];
  const lurking = made.filter((_, index) => args.ambush === "enemies" || rows[index].hidden);
  const sprung = actor === "ai" && args.surprised === "party" ? upright.filter((enemy) => lurking.some((each) => each.id === enemy.id)) : [];
  if (crept.length || sprung.length) {
    const ambush = decideAmbush(campaign, crept.length ? "party" : "enemies", crept.length ? upright : sprung, crept.length ? crept : sheets, new Set(unseenHeroes.map((sheet) => sheet.id)));
    encounter.surprisedIds = ambush.surprisedIds;
    ambushLines = ambush.lines;
  } else if (args.surprised === "enemies") {
    encounter.surprisedIds = enemies.map((enemy) => enemy.id);
  } else if (args.surprised === "party") {
    // Alert: a character with the feat cannot be surprised while conscious.
    encounter.surprisedIds = sheets
      .filter((sheet) => !cannotBeSurprised(getSheetById(sheet.id) ?? sheet, enemies))
      .map((sheet) => sheet.id);
  } else if (args.ambush) {
    // One lying knocked out lies in wait for nobody, nor does a hero behind a
    // shut door, whose clatter there would give away those who do.
    const waiting = args.ambush === "party" ? sheets.filter((sheet) => !behind.has(sheet.id)) : sheets;
    const ambush = decideAmbush(campaign, args.ambush, upright, waiting, new Set(unseenHeroes.map((sheet) => sheet.id)));
    encounter.surprisedIds = ambush.surprisedIds;
    ambushLines = ambush.lines;
  }
  // One or two of them unseen while the rest are in plain sight surprise
  // nobody, but each starts hidden on their own Stealth, rolled here when the
  // story had them slip away with no roll made of it (carryHides below). A
  // party in hiding, judged just above, has rolled already.
  if (args.surprised !== "party" && !args.ambush && !crept.length) {
    rollUnseen(campaign, unseenHeroes, upright);
  }
  // Feral Instinct: a surprised barbarian keeps their first turn if they rage
  // first (mt-srd-barbarian.ts).
  const feral = feralInstinctOpening(encounter.surprisedIds, sheets);
  encounter.surprisedIds = feral.surprisedIds;
  ambushLines = [...ambushLines, ...feral.lines];
  const partySurprised = sheets.some((sheet) => encounter.surprisedIds.includes(sheet.id));
  // Legendary pools and the lair flag (docs/vtt-parity-implementation-
  // plan.md 4.1), written with the fight so the tracker shows them at once.
  // A creature back from an earlier fight keeps what it spent there until
  // a long rest (issue #667).
  const kept = new Map(
    enemies.flatMap((enemy, index) => {
      const legendary = arrivals.carries[index]?.legendary;
      return legendary ? [[enemy.id, legendary] as const] : [];
    }),
  );
  initLegendaryPools(encounter, enemies, args.lair === true, kept);
  saveEncounter(encounter);
  // A Cast member fielded with no face is painted one (fight-portraits.ts).
  paintFightingCast(campaign, enemies);
  // Whoever travels with the party is at its fight, on its side
  // (src/lib/dm/party-npcs-fight.ts): the captain, her guards, the prisoners
  // on the cart, struck and striking like anyone on the board.
  const allies = fieldPartyNpcs(campaign, encounter, new Set([...resolved.flatMap((entry) => (entry.npcId ? [entry.npcId] : [])), ...awayNpcs.map((npc) => npc.id)]));
  // Ambushed with the whole of it: they stood ready beside a party caught
  // sleeping, and had a round of their own before anyone in it.
  if (sheets.length && sheets.every((sheet) => encounter.surprisedIds.includes(sheet.id))) {
    encounter.surprisedIds.push(...allies.map((ally) => ally.id));
    saveEncounter(encounter);
  }
  // No token until they come in, so nothing on the board reaches them.
  const isBehind = (each: { id: string; npcId?: string | null }) => behind.has(each.id) || Boolean(each.npcId && behind.has(each.npcId));
  const door = [...sheets, ...allies].filter(isBehind);
  if (door.length) {
    encounter.legendary.door = door.map((each) => each.id);
    saveEncounter(encounter);
  }
  // Nobody said how far off, and they were talking: close (talking-distance.ts).
  const apart = args.distanceFeet ?? (actor === "ai" && !args.building && !rows.some((entry) => entry.hidden) ? talkingFeet(campaign, rows.flatMap((entry) => (entry.npcId ? [entry.npcId] : []))) : undefined);
  const caughtUnawares = Boolean(args.ambush) || (args.surprised !== undefined && args.surprised !== "none");
  // A board that could not be written ends the fight it was for: an open fight
  // with no board has nobody to move and no way to go on (issue 741).
  let placed: ReturnType<typeof createBattleMapForEncounter>;
  try {
    // Whoever carries a rider stands on the rider's token (mount-link.ts onFoot).
    // Those asked for unseen go down hidden (encounter-spawn.ts hidden).
    const hiddenFoes = new Set(made.flatMap((enemy, index) => (rows[index].hidden ? [enemy.id] : [])));
    enterHidden(enemies, hiddenFoes);
    const farther = new Map(sheets.flatMap((sheet) => (args.farther ?? []).filter((each) => [textKey(sheet.id), textKey(sheet.name)].includes(textKey(each.who))).map((each) => [sheet.id, each.feet] as const)));
    const ownPlaces = new Map([...sheets.map((sheet) => [sheet.id, sheet.id] as const), ...allies.map((ally) => [ally.id, ally.npcId ?? ""] as const)].flatMap(([id, who]) => (args.onTheirOwn ?? []).filter((each) => each.who === who).map((each) => [id, each] as const)));
    const foesBack = foesFartherOff(onOwnToken(enemies).map((enemy) => ({ id: enemy.id, names: [enemy.displayName, enemy.slug] })), args.foesFarther ?? [], leftOut !== null);
    placed = createBattleMapForEncounter(campaign, encounter, onOwnToken(enemies), onFoot(campaign.id, sheets.filter((sheet) => !isBehind(sheet))), apart, args.scene, args.from, caughtUnawares, args.building, allies.filter((ally) => !isBehind(ally)), hiddenFoes, new Set([...outsideIds, ...allies.flatMap((ally) => (ally.npcId && outsideIds.has(ally.npcId) ? [ally.id] : []))]), farther, args.foeLight ?? null, args.room, foesBack, ownPlaces);
  } catch (error) {
    endEncounter(encounter.id, "the board could not be set");
    throw error;
  }
  // A fight ends the march, as arriving, a rest or pass_time does: the pace
  // has had its say on the ambush above, and whoever fights is not walking
  // the road. Left set, it outlived the fight, and a Stealth check after a
  // fight on the road was refused as stealth on the march.
  if (getClock(campaign.id).travelPace) {
    setTravelPace(campaign.id, null);
  }
  // A fight where a horror ward still holds is fought in it (genre-gh-wards.ts).
  layStandingWards(campaign.id);
  // The characters named as foes take their side now the board exists.
  const against = foes.length ? fieldSheetFoes(campaign, foes) : [];
  // A mercenary wary of the party asks its share first (party-conduct.ts).
  const shares = askShares(campaign);
  publishEncounter(campaign.id);
  // The fight's card: the opening line in ember, "Ambush" when the party
  // was caught, with the combat sting (SceneTitle.tsx).
  const enemiesSurprised = enemies.some((enemy) => encounter.surprisedIds.includes(enemy.id));
  publishTitleCard(campaign.id, {
    title: partySurprised ? "Ambush" : (args.summary ?? "").trim().slice(0, 48) || "Battle",
    subtitle: partySurprised
      ? (args.summary ?? "").trim().slice(0, 80) || undefined
      : enemiesSurprised
        ? "The party strikes first"
        : "Roll initiative",
    tone: "ember",
    sting: "sword_clash",
  });

  // Initiative is starting: the room's music changes, and the harder the
  // fight reads the bigger the music. A fight on its own ground (the road
  // outside town) sounds like that ground; otherwise, or with the party
  // inside a building, the place's bed stays, because the cave they are
  // fighting in is still a cave.
  followCombatAmbience(
    campaign,
    true,
    evaluation.verdict === "deadly" || evaluation.verdict === "beyond_deadly",
    args.building ? undefined : args.scene,
  );

  // What the heroes did before the fight carries into it (encounter-open.ts):
  // a hide that beats the foes' passive Perception, and a readied action,
  // which is advantage on the initiative rolled below.
  const startsHidden = carryHides(campaign, enemies.filter((enemy) => !isKnockedOut(enemy)), sheets.filter((sheet) => !args.noticed?.includes(sheet.id)), encounter.surprisedIds, new Set(unseenHeroes.map((sheet) => sheet.id)));
  const readyRefs = new Set((args.readied ?? []).map((ref) => textKey(ref)));
  // Named on the call (the console's field), or ready already by a Ready
  // taken before the fight (object-actions.ts readyAction).
  const ready = readyForTheFight(campaign, sheets.filter((sheet) => readyRefs.has(textKey(sheet.id)) || readyRefs.has(textKey(sheet.name))), encounter.surprisedIds, sheets);
  // The AI's fight rolls its initiative now, for every character whose dice
  // the server rolls, so the fight opens in this same call; a player who
  // holds their own dice is asked, as at the console.
  const opening =
    actor === "ai"
      ? rollOpeningInitiative(
          campaign,
          [...sheets, ...against],
          heldRollUserIds(campaign.gameSettings.dicePolicy, listMembers(campaign.id)),
          (characterId, total) => recordInitiativeRoll(campaign.id, characterId, total),
        )
      : null;
  const deedsKept = actor === "ai" ? keepDeeds(campaign, getActiveEncounter(campaign.id) ?? encounter, sheets) : null;
  const asked = opening ? opening.waiting : [...sheets, ...against];
  const rollList = asked
    .map((sheet) => `${sheet.name} (characterId=${sheet.id})`)
    .join(", ");
  // Why some of those on the board take no turns, said to the table once.
  // And who is no part of it, so nobody looks for them on the board.
  const out = outOfOrder(encounter, allies);
  const missing = [...awaySheets.map((sheet) => sheet.name), ...awayNpcs.map((npc) => npc.name)];
  // Said of those the opening's own first turns have not brought in already.
  const fightNow = getActiveEncounter(campaign.id) ?? encounter;
  const stillBehind = door.filter((each) => behindDoor(fightNow, each.id)).map((each) => ("displayName" in each ? each.displayName : each.name));
  if (out.length || missing.length || stillBehind.length) {
    tableNote(campaign, [...out.map((entry) => outOfOrderLine(entry.name, entry.why)), ...missing.map(notAtFightLine), ...stillBehind.map(behindDoorLine)].join(" "), "cue-battle");
  }
  const outside = actor === "ai" ? hostilesNotIn(campaign, encounter).map((npc) => npc.name) : [];
  const surprisedNames = [
    ...sheets.filter((sheet) => encounter.surprisedIds.includes(sheet.id)).map((sheet) => sheet.name),
    ...[...enemies, ...allies].filter((enemy) => encounter.surprisedIds.includes(enemy.id)).map((enemy) => enemy.displayName),
  ];
  return {
    ok: true,
    encounterId: encounter.id,
    ...arrivalSounds(campaign, enemies.filter((_, index) => !rows[index]?.hidden)),
    enemies: enemies.map((enemy, index) => {
      const carry = arrivals.carries[index];
      return {
        enemyId: enemy.id,
        name: enemy.displayName,
        ac: enemy.ac,
        hp: `${enemy.currentHp}/${enemy.maxHp}`,
        ...(carry ? { returning: carry.line } : fittedLine(rows[index])),
        ...(rows[index]?.hidden ? { hidden: UNSEEN_SPAWN_NOTE } : {}),
        ...pairLine(enemies, enemy),
      };
    }),
    ...(against.length
      ? {
          against: against.map((sheet) => ({ characterId: sheet.id, name: sheet.name, ac: sheet.ac, hp: `${sheet.currentHp}/${sheet.maxHp}` })),
          againstNote: `${against.map((sheet) => sheet.name).join(" and ")} fight${against.length === 1 ? "s" : ""} the party as their own sheet on the foes' side: you play them, with pc_attack and the cast tools by characterId.`,
        }
      : {}),
    ...(shares.length ? { shares: shares.join(" ") } : {}),
    ...(allies.length
      ? {
          allies: allies.map((ally) => ({ enemyId: ally.id, name: ally.displayName, ac: ally.ac, hp: `${ally.currentHp}/${ally.maxHp}`, ...(ally.conditions.length ? { conditions: ally.conditions.join(", ") } : {}) })),
          alliesNote: alliesFieldedNote(
            allies.map((ally) => ally.displayName),
            allies.filter((ally) => !keepsAside(encounter, ally.id)).map((ally) => ally.displayName),
            outOfOrder(encounter, allies),
            guessedPeople(allies, cast),
          ),
        }
      : {}),
    ...(again && "note" in again ? { again: again.note } : {}),
    // How its creatures fight, where their author said (tactics-logic.ts):
    // the game state of this turn was built before the fight existed, and
    // the enemies may act in it.
    ...(tacticsLine(enemies) ? { tactics: tacticsLine(enemies) } : {}),
    ...(leftOut ? { leftOut: leftOutNote(leftOut, fielded) } : {}),
    // Hostile, here, and left out of the roster: said while the opening is
    // still to be told (issue 1567).
    ...(outside.length ? { notInThisFight: notInFightLine(outside) } : {}),
    difficulty: `${evaluation.verdict} for this party`,
    ...(evaluation.verdict === "deadly" || evaluation.verdict === "beyond_deadly"
      ? { warning: "This fight can kill characters. Telegraph the danger." }
      : {}),
    map: "A tactical battle map was generated; positions appear in GAME STATE on your next call.",
    ...(placed ? { formation: placed.formation } : {}),
    ...(placed?.distance ? { distance: placed.distance } : {}),
    ...(placed?.building ? { building: placed.building } : {}),
    // The place's own features on the board, and who opened where they said
    // (battlemap/place-features-logic.ts, declared-positions-logic.ts).
    ...(placed?.features ? { boardFeatures: placed.features } : {}),
    ...(placed?.positions ? { positions: placed.positions } : {}),
    ...(ambushLines.length ? { ambush: ambushLines.join(" ") } : {}),
    ...(sceneRead.note ? { scene: sceneRead.note } : {}),
    ...(startsHidden.length ? { startsHidden: startsHidden.join(" ") } : {}),
    ...(ready.length ? { readied: `${ready.join(", ")} ${ready.length === 1 ? "was" : "were"} ready before the fight began: initiative with advantage, which the roll's card says.` } : {}),
    ...(missing.length
      ? {
          absent: [
            `${missing.join(", ")}: not at this fight, with no initiative and no token.`,
            awaySheets.length ? `When the story brings one here, ${actor === "ai" ? "call request_roll kind=initiative for them" : "ask for their initiative"} and they join the order and the board.` : "",
            awayNpcs.length ? awayNpcsArrive(awayNpcs.map((npc) => npc.name)) : "",
          ].filter(Boolean).join(" "),
        }
      : {}),
    ...(stillBehind.length ? { behindDoor: behindDoorNote(stillBehind) } : {}),
    ...(surprisedNames.length
      ? {
          surprise: `Surprised: ${surprisedNames.join(", ")}. The server skips their turns for the first round. Narrate the ambush landing.`,
        }
      : {}),
    ...(deedsKept ? { kept: deedsKept } : {}),
    ...(opening?.rolled.length ? { initiative: opening.rolled.join(", ") } : {}),
    ...(opening && !asked.length
      ? { next: opening.note ?? "Every initiative is in; combat has begun." }
      : {
          next: `Now call request_roll with kind=initiative for EACH character: ${rollList}. Combat begins once every initiative is in.`,
        }),
  };
}

// A companion turning on the party where no fight runs (issue 503,
// src/lib/dm/turncoat.ts): the same start_encounter, its roster that
// companion alone, the initiative rolled as the storyteller's own fight rolls
// it where the AI runs the table.
// At a table a person runs nobody reads the answer's "Now call request_roll
// with kind=initiative for EACH character": the heroes are asked here, as the
// console's start_encounter asks them (fight-opening-ask.ts). At an AI-run table
// the next GM turn asks whoever the opening left (turn.ts prepareTurn).
export function startFightAgainst(campaign: Campaign, name: string, summary: string): ToolResult {
  const actor = hasHumanDm(campaignSeats(campaign)) ? "human_dm" : "ai";
  const started = handleStartEncounter(campaign, JSON.stringify({ enemies: [{ monster: name }], summary }), listSheets(campaign.id), actor);
  if (actor !== "human_dm" || typeof started.error === "string") {
    return started;
  }
  const asked = askThoseTheOpeningLeft(campaign);
  return asked ? { ...started, ...asked } : started;
}
registerFightStarter(startFightAgainst);

// ---- initiative collection ----

// Whether this combatant can take a turn: alive AND (for PCs) not
// incapacitated. A stunned or paralyzed PC's turn is skipped exactly like a
// downed one; the condition ticks away at round wrap. Enemies stay in the
// passed list either way (enemy_attack refuses the incapacitated ones).
function entryAlive(entry: OrderEntry, enemiesById: Map<string, EncounterEnemy>): boolean {
  if (entry.kind === "pc") {
    const sheet = getSheetById(entry.characterId);
    // A dying warlock whose death save is Searing Vengeance rises as the turn
    // starts and takes it: the pointer stops for them (searing-vengeance.ts).
    if (risesWithVengeance(sheet)) {
      return true;
    }
    return ((sheet?.currentHp ?? 0) > 0 || Boolean(sheet && holdsOn(sheet))) && !isIncapacitated(sheet?.conditions ?? []);
  }
  if (entry.kind === "enemy") {
    return enemiesById.get(entry.enemyId)?.status === "alive";
  }
  // A DM's own NPC slot has no stat block to be dead in. It stays in the
  // order until the DM takes it out (src/lib/dm/initiative-edit.ts).
  return true;
}

const entryId = orderEntryId;

// A combatant the pointer should stop on: alive, and not surprised. Surprise
// costs exactly the first turn, and surprisedIds is emptied when round 1
// wraps, so this narrows to entryAlive from round 2 on.
function entryActs(
  entry: OrderEntry,
  enemiesById: Map<string, EncounterEnemy>,
  surprisedIds: string[],
): boolean {
  return entryAlive(entry, enemiesById) && !surprisedIds.includes(entryId(entry));
}

type OrderStep = NonNullable<ReturnType<typeof advanceOrder>>;

// Where the turn goes from fromIndex: the next PC who can act. With nobody
// able to, it still goes round, to the next PC at all, so the enemies keep
// their turns, conditions keep ticking off at the wrap and the downed keep
// rolling death saves; advanceAfterTurn ends that turn for its owner. Null
// only when no PC is left in the order.
function nextTurn(
  order: OrderEntry[],
  fromIndex: number,
  acts: (entry: OrderEntry) => boolean,
): (OrderStep & { acts: boolean }) | null {
  const next = advanceOrder(order, fromIndex, acts);
  if (next) {
    return { ...next, acts: true };
  }
  const anyone = advanceOrder(order, fromIndex, (entry) => entry.kind === "pc" || acts(entry));
  return anyone && { ...anyone, acts: false };
}

// Whose move the floor says it is lives in src/lib/dm/initiative-floor.ts
// (issue 503 hands a companion's turn to the DM from the conscience, which
// cannot import this file); re-exported for the callers that learned it here.
export { setInitiativeFloor };

// The floor a running fight would have right now, read from the initiative
// pointer. Null when no ready fight has a player character at the pointer.
export function initiativeFloorFor(campaignId: string): InitiativeFloor | null {
  const encounter = getActiveEncounter(campaignId);
  if (!encounter || !encounter.orderReady) {
    return null;
  }
  const current = encounter.order[encounter.turnIndex];
  if (!current || current.kind !== "pc") {
    return null;
  }
  const campaign = getCampaignById(campaignId);
  return {
    mode: "initiative",
    encounterId: encounter.id,
    userIds: [campaign ? turnUserId(campaign, current) : current.userId],
    currentName: current.name,
    round: encounter.round,
  };
}

// What a release, or a spotlight everyone has answered, opens into: the
// fight's floor while a fight runs, the open table otherwise. Opening the
// table mid-fight (issue 17) let everyone post, stopped the order advancing
// and had the End Turn button refused for whoever pressed it.
export function floorAfterRelease(campaignId: string): Floor {
  return initiativeFloorFor(campaignId) ?? { mode: "open" };
}

// Whether the initiative order owns the floor: the floor says so (directly
// or under a hold), or a ready fight has a PC at the pointer whatever the
// floor row says. Spotlights and lead overrides are refused while this holds.
export function fightOwnsFloor(campaignId: string): boolean {
  return combatOwnsFloor(getFloor(campaignId)) || initiativeFloorFor(campaignId) !== null;
}

// Whether a person may not set the floor because a fight owns it: as
// fightOwnsFloor, but a floor left naming a fight that has ended owns nothing
// (campaigns.ts staleFightFloor, issue 968), so the lead can open the table.
export function fightHoldsFloor(campaignId: string): boolean {
  return initiativeFloorFor(campaignId) !== null || (combatOwnsFloor(getFloor(campaignId)) && !staleFightFloor(campaignId));
}

// A controlled mount has no place of its own (enemy-riders.ts takingOwnTurn),
// so it is named beside its rider's: the line that opens a fight goes on
// "Only the creatures in that order are in this fight" (FIGHT_CAST_NOTE), and
// a steered wolf left out of the order was told out of the fight with it.
function describeOrder(encounter: Encounter): string {
  const steered = new Map(listEnemies(encounter.id).flatMap((enemy) => (enemy.ledBy && enemy.status === "alive" ? [[enemy.ledBy, enemy.displayName] as const] : [])));
  return encounter.order
    .map((entry, index) => {
      const mount = entry.kind === "enemy" ? steered.get(entry.enemyId) : undefined;
      const name = mount ? `${entry.name} (riding ${mount}, the mount it steers)` : entry.name;
      return index === encounter.turnIndex ? `${name} (CURRENT)` : name;
    })
    .join(" > ");
}

// The refusal for an initiative roll by a character already in the fight's
// order, or null. The engine rolls initiative when the fight begins, and a
// model that rolled it again (Qwen3.6-35B at Q2 did, every fight) threw dice
// in front of the table that changed nothing: recordInitiativeRoll keeps the
// first count.
export function heldInitiative(campaignId: string, characterId: string): string | null {
  const encounter = getActiveEncounter(campaignId);
  const entry = encounter?.order.find((candidate) => candidate.kind === "pc" && candidate.characterId === characterId);
  if (!encounter || !entry) {
    return null;
  }
  return `${entry.name} already has initiative ${entry.initiative} in this fight, so nothing was rolled. Initiative order: ${describeOrder(encounter)}. Play the turn of whoever is CURRENT.`;
}

// Records one PC's initiative result, and those of the creatures a spell made
// for one who arrives: they come with their maker, on the maker's count.
export function recordInitiativeRoll(
  campaignId: string,
  characterId: string | null,
  total: number,
): string | null {
  const awayIds = characterId ? (getActiveEncounter(campaignId)?.awayIds ?? []) : [];
  const followers = awayIds.includes(characterId ?? "") ? listSheets(campaignId).filter((sheet) => sheet.summon?.casterId === characterId && awayIds.includes(sheet.id)) : [];
  const note = placeInitiativeRoll(campaignId, characterId, total);
  for (const follower of followers) {
    placeInitiativeRoll(campaignId, follower.id, total);
  }
  return note && followers.length ? `${note} ${followers.map((follower) => follower.name).join(" and ")} came too, on the same count.` : note;
}

// When the last one lands, builds the order, points the turn at the first
// living PC, and locks the floor. Returns a note for the model when combat
// begins.
function placeInitiativeRoll(
  campaignId: string,
  characterId: string | null,
  total: number,
): string | null {
  if (!characterId) {
    return null;
  }
  const encounter = getActiveEncounter(campaignId);
  if (!encounter) {
    return null;
  }
  const sheet = getSheetById(characterId);
  if (!sheet || encounter.order.some((entry) => entry.kind === "pc" && entry.characterId === characterId)) {
    return null;
  }
  // A creature carrying a rider as a controlled mount has its rider's initiative, not a roll of its own (mount-link.ts).
  if (!takesOwnTurn(campaignId, [sheet]).length) {
    return `${sheet.name} is carrying a rider and acts on their turn: it takes no place of its own in the order.`;
  }
  if (encounter.orderReady) {
    // A character joining a fight in progress takes a place in the order by
    // their roll. The pointer stays on whoever is acting; the newcomer's
    // turn comes when their count does.
    const campaignNow = getCampaignById(campaignId);
    const fielded = campaignNow ? fieldedSheets(campaignNow) : listSheets(campaignId);
    if (!fielded.some((entry) => entry.id === sheet.id)) {
      return null;
    }
    arriveAtFight(campaignId, encounter, sheet);
    const joined = spliceIntoOrder(encounter.order, encounter.turnIndex, [
      { kind: "pc", characterId: sheet.id, userId: sheet.userId, name: sheet.name, initiative: total },
    ]);
    encounter.order = joined.order;
    encounter.turnIndex = joined.turnIndex;
    saveEncounter(encounter);
    publishEncounter(campaignId);
    return `${sheet.name} joins the fight on initiative ${total}. Initiative order: ${describeOrder(encounter)}.`;
  }
  // One who arrives before the order closes: it now waits on them too.
  arriveAtFight(campaignId, encounter, sheet);
  encounter.order.push({
    kind: "pc",
    characterId: sheet.id,
    userId: sheet.userId,
    name: sheet.name,
    initiative: total,
  });

  const campaignForRoster = getCampaignById(campaignId);
  // The dead roll nothing (request_roll refuses them), so the order is not
  // held open waiting on them.
  const sheets = takesOwnTurn(campaignId, atTheFight(encounter, campaignForRoster ? fieldedSheets(campaignForRoster) : listSheets(campaignId))).filter(
    (entry) => !entry.deathSaves?.dead,
  );
  const staged = encounter.order.filter(
    (entry): entry is Extract<OrderEntry, { kind: "pc" }> => entry.kind === "pc",
  );
  if (staged.length < sheets.length) {
    saveEncounter(encounter);
    return null;
  }

  // Everyone is in: build the final order and open combat.
  const enemies = listEnemies(encounter.id);
  // Thief's Reflexes: a thief's second turn in round 1.
  const reflexes = (characterId: string) => {
    const sheet = sheets.find((entry) => entry.id === characterId);
    return Boolean(sheet && holdsThiefsReflexes(sheet));
  };
  encounter.order = buildOrder(
    withReflexTurns(staged, reflexes, encounter.surprisedIds),
    // A controlled mount acts on its rider's turn and takes no place of its
    // own (enemy-riders.ts takingOwnTurn).
    takingOwnTurn(enemies, encounter).map((enemy) => ({
      enemyId: enemy.id,
      name: enemy.displayName,
      initiative: enemy.initiative ?? 0,
    })),
  );
  const enemiesById = new Map(enemies.map((enemy) => [enemy.id, enemy]));
  const first = nextTurn(encounter.order, -1, (entry) =>
    entryActs(entry, enemiesById, encounter.surprisedIds),
  );
  if (!first) {
    throw new Error("An initiative order with no player character in it.");
  }
  if (!first.acts) {
    // Surprise alone keeps the party from acting: the ambush. Otherwise
    // nobody could act even unsurprised, and the order locks on round 1 like
    // any other, the turn going round until somebody can.
    const unsurprised = advanceOrder(encounter.order, -1, (entry) => entryAlive(entry, enemiesById));
    if (unsurprised) {
      return openAfterAmbush(campaignId, encounter, enemies, enemiesById, unsurprised);
    }
  }
  encounter.orderReady = true;
  encounter.turnIndex = first.turnIndex;
  // A lair whose count 20 comes before the first character's turn acts now.
  if (encounter.legendary.lair && lairCountPassed(encounter.order, -1, first.turnIndex)) {
    encounter.legendary.lairDue = encounter.round;
  }
  encounter.waitingSeq = latestSeq(campaignId);
  saveEncounter(encounter);
  const campaign = getCampaignById(campaignId);
  setInitiativeFloor(campaign, encounter);
  if (campaign && !beginFirstTurns(campaign, encounter, enemies)) {
    return `Combat begins. Initiative order: ${describeOrder(encounter)}. What the first turns brought ended the fight at once: narrate that.${FIGHT_CAST_NOTE}`;
  }
  // Enemies ahead of the first character: a person plays them before the
  // floor opens (src/lib/dm/enemies-due.ts).
  // The ones who can still act, read now their turns have begun: the first
  // turns may have dropped one.
  const due = holdForEnemies(campaign, encounter, first.enemiesPassed);
  publishEncounter(campaignId);
  if (campaign) {
    for (const passedCharacterId of first.pcsPassed) {
      rollDeathSave(campaign, passedCharacterId);
    }
    if (!first.acts) {
      rollDeathSave(campaign, orderEntryId(encounter.order[first.turnIndex]));
    }
  }

  const actFirst = due
    .map((enemyId) => enemiesById.get(enemyId)?.displayName)
    .filter(Boolean);
  const current = encounter.order[encounter.turnIndex];
  return `Combat begins. Initiative order: ${describeOrder(encounter)}.${
    actFirst.length
      ? ` ${actFirst.join(" and ")} act${actFirst.length === 1 ? "s" : ""} first: call enemy_attack for each now, then narrate and stop.`
      : ` It is ${current?.name}'s turn; narrate the scene and stop for their action.`
  }${FIGHT_CAST_NOTE}`;
}

// The whole party was surprised: round 1 belongs to the enemies. The order
// still locks, or the fight would have no turns, no floor and no action
// economy for as long as it lasts. Round 2 opens on the first character
// standing, and every living enemy is owed the action of the round the
// party lost, on top of its own.
function openAfterAmbush(
  campaignId: string,
  encounter: Encounter,
  enemies: EncounterEnemy[],
  enemiesById: Map<string, EncounterEnemy>,
  first: OrderStep,
): string {
  encounter.orderReady = true;
  encounter.round = 2;
  // Each of them still has no reaction to an ambusher acting before their
  // lost turn in round 1 (can-act.ts isSurprised).
  encounter.legendary.ambushed = encounter.surprisedIds.filter((id) => encounter.order.some((entry) => entry.kind === "pc" && entry.characterId === id));
  encounter.surprisedIds = [];
  encounter.turnIndex = first.turnIndex;
  encounter.turnBudget = null;
  encounter.waitingSeq = latestSeq(campaignId);
  // Those beside the party were ambushed with it.
  const ambushers = takingOwnTurn(enemies, encounter).filter((enemy) => enemy.status === "alive" && encounter.sides[enemy.id] !== "party");
  oweEnemiesAnAction(
    encounter,
    ambushers.map((enemy) => enemy.id),
  );
  saveEncounter(encounter);
  const campaign = getCampaignById(campaignId);
  setInitiativeFloor(campaign, encounter);
  if (campaign && !beginFirstTurns(campaign, encounter, enemies, true)) {
    return `Combat begins. Initiative order: ${describeOrder(encounter)}. The party was surprised, and what the first turns brought ended the fight at once: narrate that.`;
  }
  const due = holdForEnemies(campaign, encounter, [...ambushers.map((enemy) => enemy.id), ...first.enemiesPassed]);
  publishEncounter(campaignId);
  if (campaign) {
    for (const passedCharacterId of first.pcsPassed) {
      rollDeathSave(campaign, passedCharacterId);
    }
  }
  const current = encounter.order[encounter.turnIndex];
  const names = ambushers.filter((enemy) => due.includes(enemy.id)).map((enemy) => enemy.displayName);
  const ahead = first.enemiesPassed
    .filter((enemyId) => due.includes(enemyId))
    .map((enemyId) => enemiesById.get(enemyId)?.displayName)
    .filter(Boolean);
  return `Combat begins. Initiative order: ${describeOrder(encounter)}. The party was surprised and lost round 1${
    names.length ? `: ${names.join(" and ")} ${names.length === 1 ? "acts" : "each act"} now, call enemy_attack for each.` : "."
  }${
    ahead.length
      ? ` ${ahead.join(" and ")} ${ahead.length === 1 ? "comes" : "come"} before ${current?.name} in the order and ${ahead.length === 1 ? "acts" : "act"} a second time, for round 2.`
      : ""
  } Then it is ${current?.name}'s turn (round 2); narrate and stop for their action.`;
}

// Deadlock guard: if combat is stuck collecting initiative with nothing
// pending, roll the stragglers digitally so a fight can never wedge. A
// player who rolls real dice or holds their rolls is not rolled for: the AI's
// turn sends them their card before the model speaks (turn.ts openTurn,
// initiative-ask.ts), and the lead can roll it digitally from the card. Rolled
// here, a fight opened outside a model call (a companion turning on the
// party) or a model that never asked took those players' initiative from
// them, even as they said they would roll it (play-test 2026-11-07, B3).
export function ensureInitiativeProgress(campaign: Campaign): string | null {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter || encounter.orderReady) {
    return null;
  }
  if (listOpenPendingRolls(campaign.id).length) {
    return null;
  }
  const staged = new Set(
    encounter.order
      .filter((entry): entry is Extract<OrderEntry, { kind: "pc" }> => entry.kind === "pc")
      .map((entry) => entry.characterId),
  );
  // Rolling for one who is away would bring them to the fight.
  const held = heldRollUserIds(campaign.gameSettings.dicePolicy, listMembers(campaign.id));
  const missing = takesOwnTurn(campaign.id, atTheFight(encounter, fieldedSheets(campaign))).filter(
    (sheet) => !staged.has(sheet.id) && !sheet.deathSaves?.dead && !seatHolds(held, sheet.userId, "initiative"),
  );
  if (!missing.length) {
    return null;
  }
  let note: string | null = null;
  for (const sheet of missing) {
    // The same roll request_roll would make (src/lib/dm/contest-roll.ts):
    // effects on initiative, Feral Instinct, exhaustion, Lucky.
    const outcome = rollExpression(characterInitiativeExpression(campaign, sheet, computeSheetDerived(sheet).initiative), undefined, {
      purpose: { roller: "hero", kind: "initiative", who: sheet.name },
    });
    // Rolled before the AI's turn is opened (turn.ts openTurn), so it is on
    // no turn.
    recordRoll({
      campaignId: campaign.id,
      characterId: sheet.id,
      requestedBy: "dm",
      kind: "initiative",
      parts: initiativeParts(),
      result: outcome,
      // Thrown here, on the server's dice.
      landing: null,
    });
    note = recordInitiativeRoll(campaign.id, sheet.id, outcome.total) ?? note;
  }
  return note;
}

// ---- damage_enemy ----

const damageArgsSchema = z.object({
  enemyId: z.string(),
  amount: z.coerce.number().int().min(1).max(200).optional(),
  fallFeet: z.coerce.number().int().min(1).max(1000).optional(),
  type: z.string().optional(),
  magical: z.coerce.boolean().optional(),
  source: z.enum(["hazard", "environment", "ally"]).optional(),
  reason: z.string().optional(),
});

function handleDamageEnemy(
  campaign: Campaign,
  turn: DmTurn,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolResult {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter) {
    return noFightRefusal(campaign.id, "No active encounter. Call start_encounter first.", rawArguments);
  }
  let args: z.infer<typeof damageArgsSchema>;
  try {
    args = damageArgsSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: apply_damage on an enemy needs enemyId and amount.", error, rawArguments);
  }
  if (args.amount === undefined && args.fallFeet === undefined) {
    return { error: "apply_damage on an enemy needs the amount, or fallFeet for a fall.", retry: true };
  }
  const enemy = resolveEnemyRef(encounter.id, args.enemyId);
  if (!enemy) {
    return unknownEnemyRef(encounter.id, "enemyId", args.enemyId);
  }
  if (enemy.status !== "alive") {
    return { error: `${enemy.displayName} is already ${enemy.status}.`, retry: true };
  }
  // The AI's damage_enemy is for harm no creature's attack deals: a hazard,
  // the environment. A blow is an attack and goes through pc_attack (or an
  // ally recruited with add_companion, attacking with pc_attack), where the
  // hit is rolled and the action spent. The DM's own hand stays free.
  // A fall is the environment's by its nature.
  if (args.fallFeet !== undefined) {
    return enemyFalls(campaign, turn, encounter, enemy, args.fallFeet, sheets, sheetsById);
  }
  const amount = args.amount ?? 0;
  if (turn.actor === "ai" && args.source !== "hazard" && args.source !== "environment") {
    return {
      error:
        args.source === "ally"
          ? "An ally's blow is an attack: recruit the ally with add_companion (kind guest) and resolve it with pc_attack. apply_damage on an enemy takes only harm from a hazard or the environment."
          : "apply_damage on an enemy takes only harm no creature's attack deals: send source 'hazard' or 'environment' with the reason. A character's attack is pc_attack; a spell is cast_at_enemy or aoe_damage.",
      retry: true,
    };
  }
  // Double-apply guard: a damage roll carrying targetEnemyId already landed
  // this hit the moment the dice resolved; a damage_enemy call repeating the
  // same number out of habit must not stack the damage. The habit is a
  // model's, so the guard is for an AI's turn: a number a person sends from
  // the console is their ruling and lands. Their turn stays open while a
  // roll card of it waits, and a damage card that landed on it is on its
  // cards from that moment (pending-roll-land.ts): read here, it swallowed
  // the GM's own damage of the same amount on the same creature.
  const alreadyApplied = turn.actor === "ai" && turn.rollIds
    .map((rollId) => getRoll(rollId))
    .some(
      (roll) => roll?.applied && roll.targetEnemyId === enemy.id && roll.total === amount,
    );
  if (alreadyApplied) {
    return {
      ok: true,
      name: enemy.displayName,
      hp: `${enemy.currentHp}/${enemy.maxHp}`,
      health: foeHealth(enemy),
      note: "That damage was already applied when the roll resolved; nothing more to apply. Narrate from this state.",
    };
  }
  return applyEnemyDamage(
    campaign,
    turn,
    encounter,
    enemy,
    amount,
    sheets,
    sheetsById,
    args.type,
    { magical: args.magical === true },
  );
}

// ---- enemy_attack ----

// The handler lives in src/lib/dm/enemy-attack.ts.

// ---- end_encounter ----

// Outcome is deliberately a free string: a rejected end_encounter used to
// leave the fight stuck open while the narration declared it over.
// resolveEncounterOutcome takes a listed value and reads anything else off
// the roster.
//
// An end that leaves foes alive names them in its answer: the narrator
// called a fight over with its last foe hurt and on its feet, told the party
// standing over the bodies, and went on to tell that foe glaring at them
// (issue 1104). Whether a foe yields or runs is the GM's to rule; the story
// has to say which, and tell no bodies of the living.
const endArgsSchema = z.object({
  outcome: z.string().max(80).optional(),
  reason: z.string().optional(),
});

function handleEndEncounter(
  campaign: Campaign,
  turn: DmTurn,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolResult {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter) {
    // The server closes a fight itself when the whole party is dead
    // (partyFallen), often between the model's calls, so the model reads it
    // in a table note and still ends the fight. A fight closed since the
    // last narration is answered with how it ended, not refused.
    const ended = getLatestEndedEncounter(campaign.id);
    const narrated = getLatestDmMessage(campaign.id);
    if (ended && (!narrated || ended.updatedAt >= narrated.createdAt)) {
      return {
        ok: true,
        alreadyEnded: true,
        outcome: ended.outcome,
        note: `The server already ended this fight (${ended.outcome}). Narrate how it ended.`,
      };
    }
    // What the AI asks for is already so: told as an answer, not as a mistake
    // to send again. A person at the console is told there is no fight.
    return turn.actor === "ai"
      ? { ok: true, alreadyEnded: true, outcome: ended?.outcome ?? null, note: "No fight is running, so nothing was left to end and nothing changed. Narrate on." }
      : { error: "No active encounter: there is no fight to end.", retry: true };
  }
  // A refused parse keeps the outcome it can read: one unreadable optional
  // field (reason null, or a list) discarded the readable "victory" beside
  // it, and the fight was recorded as a truce at half the XP.
  let args: z.infer<typeof endArgsSchema>;
  try {
    args = endArgsSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch {
    let raw: unknown = null;
    try {
      raw = JSON.parse(rawArguments || "{}");
    } catch {
      raw = null;
    }
    const outcome = raw && typeof raw === "object" ? endArgsSchema.shape.outcome.safeParse((raw as Record<string, unknown>).outcome) : null;
    args = { outcome: outcome?.success ? outcome.data : undefined };
  }
  const reason = typeof args.reason === "string" ? args.reason.trim() : "";
  // A foe lying knocked out is beaten, not standing (issue #667: the fight
  // read as a truce, paid half and marked the beaten foe fled).
  const fought = listEnemies(encounter.id);
  const statuses = fought.map((enemy) => (isKnockedOut(enemy) ? "down" : enemy.status));
  const { outcome, inferred } = resolveEncounterOutcome(args.outcome, statuses);
  // The foes still on their feet: alive, not knocked out, and not one of the
  // party's own people on the board (party-npcs-fight.ts).
  const allies = new Set(partyNpcRows(encounter, fought).map((row) => row.id));
  const standing = fought.filter((enemy) => enemy.status === "alive" && !isKnockedOut(enemy) && !allies.has(enemy.id)).map((enemy) => enemy.displayName);
  // Its creatures let go of whoever they held: none of them is in reach
  // once the fight is over (grapple.ts releaseGrapplesHeldByAny).
  releaseGrapplesHeldByAny(campaign, listEnemies(encounter.id).map((enemy) => enemy.id));
  const finished = finishEncounter(campaign, turn, encounter, outcome, sheets, sheetsById);
  // How it ended is the only word the record has for a foe left alive: the
  // reason was read and dropped, so a villain bound by a rite was exported
  // as alive after a victory and nothing more (arc run 2026-12-26, F209).
  if (reason) {
    setEncounterEndReason(encounter.id, reason);
  }
  return {
    ok: true,
    ...(inferred
      ? { note: `Outcome "${args.outcome ?? ""}" was not recognized; recorded as ${outcome}.` }
      : {}),
    ...finished,
    ...(standing.length
      ? { survivors: `${standing.join(" and ")} left this fight alive. Tell the table how it ended for them (they ran, they yielded, both sides stopped), as your reason has it: none of them is dead, so tell no bodies of theirs.` }
      : {}),
  };
}

// ---- turn resolution marking ----

// Records that a PC's combat turn was adjudicated by a resolving tool this
// DM turn; finalize() only advances the initiative past a PC on this list
// (or with a landed non-initiative roll). Persisted with the turn so a
// parked physical-dice attack still counts when the turn resumes.
function markTurnResolved(turn: DmTurn, sheetId: string) {
  if (!turn.resolvedCharacterIds.includes(sheetId)) {
    turn.resolvedCharacterIds.push(sheetId);
    saveDmTurn(turn);
  }
}

// An attack no longer ends a character's initiative turn when a person plays
// it: they may still have movement and a bonus action, so only end_turn (the
// model's or the person's own button) advances past them. A companion the GM
// plays is the exception: the model plays its whole turn in one go, and
// marking it resolved here keeps the auto-act backstop from swinging a second
// time. Not while the Attack action still has swings in it (Extra Attack): a
// turn ended there loses them, and the backstop (companionAutoAct) takes only
// the swings left. A commanded companion's turn waits for its commander, as a
// player's own does (issue 761: a cast or an attack ended it after the GM had
// offered the rest of the turn, and its movement and bonus action were lost).
function markResolvedFromArgs(
  campaign: Campaign,
  turn: DmTurn,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  result: Record<string, unknown>,
) {
  if ("error" in result) {
    return;
  }
  let characterId: string | null = null;
  try {
    const parsed = JSON.parse(rawArguments || "{}") as { characterId?: unknown };
    characterId = typeof parsed.characterId === "string" ? parsed.characterId : null;
  } catch {
    return;
  }
  const sheet = characterId ? resolveSheetRef(characterId, sheets, sheetsById) : null;
  const swingsLeft = typeof result.attacksRemaining === "number" && result.attacksRemaining > 0;
  if (sheet?.isCompanion && !commanderOf(campaign, sheet) && !swingsLeft) {
    markTurnResolved(turn, sheet.id);
  }
}

const endTurnArgsSchema = z.object({ characterId: z.string() });

function handleEndTurn(
  campaign: Campaign,
  turn: DmTurn,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolResult {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter || !encounter.orderReady) {
    return fightOverRefusal(campaign.id) ?? { error: "No active encounter with a locked initiative order.", retry: true };
  }
  let args: z.infer<typeof endTurnArgsSchema>;
  try {
    args = endTurnArgsSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: end_turn needs characterId.", error, rawArguments);
  }
  const sheet = resolveSheetRef(args.characterId, sheets, sheetsById);
  if (!sheet) {
    // An ally's turn is the GM's to end (she holds back); a foe's is not
    // ended at all. Both answered "Unknown characterId" with a list of the
    // heroes, and the ally's turn was lost (arc run 2026-12-26, F156).
    const row = resolveEnemyRef(encounter.id, args.characterId);
    if (row && row.status === "alive") {
      return endAllyTurn(turn, encounter, row);
    }
    return unknownSheetRef("characterId", args.characterId, sheets);
  }
  // Ending a turn is the one thing its owner can always do: a character
  // stunned in the middle of their turn still has to be able to hand it on.
  // So only whose turn it is is asked here, not whether they can act.
  const current = encounter.order[encounter.turnIndex];
  if (actingCombatantId(encounter) !== sheet.id || !current || current.kind !== "pc") {
    return { error: `It is ${current?.name ?? "someone else"}'s turn, not ${sheet.name}'s.`, retry: true };
  }
  // Their attack's d20 waits on the player's choice (after-roll.ts): ended
  // now, the swing would never land, and what they chose would be spent on
  // nothing. The resumed turn ends it once the roll lands.
  // Nor would one whose dice the player has yet to enter (open-roll-logic.ts).
  const withPlayer = attackRollWithPlayer(listOpenPendingRolls(campaign.id), sheet.id, fightNow(encounter));
  if (withPlayer) {
    return { error: endTurnToolLine(sheet.name, withPlayer), retry: true };
  }
  // A pass now would leave the enemies before this turn behind
  // (src/lib/dm/enemies-due.ts): those a pass left due, and those the
  // model's own end_turn handed it earlier in this reply (held-turn.ts
  // enemiesAhead). Ended unplayed, a companion's turn after them could end
  // the round, and they took their turn in the next one (issue 1145).
  const waiting = [...new Set([...enemiesOwedTurn(encounter).map((enemy) => enemy.displayName), ...enemiesAhead(encounter, sheet.id)])];
  if (waiting.length) {
    return {
      error: `${waiting.join(" and ")} act${waiting.length === 1 ? "s" : ""} before ${sheet.name}: take ${waiting.length === 1 ? "its turn" : "their turns"} first, then end the turn.`,
      retry: true,
    };
  }
  // A player's End Turn already ended it, and the move waits on a watch stop
  // (turn-hold.ts).
  const ending = heldMoveLine(encounter, sheet.id);
  if (ending) {
    return { error: `${ending} Nothing was changed.`, refused: "rules" };
  }
  // The AI's own end_turn takes nothing the turn still owes its player: the
  // swings of Extra Attack the Attack action paid for, and the bonus swing it
  // earned. pc_attack's endTurn is also held to this (endTurnAfterAttack);
  // the plain call formerly was not, so a two-weapon fighter's card was answered with
  // end_turn, the enemy went, and the Second Wind and off-hand swing they
  // were about to play came back as "the fight moved on" (issue 1104). Their
  // player ends it: the End Turn button, or their own words. A character the
  // AI plays is its to end.
  if (turn.actor === "ai" && !aiPlaysSheet(campaign, sheet)) {
    // Nor a move their player sent while this reply was being written, which
    // it never read (issue 1103): the server took it and owes it the next
    // reply, and that reply ends the turn if the move does.
    if (sentMeanwhile(campaign.id, sheet.id, turn.id)) {
      return {
        error: `${sheet.name}'s player sent another move while this reply was being written, so the turn stays open and nothing was changed. Narrate what has resolved and stop: the next reply answers that move.`,
        refused: "rules",
      };
    }
    const owed = turnStillOwes(campaign.id, sheet.id);
    const endsInWords = playerEndsTurnInWords(campaign, sheet);
    if (!endsInWords && (owed.swings > 0 || owed.bonusSwing)) {
      const left = owed.swings;
      const what = left > 0 ? `${left === 1 ? "1 attack" : `${left} attacks`} of this turn's Attack action to make` : `${owed.bonusSwing} to make, earned with this turn's Attack action`;
      return {
        error: `${sheet.name} still has ${what}, and their player has not ended the turn, so it stays open and nothing was changed. Narrate what has resolved, ask what else ${sheet.name} does, and stop: their player makes it or ends the turn.`,
        retry: true,
      };
    }
    // A turn whose action, bonus action and movement are all spent ends on
    // its own (turn-spent.ts), so the model's end_turn is taken for it.
    if (!endsInWords && !turnStuck(campaign) && !turnAllSpent(campaign.id, sheet.id)) {
      return {
        error: `${sheet.name}'s player has not ended the turn. Keep it open, narrate what resolved, and stop.`,
        refused: "rules",
      };
    }
    if (!turnStuck(campaign)) {
      noteTurnEndReason(turn.id, sheet.id, endsInWords ? "word" : "spent");
    }
  }
  markTurnResolved(turn, sheet.id);
  finishPassBeforeMove(campaign);
  if (!refreshFight(campaign, encounter)) {
    return { ok: true, encounterOver: true, note: "The fight ended before the turn passed on: there is no next turn. Narrate how it ended." };
  }
  // The pointer moves now, for the AI as for a person at the console, so the
  // enemies whose turns come next are the model's to play in this same reply
  // (their round has begun for them: an enemy acts once a round, counted
  // from where the pointer stands). The ones the model leaves are acted by
  // the backstop when its turn finishes (advanceAfterTurn), which reads the
  // handoff recorded here so it neither moves the pointer twice nor acts an
  // enemy the model already played. An AI's pass is announced after the
  // narration it belongs to, when its DM turn finishes (advanceAfterTurn);
  // the model reads it in this result, and plays its enemies in this turn
  // rather than holding the floor for them.
  // A person at the console says it as the End Turn button does
  // (endsTurnAnnounce), the dying it passes included.
  const ai = turn.actor === "ai";
  const advanced = advancePointer(campaign, encounter, { announce: ai ? false : endsTurnAnnounce(current), hold: !ai });
  if (!advanced) {
    return { error: "Nobody is left standing to take the next turn.", retry: true };
  }
  if (advanced.ended) {
    return { ok: true, encounterOver: true, note: "The fight ended as the turn passed on: there is no next turn. Narrate how it ended." };
  }
  const next = encounter.order[encounter.turnIndex];
  const passed = advanced.enemiesPassed
    .map((enemyId) => resolveEnemyRef(encounter.id, enemyId))
    .filter((enemy): enemy is EncounterEnemy => Boolean(enemy && enemy.status === "alive"));
  // The ones that cannot act are handed on for their line, not named among
  // those who act (issue #666: a stunned goblin was told to the model, and
  // the table, as acting before the hero).
  const now = getActiveEncounter(campaign.id) ?? encounter;
  const acting = passed.filter((enemy) => canEnemyAct({ enemy, encounter: now, kind: "action" }).ok);
  if (turn.actor === "ai") {
    const live = getActiveEncounter(campaign.id) ?? encounter;
    const earlier = live.legendary.handoff?.turnId === turn.id ? live.legendary.handoff : null;
    const wrapped = advanced.wrapped || earlier?.wrapped === true;
    // The dying it walked past, named in the pass line said after the
    // narration, as a person's End Turn names them.
    const dying = [...(earlier?.dying ?? []), ...advanced.dyingPassed];
    live.legendary.handoff = {
      turnId: turn.id,
      enemyIds: [...(earlier?.enemyIds ?? []), ...passed.map((enemy) => enemy.id)],
      ...(wrapped ? { wrapped } : {}),
      ...(dying.length ? { dying } : {}),
    };
    saveEncounter(live);
  }
  const names = acting.map((enemy) => enemy.displayName);
  // The ones at the party's side of their own will, told apart from the foes.
  const handedAllies = allyRowIds(now, acting);
  // A pass that waits for its enemies to turn the round over lands on the
  // next round's turn (issue 713). Those enemies are the last of this round,
  // not the first of the next: told "the guard acts before Jason ... It is
  // now Jason's turn (round 3)", the model had the guard go first in round 3
  // though Jason leads the order (issue 931). `round` is the round they act
  // in; `nextRound` the one that begins after them.
  const wraps = Boolean(encounter.legendary.rest?.wrap);
  const nextRound = encounter.round + (wraps ? 1 : 0);
  const cue = turn.actor === "ai" ? ` ${ENEMY_TURNS_CUE}` : "";
  const one = names.length === 1;
  const legendary = turn.actor === "ai" ? legendaryOfferLine(now) : null;
  const deed = turn.actor === "ai" && next?.kind === "pc" ? keptDeed(campaign.id, next.characterId) : null;
  const keptNext = deed && next ? keptForGm(next.name, deed) : null;
  const enemiesLine = !names.length
    ? ""
    : wraps
      ? ` ${names.join(" and ")} ${one ? "takes its turn" : "take their turns"} now, the last of round ${encounter.round}; then round ${nextRound} begins with ${next?.name}.${cue}`
      : ` ${names.join(" and ")} act${one ? "s" : ""} before ${next?.name}.${cue}`;
  return {
    ok: true,
    nextTurn: next?.name ?? null,
    round: encounter.round,
    ...(wraps ? { nextRound } : {}),
    ...(acting.length
      ? { enemiesToAct: acting.map((enemy) => ({ enemyId: enemy.id, name: enemy.displayName, ...(handedAllies.has(enemy.id) ? { ally: true } : {}) })) }
      : {}),
    note: `${sheet.name}'s turn is over.${dyingNote(advanced.dyingPassed)}${legendary ? ` ${legendary}` : ""}${enemiesLine}${turn.actor === "ai" ? alliesHandedLine(acting.filter((enemy) => handedAllies.has(enemy.id)).map((enemy) => enemy.displayName)) : ""}${wraps && names.length ? "" : ` It is now ${next?.name}'s turn (round ${nextRound}).`}${keptNext ? ` ${keptNext}` : ""}`,
  };
}

// end_turn for a creature of the fight that is no sheet: an ally at the
// party's side holds back, by the GM's choice; her action for the round is
// used, so the server's own play of the turn finds nothing left to do and
// says nothing. A foe is refused, with what to do instead.
function endAllyTurn(turn: DmTurn, encounter: Encounter, row: EncounterEnemy): ToolResult {
  if (!allyRowIds(encounter, [row]).has(row.id)) {
    return { error: foeEndTurnRefusal(row.displayName), retry: true };
  }
  // The AI plays a creature on its own turn only, as with its attack.
  const early = enemyTurnRefusal(encounter, row, turn);
  if (early) {
    return early;
  }
  const allowed = canEnemyAct({ enemy: row, encounter, kind: "action" });
  if (!allowed.ok) {
    return allowed.reason === "already_acted"
      ? { ok: true, name: row.displayName, note: `${row.displayName} has already acted this round: their turn is over.` }
      : toolError(allowed);
  }
  markEnemyActed(encounter, row.id);
  saveEncounter(encounter);
  return { ok: true, name: row.displayName, held: true, note: `${allyHoldsLine(row.displayName, "held")} Say why in the story; their turn is over.` };
}

// The GM had a friend who kept aside strike (enemy_attack, from the AI's turn
// or the console): they have joined the fight, and take their turns from now.
function noteAllyJoins(campaign: Campaign, rawArguments: string, result: ToolResult) {
  const encounter = result.error ? null : getActiveEncounter(campaign.id);
  if (!encounter?.legendary.aside?.length) {
    return;
  }
  let ref: unknown;
  try {
    ref = (JSON.parse(rawArguments || "{}") as { enemyId?: unknown }).enemyId;
  } catch {
    return;
  }
  const row = typeof ref === "string" ? resolveEnemyRef(encounter.id, ref) : null;
  if (row && keepsAside(encounter, row.id)) {
    takeSeat(encounter, row);
    saveEncounter(encounter);
    tableNote(campaign, takesPlaceLine(row.displayName), "cue-battle");
  }
}

// Why an ally's turn nobody played is no attack (ally-turn-logic.ts), or null
// for one the server plays as it does a foe's: a plain attack on the foe
// their wits pick. The table's ruling after an arc in which three allies held
// back in every round of every fight, because the GM always chose to
// (arc run 2026-12-28): a friend at the party's side takes part. An order to
// hold is still heard: the GM ends that turn with end_turn (endAllyTurn).
function allyKeepsOut(live: Encounter, enemy: EncounterEnemy, name: string): string[] | null {
  if (keepsAside(live, enemy.id)) {
    return [];
  }
  const state = enemy.npcId ? getNpcById(enemy.npcId)?.state : undefined;
  // Nobody takes a beast's claws from it (npc-creature.ts).
  const unarmed = state?.disarmed && creatureTypeOf(enemy.stats) === "humanoid";
  return unarmed || state?.custody === "captive" || !enemy.stats.attacks.some((attack) => !attack.bonusAction) ? [allyHoldsLine(name, "unarmed")] : null;
}

// An ally this badly hurt strikes from where they stand and walks into
// nothing, as a person would.
const ALLY_STAYS_AT = 0.25;

// pc_attack's endTurn: the player said the attack ends their turn
// (src/lib/dm/pc-attack-approach.ts). Once the attack resolved, or the walk
// toward the target spent the turn's movement without reaching it
// (outOfReach), the turn ends here as end_turn ends it, and the result says
// who acts next. Any other refused attack ends nothing: the model hears why
// first. A parked one
// (physical dice) waits on its roll, and its player ends the turn.
// The turn an attack sent with endTurn asked to end, ended once its last
// roll has landed on dice entered at the table (pending-roll-land.ts).
export function endTurnOnLanding(campaign: Campaign, turnId: string, characterId: string): ToolResult {
  const turn = getDmTurn(turnId);
  if (!turn) {
    return { error: "The turn the attack was made in is gone.", refused: "rules" };
  }
  const sheets = listSheets(campaign.id);
  return handleEndTurn(campaign, turn, JSON.stringify({ characterId }), sheets, new Map(sheets.map((sheet) => [sheet.id, sheet])));
}

function endTurnAfterAttack(
  campaign: Campaign,
  turn: DmTurn,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  result: ToolResult,
): ToolResult {
  const characterId = endTurnAsked(rawArguments);
  // Parked for dice entered at the table: the turn ends once the last of the
  // attack's rolls has landed (pending-roll-land.ts carryEndTurn), so the
  // open rolls carry the ask. Dropped here, "and end the turn" was lost on
  // real dice while the server's dice ended it.
  if (characterId && result[PC_ATTACK_PARKED]) {
    const sheet = sheetsById.get(characterId);
    if (turn.actor === "ai" && sheet && !aiPlaysSheet(campaign, sheet) && !playerEndsTurnInWords(campaign, sheet)) {
      return result;
    }
    for (const open of listPendingForTurn(turn.id)) {
      if (open.status === "pending" && open.attack && open.characterId === characterId) {
        setPendingAttack(open.id, { ...open.attack, endTurn: true });
      }
    }
    return result;
  }
  if (!characterId || result[PC_ATTACK_PARKED] || (result.error && !result.outOfReach)) {
    return result;
  }
  // A part refused for what the next call can put right (its creature
  // dropped to an earlier swing, an id sent wrong) keeps the turn open, as
  // the last attack refused on its own always did: ended here, "two swings at
  // the goblin, then I end my turn" lost the second swing when the first
  // killed it, and the enemies acted.
  const again = result.error ? [] : partsToSendAgain(result);
  if (again.length) {
    return {
      ...result,
      turnNotEnded: `Entr${again.length === 1 ? "y" : "ies"} ${again.join(", ")} can be sent again (at another creature, or with the id put right), so the turn stays open: end it with end_turn once those attacks are made or given up.`,
    };
  }
  // The model's endTurn on an Attack action with Extra Attack's swings
  // still to make: one swing declared as "I attack the goblin" ended a level
  // 5 fighter's turn with the second attack unmade. The same for the bonus
  // swing the Attack action earned (issue 966: a two-weapon fighter's
  // off-hand attack). Unless the player's own words end the turn, it stays
  // open, and end_turn ends it if they give the swings up.
  const owed = turn.actor === "ai" ? turnStillOwes(campaign.id, characterId) : { swings: 0, bonusSwing: null };
  const left = owed.swings;
  const ender = sheetsById.get(characterId);
  const endsInWords = ender ? playerEndsTurnInWords(campaign, ender) : false;
  if (left > 0 && !endsInWords) {
    return {
      ...result,
      turnNotEnded: `${sheetsById.get(characterId)?.name ?? "They"} still ${left === 1 ? "has 1 attack" : `has ${left} attacks`} of this turn's Attack action to make, so the turn stays open: make ${left === 1 ? "it" : "them"} with pc_attack, or call end_turn if the player gives ${left === 1 ? "it" : "them"} up.`,
    };
  }
  if (owed.bonusSwing && !endsInWords) {
    return {
      ...result,
      turnNotEnded: `${sheetsById.get(characterId)?.name ?? "They"} earned ${owed.bonusSwing} with this Attack action, so the turn stays open: their player makes it, or ends the turn (end_turn once they say so).`,
    };
  }
  const ended = handleEndTurn(campaign, turn, JSON.stringify({ characterId }), sheets, sheetsById);
  if (ended.error) {
    // The last enemy fell to the swing and the fight is over: no turn to end.
    return getActiveEncounter(campaign.id) ? { ...result, turnNotEnded: ended.error } : result;
  }
  return { ...result, turnEnded: Object.fromEntries(Object.entries(ended).filter(([key]) => key !== "ok")) };
}

// The places (from 1) of a list's parts refused with retry, past a walk that
// fell short (its movement is spent: that refusal ends a declared turn).
function partsToSendAgain(result: ToolResult): number[] {
  const parts: unknown[] = Array.isArray(result.attacks) ? result.attacks : [];
  return parts.flatMap((part, index) => {
    const entry = typeof part === "object" && part !== null ? (part as Record<string, unknown>) : {};
    return typeof entry.error === "string" && entry.retry === true && entry.outOfReach !== true ? [index + 1] : [];
  });
}

// Ends a turn its player ended in their own words, or whose action, bonus
// action and movement are all spent (src/lib/dm/turn.ts): the pointer moves
// after the narration, as for a turn end_turn resolved, and the backstop
// plays the enemies it passes (advanceAfterTurn).
export function resolveTurnFromPlayerWords(turn: DmTurn, sheetId: string, why?: TurnEndReason) {
  markTurnResolved(turn, sheetId);
  if (why) {
    noteTurnEndReason(turn.id, sheetId, why);
  }
}

// ---- dispatch ----

// Every encounter call, from the AI's turn and from the console alike. One
// that makes what a legendary action bought and is refused gives that action
// back (legendary-purchase.ts settleLegendaryFollowUp, issue 685 audit): the
// spend and its follow-up are two calls, and a swing out of reach left the
// action spent for nothing.
export function applyEncounterCall(
  campaign: Campaign,
  turn: DmTurn,
  toolName: string,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  // pc_attack only: physical-dice roster and the call id its parked to-hit
  // roll answers on resume.
  callContext?: { realDiceUserIds: Set<string>; toolCallId: string | null; prepared?: boolean },
): { result: ToolResult } {
  // Whose call it is, for what its damage counts toward (acting-party.ts).
  const { result } = withActor(actorOfCall(toolName, rawArguments, (ref) => resolveSheetRef(ref, sheets, sheetsById)?.id), () => encounterCall(campaign, turn, toolName, rawArguments, sheets, sheetsById, callContext));
  return { result: settleLegendaryFollowUp(campaign, toolName, rawArguments, result) };
}

function encounterCall(
  campaign: Campaign,
  turn: DmTurn,
  toolName: string,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  callContext?: { realDiceUserIds: Set<string>; toolCallId: string | null; prepared?: boolean },
): { result: ToolResult } {
  // A companion's unpaid share refuses its attack (issue 503,
  // src/lib/dm/party-conduct.ts).
  const conduct = conductGate(campaign, toolName, rawArguments);
  if (conduct) {
    return { result: conduct };
  }
  switch (toolName) {
    case "start_encounter": {
      // What finds them on the way finds them there, not at the inn they left.
      if (turn.actor === "ai") {
        takeToTheRoad(campaign);
      }
      const started = handleStartEncounter(campaign, rawArguments, sheets, turn.actor, callContext?.prepared, turn.conversation?.flatMap((message) => (message.role === "tool" ? [message.content] : [])));
      // Entering combat is great stress for cackle fever (afflictions.ts).
      const stress = "error" in started ? [] : afflictionsAtCombatStart(campaign, turn.id);
      return { result: stress.length ? { ...started, afflictions: stress } : started };
    }
    case RUN_PREPARED_ENCOUNTER:
      // The same start_encounter as above, with the roster, map and plan a
      // person prepared.
      return {
        result: runPreparedEncounter(campaign, rawArguments, (startArguments) =>
          applyEncounterCall(campaign, turn, "start_encounter", startArguments, sheets, sheetsById, { realDiceUserIds: new Set(), toolCallId: null, ...callContext, prepared: true }).result,
        ),
      };
    case "pc_attack": {
      const unasked = characterCallUnasked(campaign.id, turn, rawArguments, "characterId");
      if (unasked) {
        return { result: unasked };
      }
      const result = handlePcAttackParts(
        campaign,
        turn,
        rawArguments,
        sheets,
        sheetsById,
        callContext?.realDiceUserIds ?? new Set(),
        callContext?.toolCallId ?? null,
      );
      markResolvedFromArgs(campaign, turn, rawArguments, sheets, sheetsById, result);
      return { result: endTurnAfterAttack(campaign, turn, rawArguments, sheets, sheetsById, result) };
    }
    case "cast_at_enemy": {
      const unasked = characterCallUnasked(campaign.id, turn, rawArguments, "characterId");
      if (unasked) {
        return { result: unasked };
      }
      const result = handleCastAtEnemyTargets(campaign, turn, rawArguments, sheets, sheetsById);
      markResolvedFromArgs(campaign, turn, rawArguments, sheets, sheetsById, result);
      return { result };
    }
    case "cast_at_player": {
      // An enemy's spell or ability is its action, on its own turn.
      const early = enemyCallOutOfTurn(campaign.id, turn, rawArguments, "casterEnemyId");
      return { result: early ? early : handleCastAtPlayer(campaign, turn, rawArguments, sheets, sheetsById) };
    }
    case "take_action": {
      const unasked = characterCallUnasked(campaign.id, turn, rawArguments, "characterId");
      if (unasked) {
        return { result: unasked };
      }
      const result = handleTakeAction(campaign, turn, rawArguments, sheets, sheetsById);
      markResolvedFromArgs(campaign, turn, rawArguments, sheets, sheetsById, result);
      return { result };
    }
    case "use_reaction":
      return { result: handleUseReaction(campaign, turn, rawArguments, sheets, sheetsById) };
    case "end_turn": {
      const unasked = characterCallUnasked(campaign.id, turn, rawArguments, "characterId", true);
      return { result: unasked ? unasked : handleEndTurn(campaign, turn, rawArguments, sheets, sheetsById) };
    }
    case "damage_enemy":
      return { result: handleDamageEnemy(campaign, turn, rawArguments, sheets, sheetsById) };
    case "enemy_attack": {
      // The backstop calls handleEnemyAttack directly; the model's call waits
      // for the enemy's turn (src/lib/dm/enemy-turn-order.ts).
      const early = enemyCallOutOfTurn(campaign.id, turn, rawArguments, "enemyId");
      const struck = early ? early : handleEnemyAttack(campaign, turn, rawArguments, sheets, sheetsById);
      noteAllyJoins(campaign, rawArguments, struck);
      return { result: struck };
    }
    case "move_token":
      return { result: handleMoveToken(campaign, rawArguments, sheets, sheetsById, turn) };
    case "teleport_token": {
      const unasked = characterCallUnasked(campaign.id, turn, rawArguments, "casterCharacterId");
      return { result: unasked ? unasked : handleTeleportToken(campaign, rawArguments, sheets, sheetsById, turn) };
    }
    case "set_movement":
      return { result: handleSetMovement(campaign, rawArguments, sheets, sheetsById, turn) };
    case "end_encounter":
      return { result: handleEndEncounter(campaign, turn, rawArguments, sheets, sheetsById) };
    default:
      return (
        applyExtraEncounterCall(campaign, turn, toolName, rawArguments, sheets, sheetsById) ?? {
          result: { error: `Unknown encounter tool ${toolName}.`, retry: true },
        }
      );
  }
}

// ---- server-driven turn advancement ----

// The fight's floor, under a hold too: every pass sets it to the turn that
// began, and nothing else moves it while the pointer stays.
function fightFloor(campaignId: string): InitiativeFloor | null {
  const floor = getFloor(campaignId);
  return floor.mode === "initiative"
    ? floor
    : floor.mode === "hold" && floor.next.mode === "initiative"
      ? floor.next
      : null;
}

// Who holds the turn, and the order around them, before an engine call.
export type TurnHolder = {
  encounterId: string;
  order: OrderEntry[];
  turnIndex: number;
  floor: InitiativeFloor | null;
  partyCouldRise: boolean;
  // The mounted riders already prone (mount-thrown.ts): the call that lays a
  // rider prone is the one that asks for their save.
  proneRiders: string[];
  // The enemies in a pair already prone (enemy-rider-falls.ts), for the same
  // reason.
  pronePairs: string[];
};

export function turnHolder(campaignId: string): TurnHolder | null {
  const encounter = getActiveEncounter(campaignId);
  if (!encounter || !encounter.orderReady) {
    return null;
  }
  return {
    encounterId: encounter.id,
    order: [...encounter.order],
    turnIndex: encounter.turnIndex,
    floor: fightFloor(campaignId),
    partyCouldRise: partyCanRise(encounter),
    proneRiders: proneRiders(campaignId),
    pronePairs: pronePairs(campaignId),
  };
}

// Where the turn resumes after its holder left the order: the slot before
// the first entry after them that is still there, so that entry's turn is
// the next to begin. A replacement in their place (a summon turned hostile)
// is passed over, and acts at its count next round. Past the end of the
// order the step wraps, as it would have from the holder. Null while the
// holder is still in the order.
function resumeAfter(before: Pick<TurnHolder, "order" | "turnIndex">, order: OrderEntry[]): number | null {
  const holder = before.order[before.turnIndex];
  const ids = order.map(orderEntryId);
  if (ids.includes(orderEntryId(holder))) {
    return null;
  }
  for (let step = 1; step < before.order.length; step += 1) {
    const at = (before.turnIndex + step) % before.order.length;
    const index = ids.indexOf(orderEntryId(before.order[at]));
    if (index >= 0) {
      return at < before.turnIndex ? order.length - 1 : index - 1;
    }
  }
  return order.length - 1;
}

// Called where an engine call finishes (the model's tool calls, the
// console, the DM's controls, the backstop, the routes that resolve a roll
// or dismiss a companion): a holder who left the order during it (a summon
// dropped, a companion dismissed, a PC the DM took out) passes the turn on
// as an End Turn would. Not deep in the handler, which may still save the
// encounter it read before and half undo the move. A call that passed the
// turn itself (an end_turn, the DM's step) already ended the holder's: if
// they go with that pass (a summon whose spell ran out at the wrap), the
// floor has moved and nothing is left to settle.
// A prepared fight's events the call brought on happen here too, for the
// same reason (src/lib/dm/fight-events.ts); what they told the table is
// returned, for the model's turn to hear in the call's result.
// A rider the call knocked prone makes the save to stay mounted here as well
// (mount-thrown.ts): prone reaches a sheet from too many doors to ask at each.
export function settleTurn(campaign: Campaign, before: TurnHolder | null): string[] {
  // A rider the call pushed, pulled or dragged makes the same save, asked
  // first: one thrown by the move is prone by the fall, which asks no second.
  // An enemy on another enemy is asked the same way (enemy-rider-falls.ts).
  const thrown = [
    ...settleMovedRiders(campaign),
    ...(before ? settleProneRiders(campaign, before.proneRiders) : []),
    ...settleEnemyRiders(campaign, before?.pronePairs ?? null),
  ];
  if (before) {
    passOnFrom(campaign, before);
    // The call may have downed the last of the party (a blow on a dying or a
    // stable character, the death save a pass rolled).
    partyFallen(campaign, before.partyCouldRise, before.order);
  }
  return [...thrown, ...fireFightEvents(campaign)];
}

function passOnFrom(campaign: Campaign, before: TurnHolder | null) {
  if (!before || JSON.stringify(fightFloor(campaign.id)) !== JSON.stringify(before.floor)) {
    return;
  }
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter || encounter.id !== before.encounterId || !encounter.orderReady) {
    return;
  }
  const from = resumeAfter(before, encounter.order);
  if (from === null) {
    return;
  }
  // The one up next went while the enemies before them still had their
  // turns and the round had not turned over (issue 713): their turn never
  // began, so none passes on; the pointer names whoever is up next now, and
  // the rest of the walk reaches them once the enemies have gone.
  if (encounter.legendary.rest?.wrap) {
    const enemiesById = new Map(listEnemies(encounter.id).map((enemy) => [enemy.id, enemy]));
    const upNext = nextTurn(encounter.order, encounter.order.length - 1, (entry) => entryActs(entry, enemiesById, encounter.surprisedIds));
    if (upNext) {
      encounter.turnIndex = upNext.turnIndex;
      saveEncounter(encounter);
      setInitiativeFloor(campaign, encounter);
      publishEncounter(campaign.id);
    }
    return;
  }
  encounter.turnIndex = from;
  advancePointer(campaign, encounter, { leaving: before.order[before.turnIndex] });
}

// The rest of a pass that waited for the enemies it walked past (issue 713,
// passWaits), once they have had their turns: the dying after them save,
// and a walk stopped at the end of the order goes on from there, the round
// turning over, to the next who can act; the table is told where the turn
// went. `landOn`: the combatant whose turn somebody is ending, where the
// walk lands whoever else could act. Whether anything was waiting.
function finishPass(campaign: Campaign, landOn?: string, named: string[] = []): boolean {
  const encounter = getActiveEncounter(campaign.id);
  const rest = encounter?.orderReady ? encounter.legendary.rest : undefined;
  if (!encounter || !rest) {
    return false;
  }
  delete encounter.legendary.rest;
  saveEncounter(encounter);
  const saves = rest.dying ?? [];
  // Read before the saves, which may stabilize or kill them. `named`: the
  // dying an earlier step of the pass walked past, said in this line (the
  // AI's end_turn, said after its narration).
  const dying = [...named, ...dyingNames(saves)];
  if (rest.wrap) {
    encounter.turnIndex = encounter.order.length - 1;
    advancePointer(campaign, encounter, {
      rest: { saves, ...(landOn ? { landOn } : {}) },
      dyingPassed: dying,
      announce: (next, line) => `${line.trim()}${line ? " " : ""}It is now ${next.name}'s turn (round ${encounter.round}).`,
    });
    return true;
  }
  const current = encounter.order[encounter.turnIndex];
  if (current) {
    tableNote(campaign, `${dyingNote(stillDying(campaign.id, dying)).trim()}${stillDying(campaign.id, dying).length ? " " : ""}It is now ${current.name}'s turn (round ${encounter.round}).${keptNote(campaign, current)}`, "cue-battle");
  }
  for (const characterId of saves) {
    rollDeathSave(campaign, characterId);
  }
  return true;
}

// Reads the fight again into the copy a handler holds, and says whether it
// still runs. A fight that ended meanwhile (the last foe fell to a
// companion's swing, the party fell in the enemies' pass) is not refreshed
// from the copy read before: walked on, that copy announced an empty turn
// and a new round for a fight that was over, and the narrator's
// end_encounter then paid its XP a second time (issue 1492).
function refreshFight(campaign: Campaign, encounter: Encounter): boolean {
  const live = getActiveEncounter(campaign.id);
  if (!live || live.id !== encounter.id) {
    return false;
  }
  Object.assign(encounter, live);
  return true;
}

// A turn ending while the rest of the last pass still waits (the enemies
// it walked past have had their turns but nobody handed the turn on: the
// model played them and ends the next turn in the same reply) finishes it
// first, landing on the turn being ended, so the round turns over and the
// dying save before that turn passes on. The enemies due that have had
// their turns are no longer due.
function finishPassBeforeMove(campaign: Campaign) {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter?.orderReady || !encounter.legendary.rest) {
    return;
  }
  const owed = settleDue(encounter);
  saveEncounter(encounter);
  if (!owed.length) {
    releaseEnemyHold(campaign);
    beginHeldTurn(campaign);
  }
  const current = encounter.order[encounter.turnIndex];
  finishPass(campaign, current?.kind === "pc" ? current.characterId : undefined);
}

// Exported for src/lib/dm/initiative.ts: a DM's edit to the order while the
// rest of a pass waits finishes it first, as a turn ending does.
export { finishPassBeforeMove };

// options.announce: false posts no table line; a function gives the line in
// place of "It is now X's turn", posted like it before the death saves the
// pass rolls (a character can die on the one that begins their turn).
// options.leaving: the combatant whose turn ends when they are no longer at
// turnIndex, because they left the order (settleTurn); turnIndex is then
// the slot before the next turn's, -1 when that is the first.
// options.hold: false leaves the floor open past the enemies walked past
// (src/lib/dm/enemies-due.ts), for the model's own end_turn.
// options.rest: this walk is the rest of a pass that waited for the
// enemies it walked past (finishPass): no turn ends with it, `saves` are the
// death saves that pass left for after the enemies, and `landOn` lands it on
// that combatant (the turn somebody is about to end) rather than on the
// next who can act.
function advancePointer(
  campaign: Campaign,
  encounter: Encounter,
  // chained: a second step of the same move, which keeps the lair count
  // the first step passed.
  // dyingPassed: the dying a first step walked past, named in the note the
  // last step posts.
  options?: {
    announce?: boolean | PassAnnounce;
    leaving?: OrderEntry;
    hold?: boolean;
    chained?: boolean;
    dyingPassed?: string[];
    rest?: { saves: string[]; landOn?: string };
  },
): { enemiesPassed: string[]; wrapped: boolean; dyingPassed: string[]; ended?: true } | null {
  const leaving = options?.leaving ?? (options?.rest ? undefined : encounter.order[encounter.turnIndex]);
  // A turn ending is past the reaction any hit still waits on: what waited
  // lands first, before the walk reads who can act (retort-wait.ts). Left
  // waiting, a creature it slays took its next turn. The fight's end, if the
  // last foe falls, waits for the GM's next turn: the caller holds the
  // encounter it read.
  if (leaving && !options?.rest && !options?.chained) {
    landWaits(campaign, null, { holdVictory: true, tell: true });
  }
  // A controlled mount whose rider came off it has its own place in the
  // order from here on (enemy-riders.ts): made sure of on this copy of the
  // fight, the one this walk saves.
  // One steered from the middle of the fight has given its place up (issue
  // 1091), made sure of here for the same reason.
  const unseated = unseatLedMounts(encounter);
  const recovered = seatRecovered(encounter);
  if (seatFreedMounts(encounter, { settle: true }) || unseated || recovered.length) {
    saveEncounter(encounter);
  }
  if (recovered.length) {
    tableNote(campaign, recovered.map(takesPlaceLine).join(" "), "cue-battle");
  }
  const enemiesById = new Map(listEnemies(encounter.id).map((enemy) => [enemy.id, enemy]));
  // A turn held for the enemies before it has begun by the time the pointer
  // moves again (src/lib/dm/held-turn.ts).
  startHeldTurn(campaign, encounter);
  // So have the turns of the enemies before it, read before this walk can
  // turn the round over and give back the action they spent (issue 1145):
  // the ones a pass left due (settleDue), and the ones the model's own
  // end_turn handed it this reply that it played, which the backstop played
  // again after a later end_turn in the same reply ended the round. The
  // floor held for the ones that have gone opens (setInitiativeFloor keeps a
  // hold), as handing the turn on opens it.
  if (!options?.chained) {
    if (enemiesDue(encounter).length && !settleDue(encounter).length) {
      releaseEnemyHold(campaign);
    }
    const handoff = encounter.legendary.handoff;
    if (handoff) {
      handoff.enemyIds = handoff.enemyIds.filter((id) => !enemyActedThisRound(encounter, id));
    }
  }
  // A turn ending is the moment past answering any hit but one in that
  // creature's own turn (src/lib/dm/last-hit.ts). Not the rest of a pass,
  // which ends nobody's turn, nor a second step of the same move.
  if (leaving && !options?.rest && !options?.chained) {
    // Their first turn is over, and with it what they had said they do in it.
    if (leaving.kind === "pc" && encounter.legendary.kept) {
      delete encounter.legendary.kept[leaving.characterId];
    }
    closeHitsAtTurnEnd(campaign.id, encounter, leaving);
  }
  const acts = (entry: OrderEntry) => entryActs(entry, enemiesById, encounter.surprisedIds);
  const landOn = options?.rest?.landOn;
  const stopAt =
    landOn && encounter.order.some((entry) => orderEntryId(entry) === landOn)
      ? (entry: OrderEntry) => (entry.kind === "pc" ? entry.characterId === landOn : acts(entry))
      : acts;
  let next = nextTurn(encounter.order, encounter.turnIndex, stopAt);
  // Round 1 is ending: Thief's Reflexes' second turns go with it
  // (src/lib/dm/encounter-logic.ts), and the step is taken again on the
  // order the next round keeps.
  const reflexless = next?.wrapped ? withoutReflexTurns(encounter.order, encounter.turnIndex) : null;
  if (reflexless) {
    encounter.order = reflexless.order;
    encounter.turnIndex = reflexless.turnIndex;
    next = nextTurn(encounter.order, encounter.turnIndex, stopAt);
  }
  if (!next) {
    return null;
  }
  // What of this walk waits for the enemies it passes (issue 713): the dying
  // after them save once they have gone, and a walk that would turn the
  // round over after one of them stops at the end of the order, the pointer
  // naming who is up next; finishPass walks the rest.
  const waits = passWaits(
    encounter.order,
    encounter.turnIndex,
    next.turnIndex,
    (entry) => {
      const enemy = entry.kind === "enemy" ? enemiesById.get(entry.enemyId) : undefined;
      return Boolean(enemy && !keepsAside(encounter, enemy.id) && canEnemyAct({ enemy, encounter, kind: "action" }).ok);
    },
    (entry) => entry.kind === "pc" && dyingNames([entry.characterId]).length > 0,
  );
  const stop = waits.stopsAtWrap;
  const wraps = next.wrapped && !stop;
  const walkTo = stop ? encounter.order.length - 1 : next.turnIndex;
  // Every combatant from the one after the last turn to the one the pointer
  // lands on is starting a turn: enemies and the downed are walked past, and
  // an enemy's turn is taken inside the DM turn that follows.
  const starting: string[] = [];
  // The ones walked past before the order wrapped: their turn belongs to
  // the round that is ending.
  const beforeWrap: string[] = [];
  for (let index = encounter.turnIndex; ; ) {
    const wrappedHere = index + 1 >= encounter.order.length;
    index = (index + 1) % encounter.order.length;
    const id = orderEntryId(encounter.order[index]);
    starting.push(id);
    if (!wrappedHere && index > encounter.turnIndex) {
      beforeWrap.push(id);
    }
    if (index === walkTo || starting.length >= encounter.order.length) {
      break;
    }
  }
  // A controlled mount's turn is its rider's (enemy-riders.ts): what starts
  // with a turn (its Dodge ending, its Dash forgotten, its reaction back)
  // starts for it as its rider's turn does.
  for (const enemy of enemiesById.values()) {
    if (enemy.ledBy && enemy.status === "alive" && starting.includes(enemy.ledBy)) {
      starting.push(enemy.id);
    }
  }
  // Nor has one kept out of the order a turn to start: theirs start with the
  // round, so what burns the ground they lie on burns them.
  if (wraps) {
    starting.push(...(encounter.legendary.aside ?? []).filter((id) => enemiesById.get(id)?.status === "alive"));
  }
  // The enemies whose turns this walk hands out. A walk that turns the
  // round over passed none before the wrap that could act (passWaits stops
  // it there otherwise): those lost this round's turn or had it, and the new
  // round must not hand it back, so they are told as lost now, before it
  // can free them; their next turns come when the pointer reaches them.
  const preWrapEnemies = wraps ? beforeWrap.filter((id) => enemiesById.has(id)) : [];
  noteLostTurns(encounter, preWrapEnemies, enemiesById);
  // Nor a friend at the party's side who is no fighter: nobody waits for them.
  const handedOut = next.enemiesPassed.filter((id) => starting.includes(id) && !preWrapEnemies.includes(id) && !keepsAside(encounter, id));
  // The dying this walk passes who save now: not the ones after an enemy
  // still to act, nor the ones the rest of a stopped walk passes.
  const savesNow = next.pcsPassed.filter((id) => starting.includes(id) && !waits.dying.includes(id));
  // The turn the pointer leaves is over, and so are the enemies' turns it
  // handed out before (they were played in the DM turn after that move):
  // whatever lasted "until the end of" one of those turns ends now
  // (src/lib/dm/turn-end.ts). Only an effect whose awaited turn has begun
  // goes, so one laid during this very turn waits for the next.
  const turnEnd = endTurns(campaign, encounter.id, [
    ...(leaving ? [orderEntryId(leaving)] : []),
    ...enemiesById.keys(),
  ]);
  // A swallower hurt enough from inside the turn now ending saves or
  // regurgitates (src/lib/dm/swallow.ts), before any turn starts: what the
  // turns now starting do (an aura, a zone) counts toward the next.
  const swallowEnd = swallowTurnEnd(campaign, encounter);
  // Witch Bolt's beam ends with an action spent on anything else (witch-bolt.ts).
  const beamEnd = leaving?.kind === "pc" ? beamTurnEnd(campaign, encounter, leaving.characterId) : null;
  // A save that ends a condition "at the end of each of its turns" (SRD 5.1,
  // Hold Person) is made as the turn ends: by the character whose turn it
  // was, by the characters the pointer walks past (their turns start and end
  // in this move), and by the enemies walked past last move, whose turns the
  // DM turn since has taken (src/lib/dm/condition-tick.ts endTurnSaves).
  // Those enemies save only against what held them as their turns began: a
  // hold laid after a creature's turn, by the character after it, waits for
  // the end of its next turn.
  const landingId = orderEntryId(encounter.order[next.turnIndex]);
  const walkedBefore = (encounter.legendary.walked ?? []).filter((id) => enemiesById.has(id));
  const savers = new Set<string>([
    ...(leaving && leaving.kind === "pc" ? [orderEntryId(leaving)] : []),
    ...starting.filter((id) => id !== landingId && !enemiesById.has(id)),
    ...walkedBefore,
  ]);
  const heldAtStart = encounter.legendary.walkedHolds ? { holders: walkedBefore, keys: encounter.legendary.walkedHolds } : undefined;
  keepingReactions(encounter, () => endTurnSaves(campaign, encounter, [...savers], heldAtStart));
  encounter.legendary.walked = starting.filter((id) => enemiesById.has(id));
  // Initiative count 20, losing ties: the lair acts in the DM turn that
  // follows the move that passes it, or that round it does not
  // (src/lib/dm/legendary-tools.ts handleLairAction).
  const lairPassed = encounter.legendary.lair ? lairCountPassed(encounter.order, encounter.turnIndex, walkTo) : null;
  if (lairPassed) {
    encounter.legendary.lairDue = lairPassed === "after" ? encounter.round + 1 : encounter.round;
  } else if (!options?.chained) {
    delete encounter.legendary.lairDue;
  }
  // Read before the turns now starting give the legendary actions back.
  if (!options?.chained) {
    openLegendaryOffer(encounter, enemiesById.values(), leaving, handedOut);
  }
  encounter.turnIndex = next.turnIndex;
  // The action economy belongs to whoever was acting; the next combatant
  // starts clean (src/lib/dm/action-budget.ts). What the turn that is ending
  // spent is handed to the turn-end rules (a rage that was not fed) before
  // it is thrown away, so they never depend on when this row is saved.
  const endedTurn = { budget: encounter.turnBudget };
  encounter.turnBudget = null;
  // Kept as the ended turn's record (legendary-logic.ts endedTurn).
  if (endedTurn.budget) {
    encounter.legendary.endedTurn = endedTurn.budget;
  } else {
    delete encounter.legendary.endedTurn;
  }
  const lostTurns = beginTurnsOf(campaign, encounter, {
    starting,
    landing: stop ? null : landingId,
    handedOut,
    enemiesById,
    endedTurn,
    endedLines: [...turnEnd.lines, ...swallowEnd, ...(beamEnd ? [beamEnd] : [])],
  });
  if (wraps) {
    encounter.round += 1;
    // Surprise costs exactly one turn, so it is spent by the time round 1
    // has gone all the way around, and so is the lost round a wholly
    // surprised party's ambushers played in round 2.
    encounter.surprisedIds = [];
    delete encounter.legendary.ambushed;
    // New round: timed conditions tick down, save-ends conditions re-save,
    // and movement budgets refill for every token.
    tickEncounterConditions(campaign, encounter);
    const map = getBattleMapForEncounter(encounter.id);
    if (map) {
      resetRoundBudgets(map.id, encounter.round);
      publishBattleMapUpdate(campaign.id);
    }
  } else {
    // Mid-round, only the turns now starting walk again: a Thief's Reflexes
    // turn after the thief's first one, not a turn that has been taken. An
    // enemy's Dash or Disengage of an earlier turn this round (the one a
    // surprised party owed it) is no part of the turn starting
    // (src/lib/dm/enemy-turn-logic.ts, issue #621).
    forgetEnemyTurns(encounter, starting);
    const map = getBattleMapForEncounter(encounter.id);
    if (map) {
      // An independent mount's turn starts the movement of the token it
      // shares with its rider (issue 1036): the pair stands on the rider's.
      resetTurnBudgets(map.id, [...starting, ...starting.flatMap((id) => riderCarriedBy(campaign.id, id) ?? [])]);
      publishBattleMapUpdate(campaign.id);
    }
  }
  // Marked now the round the turn belongs to is the encounter's.
  costLostTurns(encounter, lostTurns, handedOut);
  carryStoredSaves(encounter);
  // A caster in the middle of a spell of a minute or more starts the turn
  // with its action already gone to the casting, stored now so the board's
  // pips and GAME STATE show it before anything is spent (long-casting.ts).
  // A stopped walk has not reached them: their turn begins with its rest.
  encounter.turnBudget = stop ? null : (castingTurnBudget(encounter, landingId) ?? encounter.turnBudget);
  if (stop || waits.dying.length) {
    // Added to, never replaced: a second step of the same move (a landing
    // that went as it began) keeps what the first left waiting.
    const rest = encounter.legendary.rest;
    const dying = [...new Set([...(rest?.dying ?? []), ...waits.dying])];
    encounter.legendary.rest = { ...(stop || rest?.wrap ? { wrap: true as const } : {}), ...(dying.length ? { dying } : {}) };
  }
  // What the turns ending and starting did may have ended the fight (a
  // banishing ray sent the last foe home at the caster's turn): nothing
  // moves on and nobody is told a turn of it. Saved and walked on, the old
  // copy set the fight running again (issue 1492).
  if (getActiveEncounter(campaign.id)?.id !== encounter.id) {
    return { enemiesPassed: [], wrapped: false, dyingPassed: [], ended: true };
  }
  encounter.waitingSeq = latestSeq(campaign.id);
  saveEncounter(encounter);
  const landed = { order: [...encounter.order], turnIndex: next.turnIndex };
  // A creature a spell made that went during the move leaves the order now,
  // after the save that would have put it back (src/lib/dm/summon-store.ts).
  const faded = sweepSummons(campaign);
  if (faded.length) {
    // The last creature of a conjuring spell gone takes the concentration
    // on it with it (src/lib/dm/concentration-upkeep.ts).
    endConcentrationOnFadedSummons(campaign, []);
  }
  if (faded.length || encounter.order.some((entry) => entry.kind === "pc" && !getSheetById(entry.characterId))) {
    Object.assign(encounter, getActiveEncounter(campaign.id) ?? encounter);
  }
  // The one the turn reached went as it began (its spell ran out at the
  // wrap, a turn-start effect dropped it): the turn passes on from them.
  // The dying the pointer walked past: their turn is the death save rolled
  // below, and the note names them so the pass never reads as the turn
  // coming straight back to whoever ended it. Read before the saves, which
  // may stabilize or kill them.
  const dyingPassed = [...(options?.dyingPassed ?? []), ...dyingNames(savesNow)];
  // The saves this walk rolls: the ones the pass it finishes left for after
  // the enemies, then the dying it passes itself.
  const saves = [...(options?.rest?.saves ?? []), ...savesNow];
  // A stopped walk has not begun the turn of the one up next: one who went
  // meanwhile is not passed on from; the rest of the walk finds who is next.
  const resume = stop ? null : resumeAfter(landed, encounter.order);
  if (stop && !encounter.order.some((entry) => orderEntryId(entry) === landingId)) {
    const again = nextTurn(encounter.order, encounter.order.length - 1, acts);
    if (again) {
      encounter.turnIndex = again.turnIndex;
      saveEncounter(encounter);
    }
  }
  if (resume !== null) {
    encounter.turnIndex = resume;
    if (options?.hold !== false) {
      holdForEnemies(campaign, encounter, handedOut);
    }
    for (const characterId of saves) {
      rollDeathSave(campaign, characterId);
    }
    const after = advancePointer(campaign, encounter, {
      ...options,
      leaving: landed.order[landed.turnIndex],
      chained: true,
      dyingPassed,
      ...(options?.rest ? { rest: { saves: [], landOn: options.rest.landOn } } : {}),
    });
    return {
      enemiesPassed: [...handedOut, ...(after?.enemiesPassed ?? [])],
      wrapped: wraps || Boolean(after?.wrapped),
      dyingPassed: after?.dyingPassed ?? dyingPassed,
      ...(after?.ended ? { ended: true as const } : {}),
    };
  }
  setInitiativeFloor(campaign, encounter);
  if (options?.hold !== false) {
    holdForEnemies(campaign, encounter, handedOut);
  }
  publishEncounter(campaign.id);
  // The pointer move is announced as a table note so the transcript can
  // never silently disagree with the banner about whose turn it is. Held for
  // the enemies due, the banner says they go first, and so does the note:
  // it is the newest line the DM turn the pass wakes answers.
  const landedOn = encounter.order[encounter.turnIndex];
  const owed = owedNamesForTable(encounter);
  const owedNote = owed.length ? ` ${owed.join(" and ")} act${owed.length === 1 ? "s" : ""} before ${landedOn.name}.` : "";
  if (typeof options?.announce === "function") {
    // The lair's count passed is said as on the plain line, which the
    // console's end_turn posted before it took this one.
    tableNote(campaign, `${options.announce(landedOn, dyingNote(stillDying(campaign.id, dyingPassed)))}${lairOpen(encounter) ? LAIR_NOTE : ""}${owedNote}${keptNote(campaign, landedOn)}`, "cue-battle");
  } else if (options?.announce !== false) {
    // A stopped walk's next turn is the next round's.
    announceTurn(campaign, encounter, `${lairOpen(encounter) ? LAIR_NOTE : ""}${owedNote}`, dyingNote(stillDying(campaign.id, dyingPassed)), encounter.round + (stop ? 1 : 0));
  }
  if (options?.hold !== false) {
    sayLostTurns(campaign, encounter);
  }
  // Downed PCs the pointer skipped make their death saves now, once per
  // pass, announced to the table as system messages and dice cards.
  for (const characterId of saves) {
    rollDeathSave(campaign, characterId);
  }
  // Nobody could act, so the turn came to a PC who cannot either: it is
  // still their turn beginning, and a downed one rolls for it, once the
  // walk has reached them.
  if (!next.acts && !stop) {
    rollDeathSave(campaign, orderEntryId(landed.order[landed.turnIndex]));
  }
  return { enemiesPassed: handedOut, wrapped: wraps, dyingPassed };
}


// The lines for the enemies a pass recorded as losing their turns (stunned,
// paralyzed, held when it came: enemies-due.ts holdForEnemies), cleared as
// they are said. One the backstop plays anyway (in `playing`) is left to
// its own line.
//
// One who is out for as long as the fight can see is said once and keeps its
// place in the order in silence after that: a creature knocked out, or a
// tracked NPC on the party's side who cannot act (a prisoner in bonds). It
// still has its turn each round (SRD 5.1: an incapacitated creature takes no
// actions, and is not out of the order), but three senseless captives each
// posting the same line every round buried the fight's own lines (issue
// 1544). A foe stunned or held for a few rounds is still said each round:
// the table is waiting on that one.
function lostTurnLines(campaignId: string, playing: string[], hidden: Set<string>): string[] {
  const encounter = getActiveEncounter(campaignId);
  if (!encounter) {
    return [];
  }
  const lost = encounter.legendary.lost ?? [];
  const before = encounter.legendary.lostSaid ?? [];
  if (!lost.length && !before.length) {
    return [];
  }
  const rows = new Map(listEnemies(encounter.id).map((enemy) => [enemy.id, enemy]));
  const lasting = (enemy: EncounterEnemy) =>
    enemy.status === "alive" &&
    Boolean(incapacitatedBy(enemy.conditions)) &&
    (isKnockedOut(enemy) || (Boolean(enemy.npcId) && encounter.sides[enemy.id] === "party"));
  // One who came to, or was cut loose, is said again the next time.
  const said = before.filter((id) => {
    const enemy = rows.get(id);
    return Boolean(enemy && lasting(enemy));
  });
  if (!lost.length && said.length === before.length) {
    return [];
  }
  const lines: string[] = [];
  for (const id of lost.filter((entry) => !playing.includes(entry))) {
    const enemy = resolveEnemyRef(encounter.id, id);
    if (!enemy || enemy.status !== "alive") {
      continue;
    }
    if (lasting(enemy)) {
      if (said.includes(enemy.id)) {
        continue;
      }
      said.push(enemy.id);
    }
    const by = incapacitatedBy(enemy.conditions) ?? spellTurnHold(enemy.conditions, "action") ?? "held";
    lines.push(standStillLine(tableName(enemy.displayName, hidden.has(enemy.id)), { why: "incapacitated", by }));
  }
  delete encounter.legendary.lost;
  if (said.length) {
    encounter.legendary.lostSaid = said;
  } else {
    delete encounter.legendary.lostSaid;
  }
  saveEncounter(encounter);
  return lines;
}

// A pass that left nobody due, so no backstop note follows: the turns it
// saw lost are said at once, in a note of their own.
function sayLostTurns(campaign: Campaign, encounter: Encounter) {
  if (enemiesDue(encounter).length) {
    return;
  }
  const lines = lostTurnLines(campaign.id, [], hiddenNow(encounter.id));
  if (lines.length) {
    tableNote(campaign, lines.join(" "), "cue-battle");
  }
}

// One enemy's turn the model left, played by the server as a held call of
// its own (backstop-calls.ts says why): its lines, or null when a d20 in it
// waits on a watcher or a player's dice, and the pass stops there.
function playSkippedEnemy(
  campaign: Campaign,
  turn: DmTurn,
  encounter: Encounter,
  enemyId: string,
  hidden: Set<string>,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): string[] | null {
  const played = runHeld(campaign, turn, { name: BACKSTOP_CALL, rawArguments: JSON.stringify({ enemyId }), toolCallId: null }, () =>
    withSettled(onItsOwnTurn(enemyId, () => playSkippedEnemyNow(campaign, turn, encounter, enemyId, hidden, sheets, sheetsById))),
  );
  return isHeldPark(played) ? null : (played as string[]);
}

// The turn's lines, with what the server spent for a seat with no card on a
// roll the creature forced (after-roll-settle.ts): this call answers in lines
// and has no result to say it on.
const withSettled = (lines: string[]) => [...lines, ...takeSettledLines().map((line) => `${line}.`)];

// The held call run again once its roll or its watcher has answered: that
// creature's turn, played and said in a note of its own. The pass goes on
// from the creature after it (continueBackstop).
registerNamedHeldRunner(BACKSTOP_CALL, (campaign, turn, call) => {
  const { enemyId } = JSON.parse(call.rawArguments || "{}") as { enemyId?: unknown };
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter || typeof enemyId !== "string") {
    return { ok: true, lines: [] };
  }
  const sheets = listSheets(campaign.id);
  const lines = withSettled(
    onItsOwnTurn(enemyId, () =>
      playSkippedEnemyNow(campaign, turn, encounter, enemyId, hiddenNow(encounter.id), sheets, new Map(sheets.map((sheet) => [sheet.id, sheet]))),
    ),
  );
  postSkippedNote(campaign, turn, lines, true);
  return { ok: true, lines };
});

// One enemy's turn the model left, played by the server: the lines it
// earns, its attack or why it made none (issue #666: the turn note named four
// foes and two lines followed; an enemy out of reach walked across the board
// with no word). Nothing only for one no longer in the fight (dead or fled,
// announced when it happened) or one whose action was already played, by
// whoever played it, who posted its line.
function playSkippedEnemyNow(
  campaign: Campaign,
  turn: DmTurn,
  encounter: Encounter,
  enemyId: string,
  hidden: Set<string>,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): string[] {
  const enemy = resolveEnemyRef(encounter.id, enemyId);
  // Read fresh: each attack before this one wrote to the encounter.
  const live = getActiveEncounter(campaign.id);
  if (!enemy || !live) {
    return [];
  }
  const name = tableName(enemy.displayName, hidden.has(enemy.id));
  // An enemy that already took its action this round, whoever played it, is
  // refused by the round's ledger (canEnemyAct). Not by having acted earlier
  // in this DM turn: one turn can span a wrap, and the new round's turn is
  // owed too.
  const allowed = canEnemyAct({ enemy, encounter: live, kind: "action" });
  if (!allowed.ok) {
    if (allowed.reason === "incapacitated") {
      const by = incapacitatedBy(enemy.conditions) ?? spellTurnHold(enemy.conditions, "action") ?? "held";
      return [standStillLine(name, { why: "incapacitated", by })];
    }
    return allowed.reason === "surprised" ? [standStillLine(name, { why: "surprised" })] : [];
  }
  // An NPC at the party's side (src/lib/dm/party-npcs-fight.ts) fights beside
  // it as the turn below plays anyone, unless something keeps them out.
  const ally = Boolean(enemy.npcId) && sideOf(live, "enemy", enemy.id, enemy) === "party";
  const keptOut = ally ? allyKeepsOut(live, enemy, name) : null;
  if (keptOut) {
    return keptOut;
  }
  if (comeThroughDoor(campaign, live, enemy.id)) {
    saveEncounter(live);
  }
  const stay = ally && enemy.currentHp <= enemy.maxHp * ALLY_STAYS_AT;
  // Turned, fleeing Fear or told to flee, it spends its turn running: its
  // attack was played here and refused, so it stood still (issue #621).
  const fled = fleeTurn(campaign, turn, enemy, sheets, sheetsById);
  if (fled) {
    return [fled];
  }
  // One whose nerve broke gets away or yields (issue 1501, morale-turn.ts):
  // the attack played here would be refused, and it would stand still.
  const broke = brokenTurn(campaign, turn, enemy, sheets, sheetsById);
  if (broke) {
    return [broke];
  }
  // Badly hurt and carrying a healing potion its author placed on it, it
  // drinks (issue 1500, carried.ts): its action, in place of anything below.
  // Never an NPC at the party's side, who is the party's to tend.
  const drank = ally ? null : potionTurn(campaign, turn, enemy, name);
  if (drank) {
    return [drank];
  }
  // A leader whose nerve held calls its broken side back (issue 1501,
  // rally-turn.ts): its action, in place of the attack played below.
  const rallied = rallyTurn(campaign, turn, enemy);
  if (rallied) {
    return [rallied];
  }
  const lines: string[] = [];
  // Command's Approach walks it to its caster; within 5 feet its turn ends.
  const drawn = approachTurn(campaign, turn, enemy, sheets, sheetsById);
  if (drawn) {
    lines.push(drawn.line);
    if (drawn.ended) {
      return lines;
    }
  }
  // Its foes are whoever stands on the other side from it now
  // (src/lib/dm/combatant.ts): the party for an enemy, the enemies for a
  // creature the party dominates, a companion that turned on the party.
  // A creature told whom to attack (a Dominate spell's order) goes for
  // that one while it stands.
  const foes = standingOn(campaign.id, live, otherSide(sideOf(live, "enemy", enemy.id, enemy)));
  // Confusion's lash-out first: the creature its d10 picked, either side.
  const lash = lashOutTarget(enemy, live.round);
  if (!foes.length && !lash) {
    return [...lines, standStillLine(name, { why: "no_foe" })];
  }
  const ordered = dominationOrderOf(enemy.conditions, enemy.conditionMeta as Record<string, Record<string, unknown>>);
  const forced = lash ?? (ordered && foes.some((foe) => foe.id === ordered) ? ordered : null);
  // A hero its side has not found is not the server's to pick either (issue
  // 1501, enemy-found.ts): the attack played here would be refused at the
  // AI's table and land at a person's, so the rule is kept before the pick,
  // whoever asked for the turn. One in its side's plain view is found here.
  const aimable = forced
    ? foes
    : foes.flatMap((foe): Combatant[] => {
        if (foe.kind !== "sheet") {
          // One the party has not been shown is not named by a creature
          // fighting for the party: its badge does not mark it either.
          return (foe.side === "foe" && hidden.has(foe.id)) || leavesBe(live, enemy, foe.enemy) ? [] : [foe];
        }
        const settled = settleFinding(campaign, live, enemy, foe.sheet);
        if (settled.note) {
          lines.push(sightedLine(foe.name));
        }
        const fresh = settled.found ? getSheetById(foe.id) : null;
        return fresh ? [{ ...foe, sheet: fresh }] : [];
      });
  // Every foe left lies asleep or knocked out: a friend does not finish them.
  if (!forced && foes.length && foes.every((foe) => foe.kind !== "sheet" && leavesBe(live, enemy, foe.enemy))) {
    return [...lines, allyHoldsLine(name, "held")];
  }
  // All of them hidden from it: it looks for them (enemy-search-turn.ts).
  const searched = aimable.length ? null : searchTurn(campaign, turn, enemy, name);
  if (searched) {
    return [...lines, searched];
  }
  // Whom its wits send it for, best first (issue 1501, wits-turn.ts): the
  // ranking the board's badge showed the table before this turn came.
  // The fight read again: Command's walk above spent some of its movement.
  const aims = forced ? [] : rankFoes(campaign, getActiveEncounter(campaign.id) ?? live, enemy, aimable);
  const ranked = forced ? [forced] : aims.map((aim) => aim.id);
  // Its breath, or another limited action of its block, when one is ready
  // and worth the turn (src/lib/dm/enemy-special.ts): before this the turn
  // the server played only ever swung an attack, so a dragon the storyteller
  // skipped never breathed. Not for a creature lashing out in Confusion or
  // under a Dominate spell's order, which says whom it attacks.
  // A person's turn is a plain attack: what else their block holds is spent
  // when the GM plays it.
  const special = forced || ally ? null : playStandInSpecial(campaign, turn, enemy.id, ranked, name, sheets, sheetsById);
  if (special) {
    // The recharge it spent shows on the GM's Hand and the tracker at once.
    publishEncounter(campaign.id);
    return [...lines, ...special];
  }
  // A target it cannot attack (Sanctuary turned it away, it is charmed by
  // them, they are on another plane) sends it to the next: SRD 5.1, it
  // "must choose a new target". Bounded by the foes there are.
  for (const targetId of ranked) {
    // Out of melee reach even after walking, it shoots if it can (a
    // Confusion lash-out is a melee attack, as the d10 says).
    const attack = lash ? undefined : backstopAttack(campaign, encounter.id, enemy, targetId);
    const result = handleEnemyAttack(
      campaign,
      turn,
      JSON.stringify({ enemyId: enemy.id, targetCharacterId: targetId, ...(attack ? { attack } : {}) }),
      sheets,
      sheetsById,
      { anySide: Boolean(lash), pickAttack: true, ...(stay ? { stay: true } : {}) },
    );
    const targetName = resolveCombatant(campaign.id, live, targetId)?.name ?? foes.find((foe) => foe.id === targetId)?.name ?? sheetsById.get(targetId)?.name ?? "a hero";
    if (!result.error) {
      // Read again: an attack from hiding may have shown where it stands.
      const stillHidden = hiddenNow(encounter.id).has(enemy.id);
      // Why this one of several, while it is the one its wits sent it for.
      const why = aims[0]?.id === targetId ? aims[0].why : undefined;
      lines.push(
        ...(why ? [aimLine(tableName(enemy.displayName, stillHidden), targetName, why)] : []),
        attackLine({
          name: tableName(enemy.displayName, stillHidden),
          target: targetName,
          attack: String(result.attack),
          swings: Array.isArray(result.swings) ? (result.swings as Array<Record<string, unknown>>) : [],
          vsAc: result.vsAc,
          fell: Boolean(result.dropped || result.dead || result.down),
          died: result.dead === true,
          note: result.note,
        }),
      );
      return lines;
    }
    const stop = attackStopOf(result.stop);
    if (stop === "target" || (stay && (stop === "held" || stop === "reach" || stop === "range" || stop === "sight"))) {
      continue;
    }
    const still: StandStill = stop
      ? stillFromStop(stop, {
          target: targetName,
          closedIn: typeof result.movedTo === "string",
          ...(typeof result.heldGround === "string" ? { holder: result.heldGround } : {}),
          ...(typeof result.stopBy === "string" ? { by: result.stopBy } : {}),
          // Command's own sentence names the creature: not for one unseen.
          ...(stop === "commanded" && !hidden.has(enemy.id) ? { line: result.error } : {}),
        })
      : { why: "other" };
    lines.push(standStillLine(name, still));
    return lines;
  }
  return [...lines, stay ? allyHoldsLine(name, "out_of_reach") : standStillLine(name, { why: "no_target" })];
}

// The auto-act fallback: enemies the model skipped this turn take their
// default attack anyway, so an enemy turn can never silently vanish. Runs
// through handleEnemyAttack, so multiattack, auto-approach, conditions, and
// real dice cards all apply; the outcome posts as a system table note the
// model narrates around next turn.
export function autoActSkippedEnemies(
  campaign: Campaign,
  turn: DmTurn,
  encounter: Encounter,
  enemyIds: string[],
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  // A person who played the enemies themselves hands the turn on with
  // play=false: only the end of those turns is applied.
  options: { play?: boolean } = {},
): string[] | null {
  const play = options.play !== false;
  const notes: string[] = [];
  // Who the table may not be told is there (the tracker's "someone unseen").
  const hidden = hiddenNow(encounter.id);
  // The ones a pass walked past while they could not act lost their turns:
  // said first, as the turns came (issue #666).
  notes.push(...lostTurnLines(campaign.id, enemyIds, hidden));
  // The enemies not played because one of them waits on a roll or a
  // watcher (playSkippedEnemy): it and the ones after it, in order.
  let rest: string[] | null = null;
  for (const [at, enemyId] of (play ? enemyIds : []).entries()) {
    const lines = playSkippedEnemy(campaign, turn, encounter, enemyId, hidden, sheets, sheetsById);
    if (!lines) {
      rest = enemyIds.slice(at);
      break;
    }
    notes.push(...lines);
  }
  // The enemies handed out have had their turns: what lasted until the end
  // of one of them ends now (src/lib/dm/turn-end.ts). Those still to play
  // end theirs when the pass goes on.
  const ended = endTurns(campaign, encounter.id, rest ? enemyIds.slice(0, enemyIds.length - rest.length) : enemyIds);
  notes.push(...ended.lines);
  if (ended.enemiesChanged) {
    publishEncounter(campaign.id);
  }
  postSkippedNote(campaign, turn, notes, play);
  return rest;
}

// What the GM left of the legendary actions a hero's turn's end offered
// (legendary-offer.ts), played and said to the table. A person at the console
// takes them from their Hand's cards; "play the rest for me" plays them here.
function playLegendaryLeft(campaign: Campaign, turn: DmTurn) {
  const sheets = fieldedSheets(campaign);
  for (const line of spendLegendaryLeft(campaign, turn, sheets, new Map(sheets.map((sheet) => [sheet.id, sheet])))) {
    tableNote(campaign, `${LEGENDARY_NOTE} ${line}`, "cue-battle");
  }
}

function postSkippedNote(campaign: Campaign, turn: DmTurn, notes: string[], play: boolean) {
  if (!notes.length) {
    return;
  }
  const seq = tableNoteSeq(campaign.id);
  const message = insertCampaignMessage({
    campaignId: campaign.id,
    seq,
    authorType: "system",
    glyph: "cue-battle",
    content: play ? `Skipped enemy turns resolve automatically: ${notes.join(" ")}` : notes.join(" "),
  });
  publishWithSeq(campaign.id, seq, "message_added", { message });
  saveDmTurn(turn);
}

// The backstop stopped on a held roll: where the close of the turn goes on
// once it is in (continueBackstop).
function holdBackstop(campaign: Campaign, turn: DmTurn, then: "narration" | "follow") {
  const live = getActiveEncounter(campaign.id);
  if (live) {
    live.legendary.backstop = { turnId: turn.id, then };
    saveEncounter(live);
  }
}

// The roll or the watcher the backstop stopped for has answered and its
// creature's turn was played (the held call's runner, above): the close of
// the turn goes on from where it stopped, the enemies after that one played
// in order, and the turn that follows woken. Called once per answer
// (backstop-resume.ts); a later creature that waits stops it again.
export function continueBackstop(campaign: Campaign, turn: DmTurn) {
  if (backstopWaiting(turn.id)) {
    return;
  }
  const encounter = getActiveEncounter(campaign.id);
  const held = encounter?.legendary.backstop;
  if (encounter && held) {
    delete encounter.legendary.backstop;
    saveEncounter(encounter);
  }
  // A person's hand-on (onPersonsTurn): it plays the rest of what is due.
  if (turn.actor === "human_dm") {
    if (encounter && enemiesDue(encounter).length) {
      const holder = turnHolder(campaign.id);
      handOnEnemyTurns(campaign, turn, true);
      settleBackstopRiders(campaign, holder);
    }
    return;
  }
  if (!held || held.turnId !== turn.id || held.then === "narration") {
    advanceAfterTurn(campaign, turn);
    return;
  }
  playEnemiesDue(campaign, turn);
  if (backstopWaiting(turn.id)) {
    holdBackstop(campaign, turn, "follow");
    return;
  }
  followTurn(campaign, turn);
}

// Called from finalize() on a successful DM turn: the pointer moves only
// when the current PC's turn was actually adjudicated this DM turn (a
// resolving tool like pc_attack or cast_at_enemy ran for them, a
// non-initiative roll of theirs landed, or the model called end_turn), so
// table talk and questions never steal anyone's turn. Enemies the pointer
// passes that the model never attacked with auto-act via the server
// fallback.
export function advanceAfterTurn(campaign: Campaign, turn?: DmTurn) {
  const before = turnHolder(campaign.id);
  advanceAfterNarration(campaign, turn);
  // What the turn and its backstop did may have left nobody able to rise.
  partyFallen(campaign, before?.partyCouldRise ?? false);
  // Somebody can take the turn again: a later stretch with nobody able to
  // counts its rounds afresh (idledOut).
  if (!turnStuck(campaign)) {
    clearIdle(getActiveEncounter(campaign.id));
  }
  // The round this close of the turn began, the blows its backstop landed:
  // the prepared events they bring on (fight-events.ts).
  fireFightEvents(campaign);
}

function advanceAfterNarration(campaign: Campaign, turn?: DmTurn) {
  const combat = fightFloor(campaign.id);
  if (!combat) {
    return;
  }
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter || !encounter.orderReady || encounter.id !== combat.encounterId) {
    return;
  }
  // The legendary actions offered as the last hero's turn ended and not
  // taken come first: that turn's end is before anyone else's.
  if (turn) {
    playLegendaryLeft(campaign, turn);
    if (!refreshFight(campaign, encounter)) {
      return;
    }
  }
  // The enemies a pass outside this turn left due, which the model may have
  // played: the backstop plays the rest, and the turn they held up begins.
  if (turn && enemiesDue(encounter).length) {
    playEnemiesDue(campaign, turn);
    // One of them waits on a roll or a watcher: the close goes on, from the
    // top, once it is in.
    if (backstopWaiting(turn.id)) {
      holdBackstop(campaign, turn, "narration");
      return;
    }
    if (!refreshFight(campaign, encounter)) {
      return;
    }
  }
  // The model's end_turn already moved the pointer in this DM turn and
  // handed it the enemies to play: the pointer stays, and only the enemies
  // it left are acted by the backstop (after the narration, as before).
  const handoff = encounter.legendary?.handoff;
  if (turn && handoff && handoff.turnId === turn.id) {
    delete encounter.legendary.handoff;
    saveEncounter(encounter);
    const sheets = listSheets(campaign.id);
    const sheetsById = new Map(sheets.map((sheet) => [sheet.id, sheet]));
    // An enemy it plays may take out the summon whose turn it is.
    const holder = turnHolder(campaign.id);
    const rest = autoActSkippedEnemies(campaign, turn, encounter, handoff.enemyIds, sheets, sheetsById);
    // A rider one of them knocked prone makes the save to stay mounted
    // (mount-thrown.ts): this close of the turn is no engine call, so
    // settleTurn never sees it.
    settleBackstopRiders(campaign, holder);
    // One of them waits on a roll or a watcher: the handoff keeps the ones
    // still to play, and the close goes on from here once it is in.
    if (rest) {
      const live = getActiveEncounter(campaign.id);
      if (live) {
        live.legendary.handoff = { ...handoff, enemyIds: rest };
        saveEncounter(live);
      }
      holdBackstop(campaign, turn, "narration");
      return;
    }
    beginHeldTurn(campaign, true);
    passOnFrom(campaign, holder);
    // The pass the model's end_turn made, said now that the narration is in,
    // with what waited for the enemies it handed over (issue 713).
    const live = getActiveEncounter(campaign.id);
    if (live && !finishPass(campaign, undefined, handoff.dying ?? [])) {
      const ended = turn.resolvedCharacterIds.flatMap((id) => {
        const why = takeTurnEndReason(turn.id, id);
        const name = why ? live.order.find((entry) => entry.kind === "pc" && entry.characterId === id)?.name : undefined;
        return why && name ? [turnEndLine(name, why)] : [];
      })[0];
      announceTurn(campaign, live, lairOpen(live) ? LAIR_NOTE : "", `${ended ? ` ${ended}` : ""}${dyingNote(stillDying(campaign.id, handoff.dying ?? []))}`);
    }
    // The turn they led to is one its owner cannot take: it is ended below,
    // now. A wake alone could find nothing posted since this turn's
    // narration, and a DM turn with nothing new to answer does not run.
    if (!turnStuck(campaign)) {
      followTurn(campaign, turn);
      return;
    }
    if (!refreshFight(campaign, encounter)) {
      return;
    }
  }
  const current = encounter.order[encounter.turnIndex];
  if (!current || current.kind !== "pc") {
    return;
  }
  // Only an explicit end_turn (the model's call, the player's End Turn
  // button, or the companion auto-act) resolves a turn now: attacks and
  // landed rolls leave the floor with the character, because they may still
  // have movement or a bonus action to spend.
  const resolved = turn !== undefined && turn.resolvedCharacterIds.includes(current.characterId);
  // A turn its owner cannot take (down, incapacitated, surprised) is ended
  // here unresolved, as the walk would have passed them: with nobody able
  // to act the pointer still rests on a PC (nextTurn), and this is what
  // moves the fight on round by round.
  const stuck = turnStuck(campaign);
  // Their attack's d20 is still with the player (open-roll-logic.ts): a
  // narration that handed the turn on, or their own words ending it, waits
  // for it as End Turn and end_turn do. A turn told while the card was open
  // (another player posted) moved the pointer here, and the swing was lost.
  if (resolved && !stuck && attackRollWithPlayer(listOpenPendingRolls(campaign.id), current.characterId, fightNow(encounter))) {
    return;
  }
  if (!resolved && !stuck) {
    // AI companion turn the model never adjudicated: the server takes the
    // basic action (like skipped enemies), so combat cannot wedge on a
    // combatant no human controls. One a player commands waits for them.
    if (turn && dmPlaysTurn(campaign, current)) {
      companionAutoAct(campaign, turn, encounter, current.characterId);
    } else {
      // The rest of a pass the backstop finished above may have walked on
      // into the next round's enemies (issue 713): they are woken for.
      const live = getActiveEncounter(campaign.id);
      if (live?.id === encounter.id && enemiesDue(live).length) {
        followTurn(campaign, turn);
      }
      return;
    }
  }
  finishPassBeforeMove(campaign);
  // The companion's swing may have felled the last foe, or the pass the
  // party: the fight is over, and nothing moves on.
  if (!refreshFight(campaign, encounter)) {
    return;
  }
  const why = resolved && !stuck ? takeTurnEndReason(turn?.id, current.characterId) : null;
  const moved = advancePointer(campaign, encounter, why ? { announce: turnEndsAnnounce(current, why) } : undefined);
  if (!moved || moved.ended) {
    return;
  }
  // A turn the model resolved goes on at once, the backstop playing the
  // enemies its pass left due. One its owner could not take was ended here,
  // outside any turn the model plays: as after an End Turn, the DM is woken
  // for them (followTurn).
  if (turn && !stuck) {
    playEnemiesDue(campaign, turn);
    if (backstopWaiting(turn.id)) {
      holdBackstop(campaign, turn, "follow");
      return;
    }
  }
  followTurn(campaign, turn);
}

// The backstop for the enemies due (handOnEnemyTurns): it plays the ones
// still owed their action and lifts the hold. An enemy it plays may take
// out the summon whose turn it is. The party's fall is checked once, after
// the whole DM turn (advanceAfterTurn).
// The riders the backstop's enemies knocked prone make the save to stay
// mounted. settleTurn asks it at the end of an engine call; the backstop
// plays enemies outside one (after the narration, or resumed after a held
// roll), so it asks here, once for the stretch it played. A turn a player
// ends or the lead skips passes outside one too, and the turn's end and the
// next one's start may knock a rider or a mount prone or push it (an
// Earthquake at its caster's turn end, a Gust of Wind at a turn's start):
// asked there as well, before anyone acts. Left to the next engine call, a
// pair both knocked prone was already prone as that call began, so nobody
// was asked and the rider sat on its fallen mount.
function settleBackstopRiders(campaign: Campaign, holder: TurnHolder | null) {
  settleMovedRiders(campaign);
  if (holder) {
    settleProneRiders(campaign, holder.proneRiders);
  }
  settleEnemyRiders(campaign, holder?.pronePairs ?? null);
}

function playEnemiesDue(campaign: Campaign, turn: DmTurn) {
  const holder = turnHolder(campaign.id);
  handOnEnemyTurns(campaign, turn, true);
  // The blows it played have landed even when it stops on a held roll: a
  // rider they knocked prone makes the save now (mount-thrown.ts).
  settleBackstopRiders(campaign, holder);
  // Stopped on a held roll: the hold stays up until the pass goes on.
  if (backstopWaiting(turn.id)) {
    return;
  }
  passOnFrom(campaign, holder);
}

// What follows this DM turn: a DM turn woken for what comes next, or, with
// none to follow, the backstop playing any enemies due now, so no hold
// stays up with no turn coming to lift it.
function followTurn(campaign: Campaign, turn?: DmTurn) {
  if (wakeForNextTurn(campaign) || !turn) {
    return;
  }
  // Nobody is woken to be offered the legendary action this pass opened.
  playLegendaryLeft(campaign, turn);
  const encounter = getActiveEncounter(campaign.id);
  if (encounter && enemiesDue(encounter).length) {
    playEnemiesDue(campaign, turn);
    if (backstopWaiting(turn.id)) {
      holdBackstop(campaign, turn, "follow");
    }
  }
}

// Whether the turn rests on a player character who cannot take it (down,
// incapacitated, surprised), read fresh.
export function turnStuck(campaign: Campaign): boolean {
  const encounter = getActiveEncounter(campaign.id);
  const current = encounter?.orderReady ? encounter.order[encounter.turnIndex] : undefined;
  if (!encounter || current?.kind !== "pc") {
    return false;
  }
  const enemiesById = new Map(listEnemies(encounter.id).map((enemy) => [enemy.id, enemy]));
  return !entryActs(current, enemiesById, encounter.surprisedIds);
}

// After the backstop, read fresh (it may have dropped the PC the pointer
// now rests on). An AI companion's turn wakes the DM to play it, the
// auto-act above being the safety net. Enemies due, or a turn its owner
// cannot take, wake it too, but only while a round can still change
// something (an enemy standing, a PC standing or dying): past that each
// wake is a model call with nothing to show. Whether it woke the DM.
function wakeForNextTurn(campaign: Campaign): boolean {
  const encounter = getActiveEncounter(campaign.id);
  const next = encounter?.orderReady ? encounter.order[encounter.turnIndex] : undefined;
  if (!encounter || next?.kind !== "pc") {
    return false;
  }
  const stuck = turnStuck(campaign);
  if (enemiesDue(encounter).length || stuck) {
    if (!enemyStanding(encounter) || !partyCanRise(encounter)) {
      return false;
    }
    if (stuck && idledOut(campaign, encounter)) {
      return false;
    }
  } else if (!dmPlaysTurn(campaign, next)) {
    return false;
  }
  wake(campaign, encounter);
  return true;
}

// Rounds the fight may go round on its own with nobody able to act: a
// minute, as long as the common timed conditions last. Past that the enemy
// standing may be one that can never reach or harm anyone (held itself, out
// of reach, the condition laid with no end), and each wake would be a model
// call with nothing to show, for ever. The table moves it on by hand (End
// Turn, the lead's skip), which starts the count again.
const IDLE_ROUNDS = 10;

// Whether the stretch with nobody able to act has run past IDLE_ROUNDS: the
// table is told once, and the DM is no longer woken for it.
function idledOut(campaign: Campaign, encounter: Encounter): boolean {
  const idle = encounter.legendary.idle;
  if (!idle) {
    encounter.legendary.idle = { since: encounter.round };
    saveEncounter(encounter);
    return false;
  }
  if (encounter.round - idle.since <= IDLE_ROUNDS) {
    return false;
  }
  if (!idle.told) {
    encounter.legendary.idle = { ...idle, told: true };
    saveEncounter(encounter);
    tableNote(
      campaign,
      `Nobody has been able to act for ${IDLE_ROUNDS} rounds: the fight waits for the table. End Turn or the lead's skip moves it on.`,
      "cue-battle",
    );
  }
  return true;
}

function clearIdle(encounter: Encounter | null) {
  if (encounter?.legendary.idle) {
    delete encounter.legendary.idle;
    saveEncounter(encounter);
  }
}

// A DM turn the server asks for runs only when something was posted after
// the last narration (startDmTurn), so when nothing was, whose turn it is
// is said again first: it is also what the woken turn answers.
function wake(campaign: Campaign, encounter: Encounter) {
  const [last] = listRecentMessages(campaign.id, 1);
  if (last?.authorType === "dm") {
    announceTurn(campaign, encounter);
  }
  wakeDm(campaign.id);
}

const LAIR_NOTE = " Initiative 20: the lair stirs (lair_action).";

// The lair's count 20 has passed this move and the lair has not acted on it.
function lairOpen(encounter: Encounter): boolean {
  const due = encounter.legendary.lairDue;
  return encounter.legendary.lair && due !== undefined && encounter.legendary.lairUsedRound !== due;
}

// A pass the caller words (passTurnLine), given where the turn lands and the
// sentence naming the dying it walked past.
type PassAnnounce = (next: OrderEntry, dying: string) => string;

// A pass note: its opening ("Kara ends their turn."), the dying the pointer
// walked past with the death save that is their turn, and where the turn
// lands. A turn that comes round to the one it left says so: "Kara ends
// their turn. It is now Kara's turn." read as the same line twice.
function passTurnLine(opening: string, from: OrderEntry | undefined, next: OrderEntry, dying: string): string {
  const again = from !== undefined && orderEntryId(from) === orderEntryId(next);
  return `${opening}${dying} It is ${again ? `${next.name}'s turn again` : `now ${next.name}'s turn`}.`;
}

// A hero's turn ended by whoever may end it: the End Turn button
// (endOwnTurn) and the console's end_turn (handleEndTurn) post this one line.
function endsTurnAnnounce(from: OrderEntry): PassAnnounce {
  return (next, dying) => passTurnLine(`${from.name} ends their turn.`, from, next, dying);
}

// A hero's turn that ended with no End turn pressed says which of the two
// other ways it ended (turn-end-reason-logic.ts): before, the table read only
// "It is now Ilvane's turn" and could not tell why Grusha's was over with
// movement left (arc run 2026-12-26, F48).
function turnEndsAnnounce(from: OrderEntry, why: TurnEndReason): PassAnnounce {
  return (next, dying) => passTurnLine(turnEndLine(from.name, why), from, next, dying);
}

// Why the turn a DM turn resolved ended, kept until its pass is said. In
// memory only: a restart between the narration and the pass costs the reason
// and nothing else.
const turnEndReasons = new Map<string, { sheetId: string; why: TurnEndReason }>();
const REASONS_KEPT = 50;

function noteTurnEndReason(turnId: string, sheetId: string, why: TurnEndReason) {
  turnEndReasons.delete(turnId);
  turnEndReasons.set(turnId, { sheetId, why });
  if (turnEndReasons.size > REASONS_KEPT) {
    turnEndReasons.delete([...turnEndReasons.keys()][0]);
  }
}

function takeTurnEndReason(turnId: string | undefined, sheetId: string): TurnEndReason | null {
  const kept = turnId ? turnEndReasons.get(turnId) : undefined;
  if (!turnId || !kept || kept.sheetId !== sheetId) {
    return null;
  }
  turnEndReasons.delete(turnId);
  return kept.why;
}

// The names of the characters among these who roll a death save as the turn
// passes them (src/lib/dm/death.ts rollDeathSave): at 0 HP, neither stable
// nor dead.
function dyingNames(characterIds: string[]): string[] {
  return characterIds.flatMap((id) => {
    const sheet = getSheetById(id);
    const track = sheet?.deathSaves;
    return sheet && track && !track.stable && !track.dead && sheet.currentHp <= 0 ? [sheet.name] : [];
  });
}

// Of the dying a pass walked past, the ones still dying as the line goes
// out: the enemies' turns between the pass and its line may have killed one,
// or a natural 20 brought them back, and the table read "Sera is dying"
// under "Sera is killed outright by massive damage" (play test 2026-12-19).
function stillDying(campaignId: string, names: readonly string[]): string[] {
  const dying = new Set(dyingNames(listSheets(campaignId).map((sheet) => sheet.id)));
  return names.filter((name) => dying.has(name));
}

function dyingNote(names: string[]): string {
  const unique = [...new Set(names)];
  if (!unique.length) {
    return "";
  }
  const listed = unique.length === 1 ? unique[0] : `${unique.slice(0, -1).join(", ")} and ${unique.at(-1)}`;
  return unique.length === 1
    ? ` ${listed} is dying: their turn is a death save.`
    : ` ${listed} are dying: each of their turns is a death save.`;
}

// The plain pass line, for a move no hero's End Turn made (the GM's step
// forward, a companion the server played, a turn its owner cannot take, the
// AI's end_turn after its narration). `dying` names those walked past, as the
// worded line does (dyingNote): without it the death save posted beside the
// pass read as the turn skipping a hero for no reason. `round`: the round the
// turn is in, the next one for a pass still waiting on its enemies to turn
// this one over (issue 713).
function announceTurn(campaign: Campaign, encounter: Encounter, extra = "", dying = "", round = encounter.round) {
  const current = encounter.order[encounter.turnIndex];
  if (current) {
    tableNote(campaign, `${dying ? `${dying.trim()} ` : ""}It is now ${current.name}'s turn (round ${round}).${extra}${keptNote(campaign, current)}`, "cue-battle");
  }
}

// What the player whose turn it now is said they do as the fight broke out
// (kept-deeds.ts), on whichever line says the turn is theirs.
function keptNote(campaign: Campaign, entry: OrderEntry): string {
  return entry.kind === "pc" ? keptForTable(campaign.id, entry.characterId) : "";
}

function tableNote(campaign: Campaign, content: string, glyph: SystemGlyph) {
  const seq = tableNoteSeq(campaign.id);
  const message = insertCampaignMessage({ campaignId: campaign.id, seq, authorType: "system", glyph, content });
  publishWithSeq(campaign.id, seq, "message_added", { message });
}

// Somebody on the foes' side still in the fight: an enemy standing, or a
// character fighting against the party (src/lib/dm/combatant.ts). A creature
// the party dominates fights for it and is no foe standing.
function enemyStanding(encounter: Encounter): boolean {
  return standingOn(encounter.campaignId, encounter, "foe").length > 0;
}

// The moment the party falls, said once; called after every pass and
// engine call with whether the party could rise before it. All the party's
// side dead (characters, companions, summons), an enemy standing and no DM's
// combatant in the order who could raise them: the fight is lost, as the
// engine calls a victory. Somebody only stable (healing brings them round,
// SRD 5.1) or a DM's combatant in the order: the ending is the story's, so
// the table is told and the DM woken once to say it.
function partyFallen(campaign: Campaign, couldRise: boolean, orderBefore?: OrderEntry[]) {
  const encounter = getActiveEncounter(campaign.id);
  // The party is the characters on its side: a companion fighting against
  // it is no member whose fall loses the fight (src/lib/dm/combatant.ts).
  const party = encounter ? sheetsOnSide(campaign.id, encounter, "party") : [];
  if (!encounter || !encounter.orderReady || !party.length) {
    return;
  }
  if (!enemyStanding(encounter) || partyCanRise(encounter)) {
    return;
  }
  // A character who left the order alive in this call (a Fathomless Plunge
  // taking the living away from a dead friend) went, they did not fall: the
  // fight is the GM's to end as the story has it (party_fled), never lost
  // because only the dead are left on the board.
  const leftAlive = (orderBefore ?? []).some((entry) => entry.kind === "pc"
    && !encounter.order.some((now) => now.kind === "pc" && now.characterId === entry.characterId)
    && getSheetById(entry.characterId)?.deathSaves?.dead !== true);
  if (leftAlive) {
    return;
  }
  // A DM's own combatant in the order (an "npc" slot) may yet raise them:
  // the ending is the story's then, as below.
  const allDead = party.every((sheet) => sheet.deathSaves?.dead === true) && !encounter.order.some((entry) => entry.kind === "npc");
  if (allDead) {
    const sheets = listSheets(campaign.id);
    // A turn for the fight's end and its records, closed as soon as it is
    // used, as an opportunity attack's is (src/lib/dm/opportunity-strike.ts).
    // Its writes are kept under the turn the fall came in, or, with none (a
    // death save rolled as a player's End Turn passed, a blow from a token's
    // own walk), under this one: written with no turn at all, the fight's end
    // was kept nowhere, and no "Revert this turn" could open the fight again
    // (issue 968), as fight-events.ts already scopes its stand-in.
    const turn = openStandInTurn(campaign.id);
    const finish = () => finishEncounter(campaign, turn, encounter, "party_defeated", sheets, new Map(sheets.map((sheet) => [sheet.id, sheet])));
    try {
      if (currentTurnId()) {
        finish();
      } else {
        runInTurnScope(turn.id, finish);
      }
    } finally {
      closeStandInTurn(turn);
    }
    tableNote(campaign, "Every character has fallen: the fight is lost.", "cue-death");
  } else if (couldRise) {
    tableNote(campaign, "Every character is down and none can rise on their own.", "cue-death");
  } else {
    return;
  }
  wakeDm(campaign.id);
}

// Somebody a round can still change: a PC in the order not dead and not
// stable at 0 hit points (standing, or dying with death saves to roll). Only
// a death track that says so counts as down for good.
function partyCanRise(encounter: Encounter): boolean {
  return sheetsOnSide(encounter.campaignId, encounter, "party").some(
    (sheet) => !sheet.deathSaves?.dead && !(sheet.currentHp <= 0 && sheet.deathSaves?.stable),
  );
}

// The companion analog of autoActSkippedEnemies: nearest living enemy,
// basic attack through the full pc_attack engine (range checks, conditions,
// advantage, damage application), outcome posted as a table note. The turn
// counts as resolved even when the attack is out of reach, so initiative
// always moves on. A companion with Extra Attack makes every swing of its
// Attack action, the ones the model left included, or the turn would end
// with attacks still owed. A swing after the first stays on the creature
// the last one struck while it stands.
function companionAutoAct(
  campaign: Campaign,
  turn: DmTurn,
  encounter: Encounter,
  characterId: string,
) {
  markTurnResolved(turn, characterId);
  const sheet = getSheetById(characterId);
  // A dying companion's death save posts its own line; a stunned or held one
  // says why its turn passed (issue #666: it passed in silence).
  if (!sheet || sheet.currentHp <= 0) {
    return;
  }
  if (isIncapacitated(sheet.conditions)) {
    postCompanionTurn(campaign, turn, sheet.name, [standStillLine(sheet.name, { why: "incapacitated", by: incapacitatedBy(sheet.conditions) ?? "unable to act", their: true })]);
    return;
  }
  // The creatures standing on the other side from it: the enemies for a
  // companion of the party, the party for one that turned on it
  // (src/lib/dm/combatant.ts).
  const mySide = sideOf(encounter, "sheet", sheet.id);
  // Confusion's lash-out (confusion.ts): the creature its d10 picked, and no
  // other, whichever side it is on, struck once.
  const lash = lashOutTarget(sheet, encounter.round);
  const picked = lash ? resolveTargetFoe(campaign.id, encounter, lash) : null;
  const foes = () =>
    picked
      ? [picked]
      : standingOn(campaign.id, encounter, otherSide(mySide)).map((foe) => (foe.kind === "enemy" ? foe.enemy : sheetFoeView(encounter.id, foe.sheet)));
  // This companion's budget for the turn, read fresh after each swing.
  const budgetNow = (): TurnBudget | null => {
    const live = getActiveEncounter(campaign.id);
    const budget = live?.turnBudget ?? null;
    return live && budgetApplies(budget, sheet.id, live.round) ? budget : null;
  };
  const swingsLeft = (budget: TurnBudget | null) => Boolean(budget && budget.attacksMade > 0 && attacksLeft(budget) > 0);
  // A companion whose action this turn already went on something (a spell,
  // a potion, a Dash) is not given a second one; its turn simply ends. One
  // part way through its Attack action still has the rest of it.
  const opening = budgetNow();
  if (opening?.actionUsed && !swingsLeft(opening)) {
    return;
  }
  let lastTarget = opening?.struck?.at(-1)?.target ?? null;
  const notes: string[] = [];
  // Bounded by the most attacks one Attack action holds (a 20th-level
  // fighter's four), so a budget that never fills cannot spin here.
  for (let swing = 0; swing < 4; swing += 1) {
    const enemies = foes();
    if (!enemies.length) {
      if (!notes.length) {
        notes.push(standStillLine(sheet.name, { why: "no_foe" }));
      }
      break;
    }
    const target = enemies.find((enemy) => enemy.displayName === lastTarget) ?? nearestTo(sheet.id, encounter.id, enemies);
    // Out of reach: it walks to the target first, as the enemies the server
    // plays do (src/lib/dm/companion-approach.ts), unless the walk falls
    // short and a weapon it carries shoots from here (companionShot). A
    // Confusion lash-out is a melee attack.
    const live = getActiveEncounter(campaign.id) ?? encounter;
    const shot = picked ? null : companionShot(campaign, live, sheet, target);
    const walked = shot ? null : approachForCompanion(campaign, live, sheet, target);
    const mover = walked ? getSheetById(sheet.id) ?? sheet : sheet;
    // The whole table, as every other attack is handed: a blow that fells
    // the last foe ends the fight, and its XP goes to those the sheets name.
    // Handed the companion alone, it took the fight's XP alone (issue 1491).
    const party = listSheets(campaign.id).map((each) => (each.id === mover.id ? mover : each));
    const result = handlePcAttack(
      campaign,
      turn,
      JSON.stringify({ characterId: mover.id, targetEnemyId: target.id, ...(shot ? { weapon: shot } : {}) }),
      party,
      new Map(party.map((each) => [each.id, each])),
      new Set<string>(),
      null,
      { anySide: Boolean(picked) },
    );
    // A refusal in the table's words: the tool's text is written for the
    // model, and it went to the table whole (issue #666). Out of reach after
    // the walk, the walk is part of that line.
    // checkPcAttackRange names the square to close in to (closeIn) only for
    // a target out of melee reach.
    const outOfReach = Boolean(result.error && (result.outOfReach || typeof result.closeIn === "string"));
    const refusal = result.error
      ? standStillLine(sheet.name, outOfReach ? { why: "reach", target: target.displayName, closedIn: Boolean(walked) } : { why: "other" })
      : null;
    notes.push(
      refusal && outOfReach
        ? refusal
        : (walked ? `${walked} ` : "") +
        (refusal
          ? refusal
          : result.hit
            ? `${sheet.name} attacks ${target.displayName} with ${String(result.weapon ?? "their weapon")} and hits for ${String(result.damage)} damage${result.dead ? `, slaying ${target.displayName}!` : "."}`
            : `${sheet.name} attacks ${target.displayName} but misses.`),
    );
    lastTarget = target.displayName;
    if ("error" in result || picked || !swingsLeft(budgetNow())) {
      break;
    }
  }
  postCompanionTurn(campaign, turn, sheet.name, notes);
}

// The table note for a companion turn the server played.
function postCompanionTurn(campaign: Campaign, turn: DmTurn, name: string, notes: string[]) {
  if (!notes.length) {
    return;
  }
  const seq = tableNoteSeq(campaign.id);
  const message = insertCampaignMessage({
    campaignId: campaign.id,
    seq,
    authorType: "system",
    glyph: "cue-battle",
    content: `${name}'s turn resolves automatically: ${notes.join(" ")}`,
  });
  publishWithSeq(campaign.id, seq, "message_added", { message });
  saveDmTurn(turn);
}

// The foe whose token stands nearest this character's on the board, or the
// first one when there is no board to measure on.
function nearestTo(sheetId: string, encounterId: string, enemies: EncounterEnemy[]): EncounterEnemy {
  const map = getBattleMapForEncounter(encounterId);
  const myToken = map ? getTokenByRef(map.id, sheetId) : null;
  let target = enemies[0];
  if (map && myToken) {
    let best = Number.POSITIVE_INFINITY;
    for (const enemy of enemies) {
      const token = getTokenByRef(map.id, enemy.id);
      if (!token) {
        continue;
      }
      const distance = tilesApart(token, myToken);
      if (distance < best) {
        best = distance;
        target = enemy;
      }
    }
  }
  return target;
}

// Self-service turn end: the current player declares their combat turn done
// (attack landed, movement spent or declined). Same shape as the lead skip
// below; the caller wakes the DM so intervening enemies still act.
// The player's own End Turn. In a fight whose plan still holds an event it
// runs as a turn of its own (fight-events.ts asEventTurn), so an event it
// brings on goes back with the round it began.
// "held": the move waits on a watcher's stop (src/lib/dm/turn-hold.ts).
// `why`: the turn ended with no End Turn pressed (the walk that spent the
// last of it, battle-map/move), and its line says so.
export function endOwnTurn(campaignId: string, userId: string, why?: TurnEndReason): boolean | "held" {
  return asEventTurn(campaignId, () => endOwnTurnNow(campaignId, userId, why));
}

// The held move, once its stop has closed (turn-hold.ts runHeldMove).
export function endHeldOwnTurn(campaignId: string, characterId: string): boolean {
  return asEventTurn(campaignId, () => {
    const campaign = getCampaignById(campaignId);
    return campaign ? passOwnTurn(campaign, characterId) : false;
  });
}

function endOwnTurnNow(campaignId: string, userId: string, why?: TurnEndReason): boolean | "held" {
  const campaign = getCampaignById(campaignId);
  const encounter = getActiveEncounter(campaignId);
  if (!campaign || !encounter || !encounter.orderReady) {
    return false;
  }
  const current = encounter.order[encounter.turnIndex];
  // A companion nobody commands is the GM's to play at a table a person
  // runs, and the GM ends its turn as they would a hero's.
  const companion = gmCompanionTurn(campaign, userId);
  const gmPlays = Boolean(companion && current?.kind === "pc" && companion.id === current.characterId);
  if (!current || current.kind !== "pc" || (turnUserId(campaign, current) !== userId && !gmPlays)) {
    return false;
  }
  // The enemies before this turn have not had theirs yet: a second pass
  // would leave them behind. Those the model's own end_turn handed it hold
  // the turn while its reply plays them (held-turn.ts), as the walk and the
  // sheet already refused; End Turn ended it under them (issue 1145).
  if (enemiesOwedTurn(encounter).length || enemiesAheadOf(encounter, current.characterId).length || encounter.legendary.heldMove) {
    return false;
  }
  // Their attack's d20 is still with them: ended now, the swing would never
  // land (open-roll-logic.ts). endTurnRefusal says which card to answer.
  if (attackRollWithPlayer(listOpenPendingRolls(campaignId), current.characterId, fightNow(encounter))) {
    return false;
  }
  // Their own move is still with the GM (own-line-waits-logic.ts): ended
  // now, the reply that answers it would find the turn gone.
  if (ownMoveWithGm(campaignId, current.characterId)) {
    return false;
  }
  // A watcher who could answer a save this move rolls: the move waits on
  // their choice (src/lib/dm/turn-hold.ts).
  if (holdMoveForWatch(campaign, encounter, current.characterId)) {
    return "held";
  }
  return passOwnTurn(campaign, current.characterId, why);
}

// Whether the hero's own move since the GM last narrated is still waiting on
// a GM reply that is owed or running. With no reply on its way (a person
// runs the table, or the reply failed and the table reads its retry line)
// nothing is being answered, and End turn is taken as before: a hold with
// nothing to end it would lock the player in.
export function ownMoveWithGm(campaignId: string, characterId: string): boolean {
  if (getDmStatus(campaignId) === "idle" && !turnRequested(campaignId)) {
    return false;
  }
  return ownLineWaiting(listRecentMessages(campaignId, 50), characterId) !== null;
}

// The move off a character's turn as their End Turn makes it.
function passOwnTurn(campaign: Campaign, characterId: string, why?: TurnEndReason): boolean {
  const encounter = getActiveEncounter(campaign.id);
  const current = encounter?.orderReady ? encounter.order[encounter.turnIndex] : undefined;
  if (!encounter || current?.kind !== "pc" || current.characterId !== characterId) {
    return false;
  }
  finishPassBeforeMove(campaign);
  // The rest of the enemies' pass ended the fight: the turn is over with it.
  if (!refreshFight(campaign, encounter)) {
    return true;
  }
  const couldRise = partyCanRise(encounter);
  // A person moved the fight on: the rounds it may go round alone start
  // again (idledOut). The pass below saves it.
  delete encounter.legendary.idle;
  const holder = turnHolder(campaign.id);
  const moved = advancePointer(campaign, encounter, { announce: why ? turnEndsAnnounce(current, why) : endsTurnAnnounce(current) });
  if (!moved) {
    return false;
  }
  if (moved.ended) {
    return true;
  }
  settleBackstopRiders(campaign, holder);
  // The death saves the pass rolled may have left nobody able to rise.
  partyFallen(campaign, couldRise);
  // A round this pass began brings on its prepared events (fight-events.ts).
  fireFightEvents(campaign);
  return true;
}

// Why endOwnTurn said no, in the End Turn button's words. The pointer is on
// this player while the floor waits for the enemies before them: their turn
// has not come yet, and "not your combat turn" would contradict the Hand.
// The enemies still owed a turn, as a line the whole table reads may name
// them: one the DM keeps off the board is "someone unseen" there, as on the
// tracker (src/lib/db/encounter-view.ts). The turn note and a player's End
// Turn refusal used to name a hidden ambusher outright.
// `also`: more enemies the turn waits on (those an AI reply still plays).
function owedNamesForTable(encounter: Encounter, also: EncounterEnemy[] = []): string[] {
  const map = getBattleMapForEncounter(encounter.id);
  const hidden = new Set(map ? listHiddenRefIds(map.id) : []);
  return [...new Set([...enemiesOwedTurn(encounter), ...also].map((enemy) => (hidden.has(enemy.id) ? "someone unseen" : enemy.displayName)))];
}

export function endTurnRefusal(campaignId: string, userId: string): string {
  const encounter = getActiveEncounter(campaignId);
  const current = encounter?.orderReady ? encounter.order[encounter.turnIndex] : undefined;
  const waiting = current?.kind === "pc" ? heldMoveLine(encounter, current.characterId) : null;
  if (waiting) {
    return waiting;
  }
  const campaign = getCampaignById(campaignId);
  // A dominated character's turn is the DM's (companion-command.ts).
  const held = current?.kind === "pc" && current.userId === userId ? getSheetById(current.characterId) : null;
  const dominated = held ? dominatedRefusal(campaignId, held) : null;
  if (dominated) {
    return dominated;
  }
  if (encounter && campaign && current?.kind === "pc" && turnUserId(campaign, current) === userId) {
    const withPlayer = attackRollWithPlayer(listOpenPendingRolls(campaignId), current.characterId, fightNow(encounter));
    const ahead = enemiesAheadOf(encounter, current.characterId);
    if (withPlayer && !enemiesOwedTurn(encounter).length && !ahead.length) {
      return endTurnWaitsLine(withPlayer);
    }
    if (!enemiesOwedTurn(encounter).length && !ahead.length && ownMoveWithGm(campaignId, current.characterId)) {
      return endTurnAnsweringLine(current.name);
    }
    const waiting = owedNamesForTable(encounter, ahead);
    if (waiting.length) {
      const one = waiting.length === 1;
      return `${waiting.join(" and ")} ${one ? "acts" : "act"} first: wait for ${one ? "its turn" : "their turns"}, then take yours.`;
    }
  }
  return "It is not your combat turn.";
}

// A person running the fight hands the turn on after the enemies the pointer
// walked past (src/lib/dm/enemies-due.ts): with play, the server plays the
// ones still owed their action, as the AI's backstop would; either way their
// turns end and the floor opens for the player up next.
export function handOnEnemyTurns(campaign: Campaign, turn: DmTurn, play: boolean): string | null {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter || !encounter.orderReady) {
    return "No fight is running.";
  }
  if (play) {
    playLegendaryLeft(campaign, turn);
    if (!refreshFight(campaign, encounter)) {
      return null;
    }
  }
  const due = encounter.legendary.due ?? [];
  delete encounter.legendary.due;
  saveEncounter(encounter);
  if (due.length) {
    const sheets = fieldedSheets(campaign);
    const sheetsById = new Map(sheets.map((sheet) => [sheet.id, sheet]));
    const rest = autoActSkippedEnemies(campaign, turn, encounter, due, sheets, sheetsById, { play });
    // One of them waits on a roll or a watcher (playSkippedEnemy): it and the
    // ones after it stay due and the hold stays up; the pass goes on once the
    // answer is in (continueBackstop).
    if (rest) {
      const live = getActiveEncounter(campaign.id);
      if (live) {
        live.legendary.due = [...new Set([...rest, ...(live.legendary.due ?? [])])];
        saveEncounter(live);
      }
      publishEncounter(campaign.id);
      return null;
    }
  }
  // Their turns have ended: what answers a creature ending its turn near
  // has that record now, before the character up next acts.
  if (due.length) {
    recordEnemyTurnEnds(campaign.id, encounter, due);
  }
  openTurnUpNext(campaign, due.length > 0);
  return null;
}

// The enemies before the character up next have had their turns: the hold
// lifts and theirs begins (src/lib/dm/held-turn.ts), with what the pass left
// for after them, the round turning over and the dying's saves (issue 713).
function openTurnUpNext(campaign: Campaign, enemiesPlayed: boolean) {
  releaseEnemyHold(campaign);
  beginHeldTurn(campaign, true);
  finishPass(campaign);
  if (enemiesPlayed) {
    deathSaveAsTurnBegins(campaign);
  }
  publishEncounter(campaign.id);
}

// The last enemy the turn up next was held for has left the fight without
// taking its turn (src/lib/dm/fight-removal.ts): nobody is left to hand the
// turn on, so it opens now, and a table the AI runs is woken for a turn it
// plays, as after any other pass.
export function openTurnHeldForNobody(campaign: Campaign) {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter?.orderReady || enemiesDue(encounter).length) {
    return;
  }
  openTurnUpNext(campaign, true);
  if (!personRunsTable(campaign)) {
    wakeForNextTurn(campaign);
  }
}

// The floor held for the enemies' turns opens into the fight's floor.
function releaseEnemyHold(campaign: Campaign) {
  const floor = getFloor(campaign.id);
  if (floor.mode === "hold" && floor.next.mode === "initiative") {
    const next = floorAfterRelease(campaign.id);
    setFloor(campaign.id, next);
    publishPersisted(campaign.id, "floor_changed", { floor: next });
  }
}

// The enemies before a character have had their turns, so the character's
// own begins now, and one those enemies put down rolls the death save that
// begins it (SRD 5.1: at the start of each of its turns). The pointer landed
// on them while they stood, so the pass rolled nothing for them, and the
// turn their owner cannot take is then ended without one (advanceAfterNarration).
// A character already down when the pointer landed rolled as it landed;
// that happens only when nobody in the order could act, so with another
// character able to, the save here is this turn's first.
function deathSaveAsTurnBegins(campaign: Campaign) {
  const encounter = getActiveEncounter(campaign.id);
  const current = encounter?.orderReady ? encounter.order[encounter.turnIndex] : undefined;
  if (!encounter || current?.kind !== "pc") {
    return;
  }
  const enemiesById = new Map(listEnemies(encounter.id).map((enemy) => [enemy.id, enemy]));
  const acts = (entry: OrderEntry) => entryActs(entry, enemiesById, encounter.surprisedIds);
  if (acts(current) || !encounter.order.some((entry) => entry.kind === "pc" && entry !== current && acts(entry))) {
    return;
  }
  rollDeathSave(campaign, current.characterId);
}

// The pointer rests on an AI companion at a person's table, or on a hero
// dominated by the other side: the server plays its basic turn (as the AI's
// backstop does for both, dmPlaysTurn) and moves on. The tracker offers the
// button for a dominated hero too; the companion test alone refused it with
// "It is not a companion's turn" (issue 685 audit).
export function playCompanionTurn(campaign: Campaign, turn: DmTurn): string | null {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter || !encounter.orderReady) {
    return "No fight is running.";
  }
  const current = encounter.order[encounter.turnIndex];
  if (!current || current.kind !== "pc" || !(isCompanionUserId(current.userId) || dmPlaysTurn(campaign, current))) {
    return "It is not a turn the GM plays: a companion's, or a dominated hero's.";
  }
  // The enemies before the companion take their turns first, as they do
  // before a player's (src/lib/dm/enemies-due.ts): only the console's button
  // waited for them, so a call straight to the route played the companion
  // ahead of them.
  if (enemiesOwedTurn(encounter).length) {
    return "The enemies before them have not had their turns yet: hand the turn on once they have, then the companion plays.";
  }
  finishPassBeforeMove(campaign);
  if (!refreshFight(campaign, encounter)) {
    return null;
  }
  companionAutoAct(campaign, turn, encounter, current.characterId);
  const live = getActiveEncounter(campaign.id);
  if (live?.id === encounter.id && !advancePointer(campaign, live)) {
    return "Nobody is left standing to take the next turn.";
  }
  return null;
}

// The DM's "on a turn": the same move End Turn makes, with everything a new
// turn brings (conditions, reactions, movement, death saves, a new round).
// `opening` words its one pass line ("The GM moved the turn on from Kara."),
// the dying it walks past named as End Turn names them: the caller posted a
// line of its own beside the plain one, and the table read whose turn it was
// twice.
export function stepTurnForward(campaign: Campaign, opening?: string): string | null {
  finishPassBeforeMove(campaign);
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter || !encounter.orderReady) {
    return "No fight is running.";
  }
  const from = encounter.order[encounter.turnIndex];
  const announce: PassAnnounce | undefined = opening ? (next, dying) => passTurnLine(opening, from, next, dying) : undefined;
  return advancePointer(campaign, encounter, announce ? { announce } : undefined) ? null : "Nobody is left standing to take the next turn.";
}

// Lead escape hatch: advance past an absent player's turn. Inserts a table
// note; the caller wakes the DM so intervening enemies still act (kept out
// of this module to avoid an import cycle with the turn loop).
// The lead's skip, as End Turn runs (endOwnTurn).
export function skipCurrentTurn(campaignId: string): boolean {
  return asEventTurn(campaignId, () => skipCurrentTurnNow(campaignId));
}

function skipCurrentTurnNow(campaignId: string): boolean {
  const campaign = getCampaignById(campaignId);
  if (campaign) {
    finishPassBeforeMove(campaign);
  }
  const encounter = getActiveEncounter(campaignId);
  if (!campaign || !encounter || !encounter.orderReady) {
    return false;
  }
  const skipped = encounter.order[encounter.turnIndex];
  const couldRise = partyCanRise(encounter);
  delete encounter.legendary.idle;
  const holder = turnHolder(campaign.id);
  if (
    !advancePointer(campaign, encounter, {
      announce: (next, dying) => passTurnLine(`The party lead skipped ${skipped?.name ?? "the current"}'s turn.`, skipped, next, dying),
    })
  ) {
    return false;
  }
  settleBackstopRiders(campaign, holder);
  partyFallen(campaign, couldRise);
  fireFightEvents(campaign);
  return true;
}
