import { averageOf } from "@/lib/srd/odds";
import { translate } from "@/lib/messages-logic";
import { bonusItemValue, RARITY_VALUE_GP } from "@/lib/srd/magic-item-value";
import {
  barFor,
  fitLinear,
  predict,
  shareOf,
  shown,
  spreadOf,
  verdictOf,
  type BalanceAdvice,
  type BalanceFactor,
  type LinearFit,
  type Spread,
} from "@/lib/workshop/balance-stats-logic";
import { actionSpellLevel, readActions } from "@/lib/workshop/balance-action-logic";
import type { SpellBaselines } from "@/lib/workshop/balance-spell-logic";

// The balance advisor for a workshop item: its bonuses, the dice it adds,
// its charges, the spells it casts, its defences and whether it asks for
// attunement, each against the content pack's magic items of its rarity,
// and the rarity and the price band the whole reads as. Advice only:
// nothing here refuses an item or holds up a save.
//
// An item is read from the same fields the engine runs it by
// (src/lib/homebrew/item-magic-schema.ts, src/lib/srd/magic-items.ts), so a
// power that lives only in its description weighs nothing here, as it does
// nothing at the table; the readout says so rather than guessing. The
// comparison sets and the line through them come from
// src/lib/workshop/balance-baselines.json, built from the content pack by
// scripts/build-balance-baselines.mjs. Pure.

type Data = Record<string, unknown>;
type T = (key: string, vars?: Record<string, string | number>) => string;
const enT: T = (key, vars) => translate("en", key, vars);

export const RARITIES = ["common", "uncommon", "rare", "very rare", "legendary"] as const;
export type Rarity = (typeof RARITIES)[number];

// The pack's rarity as one of the five, or null for one that depends on the
// version ("uncommon (+1), rare (+2)...", "varies") or an artifact.
export function rarityOf(raw: unknown): Rarity | null {
  const key = String(raw ?? "").trim().toLowerCase();
  return (RARITIES as readonly string[]).includes(key) ? (key as Rarity) : null;
}

export type ItemRead = {
  rarity: Rarity | null;
  // +N to attack and damage rolls with it.
  weaponBonus: number;
  // +N to the armour class it gives (armour or shield).
  armorBonus: number;
  // Armour class from something that is not armour (a ring, a cloak).
  acBonus: number;
  saveBonus: number;
  // Average damage it adds to a hit, its riders' dice together.
  extraDamage: number;
  // Conditions a hit can leave.
  onHitConditions: number;
  resistances: number;
  // Damage and condition immunities.
  immunities: number;
  // How far it raises an ability score past what most characters have.
  abilityRaise: number;
  // A flying speed counts double a swimming or climbing one.
  movement: number;
  spellBonus: number;
  // The highest level of spell it casts, and its charges.
  spellLevel: number;
  charges: number;
  // Bonuses to checks, advantage counted as +5.
  checks: number;
  heal: number;
  attunement: boolean;
  consumable: boolean;
  // Anything at all the engine runs.
  weighed: boolean;
};

const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const list = (value: unknown): Data[] => (Array.isArray(value) ? (value.filter((entry) => entry && typeof entry === "object") as Data[]) : []);
const diceAverage = (value: unknown) => {
  if (typeof value === "number") return value;
  try {
    return typeof value === "string" && value.trim() ? averageOf(value) : 0;
  } catch {
    return 0;
  }
};

const CONSUMABLE = /\b(potion|scroll|ammunition|arrow|bolt|elixir|oil|dust|philter)\b/i;

// `spells`: the spell advisor's comparison set, which reads the item's
// feature actions (src/lib/srd/feature-actions.ts) as the spells they play
// as; left out (the content pack's items, which hold none), they weigh nothing.
export function readItem(data: Data, name = "", actionBaselines?: SpellBaselines): ItemRead {
  const weapon = (data.weaponRiders ?? {}) as Data;
  const armor = (data.armorRiders ?? {}) as Data;
  const effects = list(data.effects);
  const checks = (data.checks ?? {}) as Data;
  const charges = (data.charges ?? {}) as Data;
  const spells = list(data.spells);
  let acBonus = 0;
  let saveBonus = 0;
  let resistances = 0;
  let immunities = 0;
  let abilityRaise = 0;
  let movement = 0;
  let spellBonus = 0;
  let checkBonus = 0;
  let extraDamage = 0;
  for (const effect of effects) {
    switch (effect.kind) {
      case "ac_bonus":
      case "ac_unarmored":
        acBonus += num(effect.amount);
        break;
      // Read against 13, what a leather suit's wearer or a Mage Armor has.
      case "ac_base":
        acBonus += Math.max(0, num(effect.base) - 13);
        break;
      case "save_bonus":
        saveBonus += num(effect.amount);
        break;
      case "resistance":
        resistances += Array.isArray(effect.types) ? effect.types.length : 1;
        break;
      case "immunity":
        immunities += Array.isArray(effect.types) ? effect.types.length : 1;
        break;
      case "condition_immunity":
        immunities += Array.isArray(effect.conditions) ? effect.conditions.length : 1;
        break;
      // A score set to 19 lifts most characters by a few points; one set to
      // 29 by far more. Counted past 17, a strong character's own score.
      case "set_ability":
        abilityRaise += Math.max(0, num(effect.score) - 17);
        break;
      // A raise past the usual cap of 20 (a manual, a tome) lifts a score
      // no character could otherwise reach: worth three ordinary points.
      case "increase_ability":
        abilityRaise += num(effect.amount) * (num(effect.max) > 20 ? 3 : 1);
        break;
      case "speed":
        movement += effect.mode === "fly" ? 2 : 1;
        break;
      case "spell_attack_bonus":
        spellBonus += num(effect.amount) || 1;
        break;
      case "spell_dc_bonus":
        spellBonus += num(effect.amount);
        break;
      case "spell_save_advantage":
        saveBonus += 2;
        break;
      case "weapon_rider":
        extraDamage += num(effect.damage);
        break;
    }
  }
  for (const rider of [...list(weapon.extra)]) extraDamage += diceAverage(rider.dice);
  // A critical's extra dice land on one hit in twenty.
  for (const rider of [...list(weapon.critExtra)]) extraDamage += diceAverage(rider.dice) / 20;
  const bane = (weapon.bonusVs ?? null) as Data | null;
  const skill = (checks.skillBonus ?? {}) as Record<string, unknown>;
  checkBonus += num(checks.bonus) * 3 + Object.values(skill).reduce<number>((sum, value) => sum + num(value), 0) + (Array.isArray(checks.advantage) ? checks.advantage.length * 5 : 0) + list(checks.riders).length * 2;
  const chargeMax = typeof charges.max === "number" ? charges.max : diceAverage(charges.max);
  const spellCharges = spells.reduce((sum, spell) => Math.max(sum, num(spell.charges)), 0);
  const read: ItemRead = {
    rarity: rarityOf(data.rarity),
    weaponBonus: num(weapon.bonus) + (bane ? num(bane.bonus) / 2 : 0),
    armorBonus: num(armor.bonus) + (armor.critProof ? 1 : 0) + num(armor.rangedAc) / 2,
    acBonus,
    saveBonus,
    extraDamage: Math.round(extraDamage * 10) / 10,
    onHitConditions: list(weapon.onHit).length + (weapon.finish ? 1 : 0),
    resistances,
    immunities,
    abilityRaise,
    movement,
    spellBonus,
    spellLevel: Math.max(
      spells.reduce((top, spell) => Math.max(top, num(spell.maxLevel) || num(spell.level)), 0),
      actionBaselines ? actionSpellLevel(readActions(data.actions, actionBaselines)) : 0,
    ),
    charges: Math.max(chargeMax, spellCharges),
    checks: checkBonus,
    heal: diceAverage(data.heals),
    attunement: data.requiresAttunement === true,
    consumable: Boolean(data.heals || data.whenUsed || data.scrollSpell) || CONSUMABLE.test(name),
    weighed: false,
  };
  read.weighed = itemParts(read).slice(0, ITEM_WEIGHED).some((value) => value > 0);
  return read;
}

// The parts a rarity is read from, in the order the fit holds them; the
// last two only shift a read, they weigh nothing alone.
export const ITEM_PARTS = [
  "weaponBonus", "armorBonus", "acBonus", "saveBonus", "extraDamage", "onHitConditions", "resistances", "immunities",
  "abilityRaise", "movement", "spellBonus", "spellLevel", "charges", "checks", "heal", "attunement", "consumable",
] as const;
const ITEM_WEIGHED = ITEM_PARTS.length - 2;

export function itemParts(read: ItemRead): number[] {
  return [
    read.weaponBonus,
    read.armorBonus,
    read.acBonus,
    read.saveBonus,
    Math.log1p(read.extraDamage),
    read.onHitConditions,
    read.resistances,
    Math.log1p(read.immunities),
    Math.log1p(read.abilityRaise),
    read.movement,
    read.spellBonus,
    read.spellLevel,
    Math.log1p(read.charges),
    Math.log1p(read.checks),
    Math.log1p(read.heal),
    read.attunement ? 1 : 0,
    read.consumable ? 1 : 0,
  ];
}

// ---- the comparison sets ----

export type ItemRarityBaseline = {
  n: number;
  weaponBonus: Spread;
  armorBonus: Spread;
  extraDamage: Spread;
  charges: Spread;
  spellLevel: Spread;
  heal: Spread;
  attunement: number;
};

export type ItemBaselines = {
  source: string;
  rarities: Record<Rarity, ItemRarityBaseline>;
  fit: LinearFit;
};

const positive = (values: number[]) => values.filter((value) => value > 0);

type Row = { name: string; data: Data };

// A row whose rarity depends on its version ("uncommon (+1), rare (+2), or
// very rare (+3)": the SRD's Weapon, +1, +2, or +3 and its Wand of the War
// Mage) is one row for each version, its bonus where the item carries it.
// Left out, the comparison set had no +N weapon at all.
export function versionRows(row: Row): Row[] {
  const versions = [...String(row.data.rarity ?? "").matchAll(/([a-z][a-z ]*?)\s*\(\+(\d)\)/gi)].map((match) => ({ rarity: rarityOf(match[1].replace(/^(?:or|and)\s+/i, "")), bonus: Number(match[2]) }));
  if (!versions.length || versions.some((version) => !version.rarity)) return [row];
  return versions.map(({ rarity, bonus }) => {
    const data: Data = { ...row.data, rarity };
    if (row.data.weapon || /\bweapon\b/i.test(row.name)) data.weaponRiders = { ...((row.data.weaponRiders as Data) ?? {}), bonus };
    else if (row.data.armor) data.armorRiders = { ...((row.data.armorRiders as Data) ?? {}), bonus };
    else data.effects = list(row.data.effects).map((effect) => (effect.kind === "spell_attack_bonus" ? { ...effect, amount: bonus } : effect));
    return { name: row.name, data };
  });
}

// SRD 5.1's own magic weapons, armour and shields by their bonus, as the
// engine prices them (src/lib/srd/magic-item-value.ts): the anchor every +N
// a workshop item carries is read against, whether or not a book in the
// pack prints that row.
export function bonusAnchorRows(): Row[] {
  const rows: Row[] = [];
  for (const kind of ["weapon", "armor", "shield"] as const) {
    for (const bonus of [1, 2, 3]) {
      const rarity = bonusItemValue(kind, bonus)?.rarity ?? "legendary";
      const riders = kind === "weapon" ? { weaponRiders: { bonus } } : { armorRiders: { bonus } };
      rows.push({ name: `${kind} +${bonus}`, data: { rarity, itemKind: "magic_item", ...riders } });
    }
  }
  return rows;
}

export function buildItemBaselines(rows: Row[], source: string): ItemBaselines {
  const reads = [...rows.flatMap(versionRows), ...bonusAnchorRows()].map((row) => readItem(row.data, row.name)).filter((read) => read.weighed && read.rarity);
  const rarities = {} as Record<Rarity, ItemRarityBaseline>;
  for (const rarity of RARITIES) {
    const at = reads.filter((read) => read.rarity === rarity);
    rarities[rarity] = {
      n: at.length,
      weaponBonus: spreadOf(positive(at.map((read) => read.weaponBonus))),
      armorBonus: spreadOf(positive(at.map((read) => read.armorBonus))),
      extraDamage: spreadOf(positive(at.map((read) => read.extraDamage))),
      charges: spreadOf(positive(at.map((read) => read.charges))),
      spellLevel: spreadOf(positive(at.map((read) => read.spellLevel))),
      heal: spreadOf(positive(at.map((read) => read.heal))),
      attunement: shareOf(at.map((read) => read.attunement)),
    };
  }
  // A Staff of the Magi's rarity pays for its spells and hardly for its +2: in
  // the fit, such rows pulled the weight of every weapon's bonus down until a
  // plain +3 sword read as rare. They stay in the spreads above.
  const fitted = reads.filter((read) => !(read.weaponBonus > 0 && read.spellLevel > 0));
  const fit = fitLinear(fitted.map(itemParts), fitted.map((read) => RARITIES.indexOf(read.rarity!)), 1, true);
  return { source, rarities, fit };
}

export function itemReading(read: ItemRead, baselines: ItemBaselines): { step: number; pushes: number[] } | null {
  if (!read.weighed) return null;
  const { value, pushes } = predict(baselines.fit, itemParts(read));
  return { step: Math.max(0, Math.min(RARITIES.length - 1, value)), pushes };
}

export function itemReadRarity(read: ItemRead, baselines: ItemBaselines): Rarity | null {
  const reading = itemReading(read, baselines);
  return reading ? RARITIES[Math.round(reading.step)] : null;
}

// The price band a rarity reads as, in gold pieces: from just past the
// rarity below to the top of its own (src/lib/srd/magic-item-value.ts, the
// 2014 rules' value bands, numbers only), halved for something used up. A
// legendary item has no price and is never for sale.
export function priceBand(rarity: Rarity, consumable: boolean): { low: number; high: number } | null {
  if (rarity === "legendary") return null;
  const tops = [RARITY_VALUE_GP.common, RARITY_VALUE_GP.uncommon, RARITY_VALUE_GP.rare, RARITY_VALUE_GP["very rare"]];
  const index = RARITIES.indexOf(rarity);
  const low = index === 0 ? 50 : tops[index - 1] + 1;
  const high = tops[index];
  const scale = consumable ? 0.5 : 1;
  return { low: Math.round(low * scale), high: Math.round(high * scale) };
}

// ---- the readout ----

const RARITY_WORD = (t: T, rarity: Rarity) =>
  ({ common: t("common"), uncommon: t("uncommon"), rare: t("rare"), "very rare": t("very rare"), legendary: t("legendary") })[rarity];

function numberFactor(id: string, label: string, value: number, spread: Spread, unit: (value: number) => string = shown): BalanceFactor {
  const verdict = verdictOf(value, spread);
  return {
    id,
    label,
    value: unit(value),
    median: spread.n ? unit(spread.median) : "",
    range: spread.n >= 3 ? `${unit(spread.low)} - ${unit(spread.high)}` : "",
    verdict,
    ...(spread.n >= 3 ? { bar: barFor(value, spread) } : {}),
  };
}

const PART_LABEL = (t: T): Record<(typeof ITEM_PARTS)[number], string> => ({
  weaponBonus: t("Bonus to attack and damage"),
  armorBonus: t("Bonus to its armour class"),
  acBonus: t("Armour class it adds"),
  saveBonus: t("Bonus to saving throws"),
  extraDamage: t("Extra damage on a hit"),
  onHitConditions: t("Conditions a hit can leave"),
  resistances: t("Damage it resists"),
  immunities: t("Immunities"),
  abilityRaise: t("Ability score it raises"),
  movement: t("Movement it grants"),
  spellBonus: t("Bonus to spell attacks and DCs"),
  spellLevel: t("Highest spell it casts"),
  charges: t("Charges"),
  checks: t("Bonus to checks"),
  heal: t("Healing"),
  attunement: t("Needs attunement"),
  consumable: t("Used up"),
});

export function adviseItem(data: Data, name: string, baselines: ItemBaselines, t: T = enT, spells?: SpellBaselines): BalanceAdvice {
  const read = readItem(data, name, spells);
  const labels = PART_LABEL(t);
  const stated = read.rarity;
  const base = stated ? baselines.rarities[stated] : null;
  const reading = itemReading(read, baselines);
  const factors: BalanceFactor[] = [];
  const spreadFor: Partial<Record<(typeof ITEM_PARTS)[number], Spread>> = base
    ? { weaponBonus: base.weaponBonus, armorBonus: base.armorBonus, extraDamage: base.extraDamage, charges: base.charges, spellLevel: base.spellLevel, heal: base.heal }
    : {};
  ITEM_PARTS.forEach((part, index) => {
    const value = read[part];
    const has = typeof value === "boolean" ? value : value > 0;
    if (!has && part !== "attunement") return;
    const push = reading ? Math.round(reading.pushes[index] * 10) / 10 : undefined;
    if (part === "attunement") {
      factors.push({
        id: part,
        label: labels[part],
        value: read.attunement ? t("yes") : t("no"),
        median: base ? t("{share} of them", { share: `${Math.round(base.attunement * 100)}%` }) : "",
        range: "",
        verdict: !read.attunement && base && base.attunement > 0.6 && reading && reading.step >= 2 ? "high" : "typical",
        ...(push !== undefined ? { push } : {}),
      });
      return;
    }
    if (typeof value === "boolean") {
      factors.push({ id: part, label: labels[part], value: t("yes"), median: "", range: "", verdict: "typical", ...(push !== undefined ? { push } : {}) });
      return;
    }
    const spread = spreadFor[part];
    const factor = spread ? numberFactor(part, labels[part], value, spread) : { id: part, label: labels[part], value: shown(value), median: "", range: "", verdict: "none" as const };
    factors.push({ ...factor, ...(push !== undefined ? { push } : {}) });
  });

  const basis = stated && base
    ? t("The {count} {rarity} magic items in {source} the table runs by their numbers.", { count: base.n, rarity: RARITY_WORD(t, stated), source: baselines.source })
    : t("The magic items in {source} the table runs by their numbers.", { source: baselines.source });
  const suggestions: string[] = [];
  if (!reading) {
    return {
      read: t("Nothing here is a bonus, a die or an effect the table runs, so there is no rarity to read: what it does lives in its words. Give it a bonus, a rider, charges or an effect below, and it is weighed."),
      tone: "unread",
      basis,
      factors,
      suggestions,
    };
  }
  const rarity = RARITIES[Math.round(reading.step)];
  const band = priceBand(rarity, read.consumable);
  const price = band ? t("about {low} to {high} gp", { low: band.low.toLocaleString("en"), high: band.high.toLocaleString("en") }) : t("no price: never for sale");
  for (const factor of factors) {
    if (factor.verdict !== "high") continue;
    if (factor.id === "attunement") suggestions.push(t("Most items this strong ask for attunement: ask for it, so a character carries only a few."));
    else if (factor.id === "weaponBonus" || factor.id === "armorBonus") suggestions.push(t("The bonus is past what items of its rarity give: lower it, or raise the rarity."));
    else if (factor.id === "extraDamage") suggestions.push(t("The extra damage is past what items of its rarity add: about {median} is usual.", { median: shown(spreadFor.extraDamage?.median ?? 0) }));
    else if (factor.id === "charges") suggestions.push(t("It holds more charges than most items of its rarity: about {median} is usual.", { median: shown(spreadFor.charges?.median ?? 0) }));
    else if (factor.id === "spellLevel") suggestions.push(t("It casts a higher spell than most items of its rarity: pick a lower one, or raise the rarity."));
    else if (factor.id === "heal") suggestions.push(t("It heals more than most items of its rarity: about {median} is usual.", { median: shown(spreadFor.heal?.median ?? 0) }));
  }
  if (!stated) {
    return {
      read: t("Reads as {rarity}, worth {price}. Set its rarity to match, or change it and see the read move.", { rarity: RARITY_WORD(t, rarity), price }),
      tone: "typical",
      basis,
      factors,
      suggestions,
    };
  }
  const own = RARITIES.indexOf(stated);
  const at = Math.round(reading.step);
  if (at === own) {
    return {
      read: t("Reads as {rarity}, as it is marked, worth {price}.", { rarity: RARITY_WORD(t, rarity), price }),
      tone: reading.step > own + 0.3 ? "strong" : reading.step < own - 0.3 ? "under" : "typical",
      basis,
      factors,
      suggestions,
    };
  }
  if (at > own && !suggestions.length) suggestions.push(t("Mark it {rarity}, or take away a bonus or an effect.", { rarity: RARITY_WORD(t, rarity) }));
  if (at < own && !suggestions.length) suggestions.push(t("Mark it {rarity}, or give it more to do.", { rarity: RARITY_WORD(t, rarity) }));
  return {
    read: t("Reads as {rarity}, worth {price}, though it is marked {own}.", { rarity: RARITY_WORD(t, rarity), price, own: RARITY_WORD(t, stated) }),
    tone: at > own ? "over" : "under",
    basis,
    factors,
    suggestions,
  };
}
