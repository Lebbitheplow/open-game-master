// Which attack a pc_attack call is, and its numbers: a weapon from the pack,
// an attack-roll spell, a beast form's natural attack, or an attack a
// condition grants. Split from pc-attack.ts, which resolves the attack this
// module describes. Nothing is spent here and nothing is rolled: every
// return is either a refusal or a profile.

import { castTypeNow, openCastMarked } from "@/lib/dm/cast-bonus";
import { partyTrait } from "@/lib/dm/party-traits-logic";
import { heldActionNamed } from "@/lib/srd/workshop-actions";
import { actionStrike } from "@/lib/srd/feature-actions";
import { heldActionNumbers } from "@/lib/srd";
import { hookReachTiles } from "@/lib/dm/genre-gb-hook";
import { activeAuthored } from "@/lib/srd/authored-effects";
import { namedAmmo } from "@/lib/srd/ammunition";
import { genreStrike } from "@/lib/srd/genre-b-combat";
import { sheetSpellAuthors } from "@/lib/dm/spell-authors";
import { brawlerUnarmed } from "@/lib/srd/feat-combat";
import { getMounts } from "@/lib/db/mounts";
import { isValidExpression } from "@/lib/dice";
import { acBreakdownFor, computeSheetDerived, spellAbilityFor, spellAttackFor, type SheetDerived, castsSpells } from "@/lib/srd";
import { spellDamageFor, spellEngineName, spellFactsFor, spellMechanicsFor, spellSchoolFor, storedSpellAttack } from "@/lib/content";
import { splitDamageExpression } from "@/lib/dm/aoe-parts";
import type { DiceTarget } from "@/lib/srd/target-dice-logic";
import { spellDamageRiders, withoutBonus } from "@/lib/srd/spell-damage-riders";
import { isMeleeSpellAttack } from "@/lib/dm/spell-attack-riders";
import type { ConditionMetaMap } from "@/lib/dm/condition-logic";
import { lastCastSlot } from "@/lib/dm/spell-effects";
import { castRedirect } from "@/lib/dm/cast-tools";
import {
  improvisedUse,
  resolveAttackWeapon,
  spellAttackProfile,
  weaponAttackProfile,
  type AttackProfile,
} from "@/lib/dm/attack-logic";
import { handsRuling, otherHandArmed, thrownAtRange } from "@/lib/dm/attack-rules";
import { martialArtsApplies } from "@/lib/dm/pc-attack-options";
import { kenseiStance } from "@/lib/srd/mt-mr-kensei";
import { unarmedForm } from "@/lib/srd/mt-mr-unarmed";
import { swingBasis } from "@/lib/dm/attack-features";
import { combatRiders, type CombatRiders } from "@/lib/srd/feature-effects";
import { grantedAttackConditions, grantedAttackDice, grantedAttackFor } from "@/lib/srd/granted-attacks";
import { authoredNaturalWeapon, authoredReachBonus, naturalWeaponGated } from "@/lib/srd/authored-effects-more";
import { longLimbedFeet } from "@/lib/srd/mt-species-traits";
import { authoredInfusion } from "@/lib/srd/authored-mt-fb";
import { beastFormRefusal } from "@/lib/dm/mt-fb-beast";
import { racialNaturalWeapon } from "@/lib/srd/racial-weapons";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { allSpellNames } from "@/lib/srd/spell-lists";
import { matchWeapon, SPECIAL_WEAPONS } from "@/lib/srd/weapons";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { GrantedAttack } from "@/lib/srd/condition-effect-types";
import { summonAttackProfile } from "@/lib/dm/summon-rules";
import { drainedNaturalAttack } from "@/lib/srd/creature-drain-logic";
import { naturalAttackProfile, pickNaturalAttack } from "@/lib/dm/natural-attack";
import { findBeastForm } from "@/lib/srd/beast-forms";
import type { CreatureAttack } from "@/lib/srd/creature-attacks";
import { noneNamed, type ToolError } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { weaponMaterial } from "@/lib/dm/damage-logic";
import { grantedCastOf, hasName, namesOf } from "@/lib/dm/cast-rules";
import { paidByItem, runningItemSpell } from "@/lib/srd/item-cast-credit";
import { scrollNumbers } from "@/lib/dm/consumables";
import { itemCastOpen } from "@/lib/dm/item-casts";
import { magicItemRiders } from "@/lib/srd/magic-items";
import { weaponSpellSwing } from "@/lib/dm/pc-attack-weapon-spell";

export type AttackKind = "weapon" | "spell" | "natural" | "granted";

export type BuiltAttack = {
  profile: AttackProfile;
  derived: SheetDerived;
  // Everything the character's features add to an attack: fighting styles,
  // Martial Arts, Sneak Attack, crit range, Brutal Critical, Divine Smite.
  riders: CombatRiders;
  // Set when the server derived the spell's dice itself, for the notes.
  scalingNote: string | null;
  // An attack a condition grants that rides a bonus action.
  grantedBonusAction: boolean;
  // One that is the whole action, not a swing of the Attack action (Flame
  // Blade).
  grantedWholeAction: boolean;
  // The granted attack that may ride its activation's bonus action, by name,
  // and what that activation spends.
  grantedWithActivation: string | null;
  grantedActivation: "action" | "bonus";
  kind: AttackKind;
  // The two SRD weapons with a rule of their own.
  special: "net" | "lance" | null;
  // A granted strike from something the spell made (Spiritual Weapon's
  // weapon): its reach is measured from that, not the holder (issue 659).
  conjured: NonNullable<GrantedAttack["from"]> | null;
  // The spell a granted attack comes from, when one does: a Globe of
  // Invulnerability or an Antimagic Field turns it as it turns the spell.
  grantedSpell: string | null;
  // A spell cast through this weapon swing (Booming Blade): the casting
  // spends its own action, not a swing of the Attack action
  // (pc-attack-weapon-spell.ts).
  weaponSpell?: string;
};

function weaponsCarried(sheet: CharacterSheet): string[] {
  return sheet.equipment.filter((item) => !resolveAttackWeapon([item], [], undefined).unarmed).map((item) => item.name);
}

// A weapon on nobody's back, and the ones that are there. The same words
// answer the tool's call and the player's card (intent-check.ts).
export function notCarriedLine(sheet: CharacterSheet, weapon: string): string {
  const weapons = weaponsCarried(sheet);
  return `${sheet.name} carries no ${weapon}. ${weapons.length ? `Their weapons: ${weapons.join(", ")}.` : "They carry no weapon."}`;
}

export function buildAttackProfile(
  campaignId: string,
  sheet: CharacterSheet,
  args: {
    weapon?: string;
    spell?: string;
    damage?: string;
    damageType?: string;
    twoHanded?: boolean;
    offHand?: boolean;
    improvised?: boolean;
    // The ammunition line the shot names (ammunition.ts namedAmmo).
    ammo?: string;
  },
  // How many tiles lie between the attacker and the target, when the board
  // knows (a thrown weapon past its reach is a ranged attack).
  // `ownTurn`: the swing is made on the attacker's own turn (Long-Limbed).
  // `creature`: who it is aimed at, for a spell whose dice follow its target
  // (src/lib/srd/target-dice-logic.ts).
  target: { apart: number | null; ownTurn?: boolean; creature?: DiceTarget } = { apart: null },
): BuiltAttack | ToolError {
  const derived = computeSheetDerived(sheet);
  const riders = combatRiders(sheet);
  let profile: AttackProfile;
  let scalingNote: string | null = null;
  let kind: AttackKind = "weapon";
  // A workshop action struck as a natural weapon (below): its casting, not a swing.
  let actionSwing: string | null = null;
  let special: BuiltAttack["special"] = null;
  // An attack option a condition grants (Starry Form's Archer, Spiritual
  // Weapon): the server owns its dice and it rides a bonus action.
  const weaponName = args.weapon ?? "";
  const granted = grantedAttackFor(sheet.conditions, args.weapon ?? "", args.spell ?? "");
  let grantedBonusAction = false;
  let grantedWithActivation: string | null = null;
  let conjured: BuiltAttack["conjured"] = null;
  let grantedSpell: string | null = null;
  const natural = !granted && !args.spell?.trim() ? authoredNaturalWeapon(sheet, weaponName, derived.abilityMods) : null;
  // A beast form's natural attacks (an empty list for a form with none), or
  // null for a form the table does not know.
  const shapedAttacks = shapeAttacks(sheet.wildShape);
  // A lineage's bite or claws (src/lib/srd/racial-weapons.ts).
  const racial = !granted && !natural && !args.spell?.trim() && !sheet.wildShape ? racialNaturalWeapon(sheet.features, weaponName, sheet.feats) : null;
  // A lineage weapon its trait keeps to a form ("Fangs (while shifted, 1d6
  // piercing unarmed strike)", a longtooth shifter's) strikes only in it.
  const formLine = racial ? sheet.features.find((feature) => feature.name.trim().toLowerCase().startsWith(`${racial.feature.toLowerCase()} (while shifted`)) : null;
  if (formLine && !sheet.conditions.some((entry) => isConditionNamed(entry, "shifted"))) {
    return { error: `${sheet.name}'s ${racial!.feature.toLowerCase()} strike only while shifted, and they are not: use_resource Shifting first. Nothing was rolled.`, refused: "rules" };
  }
  if (granted) {
    const grantedMeta = (sheet.conditionMeta as ConditionMetaMap)[granted.condition];
    // The spell the attack comes from: the one the casting recorded on the
    // condition, else a spell of the attack's own name (Spiritual Weapon).
    // A feature's attack (Starry Form) has none.
    grantedSpell = grantedMeta?.spell ?? (spellFactsFor(granted.attack.name, sheetSpellAuthors(sheet)) ? granted.attack.name : null);
    // Cast from a higher slot, a scaling attack (Spiritual Weapon) rolls the
    // slot's dice: the level the condition carries, else the caster's last
    // casting of the spell on the audit trail.
    const fromItemCast = grantedSpell ? runningItemSpell(sheet, grantedSpell) : null;
    // A spell an item cast strikes with the numbers it was cast with.
    if (derived.spellAttack === null && fromItemCast?.attackBonus === undefined) {
      return { error: `${sheet.name}'s sheet has no spell attack bonus (no spellcasting ability), so ${granted.attack.name} cannot be rolled.`, refused: "rules" };
    }
    const slotLevel =
      grantedMeta?.slotLevel ??
      fromItemCast?.level ??
      (granted.attack.upcast ? lastCastSlot(sheet.id, granted.attack.name) : null);
    const dice = grantedAttackDice(granted.attack, sheet.level, slotLevel);
    // A multiclass caster's spell attack and modifier are those of the class
    // whose list carries the spell (a cleric and wizard's Spiritual Weapon
    // rolls with Wisdom), as a cast spell's are.
    const ability = grantedSpell ? spellAbilityFor(sheet, grantedSpell) : (sheet.spellcasting?.ability ?? null);
    // A spell an item cast keeps the modifier it was stored with.
    const abilityMod = granted.attack.abilityToDamage ? (fromItemCast?.abilityMod ?? (ability ? derived.abilityMods[ability] : 0)) : 0;
    // A ranged one reaches its own range and no farther: a spell attack has
    // no long range (SRD 5.1, Range), so Crown of Stars' 120 feet is all of it.
    const rangeTiles = Math.max(1, Math.round((granted.attack.rangeFeet ?? 60) / 5));
    // An attack that strikes under its spell's own name (Spiritual Weapon)
    // is that spell's row; one a feature grants is no row. The row is named
    // as the attack is carried, which the content answers to: its own name
    // there may be another (below).
    const grantedRow = spellFactsFor(granted.attack.name, sheetSpellAuthors(sheet)) ? granted.attack.name : null;
    profile = {
      weapon: granted.attack.name,
      ...(grantedRow ? { named: { kind: "spell" as const, name: grantedRow } } : {}),
      toHit: (grantedSpell ? spellAttackFor(sheet, grantedSpell) : null) ?? derived.spellAttack ?? 0,
      damageExpression:
        abilityMod > 0 ? `${dice}+${abilityMod}` : abilityMod < 0 ? `${dice}${abilityMod}` : dice,
      damageType: granted.attack.type,
      ranged: granted.attack.ranged,
      thrown: false,
      // A melee strike with a reach of its own (Dread Lord's shadows: "a
      // creature in the aura", 30 feet); 5 feet otherwise.
      reachTiles: Math.max(1, Math.round((granted.attack.reachFeet ?? 5) / 5)),
      rangeTiles,
      longRangeTiles: rangeTiles,
      proficient: true,
      improvised: false,
      ability: "dex",
      magicBonus: 0,
      twoHanded: false,
      sneakEligible: false,
      heavy: false,
      riderNotes: [
        `${granted.condition}: ${dice}${granted.attack.type ? ` ${granted.attack.type}` : ""}${
          granted.attack.bonusAction ? ", a bonus action" : ""
        }`,
      ],
    };
    grantedBonusAction = granted.attack.bonusAction;
    conjured = granted.attack.from ?? null;
    // The attack that comes with the activation (its condition still at its
    // full duration, so laid this turn) rides the activation's own bonus
    // action; pc-attack-spend.ts decides once it sees the turn.
    const whole = granted.attack.withActivation;
    grantedWithActivation = whole && ((sheet.conditionMeta as ConditionMetaMap)[granted.condition]?.rounds ?? 0) >= whole ? granted.attack.name : null;
    kind = "granted";
  } else if (args.spell?.trim()) {
    const spellName = args.spell.trim();
    // A spell an item paid for needs no Spellcasting feature and is on no list
    // of theirs, as it runs on too.
    // So is a later ray of a casting an item made this turn.
    const fromItem = paidByItem(sheet, spellName) ?? itemCastOpen(campaignId, sheet, spellName);
    // A spell the species or its chosen option gives (a workshop Mistkin's
    // Fire Bolt), or an invocation's, sits on no class list and needs no
    // Spellcasting feature: the cast guard reads the same grant
    // (src/lib/srd/granted-casts.ts), so this check reads it too. It read
    // only the class lists, and refused a cantrip the Hand dealt.
    const grant = grantedCastOf(sheet, spellName, spellFactsFor(spellName, sheetSpellAuthors(sheet)));
    // A workshop feature's action (src/lib/srd/workshop-actions.ts) rolls
    // through here with its own numbers, caster or not.
    const heldAction = heldActionNamed(sheet, spellName);
    if (!castsSpells(sheet) && !fromItem && !grant && !heldAction) {
      return { error: `${sheet.name} cannot cast spells.`, refused: "rules" };
    }
    // The content pack knows how a known spell resolves; a save or buff
    // spell aimed through pc_attack is redirected to the right tool.
    const resolvedMech = spellMechanicsFor({ spell: spellName, userIds: sheetSpellAuthors(sheet) });
    const redirect = castRedirect(resolvedMech, "attack");
    if (redirect) {
      return redirect;
    }
    const mechDamageType = resolvedMech?.mech.damageType;
    const spellList = allSpellNames(sheet.spellcasting);
    const spellNames = namesOf(spellName, spellFactsFor(spellName, sheetSpellAuthors(sheet)));
    const onList = Boolean(fromItem) || Boolean(grant) || Boolean(heldAction) || hasName(spellList, spellNames);
    if (!onList) {
      // A spell the rules know is one they lack; a name nobody knows is the
      // call's to fix, from their list.
      return spellFactsFor(spellName, sheetSpellAuthors(sheet))
        ? { error: `${spellName} is not on ${sheet.name}'s spell list; they cannot cast it.`, refused: "rules" }
        : {
            error: `No spell called "${spellName}" is known. ${sheet.name}'s spells are ${spellList.join(", ") || "none"}: send the one meant, by the name on the sheet.`,
            retry: true,
          };
    }
    // Cast through a weapon (Booming Blade): the weapon's own attack with the
    // spell's extra on a hit. It rolled as a spell attack with no weapon in
    // it, and its Self range made it a ranged one (issue 1224).
    const through = resolvedMech?.mech.weapon;
    if (through) {
      return weaponSpellSwing({
        sheet,
        spell: spellName,
        weapon: through,
        note: resolvedMech?.mech.note,
        range: spellFactsFor(spellName, sheetSpellAuthors(sheet))?.range,
        named: args.weapon,
        swing: (weapon) => buildAttackProfile(campaignId, sheet, { ...args, spell: undefined, damage: undefined, damageType: undefined, weapon }, target),
      });
    }
    // The content pack knows what this spell rolls at this level, including
    // cantrip scaling the model routinely forgets. Its answer wins; the
    // model's dice are the fallback for spells that do not parse.
    // The table's authors, as every other cast path reads them: a spell the
    // DM wrote was looked up among the player's own homebrew, found nothing,
    // and the Hand's card (which sends no dice) was refused.
    const scaled = spellDamageFor({
      spell: spellName,
      userIds: sheetSpellAuthors(sheet),
      casterLevel: sheet.level,
      target: target.creature,
    });
    // A spell attack that deals no damage (Ray of Enfeeblement) rolls none.
    const damageArg = scaled?.dice ?? ((args.damage ?? "").trim() || (resolvedMech?.mech.noDamage ? "0" : ""));
    if (!damageArg || !isValidExpression(damageArg)) {
      return {
        error: `Spell attacks need the spell's damage dice, e.g. damage="1d10". Send pc_attack again with a damage expression.`,
        retry: true,
      };
    }
    if (scaled) {
      scalingNote = scaled.note;
    }
    // Empowered Evocation, Elemental Affinity, a subclass die
    // (src/lib/srd/spell-damage-riders.ts).
    const facts = spellFactsFor(spellName, sheetSpellAuthors(sheet));
    // A spell attack of two types (Storm Kick's thunder and lightning): its
    // last dice ride the blow under their own type, as a magic weapon's do,
    // so each meets its own resistance and a critical doubles both. The whole
    // sum used to land as the first type.
    const secondType = resolvedMech?.mech.secondType ?? scaled?.secondType;
    const [firstDice, secondDice] = splitDamageExpression(damageArg, secondType) ?? [];
    // One damage roll of a casting takes them: a later ray goes without.
    const bonusOf = facts?.name ?? spellName;
    const allRiders = spellDamageRiders(sheet, { school: spellSchoolFor(spellName, sheetSpellAuthors(sheet)), damageType: castTypeNow(campaignId, sheet, { spell: bonusOf, asked: args.damageType, own: mechDamageType || args.damageType }), secondType, level: facts?.level ?? 0, classes: facts?.classes });
    const spellRiders = openCastMarked(campaignId, sheet.id, bonusOf, "bonus") ? withoutBonus(allRiders) : allRiders;
    // A rider's die is written beside the dice of the type that earned it:
    // the first type's after the first dice, the second's after the second,
    // so the second type's dice are read back from the end (damage-parts.ts)
    // and never take a first-type die of the same size for their own.
    const spellDice = firstDice && secondDice
      ? [firstDice, ...spellRiders.dice, secondDice, ...spellRiders.diceSecond].join("+")
      : [damageArg, ...spellRiders.dice, ...spellRiders.diceSecond].join("+");
    // Multiclass: the to-hit follows the class whose list carries the spell.
    const baseSpellProfile = spellAttackProfile(
      { spellAttack: spellAttackFor(sheet, spellName) ?? scrollNumbers(fromItem?.level ?? 1).attackBonus },
      spellName,
      spellDice,
      // A known spell deals its own damage type; the caller's word counts
      // only for a spell the content does not know (SRD 5.1).
      (mechDamageType || args.damageType || "").trim().toLowerCase(),
    );
    // Affinity's Charisma on the second type rides those dice as their own
    // flat part, once, as a critical never doubles it (damage-parts.ts).
    const spellProfile = secondDice && secondType
      ? {
          ...baseSpellProfile,
          gearTyped: [
            { dice: spellRiders.flatSecond > 0 ? `${secondDice}+${spellRiders.flatSecond}` : secondDice, type: secondType },
            ...spellRiders.diceSecond.map((dice) => ({ dice, type: secondType })),
          ],
        }
      : baseSpellProfile;
    // A melee spell attack (a touch) is a melee attack: it reaches only the
    // creature beside the caster, and the rules for ranged attacks do not
    // apply to it.
    // Only a workshop spell's own stored block says "melee (touch)", as the
    // Hand's card reads it (fact.mech): the resolved block may be the spell
    // a copy runs as, or one parsed from words, and the two disagreed.
    const storedAttack = facts?.homebrew ? storedSpellAttack(spellName, sheetSpellAuthors(sheet)) : undefined;
    const melee = isMeleeSpellAttack(spellEngineName(spellName, sheetSpellAuthors(sheet)), facts?.range.kind, storedAttack, facts?.range.kind === "feet" ? facts.range.feet : undefined);
    // The spell's row, where the content knows the spell, named as it was
    // cast: a spell answers to more names than its row's own ("Acid Arrow"
    // is also the book's "Melf's Acid Arrow", and a table's pack may lead
    // with either), and its roll is carried under the name cast. Named
    // by the row's own, the roll's key and its name disagreed wherever the
    // two differ, and the card read in English.
    profile = { ...(melee ? { ...spellProfile, ranged: false, reachTiles: 1, rangeTiles: 1 } : spellProfile), ...(facts ? { named: { kind: "spell" as const, name: spellName } } : {}) };
    // The roll's label keeps the declared spelling. For FX, carry only a
    // public catalog name, never the caller's words or a workshop action.
    if (facts && !facts.homebrew && !facts.runsAs && !heldAction &&
        resolvedMech?.name === facts.name && resolvedMech.mech.resolution === "attack" && !resolvedMech.runsAs) {
      profile.fxSpell = facts.name;
    }
    kind = "spell";
    // An action's damage adds the ability its author picked (a claw's
    // Strength), as a weapon's does.
    const actionDamage = heldAction ? heldActionNumbers(sheet, spellName)?.damageBonus : undefined;
    if (actionDamage) {
      profile = { ...profile, damageExpression: `${profile.damageExpression}${actionDamage > 0 ? "+" : ""}${actionDamage}` };
    }
    // A weapon attack at the action's own numbers is a natural weapon's
    // (SRD 5.1: a claw or a bite is a melee weapon attack): the rules that
    // ride a weapon attack's hit ride it, Divine Smite on a melee one, and
    // its use spends the action's own turn, not a swing of the Attack action.
    if (heldAction && actionStrike(heldAction.action) === "natural") {
      kind = "natural";
      actionSwing = spellName;
    }
    // Option riders on named attack spells (Agonizing Blast: +CHA per
    // Eldritch Blast beam).
    for (const rider of riders.cantripAbilityRiders) {
      if (spellNames.has(textKey(rider.spell))) {
        const mod =
          derived.abilityMods[rider.ability as keyof typeof derived.abilityMods] ?? 0;
        if (mod > 0) {
          profile = {
            ...profile,
            damageExpression: `${profile.damageExpression}+${mod}`,
            riderNotes: [...profile.riderNotes, `${rider.feature}: +${mod} damage`],
          };
        }
      }
    }
    // The riders' flat bonuses (their dice are already in the spell's).
    const flatTotal = spellRiders.flat + spellRiders.flatSecond;
    if (flatTotal > 0) {
      profile = { ...profile, damageExpression: `${profile.damageExpression}+${flatTotal}` };
    }
    if (spellRiders.notes.length) {
      profile = { ...profile, riderNotes: [...profile.riderNotes, ...spellRiders.notes], castBonus: bonusOf };
    }
  } else if (sheet.summon && !sheet.wildShape) {
    // A creature a spell made fights with its stat block (summon-rules.ts).
    const summoned = summonAttackProfile(sheet, args.weapon);
    if (!summoned || "error" in summoned) {
      return summoned ?? { error: `${sheet.name}'s stat block has no attack.`, refused: "rules" };
    }
    // A drain on its sheet (a shadow's touch) moves the printed bonus of the
    // attacks built on that score (creature-drain-logic.ts).
    profile = drainedNaturalAttack(summoned, sheet.abilities, sheet.conditions, sheet.summon.cr);
    kind = "natural";
  } else if (shapedAttacks && !shapedAttacks.length) {
    // A form whose stat block has no attack (a frog, a sea horse): the
    // character's weapons melded into it, so there is nothing to swing.
    return { error: `${sheet.name}'s ${sheet.wildShape?.form} form has no attack: its stat block has none, and ${sheet.name}'s own weapons merged into the form. Nothing was rolled.`, refused: "rules" };
  } else if (racial) {
    profile = weaponAttackProfile(derived, [...sheet.proficiencies.weapons, "simple", racial.srd.name.toLowerCase()], { displayName: racial.srd.name, srd: racial.srd, unarmed: false, carried: true }, {
      riders,
      martialArts: false,
    });
    profile = { ...profile, proficient: true, riderNotes: [...profile.riderNotes, `${racial.feature}: ${racial.srd.damage}`] };
    kind = "weapon";
  } else if (!shapedAttacks?.length && (natural || naturalWeaponGated(sheet, weaponName))) {
    // A weapon a subclass feature is (Form of the Beast's claws, the
    // Soulknife's psychic blade, Radiant Sun Bolt): a proficient weapon of
    // its kind, with no item behind it (src/lib/srd/authored-effects-more.ts).
    if (!natural) {
      return { error: `${sheet.name}'s ${args.weapon} exists only while raging (${naturalWeaponGated(sheet, weaponName)}). They rage first (use_resource Rage), or attack with a weapon they carry.`, refused: "rules" };
    }
    // One natural weapon a rage (Form of the Beast: mt-fb-beast.ts).
    const otherForm = beastFormRefusal(sheet, natural);
    if (otherForm) {
      return otherForm;
    }
    // The bonus-action second blade keeps its modifier and rolls its own die.
    const srd = args.offHand && natural.second ? { ...natural.srd, damage: `${natural.second} ${natural.weapon.type}` } : natural.srd;
    // A weapon whose feature names its ability (Armor Model: Intelligence,
    // Chimeric Limb: Charisma) rolls with it, whatever its kind would use.
    const own = natural.weapon.ability;
    const swingDerived = own ? { ...derived, abilityMods: { ...derived.abilityMods, str: derived.abilityMods[own], dex: derived.abilityMods[own] } } : derived;
    profile = weaponAttackProfile(swingDerived, [...sheet.proficiencies.weapons, "simple", srd.name.toLowerCase()], { displayName: srd.name, srd, unarmed: false, carried: true }, {
      riders,
      martialArts: false,
    });
    profile = { ...profile, proficient: true, ...(natural.weapon.magical ? { magicWeapon: true } : {}), riderNotes: [...profile.riderNotes, `${natural.feature}: ${srd.damage}`] };
    kind = "weapon";
  } else if (shapedAttacks?.length && sheet.wildShape) {
    // Transformed: the form's natural attacks replace the sheet's weapons,
    // with the statblock's own to-hit, damage, riders and reach. The attack
    // is named whole, or is the form's only one.
    const form = sheet.wildShape.form;
    const natural = pickNaturalAttack(shapedAttacks, args.weapon);
    if (!natural) {
      const names = shapedAttacks.map((attack) => attack.name);
      return args.weapon?.trim()
        ? noneNamed(`${sheet.name}'s ${form} form has no attack called`, args.weapon.trim(), names)
        : { error: `${sheet.name}'s ${form} form has several attacks; name one in weapon: ${names.join(", ")}.`, retry: true };
    }
    // The form's scores carry a drain laid while it is worn (a shadow's
    // touch), as a summoned creature's do (creature-drain-logic.ts).
    profile = drainedNaturalAttack(
      naturalAttackProfile(natural, { weapon: `${form} ${natural.name}`, note: `natural attack while transformed (${form})`, magical: partyTrait(sheet, "magicWeapons") }),
      { ...sheet.abilities, ...sheet.wildShape.abilities },
      sheet.conditions,
      sheet.wildShape.cr ?? 0,
    );
    kind = "natural";
  } else {
    // Hands: a shield on the arm leaves one free, and the off-hand swing
    // has the other weapon in the other hand. An unnamed weapon is picked
    // with the shield in mind.
    const shieldName = acBreakdownFor(sheet).shieldName;
    const resolved = resolveAttackWeapon(sheet.equipment, sheet.proficiencies.weapons, args.weapon, {
      shieldOnArm: shieldName !== null,
      improvised: args.improvised === true,
    });
    if (resolved.carried === false) {
      const weapons = weaponsCarried(sheet);
      // A weapon of the table on nobody's back is the game's no; a name that
      // is no weapon at all is the call's mistake, resent with improvised.
      const alike = resolved.srd ? sheet.equipment.filter((item) => matchWeapon(item) === resolved.srd).map((item) => item.name) : [];
      if (alike.length > 1) {
        return { error: `${sheet.name} carries more than one ${resolved.srd?.name}: ${alike.join(", ")}. Send the one they swing by its name. Nothing was rolled.`, retry: true };
      }
      if (resolved.srd || resolved.gear) {
        return {
          error: `${notCarriedLine(sheet, resolved.displayName)} They attack with one of those, with an unarmed strike, or with an object they pick up (improvised true).`,
          refused: "rules",
        };
      }
      const refusal = noneNamed(`${sheet.name} carries no weapon called`, args.weapon ?? "", [...weapons, ...grantedAttackConditions(sheet.conditions), "unarmed strike"]);
      return { ...refusal, error: `${refusal.error} An object they pick up and swing is sent by what it is with improvised true. Nothing was rolled.` };
    }
    // A carried weapon thrown or swung as an improvised one
    // (attack-logic.ts improvisedUse) is no longer the weapon it is.
    const used = (args.improvised === true ? improvisedUse(resolved, target.apart) : null) ?? resolved;
    const properties = used.srd?.properties ?? [];
    const lance = used.srd?.name === SPECIAL_WEAPONS.lance;
    const hands = handsRuling({
      who: sheet.name,
      weapon: used.displayName,
      properties,
      lance,
      mounted: Boolean(getMounts(campaignId)[sheet.id]),
      twoHandedAsked: args.twoHanded === true,
      shieldName,
      offHand: args.offHand === true,
    });
    if ("error" in hands) {
      return hands;
    }
    // The ammunition the shot names, a +1 arrow most often: refused when the
    // weapon cannot fire it, before anything is rolled or spent.
    const ammoLine = args.ammo && used.srd ? namedAmmo(sheet.equipment, { base: used.srd.name, name: used.displayName }, args.ammo) : null;
    if (ammoLine && !ammoLine.ok) {
      const { ok: _ok, ...refusal } = ammoLine;
      void _ok;
      return refusal;
    }
    // Shillelagh's d8 and spellcasting ability, Hex Warrior's Charisma and the
    // pact weapon's proficiency (attack-features.ts swingBasis).
    const basis = swingBasis(sheet, used, derived);
    const { shillelagh, hexed } = basis;
    const material = weaponMaterial(sheet.equipment.find((item) => item.name === used.displayName));
    const swing = (twoHanded: boolean, weapon = used) => ({
      ...weaponAttackProfile(basis.derived, basis.weapons, shillelagh?.resolved ?? weapon, {
        riders,
        martialArts: martialArtsApplies(sheet),
        kensei: kenseiStance(sheet),
        unarmedForm: unarmedForm(sheet, derived.abilityMods),
        brawler: brawlerUnarmed(sheet),
        strike: genreStrike(sheet),
        // Bracers of Archery's longbow training and +2 damage.
        worn: magicItemRiders(sheet.equipment, sheet).weaponRiders,
        twoHanded,
        offHand: args.offHand,
        ...(ammoLine?.ok && ammoLine.bonus > 0 ? { ammo: { name: ammoLine.name, bonus: ammoLine.bonus } } : {}),
        otherWeaponInHand: otherHandArmed({
          equipment: sheet.equipment,
          weapon: used.displayName,
          shieldName,
        }),
      }),
      material,
    });
    profile = swing(hands.twoHanded);
    // Blessed Ammunition: a witch hunter's ranged attacks count as silvered
    // and magical, whatever the weapon (authored ranged_material).
    for (const { effect } of activeAuthored(sheet, "ranged_material")) {
      if (profile.ranged) {
        profile = { ...profile, material: { ...(profile.material ?? {}), ...(effect.silvered ? { silvered: true } : {}) }, ...(effect.magical ? { magicWeapon: true } : {}) };
      }
    }
    // A torch's 1 fire is for a melee attack with it; thrown past its reach
    // it is any object (src/lib/srd/gear-weapons.ts).
    if (profile.gearWeapon && !profile.ranged && thrownAtRange(profile, target.apart)) {
      profile = swing(false, { ...used, bareObject: true });
    }
    let handsNote = hands.note;
    // SRD 5.1 Versatile: the bigger die is for a melee attack. A spear thrown
    // past its reach (counting the reach Demiurgic Colossus adds below) is a
    // ranged attack, as attackGeometry will find, so it rolls the one-handed
    // die and gives Great Weapon Fighting nothing to reroll.
    if (profile.twoHanded && profile.thrown && !profile.ranged && !properties.includes("two-handed")) {
      const reachTiles = profile.reachTiles + (authoredReachBonus(sheet)?.tiles ?? 0) + longLimbedFeet(sheet, target.ownTurn === true) / 5;
      if (thrownAtRange({ thrown: true, reachTiles }, target.apart)) {
        profile = swing(false);
        handsNote = `${used.displayName} is thrown: one-handed die`;
      }
    }
    if (handsNote) {
      profile = { ...profile, riderNotes: [...profile.riderNotes, handsNote] };
    }
    if (shillelagh) {
      profile = { ...profile, magicWeapon: true, riderNotes: [...profile.riderNotes, shillelagh.note] };
    }
    if (hexed) {
      profile = { ...profile, riderNotes: [...profile.riderNotes, hexed.note] };
    }
    kind = "weapon";
    special = lance ? "lance" : used.srd?.name === SPECIAL_WEAPONS.net ? "net" : null;
  }
  // Demiurgic Colossus: a raging giant's melee reach grows by 5 feet.
  const reach = kind === "weapon" && !profile.ranged ? authoredReachBonus(sheet, profile.unarmed === true) : null;
  if (reach) {
    profile = { ...profile, reachTiles: profile.reachTiles + reach.tiles, riderNotes: [...profile.riderNotes, `${reach.feature}: ${reach.tiles * 5} more feet of reach`] };
  }
  // Chained Hook: the chain reaches 15 feet (genre-gb-hook.ts).
  const hookTiles = kind === "weapon" ? hookReachTiles(sheet, profile.weapon) : null;
  if (hookTiles && hookTiles > profile.reachTiles) {
    profile = { ...profile, reachTiles: hookTiles };
  }
  // Long-Limbed (bugbear): 5 more feet on a melee attack of their own turn
  // (src/lib/srd/mt-species-traits.ts).
  const limbs = !profile.ranged && profile.reachTiles >= 1 ? longLimbedFeet(sheet, target.ownTurn === true) : 0;
  if (limbs) {
    profile = { ...profile, reachTiles: profile.reachTiles + limbs / 5, riderNotes: [...profile.riderNotes, `Long-Limbed: ${limbs} more feet of reach on their own turn`] };
  }
  // Elemental Cleaver: the infused weapon deals the element, and can be
  // thrown and comes back (authored-mt-fb.ts authoredInfusion).
  const infusion = kind === "weapon" ? authoredInfusion(sheet) : null;
  if (infusion) {
    profile = {
      ...profile,
      damageType: infusion.type,
      returns: true,
      ...(profile.ranged ? {} : { thrown: true, rangeTiles: Math.max(profile.thrown ? profile.rangeTiles : 0, infusion.rangeFt / 5), longRangeTiles: Math.max(profile.thrown ? (profile.longRangeTiles ?? 0) : 0, infusion.longRangeFt / 5) }),
      riderNotes: [...profile.riderNotes, `${infusion.feature}: ${infusion.type} damage, thrown ${infusion.rangeFt}/${infusion.longRangeFt} ft, returning to the hand`],
    };
  }
  return { profile, derived, riders, scalingNote, grantedBonusAction, grantedWholeAction: granted?.attack.wholeAction === true, grantedWithActivation, grantedActivation: granted?.attack.activation ?? "bonus", kind, special, conjured, grantedSpell, ...(actionSwing ? { weaponSpell: actionSwing } : {}) };
}

// The natural attacks a beast form fights with: the record's own, or for a
// record written before forms carried them, the table's form of that name.
// Null for a form the table does not hold (a beast the caller described).
export function shapeAttacks(wildShape: CharacterSheet["wildShape"] | undefined): CreatureAttack[] | null {
  if (!wildShape) {
    return null;
  }
  return wildShape.attacks ?? findBeastForm(wildShape.form)?.attacks ?? null;
}
