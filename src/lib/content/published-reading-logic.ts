// Read-only translation witnesses, separate from canonical rules and saves.
import type { PrintedAbility, PrintedBlock, PrintedSource } from "@/lib/bestiary/printed-block";
import { abilityPrint, sourcePrint } from "./source-print";
// What a reader is sent: the live English beside its translation.
export type ReadingField = { path: string[]; english: unknown; translated: string };
// What a catalog stores: the English as its print (source-print.ts), so the
// pack's text is not shipped twice. The live entry supplies the English.
type StoredField = { path: string[]; source: string; translated: string };
type PrintedSection = "traits" | "actions" | "bonus" | "reactions" | "legendary";
type AbilitySource = { print: string; engine: PrintedAbility["engine"] };
type PrintedSources = Partial<Record<PrintedSection, AbilitySource[]>> & { legendaryDesc?: string; source?: PrintedSource };
type PrintedReading = { sources: PrintedSources; translated: PrintedBlock };
export type ReadingRecord = {
  name?: string;
  fields: StoredField[];
  formFields?: ReadingField[];
  traits?: { name: string; text: string; translatedName: string; translatedText: string }[];
  // Every original field a damaged export must still match, by its print.
  witnessPrints?: Record<string, string>;
  printed?: PrintedReading;
};
export type ContentReading = { fields: ReadingField[] } & Pick<ReadingRecord, "formFields" | "printed" | "traits">;
export const readingSame = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const SECTIONS = ["traits", "actions", "bonus", "reactions", "legendary"] as const;
const abilitySame = (source: AbilitySource, ability: PrintedAbility) => source.engine === ability.engine && source.print === abilityPrint(ability);
// A section matches when both lack it, or both hold the same abilities in order.
const sectionSame = (block: PrintedAbility[] | undefined, sources: AbilitySource[] | undefined) =>
  block === undefined || sources === undefined ? (block ?? null) === (sources ?? null)
    : block.length === sources.length && block.every((ability, index) => abilitySame(sources[index], ability));
const printOf = (text: string | undefined) => text === undefined ? undefined : sourcePrint(text);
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
function referenceFields(data: Record<string, unknown>, pair: PrintedReading): ReadingField[] {
  const fields: ReadingField[] = [];
  const sections = { special_abilities: "traits", actions: "actions", bonus_actions: "bonus", reactions: "reactions", legendary_actions: "legendary" } as const;
  for (const [path, key] of Object.entries(sections)) {
    const rows = data[path];
    const source = pair.sources[key] ?? [], target = pair.translated[key] ?? [];
    if (!Array.isArray(rows) || source.length !== target.length) continue;
    rows.forEach((row, index) => {
      const print = abilityPrint({ name: row?.name, desc: row?.desc });
      const matches = source.flatMap((ability, i) => ability.print === print ? [i] : []);
      if (matches.length !== 1) return;
      const translated = target[matches[0]];
      for (const field of ["name", "desc"] as const) {
        fields.push({ path: [path, String(index), field], english: row[field], translated: translated[field] });
      }
    });
  }
  return fields;
}

export function projectReading<T>(item: T, table: Record<string, ReadingRecord>, detail: boolean, preserveMonsterData = false): T {
  const entry = item as { name?: string; source?: string; documentSlug?: string; slug?: string; data?: Record<string, unknown> };
  if (!["open5e", "srd", "bundled"].includes(entry.source ?? "") || !entry.data) return item;
  const record = table[`${entry.documentSlug}:${entry.slug}`];
  if (!record || (record.name !== undefined && entry.name !== undefined && record.name !== entry.name) || (record.witnessPrints && !Object.entries(record.witnessPrints).every(([key, print]) => sourcePrint(entry.data?.[key]) === print))) return item;
  const fields: ReadingField[] = record.fields.filter(field => sourcePrint(fieldAt(entry.data, field.path)) === field.source)
    .map(field => ({ path: field.path, english: fieldAt(entry.data, field.path), translated: field.translated }));
  const data = structuredClone(entry.data);
  for (const field of fields) {
    const parent = fieldAt(data, field.path.slice(0, -1));
    if (parent && typeof parent === "object") (parent as Record<string, unknown>)[field.path.at(-1)!] = field.translated;
  }
  // Only the reader uses these fields. Copies and mechanical data keep the
  // original action names, text, modifiers and dice.
  if (!detail && record.printed && !data.desc && !(preserveMonsterData && record.fields.some(field => field.path.length > 1))) {
    fields.push(...referenceFields(data, record.printed));
  }
  return { ...entry, data, reading: { fields, ...(detail && record.formFields ? { formFields: record.formFields } : {}), ...(detail && record.traits ? { traits: record.traits } : {}), ...(detail && record.printed ? { printed: record.printed } : {}) } } as T;
}
export function readingField(reading: ContentReading | undefined, field: string | string[], value: string): string {
  const path = JSON.stringify(typeof field === "string" ? [field] : field);
  const matches = [...(reading?.formFields ?? []), ...(reading?.fields ?? [])].filter(row => JSON.stringify(row.path) === path && row.english === value);
  return new Set(matches.map(row => row.translated)).size === 1 ? matches[0].translated : value;
}
export function readingPrinted(block: PrintedBlock, reading: ContentReading | undefined): PrintedBlock {
  const pair = reading?.printed, source = block.source;
  if (!pair || !source || source.name !== pair.sources.source?.name || source.document !== pair.sources.source?.document) return block;
  if (SECTIONS.every(key => sectionSame(block[key], pair.sources[key])) && printOf(block.legendaryDesc) === pair.sources.legendaryDesc) return { ...pair.translated, source };
  const result = { ...block };
  for (const key of SECTIONS) {
    const original = pair.sources[key] ?? [], translated = pair.translated[key] ?? [];
    if (!block[key] || original.length !== translated.length) continue;
    result[key] = block[key]!.map(ability => {
      const positions = original.flatMap((candidate, index) => abilitySame(candidate, ability) ? [index] : []);
      const at = positions.length === 1 ? positions[0] : -1;
      return at >= 0 ? { ...translated[at], engine: ability.engine } : ability;
    });
  }
  if (printOf(block.legendaryDesc) === pair.sources.legendaryDesc) result.legendaryDesc = pair.translated.legendaryDesc;
  return result;
}
