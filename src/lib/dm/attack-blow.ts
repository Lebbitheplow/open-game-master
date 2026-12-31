// The damage stage of a player's attack, the one both dice paths run: the
// rolled damage lands per type, then everything the blow leaves behind (the
// feats' marks and bonus actions, a maneuver's save, Stunning Strike, poison,
// a kill's rewards). The server's dice reach it straight from the to-hit stage
// (pc-attack-resolve.ts); real dice reach it when the player's damage roll
// lands (pc-attack-parked.ts).

import { getSheetById } from "@/lib/db/sheets";
import { woundOnHit } from "@/lib/dm/sword-wounding";
import { tallyHit } from "@/lib/dm/ammo-tally";
import { goreDrift } from "@/lib/dm/genre-gb-gore-drift";
import { hookDrag } from "@/lib/dm/genre-gb-hook";
import { darkFantasyCritMarks } from "@/lib/dm/genre-cc-a-dark-fantasy";
import { ballistaPush } from "@/lib/dm/cannon-board-dra";
import { runPush } from "@/lib/dm/genre-run-hits";
import { horrorOnHit } from "@/lib/dm/genre-a-horror-hits";
import { genreBSpellLanded } from "@/lib/dm/genre-b-spell-hits";
import { getActiveEncounter, patchEnemyConditions } from "@/lib/db/encounters";
import { landRoll, type StoredRoll } from "@/lib/db/rolls";
import { recordRoll } from "@/lib/dm/roll-record";
import type { RollResult } from "@/lib/dice";
import type { RollVisibility } from "@/lib/battlemap/fx-plan";
import { hurlThroughHell, HURL_THROUGH_HELL, openHandOnHit, poisonOnHit, spendFeatureUse } from "@/lib/dm/attack-onhit";
import type { AttackRecord, DamageAsk } from "@/lib/dm/attack-record";
import { attackStage, attackTurn, emitAttackFx, finishSwing, markAttackTurn, PUSH_OWED, type SwingScene } from "@/lib/dm/attack-swing";
import { spellBombardment } from "@/lib/dm/ar-ws-bombardment";
import { authoredOnHit } from "@/lib/dm/authored-hooks";
import { steampunkHitMarks } from "@/lib/dm/genre-b-steampunk-hits";
import { isSheetFoe } from "@/lib/dm/combat-sides-logic";
import { critOnlyWhileUnconscious } from "@/lib/dm/condition-logic";
import { publishEncounter } from "@/lib/dm/enemy-damage";
import { ordinaryOfCritical } from "@/lib/dm/encounter-logic";
import { deathStrikeDoubles } from "@/lib/dm/death-strike";
import { spellKill } from "@/lib/dm/ar-ws-harvest";
import { fallLines } from "@/lib/dm/foe-falls";
import { reducedToZero } from "@/lib/dm/knockout";
import { rollEnemySave } from "@/lib/dm/forced-save";
import { openLastHit } from "@/lib/dm/last-hit";
import { pushTokenAway } from "@/lib/dm/map-tools";
import { bulwarkBanish } from "@/lib/dm/mortal-bulwark";
import { apexAttack, kineticShove } from "@/lib/dm/genre-a-cyberpunk-hits";
import { landNaturalOnHit } from "@/lib/dm/natural-onhit";
import { partyChargeAfterHit } from "@/lib/dm/party-charge";
import { settleHitExtra } from "@/lib/dm/hit-settle";
import { landBlow } from "@/lib/dm/pc-attack-damage";
import { withActor, withMeleeBlow, withStriker, type Striker } from "@/lib/dm/acting-party";
import { heldFeatureActions } from "@/lib/srd/workshop-actions";
import { finishWeakened } from "@/lib/dm/gear-finish";
import { applyRiderCondition, gainTempHp, riderBarred, stunningStrikeSave } from "@/lib/dm/pc-attack-riders";
import { getFoe } from "@/lib/dm/sheet-foe";
import { markSpellDamage } from "@/lib/dm/spell-damage-mark";
import { healCasterHalf, spellAttackRider } from "@/lib/dm/spell-attack-riders";
import { untilTurnEnd } from "@/lib/dm/turn-end";
import { textKey } from "@/lib/language/text-logic";
import { featureUsed, foeTarget, forcedSaveParts, saveParts, saveSaid, swingUsed } from "@/lib/roll-parts";
import { brawlerUnarmed, CRUSHER_USED, GREAT_WEAPON_MASTER_READY, SLASHER_USED, TAVERN_GRAPPLE_READY } from "@/lib/srd/feat-combat";
import { holdsFeat } from "@/lib/srd/feat-effects";
import { holdsFeature } from "@/lib/srd/feature-names";
import { grantedStrikeMark } from "@/lib/dm/ar-wbf-warlock-strike";
import { conditionDamageFloor } from "@/lib/srd/condition-effect-queries";

// A rolled damage roll landing on the target, and what the blow leaves.
// `toHit` is the d20 the blow followed (null for a roll parked by an older
// build). Returns what the answer carries.
export function landSwingBlow(
  scene: SwingScene,
  record: AttackRecord,
  ask: DamageAsk,
  roll: StoredRoll,
  toHit: RollResult | null,
  visibility: RollVisibility,
  notes: string[],
): Record<string, unknown> {
  // What struck, for a kill's growth: real dice land here in a later request
  // than the attack's, so it is read from the record, not the call.
  // And who struck: the request that brings real dice is no tool call of theirs.
  return withActor({ kind: "sheet", ref: scene.sheet.id }, () =>
    withStriker(strikerOfRecord(scene.sheet, record), () =>
      withMeleeBlow(record.ranged === false || record.melee === true, () => landSwing(scene, record, ask, roll, toHit, visibility, notes)),
    ),
  );
}

// The weapon or item that struck, or null where the record does not say (a
// spell from the character's own magic).
function strikerOfRecord(sheet: SwingScene["sheet"], record: AttackRecord): Striker | null {
  if (record.featureAction) {
    const held = heldFeatureActions(sheet).find((entry) => textKey(entry.action.name) === textKey(record.featureAction ?? ""));
    return held ? { sheetId: sheet.id, item: held.item ? held.source : null } : null;
  }
  if (record.spell) return null;
  if (record.unarmed || record.kind === "natural") return { sheetId: sheet.id, item: null };
  return record.weapon ? { sheetId: sheet.id, item: record.weapon } : null;
}

function landSwing(
  scene: SwingScene,
  record: AttackRecord,
  ask: DamageAsk,
  roll: StoredRoll,
  toHit: RollResult | null,
  visibility: RollVisibility,
  notes: string[],
): Record<string, unknown> {
  const { campaign, sheet } = scene;
  // The target as it now stands: the fight or the creature may be gone while
  // a player's damage roll waited.
  const encounter = getActiveEncounter(campaign.id);
  const enemy = encounter ? getFoe(scene.enemy.id) : null;
  if (!encounter || !enemy || enemy.status !== "alive") {
    finishSwing(scene, record, { hit: !ask.half, damage: 0 });
    return { warning: `${scene.enemy.displayName} is no longer in the fight; the damage was NOT applied. Narrate around it.` };
  }
  // Spell Bombardment: a spell's die at its highest number is rolled again,
  // once a turn (src/lib/dm/ar-ws-bombardment.ts).
  const burst = record.spell ? spellBombardment({ campaign, turn: scene.turn, sheet, outcome: roll.breakdown, spell: record.spell }) : null;
  if (burst) {
    notes.push(burst.note);
  }
  const damageOutcome = burst?.outcome ?? roll.breakdown;
  const profile = { damageType: record.damageType ?? "", ...(record.material ? { material: record.material } : {}) };
  const blowFlags = {
    magical: record.magical === true,
    nonlethal: record.nonlethal,
    ...(record.ignoreResistanceBy ? { ignoreResistance: true, ignoreResistanceBy: record.ignoreResistanceBy } : {}),
    ...(record.adeptOthers?.length ? { adeptOthers: record.adeptOthers } : {}),
    ...(record.mageSlayer ? { concentrationDisadvantage: true } : {}),
    blow: record.blow ?? {},
  };
  // Ray of Enfeeblement: "the target deals only half damage with weapon
  // attacks that use Strength until the spell ends" (SRD 5.1), read as the
  // blow lands, so both dice paths halve it.
  const enfeebled = record.strength === true && (getSheetById(sheet.id) ?? sheet).conditions.includes("enfeebled");
  const land = (dealt: number, typed: DamageAsk["riders"], crit: boolean, critExtraDice: number, doubled = false) => {
    // A spell attack that hurt the creature: Power Surge reads it
    // (spell-damage-mark.ts). Both dice paths land here, so both mark.
    if (record.spell && dealt > 0) {
      markSpellDamage(campaign.id, sheet.id, enemy.id, record.spell);
    }
    return landRoll(roll.id, enemy.id, () =>
      landBlow({ ...blowFlags, campaign, turn: scene.turn, encounter, enemy, sheets: scene.sheets, sheetsById: scene.sheetsById, profile, typedRiders: typed, damageOutcome, dealt, crit, critExtraDice, doubled, halved: enfeebled }),
    );
  };
  // Acid Arrow's miss: half of the spell's dice, under its own type alone.
  if (ask.half) {
    const half = Math.floor(Math.max(0, damageOutcome.total) / 2);
    const applied = half > 0 ? land(half, [], false, 0) : {};
    const mote = finishSwing(scene, record, { hit: false, damage: half });
    return { ...applied, damage: half, ...(mote ? { mote } : {}) };
  }
  const crit = ask.crit;
  const critExtraDice = record.critExtraDice ?? 0;
  // A penalty can bring a hit's damage to 0, never below it; Reduce's die
  // never below 1 ("this can't reduce the damage below 1", SRD 5.1), which a
  // reduced rogue's dagger did.
  const rolled = Math.max(record.spell ? 0 : conditionDamageFloor(sheet.conditions), damageOutcome.total);
  const dealt = enfeebled ? Math.floor(rolled / 2) : rolled;
  if (enfeebled) {
    notes.push("Enfeebled: a Strength weapon attack deals half damage");
  }
  const hitLog = isSheetFoe(enemy) ? openLastHit(campaign.id, enemy.id) : null;
  emitAttackFx(campaign, attackStage(campaign.id, sheet, enemy), {
    hit: true, crit, ranged: record.ranged === true, damage: dealt, damageType: record.damageType ?? "", visibility,
  }, roll.visibility === "public" && toHit ? record : undefined);
  // Death Strike: a surprised creature's failed save doubles the blow.
  const doubled = deathStrikeDoubles({ campaignId: campaign.id, turn: scene.turn, encounter, sheet, enemy, notes });
  let applied = land(dealt, ask.riders, crit, critExtraDice, doubled);
  // What a seat with no card adds once the damage is known (hit-settle.ts):
  // Touch of Death or a Combat Inspiration die, only where the blow left the
  // creature standing and the addition could drop it. It lands as part of
  // this hit, under its own type.
  let added = 0;
  const left = "error" in applied || applied.dead || applied.down || applied.knockedOut || applied.encounterOver ? null : getFoe(enemy.id);
  const extra = left && left.status === "alive" ? settleHitExtra(campaign, sheet.id, record, toHit, { hpLeft: left.currentHp, crit }) : null;
  if (extra && left) {
    notes.push(extra.note);
    const more = landBlow({ ...blowFlags, campaign, turn: scene.turn, encounter: getActiveEncounter(campaign.id) ?? encounter, enemy: left, sheets: scene.sheets, sheetsById: scene.sheetsById, profile: { ...profile, damageType: extra.type }, typedRiders: [], damageOutcome: extra.outcome, dealt: extra.outcome.total, crit: false, critExtraDice: 0 });
    if (!("error" in more)) {
      added = extra.outcome.total;
      applied = { ...applied, ...more, damageApplied: Number(applied.damageApplied ?? 0) + Number(more.damageApplied ?? 0) };
    }
  }
  // A magic arrow that hits is magic no more (ammo-tally.ts).
  if (record.magicAmmo) {
    tallyHit(campaign.id, sheet.id, record.magicAmmo);
  }
  if (hitLog && toHit) {
    // A critical that came only from the character it struck lying unconscious
    // at 0 within 5 ft keeps its ordinary damage from the same dice, for a
    // reaction that later leaves them standing (reaction-refund.ts); a
    // critical's normal figure is for Sentinel at Death's Door (last-hit.ts).
    const critOptions = { multiplyNumeric: campaign.gameSettings.variantRules.criticalDamageMods, extraDice: critExtraDice };
    const ordinary = crit && !ask.stunShot && toHit.crit !== "nat20" && enemy.currentHp <= 0 && critOnlyWhileUnconscious(enemy.conditions)
      ? ordinaryOfCritical(damageOutcome, record.damageExpression, critOptions)
      : null;
    const normal = crit && !ask.stunShot && !ask.critGear ? ordinaryOfCritical(damageOutcome, record.damageExpression, critOptions) : null;
    hitLog.swing(toHit, record.targetAc, {
      hit: true,
      crit,
      raw: dealt,
      advantage: record.advantage ?? "none",
      type: record.damageType,
      ranged: record.ranged === true,
      ...(ordinary ? { ordinary: { raw: Math.max(0, ordinary.total) } } : {}),
      ...(normal ? { normal: { raw: Math.max(0, normal.total), from: dealt } } : {}),
      flags: { ...(record.magical ? { magical: true } : {}), ...(record.material ?? {}), ...(record.blow ?? {}) },
    });
    hitLog.close({ attacker: { kind: "sheet", id: sheet.id, name: sheet.name }, attack: record.weapon, used: swingUsed(record, record.kind === "spell"), type: record.damageType ?? "", ranged: record.ranged === true });
  }
  if ("error" in applied) {
    return applied;
  }
  // Before anything asks whether the blow killed: what a mace destroys is
  // slain by it (gear-finish.ts).
  const finish = record.extras?.finish;
  const finished = finish && !applied.dead && !applied.encounterOver
    ? finishWeakened(campaign, { turn: scene.turn, encounter: getActiveEncounter(campaign.id) ?? encounter, sheet, weapon: record.weapon, used: swingUsed(record), enemyId: enemy.id, finish, natural20: ask.critGear === true, sheets: scene.sheets, sheetsById: scene.sheetsById })
    : null;
  if (finished) {
    notes.push(finished.line);
    applied = { ...applied, ...finished.applied, ...(applied.damageApplied !== undefined ? { damageApplied: applied.damageApplied } : {}) };
  }
  const dead = Boolean(applied.dead);
  // Reduced to 0 hit points, dead or not: what the feats that say so answer.
  const dropped = reducedToZero(enemy, applied);
  const over = Boolean(applied.encounterOver);
  const out: Record<string, unknown> = { ...applied, damage: dealt + added };
  if (!over) {
    notes.push(...bonusActionsOpened(scene, record, crit, dropped, dead));
    const apex = apexAttack(scene, record, dropped);
    if (apex) {
      notes.push(apex);
    }
  }
  // Sanctioned Execution and Champion of the Quiet Court's critical hits
  // (src/lib/dm/genre-cc-a-dark-fantasy.ts): the execution holds on a blow that kills.
  if (!over) {
    notes.push(...darkFantasyCritMarks(scene, record, crit, dead));
  }
  // What the hit leaves on the target: Stunning Sniper's stun, Slasher's
  // hamstring and Crusher's shove once a turn, and their critical hits'
  // marks, each until the start of the attacker's next turn.
  if (!dead && !over) {
    notes.push(...featHitMarks(scene, record, crit, ask.stunShot));
    // And what a granted attack's own row says its hit leaves (Tentacle of the Deeps).
    const gripped = grantedStrikeMark(scene.sheet, scene.enemy, record.weapon);
    if (gripped) {
      notes.push(gripped);
    }
    // Sky Duelist's critical hit (src/lib/dm/genre-b-steampunk-hits.ts).
    notes.push(...steampunkHitMarks(scene, record, crit));
    const repelled = repellingBlast(scene, record);
    if (repelled) {
      notes.push(repelled);
    }
    // The Force Ballista's 5-foot push (cannon-board-dra.ts).
    const shoved = ballistaPush(campaign, enemy.encounterId, sheet.id, enemy, record.weapon);
    if (shoved) {
      notes.push(shoved);
    }
    // Kinetic Buffer's push on a spell attack (genre-a-cyberpunk-hits.ts).
    const kinetic = kineticShove(scene, record);
    if (kinetic) {
      notes.push(kinetic);
    }
    // Ram Speed's shove after a run (genre-run-hits.ts).
    const rammed = runPush(scene, record);
    if (rammed) {
      notes.push(rammed);
    }
    // Chained Hook's drag toward the warrior (genre-gb-hook.ts).
    const dragged = hookDrag(scene, record);
    if (dragged) {
      notes.push(dragged);
    }
    // Gore Drift's extra attack after a Ram Speed hit (genre-gb-gore-drift.ts).
    const drift = goreDrift(scene, record);
    if (drift) {
      notes.push(drift);
    }
    if (ask.maneuver && record.maneuver) {
      out.maneuver = maneuverRiderSave(scene, record.maneuver);
    }
  }
  if (ask.stunDc !== undefined && !over) {
    out.stunningStrike = stunningStrikeSave(campaign, enemy.encounterId, enemy.id, sheet.id, ask.stunDc);
  }
  Object.assign(out, hitExtras(scene, record, dead, over, Number(applied.damageApplied ?? dealt) || 0));
  // Authored subclass features on a hit (authored-hooks.ts), in the fight as
  // the blow found it if it ended there. What a fall sets off came with the
  // damage (foe-falls.ts); a spell's harvest is asked here.
  const live = getActiveEncounter(campaign.id) ?? encounter;
  const authored = live
    ? authoredOnHit(campaign, { encounter: live, sheet, enemy, ...(record.ranged !== undefined ? { melee: !record.ranged } : {}), weapon: record.weaponAttack ?? !record.spell, weaponName: record.weapon, dead })
    : [];
  // Mortal Bulwark: a hit that dealt damage asks an aberration, celestial,
  // elemental, fey or fiend for a Charisma save or banishes it
  // (mortal-bulwark.ts), after the marks above so a banished creature is gone.
  const banished = !dead && !over ? bulwarkBanish(scene, Number(applied.damageApplied ?? dealt) || 0) : null;
  if (banished) {
    authored.push(banished);
  }
  // The horror classes' hits (Called Shot, Piercing the Heart, Ectoplasmic
  // Sample: src/lib/dm/genre-a-horror-hits.ts).
  const horror = over ? [] : horrorOnHit(campaign, { sheet, enemy, crit, dead, weapon: record.weaponAttack ?? !record.spell });
  const harvest = dead && live && record.spell ? spellKill(campaign, live, enemy, sheet.id, { spell: record.spell, slotLevel: record.spellSlot }) : [];
  const answered = [...authored, ...fallLines(applied), ...harvest, ...horror];
  if (answered.length) {
    out.subclassFeatures = answered;
  }
  // The genre casters' riders on a spell attack that struck (genre-b-spell-hits.ts).
  if (record.spell && live && !over) {
    const genre = genreBSpellLanded({ campaign, turn: scene.turn, encounter: live, sheet, enemy, damageType: record.damageType, dealt: Number(applied.damageApplied ?? dealt) || 0, first: true, sheets: scene.sheets, sheetsById: scene.sheetsById });
    if (genre.length) {
      out.genreFeatures = genre;
    }
  }
  // Vampiric Touch: the caster regains half the necrotic damage dealt
  // (spell-attack-riders.ts). The spell's condition landed with the hit.
  const spellRider = spellAttackRider(record.spell);
  if (spellRider?.healHalf && !over) {
    out.spellEffect = healCasterHalf(campaign, sheet.id, Number(applied.damageApplied ?? dealt) || 0, record.weapon);
  }
  const mote = finishSwing(scene, record, { hit: true, damage: dealt });
  if (mote) {
    out.mote = mote;
  }
  return out;
}

// Great Weapon Master: a melee weapon crit, or a creature reduced to 0 hit
// points with one (a knockout and a troll that will rise included, issue
// 1548), opens a bonus-action melee attack this turn (pc-attack-options.ts
// reads the key). Tavern Brawler: a hit
// with an unarmed strike or an improvised weapon opens a bonus-action grapple.
function bonusActionsOpened(scene: SwingScene, record: AttackRecord, crit: boolean, dropped: boolean, dead: boolean): string[] {
  const { campaign, sheet, enemy } = scene;
  const notes: string[] = [];
  const meleeWeapon = record.weaponAttack === true && record.ranged !== true && record.melee === true;
  // A critical opened it already at the to-hit stage (attack-swing.ts hitSwing).
  // Said only while that turn still runs: a damage roll entered later opens
  // nothing on the turn it lands in.
  const openedAtHit = (record as AttackRecord & { gwmOpened?: boolean }).gwmOpened === true && attackTurn(campaign.id, record) !== null;
  if (meleeWeapon && (crit || dropped) && holdsFeat(sheet, "Great Weapon Master") && (openedAtHit || markAttackTurn(campaign.id, record, GREAT_WEAPON_MASTER_READY))) {
    const earned = crit ? "the critical hit" : dead ? "the kill" : record.nonlethal ? "the knockout" : `${enemy.displayName} falling to 0 hit points`;
    notes.push(`Great Weapon Master: ${earned} opens a bonus-action melee attack this turn (an entry with feature "Great Weapon Master")`);
  }
  if ((record.unarmed || record.improvised) && record.ranged !== true && brawlerUnarmed(sheet) && markAttackTurn(campaign.id, record, TAVERN_GRAPPLE_READY)) {
    notes.push("Tavern Brawler: the hit opens a bonus-action grapple this turn (take_action grapple)");
  }
  return notes;
}

// What the hit carries past its damage: temporary hit points, a coat of
// poison, a creature's natural attack rider, Open Hand Technique, Hurl Through
// Hell (attack-onhit.ts, natural-onhit.ts). A kill or the fight's end leaves
// nothing to land the riders on.
function hitExtras(scene: SwingScene, record: AttackRecord, dead: boolean, over: boolean, lost: number): Record<string, unknown> {
  const { campaign, sheet, enemy } = scene;
  const extras = record.extras ?? {};
  const out: Record<string, unknown> = {};
  if (extras.tempHp) {
    out.tempHp = gainTempHp(campaign, sheet.id, extras.tempHp.amount, extras.tempHp.feature);
  }
  if (extras.poison && !over) {
    const line = poisonOnHit(campaign, sheet.id, enemy.id, scene.turn);
    if (line) {
      out.poison = line;
    }
  }
  // A form's or a summoned creature's charge (party-charge.ts): spent on this
  // hit, a kill too; then the save the run forces, its push, and the bonus
  // attack a pounce opens on a creature left prone.
  const charged = () =>
    extras.charge && !over
      ? partyChargeAfterHit(campaign, scene.turn, { attacker: { kind: "sheet", sheetId: sheet.id, name: sheet.name }, ownerId: sheet.id, pusherId: sheet.id, who: sheet.name, enemyId: enemy.id, trait: extras.charge, bonusCall: "pc_attack weapon" })
      : [];
  if (over || dead) {
    const spent = charged();
    return spent.length ? { ...out, charge: spent } : out;
  }
  const wound = extras.wounds ? woundOnHit(campaign, enemy.id, sheet.id, lost) : null;
  if (wound) {
    out.wound = wound;
  }
  if (extras.creature) {
    const lines = landNaturalOnHit(campaign, {
      turn: scene.turn,
      attacker: { kind: "sheet", sheetId: sheet.id, name: sheet.name },
      holderId: sheet.id,
      attack: record.weapon,
      used: swingUsed(record, record.kind === "spell"),
      enemyId: enemy.id,
      onHit: extras.creature,
    });
    if (lines.length) {
      out.onHit = lines;
    }
  }
  const charge = charged();
  if (charge.length) {
    out.charge = charge;
  }
  if (extras.openHand?.waits) {
    markAttackTurn(campaign.id, record, `${PUSH_OWED}${enemy.id}`);
  } else if (extras.openHand) {
    out.openHand = openHandOnHit(campaign, sheet.id, enemy.id, extras.openHand.choice, extras.openHand.dc);
  }
  if (extras.hurl && spendFeatureUse(campaign, sheet.id, HURL_THROUGH_HELL, "Hurl Through Hell")) {
    out.hurlThroughHell = hurlThroughHell(campaign, sheet.id, enemy.id);
  }
  return out;
}

// A maneuver's rider save (Trip -> prone, Menacing -> frightened) against the
// creature's real stat block, rolled as every other save is (forced-save.ts).
function maneuverRiderSave(scene: SwingScene, rider: NonNullable<AttackRecord["maneuver"]>): string {
  const { campaign, turn, sheet } = scene;
  const fresh = getFoe(scene.enemy.id);
  if (!fresh || fresh.status !== "alive") {
    return `${rider.name}: the target is already down.`;
  }
  const barred = riderBarred(fresh, rider.condition, rider.condition === "prone" ? "Large" : null);
  if (barred) {
    return `${rider.name}: ${barred} The extra damage still lands.`;
  }
  const save = rollEnemySave(campaign.id, fresh, rider.save, rider.dc, { against: rider.condition, origin: { ref: sheet.id } });
  if (save.result) {
    recordRoll({
      campaignId: campaign.id,
      characterId: null,
      requestedBy: "dm",
      kind: "saving_throw",
      parts: forcedSaveParts(saveParts(rider.save), saveSaid("vs", featureUsed(rider.name)), foeTarget(fresh)),
      dc: rider.dc,
      result: save.result,
      turn,
      // Thrown by rollEnemySave, on the server's dice.
      landing: null,
    });
  }
  const shown = save.total ?? "an automatic failure";
  if (save.success) {
    return `${rider.name}: ${fresh.displayName} holds (${shown} vs DC ${rider.dc}); no ${rider.condition}.`;
  }
  applyRiderCondition(campaign, fresh, rider.condition, {
    // Prone lasts until the creature stands. Menacing Attack's fright and
    // Goading Attack's goad last until the end of the attacker's next turn
    // (SRD 5.1, turn-end.ts); a disarm is a moment.
    ...(rider.condition === "prone"
      ? {}
      : rider.condition === "frightened" || rider.condition === "goaded"
        ? { meta: untilTurnEnd(sheet.id, { source: sheet.id }) }
        : { rounds: 1 }),
  });
  return `${rider.name}: ${fresh.displayName} fails the ${rider.save.toUpperCase()} save (${shown} vs DC ${rider.dc}) and is ${rider.condition}.`;
}

// SRD 5.1, Repelling Blast (a warlock invocation): "When you hit a creature
// with eldritch blast, you can push the creature up to 10 feet away from you
// in a straight line." On a battle map each hit pushes it two squares, as far
// as the ground behind it lets it go.
function repellingBlast(scene: SwingScene, record: AttackRecord): string | null {
  const { campaign, sheet, enemy } = scene;
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter || record.kind !== "spell" || textKey(record.weapon) !== textKey("Eldritch Blast") || !holdsFeature(sheet, "Invocation: Repelling Blast")) {
    return null;
  }
  let feet = 0;
  let stopped = "";
  for (let step = 0; step < 2; step += 1) {
    const pushed = pushTokenAway(campaign, encounter.id, sheet.id, enemy.id);
    if (!pushed.moved) {
      stopped = pushed.reason;
      break;
    }
    feet += 5;
  }
  return feet
    ? `Repelling Blast: ${enemy.displayName} is pushed ${feet} feet away${stopped ? ` (${stopped})` : ""}`
    : `Repelling Blast: ${enemy.displayName} could not be pushed (${stopped})`;
}

// The conditions a feat's hit leaves on an enemy (feat-combat.ts): Stunning
// Sniper's stun; Slasher's hamstring (speed -10) once a turn and its critical
// hit's shaken (disadvantage on attacks); Crusher's 5-foot shove once a turn
// and its critical hit's exposed (attacks against it at advantage). Each lasts
// until the start of the attacker's next turn.
function featHitMarks(scene: SwingScene, record: AttackRecord, crit: boolean, stunShot: boolean): string[] {
  const { campaign, sheet, enemy } = scene;
  const notes: string[] = [];
  const leave = (name: string): boolean => {
    const fresh = getFoe(enemy.id);
    if (!fresh || fresh.status !== "alive" || fresh.conditions.includes(name)) {
      return false;
    }
    patchEnemyConditions(fresh.id, [...fresh.conditions, name], { ...fresh.conditionMeta, [name]: { source: sheet.id, untilTurnOf: sheet.id } });
    return true;
  };
  if (stunShot && leave("stunned")) {
    notes.push(`Stunning Sniper: ${enemy.displayName} is stunned until the start of ${sheet.name}'s next turn`);
  }
  const typeFeat = record.typeFeat;
  if (typeFeat === "Slasher") {
    if (attackTurn(campaign.id, record) && !hasTurnMark(campaign.id, record, SLASHER_USED) && leave("hamstrung")) {
      markAttackTurn(campaign.id, record, SLASHER_USED);
      notes.push(`Slasher: ${enemy.displayName}'s speed is reduced by 10 feet until the start of ${sheet.name}'s next turn`);
    }
    if (crit && leave("shaken")) {
      notes.push(`Slasher: the critical hit puts ${enemy.displayName}'s attack rolls at disadvantage until the start of ${sheet.name}'s next turn`);
    }
  } else if (typeFeat === "Crusher") {
    const encounter = getActiveEncounter(campaign.id);
    if (encounter && markAttackTurn(campaign.id, record, CRUSHER_USED)) {
      const pushed = pushTokenAway(campaign, encounter.id, sheet.id, enemy.id);
      notes.push(
        pushed.moved
          ? `Crusher: ${enemy.displayName} is moved 5 feet to (${pushed.at.x},${pushed.at.y})`
          : `Crusher: ${enemy.displayName} could not be moved 5 feet (${pushed.reason})`,
      );
    }
    if (crit && leave("exposed")) {
      notes.push(`Crusher: the critical hit leaves ${enemy.displayName} exposed; attacks against it have advantage until the start of ${sheet.name}'s next turn`);
    }
  }
  if (notes.length) {
    // The conditions above were seen by the enemy's copy; the encounter's own
    // list is published by the patch.
    publishEncounter(campaign.id);
  }
  return notes;
}

function hasTurnMark(campaignId: string, record: AttackRecord, key: string): boolean {
  return attackTurn(campaignId, record)?.budget.oncePerTurn.includes(key) ?? true;
}
