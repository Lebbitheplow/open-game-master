"use client";

import { classListFor } from "@/lib/srd/multiclass";
import { loadClassFeatureText } from "@/lib/classes/feature-text";
import { contentReadingData } from "@/lib/content/published-reading-logic";
import { scopeQuery } from "@/lib/content-scope";
import { contentSlug, describeContentEntry, describeFeature, spellRowConcentrates } from "@/lib/help";
import { buildItemSheet } from "@/lib/help/item-sheet";
import { bundledSpellFacts } from "@/lib/srd/spell-facts";
import { textKey } from "@/lib/language/text-logic";
import type { Locale } from "@/lib/i18n/translate";
import type { T } from "@/lib/book/book-style";
import type { PdfCharacter } from "./pdf-character";
import type { SheetTexts, SpellLine } from "./sheet-rows";

// The words a printed sheet explains itself with, looked up as the app's own
// cards look them up (InfoDialog.tsx): the features from the bundled text,
// the feats, the magic items and the spells from the table's content. A row
// that will not come is left out, never the sheet.

type Row = { name: string; aliases?: string[]; source?: string; documentSlug?: string; data?: Record<string, unknown> };

// How many of a sheet's names are asked for at once.
const AT_ONCE = 6;

async function each<Item>(items: readonly Item[], run: (item: Item) => Promise<void>): Promise<void> {
  const waiting = [...items];
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, waiting.length) }, async () => {
      for (let item = waiting.shift(); item !== undefined; item = waiting.shift()) await run(item).catch(() => undefined);
    }),
  );
}

const unique = (names: readonly string[]) => [...new Map(names.map((name) => [textKey(name), name])).values()];

export async function sheetTexts(c: PdfCharacter, { t, locale }: { t: T; locale: Locale }): Promise<SheetTexts> {
  const scope = c.campaignId ?? null;
  const ask = async <Answer,>(path: string): Promise<Answer | null> => {
    const response = await fetch(path, { credentials: "include", headers: { "X-Odm-Locale": locale } });
    return response.ok ? ((await response.json()) as Answer) : null;
  };
  const reader = Object.assign((key: string, vars?: Record<string, string | number>) => t(key, vars), { locale });
  const out: SheetTexts = { features: new Map(), feats: new Map(), items: new Map(), spells: new Map() };

  const classes = classListFor(c);
  await loadClassFeatureText(classes.map((entry) => entry.id)).catch(() => undefined);
  for (const feature of c.features) {
    const classId = feature.classId ?? c.class;
    const subclass = classes.find((entry) => entry.id === classId)?.subclass ?? c.subclass;
    const text = describeFeature(classId, subclass, feature.name, locale);
    if (text) out.features.set(feature.name, text);
  }

  const lists = [c.spellcasting, ...(c.spellcasting?.casters ?? [])];
  const spells = unique(lists.flatMap((list) => (list ? [...(list.cantrips ?? []), ...list.known, ...list.prepared, ...(("pending" in list ? list.pending : null) ?? []), ...(("spellbook" in list ? list.spellbook : null) ?? [])] : [])));
  await Promise.all([
    each(unique(c.feats), async (name) => {
      const found = await ask<{ entry?: Row }>(`/api/content/feats/${encodeURIComponent(contentSlug(name))}${scopeQuery(scope)}`);
      const text = describeContentEntry(found?.entry?.data, undefined, reader) ?? describeFeature(c.class, c.subclass, name, locale);
      if (text) out.feats.set(name, text);
    }),
    // A plain rope explains itself. What is worth paper is magic, or the
    // table's own; an item nobody has identified keeps its secret.
    each(unique(c.equipment.filter((item) => item.identified !== false).map((item) => item.name)), async (name) => {
      const item = c.equipment.find((entry) => entry.name === name);
      const slug = item?.slug ?? contentSlug(name);
      const found = await ask<{ entry?: Row }>(`/api/content/items/${encodeURIComponent(slug)}${scopeQuery(scope)}`);
      const entry = found?.entry;
      const sheet = buildItemSheet(name, [contentReadingData(entry)], { t: reader, locale });
      const own = entry?.source === "homebrew";
      if (sheet?.description && (own || sheet.rarity || sheet.attunement || sheet.bonus)) out.items.set(name, sheet.description);
    }),
    each(spells, async (name) => {
      const wanted = textKey(name);
      const found = await ask<{ results?: Row[] }>(`/api/content/spells?q=${encodeURIComponent(name)}&limit=8&held=1${scopeQuery(scope, "&")}`);
      const named = (found?.results ?? []).filter((row) => textKey(row.name) === wanted || (row.aliases ?? []).some((alias) => textKey(alias) === wanted));
      const data = named[0]?.data;
      if (data) out.spells.set(name, lineOf(name, data, t));
    }),
  ]);
  return out;
}

const word = (value: unknown) => (typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "");

function lineOf(name: string, data: Record<string, unknown>, t: T): SpellLine {
  // "Concentration, up to 1 minute" says in one column what the table marks
  // in another.
  const duration = word(data.duration).replace(/^concentration,?\s*/i, "");
  const said = duration.charAt(0).toUpperCase() + duration.slice(1);
  return {
    level: Number(data.level_int ?? data.level ?? bundledSpellFacts(name)?.level ?? 0) || 0,
    time: word(data.casting_time),
    range: word(data.range),
    components: word(data.components).replace(/\s*\(.*$/, ""),
    duration: said ? t(said, { context: "spell.metadata.duration" }) : "",
    concentration: spellRowConcentrates(data),
    ritual: /^(yes|true)$/i.test(word(data.ritual)) || data.ritual === true,
  };
}
