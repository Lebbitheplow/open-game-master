// The dice a spell rolls once its mechanics row is known: the one rule the
// engine's spellDamageFor (src/lib/content/index.ts) and the Hand's spell
// cards (src/lib/battlemap/hand-spells.ts) both read, so a card never shows
// dice the engine would not roll. The row decides first (Magic Missile's
// darts, an authored dice line, a spell that deals no damage whatever its
// prose mentions, such as Web's burning strands); the prose is parsed only
// when the row says nothing; the baked SRD answers cover a server with no
// content pack. Pure, no database.
import { bakedSpellDamage } from "@/lib/content/baked-spells";
import type { SpellMech } from "@/lib/srd/spell-mech-types";
import { addDice, damageTypeFor, scaledSpellDice, secondDamageTypeFor } from "@/lib/srd/spell-scaling";
import { bonusApplies, targetBonusOf, woundedDice, woundedDieOf, woundedEnough, type DiceTarget, type TargetBonus, type WoundedAt } from "@/lib/srd/target-dice-logic";

type SpellDiceInput = {
  spell: string;
  mech: SpellMech | null;
  spellLevel: number;
  casterLevel: number;
  slotLevel?: number;
  // Magic Missile: how many of the darts are meant, all of them when absent.
  darts?: number;
  // The spell's own text, when a pack or the authored layer has it.
  desc: string;
  higherLevel: string;
  // The creature the dice are rolled at, when the caller has one.
  target?: DiceTarget | null;
  // Cast outdoors in a storm (src/lib/dm/cast-storm.ts): Call Lightning's d10.
  storm?: boolean;
};

// `wounded`: the dice against a hurt creature, on a spell whose text swaps
// its die for one (Toll the Dead, issue 1539), and `woundedAt` how hurt.
// `bonus`: the dice it adds against some creatures (Rive). `dice` is what
// this target takes: the plain ones when neither rule is met, or when no
// target is in hand (a card, a preview). `secondType` is the type of the last
// dice when the bonus brought one of its own; the caller's row knows only the
// spell's.
export type RolledSpellDice = {
  dice: string;
  note: string;
  wounded?: string;
  woundedAt?: WoundedAt;
  bonus?: TargetBonus;
  secondType?: string;
};

export function mechSpellDamage(input: SpellDiceInput): RolledSpellDice | null {
  const plain = plainSpellDamage(input);
  if (!plain) {
    return null;
  }
  const stormy = input.storm && input.mech?.stormDice ? { dice: addDice(plain.dice, input.mech.stormDice, 1), note: `${plain.note}; +${input.mech.stormDice} cast outdoors in a storm` } : plain;
  return withTargetBonus(input, withWoundedDie(input, stormy));
}

function withWoundedDie(input: SpellDiceInput, plain: { dice: string; note: string }): RolledSpellDice {
  const swap = woundedDieOf(input.desc);
  const wounded = swap ? woundedDice(plain.dice, swap) : plain.dice;
  if (!swap || wounded === plain.dice) {
    return plain;
  }
  const rule = { wounded, woundedAt: swap.at };
  return woundedEnough(input.target, swap.at)
    ? { dice: wounded, note: `${plain.note}; ${wounded} at a creature ${swap.at === "half" ? "below half its hit points" : "missing hit points"}`, ...rule }
    : { ...plain, ...rule };
}

// The bonus dice joined to the roll: beside the spell's own when they deal
// its type, last under their own type when they do not, where every path that
// lands two types reads them (src/lib/dm/aoe-parts.ts). A spell already of
// two types keeps its own; no text states a third.
function withTargetBonus(input: SpellDiceInput, rolled: RolledSpellDice): RolledSpellDice {
  // The row's types where the spell has one, else the text's, as the parsed
  // block reads them (spellMechanicsFor).
  const type = input.mech?.damageType ?? damageTypeFor(input.desc);
  const bonus = targetBonusOf(input.desc);
  if (!bonus || input.mech?.secondType || secondDamageTypeFor(input.desc, type)) {
    return rolled;
  }
  if (!bonusApplies(bonus, input.target)) {
    return { ...rolled, bonus };
  }
  const own = !bonus.type || bonus.type === type;
  return {
    ...rolled,
    bonus,
    dice: own ? addDice(rolled.dice, bonus.dice, 1) : `${rolled.dice}+${bonus.dice}`,
    note: `${rolled.note}; +${bonus.dice}${own ? "" : ` ${bonus.type}`} at this creature`,
    ...(own || !bonus.type ? {} : { secondType: bonus.type }),
  };
}

function plainSpellDamage(input: SpellDiceInput): { dice: string; note: string } | null {
  const { mech, spellLevel } = input;
  const slotLevel = Math.max(spellLevel, Math.floor(input.slotLevel ?? spellLevel));
  if (mech?.hitPointPool) {
    // A pool of hit points is not damage.
    return null;
  }
  if (mech?.darts) {
    const held = mech.darts.count + mech.darts.perSlotLevel * (slotLevel - spellLevel);
    const thrown = Math.max(1, Math.min(held, Math.floor(input.darts ?? held)));
    const [die, flat] = mech.darts.each.split("+");
    const sides = die.split("d")[1];
    return {
      dice: `${thrown}d${sides}${flat ? `+${Number(flat) * thrown}` : ""}`,
      note: `${thrown} of ${held} darts of ${mech.darts.each}`,
    };
  }
  if (mech?.dice && spellLevel === 0 && !mech.attacks?.byCasterLevel) {
    // A cantrip's authored dice grow with the caster's level (SRD 5.1,
    // Cantrips: at 5th, 11th and 17th), as one whose dice are read from its
    // text does; a slot adds nothing to it. They were rolled at their base
    // whatever the level. Eldritch Blast grows by beams instead, not dice.
    const level = Math.max(1, Math.min(20, Math.floor(input.casterLevel)));
    const tier = level >= 17 ? 4 : level >= 11 ? 3 : level >= 5 ? 2 : 1;
    const dice = mech.dice.base.split("+").reduce((sum, term) => (/^\d+d\d+$/.test(term) ? addDice(sum, term, tier - 1) : sum), mech.dice.base);
    return { dice, note: tier > 1 ? `cantrip scaling at level ${level}: ${dice}` : `cantrip base damage: ${dice}` };
  }
  if (mech?.dice) {
    const above = Math.max(0, slotLevel - mech.dice.baseLevel);
    const dice = mech.dice.perSlotLevel ? addDice(mech.dice.base, mech.dice.perSlotLevel, above) : mech.dice.base;
    return { dice, note: above ? `upcast to level ${slotLevel}: ${dice}` : `${dice} at its base level` };
  }
  // A spell that deals no damage whatever its text mentions in passing
  // (Web's burning strands), and one that restores a number rather than
  // dice (Heal), roll nothing here.
  if (mech?.resolution === "utility" || mech?.resolution === "summon" || mech?.noDamage || mech?.healing || mech?.healPool || mech?.revive) {
    return null;
  }
  if (!input.desc) {
    // No pack and no authored text: the answers baked from the SRD row.
    const baked = bakedSpellDamage(input.spell, spellLevel, input.casterLevel, slotLevel);
    return baked ? { dice: baked.dice, note: baked.note } : null;
  }
  return scaledSpellDice({
    spellLevel,
    desc: input.desc,
    higherLevel: input.higherLevel,
    casterLevel: input.casterLevel,
    slotLevel: input.slotLevel,
  });
}
