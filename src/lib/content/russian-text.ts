// Russian descriptions for the content pack's creatures (the translator's
// work from #1371), put in what /api/content answers a Russian reader, as
// item-descriptions-fr.ts does for French items. Only the answers a person
// reads: a "start from" copy asks with mechanics=1 and keeps the pack's
// English. A description the table does not carry, or one the pack has
// changed since, stays English.
//
// creature-descriptions-ru.json is keyed by book and slug, with the English
// it replaces, so a correction is a PR to that file. It loads on the first
// Russian answer, so a server nobody reads in Russian never does.

type Descriptions = Record<string, { english: string; russian: string }>;
type Entry = { slug?: unknown; source?: unknown; documentSlug?: unknown; data?: unknown };

// The pack's text and the translator's source can differ only in spacing.
const flat = (text: string) => text.replace(/\s+/g, " ").trim();

let loading: Promise<Descriptions> | null = null;

function descriptions(): Promise<Descriptions> {
  loading ??= import("./creature-descriptions-ru.json").then((file) => file.default as Descriptions);
  return loading;
}

// The rows a Russian reader is answered with, each pack creature's
// description in Russian where the table carries it. Homebrew is the
// author's own words and is never touched.
export async function russianEntries<T>(kind: string, entries: T[]): Promise<T[]> {
  if (kind !== "monsters" || entries.length === 0) {
    return entries;
  }
  const table = await descriptions().catch((error) => {
    loading = null;
    console.error("[content] the Russian creature descriptions did not load", error);
    return null;
  });
  if (!table) {
    return entries;
  }
  return entries.map((item) => {
    const entry = item as Entry;
    const data = entry.data as Record<string, unknown> | undefined;
    if (entry.source === "homebrew" || !data || typeof data.desc !== "string") {
      return item;
    }
    const russian = table[`${entry.documentSlug}:${entry.slug}`];
    return russian && flat(russian.english) === flat(data.desc) ? ({ ...entry, data: { ...data, desc: russian.russian } } as T) : item;
  });
}

// One entry, as the detail route answers it.
export async function russianEntry<T>(kind: string, entry: T): Promise<T> {
  const [read] = await russianEntries(kind, [entry]);
  return read;
}
