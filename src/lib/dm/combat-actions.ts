// The take_action branches with checks of their own: Hide (a Stealth check
// against the watchers' passive Perception), Help (an ally's check, or an
// attack against a creature beside the helper) and the Grapple and Shove
// contests. Split from action-tools.ts, which prices the action and calls
// these with the `spend` that pays for it once nothing refuses.

import { helpReachTiles } from "@/lib/srd/feat-combat";
import { holdsRow } from "@/lib/dm/mt-mr-turn";
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter, listEnemies, patchEnemyConditions } from "@/lib/db/encounters";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { publishPersisted } from "@/lib/events";
import type { DmTurn } from "@/lib/db/dm-turns";
import { sheetSize } from "@/lib/srd";
import { sizeRank, watchfulPassivePerception } from "@/lib/bestiary/enemy-numbers";
import type { TurnBudget } from "@/lib/dm/action-budget";
import { addSheetCondition, enemyContestTag, rollEnemyContest } from "@/lib/dm/action-common";
import { grappleHandsProblem } from "@/lib/dm/cast-rules";
import { addConditionInstance, incapacitatedBy } from "@/lib/dm/condition-logic";
import { tilesBetween, wallBetween } from "@/lib/dm/attack-spatial";
import { hideRefusal } from "@/lib/dm/hide-traits";
import { contestShift, rollCharacterCheck } from "@/lib/dm/contest-roll";
import { checkSaid, foeTarget, ownDieParts, sheetTarget } from "@/lib/roll-parts";
import { spendVanish, VANISH } from "@/lib/srd/genre-b-mystery";
import { nemesisClaim } from "@/lib/dm/genre-b-mystery-dossier";
import { wordedCard } from "@/lib/dm/roll-card";
import { publishEncounter } from "@/lib/dm/enemy-damage";
import { grappleSpikeDamage } from "@/lib/dm/battlerager";
import { hurtEnemy } from "@/lib/dm/spell-aura";
import { resolveTargetFoe } from "@/lib/dm/sheet-foe";
import { hostileTo, unknownCombatantRef } from "@/lib/dm/combatant";
import { isSheetFoe } from "@/lib/dm/combat-sides-logic";
import { HELP_FOR_A_CHECK, HELPED } from "@/lib/dm/help-logic";
import { landTheFlightless, pushTokenAway } from "@/lib/dm/map-tools";
import { resolveSheetRef, unknownSheetRef } from "@/lib/dm/rolls";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { toolError, type ToolError, type ToolResult } from "@/lib/dm/tool-errors";
import { swallowCover } from "@/lib/dm/swallow";

// Successfully hidden: attacks from here have advantage, and the first one
// spends it (src/lib/dm/condition-logic.ts).
export const HIDDEN = "hidden";

// What take_action passes down: the arguments these branches read.
export type ActionArgs = {
  action: string;
  targetEnemyId?: string;
  targetCharacterId?: string;
  shove?: "prone" | "push";
};

export type Spend = (flags?: Partial<Pick<TurnBudget, "dashed" | "disengaged">>) => void;

export function hide(
  campaign: Campaign,
  turn: DmTurn,
  sheet: CharacterSheet,
  encounter: ReturnType<typeof getActiveEncounter>,
  spend: Spend,
  costs: Record<string, unknown>,
): ToolResult {
  // Out of a fight there is no one's passive Perception to compare with and
  // no turn to spend: the hider's Stealth against whoever watches is one
  // request_roll with againstMonster. This once sent the model on to
  // check_notice "for the watchers", which tests the party's own passive
  // scores and decides nothing about the hider (issue 1226).
  if (!encounter) {
    return {
      error: `There is no fight, so ${sheet.name} hides with a Stealth check against whoever is watching: call request_roll kind=skill_check skill=stealth with againstMonster naming the watchers' stat block and no dc, and the server rolls their Perception. check_notice is not for this: it tests what the party notices. Nothing was spent.`,
      retry: true,
    };
  }
  // Nobody hides from a creature that sees them clearly. On a mapped
  // fight that is read from the board: a sight line with no cover and
  // no darkness between is a clear view.
  // Naturally Stealthy and Mask of the Wild answer some watchers (hide-traits.ts).
  // The board view sends the same refusal to the Hand (hide-traits.ts).
  const seen = hideRefusal(campaign, encounter.id, sheet, { spots: true });
  if (seen) {
    return seen;
  }
  // Vanish let a watched grifter hide: that Hide costs a use, which the
  // bonus-action route has charged or this does (src/lib/srd/genre-b-mystery.ts).
  const vanished = hideRefusal(campaign, encounter.id, sheet, { plain: true }) !== null;
  const vanishUsed = sheet.resources?.[VANISH]?.used ?? 0;
  spend();
  if (vanished) {
    const paid = spendVanish((getSheetById(sheet.id) ?? sheet).resources, vanishUsed);
    // Told here: a failed Stealth check publishes nothing after it, and the
    // use stayed unspent on the sheet (issue #1430).
    const vanishing = paid ? patchSheet(sheet.id, { resources: paid }) : null;
    if (vanishing) {
      publishPersisted(campaign.id, "sheet_updated", { sheet: vanishing });
    }
    costs.vanish = "Vanish: hidden in plain sight, for one of its uses.";
  }
  // A Stealth check like any other (src/lib/dm/contest-roll.ts): noisy
  // armor, Reliable Talent, a held inspiration die, Guidance.
  const stealth = rollCharacterCheck(campaign, sheet, { skill: "stealth" }, checkSaid("hide", { named: true }), turn);
  // Compared against the sharpest living enemy's real passive Perception
  // rather than left to judgement.
  const watchers = listEnemies(encounter.id).filter((enemy) => enemy.status === "alive");
  const sharpest = watchers.reduce(
    // A Keen sense adds its advantage: +5 (statblock.ts watchfulPassivePerception).
    (best, enemy) => Math.max(best, watchfulPassivePerception(enemy.stats)),
    0,
  );
  const hidden = !stealth.autoFailed && stealth.total >= sharpest;
  if (hidden) {
    addSheetCondition(campaign, getSheetById(sheet.id) ?? sheet, HIDDEN, { rounds: 10 }, undefined, stealth.total);
  }
  return {
    ok: true,
    action: "Hide",
    ...costs,
    stealth: stealth.total,
    ...(watchers.length ? { vsPassivePerception: sharpest } : {}),
    hidden,
    ...(stealth.notes.length ? { notes: stealth.notes } : {}),
    note: hidden
      ? `${sheet.name} is hidden. Their next attack has advantage and reveals them; the server applies both.`
      : `${sheet.name} stays in plain sight: ${stealth.total} does not beat a passive Perception of ${sharpest}.`,
  };
}

export function help(
  campaign: Campaign,
  sheet: CharacterSheet,
  encounter: ReturnType<typeof getActiveEncounter>,
  args: ActionArgs,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  spend: Spend,
): ToolResult {
  const target = args.targetCharacterId
    ? resolveSheetRef(args.targetCharacterId, sheets, sheetsById)
    : null;
  if (!target || target.id === sheet.id) {
    // With who there is to help, as every refusal below names who it can
    // (audit 2026-12-06, A4: "from GAME STATE" named nobody).
    const others = sheets.filter((entry) => entry.id !== sheet.id);
    return unknownSheetRef("targetCharacterId", target ? undefined : args.targetCharacterId, others, "Help goes to another character.");
  }
  // Help on an attack is against one creature within 5 feet of the helper
  // (SRD 5.1); the ally's first attack against it has advantage.
  const foe = args.targetEnemyId && encounter ? resolveTargetFoe(campaign.id, encounter, args.targetEnemyId) : null;
  if (args.targetEnemyId && (!foe || foe.status !== "alive")) {
    return unknownCombatantRef(campaign.id, encounter, "targetEnemyId", args.targetEnemyId);
  }
  // Swallowed (swallow.ts): the help is aimed at the creature it distracts,
  // or at the ally whose check it helps.
  const inside = swallowCover(
    { kind: "sheet", id: sheet.id },
    foe ? { kind: isSheetFoe(foe) ? "sheet" : "enemy", id: foe.id } : { kind: "sheet", id: target.id },
  );
  if (inside) {
    return { error: `${inside} Nothing was spent.`, refused: "rules" };
  }
  if (foe && encounter) {
    const apart = tilesBetween(encounter.id, sheet.id, foe.id);
    // Tactical Support: the creature may be 30 feet away (feat-combat.ts).
    // Master of Tactics: "at up to 30 feet" for a Mastermind (mt-mr-turn.ts).
    const reach = Math.max(helpReachTiles(sheet), holdsRow(sheet, "rogue::Master of Tactics") ? 6 : 0);
    if (apart !== null && apart > reach) {
      return {
        error: `${sheet.name} is ${apart * 5} ft from ${foe.displayName}; Help on an attack is against a creature within ${reach * 5} ft of the helper. They move next to it first, or help an ability check instead.`,
        retry: true,
      };
    }
    // A wall between is total cover. The refusal gave the distance alone
    // ("5 ft from the goblin ... within 5 ft"), which contradicts itself, and
    // the GM sent the same Help again (Y22).
    if (wallBetween(encounter.id, sheet.id, foe.id)) {
      return {
        error: `A wall stands between ${sheet.name} and ${foe.displayName}; Help on an attack is against a creature the helper can reach, with no wall between. They move to its side of the wall first, or help an ability check instead.`,
        retry: true,
      };
    }
  }
  // Help with a task has no range in SRD 5.1 ("You can lend your aid to
  // another creature in the completion of a task"), so the ally may stand
  // anywhere, in a fight or out of one. Only the attack form has a reach,
  // and it is the foe's to the helper (above), never the ally's.
  spend();
  const fresh = getSheetById(target.id) ?? target;
  addSheetCondition(campaign, fresh, HELPED, { untilTurnOf: sheet.id }, foe ? foe.id : HELP_FOR_A_CHECK);
  return {
    ok: true,
    action: "Help",
    applied: foe
      ? `${fresh.name} has advantage on their next attack against ${foe.displayName} before ${sheet.name}'s next turn; the server spends it on that roll.`
      : `${fresh.name} has advantage on their next ability check before ${sheet.name}'s next turn; the server spends it on that roll.`,
  };
}

export function contest(
  campaign: Campaign,
  turn: DmTurn,
  sheet: CharacterSheet,
  encounter: ReturnType<typeof getActiveEncounter>,
  args: ActionArgs,
  spend: Spend,
  costs: Record<string, unknown>,
  // A die bought for the Athletics check (Grappling Strike's Superiority
  // Die), paid once the contest's own checks pass, or its refusal.
  checkDie?: () => { die: string; label: string } | ToolError,
  // Squares a push carries past the shove's own 5 feet (Charger's shove
  // after a straight run: src/lib/dm/ar-wbf-feat-turn.ts chargerShove).
  pushFurther = 0,
): ToolResult {
  const action = args.action as "grapple" | "shove";
  if (!encounter) {
    return { error: `${action} needs an active encounter and a target.`, retry: true };
  }
  // Any combatant (src/lib/dm/combatant.ts): an enemy, or a character
  // fighting on the other side, who resists as the character it is.
  const enemy = args.targetEnemyId ? resolveTargetFoe(campaign.id, encounter, args.targetEnemyId) : null;
  // pc_attack given the same word lists the foes standing; so does this.
  if (!enemy || enemy.status !== "alive") {
    return unknownCombatantRef(campaign.id, encounter, "targetEnemyId", args.targetEnemyId);
  }
  // Swallowed (swallow.ts): from inside, hands reach only the swallower, and
  // nothing outside reaches in.
  const inside = swallowCover({ kind: "sheet", id: sheet.id }, { kind: isSheetFoe(enemy) ? "sheet" : "enemy", id: enemy.id });
  if (inside) {
    return { error: `${inside} Nothing was spent.`, refused: "rules" };
  }
  if (isSheetFoe(enemy) && !hostileTo(encounter, { kind: "sheet", id: sheet.id }, { kind: "sheet", id: enemy.id })) {
    return { error: `${enemy.displayName} fights on ${sheet.name}'s side: a ${action} here is aimed at a creature of the other side. Nothing was spent.`, refused: "rules" };
  }
  // SRD: the target can be at most one size larger than the attacker.
  if (sizeRank(enemy.stats.size) > sizeRank(sheetSize(sheet)) + 1) {
    return {
      error: `${enemy.displayName} is ${enemy.stats.size}: too large for ${sheet.name} (${sheetSize(sheet)}) to ${action}. A creature can only ${action} a target at most one size larger than itself.`,
      refused: "rules",
    };
  }
  // SRD 5.1, Grappling: "Using at least one free hand" (cast-rules.ts; the
  // Hand's Grapple card asks the same).
  const handsFull = action === "grapple" ? grappleHandsProblem(sheet) : null;
  if (handsFull) {
    return handsFull;
  }
  // Hands on the target: it has to be within reach, with no wall between.
  const apart = tilesBetween(encounter.id, sheet.id, enemy.id);
  if (apart !== null && apart > 1) {
    return {
      error: `${sheet.name} is ${apart * 5} ft from ${enemy.displayName}; a ${action} needs the target within 5 ft. They move their token next to it first.`,
      retry: true,
    };
  }
  // The refusal for a wall names the wall, as Help's does (Y22).
  if (wallBetween(encounter.id, sheet.id, enemy.id)) {
    return {
      error: `A wall stands between ${sheet.name} and ${enemy.displayName}; a ${action} needs hands on the target. They move their token to its side of the wall first.`,
      retry: true,
    };
  }
  // "You succeed automatically if the target is incapacitated" (SRD 5.1,
  // Grappling and Shoving a Creature): no check on either side, and no
  // Superiority Die bought for a check that is not rolled.
  const helpless = incapacitatedBy(enemy.conditions);
  const bought = helpless ? undefined : checkDie?.();
  if (bought && "error" in bought) {
    return toolError(bought);
  }
  spend();
  // SRD contest: the attacker's Athletics, a check like any other
  // (src/lib/dm/contest-roll.ts), against the target's better of Athletics
  // (STR) and Acrobatics (DEX). Ties go to the defender.
  const rollContest = (die: { die: string; label: string } | undefined): { text: string; won: boolean } => {
    // About a grapple or a shove, for what is keyed to one (Juggernaut, Bear
    // Paws), the same check when a Chronal Shift has it made again.
    const asked = { skill: "athletics", about: "grapple_shove" as const, ...(nemesisClaim(campaign.id, sheet, enemy) ? { advantage: "advantage" as const } : {}) };
    const checked = rollCharacterCheck(campaign, sheet, asked, checkSaid(action === "grapple" ? "grapple" : "shove", { of: foeTarget(enemy), named: true }), turn);
    const extra = die ? wordedCard(campaign, turn, sheet.id, "custom", ownDieParts(die.label, sheetTarget(sheet)), `1${die.die.replace(/^1/, "")}`, null).total : 0;
    const mine = extra ? { ...checked, total: checked.total + extra } : checked;
    if (die) {
      costs.superiorityDie = `${die.label}: +${extra} on the Athletics check (one Superiority Die)`;
    }
    const rolledTheirs = rollEnemyContest(campaign, turn, enemy, "either", checkSaid(`against_${action}`));
    if (mine.autoFailed) {
      return { text: `${mine.total} vs ${rolledTheirs}`, won: false };
    }
    // A Chronal Shift a watch stop armed for either side (contest-roll.ts).
    const settled = contestShift(
      campaign.id,
      { tag: { roller: "hero", kind: "check", who: sheet.name }, total: mine.total, again: () => rollCharacterCheck(campaign, sheet, asked, checkSaid(action === "grapple" ? "grapple" : "shove", { of: foeTarget(enemy), named: true, again: true }), turn).total + extra },
      { tag: enemyContestTag(enemy), total: rolledTheirs, again: () => rollEnemyContest(campaign, turn, enemy, "either", checkSaid(`against_${action}`, { again: true })) },
      (a, b) => a > b,
    );
    return { text: `${settled.mine} vs ${settled.theirs}`, won: settled.mine > settled.theirs };
  };
  const outcome = helpless ? { text: `no contest: ${enemy.displayName} is ${helpless}`, won: true } : rollContest(bought);
  const contested = outcome.text;
  if (!outcome.won) {
    return {
      ok: true,
      action,
      ...costs,
      contest: contested,
      success: false,
      note: `${enemy.displayName} resists; narrate the failed ${action}.`,
    };
  }
  const condition = action === "grapple" ? "grappled" : "prone";
  if (action === "shove" && args.shove === "push") {
    // Five feet straight away from the shover, when the square is free.
    let pushed = pushTokenAway(campaign, encounter.id, sheet.id, enemy.id);
    let feet = 5;
    // Each further square on the same line, until something is in the way.
    for (let more = 0; pushed.moved && !pushed.fell && more < pushFurther; more += 1) {
      const next = pushTokenAway(campaign, encounter.id, sheet.id, enemy.id);
      if (!next.moved) {
        break;
      }
      pushed = next;
      feet += 5;
    }
    return {
      ok: true,
      action,
      ...costs,
      contest: contested,
      success: true,
      applied: pushed.moved
        ? `${enemy.displayName} is shoved ${feet} feet back to (${pushed.at.x},${pushed.at.y}). The server moved its token; the push provokes nothing.`
        : `${enemy.displayName} is shoved but has nowhere to go: ${pushed.reason}. It stays where it is.`,
    };
  }
  if (enemy.stats.conditionImmune.toLowerCase().includes(condition)) {
    return {
      ok: true,
      action,
      ...costs,
      contest: contested,
      success: false,
      note: `${enemy.displayName} cannot be ${condition}; it is immune. Narrate the attempt failing against its nature.`,
    };
  }
  // Who holds the grapple, so it can end when they are incapacitated or
  // move away (src/lib/dm/set-condition.ts releaseGrapplesHeldBy,
  // src/lib/dm/grapple.ts), and so the grappled creature can escape. One
  // more instance beside any grip already on it: written over, a second
  // hero's grapple erased the first's.
  const laid = addConditionInstance(enemy.conditions, enemy.conditionMeta, condition, condition === "grappled" ? { source: sheet.id } : undefined);
  patchEnemyConditions(enemy.id, laid.conditions, laid.meta);
  publishEncounter(campaign.id);
  // Battlerager Armor: a grapple won while raging in spiked armor drives the
  // spikes in, 3 piercing (src/lib/dm/battlerager.ts).
  const spikes = condition === "grappled" ? grappleSpikeDamage(sheet) : 0;
  const spiked = spikes
    ? hurtEnemy(campaign, encounter, listEnemies(encounter.id).find((entry) => entry.id === enemy.id) ?? enemy, spikes, "piercing", "Battlerager Armor")
    : "";
  // A flyer knocked prone or grappled to a speed of 0 falls (token-state.ts).
  const fell = landTheFlightless(campaign, encounter.id);
  return {
    ok: true,
    action,
    ...costs,
    contest: contested,
    success: true,
    ...(fell.length ? { fell: fell.join(" ") } : {}),
    ...(spiked ? { spikes: spiked } : {}),
    applied: `${enemy.displayName} is ${condition}. The server applied the condition and its mechanics.${
      condition === "grappled" ? " It can try to escape with its action (take_action escape with its enemyId)." : ""
    }`,
  };
}
