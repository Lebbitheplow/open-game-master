import {legendaryCard} from '@/lib/battlemap/monster-hand-legendary';
import type { HandCard } from "@/lib/battlemap/hand-core";
import { saveWord, type MonsterHandEnemy } from "@/lib/battlemap/monster-hand-parts";
import { parseLegendaryLine, spendLegendaryAction } from "@/lib/dm/legendary-logic";
import { parseAttack } from "@/lib/bestiary/attack-parse";
import { enemyAttackFacts, enemyOnHitLine } from "@/lib/dm/enemy-attack-facts";
import { abilityKey, parseAbilityText } from "@/lib/dm/monster-abilities";
import { enemyAbilityFacts, enemyAbilityResource } from "@/lib/dm/enemy-ability-facts";
import type { OnHitRider } from "@/lib/bestiary/attack-text";
import { conditionWord } from "@/lib/battlemap/hand-display";
import { damageTypeWord } from "@/lib/dm/damage-logic";
import { manualTraits } from "@/lib/dm/monster-traits";
import type { EnemyActionRules } from "@/lib/bestiary/action-rules";
import { monsterSectionLine, ENEMY_TRAIT_CHARS } from "@/lib/bestiary/section-line";
import { swingsLine } from "@/lib/battlemap/monster-hand";
import { contentName } from "@/lib/content/names";
import { ruTables } from "./ru-tables";
import type { PrintedAbilityTranslations } from "./ru-tables";
import { translate, type Locale } from "./translate";
import { normalizedPublishedAbility, publishedOptionLineBreaks } from "./published-ability-normalization";
import { recoveredPrintedAbilityWords } from "./printed-ability-display-logic";
import { abilitiesOfEntries } from "@/lib/dm/ability-entries";
import { legendaryRoutes } from "@/lib/dm/legendary-route-logic";
import { monsterAbilityRefusalDisplay } from "./monster-ability-refusal-display-logic";
import { monsterActionRefusalDisplay } from "./monster-action-refusal-display-logic";
import { monsterLairCardDisplay, publishedLairText } from "./monster-lair-display-logic";
import type { PublicLegendaryRoute } from "@/lib/dm/enemy-actions-view";
import { regainBlockedBy } from "@/lib/dm/vitals-logic";
import { abilityDisplayName } from "./game-terms-logic";

type DisplayEnemy = MonsterHandEnemy & { slug?: string; actionRules?: EnemyActionRules };
type PublishedOwner = PrintedAbilityTranslations[string];

function nativeAbilitySpellings(owner: PublishedOwner, key: string): Array<{ name: string; desc: string }> {
  const split = key.indexOf("\0");
  if (split < 0) return [];
  const raw = { name: key.slice(0, split), desc: key.slice(split + 1) };
  return [raw, normalizedPublishedAbility(owner, key), owner.abilityInputs?.[key]].flatMap(value => {
    if (!value) return [];
    const desc = value.desc.replace(/\s+/g, " ").trim();
    // statblock's legacy entryLine clips the description alone. The newer
    // section line also counts its heading, so their cut points differ.
    const spellings = desc.length > ENEMY_TRAIT_CHARS
      ? [value, { name: value.name, desc: desc.slice(0, ENEMY_TRAIT_CHARS - 3) + "..." }]
      : [value];
    return spellings.flatMap(definition => {
      const restored = publishedOptionLineBreaks(definition.desc);
      return restored === definition.desc ? [definition] : [definition, { ...definition, desc: restored }];
    });
  });
}

// Old fullTraits use a colon, not the printed registry's period, and bonus
// actions keep their section prefix. Those spellings change manualTraits'
// extracted heading, especially for numbered lists and damaged paragraphs.
function nativeManualNames(name: string, desc: string): string[] {
  const body = desc.replace(/\s+/g, " ").trim();
  return [...new Set(["", "Bonus action: "].flatMap(prefix => [". ", ": "]
    .flatMap(separator => manualTraits({ traits: [`${prefix}${name}${separator}${body}`] }))))];
}

function manualCardLabel(known: PublishedOwner, name: string): string {
  const names = new Set(Object.entries(known.abilities).flatMap(([key, words]) => {
    if (!nativeAbilitySpellings(known, key).some(definition => nativeManualNames(definition.name, definition.desc).includes(name))) return [];
    if (name === "Bonus action" || name === "As a bonus action") return [translate("ru", "Bonus action")];
    const boundary = key.indexOf("\0"), sourceName = key.slice(0, boundary);
    // Numbered published options can keep the number as their heading and
    // put the actual option title in the first sentence of both languages.
    if (/^\d+$/.test(sourceName) && words.name === sourceName
      && /^[A-Z][a-z]+(?: [A-Z][a-z]+){0,4}\. /.test(key.slice(boundary + 1))) {
      const end = words.desc.indexOf(". ");
      if (end > 0) return [`${sourceName}. ${words.desc.slice(0, end)}`];
    }
    if (/^\d+$/.test(sourceName)) return [words.name];
    return [parseLegendaryLine(`${words.name}. ${words.desc}`).name];
  }));
  if (names.size === 1) return [...names][0];
  if (names.size > 1) return name;
  const repaired = new Set((ruTables()?.printedSourceRepairs ?? []).flatMap(repair => {
    if (repair.sourceName !== known.sourceName || repair.sourceDocument !== known.sourceDocument || repair.mode === "append") return [];
    return repair.fragments.some(fragment => nativeManualNames(fragment.savedName ?? fragment.name, fragment.desc).includes(name))
      ? [name === "Bonus action" || name === "As a bonus action" ? translate("ru", "Bonus action")
        : repair.translation.name.includes(":") ? repair.translation.name : parseLegendaryLine(`${repair.translation.name}.`).name] : [];
  }));
  return repaired.size === 1 ? [...repaired][0] : name;
}

// The pack's structured dice put flat bonuses after all dice, while the
// printed sentence can put them before a rider. Only reorder identical
// signed terms for this comparison; never simplify or rewrite a game roll.
function sameDamageExpression(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  const terms = (value: unknown) => {
    if (typeof value !== "string") return null;
    const text = value.replace(/\s+/g, "").toLowerCase();
    if (!/^[+-]?\d+(?:d\d+)?(?:[+-]\d+(?:d\d+)?)*$/.test(text)) return null;
    return text.split(/(?=[+-])/).map(term => term.startsWith("+") ? term.slice(1) : term).sort();
  };
  const a = terms(left), b = terms(right);
  return a !== null && b !== null && a.length === b.length && a.every((term, index) => term === b[index]);
}

export function monsterOnHitDisplay(rider: OnHitRider | undefined, locale: Locale): string {
  if (locale !== "ru" || !rider) return enemyOnHitLine(rider) ?? "";
  const t = (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars);
  const condition = (name: string) => conditionWord(name, t, locale);
  const damageType = rider.damageType ? damageTypeWord(rider.damageType, locale) : "";
  return [
    rider.condition ? (rider.save && rider.dc
      ? t("{condition} on a failed {ability} {dc}", { condition: condition(rider.condition), ability: t(rider.save.toUpperCase()), dc: rider.dc })
      : condition(rider.condition)) : "",
    rider.alsoCondition ? condition(rider.alsoCondition) : "",
    rider.unconsciousFailBy ? t("unconscious too on a fail by {amount}", { amount: rider.unconsciousFailBy }) : "",
    rider.unconsciousAtMost ? t("unconscious too on {amount} or lower", { amount: rider.unconsciousAtMost }) : "",
    rider.damage ? `${rider.damage} ${damageType !== rider.damageType ? damageType.toLowerCase() : damageType}`.trim() : "",
  ].filter(Boolean).join(", ");
}

function publishedOwner(slug: string | undefined): PublishedOwner | undefined {
  const registry = ruTables()?.printedAbilities;
  if (!slug || !registry) return undefined;
  const owners = Object.entries(registry).filter(([key, record]) => {
    const documentEnd = key.indexOf(":", 5);
    return record.sourceSlug === slug || record.sourceAliases?.includes(slug) || key === slug || (key.startsWith("pack:") && documentEnd > 5 && key.slice(documentEnd + 1) === slug);
  });
  return owners.length === 1 ? owners[0][1] : undefined;
}

// A reskinned foe can fight with a wolf's stats under an author's own name.
// Only the unchanged name belonging to the known source id is a book label.
export function monsterNameDisplay(enemy: { name: string; slug?: string }, locale: Locale): string {
  if (locale === "ru") {
    const known = publishedOwner(enemy.slug);
    if (!known || known.sourceName !== enemy.name) return enemy.name;
  }
  return contentName("monsters", enemy.name, locale);
}

// The compact hand carries an option's complete English text, beside its
// machine name and cost. Match all three to the same published creature's
// reviewed definition. A name alone cannot identify a rule or an author copy.
// The returned card changes presentation only; the engine's intent and every
// mechanical field retain their original values and references.
export function monsterHandCardDisplay(card: HandCard, enemy: DisplayEnemy, locale: Locale): HandCard {
  if (locale !== "ru") return card;
  const known = publishedOwner(enemy.slug);
  return abilityCardDisplay(legendaryCardDisplay(card, enemy, known), enemy, known);
}

// A known source id and every public mechanical fact must agree before a
// resource-bearing action can borrow its published title. Its authored rules
// and canonical resource/intent remain untouched, including on old saves.
function abilityCardDisplay(card: HandCard, enemy: DisplayEnemy, known: PublishedOwner | undefined): HandCard {
  if (!known || card.intent.card !== "monster" || card.intent.action !== "ability") return card;
  const intent = card.intent;
  const options = enemy.actions?.abilities.filter(value => value.name === intent.ability?.name) ?? [];
  if (options.length !== 1) return card;
  const option = options[0];
  const t = (key: string, vars?: Record<string, string | number>) => translate("ru", key, vars);
  const facts = Object.fromEntries(Object.entries(option).filter(([field]) => field !== "resource" && field !== "refusal"));
  const same = (left: Record<string, unknown>, right: Record<string, unknown>) => {
    const fields = new Set([...Object.keys(left), ...Object.keys(right)]);
    return [...fields].every(field => left[field] === right[field]);
  };
  if (!intent.ability || !same(facts, intent.ability) || card.name !== option.name || card.resource !== option.resource
    || card.damage !== (option.damage ?? null) || card.damageType !== (option.damageType ?? "")
    || card.save?.ability !== saveWord(option.save) || card.save.dc !== option.dc
    || card.condition !== (option.condition ?? "") || card.range !== "" || card.melee !== false || card.toHit !== null
    || card.dice !== (option.damage ? `${option.damage} ${option.damageType ?? ""}`.trim() : (option.condition ?? ""))) return card;
  let matches = Object.entries(known.abilities).flatMap(([key, words]) => {
    const split = key.indexOf("\0");
    if (split < 0) return [];
    const definitions = nativeAbilitySpellings(known, key);
    const ability = definitions.flatMap(definition => definition ? [parseAbilityText(definition.name, definition.desc)] : [])
      .find(value => value && same(enemyAbilityFacts(value), facts) && enemyAbilityResource(value) === option.resource);
    return ability ? [{ ability, words }] : [];
  });
  if (matches.length === 0) {
    matches = Object.entries(known.abilities).flatMap(([key, words]) => {
      const split = key.indexOf("\0");
      if (split < 0) return [];
      for (const definition of nativeAbilitySpellings(known, key)) {
        const ability = abilitiesOfEntries([definition]).find(value =>
          same(enemyAbilityFacts(value), facts) && enemyAbilityResource(value) === option.resource);
        if (!ability) continue;
        const label = known.optionNames?.[key]?.[ability.name];
        if (label) return [{ ability, words: { ...words, name: label } }];
        if (ability.partOf) {
          const suffix = ability.name.slice(ability.partOf.length + 2, -1);
          const detail = suffix === "second save"
            ? t("Second saving throw", { context: "table.hand.monster.secondarySave" })
            : t("{ability} saving throw", { ability: t(saveWord(option.save)), context: "table.hand.monster.secondarySave" });
          return [{ ability, words: { ...words, name: `${words.name} (${detail})` } }];
        }
      }
      return [];
    });
  }
  if (matches.length === 0 && option.resource.includes(", shared as ")) {
    // Some sources print a recharge announcement beside separate breath
    // entries. Reuse the engine's own grouping, then require every fact and
    // the complete shared-resource string before borrowing the child title.
    matches = Object.entries(known.abilities).flatMap(([key, words]) => {
      const split = key.indexOf("\0");
      if (split < 0) return [];
      for (const definition of nativeAbilitySpellings(known, key)) {
        if (parseAbilityText(definition.name, definition.desc)?.name !== option.name) continue;
        for (const parent of Object.keys(known.abilities)) {
          const boundary = parent.indexOf("\0");
          if (boundary < 0 || parent === key) continue;
          const announcement = { name: parent.slice(0, boundary), desc: parent.slice(boundary + 1) };
          const ability = abilitiesOfEntries([announcement, definition]).find(value =>
            same(enemyAbilityFacts(value), facts) && enemyAbilityResource(value) === option.resource);
          if (ability) return [{ ability, words }];
        }
      }
      return [];
    });
  }
  if (matches.length === 0) {
    // A recovered ending can describe a later effect which the original
    // executable prefix does not run. Match that prefix's unchanged facts
    // for the label only; full prose recovery keeps its sibling guards.
    matches = (ruTables()?.printedSourceRepairs ?? []).flatMap(repair => {
      if (repair.sourceName !== known.sourceName || repair.sourceDocument !== known.sourceDocument
        || !["actions", "traits", "bonus"].includes(repair.section) || repair.mode === "append"
        || repair.additionalTranslations?.length) return [];
      const complete = Object.entries(known.abilities).filter(([key, words]) =>
        key.slice(0, key.indexOf("\0")) === repair.fragments[0].name
        && words.name === repair.translation.name && words.desc === repair.translation.desc,
      );
      if (complete.length !== 1) return [];
      for (const fragment of repair.fragments) {
        const spellings = new Set([fragment.desc, ...(fragment.engineNormalized ? [fragment.engineNormalized.desc] : [])]);
        for (const desc of spellings) {
          const definition = { name: fragment.name, desc };
          const candidates = [parseAbilityText(fragment.name, desc), ...abilitiesOfEntries([definition])];
          for (const ability of candidates) {
            if (!ability || !same(enemyAbilityFacts(ability), facts) || enemyAbilityResource(ability) !== option.resource) continue;
            const label = known.optionNames?.[complete[0][0]]?.[ability.name];
            if (ability.name !== parseAbilityText(fragment.name, desc)?.name && !label) continue;
            return [{ ability, words: label ? { ...repair.translation, name: label } : repair.translation }];
          }
        }
      }
      return [];
    });
  }
  if (matches.length > 1) {
    // Multiple reviewed source spellings may describe the same public
    // label and limit. Only these two presentation fields are returned.
    const presentations = new Set(matches.map(({ ability, words }) => JSON.stringify([words.name,
      ability.recharge, ability.perDay, ability.perRest, ability.rechargeSpecial, ability.oncePer])));
    if (presentations.size === 1) matches = [matches[0]];
  }
  if (matches.length !== 1) return card;
  const { ability, words } = matches[0];
  const sourceTitle = (name: string | undefined) => {
    if (!name) return undefined;
    const titles = new Set(Object.entries(known.abilities).flatMap(([key, words]) =>
      nativeAbilitySpellings(known, key).some(definition => abilityKey(definition.name) === abilityKey(name))
        ? [words.name] : []));
    return titles.size === 1 ? [...titles][0] : undefined;
  };
  const parent = sourceTitle(ability.partOf);
  const group = sourceTitle(ability.group);
  const disabledLabel = card.disabled === option.refusal
    ? monsterAbilityRefusalDisplay(card.disabled, enemy.name, ability, { name: words.name, parent, group }, "ru") : undefined;
  const resourceLabel = ability.recharge ? t("Recharge {minimum}-6", { minimum: ability.recharge })
    : ability.perDay ? t(ability.perRest ? "{count}/rest" : "{count}/day", { count: ability.perDay })
    : ability.perRest || ability.rechargeSpecial ? t("Once a fight")
    : ability.oncePer ? t(ability.oncePer === "turn" ? "Once a turn" : "Once a round")
    : parent ? t("With {ability}", { ability: parent, context: "table.hand.monster.secondarySave" }) : "";
  const limitLabel = ability.recharge === 6 ? t("Recharge 6") : resourceLabel;
  const sharedResource = group && limitLabel ? t("{resource}, shared as {group}", { resource: limitLabel, group: parseLegendaryLine(`${group}.`).name, context: "table.hand.monster.abilityResource" }) : limitLabel;
  return { ...card, name: words.name, ...(sharedResource && (!ability.group || group) ? { resourceLabel: sharedResource } : {}), ...(disabledLabel ? { disabledLabel } : {}) };
}

function sameSourceValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object" || Array.isArray(left) !== Array.isArray(right)) return false;
  const a = left as Record<string, unknown>, b = right as Record<string, unknown>;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && sameSourceValue(a[key], b[key]));
}

function legendaryCostRefusalDisplay(card: HandCard, enemy: DisplayEnemy): string | undefined {
  if (!card.disabled || card.intent.card !== "monster" || card.intent.action !== "legendary") return undefined;
  const intent = card.intent;
  const legendary = enemy.actions?.legendary;
  const option = legendary?.options.find(value => value.name === intent.legendary);
  if (!legendary || !option || option.refusal !== card.disabled) return undefined;
  const witness = spendLegendaryAction({ actions: legendary.left, resistances: 0 }, {
    actionsPerRound: legendary.max, resistances: 0, actions: [option], lairActions: [],
  }, option.name);
  if (witness.ok || witness.error !== card.disabled) return undefined;
  return translate("ru", "{name} costs {cost}; only {left} legendary actions remain. Choose a cheaper action or wait for the pool to recover.", {
    name: card.name, cost: option.cost, left: legendary.left, context: "table.hand.monster.legendaryRefusal",
  });
}
function publishedLegendaryHeadings(name: string): string[] {
  // Repair comparison punctuation only; keep every machine heading intact.
  const forms = [name], noPeriod = name.endsWith(".") ? name.slice(0, -1) : name;
  if (noPeriod !== name) forms.push(noPeriod);
  if (/ \((?:Costs? \d+ Actions?|\d+\/Day)$/.test(noPeriod)) forms.push(`${noPeriod})`);
  return [...new Set(forms)];
}
function legendaryReferenceName(known: PublishedOwner, name: string): string | undefined {
  const names = [...new Set(Object.entries(known.abilities).flatMap(([key, words]) => key.slice(0, key.indexOf("\0")) === name ? [words.name] : []))];
  if (names.length === 1) return parseLegendaryLine(`${names[0]}.`).name;
  const weapon = contentName("weapons", name, "ru");
  return weapon !== name ? weapon : undefined;
}

function legendaryRouteRefusalDisplay(route: PublicLegendaryRoute, enemy: DisplayEnemy, known: PublishedOwner): string | undefined {
  if (!route.refusal) return undefined;
  if (route.ability) {
    const matches = Object.entries(known.abilities).flatMap(([key, words]) => nativeAbilitySpellings(known, key).flatMap(definition => {
      const ability = parseAbilityText(definition.name, definition.desc);
      if (!ability || !sameSourceValue(enemyAbilityFacts(ability), route.ability)) return [];
      const label = (name: string | undefined) => name ? legendaryReferenceName(known, name) : undefined;
      const text = monsterAbilityRefusalDisplay(route.refusal!, enemy.name, ability, { name: words.name, parent: label(ability.partOf), group: label(ability.group) }, "ru");
      return text ? [text] : [];
    }));
    const unique = new Set(matches);
    if (unique.size === 1) return [...unique][0];
  }
  // The exact public refusal, plus the engine's own condition reader,
  // identifies a blocked recovery without exposing or inferring hit points.
  const blocked = regainBlockedBy({ conditions: enemy.conditions, currentHp: 0 });
  if (blocked && route.refusal === `${enemy.name} cannot regain hit points while ${blocked} holds it.`) {
    return translate("ru", "{name} cannot regain hit points while affected by {condition}.", {
      name: enemy.name, condition: abilityDisplayName(blocked, "ru"), context: "table.hand.monster.legendaryRefusal",
    });
  }
  if (route.spells?.length === 0) {
    for (const kind of ["cantrip", "spell"]) {
      if (route.refusal === `${enemy.name} has no ${kind} on its list to cast.`) return translate("ru", kind === "cantrip"
        ? "{name} has no cantrip on its list to cast." : "{name} has no spell on its list to cast.", { name: enemy.name, context: "table.hand.monster.legendaryRefusal" });
    }
  }
  return undefined;
}

function legendaryCardDisplay(card: HandCard, enemy: DisplayEnemy, known: PublishedOwner | undefined): HandCard {
  if (!known || card.intent.card !== "monster" || card.intent.action !== "legendary") return card;
  const intent = card.intent;
  const legendary = enemy.actions?.legendary;
  const option = legendary?.options.find(value => value.name === intent.legendary);
  if (!legendary || !option) return card;
  const many = option.routes.length > 1;
  const routes = many ? option.routes.filter(value => value.use === intent.use) : option.routes;
  if ((many && routes.length !== 1) || (!many && routes.length > 1)) return card;
  const route = routes[0] ?? null;
  const t = (key: string, vars?: Record<string, string | number>) => translate("ru", key, vars);
  // Rebuild the public card to protect authored text and its chosen route.
  const expected = legendaryCard(enemy, legendary, option, route, t);
  if (!Object.entries(expected).every(([key, value]) => key === "icon" || sameSourceValue((card as unknown as Record<string, unknown>)[key], value))) return card;
  // Two historical bindings can differ only by a final heading period yet
  // carry different approved punctuation in Russian. The unchanged stored
  // full rule identifies its exact binding; do not choose by array order.
  const storedRules = enemy.actionRules;
  const exactSourceKeys = new Set(storedRules && (!storedRules.source || (storedRules.source.name === known.sourceName
    && (storedRules.source.document === undefined || storedRules.source.document === known.sourceDocument)))
    ? storedRules.legendary.flatMap(rule => {
      const key = `${rule.name}\0${rule.desc}`, line = monsterSectionLine(rule.name, rule.desc, "Legendary action");
      if (!known.abilities[key] || !line) return [];
      const projected = parseLegendaryLine(line.slice("Legendary action: ".length));
      return projected.name === option.name && projected.cost === option.cost && projected.text === option.text ? [key] : [];
    }) : []);
  const matching = (normalized: boolean) => Object.entries(known.abilities).flatMap(([key, russian]) => {
    if (exactSourceKeys.size && !exactSourceKeys.has(key)) return [];
    const split = key.indexOf("\0");
    if (split < 0) return [];
    const definition = normalized ? normalizedPublishedAbility(known, key) : { name: key.slice(0, split), desc: key.slice(split + 1) };
    if (!definition) return [];
    const headings = publishedLegendaryHeadings(definition.name);
    const parsed = headings.map(name => parseLegendaryLine(`${name}. ${definition.desc}`)).filter(value => value.name === option.name && value.cost === option.cost);
    const original = parsed.find(value => value.text === option.text) ?? parsed[0];
    if (!original) return [];
    if (original.text === option.text) return [russian];
    // A clipped engine line alone cannot prove its omitted tail. The
    // browser's optional full stored rule must match this whole published
    // definition, and the engine's exact abbreviation must still agree.
    const rules = enemy.actionRules;
    if (!rules || (rules.source && (rules.source.name !== known.sourceName || (rules.source.document !== undefined && rules.source.document !== known.sourceDocument)))) return [];
    const full = rules.legendary.filter(rule => headings.includes(rule.name) && rule.desc === definition.desc);
    if (full.length !== 1) return [];
    const compact = monsterSectionLine(full[0].name, full[0].desc, "Legendary action");
    if (!compact) return [];
    const projected = parseLegendaryLine(compact.slice("Legendary action: ".length));
    if (projected.name === option.name && projected.text === option.text && projected.cost === option.cost) return [russian];
    if (!option.text && full[0].engine === "runs" && headings.length > 1 && route?.ability) {
      const ability = parseAbilityText(option.name, definition.desc);
      if (ability && sameSourceValue(enemyAbilityFacts(ability), route.ability)) return [russian];
    }
    return [];
  });
  const direct = matching(false);
  let matches = direct.length === 0 ? matching(true) : direct;
  if (matches.length === 0 && !many) {
    const rules = enemy.actionRules;
    if (rules && (!rules.source || (rules.source.name === known.sourceName && (rules.source.document === undefined || rules.source.document === known.sourceDocument)))) {
      const full = rules.legendary.filter(rule => {
        const line = monsterSectionLine(rule.name, rule.desc, "Legendary action");
        if (!line) return false;
        const projected = parseLegendaryLine(line.slice("Legendary action: ".length));
        return projected.name === option.name && projected.cost === option.cost && projected.text === option.text;
      });
      if (full.length === 1) {
        // Old snapshots can lack source metadata. Their already verified
        // canonical creature id supplies it; all full rules still need the
        // repair's exact parent, siblings and engine markers.
        const source = { ...rules.source, name: known.sourceName, document: known.sourceDocument };
        const restored = recoveredPrintedAbilityWords({ source, traits: [], actions: [], reactions: [], legendary: rules.legendary }, "legendary", full[0], "ru");
        if (restored) matches = [restored];
      }
    }
  }
  if (matches.length > 1 && matches.every(words => words.name === matches[0].name && words.desc === matches[0].desc)) matches = [matches[0]];
  if (matches.length !== 1) return card;
  const translated = matches[0];
  const routeRefusal = route ? legendaryRouteRefusalDisplay(route, enemy, known) : undefined;
  if (route?.refusal && !routeRefusal) return card;
  const refusalLabel = routeRefusal && card.disabled === route?.refusal ? { disabledLabel: routeRefusal } : {};
  if (!many && route?.ability && !route.attack && !route.square && !route.spells && !route.how.includes("; ")) {
    const ability = route.ability;
    const reach = route.most === 1 && route.target === "one" ? "one creature"
      : route.target === "many" ? (route.most ? `up to ${route.most} creatures` : "everyone caught") : null;
    if (!reach || !route.rows || route.pick !== "foes"
      || route.how !== `${ability.save.toUpperCase()} save DC ${ability.dc} on ${reach}`
      || !Object.keys(known.abilities).some(key => nativeAbilitySpellings(known, key).some(definition => {
        const parsed = parseAbilityText(definition.name, definition.desc);
        return parsed && sameSourceValue(enemyAbilityFacts(parsed), ability);
      }))) return card;
  }
  if (many) {
    if (!route) return card;
    const sources = Object.entries(known.abilities).filter(([key, words]) => words.name === translated.name && words.desc === translated.desc && key.slice(key.indexOf("\0") + 1).toLowerCase().includes(route.use.toLowerCase()));
    if (sources.length !== 1) return card;
    const label = legendaryReferenceName(known, route.use);
    if (!label) return card;
    let rules: string;
    if (route.attack) {
    const attackFacts = Object.fromEntries(Object.entries(route.attack).filter(([key]) => key !== "swings"));
    const sourceAttacks = Object.keys(known.abilities).flatMap(key => {
      const split = key.indexOf("\0");
      const raw = { name: key.slice(0, split), desc: key.slice(split + 1) };
      return [raw, normalizedPublishedAbility(known, key)].flatMap(row => {
        if (!row || row.name !== route.attack!.name) return [];
        const attack = parseAttack({ ...row, ...known.attackInputs?.[key] });
        return attack ? [enemyAttackFacts(attack)] : [];
      });
    });
    if (!sourceAttacks.some(facts => Object.keys(facts).length === Object.keys(attackFacts).length && Object.keys(facts).every(field => field === "damage"
      ? sameDamageExpression(facts.damage, attackFacts.damage)
      : sameSourceValue((facts as unknown as Record<string, unknown>)[field], attackFacts[field]))) || !sameSourceValue(route.attack.swings, [route.attack.name])) return card;
    const normalAttack = route.how === `One ${route.use} attack`;
    if (route.target !== "one" || route.rows !== normalAttack || route.pick !== "foes" || Object.keys(route).some(key => !["use", "how", "target", "rows", "pick", "attack", "refusal"].includes(key))) return card;
    if (route.attack?.name === route.use && route.how === `One ${route.use} attack`) {
      rules = t("One {attack} attack.", { attack: `«${label}»`, context: "table.hand.monster.legendaryRoute" });
    } else if (route.use === "Swallow" && route.attack?.name === "Bite" && route.how === "A Bite attack on a huge or smaller creature it grapples, swallowing it on a hit") {
      rules = t("A Bite attack on a huge or smaller creature it grapples, swallowing it on a hit.", { context: "table.hand.monster.legendaryRoute" });
    } else if (route.use === "Swallow" && route.attack.name === "Bite" && route.how === "A Bite attack on a large or smaller creature it grapples, swallowing it on a hit") {
      rules = t("A Bite attack on a large or smaller creature it grapples, swallowing it on a hit.", { context: "table.hand.monster.legendaryRoute" });
    } else return card;
    } else if (route.ability) {
      if (Object.keys(route).some(key => !["use", "how", "target", "most", "rows", "pick", "ability", "refusal"].includes(key)) || !route.rows || route.pick !== "foes") return card;
      const ability = route.ability;
      if (ability.name !== route.use || !Object.keys(known.abilities).some(key => nativeAbilitySpellings(known, key).some(definition => {
        const parsed = parseAbilityText(definition.name, definition.desc);
        return parsed && sameSourceValue(enemyAbilityFacts(parsed), ability);
      }))) return card;
      const reach = route.target === "one" && route.most === 1 ? "one creature" : route.target === "many" && route.most === undefined ? "everyone caught" : null;
      if (!reach || route.how !== `${ability.save.toUpperCase()} save DC ${ability.dc} on ${reach}`) return card;
      rules = t(reach === "one creature" ? "{ability} save DC {dc} on one creature." : "{ability} save DC {dc} on everyone caught.", { ability: t(saveWord(ability.save)), dc: ability.dc, context: "table.hand.monster.legendaryRoute" });
    } else if (route.use === "Fling") {
      if (route.target !== "one" || route.rows || route.pick !== "foes" || Object.keys(route).some(key => !["use", "how", "target", "rows", "pick"].includes(key))) return card;
      const parent = sources[0][0].slice(sources[0][0].indexOf("\0") + 1);
      const steps = Object.keys(known.abilities).flatMap(key => {
        const boundary = key.indexOf("\0");
        if (key.slice(0, boundary) !== route.use) return [];
        const fullTraits = [`${route.use}. ${key.slice(boundary + 1)}`];
        return legendaryRoutes({ attacks: [], traits: [], fullTraits }, { name: option.name, cost: option.cost, text: parent })
          .filter(value => value.use === route.use && value.steps.length === 1).flatMap(value => value.steps);
      }).filter(step => step.kind === "fling");
      if (steps.length !== 1 || steps[0].kind !== "fling" || route.how !== `Throws a creature it grapples up to ${steps[0].feet} ft in a random direction, prone`) return card;
      rules = t("Throws a creature it grapples up to {feet} ft in a random direction, prone.", { feet: steps[0].feet, context: "table.hand.monster.legendaryRoute" });
    } else return card;
    const name = parseLegendaryLine(`${translated.name}. ${translated.desc}`).name;
    return { ...card, name: `${name}: ${label}`, description: translated.desc, rules, ...refusalLabel };
  }
  return {
    ...card,
    ...refusalLabel,
    name: parseLegendaryLine(`${translated.name}. ${translated.desc}`).name,
    description: translated.desc,
    // The full published definition replaces the compact route's generated
    // prose. The existing card preview exposes the whole line on every size.
    rules: translated.desc,
  };
}

// Match every canonical fact, including optional riders and spell-attack
// flags, against the complete reviewed source. An unknown/changed attack
// or duplicate name stays literal. No source prose is put over an author's
// text: ordinary cards receive only a title and their generated routine.
export function monsterHandDisplay(cards: HandCard[], enemy: DisplayEnemy, locale: Locale, context?: { lairOptions?: Array<{ slug?: string; line: string }> }): { cards: HandCard[]; manual: string[] } {
  const manual = enemy.actions?.manual ?? [];
  if (locale !== "ru") return { cards, manual };
  const disabledLabel = monsterActionRefusalDisplay(enemy.actions?.refusal, enemy, locale);
  const withActionRefusal = (card: HandCard) => {
    const reason = disabledLabel && card.disabled === enemy.actions?.refusal ? disabledLabel : legendaryCostRefusalDisplay(card, enemy);
    return reason ? { ...card, disabledLabel: reason } : card;
  };
  const known = publishedOwner(enemy.slug);
  const lairOptions = (context?.lairOptions ?? enemy.actions?.lair?.map(option => ({ slug: enemy.slug, line: option.line })) ?? [])
    .map(option => ({ line: option.line, russian: publishedLairText(publishedOwner(option.slug), option.line) ?? option.line }));
  if (!known && !enemy.actionRules?.generatedAttack) {
    const shown = cards.map(card => withActionRefusal(monsterLairCardDisplay(card, enemy, known, lairOptions)));
    return { cards: shown.some((card, index) => card !== cards[index]) ? shown : cards, manual };
  }
  const attacks = enemy.actions?.attacks ?? [];
  const labels = new Map<string, string>();
  const onHits = new Map<string, OnHitRider>();
  for (const attack of attacks) {
    if (attacks.filter(other => other.name === attack.name).length !== 1) continue;
    if (enemy.actionRules?.generatedAttack && attack.name === "Strike") {
      labels.set(attack.name, translate(locale, "Strike", { context: "table.hand.monster.fallbackStrike" }));
      continue;
    }
    const candidates = Object.entries(known?.abilities ?? {}).flatMap(([key, words]) => {
      const split = key.indexOf("\0");
      if (key.slice(0, split) !== attack.name) return [];
      const actual = attack as unknown as Record<string, unknown>;
      const definitions = [{ name: attack.name, desc: key.slice(split + 1) }, known ? normalizedPublishedAbility(known, key) : null];
      const parsed = definitions.flatMap(definition => definition ? [parseAttack({ ...definition, ...known?.attackInputs?.[key] })] : []).find(value => {
        if (!value) return false;
        const expected = enemyAttackFacts(value) as Record<string, unknown>;
        const keys = new Set([...Object.keys(expected), ...Object.keys(actual).filter(field => field !== "swings")]);
        return [...keys].every(field => field === "damage" ? sameDamageExpression(expected[field], actual[field]) : expected[field] === actual[field]);
      });
      return parsed ? [{ name: words.name, onHit: parsed.onHit }] : [];
    });
    const names = new Set(candidates.map(value => value.name));
    if (names.size === 1) {
      labels.set(attack.name, [...names][0]);
      if (candidates[0].onHit) onHits.set(attack.name, candidates[0].onHit);
    }
  }
  const t = (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars);
  const displayedCards = cards.map(card => {
    if (card.intent.card !== "monster" || card.intent.action !== "attack" || !card.intent.attackName) {
      const displayed = monsterLairCardDisplay(abilityCardDisplay(legendaryCardDisplay(card, enemy, known), enemy, known), enemy, known, lairOptions);
      const rider = card.intent.card === "monster" && card.intent.attackName ? onHits.get(card.intent.attackName) : undefined;
      const conditionLabel = rider && card.condition === enemyOnHitLine(rider) ? monsterOnHitDisplay(rider, locale) : "";
      return conditionLabel ? { ...displayed, conditionLabel } : displayed;
    }
    const attackName = card.intent.attackName;
    const attack = attacks.find(value => value.name === attackName);
    const name = labels.get(attackName);
    if (!attack || !name || card.name !== attack.name || card.damage !== attack.damage || card.toHit !== attack.toHit || card.melee !== attack.melee
      || card.range !== attack.range || card.damageType !== attack.type.split("/")[0] || card.condition !== (attack.onHit ?? "")
      || card.dice !== `${attack.damage} ${attack.type}`.trim() || card.save !== null) return card;
    const originalRules = [swingsLine(t, attack.swings), attack.spellAttack ? t("A spell attack.") : ""].filter(Boolean).join(" ");
    const rules = card.rules === originalRules && attack.swings.every(value => labels.has(value))
      ? [swingsLine(t, attack.swings.map(value => labels.get(value)!)), attack.spellAttack ? t("A spell attack.") : ""].filter(Boolean).join(" ")
      : card.rules;
    const conditionLabel = monsterOnHitDisplay(onHits.get(attackName), locale);
    return { ...card, name, rules, ...(conditionLabel ? { conditionLabel } : {}) };
  });
  const displayedManual = known ? manual.map(name => manualCardLabel(known, name)) : manual;
  return { cards: displayedCards.map(withActionRefusal), manual: displayedManual };
}
