import { classFeatureName } from "@/lib/content/names";
import { displayRulesText } from "./rules-display-logic";
import type { Locale } from "./translate";
import { ruTables } from "./ru-tables";

type PublishedClassEntry = {
  slug?: string;
  source?: string;
  documentSlug?: string;
  name?: string;
  data?: Record<string, unknown>;
};

// These public v2 classes supply their rules as individual features and leave
// the introductory description empty. Read every supplied field in order,
// including unlevelled option lists; this projection is never saved as rules
// or used to infer which features the engine grants.
export function publishedClassRules(entry: PublishedClassEntry | undefined, locale: Locale): string | null {
  if (locale !== "ru" || !entry || entry.source !== "open5e") return null;
  if (!((entry.slug === "marshal" && entry.documentSlug === "a5e-ag") ||
    (entry.slug === "mechanist" && entry.documentSlug === "bfrd"))) return null;
  const classId = entry.slug;
  if (!classId) return null;
  if (!entry.data || (typeof entry.data.desc === "string" && entry.data.desc.trim())) return null;
  if (!Array.isArray(entry.data.features)) return null;
  const features = entry.data.features;
  // Column placeholders are not three separate class features. A closed,
  // same-publication recovery displays their complete progression table.
  // Exact contiguous rows protect edited descriptions and author copies.
  const groups = (ruTables()?.classSourceRepairs ?? []).flatMap(repair => {
    if (repair.sourceSlug !== classId || repair.documentSlug !== entry.documentSlug
      || entry.data?.name !== repair.sourceName || (entry.name !== undefined && entry.name !== repair.sourceName)) return [];
    return features.flatMap((_, start) => repair.features.every((expected, offset) => {
      const actual = features[start + offset];
      return actual && typeof actual === "object" && actual.name === expected.name && actual.desc === expected.desc
        && JSON.stringify(actual.levels) === JSON.stringify(expected.levels);
    }) ? [{ start, repair }] : []);
  });
  const sections = features.flatMap((feature: unknown, index) => {
    if (!feature || typeof feature !== "object") return [];
    const row = feature as { name?: unknown; desc?: unknown };
    if (typeof row.desc !== "string" || !row.desc.trim()) return [];
    const matches = groups.filter(group => index >= group.start && index < group.start + group.repair.features.length);
    const group = matches.length === 1 ? matches[0] : undefined;
    if (group && index !== group.start) return [];
    const title = group?.repair.replacement.name ?? (typeof row.name === "string" ? classFeatureName(classId, row.name, locale) : "");
    const body = group?.repair.replacement.desc ?? displayRulesText(locale, row.desc, classId);
    return [title ? `### ${title}\n\n${body}` : body];
  });
  return sections.length ? sections.join("\n\n") : null;
}
