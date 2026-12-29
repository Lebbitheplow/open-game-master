// What rides a player's attack and is paid for by it: a Battle Master's
// maneuver and a paladin's smite, both spent when the hit is known, and the
// conditions a rider can leave on the target. Split from pc-attack.ts, which
// decides the attack these belong to.

import { getFoe } from "@/lib/dm/sheet-foe";
import { CURVING_SHOT } from "@/lib/srd/authored-economy";
import { settleEnemyIncapacitation } from "@/lib/dm/enemy-incapacitation";
import { storeBudget } from "@/lib/dm/turn-budget";
import { untilTurnEnd } from "@/lib/dm/turn-end";
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter, patchEnemyConditions, type EncounterEnemy } from "@/lib/db/encounters";
import { rollEnemySave } from "@/lib/dm/forced-save";
import { resourceLeft } from "@/lib/dm/attack-rules";
import type { ManeuverPick } from "@/lib/dm/pc-attack-plan";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { publishPersisted } from "@/lib/events";
import { addConditionInstance, isIncapacitated, removeConditions, type ConditionMeta } from "@/lib/dm/condition-logic";
import { sizeRank } from "@/lib/bestiary/enemy-numbers";
import { publishEncounter } from "@/lib/dm/enemy-damage";
import { applyDmMutation } from "@/lib/dm/mutations";
import { spendManeuverDie } from "@/lib/dm/maneuver-die";
import { GRAPPLING_STRIKE, MANEUVERED, maneuverDieFor, maneuverUse, offSwingRefusal, type ManeuverUse } from "@/lib/dm/maneuver-rules";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { ToolError } from "@/lib/dm/tool-errors";
import { hasOpenHandTechnique } from "@/lib/dm/attack-choice-rules";
import { optionsOfKind } from "@/lib/srd/options";
import { textKey } from "@/lib/language/text-logic";
import { immuneToCondition } from "@/lib/dm/damage-logic";
import { ammoKindForWeapon } from "@/lib/srd/ammunition";
import { holdsFeature, isNamed } from "@/lib/srd/feature-names";

// The condition a maneuver's rider save decides, when it has one.
export const MANEUVER_RIDERS: Array<{ maneuver: string; condition: string; save: "str" | "wis" }> = [
  { maneuver: "Trip Attack", condition: "prone", save: "str" },
  { maneuver: "Menacing Attack", condition: "frightened", save: "wis" },
  { maneuver: "Disarming Attack", condition: "disarmed", save: "str" },
  { maneuver: "Goading Attack", condition: "goaded", save: "wis" },
];

const NO_MANEUVER = new Set(["none", "no", "n/a", "null", "no maneuver"].map(textKey));

// A rider named in another rider's field. Arc run F146 (and F: "a rider
// named Reckless Attack went to maneuver, refused, retried"): the barbarian's
// Reckless Attack was sent as `maneuver: "Reckless Attack"` and answered "No
// maneuver called Reckless Attack is known. They have no maneuver picks",
// which names no field to send it in. What was meant is plain, so it is
// taken: a rider that has a flag of its own sets that flag, whichever of
// `maneuver` or `feature` named it, and one the server applies by itself
// (Sneak Attack, Rage's damage) asks for nothing.
const FLAG_RIDERS: ReadonlyArray<{ names: readonly string[]; flag: "reckless" | "stunningStrike" | "powerAttack" | "nonlethal" }> = [
  { names: ["reckless attack", "reckless"], flag: "reckless" },
  { names: ["stunning strike"], flag: "stunningStrike" },
  { names: ["great weapon master", "sharpshooter", "power attack"], flag: "powerAttack" },
  { names: ["nonlethal", "non lethal", "knock out", "knockout"], flag: "nonlethal" },
];
const SERVER_RIDERS = new Set(["sneak attack", "rage", "divine strike", "extra attack", "brutal critical", "savage attacks", "improved critical"]);

type RiderFields = { maneuver?: string; feature?: string; reckless?: boolean; stunningStrike?: boolean; powerAttack?: boolean; nonlethal?: boolean };

export function ridersInTheirFields<T extends RiderFields>(args: T): T {
  let out = args;
  for (const field of ["maneuver", "feature"] as const) {
    const named = textKey((out[field] ?? "").replace(/^maneuver:\s*/i, ""));
    if (!named) {
      continue;
    }
    const rider = FLAG_RIDERS.find((entry) => entry.names.includes(named));
    if (rider) {
      out = { ...out, [field]: undefined, [rider.flag]: true };
    } else if (SERVER_RIDERS.has(named)) {
      out = { ...out, [field]: undefined };
    }
  }
  return out;
}

const maneuverPicks = (sheet: Pick<CharacterSheet, "features">) => sheet.features.map((feature) => feature.name).filter((name) => textKey(name).startsWith("maneuver"));

// The options an attack names that the character does not have, left off, and
// what was left off in words (null when nothing was). A paladin's smite sent
// with `maneuver: "Trip Attack"` was refused six times over two turns and the
// blow was never struck (arc run 2026-12-28, #3): the option is extra, the
// attack is what the player declared. A Battle Master's misspelled pick is
// still asked about (pickManeuver), since one of theirs was meant, and so is
// a smite sent here with no slot named to spend.
export function withoutOptionsLacked<T extends { maneuver?: string; openHand?: unknown; hurlThroughHell?: boolean; smite?: unknown }>(sheet: CharacterSheet, args: T): { args: T; left: string | null } {
  const left: string[] = [];
  let out = args;
  const asked = args.maneuver?.trim();
  if (asked && !NO_MANEUVER.has(textKey(asked))) {
    const picks = maneuverPicks(sheet);
    const smites = ["divine smite", "smite"].includes(textKey(asked));
    const theirs = picks.some((name) => isNamed(name, asked));
    if (!theirs && (smites ? args.smite !== undefined : !picks.length || isManeuver(asked))) {
      out = { ...out, maneuver: undefined };
      if (!smites) {
        left.push(`${sheet.name} has no maneuver "${asked}"${picks.length ? ` (theirs: ${picks.join(", ")})` : ""}`);
      }
    }
  }
  if (out.openHand && !hasOpenHandTechnique(sheet)) {
    out = { ...out, openHand: undefined };
    left.push(`${sheet.name} does not have Open Hand Technique`);
  }
  if (out.hurlThroughHell && !holdsFeature(sheet, "Hurl Through Hell")) {
    out = { ...out, hurlThroughHell: undefined };
    left.push(`${sheet.name} does not have Hurl Through Hell`);
  }
  return { args: out, left: left.length ? `${left.join("; ")}: the attack was made without it, so do not narrate it.` : null };
}

const isManeuver = (asked: string) => optionsOfKind("maneuver").some((option) => textKey(option.n) === textKey(asked.replace(/^maneuver:\s*/i, "")));

// A Battle Master maneuver named on the swing: known, with a Superiority Die
// left, on a weapon attack. The pool is only looked at; the die is spent on
// the roll for Precision Attack and on the hit for every other maneuver.
export function pickManeuver(
  sheet: CharacterSheet,
  asked: string | undefined,
  weaponAttack: boolean,
): { refused: ToolError } | { maneuver: ManeuverPick | null } {
  // A small model fills every field it sees: "none" there means no maneuver,
  // not one to look up (gpt-oss-20b sent it on a plain swing).
  if (!asked?.trim() || NO_MANEUVER.has(textKey(asked))) {
    return { maneuver: null };
  }
  if (!weaponAttack) {
    return { refused: { error: "Maneuvers ride weapon attacks, not spells. Ask the player whether to cast it without the maneuver.", retry: true } };
  }
  const picks = maneuverPicks(sheet);
  const known = picks.some((name) => isNamed(name, asked));
  // A paladin's smite has its own field too, and needs the slot it spends.
  if (!known && ["divine smite", "smite"].includes(textKey(asked))) {
    return { refused: { error: `Divine Smite is not a maneuver: send smite with the slot level to spend (smite: 1 for a 1st-level slot). Nothing was rolled.`, retry: true } };
  }
  if (!known) {
    const theirs = picks.length ? ` Their maneuvers: ${picks.join(", ")}.` : " They have no maneuver picks.";
    // A maneuver the rules know that they did not pick rides an attack they
    // can still make; a name nobody knows is the call's to fix, from their
    // picks.
    return {
      refused: isManeuver(asked)
        ? { error: `${sheet.name} knows no maneuver "${asked}".${theirs} They can make the attack without it.`, retry: true }
        : { error: `No maneuver called "${asked}" is known.${theirs} Send the one meant, by the name on the sheet.`, retry: true },
    };
  }
  // A reaction, a bonus action of its own or a check is not part of a swing.
  const elsewhere = offSwingRefusal(asked);
  if (elsewhere) {
    return { refused: elsewhere };
  }
  const pool = resourceLeft(sheet, "Superiority Dice");
  if (pool === null || pool.left < 1) {
    return {
      refused:
        { error: pool === null
          ? `${sheet.name} has no Superiority Dice. They can make the attack without the maneuver.`
          : `${sheet.name} has 0/${pool.max} Superiority Dice left; ${asked.trim()} is not available until they rest. They can make the attack without it.`, retry: true },
    };
  }
  return {
    maneuver: {
      name: asked.trim(),
      die: maneuverDieFor(sheet),
      precision: isNamed(asked, "Precision Attack"),
      rider: MANEUVER_RIDERS.find((entry) => isNamed(asked, entry.maneuver)) ?? null,
      use: maneuverUse(asked),
    },
  };
}


// What a hit spends, decided before the roll and paid after it: the smite
// slot and the Superiority Die of an on-hit maneuver. Carried on a parked
// physical-dice attack too, so the player's own d20 decides the spend.
export type OnHitSpends = {
  characterId: string;
  smite?: { slot: number; dice: number; undeadOrFiend: boolean };
  // `use` and `targetId`: Grappling Strike's die waits for the grapple, and
  // Maneuvering Attack's hit opens an ally's move (maneuver-rules.ts).
  maneuver?: { name: string; die: string; use?: ManeuverUse; targetId?: string };
  // Stunning Strike: 1 ki on the hit, then the target's CON save at this DC.
  stun?: { dc: number };
  // The damage before any on-hit dice, and what a critical adds to it.
  baseDamage: string;
  critExtraDice: number;
};

// Pays for what the hit carries and returns the dice it bought. A spend the
// sheet can no longer afford (the slot went elsewhere while the roll was
// parked) buys nothing and says so.
export function spendOnHit(
  campaign: Campaign,
  turnId: string,
  spends: OnHitSpends,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): { suffix: string; notes: string[]; stunPaid: boolean; maneuverPaid: boolean } {
  let suffix = "";
  const notes: string[] = [];
  let stunPaid = false;
  let maneuverPaid = false;
  if (spends.stun) {
    const spent = applyDmMutation(
      campaign,
      turnId,
      "use_resource",
      JSON.stringify({ characterId: spends.characterId, resource: "Ki", reason: "Stunning Strike" }),
      sheets,
      sheetsById,
    ).result;
    if ("error" in spent) {
      notes.push("Stunning Strike: no ki point left, so the hit lands without it");
    } else {
      stunPaid = true;
    }
  }
  if (spends.maneuver?.use === "grapple") {
    // The die rides the grapple's Athletics check, which is the bonus
    // action that may follow this hit (take_action grapple, bonus).
    markAttacker(campaign, spends.characterId, `${GRAPPLING_STRIKE} (1${spends.maneuver.die})`, spends.maneuver.targetId);
    notes.push(
      `${spends.maneuver.name}: they may now try to grapple the target as a bonus action (take_action grapple with bonus true); the Superiority Die is spent on that Athletics check and added to it`,
    );
  } else if (spends.maneuver) {
    // The shared door names the maneuver (src/lib/dm/maneuver-die.ts).
    if (spendManeuverDie(campaign, turnId, { id: spends.characterId }, spends.maneuver.name)) {
      notes.push(`${spends.maneuver.name}: no Superiority Die left, so the hit lands without it`);
    } else {
      maneuverPaid = true;
      suffix += `+1${spends.maneuver.die}`;
      if (spends.maneuver.use === "ally_move") {
        markAttacker(campaign, spends.characterId, MANEUVERED, spends.maneuver.targetId);
        notes.push(
          `${spends.maneuver.name}: an ally who can see or hear them may use its reaction to move up to half its speed without drawing an opportunity attack from the target (use_reaction for that ally, feature "Maneuvering Attack", with x and y)`,
        );
      }
    }
  }
  if (spends.smite) {
    const spent = applyDmMutation(
      campaign,
      turnId,
      "use_spell_slot",
      JSON.stringify({
        characterId: spends.characterId,
        level: spends.smite.slot,
        reason: "Divine Smite",
      }),
      sheets,
      sheetsById,
    ).result;
    if ("error" in spent) {
      notes.push(`Divine Smite: no level ${spends.smite.slot} slot left, so the hit lands without it`);
    } else {
      suffix += `+${spends.smite.dice}d8`;
    }
  }
  return { suffix, notes, stunPaid, maneuverPaid };
}

// A mark a maneuver's hit leaves on the attacker for the rest of this turn
// (turnBegun: the turn it ends with is the one under way), naming the
// creature it was against.
function markAttacker(campaign: Campaign, characterId: string, condition: string, targetId: string | undefined) {
  const sheet = getSheetById(characterId);
  if (!sheet) {
    return;
  }
  const held = sheet.conditions.filter((entry) => entry.toLowerCase().split(" (")[0] !== condition.split(" (")[0]);
  const updated = patchSheet(sheet.id, {
    conditions: [...held, condition],
    conditionMeta: { ...sheet.conditionMeta, [condition]: untilTurnEnd(characterId, { turnBegun: true, ...(targetId ? { source: targetId } : {}) }) },
  });
  if (updated) {
    publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
  }
}

// An Arcane Archer's arrow missed: Curving Shot may reroll it at another
// creature with the bonus action, this turn (authored-economy.ts).
export function openCurvingShot(campaignId: string, sheet: CharacterSheet, enemyId: string, base: string | undefined): string | null {
  const holds = sheet.features.some((feature) => textKey(feature.name) === "curving shot");
  // A bow is a weapon that fires arrows (src/lib/srd/ammunition.ts).
  if (!holds || ammoKindForWeapon(base) !== "arrows") {
    return null;
  }
  const encounter = getActiveEncounter(campaignId);
  const budget = encounter?.turnBudget;
  if (!encounter || !budget || budget.ownerId !== sheet.id || budget.bonusUsed) {
    return null;
  }
  storeBudget(encounter, { ...budget, oncePerTurn: [...budget.oncePerTurn.filter((key) => !key.startsWith(CURVING_SHOT)), `${CURVING_SHOT}${enemyId}`] });
  return "Curving Shot: the bonus action may reroll this arrow at a different creature within 60 feet of this one (pc_attack feature \"Curving Shot\" at it)";
}

// Temporary hit points a hit gives the attacker (Hungry Jaws): they do not
// stack, so the better of the two stays.
export function gainTempHp(campaign: Campaign, sheetId: string, amount: number, feature: string): string {
  const sheet = getSheetById(sheetId);
  if (!sheet) {
    return "";
  }
  if (amount <= (sheet.tempHp ?? 0)) {
    return `${feature}: ${sheet.name} keeps their ${sheet.tempHp} temporary hit points, more than the ${amount} the bite gives.`;
  }
  const updated = patchSheet(sheet.id, { tempHp: amount });
  if (updated) {
    publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
  }
  return `${feature}: ${sheet.name} gains ${amount} temporary hit points.`;
}

// Stunning Strike's save, once the ki is paid: CON against the monk's ki DC,
// and a failure stuns the creature until the end of the monk's next turn
// (untilTurnEndOf, src/lib/dm/turn-end.ts).
export function stunningStrikeSave(
  campaign: Campaign,
  encounterId: string,
  enemyId: string,
  monkId: string,
  dc: number,
): string {
  const fresh = getFoe(enemyId);
  if (!fresh || fresh.encounterId !== encounterId || fresh.status !== "alive") {
    return "Stunning Strike: the target is already down.";
  }
  const barred = riderBarred(fresh, "stunned", null);
  if (barred) {
    return `Stunning Strike: ${barred} The ki is spent.`;
  }
  // A stun is what a legendary creature keeps its resistances for.
  const save = rollEnemySave(campaign.id, fresh, "con", dc, { resist: true, against: "stunned" });
  if (save.success) {
    return `Stunning Strike: ${fresh.displayName} holds (CON save ${save.total ?? "failed outright"} vs DC ${dc}${save.legendaryResistance ? ", Legendary Resistance" : ""}); no stun.`;
  }
  // A creature this monk stunned on an earlier turn is stunned again "until
  // the end of your next turn": the same source's instance is replaced, so
  // the stun runs on, and another source's keeps its own end.
  const stunned = addConditionInstance(fresh.conditions, fresh.conditionMeta, "stunned", untilTurnEnd(monkId, { source: monkId }));
  patchEnemyConditions(fresh.id, stunned.conditions, stunned.meta);
  // Stunned is out of action: its concentration and grapples end.
  settleEnemyIncapacitation(fresh.id, isIncapacitated(fresh.conditions));
  publishEncounter(campaign.id);
  return `Stunning Strike: ${fresh.displayName} fails the CON save (${save.autoFailed ? "automatic" : save.total} vs DC ${dc}) and is stunned until the end of the monk's next turn.`;
}

// Clears the attacker's conditions a hit uses up (the smites: "the next
// time you hit"). A miss leaves them for the next swing.
export function clearHitSpent(campaign: Campaign, sheetId: string, names: string[]) {
  if (!names.length) {
    return;
  }
  const fresh = getSheetById(sheetId);
  if (!fresh) {
    return;
  }
  const cleared = removeConditions(fresh.conditions, fresh.conditionMeta, names);
  const updated = patchSheet(sheetId, { conditions: cleared.conditions, conditionMeta: cleared.meta });
  if (updated) {
    publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
  }
}

// Why a rider's condition cannot land on this creature, or null when it can:
// it is immune to the condition, or too large for the maneuver.
export function riderBarred(
  enemy: EncounterEnemy,
  condition: string,
  maxSize: string | null,
): string | null {
  if (immuneToCondition(enemy, condition)) {
    return `${enemy.displayName} is immune to being ${condition}.`;
  }
  if (maxSize && sizeRank(enemy.stats.size) > sizeRank(maxSize)) {
    return `${enemy.displayName} is ${enemy.stats.size}, too large to be knocked ${condition} this way (${maxSize} or smaller).`;
  }
  return null;
}

// Writes a rider's condition to the enemy row, when nothing bars it.
export function applyRiderCondition(
  campaign: Campaign,
  enemy: EncounterEnemy,
  condition: string,
  options: { rounds?: number; maxSize?: string; meta?: ConditionMeta } = {},
): { applied: true } | { applied: false; reason: string } {
  const barred = riderBarred(enemy, condition, options.maxSize ?? null);
  if (barred) {
    return { applied: false, reason: barred };
  }
  if (!enemy.conditions.includes(condition)) {
    patchEnemyConditions(enemy.id, [...enemy.conditions, condition], {
      ...enemy.conditionMeta,
      ...(options.meta ? { [condition]: options.meta } : options.rounds ? { [condition]: { rounds: options.rounds } } : {}),
    });
    publishEncounter(campaign.id);
  }
  return { applied: true };
}
