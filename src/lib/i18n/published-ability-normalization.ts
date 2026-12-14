import { correctedMonsterData, hasPackCorrection } from "@/lib/bestiary/pack-corrections";
import type { PrintedAbilityTranslations } from "./ru-tables";

type Owner = PrintedAbilityTranslations[string];
type Words = Owner["abilities"][string];
type Definition = { name: string; desc: string };
const cache = new WeakMap<Owner, Map<string, Definition | null>>();
const normalizationOnlySlug = "__russian_display_normalization_only__";

// Printed-block exports flatten whitespace, including list item boundaries.
// Only known published definitions use this alternate parser input; it is
// never applied to incoming author text or returned as a rewritten rule.
export function publishedOptionLineBreaks(desc: string): string {
  return desc.replace(/\s+\*\s+(?=[A-Z][\w'’ -]{1,38}?\.\s)/g, "\n* ");
}

function engineSpelling(owner: Owner, definition: Definition): string | null {
  const document = owner.sourceDocument === "Tome of Beasts 3" ? "tob3" : "__russian_display__";
  if (hasPackCorrection(document, normalizationOnlySlug)) return null;
  const normalized = correctedMonsterData({ document__slug: document, slug: normalizationOnlySlug, actions: [definition] });
  const actions = normalized.actions as Definition[];
  return actions[0]?.desc?.replace(/\s+/g, " ").trim() ?? null;
}

// The expected definition comes only from the reviewed source-repair ledger.
// Its name, engine marker, siblings and publication are checked by the caller.
// Accept the engine's expanded spelling too, without relaxing any of those guards.
export function publishedFragmentDescriptionMatches(owner: Owner, expected: Definition, actual: string): boolean {
  return expected.desc === actual || engineSpelling(owner, expected) === actual;
}

// Some expanded source wording is recognized as executable by the engine.
// Only an explicitly reviewed complete spelling may use its other marker.
export function publishedFragmentEngineMatches(
  expected: { engine: "runs" | "text"; engineNormalized?: { desc: string; engine: "runs" | "text" } },
  actual: { desc: string; engine: "runs" | "text" },
): boolean {
  return expected.engineNormalized?.desc === actual.desc
    ? actual.engine === expected.engineNormalized.engine
    : actual.engine === expected.engine;
}

// Match the engine's spelling of an already reviewed complete definition.
// The sentinel excludes per-creature corrections, which may change rules and
// require a separate translation. No incoming or saved game data is rewritten.
export function normalizedPublishedAbility(owner: Owner, key: string): Definition | null {
  let definitions = cache.get(owner);
  if (!definitions) { definitions = new Map(); cache.set(owner, definitions); }
  if (definitions.has(key)) return definitions.get(key)!;
  const split = key.indexOf("\0");
  if (split < 0) return null;
  const name = key.slice(0, split), desc = key.slice(split + 1);
  const next = engineSpelling(owner, { name, desc });
  // An explicit reviewed binding for the normalized wording takes priority.
  const result = next && next !== desc && !owner.abilities[`${name}\0${next}`] ? { name, desc: next } : null;
  definitions.set(key, result);
  return result;
}

export function publishedAbilityWords(owner: Owner, key: string): Words | undefined {
  const direct = owner.abilities[key];
  if (direct) return direct;
  const matches = Object.entries(owner.abilities).flatMap(([original, words]) => {
    const normalized = normalizedPublishedAbility(owner, original);
    return normalized && `${normalized.name}\0${normalized.desc}` === key ? [words] : [];
  });
  return matches.length === 1 ? matches[0] : undefined;
}
