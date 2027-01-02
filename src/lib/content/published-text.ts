import { projectReading, type ReadingRecord } from "./published-reading-logic";
import { getEntryDetail } from "@/lib/content";
import type { CatalogFeature } from "@/lib/workshop/feature-catalog";
type Table = Record<string, ReadingRecord>;
export type PublicationLoaders = Record<string, () => Promise<{ default: unknown }>>;

// Each language owns its cache. A missing kind never loads another book.
export function publicationReaders(loaders: PublicationLoaders, options: { preserveMonsterData?: boolean } = {}) {
  const tables = new Map<string, Promise<Table>>();
  async function tableFor(kind: string): Promise<Table | null> {
    if (!Object.hasOwn(loaders, kind)) return null;
    let pending = tables.get(kind);
    if (!pending) {
      pending = loaders[kind]().then(file => file.default as Table);
      tables.set(kind, pending);
    }
    return pending.catch(error => {
      tables.delete(kind);
      console.error("[content] Publication catalog did not load", kind, error);
      return null;
    });
  }
  async function entriesFor<T>(kind: string, entries: T[], detail = false, mechanics = false): Promise<T[]> {
    if (!entries.length) return entries;
    const table = await tableFor(kind);
    if (!table) return entries;
    const result = entries.map(entry => answer(kind, entry, table, detail, mechanics));
    return result.every((entry, index) => entry === entries[index]) ? entries : result;
  }
  async function entryFor<T>(kind: string, entry: T): Promise<T> {
    const table = await tableFor(kind);
    return table ? answer(kind, entry, table, true) : entry;
  }

  function answer<T>(kind: string, entry: T, table: Table, detail: boolean, mechanics = false): T {
    const read = projectReading(entry, table, detail, options.preserveMonsterData);
    // Builder lists also register rules from their data. Preserve those inputs;
    // their description readers consume the optional translation witnesses.
    // Older catalogs project creature descriptions directly. A full action
    // translation must stay separate from the attack parser's input.
    const projectCreature = !options.preserveMonsterData && !mechanics && kind === "monsters";
    return projectCreature || read === entry ? read : { ...read, data: (entry as { data?: unknown }).data };
  }

  // Borrowed features keep their engine name/text. Only a source-qualified
  // read label is attached, from the same archetype projection as its editor.
  async function featuresFor(rows: CatalogFeature[]): Promise<CatalogFeature[]> {
    const parents = new Map<string, Promise<Record<string, unknown> | null>>();
    return Promise.all(rows.map(async feature => {
      if (feature.source !== "open5e" || !feature.slug?.startsWith("open5e:")) return feature;
      const slug = feature.slug.slice("open5e:".length).split("/")[0];
      let pending = parents.get(slug);
      if (!pending) {
        const source = getEntryDetail("archetypes", slug);
        pending = source ? entryFor("archetypes", source) as Promise<Record<string, unknown>> : Promise.resolve(null);
        parents.set(slug, pending);
      }
      const source = await pending;
      if (!source || source.name !== feature.subclass) return feature;
      const reading = source.reading as import("./published-reading-logic").ContentReading | undefined;
      const candidates = reading?.formFields?.filter(field => field.path[0] === "levels" && field.path[1] === String(feature.level) && field.path.at(-1) === "d" && field.english === feature.text) ?? [];
      if (candidates.length !== 1) return feature;
      const field = candidates[0];
      const label = reading?.formFields?.find(item => item.path.slice(0, -1).join(".") === field.path.slice(0, -1).join(".") && item.path.at(-1) === "n" && item.english === feature.name)?.translated;
      return { ...feature, reading: { text: field.translated, ...(label ? { name: label } : {}) } };
    }));
  }
  return { entries: entriesFor, entry: entryFor, features: featuresFor };
}
