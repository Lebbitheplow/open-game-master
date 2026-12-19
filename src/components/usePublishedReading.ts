"use client";
import { hasPublicationCatalog } from "@/lib/content/publication-locales";
import { createContext, useEffect, useState } from "react";
import { useLocale } from "@/lib/locale";
import type { ContentReading } from "@/lib/content/published-reading-logic";
export const PublishedReading = createContext<ContentReading | undefined>(undefined);
type Source = { name?: string; document?: string; slug?: string; source?: string };
// Fetch the publication named by a copy, only for reading, never for saving.
export function usePublishedReading(kind: string, from: Source | undefined, enabled = true): ContentReading | undefined {
  const locale = useLocale();
  const sourceName = from?.name, sourceDocument = from?.document, sourceSlug = from?.slug, sourceKind = from?.source;
  const [result, setResult] = useState<{ key: string; reading: ContentReading } | null>(null);
  const key = JSON.stringify([locale, sourceKind, kind, sourceName, sourceDocument, sourceSlug]);
  useEffect(() => {
    if (!hasPublicationCatalog(locale) || !enabled || !sourceName || sourceKind === "homebrew") return;
    const abort = new AbortController();
    const options = { signal: abort.signal, headers: { "X-Odm-Locale": locale } };
    async function load() {
      let slug = sourceSlug;
      if (!slug) {
        const search = await fetch(`/api/content/${kind}?${new URLSearchParams({ q: sourceName!, limit: "50" })}`, options);
        if (!search.ok) return;
        const rows = (await search.json()).results ?? [];
        const matches = rows.filter((row: { name: string; document?: string; source?: string }) => row.source !== "homebrew" && row.name === sourceName && (!sourceDocument || row.document === sourceDocument));
        if (matches.length !== 1) return;
        slug = matches[0].slug;
      }
      const response = await fetch(`/api/content/${kind}/${encodeURIComponent(slug!)}`, options);
      if (!response.ok) return;
      const entry = (await response.json()).entry;
      if (!abort.signal.aborted && entry?.name === sourceName && (!sourceDocument || entry.document === sourceDocument) && entry.reading) setResult({ key, reading: entry.reading });
    }
    void load().catch(() => { /* An offline copy remains its original text. */ });
    return () => abort.abort();
  }, [locale, kind, sourceName, sourceDocument, sourceSlug, sourceKind, enabled, key]);
  return enabled && sourceKind !== "homebrew" && result?.key === key ? result.reading : undefined;
}
