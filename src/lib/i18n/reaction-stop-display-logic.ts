import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { PublicEncounter } from "@/lib/db/encounter-view";
import { offTurnReactionCards } from "@/lib/battlemap/hand-react";
import { turnFromEncounter } from "@/lib/battlemap/hand-table";
import { cardDisplayName } from "@/lib/battlemap/hand-display";
import { contentName } from "@/lib/content/names";
import { damageTypeWord } from "@/lib/dm/damage-logic";
import { translate, type Locale } from "./translate";

type Stop = { reason: string; watch?: { power?: string; choices?: Array<{ name: string }> } | null };

// Rebuild the Hand's display from the same public facts that made this stop.
// Match the complete source prompt and card names before using its Russian
// projection; a stale, edited or ambiguous sentence remains literal. Calls,
// choice indices, costs, deadlines and saved pending rows never change.
export function reactionStopDisplay(stop: Stop, watcher: CharacterSheet | undefined, sheets: CharacterSheet[], encounter: PublicEncounter | null | undefined, locale: Locale): { reason: string; choiceNames: string[] } {
  const original = { reason: stop.reason, choiceNames: (stop.watch?.choices ?? []).map(choice => choice.name) };
  if (locale !== "ru" || stop.watch?.power !== "reaction" || !watcher || !encounter) return original;
  const t = (key: string, vars?: Record<string, string | number>) => {
    const values = { ...vars };
    if (typeof values.attack === "string") {
      const hits = (encounter.lastHits ?? []).filter(hit => hit.attack === values.attack && hit.attacker === values.attacker);
      const spellAttack = hits.length > 0 && hits.every(hit => hit.spell);
      const name = contentName(spellAttack ? "spells" : "weapons", values.attack, locale);
      values.attack = name !== values.attack ? name : contentName("actions", values.attack, locale);
    }
    if (typeof values.type === "string") values.type = damageTypeWord(values.type, locale);
    if (typeof values.spell === "string") values.spell = contentName("spells", values.spell, locale);
    return translate(locale, key, values);
  };
  const heroes = [{ sheet: watcher, turn: turnFromEncounter(encounter, watcher, { myTurn: false }) }];
  const english = offTurnReactionCards(heroes, encounter.lastHits ?? [], sheets, encounter.lastSaves ?? []);
  const russian = offTurnReactionCards(t, heroes, encounter.lastHits ?? [], sheets, encounter.lastSaves ?? []);
  const paired = english.flatMap(card => {
    const shown = russian.find(candidate => candidate.id === card.id);
    return shown ? [{ card, shown }] : [];
  });
  const reasons = new Set(paired.filter(({ card }) => `${card.prompt}.` === stop.reason).map(({ shown }) => `${shown.prompt}.`));
  if (reasons.size === 1) original.reason = [...reasons][0];
  original.choiceNames = original.choiceNames.map(name => {
    const labels = new Set(paired.flatMap(({ card, shown }) => {
      if (name === card.name) return [cardDisplayName(shown, locale)];
      const suffix = card.answers?.attacker ? ` (${card.answers.attacker})` : "";
      return suffix && name === `${card.name}${suffix}` ? [`${cardDisplayName(shown, locale)}${suffix}`] : [];
    }));
    return labels.size === 1 ? [...labels][0] : name;
  });
  // A Counterspell stop precedes the cast, so it has no landed hit to rebuild.
  // The known public caster and the whole producer frame prove this case.
  const castings = encounter.enemies.flatMap(enemy => {
    const prefix = `${enemy.name} is casting `;
    const spell = stop.reason.startsWith(prefix) && stop.reason.endsWith(".") ? stop.reason.slice(prefix.length, -1) : "";
    return spell ? [{ name: enemy.name, spell }] : [];
  });
  if (castings.length === 1 && original.choiceNames.some(name => name === "Counterspell")) {
    original.reason = t("{name} is casting {spell}.", castings[0]);
    original.choiceNames = original.choiceNames.map(name => name === "Counterspell" ? contentName("spells", name, locale) : name);
  }
  return original;
}
