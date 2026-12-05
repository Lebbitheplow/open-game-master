import { maxHpCannotFall } from "@/lib/dm/ar-ws-inured-logic";
import { MUMMY_ROT } from "@/lib/dm/mummy-rot-logic";
import { startMummyRot } from "@/lib/dm/mummy-rot";
import { infectHitDisease } from "@/lib/dm/hit-disease";
import { tieToTurn } from "@/lib/dm/turn-tie";
import type { Campaign } from "@/lib/db/campaigns";
import { saveDamageTaken } from "@/lib/srd/trait-rules";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getEnemy, patchEnemyHp, type EncounterEnemy } from "@/lib/db/encounters";
import { enemyHpCap } from "@/lib/dm/monster-abilities";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { recordRoll } from "@/lib/dm/roll-record";
import { abilityUsed, actionParts, actionUsed, besideParts, dieParts, dieSaid, foeTarget, riderNote, saveSaid, sheetTarget } from "@/lib/roll-parts";
import { publishPersisted } from "@/lib/events";
import { isValidExpression, rollExpression, type RollResult } from "@/lib/dice";
import { sizeRank } from "@/lib/bestiary/enemy-numbers";
import { sheetCreatureType } from "@/lib/dm/summon-rules";
import type { EnemyAttack, TypedDice } from "@/lib/bestiary/statblock";
import { conditionWeaponSize } from "@/lib/srd/condition-effect-queries";
import { asleepOnFailure, riderSpares } from "@/lib/bestiary/attack-text";
import { durationArgsFor, effectiveMaxHp, instancesOf, maxHpRiders, packInstances, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import { handleSetCondition } from "@/lib/dm/set-condition";
import { swallowCreature } from "@/lib/dm/swallow";
import { swallowRuleOf } from "@/lib/dm/swallow-logic";
import { damageParts } from "@/lib/dm/damage-parts";
import { rollCharacterSave } from "@/lib/dm/forced-save";
import { applyDmMutation } from "@/lib/dm/mutations";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { saveAgainst } from "@/lib/dm/roll-about";
import type { ScoreDrain } from "@/lib/bestiary/score-drain-text";
import { drainConditionName, drainOf } from "@/lib/srd/ability-drain-logic";
import { effectiveAbilities } from "@/lib/srd/magic-items";
import { wordedDmRoll } from "@/lib/dm/roll-card";
import { withHold } from "@/lib/dm/creature-hold";
import { asPartOfAHit } from "@/lib/dm/acting-party";

// What an enemy's hit does once it lands (SRD 5.1): each damage type in the
// blow meets the target's resistances on its own ("piercing plus fire"
// halves only the fire for a tiefling), and the rider the attack prints
// (a Strength save or be knocked prone, poison halved on a save, a grapple
// with its escape DC) is resolved by the engine, not left to the model.

type Sheets = { sheets: CharacterSheet[]; sheetsById: Map<string, CharacterSheet> };

// The typed riders of an attack stored before riders were: a block parsed
// or written as "2d10+2d6+8", "piercing/fire" rolls its own dice first and
// each later type's dice after, in order, so the later types are read back
// off the later dice terms. None when the terms and types do not line up.
export function legacyRiders(attack: Pick<EnemyAttack, "damage" | "type">): TypedDice[] {
  const types = attack.type.split("/").map((type) => type.trim().toLowerCase()).filter(Boolean);
  if (types.length < 2) {
    return [];
  }
  const dice = attack.damage
    .replace(/\s+/g, "")
    .split(/(?=[+-])/)
    .map((term) => term.replace(/^\+/, ""))
    .filter((term) => /^\d+d\d+$/i.test(term));
  if (dice.length !== types.length) {
    return [];
  }
  return types.slice(1).map((type, index) => ({ dice: dice[index + 1], type }));
}

// A creature's weapon attack as Enlarge/Reduce leaves it (condition-effect-
// queries.ts conditionWeaponSize): the die appended to its damage, as the
// traits' dice are, and the least the hit deals. A spell attack is no
// weapon's and stays as printed.
export function sizedAttack(attack: EnemyAttack, conditions: string[]): { attack: EnemyAttack; floor: number } {
  const size = attack.spellAttack ? { term: "", floor: 0 } : conditionWeaponSize(conditions);
  return { attack: size.term ? { ...attack, damage: `${attack.damage}${size.term}` } : attack, floor: size.floor };
}

// The blow's damage by type, as rolled. The attack rolled one expression;
// the typed riders are read back out of it, and each part goes on to meet
// the target's defenses on its own in the damage path (pc-damage.ts parts):
// the ward first, then resistance, immunity and vulnerability per type, so
// a monk immune to poison takes only the bite's piercing.
export function blowByType(
  attack: EnemyAttack,
  outcome: RollResult,
  crit: boolean,
): { amount: number; type: string | undefined; parts: Array<{ amount: number; type: string }> | null } {
  const mainType = attack.type.split("/")[0] || undefined;
  const rolled = Math.max(0, outcome.total);
  const riders = attack.riders?.length ? attack.riders : legacyRiders(attack);
  if (!riders.length || !mainType) {
    // One type, read as its first word: "piercing/fire" never lands whole
    // as whichever type a resistance line happens to name.
    return { amount: rolled, type: mainType ?? attack.type, parts: null };
  }
  const parts = damageParts(outcome, mainType, riders, { crit });
  if (parts.length < 2) {
    return { amount: rolled, type: mainType, parts: null };
  }
  return { amount: parts.reduce((sum, part) => sum + part.amount, 0), type: undefined, parts: parts.map((part) => ({ amount: part.amount, type: part.type })) };
}

// The typed parts scaled to a blow that something shrank (Ray of
// Enfeeblement halves it): each part its share, the rounding on the first.
export function scaledParts(parts: Array<{ amount: number; type: string }>, total: number) {
  const raw = parts.reduce((sum, part) => sum + part.amount, 0);
  if (raw <= 0 || total >= raw) {
    return parts;
  }
  const scaled = parts.map((part) => ({ ...part, amount: Math.floor((part.amount * total) / raw) }));
  scaled[0] = { ...scaled[0], amount: scaled[0].amount + total - scaled.reduce((sum, part) => sum + part.amount, 0) };
  return scaled;
}

const SMALL_RACES = ["halfling", "gnome", "goblin", "kobold"];

// A character's size for a rider's size limit: the small races are Small,
// everyone else Medium (ODM keeps no size on the sheet).
function characterSize(sheet: CharacterSheet): string {
  return SMALL_RACES.some((race) => sheet.race.toLowerCase().includes(race)) ? "small" : "medium";
}

// The rider a hit carries, resolved: the target's full save (conditions,
// auras, Brave against fear, a dwarf against poison), the rider's damage
// halved or not, and the condition set with the enemy as its source, so it
// ends when the enemy does. Returns what to report, or null when the hit
// carries none.
export function resolveOnHit(
  campaign: Campaign,
  turn: DmTurn,
  enemy: EncounterEnemy,
  attack: EnemyAttack,
  targetId: string,
  // What the hit itself dealt, all of it and its necrotic part, for a
  // drain of the maximum (Life Drain, a vampire's bite).
  { sheets, sheetsById, dealt }: Sheets & { dealt?: { total: number; necrotic: number } },
): Record<string, unknown> | null {
  const rider = attack.onHit;
  const target = getSheetById(targetId);
  if (!rider || !target || target.currentHp <= 0 || target.deathSaves?.dead) {
    return null;
  }
  if (rider.maxSize && sizeRank(characterSize(target)) > sizeRank(rider.maxSize)) {
    return { rider: `${target.name} is too large for ${attack.name}'s rider.` };
  }
  // "If the target is a creature other than an elf or undead" (a ghoul's
  // claws): an elf is not asked the save and is not paralyzed.
  const spared = riderSpares(rider, [target.race ?? "", sheetCreatureType(target)]);
  if (spared) {
    return { rider: `${attack.name}'s rider passes over ${target.name} (${spared}): its text spares that kind of creature.` };
  }
  const out: Record<string, unknown> = {};
  let saved = false;
  let saveTotal: number | null = null;
  if (rider.save && rider.dc) {
    const save = rollCharacterSave(
      campaign,
      turn,
      target,
      rider.save,
      rider.dc,
      saveSaid("vs", actionUsed(attack), { of: foeTarget(enemy), named: true }),
      saveAgainst({ condition: rider.condition, damageType: rider.damageType }),
      // The attacker forced it (Supernatural Defense against its prey,
      // Vigilant Rebuke after a success).
      enemy,
      undefined,
      undefined,
      // Cover between the attacker and the target counts on a DEX rider.
      { origin: { ref: enemy.id } },
    );
    saved = save.success;
    saveTotal = save.total;
    out.riderSave = save.total === null ? "failed automatically" : `${save.total} vs DC ${rider.dc}`;
    out.riderSaved = saved;
  }
  if (rider.damage && isValidExpression(rider.damage)) {
    const outcome = rollExpression(rider.damage);
    recordRoll({
      campaignId: campaign.id,
      characterId: target.id,
      requestedBy: "dm",
      kind: "damage",
      parts: actionParts(attack, sheetTarget(target), riderNote(rider.damageType)),
      result: outcome,
      attacker: { kind: "enemy", id: enemy.id, name: enemy.displayName },
      turn,
      // Thrown here, on the server's dice.
      landing: null,
    });
    const taken = saveDamageTaken({ total: outcome.total, saved, halfOnSave: Boolean(rider.halfOnSave), ability: rider.save ?? "", sheet: target });
    const dealt = rider.save && rider.dc ? taken.damage : outcome.total;
    if (taken.evasion && rider.save && rider.dc) {
      out.evasion = taken.evasion;
    }
    if (dealt > 0) {
      // Part of the attack's hit, whose record is its caller's to keep
      // (acting-party.ts asPartOfAHit). On a turn the backstop plays, and on
      // an opportunity attack from the board, no call is counted around the
      // attack, and this was kept as a second hit.
      const applied = asPartOfAHit(() => applyDmMutation(
        campaign,
        turn.id,
        "apply_damage",
        JSON.stringify({
          characterId: target.id,
          amount: dealt,
          type: rider.damageType,
          reason: `${enemy.displayName}'s ${attack.name} (${rider.damageType ?? "rider"})`,
        }),
        sheets,
        sheetsById,
      ).result);
      out.riderDamage = dealt;
      if (typeof applied.hp === "string") {
        out.targetHp = applied.hp;
      }
    } else {
      out.riderDamage = 0;
    }
  }
  const asleep = Boolean(rider.save && rider.dc) && asleepOnFailure(rider, saveTotal);
  // A disease's poisoning is the disease's to lay (below), under its name.
  const conditions = rider.condition && !saved && !rider.disease ? [rider.condition, ...(rider.alsoCondition ? [rider.alsoCondition] : []), ...(asleep ? ["unconscious"] : [])] : [];
  const standing = getSheetById(target.id);
  for (const condition of conditions) {
    if (!standing || (standing.currentHp <= 0 && condition === "prone")) {
      continue;
    }
    // A poison's sleep (a drow's bolt, a couatl's bite) lasts as the poison
    // does and ends on damage only when the block says so: laid with its own
    // word, so set_condition's rule that a sleeper wakes when hurt does not
    // wake a couatl's, which only a shake ends.
    const sleep = condition === "unconscious" && (asleep || rider.alsoCondition === "unconscious");
    const applied = sleep
      ? handleSetCondition(
          campaign,
          turn.id,
          getSheetById(target.id) ?? target,
          { condition, sourceEnemyId: enemy.id, ...(rider.rounds && !rider.untilLongRest ? durationArgsFor(rider.rounds) : {}) },
          `${enemy.displayName}'s ${attack.name}`,
          { spellEffect: { source: enemy.id, ...(rider.untilLongRest ? { untilLongRest: true } : {}), ...(rider.wakesOnDamage ? { endsOnDamage: true } : {}) } },
        )
      : // The rider's own words for how long it lasts: a count (an hour of
        // poison is 600 rounds), a repeat save, or a long rest
        // (src/lib/dm/monster-abilities.ts parseSaveEffect).
        rider.untilLongRest
      ? handleSetCondition(campaign, turn.id, getSheetById(target.id) ?? target, { condition, sourceEnemyId: enemy.id }, `${enemy.displayName}'s ${attack.name}`, {
          spellEffect: { source: enemy.id, untilLongRest: true },
        })
      : applyDmMutation(
          campaign,
          turn.id,
          "set_condition",
          JSON.stringify({
            characterId: target.id,
            condition,
            sourceEnemyId: enemy.id,
            ...(rider.rounds ? durationArgsFor(rider.rounds) : {}),
            ...(rider.repeatSave && rider.save && rider.dc ? { saveAbility: rider.save, saveDc: rider.dc } : {}),
            reason: `${enemy.displayName}'s ${attack.name}`,
          }),
          sheets,
          sheetsById,
        ).result;
    if (!("error" in applied)) {
      out.riderCondition = [...((out.riderCondition as string[] | undefined) ?? []), condition];
      // Mummy rot's days count from this hour (mummy-rot.ts).
      if (condition === MUMMY_ROT) {
        startMummyRot(campaign.id, target.id);
      }
      // "Until the end of the otyugh's next turn": tied to that turn (turn-tie.ts).
      if (rider.until && !rider.untilLongRest) {
        tieToTurn(
          campaign,
          { kind: "sheet", id: target.id },
          condition,
          enemy.id,
          { edge: rider.until.edge, turnOf: rider.until.whose === "source" ? enemy.id : target.id },
          `${condition} lasts until the ${rider.until.edge} of ${rider.until.whose === "source" ? `${enemy.displayName}'s` : "their"} next turn`,
        );
      }
    }
  }
  // A disease with a save every 24 hours (an otyugh's bite): poisoned until
  // cured, its days on the clock (hit-disease.ts).
  if (rider.disease && !saved && standing && !standing.deathSaves?.dead) {
    const infected = infectHitDisease(campaign, turn.id, getSheetById(target.id) ?? target, { creature: enemy.displayName, ability: rider.save ?? "con", dc: rider.dc ?? 10, dice: rider.disease.dice });
    out.disease = infected.line;
    if (infected.conditions.length) {
      out.riderCondition = [...((out.riderCondition as string[] | undefined) ?? []), ...infected.conditions];
    }
  }
  // What holds the restrained target and how it breaks (a giant spider's
  // webbing): kept on the instance the hit laid (creature-hold.ts).
  if (rider.hold && ((out.riderCondition as string[] | undefined) ?? []).includes("restrained")) {
    const held = getSheetById(target.id);
    const key = Object.keys(held?.conditionMeta ?? {}).find((name) => name.toLowerCase() === "restrained");
    if (held && key) {
      const updated = patchSheet(held.id, { conditionMeta: withHold(held.conditionMeta as ConditionMetaMap, key, enemy.id, rider.hold) });
      if (updated) {
        publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
      }
      out.escape = `${rider.hold.check.ability.toUpperCase()} check DC ${rider.hold.check.dc} as an action (take_action escape)${rider.hold.ac ? `, or destroy the ${rider.hold.name} (damage_object name "${rider.hold.name}", AC ${rider.hold.ac}, ${rider.hold.hp} HP)` : ""}`;
    }
  }
  if (rider.escapeDc && ((out.riderCondition as string[] | undefined) ?? []).includes("grappled")) {
    out.escapeDc = rider.escapeDc;
    // The printed escape DC is what the escape is rolled against
    // (grapple.ts characterEscape), so it is kept on the condition.
    const held = getSheetById(target.id);
    const key = Object.keys(held?.conditionMeta ?? {}).find((name) => name.toLowerCase() === "grappled") ?? "grappled";
    if (held) {
      const meta = { ...(held.conditionMeta as ConditionMetaMap) };
      // On this grappler's own instance: a second crab's DC was written over
      // the first crab's grip, which then named the second crab and was gone.
      const grips = instancesOf(meta[key]);
      const mine = grips.findIndex((entry) => entry.source === enemy.id);
      const at = mine >= 0 ? mine : grips.findIndex((entry) => !entry.source);
      meta[key] = packInstances(at >= 0 ? grips.map((entry, index) => (index === at ? { ...entry, source: enemy.id, escapeDc: rider.escapeDc } : entry)) : [...grips, { source: enemy.id, escapeDc: rider.escapeDc }]) ?? { source: enemy.id, escapeDc: rider.escapeDc };
      const updated = patchSheet(held.id, { conditionMeta: meta });
      if (updated) {
        publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
      }
    }
  }
  // Life Drain: the maximum falls by what the hit dealt until a long rest,
  // and a creature brought to a maximum of 0 dies (condition-logic.ts
  // maxHpRiders keeps the drain on the sheet).
  if (rider.drainMaxHp && !saved) {
    const amount = rider.drainMaxHp === "necrotic" ? (dealt?.necrotic ?? 0) : (dealt?.total ?? 0);
    const drained = amount > 0 ? drainMaxHp(campaign, target.id, enemy.id, amount) : null;
    if (drained) {
      out.maxHpDrained = drained;
      if (rider.drainHeals) {
        const now = getEnemy(enemy.id);
        if (now && now.status === "alive") {
          const healed = Math.min(enemyHpCap(now), now.currentHp + amount);
          patchEnemyHp(now.id, healed, "alive");
          out.drainHealed = `${enemy.displayName} regains ${healed - now.currentHp} hit points.`;
        }
      }
    }
  }
  // A drained score (a shadow's Strength Drain): src/lib/srd/ability-drain-logic.ts.
  if (rider.scoreDrain && !saved) {
    const drained = drainScore(campaign, turn, enemy, attack.name, target.id, rider.scoreDrain);
    if (drained) {
      out.scoreDrained = drained;
    }
  }
  // Swallowed whole: blinded, restrained and swallowed, held by the
  // creature, and from here on its acid, the cover, the regurgitation and its
  // corpse are the engine's (src/lib/dm/swallow.ts), read from the block.
  if (rider.swallow && !saved && (!rider.maxSize || sizeRank(characterSize(target)) <= sizeRank(rider.maxSize))) {
    const swallowed = swallowCreature(campaign, turn.id, enemy, { kind: "sheet", id: target.id }, swallowRuleOf(enemy.stats, attack.name));
    if ("swallowed" in swallowed) {
      out.riderCondition = [...((out.riderCondition as string[] | undefined) ?? []), "blinded", "restrained"];
      out.swallowed = swallowed.swallowed;
    } else {
      out.notSwallowed = swallowed.notSwallowed;
    }
  }
  if (rider.manual?.length) {
    out.manual = `The server does not model this part of ${attack.name}; resolve it by hand: ${rider.manual.join(" ")}`;
  }
  return Object.keys(out).length ? out : null;
}

// Lowers one of a character's ability scores by the drain's dice, all of a
// score's drains folded into one condition; the rest it names ends it, and a
// score brought to 0 kills when the block says so.
function drainScore(campaign: Campaign, turn: DmTurn, enemy: EncounterEnemy, attackName: string, targetId: string, drain: ScoreDrain): string | null {
  const sheet = getSheetById(targetId);
  if (!sheet || sheet.deathSaves?.dead || !isValidExpression(drain.dice)) {
    return null;
  }
  const rolled = Math.max(0, wordedDmRoll(campaign.id, turn, "custom", besideParts(dieParts(dieSaid("drained_from", { from: actionUsed({ name: attackName }), of: foeTarget(enemy) }), null, [sheetTarget(sheet)]), abilityUsed(drain.ability)), drain.dice).total);
  const meta = { ...(sheet.conditionMeta as ConditionMetaMap) };
  const before = drainOf(sheet.conditions, drain.ability);
  const kept = before ? sheet.conditions.filter((name) => name !== before.name) : sheet.conditions;
  // A long rest's drain beside a short rest's: the whole waits for the long rest.
  const shortOnly = drain.until === "short" && (!before || meta[before.name]?.untilRestEnds === true);
  if (before) {
    delete meta[before.name];
  }
  const name = drainConditionName(drain.ability, Math.min(30, (before?.total ?? 0) + rolled));
  const updated = patchSheet(sheet.id, {
    conditions: [...kept, name],
    conditionMeta: { ...meta, [name]: { source: enemy.id, ...(shortOnly ? { untilRestEnds: true } : { untilLongRest: true }) } },
  });
  if (!updated) {
    return null;
  }
  const score = effectiveAbilities(updated.abilities, updated.equipment ?? [], updated)[drain.ability];
  if (drain.diesAtZero && score <= 0) {
    const dead = patchSheet(updated.id, { currentHp: 0, deathSaves: { successes: 0, failures: 3, stable: false, dead: true } });
    publishPersisted(campaign.id, "sheet_updated", { sheet: dead ?? updated });
    return `${updated.name}'s ${drain.ability.toUpperCase()} is drained by ${rolled} to 0: they die.`;
  }
  publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
  return `${updated.name}'s ${drain.ability.toUpperCase()} is reduced by ${rolled} (now ${score}) until they finish a ${shortOnly ? "short or long" : "long"} rest.`;
}

// Lowers a character's hit point maximum by `amount` until a long rest, all
// drains folded into one line; a maximum brought to 0 kills.
function drainMaxHp(campaign: Campaign, targetId: string, sourceId: string, amount: number): string | null {
  const sheet = getSheetById(targetId);
  if (!sheet || sheet.deathSaves?.dead) {
    return null;
  }
  // Inured to Undeath (ar-ws-inured-logic.ts): nothing is taken.
  const fixed = maxHpCannotFall(sheet);
  if (fixed) {
    return `${sheet.name}'s hit point maximum cannot be reduced (${fixed}): it stays at ${effectiveMaxHp(sheet)}.`;
  }
  const meta = { ...(sheet.conditionMeta as ConditionMetaMap) };
  const before = maxHpRiders(sheet.conditions, meta).drain;
  // No more than the maximum there is to take: the record stays exact, so a
  // long rest gives back what was taken and not a point more.
  const had = Math.max(0, effectiveMaxHp(sheet));
  const taken = Math.min(amount, had);
  const kept = sheet.conditions.filter((name) => !/^max hp reduced \(-\d+\)$/i.test(name.trim()));
  for (const name of sheet.conditions.filter((entry) => !kept.includes(entry))) {
    delete meta[name];
  }
  const name = `max hp reduced (-${before + taken})`;
  const updated = patchSheet(sheet.id, { conditions: [...kept, name], conditionMeta: { ...meta, [name]: { source: sourceId, untilLongRest: true } } });
  if (!updated) {
    return null;
  }
  // "The target dies if this effect reduces its hit point maximum to 0":
  // all of it taken, whatever the halved maximum's floor shows after.
  if (taken >= had) {
    const dead = patchSheet(updated.id, { currentHp: 0, deathSaves: { successes: 0, failures: 3, stable: false, dead: true } });
    publishPersisted(campaign.id, "sheet_updated", { sheet: dead ?? updated });
    return `${updated.name}'s hit point maximum falls to 0: they die.`;
  }
  publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
  return `${updated.name}'s hit point maximum is reduced by ${taken} (now ${effectiveMaxHp(updated)}) until they finish a long rest.`;
}
