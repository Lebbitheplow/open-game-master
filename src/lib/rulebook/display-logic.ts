// A translated page may stand in for a known SRD description on screen.
// A same-named homebrew or third-party entry must keep its own rules text.
import pageAliases from "./page-aliases.json";
import type { RulebookKind } from "./types";

// Name equality alone cannot substitute a rulebook page: Acolyte is both
// a background and a monster. Only the matching content family can supply
// this screen's rules; feats/backgrounds have no individual SRD book pages.
export function srdDisplayPageMatchesKind(page: { kind?: RulebookKind } | undefined, kind: string): boolean {
  const expected: Record<string, RulebookKind> = { classes: "class", races: "race", spells: "spell", items: "item", monsters: "monster" };
  return Boolean(page?.kind && expected[kind] === page.kind);
}

export function srdDisplayPageId(entry: {
  source?: string;
  documentSlug?: string;
  rulebook?: string;
  slug?: string;
  name?: string;
} | undefined): string | null {
  if (!entry || entry.source === "homebrew" || !["wotc-srd", "srd-2014"].includes(entry.documentSlug ?? "")) return null;
  const id = entry.rulebook ?? (entry.slug?.startsWith("srd:") ? entry.slug.slice(4) : (entry.name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""));
  if (!/^[a-z0-9-]{1,96}$/.test(id)) return null;
  return (pageAliases as Record<string, string>)[id] ?? id;
}
