// take_action for an enemy (issue #621): Dash, Disengage, Dodge, and the
// escape from a grapple or a spell's hold. SRD 5.1 opens these actions to
// every creature, and the GM was told to use them (a turned undead "may only
// Dash", a frightened or calmed creature "may Dash"), but take_action
// resolved them for characters only and an enemy's walk always stopped at
// its speed. Each one now lands as real state on the enemy's turn record
// (src/lib/dm/enemy-turn-logic.ts): a Dash adds its speed to what move_token
// and enemy_attack's walk-up let it walk, a Disengage holds for every walk of
// the turn, a Dodge lays the condition the attack engine reads, and the
// action they spend is the action an attack would have spent.
//
// Split from action-tools.ts, which hands an enemyId call here. Must not
// import map-tools or encounter-tools (they import this).

import type { Campaign } from "@/lib/db/campaigns";
import { fightOverRefusal } from "@/lib/dm/cast-foes-scene";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter, patchEnemyConditions, saveEncounter, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { getBattleMapForEncounter, getTokenByRef, resetTurnBudgets } from "@/lib/db/battle-maps";
import { publishEphemeral } from "@/lib/events";
import { canEnemyAct, endsOwedTurn, enemyActedThisRound, enemyBonusThisRound, markEnemyActed, markEnemyBonus } from "@/lib/dm/can-act";
import { DODGING } from "@/lib/dm/condition-logic";
import { spendEnemyAction } from "@/lib/dm/enemy-approach";
import { publishEncounter, resolveEnemyRef, unknownEnemyRef } from "@/lib/dm/enemy-damage";
import { enemyMoveBudget, enemySpeedTiles } from "@/lib/dm/enemy-speed";
import { enemyTurnRefusal } from "@/lib/dm/enemy-turn-order";
import { controlledMountRefusal } from "@/lib/dm/enemy-riders";
import {
  dashesOf,
  enemyTurnEntry,
  forgetEnemyTurns,
  isEnemyTakeAction,
  movementLeftLine,
  owedTurnCarry,
  recordEnemyTurn,
  type EnemyTakeAction,
} from "@/lib/dm/enemy-turn-logic";
import { enemyEscape } from "@/lib/dm/grapple";
import { callsManacles, foesManacles } from "@/lib/dm/manacles";
import { enemySqueezeSlip } from "@/lib/dm/ar-ws-squeeze";
import { hostilesInSight } from "@/lib/dm/enemy-aggressive";
import { heldTurnRefusal } from "@/lib/dm/flee-logic";
import { hasTrait } from "@/lib/dm/monster-abilities";
import { conditionTurnShape } from "@/lib/srd/condition-effects";
import { conditionBlocksDash } from "@/lib/srd/condition-effect-queries";
import { toolError, type ToolError, type ToolResult } from "@/lib/dm/tool-errors";
import { listSheets } from "@/lib/db/sheets";
import { shakeAwake } from "@/lib/dm/shake-awake";
import { rallyBy } from "@/lib/dm/rally";
import { searchBy } from "@/lib/dm/enemy-search";
import { foeHelpPlan, layFoeHelp } from "@/lib/dm/enemy-help";

// Slow: an action or a bonus action on its turn, not both (SRD 5.1), and
// strife's third level with it. The refusal, or null.
export function slowedOut(encounter: Encounter, enemy: EncounterEnemy, kind: "action" | "bonus"): ToolError | null {
  const shape = conditionTurnShape(enemy.conditions);
  if (!shape.slowed && !shape.either) {
    return null;
  }
  const other = kind === "bonus" ? enemyActedThisRound(encounter, enemy.id) : enemyBonusThisRound(encounter, enemy.id);
  return other
    ? { error: `${enemy.displayName} is ${shape.slowed ? "slowed" : "worn down by strife"}: it takes an action or a bonus action this turn, not both, and it has taken its ${kind === "bonus" ? "action" : "bonus action"}.`, refused: "rules" }
    : null;
}

// Haste's extra action is still there to take this turn: hasted, its own
// action spent, the extra one not (SRD 5.1: one weapon attack, Dash,
// Disengage, Hide or Use an Object).
export function hasteActionOpen(encounter: Encounter, enemy: EncounterEnemy): boolean {
  return (
    conditionTurnShape(enemy.conditions).extraActions > 0 &&
    enemyActedThisRound(encounter, enemy.id) &&
    !enemyTurnEntry(encounter, enemy.id).hasteUsed
  );
}

type Route = "action" | "bonus" | "haste";

// Which part of its turn pays for this action, or the refusal: its action,
// Haste's extra action once its own is spent, or the bonus action a trait
// gives (`bonusBy`, null for none).
function routeFor(encounter: Encounter, enemy: EncounterEnemy, wantsBonus: boolean, bonusBy: string | null, hasteOk: boolean, word: string): Route | ToolError {
  if (wantsBonus) {
    if (!bonusBy) {
      return { error: `${enemy.displayName} has no bonus action that takes the ${word} action; it takes its action. Send it without bonus. Nothing was spent.`, refused: "rules" };
    }
    const allowed = canEnemyAct({ enemy, encounter, kind: "bonus" });
    if (!allowed.ok) {
      return toolError(allowed);
    }
    return slowedOut(encounter, enemy, "bonus") ?? "bonus";
  }
  const allowed = canEnemyAct({ enemy, encounter, kind: "action" });
  if (!allowed.ok) {
    return hasteOk && allowed.reason === "already_acted" && hasteActionOpen(encounter, enemy) ? "haste" : toolError(allowed);
  }
  return slowedOut(encounter, enemy, "action") ?? "action";
}

const COSTS: Record<Route, string> = { action: "its action", bonus: "its bonus action", haste: "Haste's extra action" };

// Pays for the action on the encounter object: whose action it was, and
// whether it closed the turn the enemy was owed with its own turn following
// at once (can-act.ts endsOwedTurn). The caller records and saves.
function pay(live: Encounter, enemyId: string, route: Route): { closesOwedTurn: boolean } {
  if (route === "bonus") {
    markEnemyBonus(live, enemyId);
    return { closesOwedTurn: false };
  }
  if (route === "haste") {
    recordEnemyTurn(live, enemyId, { hasteUsed: true });
    return { closesOwedTurn: false };
  }
  const closesOwedTurn = endsOwedTurn(live, enemyId);
  markEnemyActed(live, enemyId);
  return { closesOwedTurn };
}

// What its own action went on, for the refusal an attack meets after it. An
// action that only paid back an owed turn leaves its own action free.
function noteSpent(live: Encounter, enemyId: string, route: Route, action: EnemyTakeAction) {
  if (route === "action" && enemyActedThisRound(live, enemyId)) {
    recordEnemyTurn(live, enemyId, { spentOn: action });
  }
}

// An enemy's Disengage, shared by take_action and move_token's disengage:
// once a turn, held for every walk after it (issue #621: a second move_token
// with disengage was refused as already acted, and leaving it off provoked).
// Nimble Escape pays with the bonus action, through the guard every bonus
// action meets (incapacitated, surprised, Slow), and falls back to the
// action once the bonus is spent; anyone else pays with its action, or
// Haste's extra one. Writes the encounter when it pays. `bonus`: the call
// asked for the bonus action.
export function spendEnemyDisengage(
  campaignId: string,
  enemy: EncounterEnemy,
  options: { bonus?: boolean } = {},
): { how: string; already?: true; closesOwedTurn?: boolean } | ToolError {
  const live = getActiveEncounter(campaignId);
  if (!live) {
    return { how: "no fight" };
  }
  if (enemyTurnEntry(live, enemy.id).disengaged) {
    return { how: "its Disengage earlier this turn", already: true };
  }
  const nimble = hasTrait(enemy.stats, "nimbleEscape");
  if (nimble && !options.bonus && canEnemyAct({ enemy, encounter: live, kind: "action" }).ok && enemyBonusThisRound(live, enemy.id)) {
    // Its bonus action is gone; the Disengage takes its action.
    return payDisengage(live, enemy, "action");
  }
  const route = routeFor(live, enemy, nimble || Boolean(options.bonus), nimble ? "Nimble Escape" : null, true, "Disengage");
  if (typeof route !== "string") {
    return route;
  }
  return payDisengage(live, enemy, route);
}

function payDisengage(live: Encounter, enemy: EncounterEnemy, route: Route): { how: string; closesOwedTurn?: boolean } | ToolError {
  if (route === "action") {
    const slow = slowedOut(live, enemy, "action");
    if (slow) {
      return slow;
    }
  }
  const { closesOwedTurn } = pay(live, enemy.id, route);
  recordEnemyTurn(live, enemy.id, { disengaged: true });
  noteSpent(live, enemy.id, route, "disengage");
  saveEncounter(live);
  return {
    how: route === "bonus" ? "a bonus action (Nimble Escape)" : route === "haste" ? "Haste's extra action (Disengage)" : "its action (Disengage)",
    ...(closesOwedTurn ? { closesOwedTurn } : {}),
  };
}

// The board's count once the action or the walk is stored, or null with no
// board: the Dash's reply and every enemy walk's (map-tools.ts).
export function movementLeft(campaignId: string, enemy: EncounterEnemy): string | null {
  const encounter = getActiveEncounter(campaignId);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  const token = map ? getTokenByRef(map.id, enemy.id) : null;
  return encounter && token ? movementLeftLine(enemyMoveBudget(encounter, enemy, token).tilesLeft) : null;
}

// The turn it was owed is closed and its own follows at once: what the owed
// turn left unwalked is carried in, and its movement counts afresh.
function carryOwedTurn(campaignId: string, enemy: EncounterEnemy, dash: boolean) {
  const live = getActiveEncounter(campaignId);
  const map = live ? getBattleMapForEncounter(live.id) : null;
  const token = map ? getTokenByRef(map.id, enemy.id) : null;
  if (!live || !map || !token) {
    return;
  }
  const speed = enemyMoveBudget(live, enemy, token).speedTiles;
  const carried = owedTurnCarry(speed, enemyTurnEntry(live, enemy.id), token.movedThisRound, dash);
  forgetEnemyTurns(live, [enemy.id]);
  recordEnemyTurn(live, enemy.id, carried);
  saveEncounter(live);
  resetTurnBudgets(map.id, [enemy.id]);
}

function dash(campaign: Campaign, enemy: EncounterEnemy, encounter: Encounter, bonus: boolean): ToolResult {
  // Aggressive (an orc's trait): its bonus action moves it up to its speed
  // toward a hostile creature it can see, which the board counts as a Dash.
  const route = routeFor(encounter, enemy, bonus, hasTrait(enemy.stats, "aggressive") ? "Aggressive" : null, true, "Dash");
  if (typeof route !== "string") {
    return route;
  }
  const map = getBattleMapForEncounter(encounter.id);
  const token = map ? getTokenByRef(map.id, enemy.id) : null;
  const speed = token ? enemyMoveBudget(encounter, enemy, token).speedTiles : enemySpeedTiles(enemy);
  if (speed <= 0) {
    return { error: `${enemy.displayName}'s speed is 0 right now, so a Dash gains it nothing. Nothing was spent.`, refused: "rules" };
  }
  // Aggressive moves it toward a hostile creature it can see: with none in
  // sight it has nowhere to rush (enemy-aggressive.ts).
  if (route === "bonus" && map && token && !hostilesInSight(encounter, map, enemy, token).length) {
    return { error: `${enemy.displayName} sees no hostile creature, and Aggressive moves it only toward one it can see. Nothing was spent.`, refused: "rules" };
  }
  const live = getActiveEncounter(campaign.id) ?? encounter;
  const { closesOwedTurn } = pay(live, enemy.id, route);
  if (!closesOwedTurn) {
    recordEnemyTurn(live, enemy.id, { dashes: dashesOf(enemyTurnEntry(live, enemy.id)) + 1, ...(route === "bonus" ? { aggressive: true } : {}) });
    noteSpent(live, enemy.id, route, "dash");
  }
  saveEncounter(live);
  if (closesOwedTurn) {
    carryOwedTurn(campaign.id, enemy, true);
  }
  publishEncounter(campaign.id);
  publishEphemeral(campaign.id, "battle_map_updated", {});
  const left = movementLeft(campaign.id, enemy);
  return {
    ok: true,
    action: "Dash",
    cost: COSTS[route] + (route === "bonus" ? " (Aggressive)" : ""),
    applied: `${enemy.displayName} adds its speed to its movement this turn; move it with move_token.${route === "bonus" ? " Aggressive carries it only toward a hostile creature it can see." : ""}`,
    ...(left ? { movementLeft: left } : {}),
  };
}

function disengage(campaign: Campaign, enemy: EncounterEnemy, bonus: boolean): ToolResult {
  const paid = spendEnemyDisengage(campaign.id, enemy, { bonus });
  if ("error" in paid) {
    return paid;
  }
  if (paid.closesOwedTurn) {
    carryOwedTurn(campaign.id, enemy, false);
  }
  publishEncounter(campaign.id);
  const left = movementLeft(campaign.id, enemy);
  return {
    ok: true,
    action: "Disengage",
    cost: paid.already ? "nothing more: it already Disengaged this turn" : paid.how,
    applied: `${enemy.displayName} can move out of every character's reach this turn without provoking an opportunity attack; move it with move_token.`,
    ...(left ? { movementLeft: left } : {}),
  };
}

function dodge(campaign: Campaign, enemy: EncounterEnemy, encounter: Encounter, bonus: boolean): ToolResult {
  const route = routeFor(encounter, enemy, bonus, null, false, "Dodge");
  if (typeof route !== "string") {
    return route;
  }
  const live = getActiveEncounter(campaign.id) ?? encounter;
  // An owed turn's Dodge closes it as an attack would (enemy-approach.ts).
  spendEnemyAction(live, enemy.id);
  noteSpent(live, enemy.id, route, "dodge");
  saveEncounter(live);
  // Until its next turn begins (condition-tick.ts ends untilTurnOf there):
  // attacks against it at disadvantage, its DEX saves at advantage.
  const has = enemy.conditions.some((entry) => entry.toLowerCase() === DODGING);
  patchEnemyConditions(enemy.id, has ? enemy.conditions : [...enemy.conditions, DODGING], {
    ...enemy.conditionMeta,
    [DODGING]: { untilTurnOf: enemy.id },
  });
  publishEncounter(campaign.id);
  return {
    ok: true,
    action: "Dodge",
    cost: COSTS[route],
    applied: `${enemy.displayName} is dodging: every attack against it rolls at disadvantage until its next turn, and it has advantage on DEX saves. The server applies it.`,
  };
}

function escape(campaign: Campaign, turn: DmTurn, enemy: EncounterEnemy, encounter: Encounter, bonus: boolean, ability?: string): ToolResult {
  // Freedom of Movement's slip: 5 feet of its movement, no action
  // (ar-ws-squeeze.ts), before the action is paid.
  const slip = enemySqueezeSlip(campaign, enemy, encounter);
  if (slip && "done" in slip) {
    return slip.done;
  }
  const route = routeFor(encounter, enemy, bonus, null, false, "escape");
  if (typeof route !== "string") {
    return route;
  }
  const result = enemyEscape(campaign, turn, enemy.id, ability);
  if ("error" in result) {
    return result;
  }
  if (slip) {
    result[slip.key] = slip.note;
  }
  const live = getActiveEncounter(campaign.id);
  if (live) {
    noteSpent(live, enemy.id, "action", "escape");
    saveEncounter(live);
  }
  return result;
}

// Use an Object with a set of manacles (manacles.ts): a captor binding a
// character, or opening its own set with the key. Every creature may take
// Use an Object (SRD 5.1, Actions in Combat); here it takes the action.
function manacleUse(campaign: Campaign, turn: DmTurn, enemy: EncounterEnemy, encounter: Encounter, bonus: boolean, args: { item?: string; targetCharacterId?: string; targetEnemyId?: string }): ToolResult {
  const route = routeFor(encounter, enemy, bonus, null, false, "Use an Object");
  if (typeof route !== "string") {
    return route;
  }
  const done = foesManacles(campaign, turn, { kind: "enemy", enemy }, args, () => {
    const live = getActiveEncounter(campaign.id) ?? encounter;
    spendEnemyAction(live, enemy.id);
    saveEncounter(live);
  });
  return done ?? { error: "Manacles need a target: targetCharacterId names the character bound or freed. Nothing was spent.", retry: true };
}

// Help for a friend's attack at a character beside the helper (enemy-help.ts).
function helpFriend(campaign: Campaign, enemy: EncounterEnemy, encounter: Encounter, bonus: boolean, args: { targetCharacterId?: string; targetEnemyId?: string }): ToolResult {
  const route = routeFor(encounter, enemy, bonus, null, false, "Help");
  if (typeof route !== "string") {
    return route;
  }
  const plan = foeHelpPlan(campaign, encounter, enemy, args);
  if ("error" in plan) {
    return plan;
  }
  const live = getActiveEncounter(campaign.id) ?? encounter;
  spendEnemyAction(live, enemy.id);
  noteSpent(live, enemy.id, route, "help");
  saveEncounter(live);
  layFoeHelp(enemy.id, plan.friend, plan.against.id);
  publishEncounter(campaign.id);
  return {
    ok: true,
    action: "Help",
    cost: COSTS[route],
    applied: `${plan.friend.displayName} has advantage on its first attack against ${plan.against.name} before ${enemy.displayName}'s next turn; the server spends it on that roll.`,
  };
}

// Shaking an ally awake out of Sleep or Hypnotic Pattern (shake-awake.ts):
// its action, paid once the sleeper is named and beside it.
function wake(campaign: Campaign, enemy: EncounterEnemy, encounter: Encounter, bonus: boolean, args: { targetCharacterId?: string; targetEnemyId?: string }): ToolResult {
  const route = routeFor(encounter, enemy, bonus, null, false, "Wake");
  if (typeof route !== "string") {
    return route;
  }
  const sheets = listSheets(campaign.id);
  const done = shakeAwake(campaign, { id: enemy.id, name: enemy.displayName }, args, sheets, new Map(sheets.map((sheet) => [sheet.id, sheet])), () => {
    const live = getActiveEncounter(campaign.id) ?? encounter;
    spendEnemyAction(live, enemy.id);
    noteSpent(live, enemy.id, route, "wake");
    saveEncounter(live);
  });
  return "error" in done ? done : { ...done, cost: COSTS[route] };
}

// A leader calls its broken side back (issue 1501, rally.ts): its action,
// paid once the call is known to reach someone, so a rally with nobody to
// hear it leaves the leader its action for an attack. The engine rolls each
// save; the result says who turned back.
function rally(campaign: Campaign, turn: DmTurn, enemy: EncounterEnemy, encounter: Encounter, bonus: boolean): ToolResult {
  const route = routeFor(encounter, enemy, bonus, null, false, "Rally");
  if (typeof route !== "string") {
    return route;
  }
  const done = rallyBy(campaign, turn, encounter, enemy, () => {
    const live = getActiveEncounter(campaign.id) ?? encounter;
    // An owed turn's rally closes it as an attack would (enemy-approach.ts).
    spendEnemyAction(live, enemy.id);
    noteSpent(live, enemy.id, route, "rally");
    saveEncounter(live);
  });
  if ("error" in done) {
    return done;
  }
  // The ones that turned back show it on the tracker and the board at once.
  publishEncounter(campaign.id);
  publishEphemeral(campaign.id, "battle_map_updated", {});
  return { ok: true, action: "Rally", cost: COSTS[route], applied: done.report };
}

// It looks for the heroes its side has not found (enemy-search.ts): its
// action, paid once there is somebody hidden to look for.
function search(campaign: Campaign, turn: DmTurn, enemy: EncounterEnemy, encounter: Encounter, bonus: boolean): ToolResult {
  const route = routeFor(encounter, enemy, bonus, null, false, "Search");
  if (typeof route !== "string") {
    return route;
  }
  const done = searchBy(campaign, turn, encounter, enemy, () => {
    const live = getActiveEncounter(campaign.id) ?? encounter;
    spendEnemyAction(live, enemy.id);
    noteSpent(live, enemy.id, route, "search");
    saveEncounter(live);
  });
  if ("error" in done) {
    return done;
  }
  publishEncounter(campaign.id);
  publishEphemeral(campaign.id, "battle_map_updated", {});
  return { ok: true, action: "Search", cost: COSTS[route], applied: done.report };
}

export function handleEnemyTakeAction(
  campaign: Campaign,
  turn: DmTurn,
  // `ability`: manacles' escape, "dex" to slip them or "str" to break them.
  // `item` and the targets: Use an Object with manacles.
  args: { enemyId: string; action: string; bonus?: boolean; ability?: string; item?: string; targetCharacterId?: string; targetEnemyId?: string },
): ToolResult {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter) {
    return fightOverRefusal(campaign.id) ?? { error: "No active encounter: an enemy takes an action only in a fight. Call start_encounter first.", retry: true };
  }
  const enemy = resolveEnemyRef(encounter.id, args.enemyId);
  if (!enemy) {
    return unknownEnemyRef(encounter.id, "enemyId", args.enemyId);
  }
  // Its own turn, as an attack's is (enemy-turn-order.ts): the escape skipped
  // this, so the model could free a goblin before its turn came.
  const early = enemyTurnRefusal(encounter, enemy, turn);
  if (early) {
    return early;
  }
  // "It has only three action options: Dash, Disengage, and Dodge" (SRD 5.1,
  // Controlling a Mount): a controlled mount takes nothing else.
  const steered = enemy.status === "alive" && !["dash", "disengage", "dodge"].includes(args.action) ? controlledMountRefusal(enemy, `${args.action.replace(/_/g, " ")} action`) : null;
  if (steered) {
    return { error: steered, refused: "rules" };
  }
  const bonus = args.bonus === true;
  if (args.action === "use_object" && callsManacles(args.item)) {
    const commandedUse = enemy.status === "alive" ? heldTurnRefusal(enemy, "use") : null;
    return commandedUse ? { error: commandedUse, refused: "rules" } : manacleUse(campaign, turn, enemy, encounter, bonus, args);
  }
  if (!isEnemyTakeAction(args.action)) {
    // What bars the act comes first (tool-errors.ts): a stunned goblin is
    // told it is stunned before it is told Hide is no action of its.
    const allowed = canEnemyAct({ enemy, encounter, kind: bonus ? "bonus" : "action" });
    if (!allowed.ok) {
      return toolError(allowed);
    }
    return {
      error: `An enemy's take_action is dash, disengage, dodge, escape, wake, search, help, a leader's rally, or use_object with Manacles on a character; ${args.action.replace(/_/g, " ")} is a character's here. Its attacks are enemy_attack, its spells and abilities cast_at_player or aoe_damage. Nothing was spent.`,
      retry: true,
    };
  }
  // A turn spent on Command's word or Fear's flight keeps only the moves it
  // needs (flee-logic.ts heldTurnRefusal): a Dodge or an action's Disengage
  // is refused, and halt or grovel refuses everything.
  const bonusMove = args.action === "disengage" && (bonus || hasTrait(enemy.stats, "nimbleEscape"));
  const commanded = enemy.status === "alive" ? heldTurnRefusal(enemy, args.action, bonusMove) : null;
  if (commanded) {
    return { error: commanded, refused: "rules" };
  }
  switch (args.action) {
    case "dash": {
      const worn = conditionBlocksDash(enemy.conditions);
      if (worn) {
        return { error: `${enemy.displayName} is at ${worn} and cannot Dash. Nothing was spent.`, refused: "rules" };
      }
      return dash(campaign, enemy, encounter, bonus);
    }
    case "disengage":
      return disengage(campaign, enemy, bonus);
    case "dodge":
      return dodge(campaign, enemy, encounter, bonus);
    case "escape":
      return escape(campaign, turn, enemy, encounter, bonus, args.ability);
    case "wake":
      return wake(campaign, enemy, encounter, bonus, args);
    case "rally":
      return rally(campaign, turn, enemy, encounter, bonus);
    case "help":
      return helpFriend(campaign, enemy, encounter, bonus, args);
    case "search":
      return search(campaign, turn, enemy, encounter, bonus);
  }
}
