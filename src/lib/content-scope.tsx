"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";

// Which shelf a content request is made for (src/lib/content/scope.ts). Inside
// a campaign the pickers, the builder and the Hand ask with ?campaign=<id>, so
// they offer the homebrew of whoever runs that table, the same entries the
// server admits at creation and plays with. Inside a workshop a co-author
// edits they ask with ?workshop=<id>, so they offer the workshop's shelf (its
// owner's), the one its Homebrew and Bestiary panels write to. Elsewhere (the
// library) there is no provider and they read the asker's own shelf.

export type ContentScope = { campaign: string } | { workshop: string } | null;

const ContentScopeContext = createContext<ContentScope>(null);

// A table's scope replaces whatever is around it. A provider with no table
// (a builder opened outside one) keeps a workshop's around it: a builder
// inside a shared workshop still reads the workshop's shelf.
export function ContentScopeProvider({ campaignId, workshopId, children }: { campaignId?: string | null; workshopId?: string | null; children: ReactNode }) {
  const outer = useContext(ContentScopeContext);
  const inherited = outer && "workshop" in outer ? outer.workshop : null;
  const workshop = workshopId || inherited;
  const value = useMemo<ContentScope>(
    () => (campaignId ? { campaign: campaignId } : workshop ? { workshop } : null),
    [campaignId, workshop],
  );
  return <ContentScopeContext.Provider value={value}>{children}</ContentScopeContext.Provider>;
}

// The table a character is built for, or null outside one (a workshop is not
// a table: its rolls and its join rules are nobody's yet).
export function useContentCampaign(): string | null {
  const scope = useContext(ContentScopeContext);
  return scope && "campaign" in scope ? scope.campaign : null;
}

// The whole scope, for a request that reads a shelf.
export function useContentScope(): ContentScope {
  return useContext(ContentScopeContext);
}

// A campaign id given bare (the Hand and the sheet hold one) is a table.
function normalized(scope: ContentScope | string | null | undefined): ContentScope {
  if (!scope) return null;
  return typeof scope === "string" ? { campaign: scope } : scope;
}

// One key per scope, for a cache that must not hand one shelf's answer to another.
export function scopeKey(scope: ContentScope | string | null | undefined): string {
  const found = normalized(scope);
  if (!found) return "library";
  return "campaign" in found ? found.campaign : `workshop:${found.workshop}`;
}

// The query a content request sends: the caller's parameters, and the scope.
export function scopedParams(params: Record<string, string>, scope: ContentScope | string | null | undefined): Record<string, string> {
  const found = normalized(scope);
  if (!found) return params;
  return "campaign" in found ? { ...params, campaign: found.campaign } : { ...params, workshop: found.workshop };
}

// "?campaign=<id>" or "?workshop=<id>" (or "&..." after other parameters), or nothing.
export function scopeQuery(scope: ContentScope | string | null | undefined, joiner: "?" | "&" = "?"): string {
  const found = normalized(scope);
  if (!found) return "";
  return "campaign" in found
    ? `${joiner}campaign=${encodeURIComponent(found.campaign)}`
    : `${joiner}workshop=${encodeURIComponent(found.workshop)}`;
}
