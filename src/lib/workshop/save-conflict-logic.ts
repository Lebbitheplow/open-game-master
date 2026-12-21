// Two authors of a shared workshop saving one Homebrew or Bestiary entry.
// The editor remembers when the entry it opened was last saved (its base).
// A save whose base is older than the entry, where the newer save was
// someone else's, would write over words that author never saw: it is
// refused, and the editor shows both versions side by side so its author
// keeps theirs, keeps the other's, or mixes the two by hand. A base older
// than the author's own later save (another tab of theirs) is not a clash
// with anyone, and saves as before. WorldForge entries merge field by field
// instead (src/lib/worldforge/entry-merge.ts). Pure.

export type SavedStamp = { updatedAt: string; updatedBy?: string | null };

export function staleSave(base: string | undefined, current: SavedStamp, userId: string): boolean {
  if (!base || base === current.updatedAt) return false;
  return Boolean(current.updatedBy && current.updatedBy !== userId);
}

export type FieldDiff = { key: string; label: string; theirs: unknown; mine: unknown };

// "damageDice" and "damage_dice" read as "Damage dice".
export function fieldLabel(key: string): string {
  const words = key
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .trim()
    .toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : key;
}

const blank = (value: unknown) => value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);

function sameValue(a: unknown, b: unknown): boolean {
  if (blank(a) && blank(b)) return true;
  return JSON.stringify(a) === JSON.stringify(b);
}

// The fields the two versions disagree on, the name first and then the
// entry's own fields in the order the newer save holds them. What both
// leave empty is not a difference.
export function differingFields(theirs: { name: string; data: Record<string, unknown> }, mine: { name: string; data: Record<string, unknown> }): FieldDiff[] {
  const out: FieldDiff[] = [];
  if (theirs.name !== mine.name) out.push({ key: "name", label: "Name", theirs: theirs.name, mine: mine.name });
  const keys = [...new Set([...Object.keys(theirs.data), ...Object.keys(mine.data)])];
  for (const key of keys) {
    if (key === "pictures") continue;
    if (!sameValue(theirs.data[key], mine.data[key])) out.push({ key, label: fieldLabel(key), theirs: theirs.data[key], mine: mine.data[key] });
  }
  return out;
}

// A value as one short line, for the side-by-side list.
export function shortValue(value: unknown, max = 140): string {
  if (blank(value)) return "(empty)";
  const text = typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : JSON.stringify(value);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

// The refusal's words: who saved, and that nothing was written.
export function staleSaveMessage(name: string): string {
  return `${name} saved this entry after you opened it. Nothing was saved yet: compare the two and keep yours or theirs.`;
}
