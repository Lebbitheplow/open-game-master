import type { EnemyAttack } from "@/lib/bestiary/statblock";
import type { PublicEnemyAttack } from "@/lib/dm/enemy-actions-view";
import type { OnHitRider } from "@/lib/bestiary/attack-text";

// The canonical English facts of one attack, shared by the server's view
// and the display's exact-source comparison. No locale, database or rules
// changes: the routines and state remain in enemy-actions-view.ts.
function attackRange(attack: EnemyAttack): string {
  const reach = `${attack.reach ?? 5} ft`;
  const range = attack.range ? `${attack.range.normal}/${attack.range.long} ft` : "";
  const mode = attack.mode ?? (attack.range && !attack.reach ? "ranged" : "melee");
  if (mode === "ranged") return range || reach;
  if (mode === "both" && range) return `${reach} / ${range}`;
  return reach;
}

export function enemyOnHitLine(rider: OnHitRider | undefined): string | undefined {
  if (!rider) return undefined;
  const parts = [
    rider.condition ? (rider.save && rider.dc ? `${rider.condition} on a failed ${rider.save.toUpperCase()} ${rider.dc}` : rider.condition) : "",
    rider.alsoCondition ?? "",
    rider.unconsciousFailBy ? `unconscious too on a fail by ${rider.unconsciousFailBy}` : "",
    rider.unconsciousAtMost ? `unconscious too on ${rider.unconsciousAtMost} or lower` : "",
    rider.damage ? `${rider.damage} ${rider.damageType ?? ""}`.trim() : "",
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : undefined;
}

export function enemyAttackFacts(attack: EnemyAttack): Omit<PublicEnemyAttack, "swings"> {
  const onHit = enemyOnHitLine(attack.onHit);
  return {
    name: attack.name,
    toHit: attack.toHit,
    damage: attack.damage,
    type: attack.type,
    range: attackRange(attack),
    melee: (attack.mode ?? (attack.range && !attack.reach ? "ranged" : "melee")) !== "ranged",
    ...(attack.spellAttack ? { spellAttack: true } : {}),
    ...(onHit ? { onHit } : {}),
  };
}
