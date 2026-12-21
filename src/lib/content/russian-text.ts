// Server-only data registration. Existing creature descriptions keep their
// original schema. All readers consume the same source-qualified fields.
import { publicationReaders, type PublicationLoaders } from "./published-text";
import type { ReadingRecord } from "./published-reading-logic";
import { sourcePrint } from "./source-print";
type Table = Record<string, ReadingRecord>;

// Keep the published translation in the official catalog. Additional source
// evidence is needed only when a pack export split or lost the paragraph.
// projectReading verifies that entire witness before using the recovered text.
export function withCreatureDescriptions(
  supplements: Record<string, ReadingRecord>,
  descriptions: Record<string, { english: string; russian: string }>,
): Record<string, ReadingRecord> {
  const table = { ...supplements };
  for (const [key, description] of Object.entries(descriptions)) {
    const record = supplements[key];
    // A damaged export pins the paragraph the pack really holds.
    const source = record?.witnessPrints?.desc ?? sourcePrint(description.english);
    const field = { path: ["desc"], source, translated: description.russian };
    table[key] = { ...record, fields: [field, ...(record?.fields ?? [])] };
  }
  return table;
}

const loaders: PublicationLoaders = {
  classes: () => import("./reading-ru/classes.json"),
  archetypes: () => import("./reading-ru/archetypes.json"),
  spells: () => import("./reading-ru/spells.json"),
  items: () => import("./reading-ru/items.json"),
  races: () => import("./reading-ru/races.json"),
  backgrounds: () => import("./reading-ru/backgrounds.json"),
  feats: () => import("./reading-ru/feats.json"),
  monsters: async () => {
    const [supplements, descriptions] = await Promise.all([
      import("./reading-ru/monsters.json"),
      import("./creature-descriptions-ru.json"),
    ]);
    return { default: withCreatureDescriptions(supplements.default as Table, descriptions.default) };
  },
  hazards: () => import("./reading-ru/hazards.json"),
};

export const { entries: russianEntries, entry: russianEntry, features: russianFeatures } = publicationReaders(loaders);
