// The fight as GAME STATE tells it to the model at the start of a turn.
import { mountOf, riderOf } from "@/lib/dm/enemy-riders";
import { tokenFootprint } from "@/lib/dm/board-reach";
import { legendaryLairLines } from "@/lib/dm/legendary-tools";
import { legendaryOfferLine } from "@/lib/dm/legendary-offer";
import { defaultSide } from "@/lib/dm/combat-sides-logic";
import { allyRowIds, combatantsOf, nerveBroken } from "@/lib/dm/combatant";
import { manualTraits } from "@/lib/dm/monster-traits";
import { getCampaignById } from "@/lib/db/campaigns";
import { getNpcById } from "@/lib/db/npcs";
import { outWhy } from "@/lib/dm/ally-turn-logic";
import { keepsAside } from "@/lib/dm/legendary-logic";
import { describeConditionDuration, incapacitatedBy } from "@/lib/dm/condition-logic";
import { canAct } from "@/lib/dm/can-act";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { ownTurnOf } from "@/lib/dm/held-turn";
import { cardSince, keptForGm, keptLines, shownDeed } from "@/lib/dm/kept-deeds";
import { awaitingPlayerState, characterHeld } from "@/lib/dm/player-word";
import { hitIdOf, openHits } from "@/lib/dm/last-hit";
import { aiPlaysSheet } from "@/lib/dm/companion-command";
import { enemiesOwedTurn } from "@/lib/dm/enemies-due";
import { disguiseNote } from "@/lib/dm/reveal-tools";
import { currentPhase } from "@/lib/bestiary/phase-logic";
import { everyFoeBroken } from "@/lib/dm/morale";
import { describeBudget } from "@/lib/dm/action-budget";
import { enemyAcWithEffects } from "@/lib/dm/ac-effects";
import { turnStillOwes } from "@/lib/dm/turn-budget";
import { getActiveEncounter, listEnemies, orderEntryId, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { atTheFight, behindDoor } from "@/lib/dm/fight-away-logic";
import { takesOwnTurn } from "@/lib/dm/mount-link";
import { enemyMoveBudget, enemyMovementNote } from "@/lib/dm/enemy-speed";
import { getBattleMapForEncounter, getTokenByRef, listHiddenRefIds, listStandings, listTokens, type BattleMap } from "@/lib/db/battle-maps";
import { TERRAIN, blocksMove, tileAt } from "@/lib/battlemap/types";
import { downInWaterLine, nearestDrySquare } from "@/lib/dm/drowning-logic";
import { breathOf } from "@/lib/srd/mt-species-traits";
import { suffocationRounds } from "@/lib/srd/hazards";
import { computeSheetDerived } from "@/lib/srd";
import { pcMoveBudget } from "@/lib/battlemap/view";
import { serializeMapForPrompt } from "@/lib/battlemap/serialize";
import { attackSight, characterSenses } from "@/lib/dm/attack-light";
import { boardAmbient } from "@/lib/dm/square-light";
import { lightsWithZones } from "@/lib/dm/zone-rules";
import { extraBlockLines } from "@/lib/bestiary/block-sections";
import { unprintedAbilityLines } from "@/lib/dm/enemy-actions-view";

// Compact snapshot of the active encounter for the GAME STATE block. Exact
// HP is model-facing only; clients get vague health states elsewhere.
export function buildEncounterState(campaignId: string, sheets: CharacterSheet[]) {
  const encounter = getActiveEncounter(campaignId);
  if (!encounter) {
    return null;
  }
  const enemies = listEnemies(encounter.id);
  const due = enemiesOwedTurn(encounter);
  // The rows that stand with the party of their own will: told in their own
  // words wherever the state names them (combatant.ts allyRowIds).
  const allies = allyRowIds(encounter, enemies);
  const board = getBattleMapForEncounter(encounter.id);
  // For the line of an enemy the genre draws in disguise (reveal-tools.ts).
  const genre = getCampaignById(campaignId)?.genre;
  const legendary = legendaryOfferLine(encounter);
  const lair = encounter.legendary.lair ? legendaryLairLines(enemies) : [];
  // The bonus swing the acting hero's Attack action earned (issue 966): told
  // here, the turn's end waits for it rather than the narration's say-so.
  const actingSheet = encounter.turnBudget ? sheets.find((sheet) => sheet.id === encounter.turnBudget?.ownerId) : undefined;
  const bonusSwing = actingSheet ? turnStillOwes(campaignId, actingSheet.id).bonusSwing : null;
  const staged = new Set(
    encounter.order
      .filter((entry) => entry.kind === "pc")
      .map((entry) => (entry.kind === "pc" ? entry.characterId : "")),
  );
  return {
    round: encounter.round,
    orderReady: encounter.orderReady,
    order: encounter.orderReady
      ? encounter.order.map((entry, index) => ({
          name: entry.name,
          current: index === encounter.turnIndex,
        }))
      : [],
    awaitingInitiative: encounter.orderReady
      ? []
      : takesOwnTurn(campaignId, atTheFight(encounter, sheets)).filter((sheet) => !staged.has(sheet.id)).map((sheet) => sheet.name),
    // Named while they stay away, so the GM can still bring them in: nothing
    // else in the state says they exist once the order has closed.
    ...(encounter.awayIds.length
      ? {
          away: sheets.filter((sheet) => encounter.awayIds.includes(sheet.id)).map((sheet) => sheet.name),
          awayNpcs: encounter.awayIds.flatMap((id) => getNpcById(id)?.name ?? []),
        }
      : {}),
    ...(encounter.legendary.door?.length
      ? { behindDoor: encounter.order.filter((entry) => behindDoor(encounter, orderEntryId(entry))).map((entry) => entry.name) }
      : {}),
    // A reaction is spent in reactionsUsed (turn-budget.ts markReactionUsed),
    // never on the budget's own flag: read from the budget alone, a hero who
    // took Shield on their own turn was told to the model as still holding
    // their reaction.
    // One dropped or stunned mid-turn has nothing left to spend: the line
    // still offered an unconscious fighter "1 attack left, bonus action,
    // reaction" (can-act.ts refuses them all).
    turnBudget: encounter.turnBudget
      ? stoppedMidTurn(actingSheet, encounter) ?? describeBudget({ ...encounter.turnBudget, reactionUsed: encounter.turnBudget.reactionUsed || encounter.reactionsUsed.includes(encounter.turnBudget.ownerId) })
      : null,
    ...(actingSheet && bonusSwing ? { bonusSwingOpen: `${actingSheet.name}'s Attack action earned ${bonusSwing}. Their turn is not over until their player makes it or ends the turn: never narrate the turn ending or the next combatant acting.` } : {}),
    // The printed lair options lair_action takes by number: a block's own
    // list never reaches its traits whole.
    ...(lair.length ? { lairOptions: lair.map((line, at) => `${at + 1}. ${line}`) } : {}),
    // The legendary action a hero's turn's end just opened (legendary-offer.ts).
    ...(legendary ? { legendaryOffer: legendary } : {}),
    movementLeft: encounter.orderReady ? movementLeft(campaignId, encounter, sheets) : null,
    ...awaitingPlayerState(campaignId),
    holding: characterHeld(campaignId)?.name ?? null,
    ...keptForState(campaignId, encounter, sheets),
    ...openHitsForState(campaignId, encounter, sheets),
    ...(due.length
      ? {
          enemiesDue: {
            before: encounter.order[encounter.turnIndex].name,
            enemies: due.map((enemy) => ({ enemyId: enemy.id, name: enemy.displayName, ...(allies.has(enemy.id) ? { ally: true as const } : {}) })),
            // Enemies before the end of the order act in this round, which
            // turns over once they have (issue 713): they close it, and the
            // one they come before opens the next (issue 931).
            round: encounter.round + (encounter.legendary.rest?.wrap ? 1 : 0),
            ...(encounter.legendary.rest?.wrap ? { endsRound: encounter.round } : {}),
          },
        }
      : {}),
    enemies: enemies.map((enemy) => ({
      enemyId: enemy.id,
      name: enemy.displayName,
      hp: `${enemy.currentHp}/${enemy.maxHp}`,
      // The AC its attackers roll against (Slow's -2, Shield's +5, an
      // effect's change): the bare column told the GM a slowed goblin was AC
      // 15 while every swing was rolled against 13.
      ac: enemyAcWithEffects(campaignId, enemy),
      status: enemy.status,
      // Durations render inline so the model sees "stunned (2 more rounds)".
      conditions: enemy.conditions.map((condition) => {
        const meta = enemy.conditionMeta[condition];
        if (meta?.rounds) {
          return `${condition} (${describeConditionDuration(meta.rounds)} left)`;
        }
        if (meta?.saveEnds) {
          return `${condition} (save ends: ${meta.saveEnds.ability.toUpperCase()} DC ${meta.saveEnds.dc})`;
        }
        return condition;
      }),
      attacks: enemy.stats.attacks,
      // The trait lines, then the printed half of the block (scores,
      // skills, senses, languages, spells) for blocks that carry one.
      traits: [...enemy.stats.traits, ...unprintedAbilityLines(encounter, enemy), ...extraBlockLines(enemy.stats)],
      // What the engine does not resolve on this block: the DM's to apply
      // (src/lib/dm/monster-traits.ts).
      ...(manualTraits(enemy.stats).length ? { byHand: manualTraits(enemy.stats) } : {}),
      resist: enemy.stats.resist,
      immune: enemy.stats.immune,
      vulnerable: enemy.stats.vulnerable,
      concentration: enemy.concentration,
      // A rider is carried: its movement is its mount's, told on the pair's line.
      ...(enemy.ridesEnemyId ? {} : enemyMoving(encounter, enemy, board)),
      ...pairNote(enemies, enemy),
      ...(genre ? disguiseNote({ genre }, enemy) : {}),
      // Only once its block has switched (phase-logic.ts): a fight without
      // phases costs the prompt nothing.
      ...(currentPhase(enemy.stats) ? { phase: currentPhase(enemy.stats)!.name } : {}),
      // Only once its nerve has broken (morale.ts): a fight where nobody
      // breaks costs the prompt nothing.
      ...(enemy.status === "alive" && nerveBroken(encounter, enemy) ? { broken: true as const } : {}),
    })),
    ...(everyFoeBroken(encounter) ? { allBroken: true as const } : {}),
    ...sidesForState(encounter, allies),
    ...downInWaterForState(encounter, sheets, board),
    map: buildMapText(encounter.id, sheets, allies),
  };
}

// What the hero now up said they do as the fight broke out (kept-deeds.ts).
// "Play it now" waits, as the turn does, for the enemies before them.
function keptForState(campaignId: string, encounter: Encounter, sheets: CharacterSheet[]): { keptDeed?: string } {
  const up = sheets.find((sheet) => ownTurnOf(encounter, sheet.id));
  const lines = up ? keptLines(campaignId, up.id) : [];
  const deed = shownDeed(lines);
  return up && deed ? { keptDeed: keptForGm(up.name, deed, cardSince(campaignId, up.id, lines)) } : {};
}

// The turn line of a character who can no longer act on it, or null.
function stoppedMidTurn(sheet: CharacterSheet | undefined, encounter: Encounter): string | null {
  const refused = sheet ? canAct({ sheet, encounter, kind: "action" }) : null;
  if (!refused || refused.ok || !["dead", "down", "incapacitated"].includes(refused.reason)) {
    return null;
  }
  return `can take no action, bonus action or reaction (${refused.reason === "down" ? "at 0 HP" : refused.reason === "dead" ? "dead" : incapacitatedBy(sheet!.conditions) ?? "held"})`;
}

// The hits a reaction may still answer (src/lib/dm/last-hit.ts), by the
// character hit, each with the id use_reaction's `hit` takes: the model was
// told of none, so with two open on one hero it could not name the one a
// player answered, and it never knew a companion nobody commands could answer
// one (issue 685). `ai`: the AI plays that character's reactions.
function openHitsForState(campaignId: string, encounter: Encounter, sheets: CharacterSheet[]) {
  const campaign = getCampaignById(campaignId);
  const open = encounter.order.flatMap((entry) => {
    const sheet = entry.kind === "pc" ? sheets.find((candidate) => candidate.id === entry.characterId) : undefined;
    const hits = sheet ? openHits(campaignId, sheet.id) : [];
    return sheet && hits.length
      ? [{
          characterId: sheet.id,
          name: sheet.name,
          ai: Boolean(sheet.isCompanion && aiPlaysSheet(campaign, sheet)),
          hits: hits.map((hit) => {
            const landed = hit.swings.filter((swing) => swing.hit);
            const damage = landed.reduce((sum, swing) => sum + swing.raw, 0);
            return {
              hitId: hitIdOf(hit),
              what: hit.source === "fall"
                ? `a fall, ${damage} damage`
                : hit.source === "effect"
                  ? `${damage} ${hit.type} damage from ${hit.attacker.name}`
                : `${hit.attacker.name}'s ${hit.attack}${landed.length ? `, ${damage} ${hit.type}` : ", a miss"}`,
            };
          }),
        }]
      : [];
  });
  return open.length ? { openHits: open } : {};
}

// Who an enemy rides or carries (issue 1055, enemy-riders.ts): the pair has
// one token, and only the mount's move_token moves it.
function pairNote(enemies: EncounterEnemy[], enemy: EncounterEnemy): { pair?: string } {
  if (enemy.status !== "alive") {
    return {};
  }
  const mount = mountOf(enemies, enemy);
  if (mount?.ledBy === enemy.id) {
    return { pair: `rides ${mount.displayName} [enemyId=${mount.id}], a controlled mount: one token for the pair, moved on this turn by ${mount.displayName}'s move_token at ${mount.displayName}'s speed; attacks reach it and ${mount.displayName} each by their own enemyId` };
  }
  if (enemy.ledBy) {
    const steers = enemies.find((entry) => entry.id === enemy.ledBy);
    return { pair: `controlled mount of ${steers?.displayName ?? "its rider"} [enemyId=${enemy.ledBy}], on their token: no turn of its own and no attacks; on ${steers?.displayName ?? "its rider"}'s turn its move_token moves both and it may take_action dash, disengage or dodge` };
  }
  if (mount) {
    return { pair: `rides ${mount.displayName} [enemyId=${mount.id}]: one token for the pair, no movement of its own (${mount.displayName}'s move_token on its turn moves both); attacks reach it and ${mount.displayName} each by their own enemyId` };
  }
  const rider = riderOf(enemies, enemy.id);
  return rider ? { pair: `carries ${rider.displayName} [enemyId=${rider.id}] on ${rider.displayName}'s token: its own turn, its own attacks, and its move_token moves both` } : {};
}

// An enemy's movement left this turn when it is not its plain speed (a
// Dash, a walk already made, a Disengage), from the count its walks use.
function enemyMoving(encounter: Encounter, enemy: EncounterEnemy, board: BattleMap | null): { moving?: string } {
  const token = board && enemy.status === "alive" ? getTokenByRef(board.id, enemy.id) : null;
  const note = token ? enemyMovementNote(enemyMoveBudget(encounter, enemy, token)) : null;
  return note ? { moving: note } : {};
}

// The heroes lying at 0 HP on a water square of the board (drowning-logic.ts):
// what the rules make of it, for the GM to apply to this water. One who
// breathes water is never listed.
function downInWaterForState(encounter: Encounter, sheets: CharacterSheet[], board: BattleMap | null) {
  if (!board) {
    return {};
  }
  const taken = new Set(listTokens(board.id).map((token) => `${token.x},${token.y}`));
  const water = (x: number, y: number) => tileAt(board.terrain, board.width, x, y) === TERRAIN.water;
  const blocked = (x: number, y: number) => blocksMove(tileAt(board.terrain, board.width, x, y)) || taken.has(`${x},${y}`);
  const lines = sheets.flatMap((sheet) => {
    if (sheet.currentHp > 0 || sheet.deathSaves?.dead || encounter.awayIds.includes(sheet.id) || breathOf(sheet).water) {
      return [];
    }
    const token = getTokenByRef(board.id, sheet.id);
    if (!token || token.movement === "fly" || !water(token.x, token.y)) {
      return [];
    }
    const at = { x: token.x, y: token.y };
    return [
      downInWaterLine({
        name: sheet.name,
        characterId: sheet.id,
        at,
        rounds: suffocationRounds(computeSheetDerived(sheet).abilityMods.con),
        dry: nearestDrySquare(at, board.width, board.height, water, blocked),
      }),
    ];
  });
  return lines.length ? { downInWater: lines } : {};
}

// The combatants fighting on the side their kind does not (issue 503,
// src/lib/dm/combatant.ts), for the model to play and target by.
function sidesForState(encounter: Encounter, allies: ReadonlySet<string>) {
  const turned = combatantsOf(encounter.campaignId, encounter)
    .filter((combatant) => combatant.side !== defaultSide(combatant.kind))
    .map((combatant) => ({
      id: combatant.id,
      name: combatant.name,
      kind: combatant.kind,
      side: combatant.side,
      ...(allies.has(combatant.id) ? { ally: true as const } : {}),
      ...(combatant.kind === "enemy" && keepsAside(encounter, combatant.id) ? { out: outWhy(combatant.enemy.conditions) } : {}),
    }));
  return turned.length ? { sides: turned } : {};
}

// The acting character's movement left this turn, from the budget the
// board lights and the move route enforces, so a typed move is answered
// with the board's number rather than a guess.
function movementLeft(campaignId: string, encounter: Encounter, sheets: CharacterSheet[]): string | null {
  const entry = encounter.order[encounter.turnIndex];
  const sheet = entry.kind === "pc" ? sheets.find((candidate) => candidate.id === entry.characterId) : undefined;
  const map = sheet ? getBattleMapForEncounter(encounter.id) : null;
  const token = sheet && map ? getTokenByRef(map.id, sheet.id) : null;
  if (!sheet || !map || !token) {
    return null;
  }
  const { speed, tiles } = pcMoveBudget(campaignId, encounter, map, sheet, token);
  return `${sheet.name} ${tiles * 5} ft (speed ${speed} ft)`;
}

// Which foes the dark hides from which heroes, by the reading their attacks are
// rolled with (attack-light.ts): the storyteller sees every token, and put into
// a hero's eyes a goblin that same hero was then told they could not see. A
// board nothing is dark on adds no line.
function unseenFoesLine(map: BattleMap, encounterId: string, sheets: CharacterSheet[], allies: ReadonlySet<string>): string {
  if (boardAmbient(map) !== "dark" && !lightsWithZones(map).length) {
    return "";
  }
  const hidden = new Set(listHiddenRefIds(map.id));
  const foes = listEnemies(encounterId).filter((enemy) => enemy.status === "alive" && !allies.has(enemy.id) && !hidden.has(enemy.id));
  const noSenses = { darkvision: 0, blindsight: 0, tremorsense: 0, truesight: 0, devilsSight: 0 };
  const rows = sheets
    .filter((sheet) => !sheet.deathSaves?.dead && sheet.currentHp > 0)
    .flatMap((sheet) => {
      const senses = characterSenses(sheet);
      const unseen = foes.filter((enemy) => attackSight({ campaignId: map.campaignId, encounterId, attacker: { refId: sheet.id, senses }, target: { refId: enemy.id, senses: noSenses } })?.attackerSees === false);
      return unseen.length ? [`${sheet.name} cannot see ${unseen.length === foes.length ? "any enemy" : unseen.map((enemy) => enemy.displayName).join(", ")}`] : [];
    });
  return rows.length ? `In the dark ${rows.join("; ")}: tell those only as sounds or movement to them, unless something lights them.` : "";
}

// The DM is omniscient on the battle map: full grid, all positions, plus
// per-combatant status notes (downed PCs, enemy conditions).
export function buildMapText(encounterId: string, sheets: CharacterSheet[], allies: ReadonlySet<string> = new Set()): string | null {
  const map = getBattleMapForEncounter(encounterId);
  if (!map) {
    return null;
  }
  const statuses = new Map<string, string>();
  for (const sheet of sheets) {
    if (sheet.deathSaves?.dead) {
      statuses.set(sheet.id, "DEAD");
    } else if (sheet.deathSaves?.stable) {
      statuses.set(sheet.id, "STABLE at 0 HP");
    } else if (sheet.currentHp <= 0) {
      statuses.set(sheet.id, "DYING at 0 HP");
    }
  }
  for (const enemy of listEnemies(encounterId)) {
    if (enemy.status === "alive" && enemy.conditions.length) {
      statuses.set(enemy.id, enemy.conditions.join(", "));
    }
  }
  // Who the players cannot see (board-secrets.ts): the model sees the whole
  // board, and without the mark it narrated a lurker the table was never
  // shown, or never knew there was one left to reveal.
  for (const refId of listHiddenRefIds(map.id)) {
    const known = statuses.get(refId);
    statuses.set(refId, known ? `${known}; off the players' board` : "off the players' board");
  }
  // The drawn board, so the model sees the doors, with the shut ones named.
  // A mount under a rider has a line of its own, with its conditions and
  // the ranges to it (listStandings): it had none, and only the rider's
  // note said it was there.
  const drawn = serializeMapForPrompt({ ...map, terrain: map.drawnTerrain, ambient: boardAmbient(map) }, listStandings(map.id), statuses, tokenFootprint, allies);
  const unseen = unseenFoesLine(map, encounterId, sheets, allies);
  return unseen ? `${drawn}\n${unseen}` : drawn;
}
