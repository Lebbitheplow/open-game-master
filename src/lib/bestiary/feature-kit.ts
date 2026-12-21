import type { EnemyAttack, EnemyStats, SaveAbility } from "@/lib/bestiary/statblock";
import type { MonsterAbility } from "@/lib/dm/monster-abilities";
import { proficiencyForCr } from "@/lib/srd/creature-drain-logic";
import { textKey } from "@/lib/language/text-logic";
import { actionMech, actionStrike, type ActionNumberAbility, type FeatureAction } from "@/lib/srd/feature-actions";

// A workshop feature's actions (src/lib/srd/feature-actions.ts) taken by a
// bestiary creature: each written into the block as the attack or the
// special action a stat block holds, at the creature's own numbers (its
// scores and the proficiency bonus of its challenge rating, SRD 5.1), so the
// table plays it as it plays the creature's other actions (enemy_attack,
// cast_at_player, aoe_damage with enemyAbility, the GM's monster cards) and
// the author may still edit every number. The pick writes ordinary rows, as
// the bestiary's kit does (kit.ts): no second resolver, no new tool.
//
// What a stat block cannot hold is said, never dropped in silence: healing,
// help for allies, a summoning, a cure, a reaction, a strike with a wielded
// weapon, damage with no roll. Pure and client-safe.

export type KitLeft = { action: string; why: string };
export type KitRows = { attacks: EnemyAttack[]; specials: MonsterAbility[]; traits: string[]; left: KitLeft[]; taken: string[] };

const SAVE_WORDS: Record<SaveAbility, string> = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };

const modOf = (score: number | undefined) => Math.floor(((score ?? 10) - 10) / 2);

// The creature's modifier for an ability an action names; "spell" is its
// spellcasting ability, else the best of its mental scores.
function creatureMod(stats: EnemyStats, ability: ActionNumberAbility): number {
  const scores = stats.abilities ?? {};
  if (ability !== "spell") return modOf(scores[ability]);
  const cast = stats.spellcasting?.ability;
  return cast ? modOf(scores[cast]) : Math.max(modOf(scores.int), modOf(scores.wis), modOf(scores.cha));
}

const withMod = (dice: string, mod: number) => (mod ? `${dice}${mod > 0 ? "+" : ""}${mod}` : dice);

// An area as a stat block prints it, which the area tools read back
// (src/lib/dm/aoe-shape.ts abilityAreaShape, area-shape.ts).
function areaWords(action: FeatureAction): string | null {
  if (action.target.kind !== "area") return null;
  const { shape, feet } = action.target;
  return shape === "sphere" || shape === "cylinder" ? `${feet}-foot-radius ${shape}` : `${feet}-foot ${shape}`;
}

function leftOver(action: FeatureAction): string | null {
  const mech = actionMech(action);
  if (action.activation === "reaction") return "a reaction: a stat block answers with the reactions the engine runs for creatures";
  if (action.activation === "minute" || action.activation === "hour") return "it takes longer than a turn";
  if (mech.resolution === "summon") return "a summoning: a creature's allies are placed in the fight itself";
  if (mech.resolution === "heal" || mech.resolution === "buff" || mech.resolution === "utility") return "it heals or helps: a stat block's actions are made against its foes";
  if (actionStrike(action) === "wielded") return "a strike with a wielded weapon: a stat block's weapons are its own attacks, so add the riders to one of them";
  if (mech.resolution === "auto") return "damage with no attack roll or save, which a stat block's actions always have";
  if (mech.resolution === "attack" && !mech.dice) return "an attack that deals no damage";
  return null;
}

// The rows one feature's actions make for this creature, and what stays out.
export function featureKitRows(stats: EnemyStats, actions: readonly FeatureAction[]): KitRows {
  const out: KitRows = { attacks: [], specials: [], traits: [], left: [], taken: [] };
  const pb = proficiencyForCr(stats.cr);
  for (const action of actions) {
    const why = leftOver(action);
    if (why) {
      out.left.push({ action: action.name, why });
      continue;
    }
    const mech = actionMech(action);
    const damage = action.steps.find((step) => step.kind === "damage");
    const dice = damage && damage.kind === "damage" ? withMod(damage.dice, damage.addAbility ? creatureMod(stats, damage.addAbility) : 0) : undefined;
    // A use, points or a slot: once a fight, as a block's "1/Day" is.
    const limited = action.cost.kind !== "none" ? { perDay: 1 } : {};
    if (mech.resolution === "attack") {
      const attack = action.steps.find((step) => step.kind === "attack");
      if (!attack || attack.kind !== "attack" || !dice) continue;
      const toHit = creatureMod(stats, attack.ability) + (attack.proficient || attack.ability === "spell" ? pb : 0);
      out.attacks.push({
        name: action.name,
        toHit,
        damage: dice,
        type: mech.damageType ?? "bludgeoning",
        mode: attack.reach,
        ...(attack.style === "spell" ? { spellAttack: true } : {}),
        ...(attack.reach === "melee" ? { reach: action.range.kind === "feet" ? Math.max(5, action.range.feet) : 5 } : { range: { normal: action.range.kind === "feet" ? action.range.feet : 30, long: action.range.kind === "feet" ? action.range.feet : 30 } }),
        ...(mech.condition ? { onHit: { condition: mech.condition.name, rounds: mech.condition.rounds } } : {}),
        ...(action.activation === "bonus" ? { bonusAction: true } : {}),
      });
      if (mech.riders) out.left.push({ action: action.name, why: "its push or pull: a creature's hit moves nobody" });
      out.taken.push(action.name);
      continue;
    }
    const save = action.steps.find((step) => step.kind === "save");
    if (!save || save.kind !== "save" || !mech.save) continue;
    const dc = "fixed" in save.dc ? save.dc.fixed : save.dc.from === "spell" && stats.spellcasting?.dc ? stats.spellcasting.dc : 8 + pb + creatureMod(stats, save.dc.from);
    out.specials.push({
      name: action.name,
      save: mech.save as SaveAbility,
      dc,
      ...(dice ? { damage: dice, damageType: mech.damageType ?? "force", halfOnSave: mech.halfOnSave === true } : {}),
      ...(mech.condition ? { condition: mech.condition.name, rounds: mech.condition.rounds, ...(mech.condition.saveEnds ? { repeatSave: true } : {}) } : {}),
      ...limited,
      ...(action.activation === "bonus" ? { bonusAction: true } : {}),
    });
    const area = areaWords(action);
    const said = [area ? `${area}` : "one creature", `DC ${dc} ${SAVE_WORDS[mech.save as SaveAbility]} save`, dice ? `${dice} ${mech.damageType ?? ""}`.trim() : null, mech.condition ? mech.condition.name : null].filter(Boolean).join(", ");
    out.traits.push(`Action: ${action.name}${action.cost.kind !== "none" ? " (1/Day)" : ""}. ${said}.`);
    if (mech.riders) out.left.push({ action: action.name, why: "its push or pull: a creature's save moves nobody" });
    out.taken.push(action.name);
  }
  return out;
}

// The block with the rows written in: an attack, a special or a trait line of
// the same name is replaced, so taking a feature again refreshes it.
export function withFeatureKit(stats: EnemyStats, rows: KitRows): EnemyStats {
  const names = new Set(rows.taken.map(textKey));
  const named = (line: string) => textKey(line.replace(/^Action:\s*/i, "").split(/[.(]/)[0] ?? "");
  return {
    ...stats,
    attacks: [...stats.attacks.filter((attack) => !names.has(textKey(attack.name))), ...rows.attacks],
    specials: [...(stats.specials ?? []).filter((special) => !names.has(textKey(special.name))), ...rows.specials],
    traits: [...stats.traits.filter((line) => !names.has(named(line))), ...rows.traits],
  };
}
