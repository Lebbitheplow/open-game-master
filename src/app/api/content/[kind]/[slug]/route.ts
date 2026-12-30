import { currentUser, unauthorized } from "@/lib/auth";
import { getEntryDetail } from "@/lib/content";
import { withBestEffort } from "@/lib/content/entry-labels";
import { localizeItemEntryFr } from "@/lib/content/item-descriptions-fr";
import { publicationCatalog } from "@/lib/content/publication-catalogs";
import { bookLocaleOf as readerLocaleOf } from "@/lib/request-locale";
import { bookLocaleOf } from "@/lib/rulebook/book";
import { bundledItemRows, bundledSpellRows } from "@/lib/rulebook/catalog-rows";
import { bundledGearRow, bundledGearRowNamed } from "@/lib/workshop/bundled-gear-rows";
import { compositeGearNamed } from "@/lib/srd/magic-gear";
import { kitGearCard } from "@/lib/srd/kit-gear-card";
import { hazardCatalog } from "@/lib/workshop/hazard-catalog";
import { bundledClassRows } from "@/lib/workshop/class-catalog";
import { bundledArchetypeRows, bundledBackgroundRows, bundledRaceRows } from "@/lib/workshop/catalog-mechanics";
import { contentScopeFor } from "@/lib/content/scope";
import { findHomebrewBySlug, getAuthorsHomebrew } from "@/lib/db/homebrew";
import type { HomebrewKind } from "@/lib/schemas/homebrew";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KINDS: Record<string, HomebrewKind | null> = {
  spells: "spell",
  feats: "feat",
  conditions: null,
  backgrounds: "background",
  races: "race",
  classes: null,
  archetypes: "archetype",
  items: "item",
  monsters: "monster",
  hazards: "hazard",
};

// One entry: a published one by its slug, or a homebrew one by its
// "homebrew:<id>" slug or by the slug of its name. Homebrew is read from the
// asker's own shelf, or with `campaign=<id>` from whoever runs that table
// (src/lib/content/scope.ts), the same scope as the search route. A
// published name answers as the published entry.
export async function GET(
  request: Request,
  { params }: { params: Promise<{ kind: string; slug: string }> },
) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }

  const { kind, slug } = await params;
  // Own keys only: "constructor" or "toString" passed `in` and reached the
  // lookups below with a function as the homebrew kind.
  if (!Object.hasOwn(KINDS, kind)) {
    return Response.json({ error: "Unknown content kind." }, { status: 404 });
  }
  const scope = contentScopeFor(new URL(request.url), user.id);
  if ("error" in scope) {
    return Response.json({ error: scope.error }, { status: scope.status });
  }
  const homebrewKind = KINDS[kind];
  const asEntry = (entry: { id: string; name: string; data: Record<string, unknown> }) =>
    Response.json({
      entry: { slug: `homebrew:${entry.id}`, name: entry.name, source: "homebrew", documentSlug: "homebrew", data: entry.data },
    });

  const decoded = decodeURIComponent(slug);
  if (decoded.startsWith("homebrew:")) {
    const entry = getAuthorsHomebrew(scope.userIds, decoded.slice("homebrew:".length));
    // A language is read from its list, which leaves its dictionary out: that
    // opens only to who reads the language (campaigns/[campaignId]/languages).
    // Asked for here as a "class" or a "condition", it came whole.
    if (!entry || entry.kind === "language" || (homebrewKind && entry.kind !== homebrewKind)) {
      return Response.json({ error: "Not found." }, { status: 404 });
    }
    return asEntry(entry);
  }

  const french = bookLocaleOf(request) === "fr";
  // The language the reader picked (header, then the odm_locale cookie, then
  // the server's language), as the Russian creature descriptions were chosen:
  // the rulebook's resolver goes from the header straight to Accept-Language,
  // which put Russian rows before a reader who had picked English.
  const reader = new URL(request.url).searchParams.get("mechanics") === "1"
    ? undefined : publicationCatalog(readerLocaleOf(request));
  const inReadersWords = <T,>(row: T): Promise<T> | T => reader ? reader.entry(kind, row) : row;
  const entry = kind === "hazards" ? null : getEntryDetail(kind as Parameters<typeof getEntryDetail>[0], decoded);
  if (entry) {
    const withLabel = withBestEffort(kind, entry, { classSlug: String(entry.data.class_slug ?? "") || undefined });
    return Response.json({ entry: homebrewKind === "item" && french ? localizeItemEntryFr(withLabel) : await inReadersWords(withLabel) });
  }
  // The bundled book's rows the search serves with no pack ("srd:web",
  // "srd-gear:longsword"), so their info reads with no pack too.
  const bundled =
    kind === "spells" && decoded.startsWith("srd:")
      ? bundledSpellRows().find((row) => row.slug === decoded)
      : kind === "items" && decoded.startsWith("srd:")
        ? bundledItemRows().find((row) => row.slug === decoded)
        : kind === "items" && decoded.startsWith("srd-gear:")
          ? bundledGearRow(decoded)
        : kind === "hazards" ? hazardCatalog().find(row => row.slug === decoded) ?? null
          : kind === "classes" ? bundledClassRows("", []).find(row => row.slug === decoded) ?? null
            : kind === "races" ? bundledRaceRows("", []).find(row => row.slug === decoded) ?? null
              : kind === "backgrounds" ? bundledBackgroundRows("", []).find(row => row.slug === decoded) ?? null
                : kind === "archetypes" ? ["barbarian", "bard", "cleric", "druid", "fighter", "monk", "paladin", "ranger", "rogue", "sorcerer", "warlock", "wizard"].flatMap(id => bundledArchetypeRows(id, "", [])).find(row => row.slug === decoded) ?? null : null;
  if (bundled) {
    // The item branches above carry the item projection's required shape;
    // the other bundled factories use a broader record return type.
    return Response.json({ entry: homebrewKind === "item" && french ? localizeItemEntryFr(bundled as { name: string; source?: "srd"; data?: unknown }) : await inReadersWords(bundled) });
  }
  const brewed = homebrewKind ? findHomebrewBySlug(scope.userIds, homebrewKind, decoded) : null;
  if (brewed) {
    return asEntry(brewed);
  }
  // A carried item's chip asks by the slug of the name on the sheet. A kit
  // writes the book's words ("Druidic Focus", "Oil (flask)"), which the pack
  // files under other names or not at all, and a background's keepsake
  // ("Favor of an admirer") no table lists: the bundled gear row, with the
  // book's paragraph, or the kit's own card answers (issue 1480). A row the
  // book neither prices, weighs nor describes (a priest's pack's vestments)
  // gives way to the kit's card, which at least says where it came from.
  const carried = kind === "items" && !decoded.includes(":");
  // "Flame Tongue Scimitar", "Agile Half Plate": a magic item named with the
  // weapon or suit it is built on is its own entry's, and its card was empty.
  const built = carried ? compositeGearNamed(decoded)?.def : undefined;
  const builtRow = built
    ? ((built.slugs ?? []).map((slug) => getEntryDetail("items", slug)).find(Boolean) ?? bundledItemRows(built.name).find((row) => row.name === built.name))
    : null;
  if (builtRow) {
    return Response.json({ entry: french ? localizeItemEntryFr(builtRow as { name: string; data?: unknown }) : await inReadersWords(builtRow) });
  }
  const gearRow = carried ? bundledGearRowNamed(decoded) : null;
  const kitGear = !carried
    ? null
    : gearRow && (gearRow.cost || gearRow.weight || gearRow.data.desc)
      ? gearRow
      : (kitGearCard(decoded) ?? gearRow);
  // `fallback`: the card puts the pack's own rows for the name (a translated
  // reading among them) before this one, which only fills what they lack.
  return kitGear
    ? Response.json({ entry: homebrewKind === "item" && french ? localizeItemEntryFr(kitGear) : await inReadersWords(kitGear), fallback: true })
    : Response.json({ error: "Not found." }, { status: 404 });
}
