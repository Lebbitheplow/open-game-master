import type { EnemyAttack, EnemyStats } from "@/lib/bestiary/statblock";
import { deriveHand, FRESH_TURN } from "@/lib/battlemap/hand";
import { attacksAllowed } from "@/lib/battlemap/hand-core";
import { bakedSpellDamage, bakedSpellMech } from "@/lib/content/baked-spells";
import { castingAbilityMod } from "@/lib/dm/heal-bonus";
import { legendaryProfile, legendaryPurchase } from "@/lib/dm/legendary-logic";
import { computeSheetDerived } from "@/lib/srd";
import { combatRiders } from "@/lib/srd/feature-effects";
import { rageDamageBonus } from "@/lib/srd/class-resources";
import { spellMechFor } from "@/lib/srd/spell-mechanics";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// The fight simulator's view of a hero and of a foe (fight-sim-logic.ts):
// the numbers a turn is played with, read once before the fights start.
//
// A hero's numbers are its Hand's (src/lib/battlemap/hand.ts): the to-hit
// and damage on each weapon card, each spell card's slot, save and dice, as
// a player at the table would be dealt them. Nothing here works out an
// attack bonus or a spell's dice again. A foe's are its stat block as the
// engine resolves it (src/lib/bestiary/statblock.ts EnemyStats).
//
// What a kit leaves out the simulator cannot play: spells that neither
// deal damage nor heal (Bless, Hold Person, Sleep, summons), reactions,
// movement and cover. The readout says so (FightSimReadout.tsx).
//
// Pure: no database.

export type Ability = "str" | "dex" | "con" | "int" | "wis" | "cha";

const ABILITIES: readonly Ability[] = ["str", "dex", "con", "int", "wis", "cha"];

export type HeroAttack = { name: string; toHit: number; damage: string; type: string; magical: boolean; melee: boolean };

// A damaging spell: an attack roll, a save, or a hit with neither (Magic
// Missile). `targets`: how many foes it can catch, 1 unless it fills an area.
export type HeroSpell = {
  name: string;
  level: number;
  resolve: "attack" | "save" | "auto";
  toHit: number;
  dc: number;
  save: Ability;
  halfOnSave: boolean;
  damage: string;
  type: string;
  targets: number;
  bonus: boolean;
};

// `targets`: how many creatures one casting heals, from the spell's
// mechanics (Mass Healing Word's six), 1 when they say nothing.
export type HeroHeal = { name: string; level: number; dice: string; bonus: boolean; targets: number };

export type HeroKit = {
  id: string;
  name: string;
  className: string;
  ally: boolean;
  maxHp: number;
  hp: number;
  tempHp: number;
  ac: number;
  initiative: number;
  saves: Record<Ability, number>;
  attacks: HeroAttack[];
  attacksPerAction: number;
  offHand: HeroAttack | null;
  sneakDice: string | null;
  cantrips: HeroSpell[];
  spells: HeroSpell[];
  heals: HeroHeal[];
  // Slots left by level, index 1 to 9 (0 unused).
  slots: number[];
  pact: { level: number; left: number } | null;
  secondWind: { left: number; dice: string } | null;
  actionSurge: number;
  layOnHands: number;
  rage: { left: number; bonus: number } | null;
  // Stands in front: the foes reach a melee hero first.
  front: boolean;
};

// How many foes an area spell catches, at most: enough to reward a blast
// without assuming every foe stands in it.
const AREA_TARGETS = 3;

const left = (pool: { max: number; used: number } | undefined) => (pool ? Math.max(0, pool.max - pool.used) : 0);

// A save as the Hand card prints it ("DEX") or a stat block holds it
// ("dex"): one of six fixed codes, never a name.
const ABILITY_CODES: Record<string, Ability> = { STR: "str", DEX: "dex", CON: "con", INT: "int", WIS: "wis", CHA: "cha", str: "str", dex: "dex", con: "con", int: "int", wis: "wis", cha: "cha" };

function abilityOf(code: string | undefined): Ability {
  return ABILITY_CODES[code ?? ""] ?? "dex";
}

export function heroKit(sheet: CharacterSheet, options: { className?: string; ally?: boolean } = {}): HeroKit {
  const cards = deriveHand(sheet, FRESH_TURN, {});
  const derived = computeSheetDerived(sheet);
  const riders = combatRiders(sheet);
  const attacks: HeroAttack[] = [];
  let offHand: HeroAttack | null = null;
  const cantrips: HeroSpell[] = [];
  const spells: HeroSpell[] = [];
  const heals: HeroHeal[] = [];
  for (const card of cards) {
    if (card.type === "attack" && card.toHit !== null && card.damage) {
      const intent = card.intent as { offHand?: boolean };
      const attack: HeroAttack = {
        name: card.name,
        toHit: card.toHit,
        damage: card.damage,
        type: card.damageType || "bludgeoning",
        // The Hand card does not say whether the weapon is magic, so a
        // foe's resistance to nonmagical blows holds against every weapon.
        magical: false,
        melee: card.melee,
      };
      // The off-hand card is shut until the Attack action is taken, which
      // the simulator does before it swings it.
      if (intent.offHand) {
        offHand = attack;
      } else if (!card.disabled && card.cost === "action") {
        attacks.push(attack);
      }
      continue;
    }
    if (card.disabled || card.intent.card !== "spell") continue;
    const level = card.level ?? 0;
    if (card.heals) {
      const dice = card.damage ?? bakedSpellDamage(card.name, level, sheet.level, Math.max(1, level))?.dice ?? null;
      if (!dice) continue;
      const mod = castingAbilityMod(sheet, card.name, derived.abilityMods) ?? 0;
      const targets = (spellMechFor([card.name]) ?? bakedSpellMech(card.name))?.targets?.count ?? 1;
      heals.push({ name: card.name, level, dice: mod ? `${dice}+${mod}` : dice, bonus: card.cost === "bonus", targets });
      continue;
    }
    if (!card.damage || card.target !== "enemy" || (card.cost !== "action" && card.cost !== "bonus")) continue;
    const mech = spellMechFor([card.name]) ?? bakedSpellMech(card.name);
    const spell: HeroSpell = {
      name: card.name,
      level,
      resolve: card.toHit !== null ? "attack" : card.save ? "save" : "auto",
      toHit: card.toHit ?? 0,
      dc: card.save?.dc ?? 0,
      save: abilityOf(card.save?.ability),
      halfOnSave: mech?.halfOnSave ?? Boolean(card.area),
      damage: card.damage,
      type: card.damageType || "force",
      targets: card.area ? AREA_TARGETS : 1,
      bonus: card.cost === "bonus",
    };
    (level === 0 ? cantrips : spells).push(spell);
  }
  const slots = Array.from({ length: 10 }, (_, level) => (level ? left(sheet.spellcasting?.slots?.[String(level)]) : 0));
  const pact = sheet.spellcasting?.pact ? { level: sheet.spellcasting.pact.level, left: left(sheet.spellcasting.pact) } : null;
  const resources = sheet.resources ?? {};
  const rage = resources.rage ? { left: left(resources.rage), bonus: rageDamageBonus(sheet.level) } : null;
  const best = [...attacks].sort((a, b) => b.toHit - a.toHit)[0];
  return {
    id: sheet.id,
    name: sheet.name,
    className: options.className ?? sheet.class,
    ally: options.ally ?? false,
    maxHp: sheet.maxHp,
    hp: sheet.currentHp,
    tempHp: sheet.tempHp ?? 0,
    ac: sheet.ac,
    initiative: derived.initiative,
    saves: Object.fromEntries(ABILITIES.map((ability) => [ability, derived.saves[ability] ?? 0])) as Record<Ability, number>,
    attacks,
    attacksPerAction: attacksAllowed(sheet),
    offHand,
    sneakDice: riders.sneakAttackDice > 0 ? `${riders.sneakAttackDice}d6` : null,
    cantrips,
    spells,
    heals,
    slots,
    pact,
    secondWind: resources.second_wind ? { left: left(resources.second_wind), dice: `1d10+${sheet.level}` } : null,
    actionSurge: left(resources.action_surge),
    layOnHands: left(resources.lay_on_hands),
    rage,
    front: Boolean(best?.melee) && sheet.ac >= 15,
  };
}

// ---- foes ----

// A save-based blow with a limit (a breath weapon, a spray of spines):
// used when it is ready, on up to two heroes.
export type FoeSpecial = {
  name: string;
  dc: number;
  save: Ability;
  damage: string;
  type: string;
  halfOnSave: boolean;
  // The lowest d6 face that brings it back; null when it has uses instead.
  recharge: number | null;
  uses: number;
};

export type FoeKit = {
  id: string;
  name: string;
  maxHp: number;
  hp: number;
  ac: number;
  initiative: number;
  saves: Record<Ability, number>;
  stats: EnemyStats;
  specials: FoeSpecial[];
  legendary: EnemyAttack | null;
  // How many legendary actions it takes a round, as the table reads them.
  legendaryUses: number;
  regeneration: number;
  // The engine's words for what it shrugs off (damage-logic.ts damageAdjust).
  resist: string;
  immune: string;
  vulnerable: string;
};

// The swing its legendary actions buy, as the table reads them: a
// published block's own legendary attack, else the attack a one-action
// "Legendary action:" line buys (a workshop boss names its best attack so,
// src/lib/bestiary/adjust-logic.ts).
function legendaryOf(stats: EnemyStats): Pick<FoeKit, "legendary" | "legendaryUses"> {
  const profile = legendaryProfile(stats);
  const uses = profile?.actionsPerRound ?? 3;
  if (stats.legendaryAttacks?.[0]) return { legendary: stats.legendaryAttacks[0], legendaryUses: uses };
  for (const action of profile?.actions ?? []) {
    if (action.cost !== 1) continue;
    const bought = legendaryPurchase(stats, action);
    if (bought.kind === "attack") return { legendary: bought.attack, legendaryUses: uses };
  }
  return { legendary: null, legendaryUses: 0 };
}

export function foeKit(id: string, name: string, stats: EnemyStats): FoeKit {
  const saves = Object.fromEntries(
    ABILITIES.map((ability) => {
      const printed = stats.saveMods?.[ability];
      const score = stats.abilities?.[ability];
      return [ability, printed ?? (score === undefined ? 0 : Math.floor((score - 10) / 2))];
    }),
  ) as Record<Ability, number>;
  const specials: FoeSpecial[] = [];
  for (const ability of stats.specials ?? []) {
    if (!ability.damage || !ability.dc || !ability.save || ability.legendaryCost || ability.partOf || ability.bonusAction) continue;
    const limited = ability.recharge || ability.perDay || ability.perRest || ability.rechargeSpecial;
    // An unlimited save ability is the creature's ordinary attack, which
    // its attack list already carries.
    if (!limited) continue;
    specials.push({
      name: ability.name,
      dc: ability.dc,
      save: abilityOf(ability.save),
      damage: ability.damage,
      type: ability.damageType ?? "",
      halfOnSave: ability.halfOnSave ?? true,
      recharge: ability.recharge ?? null,
      uses: ability.recharge ? 1 : (ability.perDay ?? 1),
    });
  }
  return {
    id,
    name,
    maxHp: stats.maxHp,
    hp: stats.maxHp,
    ac: stats.ac,
    initiative: stats.dexMod,
    saves,
    stats,
    specials,
    ...legendaryOf(stats),
    regeneration: stats.regeneration?.amount ?? 0,
    resist: stats.resist ?? "",
    immune: stats.immune ?? "",
    vulnerable: stats.vulnerable ?? "",
  };
}
