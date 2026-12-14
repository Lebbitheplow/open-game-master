// A readable view of a structured Hand command. The original sentence and
// intent still go to the engine, clipboard and editor unchanged.
import type { HandCard } from "@/lib/battlemap/hand-core";
import { contentName } from "@/lib/content/names";
import { resourceDisplayName } from "@/lib/srd/class-resources-fr";
import { resourceDef } from "@/lib/srd/class-resources";
import { abilityDisplayName, abilityOptionName } from "./game-terms-logic";
import { displayRulesText } from "./rules-display-logic";
import { translate, type Locale } from "./translate";

type CommandIntent = { card: string; action?: string; item?: string; resourceId?: string; feature?: string; rider?: string; spell?: string; weapon?: string; targetName?: string };

export function displayHandCommand(raw: string, intent: CommandIntent | undefined, locale: Locale): string {
  if (locale !== "ru" || !intent) return raw;
  const t = (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars);
  if (intent.card === "basic") {
    const frames: Record<string, string> = { search: "I take the Search action.", escape: "I try to escape the grapple.", "end-turn": "I end my turn.", "stand-up": "I stand up.", dismount: "I dismount." };
    if (frames[intent.action ?? ""] === raw) return t(raw);
    const verbs: Record<string, readonly [string, string]> = { dodge: ["I take the Dodge action", "."], dash: ["I Dash", "."], disengage: ["I Disengage", " and step away."], hide: ["I Hide", "."] };
    const frame = verbs[intent.action ?? ""];
    if (frame && raw.startsWith(frame[0]) && raw.endsWith(frame[1])) {
      const middle = raw.slice(frame[0].length, -frame[1].length);
      const route = /^ as a bonus action \(([^()]+)\)$/.exec(middle);
      if (!middle || route) return t(`${frame[0]}{bonus}${frame[1]}`, { bonus: route ? t(" as a bonus action ({feature})", { feature: abilityDisplayName(route[1], locale) }) : "" });
    }
    const targetFrames: Record<string, readonly [string, string]> = { help: ["I take the Help action for ", "."], grapple: ["I try to grapple ", "."], shove: ["I shove ", "."], stabilize: ["I try to stabilize ", "."], wake: ["I shake ", " awake."] };
    const targetFrame = targetFrames[intent.action ?? ""];
    if (targetFrame && raw.startsWith(targetFrame[0]) && raw.endsWith(targetFrame[1])) {
      const target = raw.slice(targetFrame[0].length, -targetFrame[1].length);
      if (target === intent.targetName || ["my ally", "my dying ally", "the nearest enemy"].includes(target)) return t(`${targetFrame[0]}{target}${targetFrame[1]}`, { target: target === intent.targetName ? target : t(target) });
    }
  }
  if (intent.card === "gear" && intent.item) {
    if (intent.action === "use") {
      const use = `I use my ${intent.item}`;
      if (raw === `${use}.`) return t("I use my {item}.", { item: contentName("items", intent.item, locale) });
      if (intent.targetName && raw === `${use} on ${intent.targetName}.`) {
        return t("I use my {item} on {who}.", { item: contentName("items", intent.item, locale), who: intent.targetName });
      }
    }
    const match = /^I (strap on my|draw my|take off my|stow my|drop my|pick up the|drink my) (.+)\.$/.exec(raw);
    if (match && match[2] === intent.item) return t(`I ${match[1]} {item}.`, { item: contentName("items", intent.item, locale) });
    const hand = /^I hand my (.+) to (.+)\.$/.exec(raw);
    if (hand && hand[1] === intent.item && hand[2] === intent.targetName) return t("I hand my {item} to {target}.", { item: contentName("items", intent.item, locale), target: hand[2] });
    const give = /^I give (.+) my (.+) to drink\.$/.exec(raw);
    if (give && give[2] === intent.item && give[1] === intent.targetName) return t("I give {target} my {item} to drink.", { item: contentName("items", intent.item, locale), target: give[1] });
  }
  const use = /^I use (.+?)\.$/.exec(raw);
  if (use && ["feature", "rider", "reaction"].includes(intent.card ?? "")) {
    let text = use[1];
    let cost = "";
    const suffix = / (as a bonus action|as my reaction|on my next hit)$/.exec(text);
    if (suffix) { cost = t(` ${suffix[1]}`); text = text.slice(0, suffix.index); }
    const targetEnd = intent.targetName ? [" on ", " at ", " for "].find(preposition => text.endsWith(preposition + intent.targetName)) : undefined;
    const target = targetEnd ? intent.targetName! : "";
    if (target) text = text.slice(0, -(targetEnd! + target).length);
    const parts = /^(.*?)(?: \(([^()]*)\))?$/.exec(text)!;
    const canonical = intent.rider ?? ("feature" in intent ? String(intent.feature ?? "") : "");
    const sourceName = intent.resourceId ? resourceDef(intent.resourceId)?.displayName : canonical;
    if (!sourceName || ![sourceName, abilityDisplayName(sourceName, locale), intent.resourceId ? resourceDisplayName(intent.resourceId, locale) : null].includes(parts[1])) return raw;
    const name = intent.resourceId ? resourceDisplayName(intent.resourceId, locale) : abilityDisplayName(parts[1], locale);
    // An edited command which no longer names its registered action stays
    // literal. No inference from arbitrary player prose is allowed.
    if ((!name || name === parts[1]) && (!canonical || canonical !== parts[1])) return raw;
    const choice = parts[2] ? ` (${abilityOptionName(parts[2], locale)})` : "";
    return t("I use {feature}{target}{choice}.", { feature: name ?? abilityDisplayName(parts[1], locale), target: target ? t(" on {target}", { target }) : "", choice: choice + cost });
  }
  if (intent.card === "spell" && intent.spell) {
    const prefix = `I cast ${intent.spell}`;
    if (raw.startsWith(prefix) && raw.endsWith(".")) {
      let tail = raw.slice(prefix.length, -1);
      // A freeform incantation, area description or edited sentence is not
      // a known command frame and must remain literal.
      const known = /^(?: (?:at|on) (.+?))?(?: as a (bonus action|reaction))?(?: using a level (\d+) slot)?$/.exec(tail);
      if (known) {
        tail = `${known[1] ? t(" on {target}", { target: known[1] }) : ""}${known[2] ? t(` as a ${known[2]}`) : ""}${known[3] ? t(" using a level {level} slot", { level: known[3] }) : ""}`;
        return t("I cast {spell}{tail}.", { spell: contentName("spells", intent.spell, locale), tail });
      }
    }
  }
  if (intent.card === "attack" && intent.weapon) {
    const hit = /^I attack (.+) with my (.+)\.$/.exec(raw);
    if (hit && hit[2] === intent.weapon) return t("I attack {target} with {weapon}.", { target: hit[1] === "the nearest enemy" ? t("the nearest enemy") : hit[1], weapon: contentName("items", intent.weapon, locale) });
  }
  return raw;
}

export function cardRulesText(card: Pick<HandCard, "rules">, locale: Locale): string {
  if (locale === "ru") {
    const frame = /^(.+): исход определяет сервер\.$/.exec(card.rules) ?? /^(.+): the server resolves it\.$/.exec(card.rules);
    if (frame) return translate(locale, "{feature}: the server resolves it.", { feature: abilityDisplayName(frame[1], locale) });
  }
  return displayRulesText(locale, card.rules);
}
