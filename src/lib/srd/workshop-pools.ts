import type { WorkshopUse } from "@/lib/srd/workshop-uses";
import type { MagicItemEffect } from "@/lib/srd/magic-items";
import { textKey } from "@/lib/language/text-logic";

// A workshop option pool (homebrew kind "option_pool"): a named list of
// options a class or subclass teaches a set number of, the way the warlock
// learns invocations and the sorcerer metamagic. A homebrew class leaning on
// a pick-from-a-list mechanic could not be written before: the published
// lists live in src/lib/srd/options.json, and nothing let an author add one.
//
// A pool joins those lists at run time (src/lib/srd/options.ts reads the
// registry below), so the builder, the level-up, the owed picks, the legality
// check, the help cards and the storyteller's odm_level_up_options read a
// pool exactly as they read the invocations: a pick is a "choice" feature
// named "<noun>: <option>" ("Trick: Feint"), each option's uses and standing
// effects are the workshop's own (src/lib/srd/workshop-uses.ts,
// workshop-effects.ts), found by that name.
//
// Which classes teach a pool, and how many at each level, is the class's or
// the subclass's to say (its `pools`). Each grant also gives a feature named
// after the pool at the level the first pick arrives, which tells the sheet
// what was learned; a subclass's grant opens only through that feature, so a
// pool reaches only the characters of the table whose subclass it is
// (subclass features come from the table's own extras), never another
// author's subclass that happens to share the name.
//
// Light and pure: the browser pages register what they were sent, the server
// every pool and grant it keeps (src/lib/db/workshop-pool-sync.ts).

export type PoolOptionReq = {
  // A level in the class that teaches the pool.
  level?: number;
  // A level in this class (an SRD id or a workshop class's "homebrew-<id>").
  classId?: string;
  // This subclass, by its name.
  subclass?: string;
  // Another option of the same pool, by its id.
  option?: string;
  // A spell or cantrip the character knows or has prepared.
  spell?: string;
  // A feature the character holds, by its name.
  feature?: string;
};

export type PoolOption = {
  // Fixed when the option is made, so a rename keeps a prerequisite on it.
  id: string;
  name: string;
  d: string;
  uses?: WorkshopUse;
  effects?: MagicItemEffect[];
  req?: PoolOptionReq;
};

export type PoolDef = {
  // The homebrew entry's id.
  id: string;
  name: string;
  // What one option is called on a sheet: "Trick" writes "Trick: Feint".
  noun: string;
  desc: string;
  options: PoolOption[];
};

// "Learn these many new options at these class levels" (level -> new picks),
// and whether a level in the class may trade one pick for another.
export type PoolGrant = { pool: string; gains: Record<string, number>; swap?: boolean };
export type ResolvedPoolGrant = PoolGrant & { def: PoolDef };

export const POOL_KIND_PREFIX = "pool_";
export type PoolKind = `pool_${string}`;

export function poolKind(id: string): PoolKind {
  return `${POOL_KIND_PREFIX}${id}`;
}

export function isPoolKind(kind: string): kind is PoolKind {
  return kind.startsWith(POOL_KIND_PREFIX);
}

// The name a pick is held by on a sheet.
export function poolOptionFeatureName(def: Pick<PoolDef, "noun">, option: Pick<PoolOption, "name">): string {
  return `${def.noun.trim()}: ${option.name.trim()}`;
}

// The feature a grant gives at its first level: the pool's own name.
export function poolOpenerName(def: Pick<PoolDef, "name">): string {
  return def.name.trim();
}

const levelOf = (key: string): number | null => {
  const level = Math.floor(Number(key));
  return key.trim() && Number.isFinite(level) && level >= 1 && level <= 20 ? level : null;
};

// How many options are known at a class level: every gain up to it.
export function poolTotalAt(gains: Record<string, number>, level: number): number {
  let total = 0;
  for (const [key, count] of Object.entries(gains)) {
    const at = levelOf(key);
    if (at !== null && at <= level && Number.isFinite(count) && count > 0) total += Math.floor(count);
  }
  return total;
}

// The first level a grant teaches anything, or null for a grant of none.
export function poolFirstLevel(gains: Record<string, number>): number | null {
  const levels = Object.entries(gains)
    .filter(([, count]) => Number(count) > 0)
    .map(([key]) => levelOf(key))
    .filter((level): level is number => level !== null);
  return levels.length ? Math.min(...levels) : null;
}

// The grant as the option tables count it: descending [level, total known],
// first match wins (src/lib/srd/options.ts Grant.steps).
export function poolSteps(gains: Record<string, number>): Array<[number, number]> {
  const steps: Array<[number, number]> = [];
  let last = 0;
  for (let level = 1; level <= 20; level += 1) {
    const total = poolTotalAt(gains, level);
    if (total !== last) steps.push([level, total]);
    last = total;
  }
  return steps.reverse();
}

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");

function readReq(raw: unknown): PoolOptionReq | undefined {
  if (!isRecord(raw)) return undefined;
  const req: PoolOptionReq = {};
  const level = Math.floor(Number(raw.level));
  if (Number.isFinite(level) && level >= 1 && level <= 20) req.level = level;
  for (const key of ["classId", "subclass", "option", "spell", "feature"] as const) {
    const value = str(raw[key]);
    if (value) req[key] = value;
  }
  return Object.keys(req).length ? req : undefined;
}

// A stored pool read back by its shape alone, for the pages and the
// registry: the save held it to every limit (src/lib/homebrew/
// option-pool-data.ts), and that checker's tables stay out of the pages.
export function readPoolDef(id: string, name: string, data: unknown): PoolDef | null {
  if (!isRecord(data)) return null;
  const noun = str(data.noun);
  const options = (Array.isArray(data.options) ? data.options : []).flatMap((row): PoolOption[] => {
    if (!isRecord(row)) return [];
    const optionName = str(row.name);
    if (!optionName) return [];
    const req = readReq(row.req);
    return [
      {
        id: str(row.id) || textKey(optionName).replace(/[^a-z0-9]+/g, "-") || "option",
        name: optionName,
        d: typeof row.d === "string" ? row.d : "",
        ...(isRecord(row.uses) ? { uses: row.uses as WorkshopUse } : {}),
        ...(Array.isArray(row.effects) && row.effects.length ? { effects: row.effects as MagicItemEffect[] } : {}),
        ...(req ? { req } : {}),
      },
    ];
  });
  return noun && name.trim() && options.length ? { id, name: name.trim(), noun, desc: typeof data.desc === "string" ? data.desc : "", options } : null;
}

// A class's or a subclass's stored grants, by their shape. A grant that
// carries its pool (`def`, added where a page is sent the class) keeps it.
export function readPoolGrants(raw: unknown): Array<PoolGrant & { def?: PoolDef }> {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((row) => {
    if (!isRecord(row)) return [];
    const pool = str(row.pool);
    const gains: Record<string, number> = {};
    if (isRecord(row.gains)) {
      for (const [key, count] of Object.entries(row.gains)) {
        const level = levelOf(key);
        const amount = Math.floor(Number(count));
        if (level !== null && amount > 0) gains[String(level)] = (gains[String(level)] ?? 0) + amount;
      }
    }
    if (!pool || !Object.keys(gains).length) return [];
    const def = isRecord(row.def) ? readPoolDef(str(row.def.id) || pool, str(row.def.name), row.def) : null;
    return [{ pool, gains, ...(row.swap === true ? { swap: true } : {}), ...(def ? { def } : {}) }];
  });
}

// The grants with their pools found, the ones whose pool is gone dropped.
export function resolvePoolGrants(raw: unknown, poolOf: (id: string) => PoolDef | null): ResolvedPoolGrant[] {
  return readPoolGrants(raw).flatMap((grant) => {
    const def = grant.def ?? poolOf(grant.pool);
    return def ? [{ pool: grant.pool, gains: grant.gains, ...(grant.swap ? { swap: true } : {}), def }] : [];
  });
}

// The pool's feature at the level its first pick arrives, added to a class's
// or a subclass's table, and the words it says on a sheet.
export function poolOpenerRows(grants: readonly ResolvedPoolGrant[]): Array<{ level: number; n: string; d: string }> {
  return grants.flatMap((grant) => {
    const first = poolFirstLevel(grant.gains);
    if (first === null) return [];
    return [{ level: first, n: poolOpenerName(grant.def), d: poolGrantWords(grant) }];
  });
}

const ORDINAL = (level: number) => `${level}${level % 10 === 1 && level !== 11 ? "st" : level % 10 === 2 && level !== 12 ? "nd" : level % 10 === 3 && level !== 13 ? "rd" : "th"}`;

// "You learn 2 options of Battle Tricks at 3rd level, and 1 more at 7th and
// 10th. ..." The sheet's and the GM's words for a grant.
export function poolGrantWords(grant: ResolvedPoolGrant): string {
  const rows = Object.entries(grant.gains)
    .map(([level, count]) => [Number(level), count] as const)
    .filter(([, count]) => count > 0)
    .sort((a, b) => a[0] - b[0]);
  if (!rows.length) return "";
  const noun = grant.def.noun.toLowerCase();
  const [[first, count], ...rest] = rows;
  const later = rest.map(([level, more]) => `${more} more at ${ORDINAL(level)}`).join(", ");
  return [
    `You learn ${count} ${noun}${count === 1 ? "" : "s"} of the ${grant.def.name} list at ${ORDINAL(first)} level${later ? `, then ${later}` : ""}.`,
    grant.swap ? `Whenever you gain a level in this class, you may trade one ${noun} you know for another.` : "",
    grant.def.desc.trim(),
  ]
    .filter(Boolean)
    .join(" ");
}

// ---- the registry ----

// Who teaches a pool: the class it is counted in, and whether it opens only
// through the pool's own feature (a subclass's) or for every member of the
// class (a workshop class's own).
export type PoolGrantOwner = { classId: string; viaOpener: boolean };
export type RegisteredPoolGrant = PoolGrantOwner & { kind: PoolKind; opener: string; steps: Array<[number, number]>; swap: boolean };

const POOLS = new Map<string, PoolDef>();
const GRANTS = new Map<string, RegisteredPoolGrant>();
let version = 0;

// Every pool and grant forgotten: the server's, before it registers what it keeps.
export function clearWorkshopPools(): void {
  POOLS.clear();
  GRANTS.clear();
  version += 1;
}

export function registerWorkshopPool(def: PoolDef): void {
  POOLS.set(def.id, def);
  version += 1;
}

// A class's or a subclass's grants, each with its pool. Registered again on
// every page that sends them, so a grant is keyed by who teaches it.
export function registerPoolGrants(owner: PoolGrantOwner, grants: readonly ResolvedPoolGrant[]): void {
  for (const grant of grants) {
    const steps = poolSteps(grant.gains);
    if (!steps.length) continue;
    POOLS.set(grant.def.id, grant.def);
    const kind = poolKind(grant.def.id);
    GRANTS.set(`${owner.classId}|${owner.viaOpener ? textKey(poolOpenerName(grant.def)) : ""}|${kind}`, {
      ...owner,
      kind,
      opener: poolOpenerName(grant.def),
      steps,
      swap: grant.swap === true,
    });
  }
  version += 1;
}

export function workshopPoolOf(kind: string): PoolDef | null {
  return isPoolKind(kind) ? (POOLS.get(kind.slice(POOL_KIND_PREFIX.length)) ?? null) : null;
}

export function workshopPoolDef(id: string): PoolDef | null {
  return POOLS.get(id) ?? null;
}

// The pools some class or subclass teaches: a pool no one teaches opens no
// picks, and its kind is not offered.
export function taughtPoolKinds(): PoolKind[] {
  return [...new Set([...GRANTS.values()].map((grant) => grant.kind))].filter((kind) => workshopPoolOf(kind) !== null);
}

export function workshopPoolGrants(): RegisteredPoolGrant[] {
  return [...GRANTS.values()];
}

// Bumped by every change, for a reader that keeps a derived table.
export function workshopPoolsVersion(): number {
  return version;
}
