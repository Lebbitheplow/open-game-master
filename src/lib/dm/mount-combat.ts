// A controlled mount in a fight: its own action, and attacks aimed at it.
//
// A mount was only a speed written on its rider (db/mounts.ts), so it could
// neither Disengage nor Dodge, and nothing could be aimed at it. The SRD
// gives a controlled mount "only three action options: Dash, Disengage, and
// Dodge", and lets the attacker of a mounted rider "target you or the
// mount" (SRD 5.1, Controlling a Mount). The mount stays on its rider's
// record, now with its stat block's Armor Class and hit points: its action
// is a mark on the rider's turn, its Dodge a mark on the rider until their
// next turn, and an enemy_attack with targetMount strikes it.

import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter, getEnemy, type EncounterEnemy } from "@/lib/db/encounters";
import { getBattleMapForEncounter, getTokenByRef } from "@/lib/db/battle-maps";
import { getMounts, setMount } from "@/lib/db/mounts";
import { getSheetById } from "@/lib/db/sheets";
import { recordRoll } from "@/lib/dm/roll-record";
import { d20Expression, rollExpression, type RollResult } from "@/lib/dice";
import { publishPersisted } from "@/lib/events";
import { speedToTiles } from "@/lib/battlemap/movement";
import { actionParts, keptTarget } from "@/lib/roll-parts";
import { rollSentence } from "@/lib/roll-words";
import type { EnemyAttack } from "@/lib/bestiary/statblock";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { claimOncePerTurn, dashCount } from "@/lib/dm/action-budget";
import { addSheetCondition } from "@/lib/dm/action-common";
import { attackSight, enemySenses, fearAsRolled, lightOnAttack, sensesReaching } from "@/lib/dm/attack-light";
import { attackContext, DODGING, mergeAdvantage, type AdvantageState } from "@/lib/dm/condition-logic";
import { critDamageExpression } from "@/lib/dm/encounter-logic";
import { mountBarding, mountVitals } from "@/lib/dm/mount-link";
import { handleDismount, mountFalls } from "@/lib/dm/mount-tools";
import { applyPcDamage, type PcDamageInput } from "@/lib/dm/pc-damage";
import { mountedPet } from "@/lib/dm/pet-mount";
import { takeSteedFall } from "@/lib/dm/steed-fall";
import { mountBlow, mountRider } from "@/lib/dm/mount-blow";
import { blowByType, resolveOnHit } from "@/lib/dm/enemy-hit";
import { hasTrait } from "@/lib/dm/monster-abilities";
import { strikePet } from "@/lib/dm/pet-strike";
import { enemyOpportunityRiders } from "@/lib/dm/opportunity-strike";
import { effectOutcome } from "@/lib/dm/effect-tools";
import { spendEnemyRiders } from "@/lib/dm/spell-retort";
import { attacksAllowedFor, budgetFor, storeBudget } from "@/lib/dm/turn-budget";
import { conditionTurnShape } from "@/lib/srd/condition-effects";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { MOUNT_ACTIONS, MOUNT_DODGING, mountActionKey, mountActionTaken, mountDashRidden, type MountAction, type MountState } from "@/lib/srd/mounts";
import type { ToolResult } from "@/lib/dm/tool-errors";

// take_action with mount: the controlled mount's own action, on its rider's
// turn, beside the rider's action and spending none of it.
export function handleMountAction(campaign: Campaign, sheet: CharacterSheet, action: string): ToolResult {
  const mount = getMounts(campaign.id)[sheet.id];
  if (!mount) {
    return { error: `${sheet.name} is not riding a mount; the action is theirs to take without mount.`, retry: true };
  }
  if (!mount.controlled) {
    return { error: `${mount.name} is an independent mount: it takes its actions on its own turn in the order, which the GM plays (take_action with its own characterId there), not on ${sheet.name}'s.`, refused: "rules" };
  }
  const chosen = MOUNT_ACTIONS.find((entry) => entry === action);
  if (!chosen) {
    return { error: `A controlled mount can take only the Dash, Disengage and Dodge actions (SRD 5.1, Controlling a Mount); ${action} is ${sheet.name}'s own to take.`, refused: "rules" };
  }
  const encounter = getActiveEncounter(campaign.id);
  const budget = budgetFor(encounter, sheet.id, attacksAllowedFor(sheet), conditionTurnShape(sheet.conditions));
  if (!encounter || !budget) {
    return { error: `${mount.name} acts on ${sheet.name}'s turn in a fight, sharing their initiative.`, refused: "rules" };
  }
  const taken = mountActionTaken(budget.oncePerTurn);
  if (taken) {
    return { error: `${mount.name} already took the ${taken} action this turn; it has one.`, refused: "limit" };
  }
  // The ride past the mount's one move (and the rider's own Dashes) was its
  // Dash: it cannot take another action instead.
  const map = getBattleMapForEncounter(encounter.id);
  const token = map ? getTokenByRef(map.id, sheet.id) : null;
  if (chosen !== "dash" && token && mountDashRidden(token.movedThisRound, speedToTiles(mount.speed), dashCount(budget))) {
    return { error: `${mount.name} has already ridden its Dash this turn; it has one action.`, refused: "limit" };
  }
  const claimed = claimOncePerTurn(budget, mountActionKey(chosen)) ?? budget;
  // Disengage: the ride draws no opportunity attacks for the rest of the turn.
  storeBudget(encounter, chosen === "disengage" ? { ...claimed, disengaged: true } : claimed);
  if (chosen === "dodge") {
    addSheetCondition(campaign, sheet, MOUNT_DODGING, { untilTurnOf: sheet.id }, mount.name);
  }
  return { ok: true, mount: mount.name, action: chosen, applied: mountActionLine(mount, chosen) };
}

function mountActionLine(mount: MountState, action: MountAction): string {
  if (action === "dash") {
    return `${mount.name} dashes: the ride may go its speed again this turn.`;
  }
  if (action === "disengage") {
    return `${mount.name} disengages: the ride draws no opportunity attacks for the rest of the turn, and it has no Dash this turn.`;
  }
  return `${mount.name} dodges: attacks aimed at it roll at disadvantage until the rider's next turn, and it has no Dash this turn.`;
}

// Why an attack cannot be aimed at a rider's mount, or null when it can.
export function mountTargetProblem(campaignId: string, rider: CharacterSheet): string | null {
  const mount = getMounts(campaignId)[rider.id];
  if (!mount) {
    return `${rider.name} is not riding a mount.`;
  }
  if (!mountVitals(mount)) {
    return `${mount.name} has no Armor Class or hit points on record (a mount written by hand); attack ${rider.name} instead.`;
  }
  return null;
}

// A blow to a mount that is a creature's sheet (mount-link.ts) lands on the
// sheet, where it meets the creature's own resistances and temporary hit
// points, and where 0 sends a summoned creature away (summon-store.ts).
// Returns the hit points it has left (0 when it is gone), what landed, and
// the defenses that changed it.
export function hurtSteed(
  campaign: Campaign,
  turnId: string,
  sheetId: string,
  blow: Omit<PcDamageInput, "reason"> & { reason: string },
): { hp: number; landed: number; resistance?: string } {
  const steed = getSheetById(sheetId);
  if (!steed) {
    return { hp: 0, landed: 0 };
  }
  const applied = applyPcDamage(campaign, turnId, steed, blow);
  const landed = typeof applied.damageApplied === "number" ? applied.damageApplied : "error" in applied ? 0 : Math.floor(blow.amount);
  return { hp: getSheetById(sheetId)?.currentHp ?? 0, landed, ...(typeof applied.resistance === "string" ? { resistance: applied.resistance } : {}) };
}

// The mount went down under its rider, who jumps clear with their reaction or
// falls prone (mount-tools.ts). A creature's sheet at 0 has already ended the
// ride as it went (summon-store.ts removeSummon); a mount on record has not.
export function riderOfDownedMount(input: { campaign: Campaign; turn: DmTurn; rider: CharacterSheet; mountName: string; sheetId?: string; sheets: CharacterSheet[]; sheetsById: Map<string, CharacterSheet> }): ToolResult {
  const { campaign, rider } = input;
  // A steed that disappeared has already taken its rider down (steed-fall.ts).
  const fallen = input.sheetId ? takeSteedFall(input.turn.id, input.sheetId, rider.id) : null;
  if (fallen) {
    return fallen;
  }
  return getMounts(campaign.id)[rider.id]
    ? handleDismount(campaign, JSON.stringify({ characterId: rider.id, cause: "mount-prone" }), input.sheets, input.sheetsById, input.turn)
    : mountFalls(campaign, rider, input.mountName, input.sheets, input.sheetsById, input.turn);
}

// The swings of an enemy's attack aimed at the rider's mount: its own AC
// (with the cover its rider has, the square being one), its hit points, and
// its Dodge, which counts against an attacker it can see. A mount brought to
// 0 goes down, and the rider jumps clear with their reaction or falls prone
// (mount-tools.ts, cause mount-prone).
export function strikeMount(input: {
  campaign: Campaign;
  turn: DmTurn;
  encounterId: string;
  enemy: EncounterEnemy;
  rider: CharacterSheet;
  // `underwater`: made from the water at disadvantage (pet-underwater.ts).
  swings: Array<{ attack: EnemyAttack; ranged: boolean; underwater?: string } | { attack: EnemyAttack; skipped: string }>;
  distance: number | null;
  cover: number;
  requested: AdvantageState;
  // What the creature's own traits give (enemy-swing-odds.ts creatureTraitOdds).
  own?: { sources: AdvantageState[]; notes: string[]; crit: boolean };
  sheets: CharacterSheet[];
  sheetsById: Map<string, CharacterSheet>;
}): ToolResult {
  const { campaign, turn, enemy, rider } = input;
  const mount = getMounts(campaign.id)[rider.id];
  // A ridden drake is struck as the drake, on its own record: its Armor
  // Class, its Dodge, its immunity, its 0 (pet-mount.ts).
  const drake = mountedPet(getSheetById(rider.id) ?? rider, mount);
  if (drake) {
    return strikePet({ campaign, turn, encounterId: input.encounterId, enemy, owner: rider, petName: drake.name, swings: input.swings, distance: input.distance, cover: input.cover, requested: input.requested, ...(input.own ? { own: input.own } : {}) });
  }
  const vitals = mount ? mountVitals(mount) : null;
  if (!mount || !vitals) {
    return { error: mountTargetProblem(campaign.id, rider) ?? "No mount to strike.", retry: true };
  }
  let hp = vitals.hp;
  // Barding the rider carries for it, where that is the better Armor Class.
  const barding = mountBarding(getSheetById(rider.id) ?? rider, mount, vitals.ac);
  // A controlled mount's Dodge is a mark on its rider; an independent one
  // took the action on its own turn, and the condition is on its own sheet.
  const dodging =
    rider.conditions.some((entry) => isConditionNamed(entry, MOUNT_DODGING)) ||
    Boolean(mount?.sheetId && getSheetById(mount.sheetId)?.conditions.some((entry) => isConditionNamed(entry, DODGING)));
  // The mount stands where its rider does: the same light and the same line.
  const sight = attackSight({
    campaignId: campaign.id,
    encounterId: input.encounterId,
    attacker: { refId: enemy.id, senses: enemySenses(enemy) },
    target: { refId: rider.id, senses: { darkvision: 0, blindsight: 0, tremorsense: 0, truesight: 0, devilsSight: 0 } },
  });
  const light = lightOnAttack(sight, { attacker: enemy.displayName, target: mount.name });
  // The attacker's blindsight or truesight past an invisible rider's mount
  // (attack-light.ts); the mount brings no senses of its own here.
  const attackerSenses = sensesReaching(input.encounterId, { refId: enemy.id, senses: enemySenses(enemy) }, { refId: rider.id });
  const rows: Array<Record<string, unknown>> = [];
  for (const swing of input.swings) {
    if (hp <= 0) {
      break;
    }
    if ("skipped" in swing) {
      rows.push({ attack: swing.attack.name, skipped: swing.skipped });
      continue;
    }
    const { attack, ranged } = swing;
    const context = attackContext({
      attackerSenses,
      attackerConditions: fearAsRolled(input.encounterId, enemy.id, enemy.conditions, enemy.conditionMeta),
      targetConditions: dodging ? [DODGING] : [],
      melee: !ranged,
      adjacent: input.distance === null ? !ranged : input.distance <= 1,
      requested: input.requested,
      attackerType: enemy.stats.type,
      targetSeesAttacker: sight?.targetSees !== false,
    });
    context.notes.push(...(input.own?.notes ?? []));
    // The creature's own state, as its swing at the rider reads it (Bane's
    // d4 off, Bless's on, Vicious Mockery's one disadvantage, exhaustion,
    // sunlight) and the effects on it: the swing at the mount read none.
    const own = enemyOpportunityRiders(campaign.id, getEnemy(enemy.id) ?? enemy, attack);
    const effect = effectOutcome(campaign.id, { kind: "enemy", id: enemy.id }, "attack");
    const advantage = mergeAdvantage([
      ...context.sources,
      ...light.sources,
      ...own.sources,
      ...(input.own?.sources ?? []),
      ...(effect.advantage ? ["advantage" as const] : []),
      ...(effect.disadvantage || swing.underwater ? ["disadvantage" as const] : []),
    ]);
    const toHit = rollExpression(`${d20Expression(attack.toHit + effect.bonus, advantage)}${own.riders.diceSuffix}`, undefined, { purpose: { roller: "enemy", kind: "attack", who: enemy.displayName } });
    spendEnemyRiders(enemy, own.riders);
    recordRoll({
      campaignId: campaign.id,
      characterId: rider.id,
      requestedBy: "dm",
      kind: "attack",
      parts: actionParts(attack, keptTarget("mount", mount)),
      advantage,
      result: toHit,
      attacker: { kind: "enemy", id: enemy.id, name: enemy.displayName },
      turn,
      // Thrown here, on the server's dice.
      landing: null,
    });
    const ac = (barding?.ac ?? vitals.ac) + input.cover;
    const hit = toHit.crit !== "nat1" && (toHit.crit === "nat20" || toHit.total >= ac);
    if (!hit) {
      rows.push({ attack: attack.name, rolled: toHit.total, vsAc: ac, hit: false, ...(swing.underwater ? { situation: swing.underwater } : {}) });
      continue;
    }
    const crit = toHit.crit === "nat20" || context.autoCrit || input.own?.crit === true;
    const variants = campaign.gameSettings.variantRules;
    const damage = rollExpression(
      crit ? critDamageExpression(attack.damage, 0, { powerfulCritical: variants.powerfulCritical, multiplyNumeric: variants.criticalDamageMods }) : attack.damage,
    );
    recordRoll({
      campaignId: campaign.id,
      characterId: rider.id,
      requestedBy: "dm",
      kind: "damage",
      parts: actionParts(attack, keptTarget("mount", mount)),
      result: damage,
      attacker: { kind: "enemy", id: enemy.id, name: enemy.displayName },
      turn,
      // Thrown here, on the server's dice.
      landing: null,
    });
    // Each type against the mount's own block and the water it stands in,
    // and what the hit carries onto it (mount-blow.ts). A creature's sheet
    // (a steed its rider called up) takes the blow as any sheet does
    // (steedBlow): each type through its own defenses, and the hit's rider
    // (its save, its damage, its condition) on that sheet.
    const magical = hasTrait(enemy.stats, "magicWeapons") || Boolean(attack.magical);
    const struck = mount.sheetId ? steedBlow({ ...input, sheetId: mount.sheetId, mountName: mount.name, attack, damage, crit }) : null;
    const blow = struck ? null : mountBlow(campaign.id, rider.id, mount, attack, damage, crit, magical);
    hp = struck ? struck.hp : Math.max(0, hp - (blow?.dealt ?? 0));
    const carried = struck ? null : attack.onHit && hp > 0 ? mountRider(campaign, turn, rider, enemy, attack, attack.onHit, mount) : null;
    hp = struck ? struck.hp : Math.max(0, hp - (carried?.dealt ?? 0));
    const prone = struck ? struck.prone : Boolean(carried?.prone);
    rows.push({
      attack: attack.name,
      rolled: toHit.total,
      vsAc: ac,
      hit: true,
      ...(crit ? { crit: true } : {}),
      ...(swing.underwater ? { situation: swing.underwater } : {}),
      damage: struck ? struck.landed : (blow?.dealt ?? 0),
      ...(blow?.defenses ? { defenses: blow.defenses } : struck?.resistance ? { defenses: struck.resistance } : {}),
      ...(carried?.lines ?? struck?.lines ?? {}),
    });
    // Knocked prone, the mount throws its rider (SRD 5.1, Mounted Combat):
    // the swings left are at a mount no longer ridden.
    if (prone && hp > 0) {
      if (!mount.sheetId) {
        setMount(campaign.id, rider.id, { ...mount, hp });
      }
      const fall = handleDismount(campaign, JSON.stringify({ characterId: rider.id, cause: "mount-prone" }), input.sheets, input.sheetsById, turn);
      return { ok: true, attack: rows[0]?.attack, target: mount.name, rider: rider.name, swings: rows, mountProne: `${mount.name} is knocked prone.`, fall, ...(light.notes.length || dodging ? { notes: [...light.notes, ...(dodging ? [`${mount.name} is dodging: disadvantage`] : [])] } : {}) };
    }
  }
  const notes = [...light.notes, ...(dodging ? [`${mount.name} is dodging: disadvantage`] : []), ...(barding ? [`${mount.name} wears ${barding.name}: Armor Class ${barding.ac}`] : [])];
  // A creature's sheet keeps its own hit points; a mount on record keeps them here.
  if (hp > 0) {
    if (!mount.sheetId) {
      setMount(campaign.id, rider.id, { ...mount, hp });
      publishPersisted(campaign.id, "mounts_updated", { mounts: getMounts(campaign.id) });
    }
    return { ok: true, attack: rows[0]?.attack, target: mount.name, rider: rider.name, swings: rows, mountHp: `${hp}/${vitals.maxHp}`, ...(notes.length ? { notes } : {}) };
  }
  // Down at 0: the rider comes off as from a mount knocked prone.
  if (!mount.sheetId) {
    setMount(campaign.id, rider.id, { ...mount, hp: 0 });
  }
  const fall = riderOfDownedMount({ campaign, turn, rider, mountName: mount.name, sheetId: mount.sheetId, sheets: input.sheets, sheetsById: input.sheetsById });
  return { ok: true, attack: rows[0]?.attack, target: mount.name, rider: rider.name, swings: rows, mountDown: `${mount.name} drops to 0 hit points.`, fall, ...(notes.length ? { notes } : {}) };
}

// An enemy's hit on a steed that is a creature's sheet, as its hit on any
// sheet lands (enemy-attack.ts): the blow by type (enemy-hit.ts blowByType),
// magical where its weapons are, through the sheet's own defenses, then what
// the hit carries (resolveOnHit: the save from the steed's own sheet, the
// rider's damage through its defenses once, the condition laid on it). The
// merge of the two mount doors took the blow whole as its first type and ran
// the rider's damage through the form's resistances and the sheet's both, and
// a steed knocked prone came back beside its rider standing.
function steedBlow(input: {
  campaign: Campaign;
  turn: DmTurn;
  enemy: EncounterEnemy;
  sheetId: string;
  mountName: string;
  attack: EnemyAttack;
  damage: RollResult;
  crit: boolean;
  sheets: CharacterSheet[];
  sheetsById: Map<string, CharacterSheet>;
}): { hp: number; landed: number; resistance?: string; prone: boolean; lines: Record<string, unknown> } {
  const { campaign, turn, enemy, attack } = input;
  const typed = blowByType(attack, input.damage, input.crit);
  const struck = hurtSteed(campaign, turn.id, input.sheetId, {
    amount: typed.amount,
    type: typed.type,
    ...(typed.parts ? { parts: typed.parts } : {}),
    ...(attack.spellAttack ? { spell: true } : { attack: true }),
    ...(hasTrait(enemy.stats, "magicWeapons") || attack.spellAttack || attack.magical ? { magical: true } : {}),
    crit: input.crit,
    // The hit is filed under its roll's words, as that roll's parts make
    // them in English.
    reason: rollSentence({ parts: actionParts(attack, keptTarget("mount", { name: input.mountName })) }),
  });
  const before = getSheetById(input.sheetId);
  const wasProne = before ? before.conditions.some((entry) => isConditionNamed(entry, "prone")) : false;
  const lines = struck.hp > 0 && attack.onHit ? (resolveOnHit(campaign, turn, enemy, attack, input.sheetId, { sheets: input.sheets, sheetsById: input.sheetsById }) ?? {}) : {};
  const after = getSheetById(input.sheetId);
  const prone = !wasProne && Boolean(after?.conditions.some((entry) => isConditionNamed(entry, "prone")));
  return { hp: after?.currentHp ?? 0, landed: struck.landed, ...(struck.resistance ? { resistance: struck.resistance } : {}), prone, lines };
}
