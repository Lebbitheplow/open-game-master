import type { PrintedBlock } from "@/lib/bestiary/printed-block";
import { monsterSectionLine } from "@/lib/bestiary/section-line";
import { legendaryProfile } from "@/lib/dm/legendary-logic";

export type EnemyActionRules = Pick<PrintedBlock, "legendary" | "source"> & { generatedAttack?: true; lair?: string[] };

// Optional browser display data, never an engine command or model prompt.
// Both the complete stored rule and its actual compact line must agree.
// Edited or absent compact lines cannot borrow a published rule's prose.
export function enemyActionRules(stats: { traits: string[]; attacks?: readonly unknown[]; printed?: PrintedBlock; lairOptions?: string[] }): EnemyActionRules | undefined {
  const printed = stats.printed;
  // The engine supplies a CR-based Strike only when the stored attacks are
  // empty. Carry provenance to its display, never guessed CR-based numbers.
  const generatedAttack = Array.isArray(stats.attacks) && stats.attacks.length === 0;
  const legendary = printed?.legendary.filter(rule => {
    const line = monsterSectionLine(rule.name, rule.desc, "Legendary action");
    return line !== null && stats.traits.filter(actual => actual === line).length === 1;
  }) ?? [];
  // Repeat refusals list alternatives across the whole encounter, including
  // creatures whose own card is presently unavailable. Keep that context in
  // the opt-in DM display projection rather than guessing from error prose.
  const lair = [...(legendaryProfile(stats)?.lairActions ?? []), ...(stats.lairOptions ?? [])];
  return legendary.length || generatedAttack || lair.length ? { legendary, ...(printed?.source ? { source: printed.source } : {}), ...(generatedAttack ? { generatedAttack: true } : {}), ...(lair.length ? { lair } : {}) } : undefined;
}
