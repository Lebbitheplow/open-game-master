import { clean, nameKey, numberOf } from "./format-logic.ts";
import { FEATURE_TYPES, prerequisiteText } from "./fivetools-options-logic.ts";
import { entriesProse, type TagRefs } from "./fivetools-text-logic.ts";

// 5etools optional features as workshop option pools (homebrew kind
// "option_pool", src/lib/srd/workshop-pools.ts): one pool for each
// `featureType` code the file's features carry (its invocations, its
// maneuvers), and each class's or subclass's `optionalfeatureProgression`
// as that class teaching the pool, so many picks at these levels. A pick is
// written on a sheet as "<noun>: <option>", so neither may hold a colon or
// a bracket, which the table reads. Pure.

type Json = Record<string, unknown>;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);
const record = (value: unknown): Json => (value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {});

// What the save holds a pool and a grant to (src/lib/homebrew/option-pool-data.ts
// POOL_LIMITS; the suite checks they agree), so the review never refuses a
// pool the reader could have cut to fit and said so.
export const IMPORT_POOL_LIMITS = { noun: 24, options: 40, name: 50, text: 1_500, grants: 3, perLevel: 10, totalPicks: 30 } as const;
const L = IMPORT_POOL_LIMITS;

// A class's grant names its pool by this and the pool's name; the bundle
// import writes it to the pool's id (src/lib/db/workshop-bundle-shelf.ts).
export const POOL_REF = "homebrew:@option_pool:";

// "Ambush (UA)" is "Ambush - UA", and a colon a space.
export function poolSafe(name: string, max: number): string {
  return clean(name.replace(/\s*\(([^)]*)\)/g, " - $1").replace(/[():[\]]/g, " "))
    .slice(0, max)
    .trim();
}

const titled = (value: string) => value.replace(/\b[a-z]/g, (letter) => letter.toUpperCase()).replace(/ Of /g, " of ");
const PLURAL: Record<string, string> = { Metamagic: "Metamagic Options" };

export type ImportPool = { code: string; name: string; noun: string; options: Array<{ name: string; d: string; req?: Json }>; unread: string[]; sources: Json[] };

// One option: its words, and its prerequisite where the pool can hold it (a
// level in the class that teaches it, a spell); any other is told in its
// words.
function optionOf(entity: Json, refs: TagRefs, unread: string[]): { name: string; d: string; req?: Json } | null {
  const name = poolSafe(clean(entity.name), L.name);
  if (!name) return null;
  let d = entriesProse(entity.entries, refs);
  const req: Json = {};
  const alternatives = list(entity.prerequisite).map(record);
  const told: string[] = [];
  if (alternatives.length === 1) {
    const only = alternatives[0];
    const rest: Json = {};
    for (const [key, value] of Object.entries(only)) {
      if (key === "level") req.level = typeof value === "number" ? value : numberOf(record(value).level);
      else if (key === "spell" && list(value).length === 1) req.spell = titled(String(list(value)[0]).split(/[|#]/)[0].trim());
      else if (key === "pact") told.push(`Pact of the ${titled(clean(value))}`);
      else if (key === "patron") told.push(`The ${titled(clean(value))} patron`);
      else rest[key] = value;
    }
    if (Object.keys(rest).length) told.push(prerequisiteText([rest]) || Object.keys(rest).join(", "));
  } else if (alternatives.length > 1) told.push(prerequisiteText(alternatives));
  if (typeof req.level !== "number" || req.level < 1 || req.level > 20) delete req.level;
  const words = told.filter(Boolean).join("; ");
  if (words) {
    d = `Prerequisite: ${words}. ${d}`.trim();
    unread.push(`${name}: its prerequisite (${words}) is told in its words; a pool holds a level, a spell, a feature or another option.`);
  }
  if (d.length > L.text) unread.push(`The words of ${name} are longer than an option holds; their end was left out.`);
  return { name, d: d.slice(0, L.text), ...(Object.keys(req).length ? { req } : {}) };
}

// The file's pools, by featureType code, each named as the list a class
// that teaches it names it ("Eldritch Invocations"), else by its kind.
export function poolsOf(features: Json[], teaching: Json[], refs: TagRefs): Map<string, ImportPool> {
  const listNames = new Map<string, string>();
  for (const holder of teaching) {
    for (const progression of list(holder.optionalfeatureProgression).map(record)) {
      for (const code of list(progression.featureType).map(String)) if (clean(progression.name) && !listNames.has(code)) listNames.set(code, clean(progression.name));
    }
  }
  const pools = new Map<string, ImportPool>();
  const taken = new Set<string>();
  for (const entity of features) {
    for (const code of list(entity.featureType).map(String)) {
      let pool = pools.get(code);
      if (!pool) {
        const kind = FEATURE_TYPES[code];
        const listName = listNames.get(code);
        const noun = poolSafe(kind ?? listName?.replace(/s$/, "") ?? "Option", L.noun) || "Option";
        let name = poolSafe(listName ?? (kind ? (PLURAL[kind] ?? `${kind}s`) : `${code} Options`), 80);
        for (let count = 2; taken.has(nameKey(name)); count += 1) name = `${poolSafe(listName ?? kind ?? code, 76)} ${count}`;
        taken.add(nameKey(name));
        pool = { code, name, noun, options: [], unread: [], sources: [] };
        pools.set(code, pool);
      }
      const option = optionOf(entity, refs, pool.unread);
      if (!option || pool.options.some((kept) => nameKey(kept.name) === nameKey(option.name))) continue;
      pool.options.push(option);
      pool.sources.push(entity);
    }
  }
  for (const pool of pools.values()) {
    if (pool.options.length > L.options) {
      const left = pool.options.slice(L.options).map((option) => option.name);
      pool.unread.push(`It holds ${pool.options.length} options; a pool holds ${L.options}, so these were left out: ${left.slice(0, 6).join(", ")}${left.length > 6 ? ` and ${left.length - 6} more` : ""}.`);
      pool.options = pool.options.slice(0, L.options);
    }
  }
  return pools;
}

// Known picks at each class level, from a progression written as a map
// ({"2": 2, "5": 3}) or a list of twenty totals.
function totalsOf(progression: unknown): number[] {
  const totals = Array.from({ length: 21 }, () => 0);
  if (Array.isArray(progression)) {
    progression.slice(0, 20).forEach((count, index) => (totals[index + 1] = numberOf(count) ?? 0));
  } else {
    for (const [key, count] of Object.entries(record(progression))) {
      const level = Math.floor(Number(key));
      if (level >= 1 && level <= 20) totals[level] = numberOf(count) ?? 0;
    }
    for (let level = 2; level <= 20; level += 1) totals[level] = Math.max(totals[level], totals[level - 1]);
  }
  return totals;
}

// The pools a class or a subclass teaches, as its grants: new picks by the
// level they arrive at.
export function poolGrantsOf(entity: Json, pools: Map<string, ImportPool>): { grants: Array<{ pool: string; gains: Record<string, number> }>; unread: string[]; taught: Array<{ pool: string; levels: number[] }> } {
  const grants: Array<{ pool: string; gains: Record<string, number> }> = [];
  const taught: Array<{ pool: string; levels: number[] }> = [];
  const unread: string[] = [];
  for (const progression of list(entity.optionalfeatureProgression).map(record)) {
    const label = clean(progression.name) || "a list of options";
    const pool = list(progression.featureType).map((code) => pools.get(String(code))).find((found) => found && found.options.length);
    if (!pool) {
      unread.push(`It teaches ${label} from options this file does not carry; teach a pool of them in the editor.`);
      continue;
    }
    if (grants.length >= L.grants) {
      unread.push(`It teaches more than ${L.grants} lists of options; ${label} was left out.`);
      continue;
    }
    if (grants.some((grant) => grant.pool === `${POOL_REF}${pool.name}`)) continue;
    const totals = totalsOf(progression.progression);
    const gains: Record<string, number> = {};
    let total = 0;
    for (let level = 1; level <= 20; level += 1) {
      const fresh = Math.min(L.perLevel, Math.max(0, totals[level] - totals[level - 1]), L.totalPicks - total);
      if (fresh > 0) {
        gains[String(level)] = fresh;
        total += fresh;
      }
    }
    if (totals[20] > L.totalPicks) unread.push(`${label} teaches ${totals[20]} picks; a pool is taught ${L.totalPicks} at most.`);
    if (!total) {
      unread.push(`${label} teaches no picks at any level, so it was left out.`);
      continue;
    }
    grants.push({ pool: `${POOL_REF}${pool.name}`, gains });
    taught.push({ pool: pool.name, levels: Object.keys(gains).map(Number) });
  }
  return { grants, unread, taught };
}
