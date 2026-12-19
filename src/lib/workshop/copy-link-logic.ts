import { HOMEBREW_EDITOR_KINDS, type EditorKind } from "@/app/workshop/homebrew/types";

// "Make it yours": an entry read anywhere in the app, opened in the workshop
// as an unsaved copy in the editor for its kind. The address carries it
// (?copy=item&slug=...&name=...), so it works from another page, another tab
// and inside the apps alike, and the panel that opens it drops it again
// (HomebrewPanel.tsx, DmBestiaryPanel.tsx). Pure.

export type CopyKind = EditorKind | "monster";

// The content kinds an editor can copy, by the name the content routes use.
// A condition is the rules' own and has no editor.
const EDITORS: Record<string, CopyKind> = {
  items: "item",
  spells: "spell",
  feats: "feat",
  backgrounds: "background",
  races: "race",
  archetypes: "archetype",
  monsters: "monster",
};

export function copyKindOf(contentKind: string | undefined): CopyKind | null {
  return (contentKind && EDITORS[contentKind]) || null;
}

export function copyHref(workshopId: string, copy: { kind: CopyKind; slug: string; name: string }): string {
  const query = new URLSearchParams({ system: copy.kind === "monster" ? "bestiary" : "homebrew", copy: copy.kind, slug: copy.slug, name: copy.name });
  return `/workshop/${workshopId}?${query}`;
}

// What the address asks the Homebrew shelf to copy, or null.
export function homebrewCopyFrom(query: { get(name: string): string | null }): { kind: EditorKind; slug: string; name: string } | null {
  const kind = HOMEBREW_EDITOR_KINDS.find((entry) => entry === query.get("copy"));
  const slug = query.get("slug")?.trim() ?? "";
  const name = query.get("name")?.trim() ?? "";
  return kind && (slug || name) ? { kind, slug, name } : null;
}

// The workshop a copy opens in. The shelves are the reader's own in every
// workshop alike, so the one they worked in last is as good as any.
export function newestWorkshop(workshops: ReadonlyArray<{ id: string; updatedAt?: string }>): string | null {
  return [...workshops].sort((a, b) => (String(b.updatedAt ?? "") < String(a.updatedAt ?? "") ? -1 : 1))[0]?.id ?? null;
}
