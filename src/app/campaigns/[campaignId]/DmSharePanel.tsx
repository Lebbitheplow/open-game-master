"use client";

import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { BookOpen, Download, FileOutput, Loader2, Package } from "lucide-react";
import { useState } from "react";
import { ui } from "@/lib/ui";
import { SectionHead } from "@/components/ui/SectionHead";
import { FieldLabel } from "@/app/campaigns/[campaignId]/DmConsoleParts";
import { UnofficialPackNotice } from "@/components/UnofficialPackNotice";
import { BUNDLE_KIND_LABELS } from "@/lib/workshop/bundle";
import { slugOf } from "@/lib/language/text-logic";
import type { PackOmission } from "@/lib/workshop/to-pack";
import { useLocale, useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { OmissionReport } from "@/app/workshop/plugin/OmissionReport";
import { ExportDialog } from "@/app/workshop/export/ExportDialog";
import { BookDialog } from "@/app/workshop/book/BookDialog";
import { QuickBookButton } from "@/app/workshop/book/QuickBook";

// Handing a workshop to somebody else.
//
// The manifest form is the whole point of this panel. Exporting could have
// been one button that guessed a name from the title, and the reason it is
// not is that `inspiredBy` and `rightsHolder` are DECLARATIONS: only the
// person who built the thing knows whose setting it stands on, and a world
// pack has required those fields since docs/worlds.md. A workshop bundle
// carrying the same fields is what lets the same notice ride along with it.

type Counts = Record<string, number>;

function download(name: string, payload: unknown) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

function fileStem(name: string): string {
  return slugOf(name).slice(0, 60) || "workshop";
}

export function DmSharePanel({ campaignId }: { campaignId: string }) {
  const t = useT();
  const locale = useLocale();
  const capabilities = useCapabilities();
  const offersBook = hostOffers(capabilities, "adventureBook");
  // An older host makes a book of the whole workshop and nothing less, so
  // there the button does that at once.
  const choosesBook = hostOffers(capabilities, "bookContents");
  const [choosing, setChoosing] = useState(false);
  const [bookNote, setBookNote] = useState("");
  const [exporting, setExporting] = useState(false);
  const [name, setName] = useState("");
  const [blurb, setBlurb] = useState("");
  const [author, setAuthor] = useState("");
  const [version, setVersion] = useState("1.0.0");
  const [homepage, setHomepage] = useState("");
  const [inspiredBy, setInspiredBy] = useState("");
  const [rightsHolder, setRightsHolder] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [counts, setCounts] = useState<Counts | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  // What the last pack draft left out of the workshop, entry by entry.
  const [left, setLeft] = useState<{ notes: string[]; omissions: PackOmission[] } | null>(null);
  // Your shelf (hand-built monsters, homebrew items, spells and options):
  // all of it, or only what this workshop uses; and what the export said.
  const [shelfScope, setShelfScope] = useState<"all" | "used">("all");
  // `private` and `drafted`: absent from a host older than provenance.
  const [shelf, setShelf] = useState<{ included: string[]; unused: string[]; missing: string[]; private?: string[]; drafted?: string[] } | null>(null);

  const manifest = {
    name: name.trim(),
    blurb: blurb.trim(),
    version: version.trim() || "1.0.0",
    author: author.trim(),
    homepage: homepage.trim(),
    inspiredBy: inspiredBy.trim(),
    rightsHolder: rightsHolder.trim(),
    shelf: shelfScope,
  };
  const ready = Boolean(manifest.name && manifest.blurb && manifest.inspiredBy);

  async function post(path: string) {
    const response = await fetch(`/api/campaigns/${campaignId}/dm/bundle${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ manifest }),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error ?? t("That could not be built.", { context: "share.error.build" }));
    }
    return data;
  }

  async function exportBundle() {
    setBusy("bundle");
    setError("");
    setLeft(null);
    try {
      const data = await post("");
      setCounts(data.counts);
      setWarnings(data.warnings ?? []);
      setShelf(data.shelf ?? null);
      download(`${fileStem(manifest.name)}.odm-workshop.json`, data.bundle);
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : t("That could not be built.", { context: "share.error.build" }));
    } finally {
      setBusy("");
    }
  }

  async function exportPack() {
    setBusy("pack");
    setError("");
    try {
      const data = await post("/pack");
      setLeft({ notes: data.notes ?? [], omissions: data.omissions ?? [] });
      setWarnings(data.warnings ?? []);
      setCounts(null);
      if (!data.filled) {
        setError(t("Nothing in this workshop maps onto a world pack yet. Write some lore, places or hook cards first."));
        return;
      }
      download(`${fileStem(manifest.name)}.world-pack.json`, data.draft);
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : t("That could not be built.", { context: "share.error.build" }));
    } finally {
      setBusy("");
    }
  }

  // The workshop as a PDF to read, print and hand to anybody, laid out like
  // a published adventure (src/lib/book). Set in the browser, so the host
  // only reads the workshop.
  async function exportBook() {
    setBusy("book");
    setError("");
    setLeft(null);
    setCounts(null);
    setShelf(null);
    setWarnings([]);
    setBookNote("");
    try {
      const [{ prepareAdventureBook, savePdf }, { paintBookMap }] = await Promise.all([import("@/lib/book/book-download"), import("@/app/workshop/book/paint-book-map")]);
      const book = await prepareAdventureBook({
        campaignId,
        manifest,
        paint: paintBookMap,
        t,
        locale,
        fallbackError: t("That could not be built.", { context: "share.error.build" }),
      });
      savePdf(await book.pdf());
      setBookNote(
        book.skippedImages
          ? t("Your book is downloading. {count} pictures stayed out: missing on disk or over the size caps.", { count: book.skippedImages })
          : t("Your book is downloading."),
      );
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : t("That could not be built.", { context: "share.error.build" }));
    } finally {
      setBusy("");
    }
  }

  return (
    <section className={ui.card + " p-4"}>
      <SectionHead title={t("Share this workshop")} glyph="system-share" level="h2" />
      <p className="mb-4 text-sm text-stone-400">
        {t("A bundle is everything you prepared here as one file: lore, places, NPCs, fights with their maps and plans, tables, maps with their doors, labels and props, the region map, the board with what each card picks, and your hand-built monsters. Pictures travel with it too, within the size caps. A chapter carries the records its cards pick from its shared workshop. Nothing from any campaign does.")}
      </p>

      <div className="mb-4 grid gap-3 sm:grid-cols-2" data-tour="share-manifest">
        <label className="block sm:col-span-2">
          <FieldLabel>{t("Name")}</FieldLabel>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={70}
            placeholder={t("The Sunken Vault")}
            className={ui.input}
          />
        </label>
        <label className="block sm:col-span-2">
          <FieldLabel>{t("One line about it")}</FieldLabel>
          <input
            value={blurb}
            onChange={(event) => setBlurb(event.target.value)}
            maxLength={200}
            placeholder={t("A drowned dwarven city and the things that kept living in it.")}
            className={ui.input}
          />
        </label>
        <label className="block">
          <FieldLabel>{t("Author")}</FieldLabel>
          <input
            value={author}
            onChange={(event) => setAuthor(event.target.value)}
            maxLength={80}
            className={ui.input}
          />
        </label>
        <label className="block">
          <FieldLabel>{t("Version")}</FieldLabel>
          <input
            value={version}
            onChange={(event) => setVersion(event.target.value)}
            maxLength={20}
            className={ui.input}
          />
        </label>
        <label className="block sm:col-span-2">
          <FieldLabel>{t("Homepage (optional)", { context: "share.field.homepage" })}</FieldLabel>
          <input
            value={homepage}
            onChange={(event) => setHomepage(event.target.value)}
            maxLength={300}
            className={ui.input}
          />
        </label>
        <label className="block sm:col-span-2">
          <FieldLabel>{t("Inspired by")}</FieldLabel>
          <input
            value={inspiredBy}
            onChange={(event) => setInspiredBy(event.target.value)}
            maxLength={200}
            placeholder={t("Original work, or the setting this is a homage to")}
            className={ui.input}
          />
        </label>
        <label className="block sm:col-span-2">
          <FieldLabel>{t("Rights holder", { context: "share.field.rights" })}</FieldLabel>
          <input
            value={rightsHolder}
            onChange={(event) => setRightsHolder(event.target.value)}
            maxLength={120}
            placeholder={t("Leave empty if this is your own world")}
            className={ui.input}
          />
          <span className="mt-1 block text-xs text-stone-500">
            {t("Fill this in if it is built on somebody else's setting. It is what turns the notice below into an explicit non-affiliation disclaimer.")}
          </span>
        </label>
      </div>

      <fieldset className="mb-4 space-y-1">
        <legend className="mb-1 text-xs text-stone-400">{t("Your homebrew shelf in the bundle")}</legend>
        <SegmentedControl
          options={[
            { value: "all", label: t("All of it") },
            { value: "used", label: t("What this workshop uses") },
          ]}
          value={shelfScope}
          onChange={(value) => setShelfScope(value as "all" | "used")}
          size="sm"
          label={t("Your homebrew shelf in the bundle")}
        />
        <span className="block text-xs text-stone-500">
          {t("Used means the monsters its Cast and fights name, what its pregens carry, and anything its prepared text mentions by name. Whoever imports it keeps their own entries of the same name; a different one arrives beside theirs under this bundle's name.")}
        </span>
      </fieldset>

      <UnofficialPackNotice
        rightsHolder={rightsHolder}
        inspiredBy={inspiredBy.trim() || undefined}
        className="mb-4"
      />

      <div className="flex flex-wrap gap-2" data-tour="share-export">
        <button
          type="button"
          onClick={() => void exportBundle()}
          disabled={!ready || Boolean(busy)}
          aria-busy={busy === "bundle"}
          className={ui.btnPrimary}
        >
          {busy === "bundle" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Download className="size-4" />
          )}
          {t("Download bundle")}
        </button>
        <button
          type="button"
          onClick={() => void exportPack()}
          disabled={!ready || Boolean(busy)}
          className={ui.btnSecondary}
        >
          {busy === "pack" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Package className="size-4" />
          )}
          {t("Compile a world pack")}
        </button>
        {offersBook ? (
          <button
            type="button"
            onClick={() => (choosesBook ? setChoosing(true) : void exportBook())}
            disabled={!ready || Boolean(busy)}
            aria-busy={busy === "book"}
            className={ui.btnSecondary}
          >
            {busy === "book" ? <Loader2 className="size-4 animate-spin" /> : <BookOpen className="size-4" />}
            {t("Download a PDF book")}
          </button>
        ) : null}
        {/* The shelf's creatures and homebrew, as a PDF or in another tool's files. */}
        <button type="button" onClick={() => setExporting(true)} className={ui.btnSecondary} data-testid="share-export">
          <FileOutput className="size-4" aria-hidden="true" />
          {t("Export creatures and homebrew")}
        </button>
      </div>
      {exporting ? <ExportDialog open onOpenChange={setExporting} preselect={() => true} title={name.trim()} author={author.trim()} /> : null}
      {choosing ? <BookDialog campaignId={campaignId} manifest={manifest} onOpenChange={setChoosing} /> : null}
      {offersBook ? (
        <p className="mt-2 text-xs text-stone-500">
          {t("The PDF book lays this workshop out like a published adventure, with its pictures: a cover, the story as numbered scenes, the cast, handouts, tables, every creature's statistics, pregens and maps. Anyone can read or print it without this app.")}
          {choosesBook ? ` ${t("You choose what goes in: everything, one story, or thing by thing.")}` : null}
        </p>
      ) : null}
      {bookNote ? <p className="reveal mt-2 text-sm text-emerald-300" role="status">{bookNote}</p> : null}
      {!ready ? (
        <div className="reveal mt-2 flex flex-wrap items-center gap-2 text-xs text-stone-500">
          <p>{t("A name, a line about it and what it is inspired by are required before it can leave.")}</p>
          <QuickBookButton workshopId={campaignId} className="min-h-10 sm:min-h-0" />
        </div>
      ) : null}

      {error ? <p className="motion-shake mt-3 text-sm text-red-300">{error}</p> : null}

      {counts ? (
        <ul className="stagger mt-4 flex flex-wrap gap-1.5">
          {Object.entries(counts)
            .filter(([, count]) => count > 0)
            .map(([kind, count]) => (
              <li
                key={kind}
                className="rounded-full border border-amber-500/30 bg-amber-400/5 px-2.5 py-0.5 text-xs text-stone-300"
              >
                {count} {BUNDLE_KIND_LABELS[kind] ?? kind}
              </li>
            ))}
        </ul>
      ) : null}

      {shelf ? (
        <div className="reveal mt-3 space-y-1 border-t border-stone-800 pt-3 text-xs text-stone-400" data-testid="bundle-shelf">
          <p>
            <span className="text-stone-300">{t("From your shelf: ")}</span>
            {shelf.included.length ? shelf.included.join(", ") : t("nothing")}.
          </p>
          {shelf.unused.length ? (
            <p>
              <span className="text-stone-300">{shelfScope === "used" ? t("Left out (this workshop does not use them): ") : t("Taken though this workshop does not use them: ")}</span>
              {shelf.unused.join(", ")}.
            </p>
          ) : null}
          {shelf.missing.length ? (
            <p className="text-amber-300">
              {t("Named by its Cast, fights, roll tables, shops or Homebrew but found nowhere, here or in the books: {names}. The importer's table will not find them either.", { names: shelf.missing.join(", ") })}
            </p>
          ) : null}
          {shelf.private?.length ? (
            <p className="live-in text-amber-200/90" data-testid="bundle-private">
              {t("Brought in with no known licence, so this bundle is for your own use and cannot become a world pack: {names}. Pick their licence under Credit and licence to share them.", { names: shelf.private.join(", ") })}
            </p>
          ) : null}
          {shelf.drafted?.length ? (
            <p className="live-in" data-testid="bundle-drafted">
              {t("A model wrote part of: {names}. The bundle says so on each.", { names: shelf.drafted.join(", ") })}
            </p>
          ) : null}
        </div>
      ) : null}

      {left ? (
        <div className="reveal mt-4">
          <OmissionReport notes={left.notes} omissions={left.omissions} />
        </div>
      ) : null}

      {warnings.length ? (
        <ul className="stagger mt-3 space-y-1 border-t border-stone-800 pt-3">
          {warnings.map((warning) => (
            <li key={warning} className="text-xs text-amber-200/80">
              {warning}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
