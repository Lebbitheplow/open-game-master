"use client";

import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

import { AiDraftChip } from "@/components/AiDraftChip";
import { aiWrote } from "@/lib/provenance/provenance-logic";
import { forgetSpellPools } from "@/components/sheet/spell-pool-cache";
import { forgetTableLanguages } from "@/components/useTableLanguages";
import { EmptyState } from "@/components/EmptyState";
import { LoadFailed } from "@/app/campaigns/[campaignId]/PanelKit";
import { readLoad, useLoadStatus } from "@/lib/load-state";
import { useCallback, useEffect, useState } from "react";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { ClipboardPaste, FileOutput, Plus, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { describeHomebrew } from "@/lib/homebrew/gear";
import type { VariantRules } from "@/lib/rulesets/logic";
import { Sheet } from "@/components/ui/Sheet";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { requestToolOpen, useTourPrepare } from "@/lib/tours/prepare";
import { PasteStatBlock } from "@/app/workshop/paste/PasteStatBlock";
import { parkPaste, takePaste } from "@/app/workshop/paste/handoff";
import type { PasteKind } from "@/lib/paste-import/paste-logic";
import type { PastePreview } from "@/lib/paste-import/paste";
import { ListTally, sortRows, type RowSort } from "@/app/workshop/ListHead";
import { GameIcon } from "@/components/ui/GameIcon";
import { HomebrewEditor } from "@/app/workshop/homebrew/HomebrewEditor";
import { HomebrewPlate } from "@/app/workshop/homebrew/HomebrewIcon";
import { blankDraft, copyName, draftFromCatalog, type HomebrewDraft } from "@/app/workshop/homebrew/draft";
import { CONTENT_KIND } from "@/app/workshop/homebrew/CatalogStart";
import type { PickerEntry } from "@/app/characters/builder/useContentSearch";
import { useSearchParams } from "next/navigation";
import { LinkedEntries, useOpenOnArrival } from "@/app/workshop/world/WorldEntryLink";
import {
  HOMEBREW_EDITOR_KINDS,
  kindBlurbT,
  KIND_LABELS,
  KIND_SINGULAR,
  type EditorKind,
  type HomebrewEntryView,
} from "@/app/workshop/homebrew/types";
import { nameSearch, textKey } from "@/lib/language/text-logic";
import { workshopClassId } from "@/lib/homebrew/class-data";
import { useT } from "@/lib/locale";
import { HOMEBREW_NAME_MAX } from "@/lib/schemas/homebrew";
import { dropQuery } from "@/lib/navigation";
import { withoutAdjust } from "@/lib/workshop/adjust-recipe-logic";
import { homebrewCopyFrom } from "@/lib/workshop/copy-link-logic";
import { pluralOf } from "@/lib/messages-logic";
import { EarlierVersions } from "@/app/workshop/EarlierVersions";
import { VariantTag, VariantTitle } from "@/app/workshop/VariantTitle";
import { groupVariants } from "@/lib/workshop/variants-logic";
import { shelfQuery, useWorkshopShare } from "@/app/workshop/coauthors/share-context";
import { scopedParams, useContentScope, type ContentScope } from "@/lib/content-scope";
import { useEditingHold } from "@/app/workshop/coauthors/useEditingHold";
import { EditingNotice, LastEdited } from "@/app/workshop/coauthors/EditingNotice";
import { SaveConflict } from "@/app/workshop/coauthors/SaveConflict";
import { ExportDialog } from "@/app/workshop/export/ExportDialog";

// The Homebrew system: the user's items, spells and character options, one
// kind at a time, with the editor in a sheet. User-scoped like the bestiary,
// so an item written in one workshop is there in the next; nothing here
// needs importing into a campaign because every picker already searches it.

export function HomebrewPanel({
  variantRules,
  onChanged,
  campaignId,
  openOnArrival,
  onWorldEntry,
}: {
  variantRules: Partial<VariantRules>;
  onChanged?: () => void;
  // In the workshop only: the workshop, the entry to open on arrival by id,
  // and the way to a World entry that links to it
  // (src/app/workshop/world/WorldEntryLink.tsx).
  campaignId?: string;
  openOnArrival?: string | null;
  onWorldEntry?: (ref: string) => void;
}) {
  const t = useT();
  const [entries, setEntries] = useState<HomebrewEntryView[]>([]);
  const [kind, setKind] = useState<EditorKind>("item");
  // Option pools on a host that keeps them (src/lib/capabilities.ts optionPools).
  const capabilities = useCapabilities();
  const offersPools = hostOffers(capabilities, "optionPools");
  // An older host has no enhancement kind to save (src/lib/capabilities.ts).
  const offersEnhancements = hostOffers(useCapabilities(), "evolvingItems");
  // And the languages of issue #1609.
  const offersLanguages = hostOffers(useCapabilities(), "customLanguages");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<RowSort>("made");
  // `base`: when the entry the editor opened was last saved, sent with a
  // save so one made over another author's newer save is refused to compare
  // (src/lib/workshop/save-conflict-logic.ts).
  const [editing, setEditing] = useState<{ id: string | null; draft: HomebrewDraft; savedName?: string; base?: string } | null>(null);
  // In a shared workshop: the owner's shelf, a turn on the entry open, and
  // the other author's save a refused one is compared with.
  const share = useWorkshopShare();
  const scoped = share ? shelfQuery(share.workshopId) : "";
  const scopedAnd = share ? shelfQuery(share.workshopId, "&") : "";
  // The catalog lookups ("start from", "Make it yours") read the same shelf.
  const contentScope = useContentScope();
  const hold = useEditingHold("homebrew", editing?.id, editing !== null);
  const [conflict, setConflict] = useState<{ savedBy: string; savedAt: string; theirs: HomebrewEntryView } | null>(null);
  // The forgotten entries (archived: off the shelf and the pickers, still
  // running wherever they are carried), shown on asking.
  const [forgotten, setForgotten] = useState<HomebrewEntryView[] | null>(null);
  const [showForgotten, setShowForgotten] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // What the last save did besides saving: a rename carried to the sheets,
  // entries and tables that held the old name (src/lib/db/homebrew-rename.ts).
  const [notice, setNotice] = useState("");
  // A forgotten entry that would not come back or go for good.
  const [listError, setListError] = useState("");
  // A refused or failed read of the shelf is said so, with a way to ask
  // again, never shown as "nothing of your own yet" (issue 140).
  const { loaded, loadError, settle } = useLoadStatus();
  // "Paste a stat block" (src/app/workshop/paste), open on the kind it was
  // asked for, or null for whatever the text is.
  const [pasting, setPasting] = useState<{ kind: PasteKind | null } | null>(null);
  // "Export", opened on this shelf's kind or on one entry.
  const [exporting, setExporting] = useState<{ id: string | null } | null>(null);
  const offersPaste = hostOffers(useCapabilities(), "pasteStatBlock");

  // A pasted spell or item, as an unsaved draft of its kind, saying where
  // it came from.
  function landPaste(preview: PastePreview) {
    if (!preview.entry) return;
    const pastedKind = preview.entry.kind as EditorKind;
    setPasting(null);
    setKind(pastedKind);
    setError("");
    setNotice("");
    setEditing({ id: null, draft: { kind: pastedKind, name: preview.entry.name, data: { ...preview.entry.data, provenance: preview.provenance } } });
  }

  // The tour's "open the editor" step; the Create chooser names the kind
  // ("open-homebrew-editor:spell").
  useTourPrepare((name) => {
    const [asked, askedKind] = name.split(":");
    // The Create chooser's "A species' faces": the shelf of that kind, to
    // open one (src/lib/workshop/create-choices.ts).
    if (asked === "show-homebrew-kind" && HOMEBREW_EDITOR_KINDS.includes(askedKind as EditorKind)) {
      setKind(askedKind as EditorKind);
      setEditing(null);
      return true;
    }
    // Create's "Paste a stat block", and a spell or item pasted in the
    // Bestiary and handed here.
    if (asked === "open-paste" && offersPaste) {
      setPasting({ kind: askedKind === "spell" || askedKind === "item" ? askedKind : null });
      return true;
    }
    if (asked === "land-paste") {
      const parked = takePaste("homebrew");
      if (parked) landPaste(parked);
      return Boolean(parked);
    }
    if (asked !== "open-homebrew-editor") return;
    if (editing) return true;
    const editorKind = HOMEBREW_EDITOR_KINDS.includes(askedKind as EditorKind) ? (askedKind as EditorKind) : kind;
    setKind(editorKind);
    setError("");
    setEditing({ id: null, draft: blankDraft(editorKind) });
    return true;
  });

  const load = useCallback(
    () =>
      readLoad<{ entries?: HomebrewEntryView[] }>(t, fetch(`/api/homebrew${scoped}`), t("Your homebrew")).then((outcome) => {
        settle(outcome);
        if (outcome.payload?.entries) {
          setEntries(outcome.payload.entries.filter((entry) => entry.kind !== "monster"));
        }
      }),
    [ settle, t, scoped ],  );

  const loadForgotten = useCallback(
    () =>
      fetch(`/api/homebrew?archived=1${scopedAnd}`)
        .then((response) => (response.ok ? response.json() : null))
        .then((body: { entries?: HomebrewEntryView[] } | null) => setForgotten((body?.entries ?? []).filter((entry) => entry.kind !== "monster")))
        .catch(() => setForgotten([])),
    [scopedAnd],
  );

  useEffect(() => {
    void load();
    void loadForgotten();
  }, [load, loadForgotten]);

  // "Start a workshop copy of this" from the rulebook (src/components/
  // rulebook/PagePrep.tsx): ?start=<kind>:<book page>. The page's catalog
  // row opens as an unsaved draft of its kind, the way "start from" opens
  // one; the parameter is then dropped so a reload does not open it again.
  const params = useSearchParams();
  const start = params.get("start");
  useEffect(() => {
    if (!start) return;
    const [startKind, pageId] = start.split(":");
    if (!HOMEBREW_EDITOR_KINDS.includes(startKind as EditorKind) || !pageId) return;
    const editorKind = startKind as EditorKind;
    let live = true;
    void (async () => {
      const page = (await fetch(`/api/rulebook/pages/${encodeURIComponent(pageId)}`).then((response) => (response.ok ? response.json() : null))) as
        | { page?: { title: string }; crosswalk?: { catalogName?: string; classId?: string } }
        | null;
      if (!live || !page?.page) return;
      // The parameter goes once the draft is open: dropping it re-renders
      // this panel without it, which ends this effect.
      const done = () => dropQuery("start");
      setKind(editorKind);
      setError("");
      if (editorKind === "archetype") {
        const draft = blankDraft("archetype");
        setEditing({ id: null, draft: { ...draft, data: { ...draft.data, classSlug: page.crosswalk?.classId ?? "fighter" } } });
        done();
        return;
      }
      const wanted = page.crosswalk?.catalogName ?? page.page.title;
      const rows = await catalogRows(editorKind, wanted, { book: "1" }, contentScope);
      if (!live) return;
      const row =
        rows?.find((entry) => entry.rulebook === pageId) ??
        rows?.find((entry) => textKey(entry.name) === textKey(wanted) && (entry.documentSlug === "wotc-srd" || entry.source === "srd")) ??
        rows?.find((entry) => textKey(entry.name) === textKey(wanted));
      if (row) {
        setEditing({ id: null, draft: draftFromCatalog(editorKind, { ...row, rulebook: row.rulebook ?? pageId }) });
      } else {
        // Not reached is not "not in the catalog".
        setError(
          rows
            ? t("{title} is not in the catalog on this server.", { title: page.page.title })
            : t("Could not reach the catalog for {title}. Open it from the rulebook again to retry.", { title: page.page.title }),
        );
      }
      done();
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start]);

  // "Make it yours" from an entry read anywhere else
  // (src/components/MakeItYours.tsx): ?copy=<kind>&slug=<slug>&name=<name>.
  // The row itself where its slug is found, else the one of that name.
  const asked = homebrewCopyFrom(params);
  const askedCopy = asked ? `${asked.kind}|${asked.slug}|${asked.name}` : "";
  useEffect(() => {
    if (!asked) return;
    let live = true;
    void (async () => {
      const rows = await catalogRows(asked.kind, asked.name || asked.slug, {}, contentScope);
      if (!live) return;
      const row = rows?.find((entry) => entry.slug === asked.slug) ?? rows?.find((entry) => textKey(entry.name) === textKey(asked.name));
      setKind(asked.kind);
      setError("");
      if (row) {
        setEditing({ id: null, draft: draftFromCatalog(asked.kind, row, { classSlug: row.classSlug }) });
      } else {
        setListError(
          rows
            ? t("{title} is not in the catalog on this server.", { title: asked.name })
            : t("Could not reach the catalog for {title}. Try again from where you read it.", { title: asked.name }),
        );
      }
      dropQuery("copy", "slug", "name");
    })();
    return () => {
      live = false;
    };
    // Keyed on what is asked: the object is read afresh on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askedCopy]);

  // "Give it stats" from the lead's Adjust dialog (src/app/campaigns/
  // [campaignId]/GiveStats.tsx): ?item=<name> opens a new item of that
  // name, unsaved. Saved, it gives the table's item of the same name its
  // stats (hydrateHomebrewGear). The parameter is dropped as ?start= is.
  const itemName = params.get("item")?.trim() ?? "";
  const [openedItem, setOpenedItem] = useState("");
  if (itemName && itemName !== openedItem) {
    setOpenedItem(itemName);
    setKind("item");
    setError("");
    setEditing({ id: null, draft: { ...blankDraft("item"), name: itemName.slice(0, HOMEBREW_NAME_MAX) } });
  }
  useEffect(() => {
    if (itemName) dropQuery("item");
  }, [itemName]);

  const ofKind = entries.filter((entry) => entry.kind === kind);
  const found = nameSearch(query);
  const shown = sortRows(
    ofKind.filter((entry) => found(entry.name, String(entry.data.desc ?? ""), describeHomebrew(entry.kind, entry.data)) !== null),
    sort,
    (entry) => entry.name,
  );

  const groups = groupVariants(shown, (entry) => {
    const from = entry.data.copiedFrom as { name?: string; slug?: string } | undefined;
    return { slug: `homebrew:${entry.id}`, base: from?.name ? { slug: from.slug, name: from.name } : null };
  });

  useOpenOnArrival(openOnArrival, loaded ? entries : null, (entry) => {
    setKind(entry.kind as EditorKind);
    open(entry);
  });

  function open(entry: HomebrewEntryView) {
    setError("");
    setNotice("");
    setConflict(null);
    setEditing({ id: entry.id, draft: { kind: entry.kind as EditorKind, name: entry.name, data: entry.data }, savedName: entry.name, base: entry.updatedAt });
  }

  // Answers with the stored entry's id, or null when nothing was kept: a
  // species' Paint keeps the form first (SpeciesPictures.tsx).
  async function save(over?: string): Promise<string | null> {
    if (!editing || hold.locked) {
      return null;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { id, draft } = editing;
      const base = over ?? editing.base;
      const response = await fetch(id ? `/api/homebrew/${id}${scoped}` : `/api/homebrew${scoped}`, {
        method: id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          id ? { name: draft.name.trim(), data: draft.data, ...(base ? { base } : {}) } : { kind: draft.kind, name: draft.name.trim(), data: draft.data },
        ),
      });
      const payload = await response.json().catch(() => ({}));
      const clash = (payload as { conflict?: { entry: HomebrewEntryView; savedBy: string; savedAt: string } }).conflict;
      if (response.status === 409 && clash) {
        setConflict({ savedBy: clash.savedBy, savedAt: clash.savedAt, theirs: clash.entry });
        return null;
      }
      setConflict(null);
      if (!response.ok) {
        setError((payload as { error?: string }).error ?? t("That was refused."));
        return null;
      }
      await load();
      onChanged?.();
      // A saved spell or class changes what the spell pickers offer: what
      // they fetched before is asked for again (issue #833).
      if (draft.kind === "spell" || draft.kind === "class") forgetSpellPools();
      if (draft.kind === "language") forgetTableLanguages();
      const saved = (payload as { entry?: HomebrewEntryView }).entry;
      setNotice(carriedNotice((payload as { carried?: Carried }).carried, t));
      // The form stays open and editable while the save and the shelf's
      // reload are on their way: an edit made meanwhile (a second subclass
      // choice added right after Keep) is the author's newest word, so it
      // stays, with the saved entry's id for the next Keep. Only an
      // untouched form takes the server's normalized copy.
      setEditing((current) =>
        saved && current && current.draft !== draft
          ? { ...current, id: saved.id, savedName: saved.name, base: saved.updatedAt }
          : saved
            ? { id: saved.id, draft: { kind: saved.kind as EditorKind, name: saved.name, data: saved.data }, savedName: saved.name, base: saved.updatedAt }
            : null,
      );
      return saved?.id ?? null;
    } catch {
      setError(t("Could not reach the server. Nothing was saved; try again."));
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function duplicate() {
    if (!editing?.id) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { draft } = editing;
      const response = await fetch(`/api/homebrew${scoped}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: draft.kind, name: copyName(draft.name), data: { ...withoutAdjust(draft.data), copiedFrom: { name: draft.name, source: "homebrew", slug: `homebrew:${editing.id}` } } }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError((payload as { error?: string }).error ?? t("The copy was refused."));
        return;
      }
      await load();
      onChanged?.();
      const saved = (payload as { entry?: HomebrewEntryView }).entry;
      if (saved) {
        setEditing({ id: saved.id, draft: { kind: saved.kind as EditorKind, name: saved.name, data: saved.data }, savedName: saved.name, base: saved.updatedAt });
      }
    } catch {
      setError(t("Could not reach the server. No copy was made; try again."));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!editing?.id) {
      return;
    }
    if (
      !(await appConfirm(
        t("Forget \"{name}\"? It leaves your shelf and every picker, so nothing new is made with it. Sheets, spell lists, NPCs and tables that already carry it keep it working exactly as it is now. You can bring it back from Forgotten.", { name: editing.draft.name }),
        { title: t("Forget this entry?"), actionLabel: t("Forget it") },
      ))
    ) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/homebrew/${editing.id}${scoped}`, { method: "DELETE" }).catch(() => null);
      if (!response?.ok) {
        const payload = (await response?.json().catch(() => ({}))) as { error?: string } | undefined;
        setError(payload?.error ?? t("Could not reach the server. It is still on your shelf; try again."));
        return;
      }
      setEditing(null);
      await Promise.all([load(), loadForgotten()]);
      onChanged?.();
    } finally {
      setBusy(false);
    }
  }

  async function restore(entry: HomebrewEntryView) {
    setBusy(true);
    setListError("");
    try {
      const response = await fetch(`/api/homebrew/${entry.id}${scoped}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ restore: true }) }).catch(() => null);
      if (!response?.ok) {
        setListError(t("{name} did not come back. Check the connection and try again.", { name: entry.name }));
        return;
      }
      await Promise.all([load(), loadForgotten()]);
      onChanged?.();
    } finally {
      setBusy(false);
    }
  }

  async function purge(entry: HomebrewEntryView) {
    if (
      !(await appConfirm(
        t("Delete \"{name}\" for good? Anything that still carries it keeps only its name: its rules stop working at every table, and this cannot be undone.", { name: entry.name }),
        { title: t("Delete for good?"), actionLabel: t("Delete for good") },
      ))
    ) {
      return;
    }
    setBusy(true);
    setListError("");
    try {
      const response = await fetch(`/api/homebrew/${entry.id}?purge=1${scopedAnd}`, { method: "DELETE" }).catch(() => null);
      if (!response?.ok) {
        setListError(t("{name} was not deleted. Check the connection and try again.", { name: entry.name }));
        return;
      }
      await loadForgotten();
    } finally {
      setBusy(false);
    }
  }

  const forgottenOfKind = (forgotten ?? []).filter((entry) => entry.kind === kind);

  return (
    <div className="space-y-3">
      <div data-tour="homebrew-kinds" className="w-fit max-w-full">
        <SegmentedControl
          options={HOMEBREW_EDITOR_KINDS.filter((value) => (value !== "option_pool" || offersPools) && (value !== "enhancement" || offersEnhancements) && (value !== "language" || offersLanguages)).map((value) => ({
            value,
            label: `${KIND_LABELS[value]}${entries.some((entry) => entry.kind === value) ? ` ${entries.filter((entry) => entry.kind === value).length}` : ""}`,
          }))}
          value={kind}
          onChange={setKind}
          size="sm"
          label={t("Kind of homebrew")}
        />
      </div>

      <p className="text-xs text-stone-400">{kindBlurbT(t, kind)}</p>

      <label className="relative block" data-tour="homebrew-search">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-500" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("Search your {kind}", { kind: KIND_LABELS[kind].toLowerCase() })}
          aria-label={t("Search your {kind}", { kind: KIND_LABELS[kind].toLowerCase() })}
          className={`${ui.input} pl-9`}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        {offersPaste ? (
          <button type="button" onClick={() => setPasting({ kind: kind === "spell" || kind === "item" ? kind : null })} className={cn(ui.btnSmall, "motion-press min-h-10 gap-1.5")} data-testid="homebrew-paste">
            <ClipboardPaste className="size-3.5" aria-hidden="true" /> {t("Paste a stat block")}
          </button>
        ) : null}
        {hostOffers(capabilities, "adventureBook") || kind === "spell" || kind === "item" || kind === "feat" ? (
          <button type="button" onClick={() => setExporting({ id: null })} className={cn(ui.btnSmall, "motion-press min-h-10 gap-1.5")} data-testid="homebrew-export">
            <FileOutput className="size-3.5" aria-hidden="true" /> {t("Export")}
          </button>
        ) : null}
      </div>
      {exporting ? (
        <ExportDialog
          open
          onOpenChange={(open) => !open && setExporting(null)}
          preselect={(entry) => (exporting.id ? entry.id === exporting.id : entry.kind === kind)}
        />
      ) : null}
      <ListTally shown={shown.length} total={ofKind.length} noun={[t("piece"), t("pieces")]} sort={sort} onSort={setSort} />

      <ul className="stagger-up grid gap-2 lg:grid-cols-2">
        {groups.flatMap((group) => [
          ...(group.title ? [<li key={`of:${group.key}`} className="lg:col-span-2"><VariantTitle name={group.title} glyph="system-homebrew" className="mb-0" /></li>] : []),
          ...group.rows.map(({ row: entry, under }) => (
          <li key={entry.id} className="min-w-0">
            <button
              type="button"
              onClick={() => open(entry)}
              className={cn(
                ui.cardHover,
                "flex h-full w-full items-start gap-3 p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40",
              )}
            >
              <HomebrewPlate kind={entry.kind} name={entry.name} data={entry.data} />
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-display tracking-wide text-amber-50">{entry.name}</span>
                  {aiWrote(entry.data) ? <AiDraftChip /> : null}
                </span>
                {under && !group.title ? <VariantTag of={under} /> : null}
                <span className="line-clamp-1 text-[11px] text-stone-400">{describeHomebrew(entry.kind, entry.data)}</span>
                {entry.data.desc ? (
                  <span className="line-clamp-1 text-sm text-stone-300">{String(entry.data.desc)}</span>
                ) : null}
              </span>
            </button>
          </li>
        )),
        ])}
        <li>
          <button
            type="button"
            onClick={() => {
              setError("");
              setEditing({ id: null, draft: blankDraft(kind) });
            }}
            data-tour="homebrew-new"
            className={cn(
              ui.cardHover,
              "flex h-full w-full items-center gap-3 border-dashed p-3 text-left text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40",
            )}
          >
            <span className="relative shrink-0">
              <GameIcon icon={{ kind: "glyph", key: "system-homebrew" }} size="size-10" />
              <Plus className="absolute -bottom-1 -right-1 size-4 rounded-full bg-stone-900 text-amber-300" aria-hidden="true" />
            </span>
            <span className="font-display tracking-wide">{({ "item": t("New item"), "spell": t("New spell"), "feat": t("New feat"), "background": t("New background"), "race": t("New species"), "class": t("New class"), "archetype": t("New subclass"), "hazard": t("New hazard"), "option_pool": t("New option pool"), "enhancement": t("New enhancement"), "language": t("New language") } as Record<string, string>)[kind] ?? String(KIND_SINGULAR[kind])}</span>
          </button>
        </li>
      </ul>

      {forgottenOfKind.length ? (
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => setShowForgotten((value) => !value)}
            aria-expanded={showForgotten}
            className={cn(ui.btnSmall, "motion-press")}
          >
            {t("Forgotten ({count})", { count: forgottenOfKind.length })}
          </button>
          {showForgotten ? (
            <ul className="reveal stagger-up space-y-1">
              {forgottenOfKind.map((entry) => (
                <li key={entry.id} className="panel flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate text-stone-300">{entry.name}</span>
                  <span className="text-[11px] text-stone-500">{t("still runs where it is carried")}</span>
                  <button type="button" disabled={busy} onClick={() => void restore(entry)} className={cn(ui.btnSmall, "motion-press")}>
                    {t("Bring back")}
                  </button>
                  {share?.access === "coauthor" ? (
                    // The server refuses a co-author's purge (the shelf is
                    // the owner's own), so the row says who can instead.
                    <span className="text-[11px] text-stone-500">{t("Only the workshop's owner can delete it for good")}</span>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void purge(entry)}
                      className={cn(ui.btnSmall, "motion-press hover:border-red-500/50 hover:text-red-300")}
                    >
                      {t("Delete for good")}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {listError ? (
        <p role="alert" className="motion-shake text-xs text-red-400">
          {listError}
        </p>
      ) : null}

      {loadError ? <LoadFailed error={loadError} onRetry={() => void load()} /> : null}
      {!loaded && !loadError ? (
        <p className="text-xs text-stone-500" aria-busy="true">{t("Reading your shelf...")}</p>
      ) : loaded && ofKind.length === 0 ? (
        <EmptyState
          art="chest"
          title={t("Nothing of your own yet. Start from something in the books and change what you like.")}
          hint={t("The character builder, shops and inventories offer what you make here beside the books' own: in your own library, and at every table you run as its owner, GM or assistant GM.")}
        />
      ) : shown.length === 0 ? (
        <p className="live-in text-xs text-stone-500">{t("Nothing by that name.")}</p>
      ) : null}

      {offersPaste ? (
        <PasteStatBlock
          open={pasting !== null}
          onOpenChange={(next) => !next && setPasting(null)}
          startKind={pasting?.kind ?? null}
          family="homebrew"
          onLand={landPaste}
          // In a workshop a pasted creature goes to the Bestiary.
          onElsewhere={
            campaignId
              ? (preview) => {
                  parkPaste(preview);
                  setPasting(null);
                  requestToolOpen("bestiary", "land-paste");
                }
              : undefined
          }
        />
      ) : null}

      <Sheet
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) {
            setEditing(null);
            setConflict(null);
          }
        }}
        title={editing?.id ? editing.draft.name || (({ "item": t("item"), "spell": t("spell"), "feat": t("feat"), "background": t("background"), "race": t("species"), "class": t("class"), "archetype": t("subclass"), "hazard": t("hazard"), "option_pool": t("option pool"), "enhancement": t("enhancement"), "language": t("language") } as Record<string, string>)[kind] ?? String(KIND_SINGULAR[kind])) : (({ "item": t("New item"), "spell": t("New spell"), "feat": t("New feat"), "background": t("New background"), "race": t("New species"), "class": t("New class"), "archetype": t("New subclass"), "hazard": t("New hazard"), "option_pool": t("New option pool"), "enhancement": t("New enhancement"), "language": t("New language") } as Record<string, string>)[editing?.draft.kind ?? kind] ?? String(KIND_SINGULAR[editing?.draft.kind ?? kind]))}
        className="top-0 h-dvh max-h-none rounded-none pt-[max(0.5rem,env(safe-area-inset-top))] lg:top-1/2 lg:h-auto lg:max-h-[92vh] lg:w-[min(96vw,56rem)] lg:rounded-xl"
      >
        {editing?.id && editing.draft.kind === "item" && campaignId && onWorldEntry ? (
          <LinkedEntries campaignId={campaignId} kind="item" record={`homebrew:${editing.id}`} onWorldEntry={onWorldEntry} />
        ) : null}
        {editing ? (
          <div className="reveal overflow-y-auto pb-2">
            <EditingNotice state={hold.state} holder={hold.holder} onRead={hold.readOnly} onTake={() => void hold.takeOver()} />
            {share?.shared && editing.id
              ? (() => {
                  const shown = entries.find((entry) => entry.id === editing.id);
                  return shown?.updatedByName ? <LastEdited name={shown.updatedByName} at={shown.updatedAt} className="mb-2 text-[11px] text-stone-500" /> : null;
                })()
              : null}
            {conflict ? (
              <SaveConflict
                savedBy={conflict.savedBy}
                savedAt={conflict.savedAt}
                theirs={{ name: conflict.theirs.name, data: conflict.theirs.data }}
                mine={{ name: editing.draft.name, data: editing.draft.data }}
                busy={busy}
                onKeepTheirs={() => {
                  const theirs = conflict.theirs;
                  setConflict(null);
                  setEditing((current) => (current ? { ...current, draft: { ...current.draft, name: theirs.name, data: theirs.data }, savedName: theirs.name, base: theirs.updatedAt } : current));
                }}
                onKeepMine={() => void save(conflict.theirs.updatedAt)}
              />
            ) : null}
            <fieldset disabled={hold.locked} className="contents">
            <HomebrewEditor
              draft={editing.draft}
              isNew={editing.id === null}
              savedName={editing.savedName}
              busy={busy}
              error={error}
              notice={notice}
              variantRules={variantRules}
              onDraft={(draft) => setEditing((current) => (current ? { ...current, draft } : current))}
              onSave={() => void save()}
              onDuplicate={() => void duplicate()}
              onDelete={() => void remove()}
              onExport={editing.id ? () => setExporting({ id: editing.id }) : undefined}
              entryId={editing.id}
              campaignId={campaignId}
              ensureSaved={save}
              onPicturesStored={() => void load()}
              versions={
                editing.id ? (
                  <EarlierVersions
                    entryId={editing.id}
                    workshopId={share?.workshopId}
                    savedAt={entries.find((entry) => entry.id === editing.id)?.updatedAt}
                    onOpen={(version) => setEditing((current) => (current && version.data ? { ...current, draft: { ...current.draft, name: version.name, data: version.data } } : current))}
                  />
                ) : null
              }
              shelf={entries}
              workshopClasses={entries
                .filter((entry) => entry.kind === "class")
                .map((entry) => ({ id: workshopClassId(entry.id), name: entry.name, subclassLevel: Number(entry.data.subclassLevel) || 3 }))}
            />
            </fieldset>
          </div>
        ) : null}
      </Sheet>
    </div>
  );
}

// The catalog's rows under a name, with what the engine runs for each, or
// null when the server could not be asked.
async function catalogRows(kind: EditorKind, wanted: string, extra: Record<string, string>, scope: ContentScope): Promise<PickerEntry[] | null> {
  const query = new URLSearchParams(scopedParams({ q: wanted, mechanics: "1", limit: "20", ...(kind === "archetype" ? { anyClass: "1" } : {}), ...extra }, scope));
  const answer = await fetch(`/api/content/${CONTENT_KIND[kind]}?${query}`).catch(() => null);
  if (!answer?.ok) return null;
  const body = (await answer.json().catch(() => null)) as { results?: PickerEntry[] } | null;
  return body?.results ?? [];
}

type Carried = { characters: number; entries: number; prep: number };

// What a rename was carried to, in one line, or nothing when it moved none.
function carriedNotice(carried: Carried | undefined, t: (key: string, vars?: Record<string, string | number>) => string): string {
  const tp = pluralOf(t);
  if (!carried || !(carried.characters || carried.entries || carried.prep)) {
    return "";
  }
  const parts = [
    carried.characters ? tp("{count} character", "{count} characters", { count: carried.characters }) : "",
    carried.entries ? tp("{count} other entry of yours", "{count} other entries of yours", { count: carried.entries }) : "",
    carried.prep ? tp("{count} NPC, fight, table or shop", "{count} NPCs, fights, tables or shops", { count: carried.prep }) : "",
  ].filter(Boolean);
  return t("Renamed everywhere it was used: {list} now name it by its new name.", { list: parts.join(", ") });
}
