import { currentUser, unauthorized } from "@/lib/auth";
import { withBestEffort } from "@/lib/content/entry-labels";
import { localizeItemEntryFr } from "@/lib/content/item-descriptions-fr";
import { publicationCatalog } from "@/lib/content/publication-catalogs";
import { bookLocaleOf as readerLocaleOf } from "@/lib/request-locale";
import { catalogPrices } from "@/lib/characters/catalog";
import { contentPackInstalled } from "@/lib/content/db";
import { contentScopeFor, unadmittedNames } from "@/lib/content/scope";
import { bundledItemRows, bundledSpellRows } from "@/lib/rulebook/catalog-rows";
import { bundledGearRows } from "@/lib/workshop/bundled-gear-rows";
import { bundledArchetypeRows, bundledBackgroundRows, bundledRaceRows, withMechanics } from "@/lib/workshop/catalog-mechanics";
import { archetypesOfAnyClass } from "@/lib/workshop/archetype-start";
import { hazardCatalog } from "@/lib/workshop/hazard-catalog";
import {
  listArchetypes,
  listBackgrounds,
  listClasses,
  listConditions,
  listHomebrewLanguages,
  listRaces,
  searchFeats,
  searchHomebrewHazards,
  searchItems,
  searchMonsters,
  searchSpells,
  type ItemEntry,
} from "@/lib/content";
import { nearestFirst, textKey } from "@/lib/language/text-logic";
import { srdNameFor } from "@/lib/dm/item-logic";
import { withoutBonus } from "@/lib/srd/item-row";
import { bundledClassRows } from "@/lib/workshop/class-catalog";
import { servedFeatures } from "@/lib/workshop/feature-rows";
import { bookLocaleOf, rulebookPage } from "@/lib/rulebook/book";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ITEM_KINDS = new Set(["weapon", "armor", "gear", "magic_item"]);

// GET /api/content/spells?q=fire&class=wizard&level=3
// GET /api/content/items?q=rope&kind=gear
// GET /api/content/archetypes?class=fighter
// GET /api/content/features?q=aura
//
// `campaign=<id>`: the search a table makes, its homebrew read from whoever
// runs it (src/lib/content/scope.ts); without it, the asker's own shelf.
//
// `packInstalled` says whether the optional content pack is there. It is not
// whether the search found anything: without the pack the table's homebrew,
// ODM's own feats and backgrounds, and (for "start from", mechanics=1) the
// bundled book's spells, magic items, races and subclasses still answer, and
// each row's `source` says where it came from.
export async function GET(
  request: Request,
  { params }: { params: Promise<{ kind: string }> },
) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }

  const { kind } = await params;
  const url = new URL(request.url);
  const scope = contentScopeFor(url, user.id);
  if ("error" in scope) {
    return Response.json({ error: scope.error }, { status: scope.status });
  }
  const q = url.searchParams.get("q") ?? "";
  const limitRaw = Number.parseInt(url.searchParams.get("limit") ?? "", 10);
  const offsetRaw = Number.parseInt(url.searchParams.get("offset") ?? "", 10);
  // The language the reader picked (header, then the odm_locale cookie, then
  // the server's language), as the Russian creature descriptions were chosen:
  // the rulebook's resolver goes from the header straight to Accept-Language,
  // which put Russian rows before a reader who had picked English.
  const reader = publicationCatalog(readerLocaleOf(request));
  const mechanics = url.searchParams.get("mechanics") === "1";
  const base = {
    q,
    userIds: scope.userIds,
    // Browsing (the reference: all=1) and the workshop's "start from"
    // (mechanics=1) see the entries a 5.1 table is not offered for play,
    // labeled with what they need; every picker that puts one into play
    // does not (issue #570, src/lib/content/levelup-logic.ts).
    levelUp: scope.levelUp,
    unoffered: url.searchParams.get("all") === "1" || mechanics,
    ...(Number.isFinite(limitRaw) ? { limit: limitRaw } : {}),
    ...(Number.isFinite(offsetRaw) ? { offset: offsetRaw } : {}),
  };
  const packInstalled = contentPackInstalled();
  const fromBook = url.searchParams.get("book") === "1";
  // The bundled rows a search has no SRD row of the same name for.
  const notFiled = <T extends { name: string }>(found: unknown[], bundled: T[]): T[] => {
    const filed = new Set((found as Array<{ name: string; documentSlug?: string }>).filter((row) => row.documentSlug === "wotc-srd").map((row) => textKey(row.name)));
    return bundled.filter((row) => !filed.has(textKey(row.name)));
  };

  // The bundled book's rows beside the search's own, as one list: the nearest
  // find first (a spell by any name it is printed under), and the search's
  // rows before the book's where they are as near.
  const asOneList = (rows: unknown[]): unknown[] =>
    nearestFirst(rows as Array<{ name: string; aliases?: string[] }>, q, (row) => [row.name, ...(row.aliases ?? [])]);

  let results: unknown[];
  let anyClass = false;
  switch (kind) {
    case "spells": {
      const levelRaw = Number.parseInt(url.searchParams.get("level") ?? "", 10);
      results = searchSpells({
        ...base,
        classSlug: url.searchParams.get("class") ?? undefined,
        ...(Number.isFinite(levelRaw) ? { level: levelRaw } : {}),
        // A feat's pick: a 1st-level divination or enchantment spell
        // (school=divination,enchantment), an attack cantrip (attack=1),
        // exactly that level (exact=1).
        school: url.searchParams.get("school") ?? undefined,
        attack: url.searchParams.get("attack") === "1",
        exactLevel: url.searchParams.get("exact") === "1",
        // `held=1` (the Hand's lookup of spells already on a sheet): an
        // archived homebrew spell still casts (content findSpellByName keeps
        // it), so its card is dealt too; it is only off new pickers.
        includeArchived: url.searchParams.get("held") === "1",
      });
      // No pack: the bundled book's spells, whole, for the workshop to copy.
      // `book=1` (the rulebook's "start a copy"): the book's own rows beside
      // the pack's, for a page the pack files under no SRD row.
      if ((!packInstalled || fromBook) && mechanics) {
        results = asOneList([...results, ...notFiled(results, bundledSpellRows(q)).slice(0, base.limit ?? 50)]);
      } else if (!packInstalled && url.searchParams.get("srd") === "1") {
        // `srd=1` (a picker that only names a spell, as a workshop species'
        // spells do, issue #833): with no pack the bundled book's spells
        // answer, so a bare server still offers the SRD's, not only the
        // author's homebrew.
        results = asOneList([...results, ...notFiled(results, bundledSpellRows(q)).slice(0, base.limit ?? 50)]);
      }
      // `lite=1`: the names, levels and books a picker lists, without each
      // row's whole text, which a phone would download for nothing (the
      // workshop's spell list pickers, issue #833).
      if (url.searchParams.get("lite") === "1") {
        results = (results as Array<Record<string, unknown>>).map((row) => ({
          slug: row.slug,
          name: row.name,
          level: row.level,
          school: row.school,
          source: row.source,
          documentSlug: row.documentSlug,
          document: row.document,
          data: {},
        }));
      }
      break;
    }
    case "items": {
      const itemKind = url.searchParams.get("kind") ?? undefined;
      // The price rides with the row, worked out by the same catalog the
      // sheet route will charge by, so the builder's purse and the server
      // agree even where the pack files a name twice (issue #136). So does
      // the row a shelf line picked from it names (srdName), as the shop
      // routes will take it: the name without the bonus it declares, when
      // that is one row ("Shield +1" is a Shield; "Weapon +1" is a family).
      results = searchItems({
        ...base,
        ...(itemKind && ITEM_KINDS.has(itemKind)
          ? { kind: itemKind as ItemEntry["kind"] }
          : {}),
      }).map((entry) => {
        if (entry.source !== "open5e") {
          return entry;
        }
        const listed = srdNameFor(withoutBonus(entry.name), "items");
        return { ...entry, price: catalogPrices(entry.name), ...("srdName" in listed && listed.srdName ? { srdName: listed.srdName } : {}) };
      });
      // No pack: the bundled book's magic items and its weapons, armour and
      // adventuring gear, whole, for the workshop to copy.
      if ((!packInstalled || fromBook) && mechanics) {
        const bundled = [
          ...(!itemKind || itemKind === "magic_item" ? bundledItemRows(q) : []),
          ...(itemKind === "magic_item" || packInstalled ? [] : bundledGearRows(q, itemKind)),
        ];
        results = asOneList([...results, ...notFiled(results, bundled).slice(0, base.limit ?? 50)]);
      }
      if (bookLocaleOf(request) === "fr") {
        results = (results as Array<{ name: string; source?: "open5e" | "srd" | "homebrew"; data?: unknown }>).map((entry) => localizeItemEntryFr(entry));
      }
      break;
    }
    case "feats":
      results = searchFeats(base);
      break;
    case "conditions":
      results = listConditions(base);
      break;
    case "backgrounds":
      results = listBackgrounds(base);
      break;
    case "races":
      results = listRaces({
        ...base,
        includeSubraces: url.searchParams.get("subraces") !== "0",
      });
      break;
    case "classes": {
      const rows = listClasses(base);
      if (bookLocaleOf(request) === "fr") {
        results = rows.map((entry) => {
          const fr = rulebookPage(entry.slug, "fr");
          if (!fr?.page.md) return entry;
          const data = typeof entry.data === "object" && entry.data !== null ? { ...(entry.data as Record<string, unknown>), desc: fr.page.md } : entry.data;
          return { ...entry, data };
        });
      } else {
        results = rows;
      }
      break;
    }
    case "archetypes": {
      const classSlug = url.searchParams.get("class") ?? "";
      // anyClass=1 (the workshop's "start from"): words typed find a
      // subclass of any class, each row saying whose it is; with none typed
      // the list is the chosen class's, as before (archetype-start.ts).
      anyClass = url.searchParams.get("anyClass") === "1" && q.trim() !== "";
      results = anyClass
        ? archetypesOfAnyClass({ ...base, userIds: scope.userIds }, classSlug, !packInstalled && mechanics)
        : classSlug
          ? listArchetypes(classSlug, base)
          : [];
      break;
    }
    case "monsters": {
      const maxCrRaw = Number.parseFloat(url.searchParams.get("maxCr") ?? "");
      results = searchMonsters({
        ...base,
        ...(Number.isFinite(maxCrRaw) ? { maxCr: maxCrRaw } : {}),
      });
      break;
    }
    case "hazards":
      // The table's own hazards, then the SRD's traps, poisons and diseases,
      // bundled (hazard-catalog.ts), so either can be started from.
      return Response.json({
        results: asOneList([...searchHomebrewHazards(base), ...hazardCatalog(q)]),
        packInstalled,
        unadmitted: unadmittedNames(scope, user.id, kind, q, url.searchParams.get("class") ?? ""),
      });
    case "languages":
      // The languages made in the workshop; the published ones are bundled
      // with the pickers (src/components/useTableLanguages.ts).
      return Response.json({ results: listHomebrewLanguages(base), packInstalled, unadmitted: unadmittedNames(scope, user.id, kind, q) });
    case "features":
      // The class and subclass features the workshop's borrow box does not
      // carry in the browser: the settings' classes, the pack's own
      // subclasses and the table's workshop ones (feature-rows.ts).
      const features = servedFeatures({ userIds: scope.userIds, q, limit: base.limit });
      return Response.json({ results: reader ? await reader.features(features) : features, packInstalled });
    default:
      return Response.json({ error: "Unknown content kind." }, { status: 404 });
  }

  // The workshop's "start from" asks for what the engine runs, too.
  if (mechanics) {
    results = withMechanics(kind, results, { classSlug: url.searchParams.get("class") ?? undefined });
    // The builder's own backgrounds no content row carries (the Guild
    // Artisan, a setting's Corpo Dropout) can be started from too, and with
    // no pack its races and subclasses.
    if (kind === "backgrounds") {
      results = asOneList([...results, ...bundledBackgroundRows(q, results as Array<{ slug: string }>)]);
    }
    if (kind === "races" && !packInstalled) {
      results = asOneList([...results, ...bundledRaceRows(q, results as Array<{ name: string }>)]);
    }
    if (kind === "archetypes" && !packInstalled && !anyClass) {
      results = asOneList([...results, ...bundledArchetypeRows(url.searchParams.get("class") ?? "", q, results as Array<{ name: string }>)]);
    }
    // The bundled classes, the SRD's and the settings', whole: a workshop
    // class starts from one with its features by level.
    if (kind === "classes") {
      results = asOneList([...results, ...bundledClassRows(q, results as Array<{ name: string }>)]);
    }
  }
  // An editor can request display fields alongside canonical mechanics.
  const reading = url.searchParams.get("reading") === "1";
  if (reader && (!mechanics || reading)) {
    results = await reader.entries(kind, results, reading, mechanics);
  }
  // A row the engine plays from mechanics it read and nobody checked says
  // so (issue #570).
  const classSlug = url.searchParams.get("class") ?? undefined;
  results = results.map((row) => withBestEffort(kind, row, { classSlug: (row as { classSlug?: string }).classSlug ?? classSlug }));
  return Response.json({ results, packInstalled, unadmitted: unadmittedNames(scope, user.id, kind, q, anyClass ? "" : (classSlug ?? "")) });
}
