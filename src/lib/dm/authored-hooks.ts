// The moments of a fight the authored subclass features act on
// (src/lib/srd/authored-effects.ts), for the combat engines to call:
//
//   an enemy's attack on a character (authoredIncomingAttack): Among the
//     Dead's disadvantage, Fungal Body's no critical, the marks of Ancestral
//     Protectors, Unwavering Mark and the thunder gauntlets (the marked
//     creature attacks anyone else at disadvantage), Totemic Attunement's
//     bear; and after it lands (authoredAfterHit), Raging Storm's desert
//     and Emissary of Redemption's damage back;
//   a character's attack (authoredAttackSituation): Assassinate, Avenging
//     Angel, Versatile Trickster, Mortal Bulwark, the wolf totem; and its hit
//     (authoredOnHit): the marks, Order's Wrath's curse, Emissary of
//     Redemption set aside, Touch of Death and Keeper of Souls on a kill;
//   a turn's start and end (authoredTurnStart, authoredTurnEnd): Elder
//     Champion, Aura of Conquest, Dread Lord, Protective Spirit;
//   a rest (authoredRestTempHp): Celestial Resilience;
//   damage landing on a character (authoredAuraResistances): Aura of
//     Warding, Shielding Storm.
//
// Damage to a creature lands through spell-aura.ts hurtEnemy (resistance,
// hit points, concentration, death, the token), so this module never imports
// enemy-damage.ts, which reaches it.

import { featureParts, foeTarget } from "@/lib/roll-parts";
import { regainHitPoints } from "@/lib/dm/regain";
import { packHunting } from "@/lib/dm/genre-cc-a-vermin";
import { defenderDodging } from "@/lib/dm/defender-dodge";
import { darkVeil } from "@/lib/dm/ar-ws-lunar-empowerment";
import { enemyNotActed } from "@/lib/dm/genre-a-strikes";
import { darkFantasyAttackEdge } from "@/lib/dm/genre-a-dark-fantasy-edges";
import { darkFantasyOnHit } from "@/lib/dm/genre-a-dark-fantasy-hits";
import { horrorAfterEnemyHit, horrorAttackSituation } from "@/lib/dm/genre-a-horror-hits";
import { endHorrorMarks } from "@/lib/dm/genre-a-horror-marks";
import { fightMarked, markFight } from "@/lib/dm/turn-marks";
import { textKey, words } from "@/lib/language/text-logic";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { UNWAVERING_STRIKE } from "@/lib/dm/feature-bonus-attacks";
import { untilTurnEnd } from "@/lib/dm/turn-end";
import { FLAMES_OF_PHLEGETHOS } from "@/lib/srd/feat-combat";
import type { Campaign } from "@/lib/db/campaigns";
import { getBattleMapForEncounter, listStandings } from "@/lib/db/battle-maps";
import { tilesApart } from "@/lib/dm/board-reach";

import {
  getActiveEncounter,
  getEnemy,
  listEnemies,
  patchEnemyConditions,
  turnKey,
  type Encounter,
  type EncounterEnemy,
} from "@/lib/db/encounters";
import { getSheetById, listSheets, patchSheet } from "@/lib/db/sheets";
import type { Advantage } from "@/lib/dice";
import { publishPersisted } from "@/lib/events";
import { computeSheetDerived } from "@/lib/srd";
import { formulaMods } from "@/lib/srd/proficiency";
import { activeAuthored, resolveFormula } from "@/lib/srd/authored-effects";
import { hitSavesOnHit } from "@/lib/dm/hit-save";
import { effectiveMaxHp, isIncapacitated, removeConditions, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import { hurtEnemy } from "@/lib/dm/spell-aura";
import { waitLine, wouldDrop } from "@/lib/dm/spell-retort";
import type { WaitingAnswer } from "@/lib/dm/retort-logic";
import { withinFeet } from "@/lib/dm/authored-saves";
import { besideDownedAlly } from "@/lib/dm/genre-a-cyberpunk-defenses";
import { genreBOnKill } from "@/lib/dm/genre-b-kills";
import { packOnHit, packTactics } from "@/lib/dm/genre-b-post-apocalyptic-pack";
import { spendRetaliateMark } from "@/lib/dm/genre-b-steampunk-ends";
import { vowedFoe } from "@/lib/srd/vow-of-enmity";
import { edgeQuarry, ENTROPIC_EDGE, entropicQuarry, HAWK_EDGE } from "@/lib/dm/reaction-kinds";
import { naturalWeaponOnHit } from "@/lib/dm/authored-attacks";
import { weaponNamed } from "@/lib/srd/weapons";
import { authoredNaturalWeapon } from "@/lib/srd/authored-effects-more";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { castersWordedDamage, sheetAttacker, wordedCard } from "@/lib/dm/roll-card";
import { noteCurseHeal } from "@/lib/dm/master-of-hexes";

function fielded(campaignId: string): CharacterSheet[] {
  return listSheets(campaignId)
    .map((stale) => getSheetById(stale.id) ?? stale)
    .filter((sheet) => !sheet.deathSaves?.dead && sheet.currentHp > 0);
}

// The modifiers and the character's proficiency bonus a feature's formula
// reads (srd/proficiency.ts formulaMods).
function modsOf(sheet: CharacterSheet): Record<string, number> {
  return formulaMods(computeSheetDerived(sheet));
}

function metaOf(enemy: EncounterEnemy, condition: string) {
  return (enemy.conditionMeta as ConditionMetaMap)[condition];
}

function publishSheet(campaign: Campaign, sheetId: string) {
  const updated = patchSheet(sheetId, {});
  if (updated) {
    publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
  }
}

function setTempHp(campaign: Campaign, sheet: CharacterSheet, amount: number): boolean {
  if (amount <= sheet.tempHp) {
    return false;
  }
  patchSheet(sheet.id, { tempHp: amount });
  publishSheet(campaign, sheet.id);
  return true;
}

// Through the one door every healing feature takes (regain.ts): Grim
// Harvest, a death's heal and the Hexblade's Curse wrote currentHp straight,
// so a mummy-rotted or Chill-Touched hero regained hit points the rules
// deny, and the ceiling skipped exhaustion 4 and Pale Tincture.
function heal(campaign: Campaign, sheet: CharacterSheet, amount: number): number {
  return regainHitPoints(campaign, null, sheet, Math.max(0, amount), "a feature's healing");
}

// ---- an enemy attacks a character ----

// The marks a character's hit leaves on a creature, which make it attack
// anyone but the marker at disadvantage.
const GUARD_MARKS = ["ancestral protectors", "unwavering mark", "thunder gauntlets"];

// Emissary of Redemption is set aside, until the paladin's long rest, against
// a creature they attacked or harmed: that creature carries this mark, its
// source the paladin.
export const SPURNED_REDEMPTION = "spurned by redemption";

// The features a creature's attack on this character goes through: the
// paladin attacked it, so Emissary of Redemption holds nothing against it.
export function featuresSetAside(attacker: EncounterEnemy, target: CharacterSheet): string[] {
  const mark = attacker.conditions.find((entry) => textKey(entry) === SPURNED_REDEMPTION);
  return mark && metaOf(attacker, mark)?.source === target.id ? ["Emissary of Redemption"] : [];
}

// An undead that must first save against Among the Dead: the creature has
// not already withstood this warlock's in the last 24 hours.
export const WARD_WITHSTOOD = "withstood among the dead";

export function authoredIncomingAttack(input: {
  campaignId: string;
  encounterId: string;
  attacker: EncounterEnemy;
  target: CharacterSheet;
}): {
  sources: Advantage[];
  notes: string[];
  noCrit: string | null;
  halve: string | null;
  // Features that do not hold against this attacker (featuresSetAside).
  spurned: string[];
  // A save the attacker makes before it may attack the target at all.
  ward: { feature: string; save: string; dc: number } | null;
} {
  const { attacker, target } = input;
  const sources: Advantage[] = [];
  const notes: string[] = [];
  let halve: string | null = null;
  let ward: { feature: string; save: string; dc: number } | null = null;
  const type = textKey(attacker.stats.type ?? "");
  for (const { effect, held } of activeAuthored(target, "ward_vs")) {
    const withstood = attacker.conditions.find((entry) => textKey(entry) === WARD_WITHSTOOD);
    if (effect.types.some((kind) => type.includes(kind)) && !(withstood && metaOf(attacker, withstood)?.source === target.id)) {
      const derived = computeSheetDerived(target);
      const dc = derived.spellSaveDc ?? 8 + derived.proficiencyBonus + Math.max(derived.abilityMods.int, derived.abilityMods.wis, derived.abilityMods.cha);
      ward = { feature: held.feature, save: effect.save, dc };
    }
  }
  for (const { effect, held } of activeAuthored(target, "attacked_disadv")) {
    if (effect.besideDowned) {
      const fallen = besideDownedAlly(input.campaignId, input.encounterId, target);
      if (fallen) {
        sources.push("disadvantage");
        notes.push(`${held.feature}: ${target.name} stands over ${fallen.name}, so the attack is at disadvantage`);
      }
    } else if (!effect.rangeFt && effect.from.some((kind) => type.includes(kind))) {
      sources.push("disadvantage");
      notes.push(`${held.feature}: a ${type} attacks ${target.name} at disadvantage`);
    }
  }
  // Lunar Empowerment's New Moon: entirely in darkness (ar-ws-lunar-empowerment.ts).
  const veil = darkVeil(input.campaignId, input.encounterId, target);
  if (veil) {
    sources.push("disadvantage");
    notes.push(veil);
  }
  for (const name of GUARD_MARKS) {
    const condition = attacker.conditions.find((entry) => textKey(entry) === name);
    const meta = condition ? metaOf(attacker, condition) : undefined;
    // A mark that binds only near its marker (Unwavering Mark: "while it is
    // within 5 feet of you") lets go of a creature that has stepped away.
    const reach = (meta as { withinFeet?: number } | undefined)?.withinFeet;
    const bound = !reach || !meta?.source || withinFeet(input.encounterId, meta.source, attacker.id, reach);
    if (condition && meta?.source && meta.source !== target.id && bound) {
      sources.push("disadvantage");
      notes.push(`${condition}: it attacks anyone but its marker at disadvantage`);
      if ((meta as { halve?: boolean }).halve) {
        halve = condition;
      }
    }
  }
  // The steel defender takes the Dodge action unless commanded (defender-dodge.ts).
  const dodging = defenderDodging(target);
  if (dodging) {
    sources.push("disadvantage");
    notes.push(dodging);
  }
  // Perfected Armor (Infiltrator): the glowing creature "has disadvantage on
  // attack rolls against you", the armorer whose launcher lit it.
  const lit = attacker.conditions.find((entry) => textKey(entry) === "lit by perfected armor");
  if (lit && metaOf(attacker, lit)?.source === target.id) {
    sources.push("disadvantage");
    notes.push(`${lit}: it attacks ${target.name} at disadvantage`);
  }
  // An area the holder stands in (Dawnlight's light): the creature's every
  // attack within it, on the holder or anyone else.
  for (const holder of fielded(input.campaignId)) {
    for (const { effect, held } of activeAuthored(holder, "attacked_disadv")) {
      if (effect.rangeFt && effect.from.some((kind) => type.includes(kind)) && withinFeet(input.encounterId, holder.id, attacker.id, effect.rangeFt)) {
        sources.push("disadvantage");
        notes.push(`${held.feature}: a ${type} within ${effect.rangeFt} feet of ${holder.name} attacks at disadvantage`);
      }
    }
  }
  // Totemic Attunement (Bear): a creature within 5 feet of the raging
  // barbarian attacks anyone else at disadvantage.
  for (const guardian of fielded(input.campaignId)) {
    if (guardian.id === target.id) {
      continue;
    }
    for (const { effect, held } of activeAuthored(guardian, "guard_aura")) {
      if (withinFeet(input.encounterId, guardian.id, attacker.id, effect.rangeFt)) {
        sources.push("disadvantage");
        notes.push(`${held.feature}: within ${effect.rangeFt} feet of ${guardian.name}, it attacks anyone else at disadvantage`);
      }
    }
  }
  const crit = activeAuthored(target, "crit_immune")[0];
  const spurned = featuresSetAside(attacker, target);
  if (spurned.length) {
    notes.push(`${spurned.join(", ")}: set aside against ${attacker.displayName}, whom ${target.name} attacked`);
  }
  return { sources, notes, noCrit: crit ? crit.held.feature : null, halve, spurned, ward };
}

// After an enemy's attack has dealt `dealt` to the character: the damage the
// character's features send back.
export function authoredAfterHit(
  campaign: Campaign,
  // `taken`: what the character took of it past their defenses. `waiting`:
  // a reaction could still turn every hit of the attack into a miss
  // (retort-wait.ts), so a retaliation that would slay its maker is held
  // there instead of dealt; it lands once the hit stands.
  input: { encounter: Encounter; attacker: EncounterEnemy; target: CharacterSheet; dealt: number; taken?: number; ranged?: boolean; attackName?: string; waiting?: WaitingAnswer[] },
): string[] {
  const lines: string[] = [];
  if (input.dealt <= 0) {
    return lines;
  }
  const target = getSheetById(input.target.id) ?? input.target;
  // No Witnesses Left's record of who downed an ally (genre-a-horror-hits.ts).
  horrorAfterEnemyHit(campaign, input.attacker, target);
  // Unwavering Mark: a marked creature that damages anyone else opens its
  // marker's bonus attack against it on their next turn
  // (src/lib/dm/feature-bonus-attacks.ts).
  const mark = input.attacker.conditions.find((entry) => textKey(entry) === "unwavering mark");
  const marker = mark ? metaOf(input.attacker, mark)?.source : undefined;
  if (marker && marker !== target.id) {
    const cavalier = getSheetById(marker);
    if (cavalier && !cavalier.deathSaves?.dead) {
      const held = cavalier.conditions.filter((entry) => textKey(entry) !== UNWAVERING_STRIKE);
      const updated = patchSheet(cavalier.id, {
        conditions: [...held, UNWAVERING_STRIKE],
        conditionMeta: { ...cavalier.conditionMeta, [UNWAVERING_STRIKE]: untilTurnEnd(cavalier.id, { source: input.attacker.id }) },
      });
      if (updated) {
        publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
      }
      lines.push(`Unwavering Mark: ${input.attacker.displayName} struck someone other than ${cavalier.name}, who may make a bonus-action melee attack against it on their next turn, with advantage and +half their fighter level damage (a pc_attack entry with feature "Unwavering Mark").`);
    }
  }
  const spurned = featuresSetAside(input.attacker, target);
  for (const { effect, held } of activeAuthored(target, "retaliate")) {
    const live = getEnemy(input.attacker.id);
    if (!live || live.status !== "alive") {
      break;
    }
    if (spurned.includes(held.feature) || (effect.melee && input.ranged)) {
      continue;
    }
    // Only a hit with an attack of this kind, by the stat block's attack name
    // (Toxic Blood: "a creature that hits you with a bite").
    if (effect.attacks && !effect.attacks.some((kind) => words(textKey(input.attackName ?? "")).includes(kind))) {
      continue;
    }
    const amount =
      effect.formula === "half_dealt"
        ? Math.floor((input.taken ?? input.dealt) / 2)
        : Number(wordedCard(campaign, null, target.id, "damage", featureParts(held.feature, foeTarget(live)), resolveFormula(effect.formula, held.level, modsOf(target)), sheetAttacker(target)).total);
    if (amount > 0) {
      lines.push(retaliate(campaign, input, target, live, amount, effect.type, held.feature));
    }
    if (effect.spends) {
      spendRetaliateMark(campaign, target.id, effect.spends);
    }
  }
  // Flames of Phlegethos: a creature that hits the wreathed tiefling with a
  // melee attack takes 1d4 fire (affinity-cast.ts markFlamesCast lays them).
  const live = getEnemy(input.attacker.id);
  if (!input.ranged && live?.status === "alive" && target.conditions.some((entry) => textKey(entry) === FLAMES_OF_PHLEGETHOS)) {
    const burn = Number(wordedCard(campaign, null, target.id, "damage", featureParts("Flames of Phlegethos", foeTarget(live)), "1d4", sheetAttacker(target)).total);
    if (burn > 0) {
      lines.push(retaliate(campaign, input, target, live, burn, "fire", "Flames of Phlegethos"));
    }
  }
  return lines;
}

// A retaliation dealt, or held when it would slay its maker while a
// reaction could still turn the hit (`input.waiting`, retort-wait.ts): held,
// a Shield or Cutting Words that turned the hit could not bring back the
// creature it slew. Dealt as hurtEnemy deals it, magical and a spell's.
function retaliate(campaign: Campaign, input: { encounter: Encounter; waiting?: WaitingAnswer[] }, target: CharacterSheet, live: EncounterEnemy, amount: number, type: string, feature: string): string {
  if (input.waiting && wouldDrop(campaign.id, live, amount, type, true)) {
    input.waiting.push({ by: feature, enemyId: live.id, holderId: target.id, amount, type, spell: true });
    return waitLine(target.name, feature, live.displayName, amount, type);
  }
  return hurtEnemy(campaign, input.encounter, live, amount, type, feature);
}

// ---- a character attacks ----

export function authoredAttackSituation(input: {
  campaignId: string;
  encounter: Encounter;
  sheet: CharacterSheet;
  enemy: EncounterEnemy;
  melee: boolean;
}): { sources: Advantage[]; notes: string[]; autoCrit: string | null; spent: string[] } {
  const { encounter, sheet, enemy } = input;
  const sources: Advantage[] = [];
  const notes: string[] = [];
  // Marks this attack uses up, cleared with the attack's other one-shots.
  const spent: string[] = [];
  let autoCrit: string | null = null;
  const type = textKey(enemy.stats.type ?? "");
  // Pack Tactics Training, Apex Pair (src/lib/dm/genre-b-post-apocalyptic-pack.ts).
  const pack = packTactics(input.campaignId, encounter.id, sheet, enemy) ?? packHunting(input.campaignId, encounter.id, sheet, enemy);
  if (pack) {
    sources.push("advantage");
    notes.push(pack);
  }
  for (const { effect, held } of activeAuthored(sheet, "attack_adv")) {
    let applies = false;
    if (effect.vs === "not_acted") {
      applies = enemyNotActed(encounter, enemy.id);
    } else if (effect.vs === "frightened_by_self") {
      const condition = enemy.conditions.find((entry) => textKey(entry) === "frightened");
      applies = Boolean(condition && metaOf(enemy, condition)?.source === sheet.id);
    } else if (effect.vs === "distracted") {
      const condition = enemy.conditions.find((entry) => textKey(entry) === "distracted");
      applies = Boolean(condition && metaOf(enemy, condition)?.source === sheet.id);
    } else if (effect.vs === "types") {
      applies = (effect.types ?? []).some((kind) => type.includes(kind));
    } else if (effect.vs === "beside_illusion") {
      // Invoke Duplicity: "if you and your illusion are both within 5 feet of
      // a creature that can see the illusion". The double has no token: it is
      // placed beside the creature the cleric fights, so the cleric within 5
      // feet of one that is not blinded is the whole test.
      applies = withinFeet(encounter.id, sheet.id, enemy.id, 5) && !enemy.conditions.some((entry) => isConditionNamed(entry, "blinded"));
    }
    if (applies) {
      sources.push("advantage");
      notes.push(`${held.feature}: advantage`);
    }
  }
  if (vowedFoe(sheet) === enemy.id) {
    sources.push("advantage");
    notes.push("Vow of Enmity: advantage");
  }
  // Entropic Ward's miss: this creature's next attack roll from the warlock.
  if (entropicQuarry(sheet) === enemy.id) {
    sources.push("advantage");
    notes.push("Entropic Ward: advantage, spent by this attack");
    spent.push(sheet.conditions.find((entry) => textKey(entry) === ENTROPIC_EDGE)!);
  }
  // The Hawk spirit's reaction: this attack roll, against the creature named.
  if (edgeQuarry(sheet, HAWK_EDGE) === enemy.id) {
    sources.push("advantage");
    notes.push("Spirit Totem (Hawk): advantage, spent by this attack");
    spent.push(sheet.conditions.find((entry) => textKey(entry) === HAWK_EDGE)!);
  }
  // Judgment Shot (src/lib/dm/genre-a-dark-fantasy-edges.ts).
  const edge = darkFantasyAttackEdge(sheet, enemy, input.melee);
  if (edge) {
    autoCrit = edge.feature;
    notes.push(edge.note);
    spent.push(edge.spent);
  }
  // The Stake Remembers (src/lib/dm/genre-a-horror-hits.ts).
  const stake = horrorAttackSituation(sheet, enemy);
  if (stake) {
    autoCrit = stake.autoCrit;
    notes.push(stake.note);
    spent.push(stake.spent);
  }
  for (const { held } of activeAuthored(sheet, "auto_crit")) {
    if (encounter.surprisedIds.includes(enemy.id)) {
      autoCrit = held.feature;
      notes.push(`${held.feature}: a hit on a surprised creature is a critical hit`);
    }
  }
  // Totem Spirit (Wolf): an ally's melee attack on a creature within 5 feet
  // of the raging barbarian has advantage.
  if (input.melee) {
    for (const wolf of fielded(input.campaignId)) {
      if (wolf.id === sheet.id) {
        continue;
      }
      for (const { effect, held } of activeAuthored(wolf, "pack_adv")) {
        if (withinFeet(encounter.id, wolf.id, enemy.id, effect.rangeFt)) {
          sources.push("advantage");
          notes.push(`${held.feature}: ${wolf.name}'s totem gives advantage on melee attacks against it`);
        }
      }
    }
  }
  return { sources, notes, autoCrit, spent };
}

// A character's attack has hit (and may have killed). Returns the lines for
// the tool result.
export function authoredOnHit(
  campaign: Campaign,
  // `melee` unknown (a parked roll): read off the board. `weapon` false for
  // a spell attack, which lays no mark.
  // `spell`: the spell a spell attack killed with (ar-ws-harvest.ts killingSpell).
  input: { encounter: Encounter; sheet: CharacterSheet; enemy: EncounterEnemy; melee?: boolean; weapon?: boolean; weaponName?: string; dead: boolean; spell?: { level: number; school?: string | null } },
): string[] {
  const lines: string[] = [];
  const sheet = getSheetById(input.sheet.id) ?? input.sheet;
  const encounter = getActiveEncounter(campaign.id) ?? input.encounter;
  // Form of the Beast's bite (src/lib/dm/authored-attacks.ts).
  lines.push(...naturalWeaponOnHit(campaign, encounter, sheet, input.weaponName));
  // Rose Thorn Oath (src/lib/dm/genre-a-dark-fantasy-hits.ts).
  lines.push(...darkFantasyOnHit(campaign, encounter, sheet, input));
  // Emissary of Redemption: attacking a creature sets the feature aside
  // against that creature alone, until the paladin's long rest.
  const struck = getEnemy(input.enemy.id);
  if (struck && activeAuthored(sheet, "resist").some(({ held }) => held.feature === "Emissary of Redemption") && !featuresSetAside(struck, sheet).length) {
    const kept = struck.conditions.filter((entry) => textKey(entry) !== SPURNED_REDEMPTION);
    patchEnemyConditions(struck.id, [...kept, SPURNED_REDEMPTION], {
      ...(struck.conditionMeta as ConditionMetaMap),
      [SPURNED_REDEMPTION]: { source: sheet.id, rounds: 14400 },
    } as typeof struck.conditionMeta);
    lines.push(`Emissary of Redemption: ${sheet.name} attacked ${struck.displayName}, so neither its resistance nor its radiance holds against that creature until a long rest.`);
  }
  const enemy = getEnemy(input.enemy.id);
  if (enemy && enemy.status === "alive") {
    // Order's Wrath: another's hit calls down the cleric's curse.
    const cursed = enemy.conditions.find((entry) => textKey(entry) === textKey("Order's Wrath"));
    const curse = cursed ? (metaOf(enemy, cursed) as { source?: string; dice?: string; type?: string } | undefined) : undefined;
    if (cursed && curse?.source && curse.source !== sheet.id) {
      const cleared = enemy.conditions.filter((entry) => entry !== cursed);
      const meta = { ...(enemy.conditionMeta as ConditionMetaMap) };
      delete meta[cursed];
      patchEnemyConditions(enemy.id, cleared, meta);
      const cleric = getSheetById(curse.source);
      const amount = castersWordedDamage(campaign, null, cleric, featureParts("Order's Wrath", foeTarget(enemy)), "Order's Wrath", { dice: curse.dice ?? "2d8", type: curse.type ?? "psychic" }).total;
      const fresh = getEnemy(enemy.id);
      if (fresh) {
        lines.push(hurtEnemy(campaign, encounter, fresh, amount, curse.type ?? "psychic", "Order's Wrath"));
      }
    }
    if (input.weapon !== false) {
      const melee = input.melee ?? withinFeet(encounter.id, sheet.id, enemy.id, 5);
      lines.push(...markEnemy(encounter, sheet, enemy, melee, input.weaponName));
    }
    // Form of Dread's fright on a hit (src/lib/dm/hit-save.ts).
    if (!input.dead) {
      lines.push(...hitSavesOnHit(campaign, encounter, sheet, enemy));
    }
  }
  // A packmaster and their beast: One Blood's wound, the takedown, the monstrous beast's fear.
  lines.push(...packOnHit(campaign, encounter, sheet, input.enemy));
  if (input.dead) {
    lines.push(...authoredOnKill(campaign, encounter, input.enemy, sheet.id, input.melee ?? false, input.spell));
  }
  return lines;
}

// The marks this character's hit lays on the creature it hit, once a turn
// where the feature says so.
function markEnemy(encounter: Encounter, sheet: CharacterSheet, target: EncounterEnemy, melee: boolean, weaponName?: string): string[] {
  const lines: string[] = [];
  for (const { effect, held } of activeAuthored(sheet, "mark")) {
    if (effect.melee && !melee) {
      continue;
    }
    // A mark of one weapon (the thunder gauntlets) is laid by that weapon alone.
    if (effect.weapon && textKey(effect.weapon) !== textKey(weaponName ?? "")) {
      continue;
    }
    // An improvised weapon is a thing no SRD weapon row names (a chair leg).
    if (effect.improvised && (!weaponName || weaponNamed(weaponName) || authoredNaturalWeapon(sheet, weaponName))) {
      continue;
    }
    if (effect.firstRoundOnly && encounter.round > 1) {
      continue;
    }
    const stamp = turnKey(encounter);
    if (effect.oncePerTurn) {
      const already = listEnemies(encounter.id).some((other) =>
        other.conditions.some((entry) => {
          const meta = metaOf(other, entry) as { source?: string; stamp?: string } | undefined;
          return textKey(entry) === textKey(effect.condition) && meta?.source === sheet.id && meta.stamp === stamp;
        }),
      );
      if (already) {
        continue;
      }
    }
    const fresh = getEnemy(target.id);
    if (!fresh || fresh.status !== "alive") {
      break;
    }
    const kept = fresh.conditions.filter((entry) => textKey(entry) !== textKey(effect.condition));
    const meta = {
      ...(fresh.conditionMeta as ConditionMetaMap),
      [effect.condition]: {
        source: sheet.id,
        stamp,
        ...(effect.effect === "save_disadv" || effect.untilNextTurnEnds ? { untilTurnEndOf: sheet.id } : { untilTurnOf: sheet.id }),
        ...(effect.rangeFt ? { withinFeet: effect.rangeFt } : {}),
        ...(effect.halve ? { halve: true } : {}),
        // A mark a rage lays ends with the rage, not only at the next turn
        // (Ancestral Protectors: "or until your rage ends", rage-bound.ts).
        ...(effect.gate?.raging ? { whileRagingOf: sheet.id } : {}),
        ...(effect.dice ? { dice: effect.dice, type: effect.damageType ?? "" } : {}),
      },
    };
    patchEnemyConditions(fresh.id, [...kept, effect.condition], meta as typeof fresh.conditionMeta);
    lines.push(`${held.feature}: ${fresh.displayName} is marked (${effect.condition}).`);
  }
  return lines;
}

// Grim Harvest works once a turn (the turn it last worked, per holder), and
// Keeper of Souls once until the start of the cleric's next turn (the round
// it last worked): marks the fight's row keeps (turn-marks.ts), which a
// restart remembers.
const harvestKey = (holderId: string) => `grim harvest:${holderId}`;
const keeperKey = (holderId: string) => `keeper of souls:${holderId}`;

// A creature dropped to 0: Touch of Death for a monk within 5 feet (the
// killer off the board), Keeper of Souls for a Grave cleric within 60.
export function authoredOnKill(
  campaign: Campaign,
  encounter: Encounter,
  enemy: EncounterEnemy,
  killerId: string | null,
  killerMelee = false,
  // The spell that killed it (Grim Harvest).
  spell?: { level: number; school?: string | null },
): string[] {
  const lines: string[] = [];
  // Grim Harvest: a spell of 1st level or higher heals its caster twice its
  // level (three times for necromancy), once a turn, unless the creature was
  // a construct or undead.
  const killer = killerId ? getSheetById(killerId) : null;
  const creature = textKey(enemy.stats.type ?? "");
  if (killer && spell && spell.level >= 1 && !/construct|undead/.test(creature)) {
    const harvest = activeAuthored(killer, "grim_harvest")[0];
    const stamp = `${encounter.id}:${turnKey(encounter)}`;
    if (harvest && !fightMarked(encounter.id, harvestKey(killer.id), stamp)) {
      const amount = spell.level * (textKey(spell.school ?? "") === "necromancy" ? 3 : 2);
      const given = heal(campaign, killer, amount);
      markFight(encounter.id, harvestKey(killer.id), stamp);
      if (given > 0) {
        lines.push(`${harvest.held.feature}: ${killer.name} regains ${given} hit points from the life the spell took.`);
      }
    }
  }
  const board = getBattleMapForEncounter(encounter.id) !== null;
  // The fallen creature's token is already gone from the board, so its place
  // is read from the one who felled it: within 5 feet is the killer's own
  // melee blow; a wider reach is measured from the killer.
  const near = (holder: CharacterSheet, feet: number) =>
    feet <= 5
      ? holder.id === killerId && killerMelee
      : !board || !killerId || holder.id === killerId || withinFeet(encounter.id, holder.id, killerId, feet);
  const stamp = `${encounter.id}:${encounter.round}`;
  for (const holder of fielded(campaign.id)) {
    for (const { effect, held } of activeAuthored(holder, "kill_temp_hp")) {
      if (!near(holder, 5)) {
        continue;
      }
      const amount = Math.max(1, Number(resolveFormula(effect.formula, held.level, modsOf(holder))) || 1);
      if (setTempHp(campaign, getSheetById(holder.id) ?? holder, amount)) {
        lines.push(`${held.feature}: ${holder.name} gains ${amount} temporary hit points.`);
      }
    }
    for (const { effect, held } of activeAuthored(holder, "death_heal")) {
      if (!near(holder, effect.rangeFt) || fightMarked(encounter.id, keeperKey(holder.id), stamp) || isIncapacitated(holder.conditions)) {
        continue;
      }
      const party = fielded(campaign.id).filter((ally) => !board || withinFeet(encounter.id, holder.id, ally.id, effect.rangeFt));
      const hurt = party.sort((a, b) => a.currentHp / effectiveMaxHp(a) - b.currentHp / effectiveMaxHp(b))[0];
      if (!hurt || hurt.currentHp >= effectiveMaxHp(hurt)) {
        continue;
      }
      const given = heal(campaign, hurt, hitDiceOf(enemy));
      if (given > 0) {
        markFight(encounter.id, keeperKey(holder.id), stamp);
        lines.push(`${held.feature}: ${hurt.name} regains ${given} hit points from the fallen creature's life.`);
      }
    }
  }
  // Hexblade's Curse: the cursed creature died, and the warlock regains
  // warlock level + Charisma modifier hit points (minimum 1); the curse ends.
  for (const holder of fielded(campaign.id)) {
    for (const condition of holder.conditions.filter((entry) => isConditionNamed(entry, "hexblade's curse"))) {
      const meta = (holder.conditionMeta as ConditionMetaMap)[condition];
      if (meta?.quarry !== enemy.id) {
        continue;
      }
      const level = Math.max(1, (holder.classes ?? []).find((entry) => textKey(entry.id) === "warlock")?.level ?? holder.level);
      const given = heal(campaign, holder, Math.max(1, level + modsOf(holder).cha));
      const fresh = getSheetById(holder.id) ?? holder;
      const cleared = removeConditions(fresh.conditions, fresh.conditionMeta as ConditionMetaMap, [condition]);
      patchSheet(holder.id, { conditions: cleared.conditions, conditionMeta: cleared.meta });
      publishSheet(campaign, holder.id);
      // Master of Hexes may move the curse and give these back (master-of-hexes.ts).
      noteCurseHeal(campaign, holder.id, given, enemy.id);
      lines.push(`Hexblade's Curse: ${enemy.displayName} dies cursed, and ${holder.name} regains ${given} hit points.`);
    }
  }
  lines.push(...endHorrorMarks(campaign, fielded(campaign.id), enemy));
  // Message Sent, Skull Takers (src/lib/dm/genre-b-kills.ts).
  lines.push(...genreBOnKill(campaign, encounter, enemy, killerId));
  return lines;
}

// A stat block's Hit Dice, from its hit points: the die its size rolls
// (d4 Tiny to d20 Gargantuan) plus its CON modifier, per die.
export function hitDiceOf(enemy: EncounterEnemy): number {
  const die: Record<string, number> = { tiny: 2.5, small: 3.5, medium: 4.5, large: 5.5, huge: 6.5, gargantuan: 10.5 };
  const size = textKey(enemy.stats.size ?? "medium");
  const con = Math.floor(((enemy.stats.abilities?.con ?? 10) - 10) / 2);
  const each = Math.max(1, (die[size] ?? 4.5) + con);
  return Math.max(1, Math.round(enemy.maxHp / each));
}

// Sneak Attack with no advantage and no ally: against the creature the
// Inquisitive read with Insightful Fighting, or in Rakish Audacity's duel
// (the rogue within 5 feet of the target and nobody else within 5 feet of
// the rogue, on the board). The feature's name, or null.
export function authoredSneakEdge(encounterId: string, sheetId: string, enemyId: string): string | null {
  const sheet = getSheetById(sheetId);
  const enemy = getEnemy(enemyId);
  if (!sheet || !enemy) {
    return null;
  }
  const read = enemy.conditions.find((entry) => textKey(entry) === "insightful fighting");
  if (read && metaOf(enemy, read)?.source === sheetId) {
    return "Insightful Fighting";
  }
  const duel = activeAuthored(sheet, "sneak_duel")[0];
  const map = duel ? getBattleMapForEncounter(encounterId) : null;
  if (!duel || !map) {
    return null;
  }
  const tokens = listStandings(map.id);
  const me = tokens.find((token) => token.refId === sheetId);
  const target = tokens.find((token) => token.refId === enemyId);
  if (!me || !target || tilesApart(me, target) > 1) {
    return null;
  }
  const crowded = tokens.some(
    (token) => token.refId !== sheetId && token.refId !== enemyId && tilesApart(me, token) <= 1,
  );

  return crowded ? null : duel.held.feature;
}
