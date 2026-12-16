import { lineName } from "@/lib/bestiary/block-sections";
import { formatTerms, parseTerms } from "@/lib/bestiary/kit";
import { abilityKey } from "@/lib/dm/monster-abilities";
import { textKey } from "@/lib/language/text-logic";

// Laying adjustments over an entry its author has also edited by hand: a
// creature's (src/lib/bestiary/origin-logic.ts), an item's and a spell's
// (adjust-entry-logic.ts). Pure.

const lineKey = (line: string) => abilityKey(lineName(line));

export const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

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
export function pairRows<T>(before: readonly T[], now: readonly T[], keyOf: (row: T) => string): Array<{ before?: T; now?: T }> {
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
// An item's rows have no name: an effect goes by its kind, the dice riding a
// hit by their type, a spell it casts by the spell.
const rowKey = (row: unknown): string | null => {
  if (typeof row === "string") return lineKey(row);
  if (!isObject(row)) return null;
  const word = [row.name, row.spell, row.kind, row.type].find((value) => typeof value === "string");
  return typeof word === "string" ? textKey(word) : null;
};

// `before` is the block the last recipe made, `after` the one the new recipe
// makes, and `mine` is `before` with whatever its author did since. Anything
// they left alone takes the new value; anything they changed stays theirs.
export function mergeEdits(before: unknown, after: unknown, mine: unknown, field = ""): unknown {
  if (sameValue(before, after)) return mine;
  if (sameValue(before, mine)) return after;
  if (TERM_FIELDS.has(field)) return mergeTerms(String(before ?? ""), String(after ?? ""), String(mine ?? ""));
  if (isObject(before) && isObject(after) && isObject(mine)) {
    const out: Record<string, unknown> = {};
    for (const key of new Set([...Object.keys(mine), ...Object.keys(after), ...Object.keys(before)])) {
      const value = mergeEdits(before[key], after[key], mine[key], key);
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
      if (pair.now !== undefined) slot.row = mergeEdits(pair.before, pair.now, slot.row);
      else slot.gone = sameValue(slot.row, pair.before);
    }
    const kept = slots.filter((slot) => !slot.gone).map((slot) => slot.row);
    return [...kept, ...added.filter((row) => !kept.some((entry) => rowKey(entry) === rowKey(row)))];
  }
  return mine;
}
