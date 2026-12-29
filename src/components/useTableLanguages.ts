"use client";

import { useEffect, useState } from "react";
import { scopedParams, scopeKey, useContentScope, type ContentScope } from "@/lib/content-scope";
import { STANDARD_LANGUAGES } from "@/lib/content/mechanics";
import { readLanguage, withTableLanguages, type LanguageDef } from "@/lib/homebrew/language-data";
import { textKey } from "@/lib/language/text-logic";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

// The languages every picker offers: the published ones, then the ones made
// in the workshop whose shelf counts here (src/lib/content/scope.ts), so a
// table's own language is offered wherever a language is picked (issue
// #1609). One request per shelf for the page's life; saving a language
// forgets them. A list that cannot be read leaves the published ones.

export type TableLanguage = LanguageDef & { name: string };

const NONE: TableLanguage[] = [];
const kept = new Map<string, Promise<TableLanguage[]>>();
const listeners = new Set<() => void>();

export function forgetTableLanguages(): void {
  kept.clear();
  for (const listener of listeners) listener();
}

function languagesOf(scope: ContentScope): Promise<TableLanguage[]> {
  const key = scopeKey(scope);
  const known = kept.get(key);
  if (known) return known;
  const asked = fetch(`/api/content/languages?${new URLSearchParams(scopedParams({}, scope))}`)
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
    .then((body: { results?: Array<{ name: string; data?: Record<string, unknown> }> }) =>
      (body.results ?? []).map((row) => ({ name: row.name, ...readLanguage(row.data ?? {}) })),
    )
    .catch(() => {
      // Not remembered: the next picker to open asks again.
      kept.delete(key);
      return NONE;
    });
  kept.set(key, asked);
  return asked;
}

export function useTableLanguages(published: readonly string[] = STANDARD_LANGUAGES): {
  languages: string[];
  // The table's own language of this name, for what its author wrote of it.
  own: (name: string) => TableLanguage | null;
} {
  const scope = useContentScope();
  const offered = hostOffers(useCapabilities(), "customLanguages");
  const key = scopeKey(scope);
  const [round, setRound] = useState(0);
  const [found, setFound] = useState<{ key: string; rows: TableLanguage[] }>({ key: "", rows: NONE });
  useEffect(() => {
    const again = () => setRound((current) => current + 1);
    listeners.add(again);
    return () => {
      listeners.delete(again);
    };
  }, []);
  useEffect(() => {
    if (!offered) return;
    let stopped = false;
    void languagesOf(scope).then((rows) => {
      if (!stopped) setFound({ key, rows });
    });
    return () => {
      stopped = true;
    };
  }, [offered, scope, key, round]);
  const rows = found.key === key ? found.rows : NONE;
  return {
    languages: withTableLanguages(published, rows.map((row) => row.name)),
    own: (name) => rows.find((row) => textKey(row.name) === textKey(name)) ?? null,
  };
}
