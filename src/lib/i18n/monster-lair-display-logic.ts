import type { HandCard } from "@/lib/battlemap/hand-core";
import type { MonsterHandEnemy } from "@/lib/battlemap/monster-hand-parts";
import { lairCard } from "@/lib/battlemap/monster-hand-legendary";
import { conditionWord } from "@/lib/battlemap/hand-display";
import { lairHolderRefusal, lairRepeatRefusal } from "@/lib/dm/lair-logic";
import { incapacitatedBy } from "@/lib/dm/condition-logic";
import { parseRulesBlocks, stripMarkdown } from "@/lib/help/rules-text";
import { ruTables, type PrintedAbilityTranslations } from "./ru-tables";
import { translate } from "./translate";

type Owner = PrintedAbilityTranslations[string];
export type LairDisplayOption = { line: string; russian: string };

// Every pointer was checked against the exact published English option and
// its same-owner parent. Only compiled catalog text is formatted here.
export function publishedLairText(owner: Owner | undefined, line: string): string | undefined {
  const pointer = owner?.lairOptions?.[line];
  if (!owner || !pointer) return undefined;
  const description = pointer.source === "description" ? ruTables()?.creatureDescriptions?.[pointer.key] : undefined;
  if (description && description.sourceName !== owner.sourceName) return undefined;
  const text = pointer.source === "ability" ? owner.abilities[pointer.key]?.desc : description?.russian;
  if (!text) return undefined;
  const body = pointer.sourceFormat === "flat-list-separators" ? text.replaceAll(" - ", "\n- ") : text;
  const block = parseRulesBlocks(body)[pointer.block];
  return block?.kind === "list" ? block.items[pointer.item] : undefined;
}

export function monsterLairCardDisplay(card: HandCard, enemy: MonsterHandEnemy, owner: Owner | undefined, alternatives: LairDisplayOption[]): HandCard {
  if (card.intent.card !== "monster" || card.intent.action !== "lair") return card;
  const number = card.intent.lair?.number;
  const options = enemy.actions?.lair?.filter(option => option.number === number) ?? [];
  if (options.length !== 1) return card;
  const option = options[0];
  const t = (key: string, vars?: Record<string, string | number>) => translate("ru", key, vars);
  const expected = lairCard(enemy, option, t);
  // Current cards are built in one place. Reject any edited face, numeric
  // field, number or intent before showing a published paragraph over it.
  if (!Object.entries(expected).every(([key, value]) => key === "icon"
    || JSON.stringify((card as unknown as Record<string, unknown>)[key]) === JSON.stringify(value))) return card;
  const words = publishedLairText(owner, option.line);
  const presentationT = (key: string, vars?: Record<string, string | number>) => translate("ru", key, {
    ...vars, ...(key === "Set {list} on each who failed from the console." ? { context: "table.hand.monster.lairExtraConditions" }
      : key === "Pick everyone caught in it." ? { context: "table.hand.monster.lairTargets" } : {}),
  });
  const save = option.save ? { ...option.save, laid: option.save.laid.map(value => `«${conditionWord(value, t, "ru")}»`) } : undefined;
  const presentation = lairCard(enemy, { ...option, line: words ? stripMarkdown(words) : option.line, ...(save ? { save } : {}) }, presentationT);
  const shown = words ? { ...card, name: presentation.name, rules: presentation.rules, description: words }
    : presentation.rules !== card.rules ? { ...card, rules: presentation.rules } : card;
  if (!card.disabled || option.refusal !== card.disabled) return shown;
  const context = "table.hand.monster.lairRefusal";
  const holder = lairHolderRefusal({ id: enemy.id, displayName: enemy.name, status: enemy.status, conditions: enemy.conditions, stats: { traits: [] } });
  if (holder === card.disabled) {
    const condition = incapacitatedBy(enemy.conditions);
    const disabledLabel = condition
      ? t("{name}: {condition} prevents lair actions until it ends.", { name: enemy.name, condition: conditionWord(condition, t, "ru"), context })
      : t("{name}: status {status}. Lair actions are unavailable.", { name: enemy.name, status: translate("ru", enemy.status, { context: "table.hand.monster.actionRefusal" }), context });
    return { ...shown, disabledLabel };
  }
  const repeated = lairRepeatRefusal(alternatives.map(option => option.line), option.line, { lairLast: option.line, lairUsedRound: 1 }, 2, true);
  if (repeated === card.disabled) {
    const remaining = alternatives.filter(other => other.line !== option.line).map(other => stripMarkdown(other.russian)).join(" ");
    return { ...shown, disabledLabel: t("The lair cannot use the same effect two rounds in a row; it used this one last round. Choose another: {options}", { options: remaining, context }) };
  }
  return shown;
}
