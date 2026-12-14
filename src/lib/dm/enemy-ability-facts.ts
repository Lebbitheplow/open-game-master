import type { MonsterAbility } from "@/lib/dm/monster-abilities";
import type { PublicEnemyAbility } from "@/lib/dm/enemy-actions-view";

// The server and source-qualified display compare exactly the same canonical
// facts. These unchanged formatters carry no locale, state or database access.
export function enemyAbilityResource(ability: MonsterAbility): string {
  // Two breaths share the one recharge their entry prints.
  const shared = ability.group ? `, shared as ${ability.group}` : "";
  if (ability.recharge) {
    return `${ability.recharge === 6 ? "Recharge 6" : `Recharge ${ability.recharge}-6`}${shared}`;
  }
  if (ability.perDay) {
    return `${ability.perDay}/${ability.perRest ? "rest" : "day"}${shared}`;
  }
  if (ability.perRest || ability.rechargeSpecial) {
    return `Once a fight${shared}`;
  }
  if (ability.oncePer) {
    return `Once a ${ability.oncePer}`;
  }
  if (ability.partOf) {
    return `With ${ability.partOf}`;
  }
  return "";
}

export function enemyAbilityFacts(ability: MonsterAbility): Omit<PublicEnemyAbility, "resource" | "refusal"> {
  return {
    name: ability.name,
    save: ability.save as string,
    dc: ability.dc as number,
    ...(ability.damage ? { damage: ability.damage } : {}),
    ...(ability.damageType ? { damageType: ability.damageType } : {}),
    ...(ability.halfOnSave !== undefined ? { halfOnSave: ability.halfOnSave } : {}),
    ...(ability.condition ? { condition: ability.condition } : {}),
    ...(ability.rounds ? { rounds: ability.rounds } : {}),
  };
}
