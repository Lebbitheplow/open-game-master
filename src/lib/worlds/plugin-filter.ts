// The plugin browser's filter: a search over the words an entry shows, its
// genre, its tags, which kind of thing it is (a world pack or a prepared
// world), and whether it is an original world or a fan work. Pure, so the
// admin panel and the tests share it, and client-safe (no zod, no fs).
import { compareNames, textKey } from "@/lib/language/text-logic";

export type PluginOrigin = "all" | "original" | "fan";
// World packs (settings that rename the rules) or prepared worlds (whole
// workshops to run), the two lists a registry index holds.
export type PluginKind = "all" | "pack" | "world";

export type PluginFilter = {
  query: string;
  // A base genre id, or "" for every genre.
  genre: string;
  origin: PluginOrigin;
  // Every tag chosen must be on the entry.
  tags: string[];
  kind: PluginKind;
};

export const NO_PLUGIN_FILTER: PluginFilter = { query: "", genre: "", origin: "all", tags: [], kind: "all" };

// The fields a registry entry, a prepared world and an installed pack share
// closely enough to filter alike.
export type FilterablePlugin = {
  name: string;
  blurb: string;
  franchise?: string;
  edition?: string;
  author?: string;
  inspiredBy?: string;
  baseGenre?: string;
  rightsHolder?: string;
  tags?: string[];
  licence?: string;
};

// A pack that names a rights holder is built on somebody else's setting
// (docs/worlds.md, "Attribution and the unofficial notice").
export function isFanWork(entry: FilterablePlugin): boolean {
  return Boolean(entry.rightsHolder?.trim());
}

export function isFiltering(filter: PluginFilter): boolean {
  return Boolean(filter.query.trim() || filter.genre || filter.origin !== "all" || filter.tags.length || filter.kind !== "all");
}

// Every word of the query has to appear somewhere in what the entry shows,
// compared the way names are elsewhere (case and composed accents folded).
export function filterPlugins<T extends FilterablePlugin>(entries: readonly T[], filter: PluginFilter): T[] {
  const words = textKey(filter.query).split(" ").filter(Boolean);
  return entries.filter((entry) => {
    if (filter.genre && entry.baseGenre !== filter.genre) {
      return false;
    }
    if (filter.origin === "original" && isFanWork(entry)) {
      return false;
    }
    if (filter.origin === "fan" && !isFanWork(entry)) {
      return false;
    }
    if (filter.tags.length && !filter.tags.every((tag) => (entry.tags ?? []).includes(tag))) {
      return false;
    }
    if (!words.length) {
      return true;
    }
    const haystack = textKey(
      [entry.name, entry.blurb, entry.franchise, entry.edition, entry.author, entry.inspiredBy, ...(entry.tags ?? []), entry.licence].filter(Boolean).join(" "),
    );
    return words.every((word) => haystack.includes(word));
  });
}

// The genres the entries actually use, so the genre picker never offers one
// that would empty the list.
export function genresOf(entries: readonly FilterablePlugin[]): string[] {
  return [...new Set(entries.map((entry) => entry.baseGenre ?? "").filter(Boolean))].sort(compareNames);
}

// "high_fantasy" as a person reads it.
export function genreName(genre: string): string {
  return genre.replace(/[-_]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

// Whether a list of this kind shows under the filter's kind.
export function showsKind(filter: PluginFilter, kind: Exclude<PluginKind, "all">): boolean {
  return filter.kind === "all" || filter.kind === kind;
}

// The tags the entries carry, the most used first, so the chips a browser
// offers are the ones that narrow the most lists.
export function tagsOf(entries: readonly FilterablePlugin[], max = 12): string[] {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    for (const tag of entry.tags ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || compareNames(a[0], b[0])).slice(0, max).map(([tag]) => tag);
}

// The licences an index writes most, said as people know them; anything
// else is shown as the index wrote it.
const LICENCES: Record<string, string> = {
  "cc-by-4.0": "CC-BY-4.0",
  "cc-by": "CC-BY-4.0",
  "cc-by-sa-4.0": "CC-BY-SA-4.0",
  cc0: "CC0 (public domain)",
  "ogl-1.0a": "OGL 1.0a",
  ogl: "OGL 1.0a",
  orc: "ORC",
  mit: "MIT",
  own: "The author's own terms",
};

export function licenceLabel(licence: string | undefined): string {
  const raw = (licence ?? "").trim();
  return LICENCES[raw.toLowerCase()] ?? raw;
}

// A download's size as a person reads it.
export function sizeLabel(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}
