import { currentUser, unauthorized } from "@/lib/auth";
import { getEntryDetail } from "@/lib/content";
import { withBestEffort } from "@/lib/content/entry-labels";
import { localizeItemEntryFr } from "@/lib/content/item-descriptions-fr";
import { russianEntry } from "@/lib/content/russian-text";
import { bookLocaleOf as readerLocaleOf } from "@/lib/request-locale";
import { bookLocaleOf } from "@/lib/rulebook/book";
import { bundledItemRows, bundledSpellRows } from "@/lib/rulebook/catalog-rows";
import { bundledGearRow } from "@/lib/workshop/bundled-gear-rows";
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
  if (!(kind in KINDS)) {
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
    if (!entry || (homebrewKind && entry.kind !== homebrewKind)) {
      return Response.json({ error: "Not found." }, { status: 404 });
    }
    return asEntry(entry);
  }

  const french = bookLocaleOf(request) === "fr";
  // A Russian reader reads a creature's description in Russian where the
  // translator's table carries it (russian-text.ts), by the language they
  // picked (the odm_locale cookie) as well as by the header.
  const russian = readerLocaleOf(request) === "ru";
  const inReadersWords = <T,>(row: T): Promise<T> | T => (russian ? russianEntry(kind, row) : row);
  const entry = getEntryDetail(kind as Parameters<typeof getEntryDetail>[0], decoded);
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
          : null;
  if (bundled) {
    return Response.json({ entry: homebrewKind === "item" && french ? localizeItemEntryFr(bundled) : await inReadersWords(bundled) });
  }
  const brewed = homebrewKind ? findHomebrewBySlug(scope.userIds, homebrewKind, decoded) : null;
  return brewed ? asEntry(brewed) : Response.json({ error: "Not found." }, { status: 404 });
}
