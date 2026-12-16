import { applyRecipe, normalizeRecipe, type AdjustRecipe } from "@/lib/bestiary/adjust-logic";
import { abilityLabel, attackLabel } from "@/lib/bestiary/borrow";
import { lineName } from "@/lib/bestiary/block-sections";
import { crLabel } from "@/lib/bestiary/derive-cr";
import { formatTerms, parseTerms } from "@/lib/bestiary/kit";
import { checkMonsterDraft, MONSTER_NAME_MAX, type MonsterDraft } from "@/lib/bestiary/monster-draft";
import type { EnemyStats } from "@/lib/bestiary/statblock";
import { abilityKey, type MonsterAbility } from "@/lib/dm/monster-abilities";
import { xpForCr } from "@/lib/srd/encounter-math";
import { textKey } from "@/lib/language/text-logic";

// The creature a workshop monster was copied from, kept whole on the copy:
// what its adjustments are laid over, what "what changed" is measured
// against, and what a reset puts back. Whole and not a catalog slug, so it
// answers on a server without the content pack and after a book's reading
// is corrected. Pure.

export type MonsterOrigin = {
  name: string;
  document?: string;
  rulebook?: string;
  // True for a monster that is nobody's copy, kept from just before its
  // first adjustment.
  own?: true;
  stats: EnemyStats;
  extraDamagePerRound: number;
};

const words = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

export function originOf(draft: MonsterDraft, from: { name: string; document?: string; rulebook?: string; own?: true }): MonsterOrigin {
  return { ...from, stats: draft.stats, extraDamagePerRound: draft.extraDamagePerRound };
}

// An origin from a client or a stored row: its block is held to the same
// rules as any draft's, and one that does not hold is no origin.
export function normalizeOrigin(raw: unknown): MonsterOrigin | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const source = raw as Record<string, unknown>;
  const name = words(source.name, MONSTER_NAME_MAX);
  if (!name || !source.stats || typeof source.stats !== "object") {
    return null;
  }
  const checked = checkMonsterDraft({ ...(source.stats as object), name, extraDamagePerRound: source.extraDamagePerRound });
  if ("error" in checked) {
    return null;
  }
  const document = words(source.document, 120);
  const rulebook = words(source.rulebook, 120);
  return {
    name,
    ...(document ? { document } : {}),
    ...(rulebook ? { rulebook } : {}),
    ...(source.own === true ? { own: true as const } : {}),
    stats: checked.draft.stats,
    extraDamagePerRound: checked.draft.extraDamagePerRound,
  };
}

export function originDraft(origin: MonsterOrigin, name: string): MonsterDraft {
  return { name, stats: origin.stats, extraDamagePerRound: origin.extraDamagePerRound };
}

// The name a copy opens under: one of its own, since a monster answers to
// its name wherever a fight starts and two that share one are told apart by
// nothing. "Owlbear Variant", then "Owlbear Variant 2".
export function variantName(name: string, taken: readonly string[]): string {
  const base = `${name.trim().replace(/ Variant(?: \d+)?$/, "").slice(0, MONSTER_NAME_MAX - 12)} Variant`;
  const used = new Set(taken.map(textKey));
  let next = base;
  for (let count = 2; used.has(textKey(next)); count += 1) next = `${base} ${count}`;
  return next;
}

// ---- laying a recipe over a creature someone has edited ----

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

// Equal whatever order the fields were written in, and with a field left out
// the same as one set to undefined.
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((entry, index) => sameValue(entry, b[index]));
  if (isObject(a) && isObject(b)) return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => sameValue(a[key], b[key]));
  return false;
}

// Rows of two lists, each with its counterpart: the same name first, then
// what is left over in order, which is where a renamed breath finds its own.
function pairRows<T>(before: readonly T[], now: readonly T[], keyOf: (row: T) => string): Array<{ before?: T; now?: T }> {
  const left = [...now];
  const pairs: Array<{ before?: T; now?: T }> = before.map((row) => {
    const at = left.findIndex((entry) => keyOf(entry) === keyOf(row));
    return { before: row, now: at >= 0 ? left.splice(at, 1)[0] : undefined };
  });
  for (const pair of pairs) {
    if (!pair.now && left.length) pair.now = left.shift();
  }
  return [...pairs, ...left.map((row) => ({ now: row }))];
}

const lineKey = (line: string) => abilityKey(lineName(line));

const TERM_FIELDS = new Set(["resist", "immune", "vulnerable", "conditionImmune", "conditionResist", "conditionVulnerable"]);

function mergeTerms(before: string, after: string, mine: string): string {
  const had = parseTerms(before).map(textKey);
  const has = parseTerms(after).map(textKey);
  return formatTerms([
    ...parseTerms(mine).filter((term) => !had.includes(textKey(term)) || has.includes(textKey(term))),
    ...parseTerms(after).filter((term) => !had.includes(textKey(term))),
  ]);
}

// What a row of a list is told apart by: an attack's or an ability's name,
// the name a trait line opens with. Null for a row that has none.
const rowKey = (row: unknown): string | null => (typeof row === "string" ? lineKey(row) : isObject(row) && typeof row.name === "string" ? textKey(row.name) : null);

// `before` is the block the last recipe made, `after` the one the new recipe
// makes, and `mine` is `before` with whatever its author did since. Anything
// they left alone takes the new value; anything they changed stays theirs.
function merge(before: unknown, after: unknown, mine: unknown, field = ""): unknown {
  if (sameValue(before, after)) return mine;
  if (sameValue(before, mine)) return after;
  if (TERM_FIELDS.has(field)) return mergeTerms(String(before ?? ""), String(after ?? ""), String(mine ?? ""));
  if (isObject(before) && isObject(after) && isObject(mine)) {
    const out: Record<string, unknown> = {};
    for (const key of new Set([...Object.keys(mine), ...Object.keys(after), ...Object.keys(before)])) {
      const value = merge(before[key], after[key], mine[key], key);
      if (value !== undefined) out[key] = value;
    }
    return out;
  }
  if (Array.isArray(before) && Array.isArray(after) && Array.isArray(mine)) {
    // A routine names attacks by place and has no name of its own, so one
    // its author edited stays as edited.
    if (![...before, ...after, ...mine].every((row) => rowKey(row) !== null)) return mine;
    const slots = mine.map((row) => ({ row, taken: false, gone: false }));
    const added: unknown[] = [];
    for (const pair of pairRows<unknown>(before, after, (row) => rowKey(row) ?? "")) {
      if (pair.before === undefined) {
        added.push(pair.now);
        continue;
      }
      const slot =
        slots.find((entry) => !entry.taken && sameValue(entry.row, pair.before)) ?? slots.find((entry) => !entry.taken && rowKey(entry.row) === rowKey(pair.before));
      // Gone already: its author took it off, so nothing of it comes back.
      if (!slot) continue;
      slot.taken = true;
      if (pair.now !== undefined) slot.row = merge(pair.before, pair.now, slot.row);
      else slot.gone = sameValue(slot.row, pair.before);
    }
    const kept = slots.filter((slot) => !slot.gone).map((slot) => slot.row);
    return [...kept, ...added.filter((row) => !kept.some((entry) => rowKey(entry) === rowKey(row)))];
  }
  return mine;
}

// As a save would keep it: a saved draft went through this check, so what it
// is compared with has to have been through it too, or a line the check cut
// to length would read as its author's own edit.
function settled(draft: MonsterDraft): MonsterDraft {
  const checked = checkMonsterDraft({ ...draft.stats, name: draft.name || "Monster", extraDamagePerRound: draft.extraDamagePerRound });
  return "error" in checked ? draft : { ...checked.draft, name: draft.name };
}

export function adjustDraft(draft: MonsterDraft, origin: MonsterOrigin, was: AdjustRecipe, recipe: AdjustRecipe): MonsterDraft {
  const base = originDraft(origin, draft.name);
  const before = settled(applyRecipe(base, was));
  const after = settled(applyRecipe(base, recipe));
  const stats = merge(before.stats, after.stats, draft.stats) as EnemyStats;
  // Experience is the rating's, never a number of its own.
  const xp = stats.cr === origin.stats.cr ? origin.stats.xp : xpForCr(stats.cr);
  return {
    name: draft.name,
    stats: { ...stats, xp },
    extraDamagePerRound: draft.extraDamagePerRound === before.extraDamagePerRound ? after.extraDamagePerRound : draft.extraDamagePerRound,
  };
}

export { normalizeRecipe };

// ---- what changed ----

export type MonsterChange = {
  id: string;
  // What changed, as the dictionary key that names it, or for an attack, an
  // ability or a trait its own name.
  label: string;
  own?: boolean;
  // Empty where the block had, or has, nothing there.
  from: string;
  to: string;
  reset: (draft: MonsterDraft) => MonsterDraft;
};

const signed = (value: number) => (value >= 0 ? `+${value}` : String(value));

type Field = { key: keyof EnemyStats; label: string; show: (value: unknown) => string };
const plain = (value: unknown) => (value === undefined || value === null ? "" : String(value));
// Only the parts of a set that differ are worth reading: one save of six.
const bonuses = (value: unknown) => (isObject(value) ? Object.entries(value).map(([key, entry]) => `${key} ${typeof entry === "number" ? signed(entry) : plain(entry)}`) : []);
const figures = (value: unknown) => (isObject(value) ? Object.entries(value).map(([key, entry]) => `${key === "passivePerception" ? "passive" : key} ${plain(entry)}`) : []);

const FIELDS: Field[] = [
  { key: "cr", label: "Challenge", show: (value) => crLabel(Number(value ?? 0)) },
  { key: "ac", label: "AC", show: plain },
  { key: "maxHp", label: "Hit points", show: plain },
  { key: "attacksPerTurn", label: "Swings", show: (value) => plain(value ?? 1) },
  { key: "dexMod", label: "Dex mod", show: (value) => signed(Number(value ?? 0)) },
  { key: "size", label: "Size", show: plain },
  { key: "type", label: "Creature type", show: plain },
  { key: "speed", label: "Speed", show: plain },
  { key: "resist", label: "Resistant to", show: plain },
  { key: "immune", label: "Immune to", show: plain },
  { key: "vulnerable", label: "Vulnerable to", show: plain },
  { key: "conditionImmune", label: "Immune to conditions", show: plain },
  { key: "languages", label: "Languages", show: plain },
  { key: "alignment", label: "Alignment", show: plain },
];

// Sets of small numbers, shown by the entries that differ.
const SETS: Array<{ key: "abilities" | "saveMods" | "skills" | "senses"; label: string; show: (value: unknown) => string[] }> = [
  { key: "abilities", label: "Ability scores", show: figures },
  { key: "saveMods", label: "Saving throws", show: bonuses },
  { key: "skills", label: "Skills", show: bonuses },
  { key: "senses", label: "Senses", show: figures },
];

const castingText = (value: EnemyStats["spellcasting"]) =>
  value ? [value.dc ? `DC ${value.dc}` : "", value.attack !== undefined ? signed(value.attack) : "", value.spells.map((spell) => spell.name).join(", ")].filter(Boolean).join(", ") : "";
const regenerationText = (value: EnemyStats["regeneration"]) => (value ? [String(value.amount), value.stoppedBy.join(", ")].filter(Boolean).join(", ") : "");
const routineText = (value: EnemyStats["routines"]) => (value ?? []).map((steps) => steps.map((step) => `${step.count} x ${step.attack}`).join(", ")).join(" / ");

const withStats = (draft: MonsterDraft, patch: Partial<EnemyStats>): MonsterDraft => ({ ...draft, stats: { ...draft.stats, ...patch } });

// A row as "what changed" words it: without its name where the two sides
// share one, since the line opens with that name already.
function unnamed(text: string, name: string, shared: boolean): string {
  return shared && text.slice(0, name.length) === name ? text.slice(name.length).replace(/^[:.]?\s+/, "").replace(/^\((.*)\)$/, "$1") : text;
}

// A list with one row put back as it was: in its counterpart's place, at its
// old place when it was removed, or gone when it was added.
function putBack<T>(list: readonly T[], isNow: (row: T) => boolean, before: T | undefined, at: number): T[] {
  const index = list.findIndex(isNow);
  if (before === undefined) return list.filter((_, position) => position !== index);
  if (index < 0) return [...list.slice(0, at), before, ...list.slice(at)];
  return list.map((row, position) => (position === index ? before : row));
}

// A line put back goes back everywhere the block keeps it: the compact line
// the prompt prints, the uncut ones, and the printed block the GM reads.
function restoreLines(draft: MonsterDraft, origin: EnemyStats, nowKey: string | null, beforeKey: string | null): MonsterDraft {
  const stats = draft.stats;
  // By name, and every line of it: a kraken prints its Lightning Storm once
  // as an action and once as the legendary action that uses it.
  const restore = (now: string[] | undefined, before: string[] | undefined) => {
    if (!now) return now;
    const old = (before ?? []).filter((line) => beforeKey !== null && lineKey(line) === beforeKey);
    const out = now.flatMap((line) => (nowKey !== null && lineKey(line) === nowKey ? old.splice(0, 1) : [line]));
    for (const line of old) out.splice((before ?? []).indexOf(line), 0, line);
    return out;
  };
  const printed = stats.printed;
  const entries = (key: "traits" | "actions" | "bonus" | "reactions" | "legendary") => {
    const rows = printed?.[key];
    const old = origin.printed?.[key]?.find((row) => beforeKey !== null && abilityKey(row.name) === beforeKey);
    return rows && old ? rows.map((row) => (abilityKey(row.name) === nowKey ? old : row)) : rows;
  };
  const bonus = entries("bonus");
  return withStats(draft, {
    traits: restore(stats.traits, origin.traits) ?? [],
    ...(stats.fullTraits ? { fullTraits: restore(stats.fullTraits, origin.fullTraits) } : {}),
    ...(stats.fullLegendary ? { fullLegendary: restore(stats.fullLegendary, origin.fullLegendary) } : {}),
    ...(printed
      ? { printed: { ...printed, traits: entries("traits") ?? [], actions: entries("actions") ?? [], reactions: entries("reactions") ?? [], legendary: entries("legendary") ?? [], ...(bonus ? { bonus } : {}) } }
      : {}),
  });
}

export function changesFrom(draft: MonsterDraft, origin: MonsterOrigin): MonsterChange[] {
  const now = draft.stats;
  const was = origin.stats;
  const out: MonsterChange[] = [];

  for (const field of FIELDS) {
    const from = field.show(was[field.key]);
    const to = field.show(now[field.key]);
    if (from !== to) {
      out.push({
        id: field.key,
        label: field.label,
        from,
        to,
        reset: (current) => withStats(current, { [field.key]: was[field.key], ...(field.key === "cr" ? { xp: was.xp } : {}) }),
      });
    }
  }
  for (const set of SETS) {
    if (!sameValue(was[set.key] ?? {}, now[set.key] ?? {})) {
      const before = set.show(was[set.key]);
      const after = set.show(now[set.key]);
      out.push({
        id: set.key,
        label: set.label,
        from: before.filter((entry) => !after.includes(entry)).join(", "),
        to: after.filter((entry) => !before.includes(entry)).join(", "),
        reset: (current) => withStats(current, { [set.key]: was[set.key] }),
      });
    }
  }

  const keyed = (row: { name: string }) => textKey(row.name);
  for (const pair of pairRows(was.attacks, now.attacks, keyed)) {
    if (!sameValue(pair.before, pair.now)) {
      const nowKey = pair.now ? keyed(pair.now) : null;
      out.push({
        id: `attack:${nowKey ?? ""}:${pair.before ? keyed(pair.before) : ""}`,
        label: (pair.now ?? pair.before)!.name,
        own: true,
        from: pair.before ? unnamed(attackLabel(pair.before), pair.before.name, !pair.now || pair.now.name === pair.before.name) : "",
        to: pair.now ? unnamed(attackLabel(pair.now), pair.now.name, !pair.before || pair.now.name === pair.before.name) : "",
        reset: (current) =>
          restoreLines(
            withStats(current, {
              attacks: putBack(current.stats.attacks, (row) => nowKey !== null && keyed(row) === nowKey, pair.before, pair.before ? was.attacks.indexOf(pair.before) : 0),
              // A routine calls its attacks by name.
              ...(pair.before && pair.now && pair.before.name !== pair.now.name && current.stats.routines
                ? { routines: current.stats.routines.map((steps) => steps.map((step) => (textKey(step.attack) === nowKey ? { ...step, attack: pair.before!.name } : step))) }
                : {}),
            }),
            was,
            pair.now ? abilityKey(pair.now.name) : null,
            pair.before ? abilityKey(pair.before.name) : null,
          ),
      });
    }
  }

  // An ability and the line that prints it are one thing to a reader.
  const told = new Set<string>();
  const abilityKeyOf = (row: MonsterAbility) => abilityKey(row.name);
  for (const pair of pairRows(was.specials ?? [], now.specials ?? [], abilityKeyOf)) {
    const nowKey = pair.now ? abilityKeyOf(pair.now) : null;
    const beforeKey = pair.before ? abilityKeyOf(pair.before) : null;
    for (const key of [nowKey, beforeKey]) if (key) told.add(key);
    const lineNow = now.traits.filter((line) => nowKey !== null && lineKey(line) === nowKey).join(" ");
    const lineWas = was.traits.filter((line) => beforeKey !== null && lineKey(line) === beforeKey).join(" ");
    if (sameValue(pair.before, pair.now) && lineNow === lineWas) continue;
    const sameLabel = pair.before && pair.now && abilityLabel(pair.before) === abilityLabel(pair.now);
    out.push({
      id: `ability:${nowKey ?? ""}:${beforeKey ?? ""}`,
      label: (pair.now ?? pair.before)!.name,
      own: true,
      from: sameLabel ? lineWas : pair.before ? unnamed(abilityLabel(pair.before), pair.before.name, !pair.now || pair.now.name === pair.before.name) : "",
      to: sameLabel ? lineNow : pair.now ? unnamed(abilityLabel(pair.now), pair.now.name, !pair.before || pair.now.name === pair.before.name) : "",
      reset: (current) => {
        const list = putBack(current.stats.specials ?? [], (row) => nowKey !== null && abilityKeyOf(row) === nowKey, pair.before, pair.before ? (was.specials ?? []).indexOf(pair.before) : 0);
        return restoreLines(withStats(current, { specials: list.length ? list : undefined }), was, nowKey, beforeKey);
      },
    });
  }
  const untold = (lines: string[]) => lines.filter((line) => !told.has(lineKey(line)));
  for (const pair of pairRows(untold(was.traits), untold(now.traits), lineKey)) {
    if (pair.before !== pair.now) {
      const nowKey = pair.now === undefined ? null : lineKey(pair.now);
      const beforeKey = pair.before === undefined ? null : lineKey(pair.before);
      out.push({
        id: `line:${nowKey ?? ""}:${beforeKey ?? ""}`,
        label: lineName((pair.now ?? pair.before)!),
        own: true,
        from: unnamed(pair.before ?? "", lineName(pair.before ?? ""), pair.now === undefined || nowKey === beforeKey),
        to: unnamed(pair.now ?? "", lineName(pair.now ?? ""), pair.before === undefined || nowKey === beforeKey),
        reset: (current) => restoreLines(current, was, nowKey, beforeKey),
      });
    }
  }

  const whole: Array<{ key: "spellcasting" | "regeneration" | "routines" | "legendaryAttacks" | "lairOptions" | "environment"; label: string; from: string; to: string }> = [
    { key: "spellcasting", label: "Spellcasting", from: castingText(was.spellcasting), to: castingText(now.spellcasting) },
    { key: "regeneration", label: "Regeneration", from: regenerationText(was.regeneration), to: regenerationText(now.regeneration) },
    { key: "routines", label: "Multiattack", from: routineText(was.routines), to: routineText(now.routines) },
    { key: "legendaryAttacks", label: "Legendary attacks", from: (was.legendaryAttacks ?? []).map(attackLabel).join("; "), to: (now.legendaryAttacks ?? []).map(attackLabel).join("; ") },
    { key: "lairOptions", label: "Lair actions", from: (was.lairOptions ?? []).join(" "), to: (now.lairOptions ?? []).join(" ") },
    { key: "environment", label: "Habitat", from: (was.environment ?? []).join(", "), to: (now.environment ?? []).join(", ") },
  ];
  for (const entry of whole) {
    if (entry.from !== entry.to) {
      out.push({
        id: entry.key,
        label: entry.label,
        from: entry.from,
        to: entry.to,
        reset: (current) => withStats(current, { [entry.key]: was[entry.key], ...(entry.key === "spellcasting" ? { spells: was.spells } : {}) }),
      });
    }
  }
  if (draft.extraDamagePerRound !== origin.extraDamagePerRound) {
    out.push({
      id: "extraDamagePerRound",
      label: "Extra damage a round",
      from: String(origin.extraDamagePerRound),
      to: String(draft.extraDamagePerRound),
      reset: (current) => ({ ...current, extraDamagePerRound: origin.extraDamagePerRound }),
    });
  }
  return out;
}
