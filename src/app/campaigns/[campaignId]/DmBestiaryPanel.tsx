"use client";

import { EmptyState } from "@/components/EmptyState";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { cn } from "@/lib/cn";
import { MonsterTile, ui } from "@/lib/ui";
import { ContextMenu, type ContextMenuItem } from "@/components/ui/ContextMenu";
import { SectionHead } from "@/components/ui/SectionHead";
import { Listed, RowMenu } from "@/app/campaigns/[campaignId]/PanelKit";
import { readLoad, useLoadStatus } from "@/lib/load-state";
import { DisclosureHead, quietRow } from "@/app/campaigns/[campaignId]/DmConsoleParts";
import { MONSTER_NAME_MAX, type MonsterDraft, type MonsterReadout } from "@/lib/bestiary/monster-draft";
import { Sheet } from "@/components/ui/Sheet";
import { requestToolOpen, useTourPrepare } from "@/lib/tours/prepare";
import { ClipboardPaste, FileOutput } from "lucide-react";
import { ExportDialog } from "@/app/workshop/export/ExportDialog";
import { PasteStatBlock } from "@/app/workshop/paste/PasteStatBlock";
import { parkPaste, takePaste } from "@/app/workshop/paste/handoff";
import type { PastePreview } from "@/lib/paste-import/paste";
import { draftedProvenance, withAi, type Provenance } from "@/lib/provenance/provenance-logic";
import { LinkedEntries, linkedEntries, useOpenOnArrival } from "@/app/workshop/world/WorldEntryLink";
import { MonsterBuildControls } from "@/app/workshop/bestiary/MonsterBuildControls";
import { CreatureDraftPanel, type DraftedCreature } from "@/app/workshop/bestiary/CreatureDraftPanel";
import { MonsterEditor } from "@/app/workshop/bestiary/MonsterEditor";
import { MonsterRows } from "@/app/workshop/bestiary/MonsterRows";
import type { MonsterPast } from "@/app/workshop/bestiary/OriginBar";
import type { Found, Monster, MonsterPreview } from "@/app/workshop/bestiary/types";
import { EarlierVersions } from "@/app/workshop/EarlierVersions";
import { useWorkshopShare } from "@/app/workshop/coauthors/share-context";
import { useEditingHold } from "@/app/workshop/coauthors/useEditingHold";
import { EditingNotice, LastEdited } from "@/app/workshop/coauthors/EditingNotice";
import { SaveConflict } from "@/app/workshop/coauthors/SaveConflict";
import { useTestFight } from "@/app/workshop/encounters/OpenTestFight";
import { TestFightSheet } from "@/app/workshop/encounters/TestFightSheet";
import { mayLeaveDrafts, useUnsavedDraft } from "@/app/workshop/unsaved";
import { originOf, variantName } from "@/lib/bestiary/origin-logic";
import { textKey } from "@/lib/language/text-logic";
import { useT } from "@/lib/locale";
import { dropQuery } from "@/lib/navigation";
import { hostOffers, offersStoryModel, useCapabilities } from "@/lib/use-capabilities";

// The bestiary forge: build a monster, and see what it is actually worth.
//
// The whole point of the panel is the number in the corner. A hand-built
// monster with a challenge rating somebody typed is a monster the encounter
// budget cannot cost, so this derives the rating from the block
// (src/lib/bestiary/derive-cr.ts) and shows the working beside it.
//
// A monster saved here answers to its name everywhere the engine resolves
// one, so a prepared encounter can put it on the board through the ordinary
// start_encounter path.
//
// Two layouts over one set of requests. "list" is the DM console's: the
// build controls in a card, then a compact entry per monster with the editor
// inline under whichever is open. "rows" is the workshop's: the build
// controls fold into a card, every monster is a full-width row, and the
// editor opens in a sheet (full height on a phone, a wide dialog on a desk)
// because a stat block is long and deserves the room.

const NO_PAST: MonsterPast = { origin: null, adjust: {} };

export function DmBestiaryPanel({
  campaignId,
  layout = "list",
  openOnArrival,
  onWorldEntry,
  testFight,
}: {
  campaignId: string;
  layout?: "list" | "rows";
  // In the workshop: a creature's Test fight, which plays it against a
  // party with no prepared fight written for it (the fight simulator).
  testFight?: { workshopId: string };
  // In the workshop only: the monster to open on arrival, by id, and the way
  // to a World entry that links to it (src/app/workshop/world/WorldEntryLink.tsx).
  openOnArrival?: string | null;
  onWorldEntry?: (ref: string) => void;
}) {
  const t = useT();
  const capabilities = useCapabilities();
  const simOffer = hostOffers(capabilities, "fightSimulator");
  // "Draft a creature": a host from before it has no route for it.
  const draftOffer = hostOffers(capabilities, "creatureDraft");
  const [drafting, setDrafting] = useState(false);
  const test = useTestFight(testFight && simOffer ? testFight.workshopId : null);
  const [testing, setTesting] = useState<Monster | null>(null);
  const [monsters, setMonsters] = useState<Monster[]>([]);
  const [found, setFound] = useState<Found[]>([]);
  // The table's setting, for the boss plate on high-rating thumbnails.
  const [genre, setGenre] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [building, setBuilding] = useState(false);
  // "Paste a stat block" (src/app/workshop/paste), open or shut.
  const [pasting, setPasting] = useState(false);
  const [exporting, setExporting] = useState<{ id: string | null } | null>(null);
  const offersPaste = hostOffers(useCapabilities(), "pasteStatBlock");
  // The tour's "unfold the builder" step; Create's "Paste a stat block";
  // and a creature pasted in Homebrew, handed here to be made.
  useTourPrepare((name) => {
    // "open-paste:monster": the kind is the Bestiary's own either way.
    const [asked] = name.split(":");
    if (asked === "open-paste") {
      if (!offersPaste) return;
      setPasting(true);
      return true;
    }
    if (name === "land-paste") {
      const parked = takePaste("bestiary");
      if (parked) landPaste(parked);
      return Boolean(parked);
    }
    if (name === "open-monster-draft" && draftOffer) {
      setDrafting(true);
      return true;
    }
    if (name !== "open-monster-build") return;
    setBuilding(true);
    return true;
  });
  const [draft, setDraft] = useState<MonsterDraft | null>(null);
  const [desc, setDesc] = useState("");
  const [past, setPast] = useState<MonsterPast>(NO_PAST);
  // Where the open monster came from (src/lib/provenance/provenance-logic.ts):
  // the stored one, a copy's, a paste's. Sent with a save; the server keeps
  // its origin whatever is sent.
  const [provenance, setProvenance] = useState<Provenance | null>(null);
  // A copy opened and not kept yet: it has no id, and is on nobody's shelf.
  const [fresh, setFresh] = useState(false);
  // What the editor opened with, or last saved: a draft that is no longer it
  // has something to lose.
  const [opened, setOpened] = useState<{ draft: MonsterDraft; desc: string; provenance?: Provenance | null } | null>(null);
  const [readout, setReadout] = useState<MonsterReadout | null>(null);
  // In a shared workshop (share-context.tsx): a turn on the monster open,
  // when the block it opened was last saved (sent with a save, so one made
  // over another author's newer save is refused), and that other save.
  const share = useWorkshopShare();
  const [base, setBase] = useState<string | undefined>(undefined);
  const [conflict, setConflict] = useState<{ savedBy: string; savedAt: string; theirs: Monster } | null>(null);
  const hold = useEditingHold("monster", fresh ? null : openId, Boolean(draft && openId && !fresh && (layout !== "rows" || editorOpen)));
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const rows = layout === "rows";
  // A host from before previews copies only what the books hold that way.
  const previews = hostOffers(useCapabilities(), "homebrewAdjust");
  const dirty = draft !== null && opened !== null && (draft !== opened.draft || desc !== opened.desc || provenance !== (opened.provenance ?? null));
  useUnsavedDraft(rows && editorOpen && dirty);

  // A refused or failed list is settled, not dropped (issue 140), so the
  // list says "nothing built yet" only once the server has said so.
  const { loaded, loadError, settle } = useLoadStatus();
  const load = useCallback(
    (search?: string) =>
      readLoad<{ monsters: Monster[]; found: Found[]; genre?: string }>(t,
        fetch(`/api/campaigns/${campaignId}/dm/bestiary${search ? `?q=${encodeURIComponent(search)}` : ""}`),
        t("The bestiary"),
      ).then((outcome) => {
        if (outcome.payload) {
          setMonsters(outcome.payload.monsters);
          setFound(outcome.payload.found);
          setGenre(outcome.payload.genre ?? "");
        }
        settle(outcome);
      }),
    [ campaignId, settle, t ],  );

  useEffect(() => {
    void load();
  }, [load]);

  // "Start a workshop copy of this" from the rulebook (src/components/
  // rulebook/PagePrep.tsx): ?start=monster:<book page>. The book's monster
  // is copied from the catalog into the bestiary under a name of its own,
  // and opens; the parameter is then dropped.
  const start = useSearchParams().get("start");
  useEffect(() => {
    // Once the shelf is read: the copy's name must not be one already on it.
    if (!loaded || !start?.startsWith("monster:")) return;
    const pageId = start.slice("monster:".length);
    let live = true;
    void (async () => {
      const page = (await fetch(`/api/rulebook/pages/${encodeURIComponent(pageId)}`).then((response) => (response.ok ? response.json() : null))) as
        | { page?: { title: string }; crosswalk?: { catalogName?: string } }
        | null;
      if (!live || !page?.page) return;
      // The parameter goes once the copy is made: dropping it re-renders
      // this panel without it, which ends this effect.
      const done = () => dropQuery("start");
      const wanted = page.crosswalk?.catalogName ?? page.page.title;
      const body = (await fetch(`/api/content/monsters?${new URLSearchParams({ q: wanted, limit: "20" })}`).then((response) => (response.ok ? response.json() : null))) as
        | { results?: Array<{ slug: string; name: string; documentSlug?: string; source?: string }> }
        | null;
      const rows = (body?.results ?? []).filter((entry) => entry.source !== "homebrew" && textKey(entry.name) === textKey(wanted));
      const row = rows.find((entry) => entry.documentSlug === "wotc-srd") ?? rows[0];
      if (!live) return;
      if (row) {
        if (!(await create({ from: "monster", slug: row.slug, source: row.name }))) setBuilding(true);
      } else {
        // Said in the builder, which is folded until somebody opens it.
        setBuilding(true);
        setError(`${page.page.title} is not in the content pack on this server, so there is no block to copy.`);
      }
      done();
    })();
    return () => {
      live = false;
    };
    // The start parameter is read once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start, loaded]);

  // "Make it yours" from a creature read anywhere else
  // (src/components/MakeItYours.tsx): ?copy=monster&slug=<slug>&name=<name>.
  const params = useSearchParams();
  const copySlug = params.get("copy") === "monster" ? params.get("slug") : null;
  const copyName = params.get("name") ?? "";
  useEffect(() => {
    // The shelf first: the copy's name must not be one already on it.
    if (!copySlug || !loaded) return;
    let live = true;
    void (async () => {
      const made = await create({ from: "monster", slug: copySlug, source: copyName });
      // A page opened at this address mounts the panel again once its
      // words arrive; dropped before the copy came back, the address was
      // gone when the panel that stays read it, and nothing opened.
      if (!live) return;
      dropQuery("copy", "slug", "name");
      if (!made) setBuilding(true);
    })();
    return () => {
      live = false;
    };
    // The address is read once, then dropped.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [copySlug, loaded]);

  useOpenOnArrival(openOnArrival, loaded ? monsters : null, open);

  // `drafted`: a model's draft not kept yet ("Draft a creature"), which its
  // first save keeps as drafted by a model, the same provenance every other
  // model-written entry carries (src/lib/provenance/provenance-logic.ts).
  function show(id: string | null, next: { draft: MonsterDraft; desc: string; readout: MonsterReadout; provenance?: Provenance | null }, nextPast: MonsterPast, drafted = false) {
    const from = next.provenance ?? (drafted ? draftedProvenance() : null);
    setOpenId(id);
    setFresh(id === null);
    setDraft(next.draft);
    setDesc(next.desc);
    setProvenance(from);
    setOpened({ draft: next.draft, desc: next.desc, provenance: from });
    setReadout(next.readout);
    setPast(nextPast);
    setError("");
    // In rows the editor lives in a sheet, so a tap on a row raises it.
    if (rows) {
      setEditorOpen(true);
    }
  }

  // A pasted creature, as an unsaved draft saying where it came from.
  function landPaste(preview: PastePreview) {
    if (!preview.monster) return;
    setPasting(false);
    show(null, { ...preview.monster, provenance: preview.provenance }, NO_PAST);
  }

  function open(monster: Monster) {
    setBase(monster.updatedAt);
    setConflict(null);
    show(monster.id, monster, { origin: monster.origin ?? null, adjust: monster.adjust ?? {} });
  }

  function close() {
    setEditorOpen(false);
    if (fresh) {
      setFresh(false);
      setDraft(null);
      setOpened(null);
    }
  }

  // Closing the sheet on changes nobody saved asks first; a copy opened only
  // to be looked at closes without a word.
  async function leaveEditor(next: boolean) {
    if (next) {
      setEditorOpen(true);
    } else if (!dirty || (await mayLeaveDrafts())) {
      close();
    }
  }

  // A copy of a creature in the books opens unsaved, under a name of its own
  // (`source`: the name it has there). A host from before previews keeps it
  // at once, as it always did, and its answer opens the same editor.
  async function create(asked: Record<string, unknown>): Promise<boolean> {
    const { source, ...body } = asked;
    if (body.from === "monster") {
      const name = String(source ?? found.find((entry) => entry.slug === body.slug)?.name ?? "");
      body.preview = true;
      if (!body.name && name) body.name = variantName(name, monsters.map((monster) => monster.draft.name));
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/dm/bestiary`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        monster?: Monster;
        preview?: MonsterPreview;
        error?: string;
      };
      if (response.ok && payload.preview) {
        show(null, payload.preview, { origin: payload.preview.origin, adjust: {} });
        return true;
      }
      if (!response.ok || !payload.monster) {
        setError(payload.error ?? t("That could not be built.", { context: "workshop.bestiary.rows.buildFailed" }));
        return false;
      }
      await load(query || undefined);
      open(payload.monster);
      return true;
    } finally {
      setBusy(false);
    }
  }

  // The "different button" the create route's from:"monster" comment points
  // at: copying the DM's own monster goes back through from:"draft" with the
  // block it already has.
  function duplicate(monster: Monster) {
    // In the workshop a variant opens unsaved under the creature it is of,
    // as a copy of one in the books does.
    if (rows && previews) {
      return create({ from: "monster", slug: monster.slug, source: monster.draft.name });
    }
    return create({
      from: "draft",
      draft: {
        name: `${monster.draft.name} (copy)`.slice(0, MONSTER_NAME_MAX),
        ...monster.draft.stats,
        extraDamagePerRound: monster.draft.extraDamagePerRound,
      },
      desc: monster.desc,
      origin: originOf(monster.draft, { name: monster.draft.name, slug: monster.slug }),
    });
  }

  // The whole block goes at once. A stat block is one thing a person is
  // looking at, and half-saving it is how an armour class and a rating end
  // up describing different monsters.
  async function save(over?: string) {
    if (!draft || (!openId && !fresh) || hold.locked) {
      return;
    }
    const sent = { draft, desc };
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/dm/bestiary${fresh ? "" : `/${openId}`}`, {
        method: fresh ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(fresh ? { from: "draft" } : {}),
          ...past,
          draft: { name: draft.name, ...draft.stats, extraDamagePerRound: draft.extraDamagePerRound },
          desc,
          ...(provenance ? { provenance } : {}),
          ...(!fresh && (over ?? base) ? { base: over ?? base } : {}),
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        monster?: Monster;
        error?: string;
        conflict?: { monster: Monster; savedBy: string; savedAt: string };
      };
      if (response.status === 409 && payload.conflict) {
        setConflict({ savedBy: payload.conflict.savedBy, savedAt: payload.conflict.savedAt, theirs: payload.conflict.monster });
        return;
      }
      setConflict(null);
      if (!response.ok || !payload.monster) {
        setError(payload.error ?? t("That could not be saved."));
        return;
      }
      const saved = payload.monster;
      setBase(saved.updatedAt);
      setOpenId(saved.id);
      setFresh(false);
      setReadout(saved.readout);
      // An edit made while the save was on its way is the author's newest
      // word, so only an untouched form takes the server's copy.
      setDraft((current) => (current === sent.draft ? saved.draft : current));
      setOpened({ draft: saved.draft, desc: sent.desc, provenance: saved.provenance ?? provenance });
      if (saved.provenance) setProvenance(saved.provenance);
      if (saved.origin) setPast({ origin: saved.origin, adjust: saved.adjust ?? {} });
      await load(query || undefined);
    } finally {
      setBusy(false);
    }
  }

  // A deleted monster is gone from every prepared fight that names it, so
  // it asks first, and a refusal says why instead of quietly doing nothing.
  async function remove(monster: Monster) {
    const id = monster.id;
    // World entries that link to it keep the link: a forgotten monster still
    // resolves, so they still fight as it.
    const linked = onWorldEntry ? await linkedEntries(campaignId, "monster", `homebrew:${id}`) : [];
    const worldLine = linked.length ? t(" World entries that link to it keep the link: {names}.", { names: linked.map((entry) => entry.name).join(", ") }) : "";
    if (
      !(await appConfirm(
        t("Forget {name}? It leaves the bestiary and its pickers. An NPC, a prepared fight or a template that already names it still fights with its stat block as it is now.", { name: monster.draft.name }) + worldLine,
        { title: t("Forget this monster?"), actionLabel: t("Forget it") },
      ))
    ) {
      return;
    }
    setError("");
    const response = await fetch(`/api/campaigns/${campaignId}/dm/bestiary/${id}`, { method: "DELETE" }).catch(() => null);
    if (!response?.ok) {
      const payload = (await response?.json().catch(() => ({}))) as { error?: string } | undefined;
      setError(payload?.error ?? (response ? t("That could not be deleted.") : t("Could not reach the server.", { context: "workshop.bestiary.rows.unreachable" })));
      return;
    }
    if (openId === id) {
      setOpenId(null);
      setDraft(null);
      setEditorOpen(false);
    }
    await load(query || undefined);
  }

  const opener = openId ? monsters.find((monster) => monster.id === openId) : undefined;
  const sharedBits =
    draft && openId && !fresh ? (
      <>
        <EditingNotice state={hold.state} holder={hold.holder} onRead={hold.readOnly} onTake={() => void hold.takeOver()} />
        {share?.shared && opener?.updatedByName && opener.updatedAt ? <LastEdited name={opener.updatedByName} at={opener.updatedAt} className="px-3 text-[11px] text-stone-500" /> : null}
        {conflict ? (
          <SaveConflict
            savedBy={conflict.savedBy}
            savedAt={conflict.savedAt}
            theirs={{ name: conflict.theirs.draft.name, data: { ...conflict.theirs.draft.stats, description: conflict.theirs.desc } }}
            mine={{ name: draft.name, data: { ...draft.stats, description: desc } }}
            busy={busy}
            onKeepTheirs={() => {
              const theirs = conflict.theirs;
              setConflict(null);
              setBase(theirs.updatedAt);
              setDraft(theirs.draft);
              setDesc(theirs.desc);
              setReadout(theirs.readout);
              setOpened({ draft: theirs.draft, desc: theirs.desc });
            }}
            onKeepMine={() => void save(conflict.theirs.updatedAt)}
          />
        ) : null}
      </>
    ) : null;
  const editor =
    draft && (openId || fresh) ? (
      <fieldset disabled={hold.locked} className="contents">
      {sharedBits}
      <MonsterEditor
        draft={draft}
        desc={desc}
        readout={readout}
        busy={busy}
        error={error}
        onDraft={setDraft}
        onDesc={setDesc}
        onSave={() => void save()}
        past={past}
        onPast={setPast}
        fresh={fresh}
        onDiscard={close}
        campaignId={campaignId}
        provenance={provenance}
        onProvenance={setProvenance}
        onModelPart={() => setProvenance((current) => withAi(current))}
        versions={
          openId && !fresh ? (
            <EarlierVersions
              entryId={openId}
              workshopId={share?.workshopId}
              savedAt={monsters.find((monster) => monster.id === openId)?.updatedAt}
              onOpen={(version) => {
                if (!version.monster) return;
                setDraft(version.monster.draft);
                setDesc(version.monster.desc);
                setPast({ origin: version.monster.origin ?? null, adjust: version.monster.adjust ?? {} });
              }}
            />
          ) : null
        }
        layout={rows ? "sheet" : "inline"}
      />
      </fieldset>
    ) : null;

  const pasteButton = offersPaste ? (
    <button type="button" onClick={() => setPasting(true)} className={cn(ui.btnSmall, "motion-press min-h-10 w-fit gap-1.5")} data-testid="bestiary-paste">
      <ClipboardPaste className="size-3.5" aria-hidden="true" /> {t("Paste a stat block")}
    </button>
  ) : null;
  // "Export for another tool": every creature ticked, or the one asked for.
  const exportButton = (
    <button type="button" onClick={() => setExporting({ id: null })} className={cn(ui.btnSmall, "motion-press min-h-10 w-fit gap-1.5")} data-testid="bestiary-export">
      <FileOutput className="size-3.5" aria-hidden="true" /> {t("Export for another tool")}
    </button>
  );
  const exportDialog = exporting ? (
    <ExportDialog open onOpenChange={(next) => !next && setExporting(null)} preselect={(entry) => (exporting.id ? entry.id === exporting.id : entry.kind === "monster")} />
  ) : null;
  const pasteDialog = offersPaste ? (
    <PasteStatBlock
      open={pasting}
      onOpenChange={setPasting}
      family="bestiary"
      onLand={landPaste}
      // In a workshop a pasted spell or item goes to Homebrew.
      onElsewhere={
        rows
          ? (preview) => {
              parkPaste(preview);
              setPasting(false);
              requestToolOpen("homebrew", "land-paste");
            }
          : undefined
      }
    />
  ) : null;

  if (rows) {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {pasteButton}
          {monsters.length ? exportButton : null}
        </div>
        {exportDialog}
        <section className={`${ui.card} p-3`}>
          <DisclosureHead
            open={building}
            onToggle={() => setBuilding((current) => !current)}
            glyph="system-bestiary"
            title={t("Build a monster")}
            tour="bestiary-build"
          />
          {building ? (
            <div className="reveal mt-3">
              <MonsterBuildControls
                busy={busy}
                found={found}
                query={query}
                onQuery={setQuery}
                onFind={() => void load(query)}
                onCreate={create}
                error={error}
                variant="bare"
                genre={genre}
              />
            </div>
          ) : null}
        </section>

        {draftOffer ? (
          <section className={`${ui.card} p-3`} data-tour="bestiary-draft">
            <DisclosureHead open={drafting} onToggle={() => setDrafting((current) => !current)} glyph="system-bestiary" title={t("Draft a creature")} />
            {drafting ? (
              <div className="reveal mt-3">
                <CreatureDraftPanel
                  campaignId={campaignId}
                  offersAi={offersStoryModel(capabilities)}
                  onOpen={(drafted: DraftedCreature) => show(null, drafted, NO_PAST, drafted.drafted === "ai")}
                />
              </div>
            ) : null}
          </section>
        ) : null}

        <div data-tour="bestiary-list">
          <Listed loaded={loaded} error={loadError} onRetry={() => void load()} loading={t("Opening the bestiary...")}>
            <MonsterRows
              monsters={monsters}
              busy={busy}
              genre={genre}
              onOpen={open}
              onDuplicate={(monster) => void duplicate(monster)}
              onDelete={(monster) => void remove(monster)}
              onExport={(monster) => setExporting({ id: monster.id })}
              onTest={
                testFight && simOffer
                  ? (monster) => {
                      test.reload();
                      setTesting(monster);
                    }
                  : undefined
              }
            />
          </Listed>
        </div>
        {testFight && simOffer ? (
          <TestFightSheet
            workshopId={testFight.workshopId}
            encounter={null}
            creature={testing ? { ref: testing.slug, name: testing.draft.name } : null}
            info={test.info}
            onClose={() => setTesting(null)}
          />
        ) : null}

        {pasteDialog}
        <Sheet
          open={editorOpen && editor !== null}
          onOpenChange={(next) => void leaveEditor(next)}
          title={draft?.name || t("Monster")}
          className="top-0 h-dvh max-h-none rounded-none pt-[max(0.5rem,env(safe-area-inset-top))] lg:top-1/2 lg:h-auto lg:max-h-[92vh] lg:w-[min(96vw,64rem)] lg:rounded-xl"
        >
          {onWorldEntry && openId ? <LinkedEntries campaignId={campaignId} kind="monster" record={`homebrew:${openId}`} onWorldEntry={onWorldEntry} /> : null}
          {editor}
        </Sheet>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {pasteButton}
      {pasteDialog}
      <MonsterBuildControls
        busy={busy}
        found={found}
        query={query}
        onQuery={setQuery}
        onFind={() => void load(query)}
        onCreate={create}
        error={error}
        genre={genre}
      />

      {fresh && editor ? (
        <div className={cn(ui.card, "live-in rounded-lg")}>
          <SectionHead title={draft?.name || t("Monster")} glyph="system-bestiary" className="mb-0 px-3 pt-3" />
          {editor}
        </div>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <SectionHead
          title={t("Your monsters")}
          glyph="system-bestiary"
          aside={monsters.length ? <span key={monsters.length} className="count-pop">{monsters.length}</span> : undefined}
        />
        <Listed loaded={loaded} error={loadError} onRetry={() => void load()} loading={t("Opening the bestiary...")}>
          {monsters.length === 0 ? (
            <EmptyState size="sm" art="chest" title={t("Nothing built yet. A monster made here answers to its name wherever a fight starts.")} />
          ) : null}
        </Listed>
        {monsters.map((monster) => {
          const isOpen = openId === monster.id && !fresh;
          const toggle = () => (isOpen ? setOpenId(null) : open(monster));
          // The labels are the names the two icon buttons always announced.
          const items: ContextMenuItem[] = [
            { id: "open", label: isOpen ? t("Close the stat block") : t("Open the stat block"), glyph: "system-bestiary", onSelect: toggle },
            { id: "duplicate", label: t("Duplicate {name}", { name: monster.draft.name }), glyph: "ui-duplicate", disabled: busy, onSelect: () => void duplicate(monster) },
            { id: "delete", label: t("Delete {name}", { name: monster.draft.name }), glyph: "ui-delete", tone: "danger", separated: true, onSelect: () => void remove(monster) },
          ];
          return (
            <ContextMenu key={monster.id} items={items} label={monster.draft.name} className={cn(ui.card, "rounded-lg")}>
              <div className="flex items-center gap-2 p-2">
                <MonsterTile
                  type={monster.draft.stats.type}
                  cr={monster.draft.stats.cr}
                  genre={genre}
                  seed={monster.draft.name}
                  slug={monster.slug}
                  name={monster.draft.name}
                  size="size-9"
                />
                <button type="button" onClick={toggle} aria-expanded={isOpen} className={cn(ui.btnSmall, quietRow, "flex-1 flex-wrap gap-x-2 gap-y-0")}>
                  <span className="text-sm text-stone-100">{monster.draft.name}</span>
                  <span className="text-[11px] text-stone-400">{monster.summary}</span>
                </button>
                <RowMenu items={items} label={monster.draft.name} />
              </div>

              {isOpen ? editor : null}
            </ContextMenu>
          );
        })}
      </div>
    </div>
  );
}
