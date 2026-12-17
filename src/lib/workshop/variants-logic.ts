import { textKey } from "@/lib/language/text-logic";

// A shelf with the variants of one thing kept together: a goblin archer and
// a goblin boss under the goblin they were made from. A copy of something
// else on the shelf goes under it; copies of one published thing go under
// its name once there are two. Everything else stays where the list had it.
// Pure.

// What a row is, and what it was made from.
export type VariantOf = { slug: string; base: { slug?: string; name: string } | null };

export type VariantRow<T> = { row: T; under: string | null };
// `title`: the published thing the group is of; null for a row of its own
// and for a group whose first row is the thing itself.
export type VariantGroup<T> = { key: string; title: string | null; rows: VariantRow<T>[] };

const baseKey = (base: { slug?: string; name: string }) => base.slug ?? `name:${textKey(base.name)}`;

export function groupVariants<T>(rows: readonly T[], read: (row: T) => VariantOf): VariantGroup<T>[] {
  const of = new Map(rows.map((row) => [read(row).slug, read(row)]));
  // The row or the published thing a chain of copies goes back to. A chain
  // that runs in a ring (a bundle put back over its own copies) stops.
  const rootOf = (start: VariantOf): { key: string; name: string | null } => {
    let at = start;
    const seen = new Set([at.slug]);
    for (;;) {
      if (!at.base) return { key: at.slug, name: null };
      const next = of.get(baseKey(at.base));
      if (!next) return { key: baseKey(at.base), name: at.base.name };
      if (seen.has(next.slug)) return { key: at.slug, name: null };
      seen.add(next.slug);
      at = next;
    }
  };
  const groups = new Map<string, VariantGroup<T>>();
  for (const row of rows) {
    const self = read(row);
    const root = rootOf(self);
    const group = groups.get(root.key) ?? { key: root.key, title: root.name, rows: [] };
    const entry = { row, under: self.base && self.slug !== root.key ? self.base.name : null };
    // The thing itself heads its variants, wherever the list had it.
    if (self.slug === root.key) group.rows.unshift(entry);
    else group.rows.push(entry);
    groups.set(root.key, group);
  }
  // One copy of a published thing is no family.
  return [...groups.values()].map((group) => (group.rows.length === 1 ? { ...group, title: null } : group));
}
