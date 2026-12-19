// Read-only translation witnesses, separate from canonical rules and saves.
import type { PrintedBlock } from "@/lib/bestiary/printed-block";
export type ReadingField = { path: string[]; english: unknown; translated: string };
export type ReadingRecord = {
  name?: string;
  fields: ReadingField[];
  formFields?: ReadingField[];
  traits?: { name: string; text: string; translatedName: string; translatedText: string }[];
  witness?: Record<string, unknown>;
  printed?: { english: PrintedBlock; translated: PrintedBlock };
};
export type ContentReading = Pick<ReadingRecord, "fields" | "formFields" | "printed" | "traits">;
export const readingSame = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
// Published exports may change spacing, as the original creature reader
// already allowed. Words and punctuation still have to match completely.
const sourceTextSame = (a: unknown, b: unknown) => typeof a === "string" && typeof b === "string"
  ? a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim() : readingSame(a, b);
const fieldAt = (value: unknown, path: string[]): unknown => path.reduce<unknown>((node, key) =>
  node && typeof node === "object" ? (node as Record<string, unknown>)[key] : undefined, value);

export function contentReadingData(entry: { data?: Record<string, unknown>; reading?: ContentReading } | null | undefined): Record<string, unknown> | undefined {
  if (!entry?.data || !entry.reading) return entry?.data;
  const data = structuredClone(entry.data);
  for (const field of entry.reading.fields) {
    if (!readingSame(fieldAt(data, field.path), field.english)) continue;
    const parent = fieldAt(data, field.path.slice(0, -1));
    if (parent && typeof parent === "object") (parent as Record<string, unknown>)[field.path.at(-1)!] = field.translated;
  }
  return data;
}

// The Reference now shows the raw action lists for creatures without prose.
// Reuse the printed pairs without shipping both full blocks in a search page.
// Match a whole ability, since its name alone can occur with different rules.
function referenceFields(data: Record<string, unknown>, pair: NonNullable<ReadingRecord["printed"]>): ReadingField[] {
  const fields: ReadingField[] = [];
  const sections = { special_abilities: "traits", actions: "actions", bonus_actions: "bonus", reactions: "reactions", legendary_actions: "legendary" } as const;
  for (const [path, key] of Object.entries(sections)) {
    const rows = data[path];
    const source = pair.english[key] ?? [], target = pair.translated[key] ?? [];
    if (!Array.isArray(rows) || source.length !== target.length) continue;
    rows.forEach((row, index) => {
      const matches = source.flatMap((ability, i) =>
        sourceTextSame(row?.name, ability.name) && sourceTextSame(row?.desc, ability.desc) ? [i] : []);
      if (matches.length !== 1) return;
      const translated = target[matches[0]];
      for (const field of ["name", "desc"] as const) {
        fields.push({ path: [path, String(index), field], english: row[field], translated: translated[field] });
      }
    });
  }
  return fields;
}

export function projectReading<T>(item: T, table: Record<string, ReadingRecord>, detail: boolean): T {
  const entry = item as { name?: string; source?: string; documentSlug?: string; slug?: string; data?: Record<string, unknown> };
  if (!["open5e", "srd", "bundled"].includes(entry.source ?? "") || !entry.data) return item;
  const record = table[`${entry.documentSlug}:${entry.slug}`];
  if (!record || (record.name !== undefined && entry.name !== undefined && record.name !== entry.name) || (record.witness && !Object.entries(record.witness).every(([key, value]) => readingSame(entry.data?.[key], value)))) return item;
  const fields = record.fields.filter(field => sourceTextSame(fieldAt(entry.data, field.path), field.english))
    .map(field => ({ ...field, english: fieldAt(entry.data, field.path) }));
  const data = structuredClone(entry.data);
  for (const field of fields) {
    const parent = fieldAt(data, field.path.slice(0, -1));
    if (parent && typeof parent === "object") (parent as Record<string, unknown>)[field.path.at(-1)!] = field.translated;
  }
  // Only the reader uses these fields. Copies and mechanical data keep the
  // original action names, text, modifiers and dice.
  if (!detail && record.printed && !data.desc) fields.push(...referenceFields(data, record.printed));
  return { ...entry, data, reading: { fields, ...(detail && record.formFields ? { formFields: record.formFields } : {}), ...(detail && record.traits ? { traits: record.traits } : {}), ...(detail && record.printed ? { printed: record.printed } : {}) } } as T;
}
export function readingField(reading: ContentReading | undefined, field: string | string[], value: string): string {
  const path = JSON.stringify(typeof field === "string" ? [field] : field);
  const matches = [...(reading?.formFields ?? []), ...(reading?.fields ?? [])].filter(row => JSON.stringify(row.path) === path && row.english === value);
  return new Set(matches.map(row => row.translated)).size === 1 ? matches[0].translated : value;
}
export function readingPrinted(block: PrintedBlock, reading: ContentReading | undefined): PrintedBlock {
  const pair = reading?.printed, source = block.source;
  if (!pair || !source || source.name !== pair.english.source?.name || source.document !== pair.english.source?.document) return block;
  const sections = ["traits", "actions", "bonus", "reactions", "legendary"] as const;
  if (sections.every(key => readingSame(block[key], pair.english[key])) && readingSame(block.legendaryDesc, pair.english.legendaryDesc)) return { ...pair.translated, source };
  const result = { ...block };
  for (const key of sections) {
    const original = pair.english[key] ?? [], translated = pair.translated[key] ?? [];
    if (!block[key] || original.length !== translated.length) continue;
    result[key] = block[key]!.map(ability => {
      const positions = original.flatMap((candidate, index) => readingSame(candidate, ability) ? [index] : []);
      const at = positions.length === 1 ? positions[0] : -1;
      return at >= 0 ? { ...translated[at], engine: ability.engine } : ability;
    });
  }
  if (block.legendaryDesc === pair.english.legendaryDesc) result.legendaryDesc = pair.translated.legendaryDesc;
  return result;
}
