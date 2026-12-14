import { canEnemyAct } from "@/lib/dm/can-act";
import { incapacitatedBy } from "@/lib/dm/condition-logic";
import { spellTurnHold } from "@/lib/srd/condition-effect-queries";
import { ENEMY_TAKE_ACTIONS, spentOnSentence } from "@/lib/dm/enemy-turn-logic";
import { conditionWord } from "@/lib/battlemap/hand-display";
import { abilityDisplayName } from "./game-terms-logic";
import { translate, type Locale } from "./translate";

type Enemy = { id: string; name: string; status: string; conditions: string[] };

// Only the typed public enemy-action refusal reaches here. Exact engine
// witnesses protect authored notes, punctuation and names from translation.
export function monsterActionRefusalDisplay(reason: string | null | undefined, enemy: Enemy, locale: Locale): string | undefined {
  if (locale !== "ru" || !reason) return undefined;
  const t = (key: string, vars?: Record<string, string | number>) => translate(locale, key, { ...vars, context: "table.hand.monster.actionRefusal" });
  const status = enemy.status === "dead" || enemy.status === "fled" ? enemy.status : "alive";
  const allowed = canEnemyAct({ enemy: { id: enemy.id, displayName: enemy.name, status, conditions: enemy.conditions }, encounter: null, kind: "action" });
  if (!allowed.ok && allowed.error === reason) {
    if (allowed.reason === "dead") return t("{name}: status {status}. Actions are unavailable.", { name: enemy.name, status: t(status) });
    const condition = incapacitatedBy(enemy.conditions);
    if (condition) return t("{name}: {condition} prevents actions until it ends.", { name: enemy.name, condition: conditionWord(condition, (key, vars) => translate(locale, key, vars), locale) });
    const held = spellTurnHold(enemy.conditions, "action");
    if (held) return t("{name}: {condition} takes away its action this turn.", { name: enemy.name, condition: abilityDisplayName(held, locale) });
  }
  if (reason === `${enemy.name} is surprised and does nothing in the first round. It acts from round 2.`) {
    return t("{name} is surprised and does nothing in the first round. It acts from round 2.", { name: enemy.name });
  }
  if (reason === `Initiative is still being rolled, so ${enemy.name} cannot act yet. Roll initiative for every character first.`) {
    return t("Initiative is still being rolled, so {name} cannot {what} yet. Roll initiative for every character first.", { name: enemy.name, what: translate(locale, "act") });
  }
  for (const action of ENEMY_TAKE_ACTIONS) {
    if (reason !== spentOnSentence(enemy.name, action)) continue;
    const label = translate(locale, action[0].toUpperCase() + action.slice(1));
    return t("{name}: its action was spent on {action}. It cannot attack with it, but can still move or use a bonus action or reaction.", { name: enemy.name, action: label });
  }
  const prefix = `${enemy.name} has already taken its action this round (round `;
  const suffix = "). It acts again next round; legendary actions and reactions are separate.";
  if (reason.startsWith(prefix) && reason.endsWith(suffix)) {
    const round = reason.slice(prefix.length, -suffix.length);
    if (/^[1-9]\d*$/.test(round)) return t("{name} has already taken its action in round {round}. It acts again next round; legendary actions and reactions are separate.", { name: enemy.name, round });
  }
  return undefined;
}
