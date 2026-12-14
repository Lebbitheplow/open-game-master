import { abilityKey, abilityRefusal, limitKey, type AbilityLedger, type MonsterAbility } from "@/lib/dm/monster-abilities";
import { translate, type Locale } from "./translate";

// Called only after a published ability and every public fact matched. An
// authored error, or a turn-level refusal, must never borrow these words.
// Generate witnesses with the engine itself rather than translating prose.
export function monsterAbilityRefusalDisplay(
  reason: string | null, creature: string, ability: MonsterAbility,
  labels: { name: string; parent?: string; group?: string }, locale: Locale,
): string | undefined {
  if (locale !== "ru" || !reason) return undefined;
  const t = (key: string, vars?: Record<string, string | number>) => translate(locale, key, { ...vars, context: "table.hand.monster.abilityRefusal" });
  const now = { turn: "display-witness", round: 1 };
  const key = limitKey(ability);
  const stamps = ability.partOf ? { [abilityKey(ability.partOf)]: now.turn } : {};
  const witness = (ledger: AbilityLedger) => abilityRefusal(creature, ability, ledger, now)?.error === reason;
  const name = ability.group && labels.group ? `${labels.group} (${labels.name})` : labels.name;
  if (ability.partOf && labels.parent && witness({})) {
    return t("{ability} is the second saving throw of {parent} for {name}. Use {parent} first, on the same turn.", { ability: labels.name, parent: labels.parent, name: creature });
  }
  if (ability.recharge && witness({ stamps, spent: [key] })) {
    return ability.recharge === 6
      ? t("{name}: {ability} has not recharged. Roll a d6 at the start of its turn; a 6 restores it. Choose another action.", { name: creature, ability: name })
      : t("{name}: {ability} has not recharged. Roll a d6 at the start of its turn; {minimum} or higher restores it. Choose another action.", { name: creature, ability: name, minimum: ability.recharge });
  }
  const limit = ability.perDay ?? (ability.perRest || ability.rechargeSpecial ? 1 : 0);
  if (limit && witness({ stamps, uses: { [key]: limit } })) {
    const uses = t("{name}: all uses of {ability} are spent ({count}).", { name: creature, ability: name, count: limit });
    const until = ability.rechargeSpecial
      ? t("The source describes how it returns; the server limits it to one use in this fight. Choose another action.")
      : ability.perRest ? t("It cannot be used again until the creature rests. Choose another action.")
        : t("It cannot be used again today. Choose another action.");
    return `${uses} ${until}`;
  }
  if (ability.oncePer && witness({ stamps: { ...stamps, [key]: ability.oncePer === "round" ? `round ${now.round}` : now.turn } })) {
    return t(ability.oncePer === "turn"
      ? "{name}: {ability} was already used this turn. It can be used once a turn. Choose another action."
      : "{name}: {ability} was already used this round. It can be used once a round. Choose another action.", { name: creature, ability: name });
  }
  return undefined;
}
