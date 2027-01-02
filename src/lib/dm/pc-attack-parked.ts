// Real dice for pc_attack: the to-hit roll is parked for the player, and each
// roll they enter runs the same stages the server's dice run
// (pc-attack-resolve.ts): attack-swing.ts when the d20 lands, attack-blow.ts
// when the damage lands. The attack's record (attack-record.ts) rides the
// parked rolls in between. Nothing here decides a rule: a rule lives in the
// stages, so it reaches both dice paths or neither.

import { TURNS_OVER } from "@/lib/dm/turn-call-logic";
import { swingFacts } from "@/lib/dm/mt-mr-offers";
import { getCampaignById } from "@/lib/db/campaigns";
import { createPendingRoll, dicePreferencesOf, getDmTurn, publicPendingRoll, type PendingAttack, type PendingRoll } from "@/lib/db/dm-turns";
import { parkReasonFor } from "@/lib/dice/held-rolls";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getRoll, type StoredRoll } from "@/lib/db/rolls";
import { publishPersisted } from "@/lib/events";
import { attackRecord, attackTurnOver, blowParts, recordTargetAc, type AttackRecord, type DamageAsk } from "@/lib/dm/attack-record";
import { landSwingBlow } from "@/lib/dm/attack-blow";
import { damageDiceNote, diceSteps } from "@/lib/dm/attack-damage-dice";
import { hitSwing, judgeSwing, missSwing, type SwingScene } from "@/lib/dm/attack-swing";
import type { HeldMote } from "@/lib/dm/authored-mote";
import { applyPendingDamageRoll, sideLines } from "@/lib/dm/enemy-blow";
import type { AttackPlan } from "@/lib/dm/pc-attack-plan";
import { serverBlow, shiftedThrow, type Strike } from "@/lib/dm/pc-attack-resolve";
import { allyChoicesFor, rollsCanWait } from "@/lib/dm/after-roll";
import { canReactNow } from "@/lib/dm/chronal-shift";
import { gmOf, gmSettles } from "@/lib/dm/situational-auto";
import { afterRollDeadline, armAfterRollKeep } from "@/lib/dm/after-roll-timer";
import { afterAttackOptions, gmSituationalOptions } from "@/lib/dm/after-roll-logic";
import { rollsWrathDice } from "@/lib/dm/destructive-wrath-logic";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { entryDice, type RollResult } from "@/lib/dice";
import { getFoe, resolveTargetFoe } from "@/lib/dm/sheet-foe";
import { isKnockedOut } from "@/lib/dm/knockout";

// A blow with no dice to roll (a Blowgun's 1 piercing, Contagion's 0) lands
// at once: parked, it asked for no faces, the route refuses an empty entry,
// and the turn waited until someone pressed Roll digitally (finding
// dice-paths-no-dice-damage-card of the 2026-11-09 gap sweep).
function noDiceIn(expression: string): boolean {
  try {
    return entryDice(expression).length === 0;
  } catch {
    return false;
  }
}

// The AC a parked roll meets when it lands (attack-record.ts recordTargetAc).
export function parkedTargetAc(campaignId: string, attack: PendingAttack): number {
  return recordTargetAc(campaignId, attack as AttackRecord);
}

// Physical dice: park the to-hit roll for the player, with the attack's record.
export function parkPcAttack(plan: AttackPlan, strike: Strike, toolCallId: string | null, mote: HeldMote | null = null): PendingRoll {
  const { campaign, turn, sheet } = plan;
  const pending = createPendingRoll({
    campaignId: campaign.id,
    turnId: turn.id,
    toolCallId,
    userId: sheet.userId,
    characterId: sheet.id,
    kind: "attack",
    parts: strike.parts,
    expression: strike.toHitExpression,
    advantage: plan.advantage,
    dc: null,
    line: { steps: [] },
    attack: attackRecord(plan, strike, mote),
  });
  publishPersisted(campaign.id, "roll_pending", { pendingRoll: publicPendingRoll(pending) });
  return pending;
}

// The server's dice for a player whose rolls can wait (after-roll.ts
// rollsCanWait): the d20 is thrown, and when the attack misses as it stands
// and something they hold could turn it into a hit (a luck point, a held
// Bardic Inspiration die), the roll is parked thrown, with the attack's
// record, for the player to decide (after-roll route). Nothing is spent until
// they do. It lands as a real-dice roll does (resolvePendingPcAttack), and the
// server throws its damage. `thrown` when there is nothing to decide: the
// caller resolves the attack with that throw at once.
export function throwForChoice(plan: AttackPlan, strike: Strike, toolCallId: string | null, mote: HeldMote | null): { parked: PendingRoll } | { thrown: RollResult } | null {
  const { campaign, turn, sheet } = plan;
  const fresh = getSheetById(sheet.id) ?? sheet;
  // A sheet the storyteller plays waits only on its GM, for a situational
  // bonus the engine cannot read (situational-auto.ts).
  const gm = !rollsCanWait(fresh) && gmSettles(fresh, ["attack", "damage"]) ? gmOf(campaign) : null;
  if (!rollsCanWait(fresh) && !gm) {
    return null;
  }
  const record = attackRecord(plan, strike, mote);
  const ac = recordTargetAc(campaign.id, record);
  const critRange = record.critRange ?? 20;
  const thrown = shiftedThrow(plan, strike, ac, critRange);
  const options = gm ? gmSituationalOptions(fresh, { kind: "attack", outcome: thrown, ac, spent: [] }) : [
    ...afterAttackOptions(fresh, { outcome: thrown, ac, critRange, spent: record.luck ? ["lucky"] : [], reactionFree: canReactNow(campaign.id, fresh), melee: record.melee === true && record.ranged !== true, weapon: record.weaponAttack === true, spell: record.kind === "spell", wrathDice: rollsWrathDice(record.damageExpression, record.damageType, record.riders), swing: swingFacts(campaign.id, fresh, record) }),
    // A wizard or a War cleric beside them may answer the miss, a
    // graviturgist a weapon's hit (after-roll.ts).
    ...allyChoicesFor(campaign.id, fresh, { kind: "attack", outcome: thrown, ac, critRange, weapon: record.weaponAttack === true }),
  ];
  if (!options.length) {
    return { thrown };
  }
  const parked = createPendingRoll({
    campaignId: campaign.id,
    turnId: turn.id,
    toolCallId,
    userId: gm ?? sheet.userId,
    characterId: sheet.id,
    kind: "attack",
    parts: strike.parts,
    expression: strike.toHitExpression,
    advantage: plan.advantage,
    dc: null,
    line: { steps: [] },
    attack: { ...record, serverDice: true } as AttackRecord,
    parkedFor: "after_roll",
    thrown: { outcome: thrown, options, choosing: false, landing: { status: "fallback", physical: false, source: "digital" }, deadline: afterRollDeadline(campaign.id, gm ?? sheet.userId), ...(gm ? { gmSettles: true } : {}) },
  });
  publishPersisted(campaign.id, "roll_pending", { pendingRoll: publicPendingRoll(parked) });
  armAfterRollKeep(parked.id, parked.thrown?.deadline);
  return { parked };
}

// The stage's world, read as the roll lands. A record parked by an older
// build names no attacker or round: the roll's character, on the turn now
// under way, as that build read it.
function sceneOf(pending: PendingRoll): { scene: SwingScene; record: AttackRecord } | null {
  const stored = pending.attack as AttackRecord | null;
  const campaign = getCampaignById(pending.campaignId);
  const turn = getDmTurn(pending.turnId);
  const encounter = getActiveEncounter(pending.campaignId);
  if (!stored || !campaign || !turn || !encounter || !pending.characterId) {
    return null;
  }
  const sheets = listSheets(pending.campaignId);
  const sheet = sheets.find((entry) => entry.id === pending.characterId);
  const enemy = resolveTargetFoe(pending.campaignId, encounter, stored.targetEnemyId);
  if (!sheet || !enemy) {
    return null;
  }
  const record: AttackRecord = stored.attackerId
    ? stored
    : { ...stored, attackerId: sheet.id, round: stored.blowRound ?? encounter.round };
  return { scene: { campaign, turn, sheet, enemy, sheets, sheetsById: new Map(sheets.map((entry) => [entry.id, entry])) }, record };
}

// Parks the damage roll a hit or a graze asks for, with the record it lands by.
function parkDamage(pending: PendingRoll, scene: SwingScene, record: AttackRecord, ask: DamageAsk, toHit: StoredRoll) {
  const attack: AttackRecord = { ...record, damage: ask, toHitRollId: toHit.id, riders: ask.riders, crit: ask.crit, ...(ask.half ? { halfOnMiss: true } : {}) };
  // The card shows its own line under its title, so the feats' steps go
  // there for a player with dice in hand. A held roll is thrown by the server
  // and has no dice to reroll.
  const { dicePolicy, member } = dicePreferencesOf(pending.campaignId, pending.userId);
  const steps = parkReasonFor(dicePolicy, member, "damage") === "real_dice" ? diceSteps(ask) : [];
  const damagePending = createPendingRoll({
    campaignId: pending.campaignId,
    turnId: pending.turnId,
    // No call of its own: the attack's call is answered once, by its to-hit
    // roll, and this roll rides in that answer (turn.ts answerLandedCards).
    // It was pushed as a tool message with no id, which a strict backend
    // refuses the whole request for (issue 1417).
    toolCallId: null,
    userId: pending.userId,
    characterId: pending.characterId,
    kind: "damage",
    parts: blowParts(record, scene.enemy, ask.half ? "half_on_miss" : undefined),
    expression: ask.expression,
    advantage: "none",
    dc: null,
    line: { steps },
    targetEnemyId: scene.enemy.id,
    attack,
  });
  publishPersisted(pending.campaignId, "roll_pending", { pendingRoll: publicPendingRoll(damagePending) });
}

// What the turn hears of a to-hit roll its turn ended under: kept as it lay,
// or taken off the table with its dice never entered.
export function lostSwingNote(stored: Pick<AttackRecord, "attacker" | "weapon" | "serverDice">): string {
  return `${stored.attacker}'s ${stored.weapon} attack was still ${stored.serverDice ? "waiting on its player's choice" : "unrolled"} when their turn ended, so it does not land. No damage roll happens; narrate the moment passing.`;
}

// Called from the pending-rolls submit route when a parked to-hit roll lands.
// Returns the combat note the resumed turn surfaces to the model; a hit (or a
// spell's graze) parks the damage roll, so the turn waits for those dice too.
export function resolvePendingPcAttack(pending: PendingRoll, roll: StoredRoll): string | null {
  const stored = pending.attack as AttackRecord | null;
  if (!stored) {
    return null;
  }
  // A to-hit roll still parked when the turn moved on (the lead skipped it,
  // the order was edited) must not land on a later turn as though nothing
  // had happened: the player declared it on a turn that is over.
  if (attackTurnOver(pending.campaignId, stored, pending.characterId)) {
    return lostSwingNote(stored);
  }
  const found = sceneOf(pending);
  if (!found) {
    return `${stored.attacker}'s ${stored.weapon} attack rolled ${roll.total}, but the target is already gone; narrate around it.`;
  }
  const { scene, record } = found;
  const notes: string[] = [];
  const judged = judgeSwing(scene, record, roll.breakdown, notes);
  const rolled = `${record.attacker}'s ${record.weapon} attack rolled ${roll.total} vs AC ${judged.targetAc}`;
  // What the engine said of the attack before the roll, as the server's dice
  // answer says it (conditionEffects).
  notes.unshift(...(record.notes ?? []));
  if (!judged.hit) {
    const { graze } = missSwing(scene, record, judged, roll.breakdown, roll.visibility, notes);
    const said = notes.length ? ` ${notes.join("; ")}.` : "";
    if (graze && (record.serverDice || graze.noDice || noDiceIn(graze.expression))) {
      const out = serverBlow(scene, record, graze, roll.breakdown, roll.visibility, blowParts(record, scene.enemy, "half_on_miss"), []);
      return `${rolled}: MISS.${said} The spell still deals half its damage. ${blowSentences(scene, graze, out, []).join(" ")}`;
    }
    if (graze) {
      parkDamage(pending, scene, record, graze, roll);
      return `${rolled}: MISS.${said} The spell still deals half its damage: ${record.attacker} now rolls damage (${graze.expression}), and the server will apply half of it to ${scene.enemy.displayName} automatically.`;
    }
    return `${rolled}: MISS${judged.natural1 ? " (natural 1)" : ""}.${said} No damage roll happens; narrate the miss.`;
  }
  if (scene.enemy.status !== "alive") {
    return `${rolled}: HIT, but the target is already gone; narrate around it.`;
  }
  const prepared = hitSwing(scene, record, judged, roll.visibility, notes);
  const said = notes.length ? ` ${notes.join("; ")}.` : "";
  if ("done" in prepared) {
    return `${rolled}: HIT.${said} ${String(prepared.done.note ?? "")}`.trim();
  }
  const { ask } = prepared;
  const critical = ask.crit ? (ask.stunShot ? " (CRITICAL: the target is stunned instead of the dice doubling)" : " (CRITICAL: damage dice are doubled)") : "";
  if (record.serverDice || ask.noDice || noDiceIn(ask.expression)) {
    // The server threw the d20, so it throws the damage too, as its own
    // answer would have: the player decided only what to do with the d20.
    const blowNotes: string[] = [];
    const out = serverBlow(scene, record, ask, roll.breakdown, roll.visibility, blowParts(record, scene.enemy), blowNotes);
    return `${rolled}: HIT${critical}.${said} ${blowSentences(scene, ask, out, blowNotes).join(" ")}`.trim();
  }
  parkDamage(pending, scene, record, ask, roll);
  return `${rolled}: HIT${critical}.${said} ${record.attacker} now rolls damage (${ask.expression})${damageDiceNote(ask)}; the server will apply it to ${scene.enemy.displayName} automatically.`;
}

// Called from the pending-rolls submit route when the player's damage roll
// for a parked attack lands: the blow lands as the server's dice land it.
export function resolvePendingPcDamage(pending: PendingRoll, roll: StoredRoll): string | null {
  const stored = pending.attack as AttackRecord | null;
  const ask = stored?.damage;
  // A damage roll parked by an older build resolves the way it was parked.
  if (!stored || !ask) {
    return applyPendingDamageRoll(pending, roll);
  }
  const found = sceneOf(pending);
  if (!found) {
    return `${stored.attacker}'s target is no longer in the fight; the damage was NOT applied. Narrate around it.`;
  }
  const { scene, record } = found;
  const attackRoll = record.toHitRollId ? getRoll(record.toHitRollId) : null;
  const toHit = attackRoll?.breakdown ?? null;
  const notes: string[] = [];
  // A public damage card cannot disclose the identity behind a private d20.
  const visibleRecord = attackRoll?.visibility === "public" ? record : { ...record, fxSpell: undefined };
  const out = landSwingBlow(scene, visibleRecord, ask, roll, toHit, pending.visibility, notes);
  if ("error" in out && typeof out.warning !== "string") {
    return null;
  }
  return blowSentences(scene, ask, out, notes, roll.total).join(" ");
}

// What a landed blow did, in the words the resumed turn gives the model.
// `total`: the player's damage roll, said beside the half of it that landed.
function blowSentences(scene: SwingScene, ask: DamageAsk, out: Record<string, unknown>, notes: string[], total?: number): string[] {
  if (typeof out.warning === "string") {
    return [out.warning];
  }
  const byType = Array.isArray(out.damageByType) ? ` (${(out.damageByType as string[]).join(", ")})` : "";
  const dealt = Number(out.damage ?? 0);
  // A blow declared nonlethal leaves the creature at 0 and stable, as the
  // server's dice say of it (knockout.ts): "now dead" told the GM otherwise
  // (finding L820-knockout-note-says-dead).
  const after = getFoe(scene.enemy.id);
  const now = after && isKnockedOut(after) ? "knocked out: unconscious and stable" : out.dead ? "SLAIN" : String(out.health ?? "unharmed");
  const parts = [
    ask.half
      ? `The server already applied half ${total === undefined ? "the" : `of this ${total}`} damage, ${dealt}${byType}, to ${scene.enemy.displayName} (now ${now}).`
      : `The server already applied this ${dealt} damage${byType} to ${scene.enemy.displayName} (now ${now}).`,
  ];
  if (out.encounterOver) {
    parts.push(`The encounter ended: ${String(out.outcome)}. XP was awarded automatically. ${TURNS_OVER}`);
  }
  parts.push(...notes.map((note) => `${note}.`), ...outcomeLines(out), ...sideLines(out));
  parts.push(`Do NOT call apply_damage for this ${ask.half ? "miss" : "hit"}; narrate from this state, in words: no hit points and no damage figure.`);
  return parts;
}

// What the blow left, said in the order the server's dice answer says it.
function outcomeLines(out: Record<string, unknown>): string[] {
  const keys = ["maneuver", "stunningStrike", "tempHp", "poison", "onHit", "openHand", "hurlThroughHell", "subclassFeatures", "spellEffect", "mote"];
  return keys.flatMap((key) => {
    const value = out[key];
    const lines = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
    return lines.filter((line): line is string => typeof line === "string" && line.length > 0).map((line) => (/[.!?]$/.test(line) ? line : `${line}.`));
  });
}
