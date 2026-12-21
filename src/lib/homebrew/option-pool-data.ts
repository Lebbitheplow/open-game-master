import { uniqueVariantId } from "@/lib/content/species-variants";
import { normalizeFeatureEffects } from "@/lib/homebrew/feature-effect-data";
import { textKey } from "@/lib/language/text-logic";
import { HOMEBREW_DESC_MAX } from "@/lib/schemas/homebrew";
import { checkWorkshopUse } from "@/lib/srd/workshop-uses";
import type { PoolGrant, PoolOption, PoolOptionReq } from "@/lib/srd/workshop-pools";

// The save's check of a workshop option pool (homebrew kind "option_pool",
// src/lib/srd/workshop-pools.ts) and of the grants a class or a subclass
// makes of one. Every limit is refused by name, never cut to fit, since the
// save is someone's own writing (the species choice's rule,
// src/lib/content/species-variants.ts).

// "<noun>: <name>" stays inside the 80 letters a sheet keeps of a
// feature's name: 24 + 2 + 50.
export const POOL_LIMITS = {
  noun: 24,
  options: 40,
  name: 50,
  id: 40,
  text: 1_500,
  textRef: 80,
  // Pools a class or a subclass teaches, and picks one grant hands out in
  // all and at one level.
  grants: 3,
  totalPicks: 30,
  perLevel: 10,
} as const;

const L = POOL_LIMITS;
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// The table reads a colon as a pick's prefix and a bracket as a note on a
// name (src/lib/srd/feature-names.ts), so neither may sit inside one.
const RESERVED = /[():]/;

type Raw = Record<string, unknown>;
const isRecord = (value: unknown): value is Raw => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const quoted = (name: string) => `"${name.length > 40 ? `${name.slice(0, 40)}...` : name}"`;

export type OptionPoolData = { desc: string; noun: string; options: PoolOption[] };

export function blankOptionPoolData(): OptionPoolData {
  return { desc: "", noun: "", options: [] };
}

function checkReq(raw: unknown, where: string): { req?: PoolOptionReq } | { error: string } {
  if (raw == null) return {};
  if (!isRecord(raw)) return { error: `${where}: its prerequisites are a list of picks.` };
  const req: PoolOptionReq = {};
  if (raw.level != null && raw.level !== "") {
    const level = Number(raw.level);
    if (!Number.isInteger(level) || level < 1 || level > 20) {
      return { error: `${where} needs a class level from 1 to 20, not "${String(raw.level)}".` };
    }
    if (level > 1) req.level = level;
  }
  for (const key of ["classId", "subclass", "option", "spell", "feature"] as const) {
    const value = raw[key];
    if (value == null || value === "") continue;
    if (typeof value !== "string") return { error: `${where}: a prerequisite is a name.` };
    const trimmed = value.trim();
    if (trimmed.length > L.textRef) return { error: `${where}: the prerequisite ${quoted(trimmed)} is ${trimmed.length} characters; a name holds ${L.textRef}.` };
    if (trimmed) req[key] = trimmed;
  }
  return Object.keys(req).length ? { req } : {};
}

// The pool as stored, or the reason it cannot be one.
export function checkOptionPool(raw: unknown): { data: OptionPoolData } | { error: string } {
  const source = isRecord(raw) ? raw : {};
  const noun = typeof source.noun === "string" ? source.noun.trim() : "";
  if (!noun) {
    return { error: "Say what one option is called, such as Trick or Technique: a pick is written on a sheet as \"Trick: Feint\"." };
  }
  if (noun.length > L.noun) {
    return { error: `What one option is called, ${quoted(noun)}, is ${noun.length} characters; it holds ${L.noun}.` };
  }
  if (RESERVED.test(noun)) {
    return { error: `What one option is called, ${quoted(noun)}, cannot hold brackets or a colon: the table reads those.` };
  }
  const rows = Array.isArray(source.options) ? source.options : [];
  if (!rows.length) {
    return { error: "A pool holds at least one option." };
  }
  if (rows.length > L.options) {
    return { error: `A pool holds ${L.options} options at most; this one has ${rows.length}.` };
  }
  const asked = new Set(rows.map((row) => (isRecord(row) && typeof row.id === "string" ? row.id.trim() : "")).filter(Boolean));
  const ids = new Set<string>();
  const names = new Set<string>();
  const options: PoolOption[] = [];
  for (const [index, row] of rows.entries()) {
    if (!isRecord(row)) return { error: `Option ${index + 1} is not an option.` };
    const name = typeof row.name === "string" ? row.name.trim() : "";
    if (!name) return { error: `Option ${index + 1} needs a name.` };
    const where = quoted(name);
    if (name.length > L.name) return { error: `${where} is a name of ${name.length} characters; an option's name holds ${L.name}.` };
    if (RESERVED.test(name)) return { error: `${where}: an option's name cannot hold brackets or a colon.` };
    if (names.has(textKey(name))) return { error: `Two options are called ${where}; give each its own name.` };
    const sent = typeof row.id === "string" ? row.id.trim() : "";
    if (sent && (sent.length > L.id || !ID.test(sent))) {
      return { error: `${where}: its id "${sent}" is not lower-case letters and numbers joined by dashes, ${L.id} at most.` };
    }
    if (sent && ids.has(sent)) return { error: `Two options share the id "${sent}"; each option keeps its own.` };
    const id = sent || uniqueVariantId(name, [...ids, ...asked]);
    if (row.d != null && typeof row.d !== "string") return { error: `${where}: its words are text.` };
    const d = typeof row.d === "string" ? row.d.trim() : "";
    if (d.length > L.text) return { error: `${where}'s words run to ${d.length} characters; an option's words hold ${L.text}.` };
    const req = checkReq(row.req, where);
    if ("error" in req) return req;
    const uses = checkWorkshopUse(row.uses);
    const effects = normalizeFeatureEffects(row.effects);
    ids.add(id);
    names.add(textKey(name));
    options.push({ id, name, d, ...(uses ? { uses } : {}), ...(effects.length ? { effects } : {}), ...(req.req ? { req: req.req } : {}) });
  }
  // An option's prerequisite names another of the pool, never itself, and
  // never in a ring (A needs B needs A), which no one could ever learn.
  for (const option of options) {
    const needed = option.req?.option;
    if (!needed) continue;
    if (!ids.has(needed)) return { error: `${quoted(option.name)} needs an option the pool no longer holds; pick another or clear it.` };
    const seen = new Set([option.id]);
    for (let at: string | undefined = needed; at; at = options.find((entry) => entry.id === at)?.req?.option) {
      if (seen.has(at)) return { error: `${quoted(option.name)}'s prerequisites lead back to itself, so it could never be learned.` };
      seen.add(at);
    }
  }
  const desc = typeof source.desc === "string" ? source.desc.slice(0, HOMEBREW_DESC_MAX) : "";
  return { data: { desc, noun, options } };
}

// A class's or a subclass's pools: each pool once, a level's picks from 1
// to 10, all of a grant's picks 30 at most. Null pools for none.
export function checkPoolGrants(raw: unknown): { pools: PoolGrant[] } | { error: string } {
  if (raw == null) return { pools: [] };
  if (!Array.isArray(raw)) return { error: "A class's option pools are a list." };
  if (raw.length > L.grants) return { error: `A class or subclass teaches ${L.grants} option pools at most; this one has ${raw.length}.` };
  const seen = new Set<string>();
  const pools: PoolGrant[] = [];
  for (const [index, row] of raw.entries()) {
    if (!isRecord(row)) return { error: `Option pool ${index + 1} is not a pool.` };
    const pool = typeof row.pool === "string" ? row.pool.trim() : "";
    if (!pool) return { error: `Option pool ${index + 1}: pick the pool it teaches.` };
    if (seen.has(pool)) return { error: "The same option pool is taught twice; put both rows' picks in one." };
    seen.add(pool);
    const gains: Record<string, number> = {};
    for (const [key, count] of Object.entries(isRecord(row.gains) ? row.gains : {})) {
      const level = Number(key);
      const amount = Number(count);
      if (!Number.isInteger(level) || level < 1 || level > 20) return { error: `Option pool ${index + 1}: picks arrive at a class level from 1 to 20, not "${key}".` };
      if (!Number.isInteger(amount) || amount < 0 || amount > L.perLevel) return { error: `Option pool ${index + 1}: a level teaches 0 to ${L.perLevel} picks, not ${String(count)}.` };
      if (amount) gains[String(level)] = amount;
    }
    const total = Object.values(gains).reduce((sum, amount) => sum + amount, 0);
    if (!total) return { error: `Option pool ${index + 1} teaches no picks: give at least one level a pick.` };
    if (total > L.totalPicks) return { error: `Option pool ${index + 1} teaches ${total} picks; a pool is taught ${L.totalPicks} at most.` };
    pools.push({ pool, gains, ...(row.swap === true ? { swap: true } : {}) });
  }
  return { pools };
}

// The picks a pool's edit renames, by the option's id: "<old noun>: <old
// name>" (its key) to "<new noun>: <new name>", for every option kept whose
// held name changed. Empty when none did.
export function poolPickRenames(before: unknown, after: unknown): Map<string, string> {
  const out = new Map<string, string>();
  const read = (raw: unknown) => {
    const data = isRecord(raw) ? raw : {};
    const noun = typeof data.noun === "string" ? data.noun.trim() : "";
    const options = (Array.isArray(data.options) ? data.options : []).filter(isRecord);
    return { noun, options };
  };
  const was = read(before);
  const now = read(after);
  if (!was.noun || !now.noun) return out;
  for (const option of now.options) {
    const old = was.options.find((entry) => typeof entry.id === "string" && entry.id === option.id);
    const from = old && typeof old.name === "string" ? `${was.noun}: ${old.name.trim()}` : "";
    const to = typeof option.name === "string" ? `${now.noun}: ${option.name.trim()}` : "";
    if (from && to && textKey(from) !== textKey(to)) out.set(textKey(from), to);
  }
  return out;
}
