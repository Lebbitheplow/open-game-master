"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { ContextMenu, type ContextMenuItem } from "@/components/ui/ContextMenu";
import { GameIcon } from "@/components/ui/GameIcon";
import { SectionHead } from "@/components/ui/SectionHead";
import { Listed, PanelError, RowMenu, panelRow } from "@/app/campaigns/[campaignId]/PanelKit";
import { findLostCreate, readLoad, readWrite, useLoadStatus, type LostCreate } from "@/lib/load-state";
import { formatRoster, rosterSummary, TEMPLATE_NAME_MAX } from "@/lib/dm/encounter-template-logic";
import { thresholdsForParty } from "@/lib/srd/encounter-math";
import { targetPartyLevels, type TargetParty } from "@/lib/workshop/kind";
import { Sheet } from "@/components/ui/Sheet";
import { useTourPrepare } from "@/lib/tours/prepare";
import { DmWorkbenchPanel } from "@/app/campaigns/[campaignId]/DmWorkbenchPanel";
import { EncounterForm } from "@/app/workshop/encounters/EncounterForm";
import { ArrivalWarnings, EncounterRows } from "@/app/workshop/encounters/EncounterRows";
import { EncounterWarningList } from "@/app/workshop/encounters/EncounterWarningList";
import {
  EMPTY_ENCOUNTER_DRAFT,
  type EncounterDraft,
  type MapOption,
  type PreparedEncounter,
  type TemplateReadout,
} from "@/app/workshop/encounters/types";
import { useOpenOnArrival } from "@/app/workshop/world/WorldEntryLink";
import { OpenTestFightCard, useTestFight } from "@/app/workshop/encounters/OpenTestFight";
import { FitFightSheet } from "@/app/workshop/encounters/FitFightSheet";
import { TestFightSheet } from "@/app/workshop/encounters/TestFightSheet";
import { useLocale, useT, useTp } from "@/lib/locale";
import { DeployOpeningDialog } from "@/app/campaigns/[campaignId]/DeployOpeningDialog";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { SharedRecordNotices, useSharedRecord } from "@/app/workshop/coauthors/SharedRecord";

// Prepared encounters: the roster a DM writes down before the session and
// deploys in one action.
//
// The difficulty line under each one is not stored. It is recomputed on
// every read from the party as it stands today, because the party levels up
// between the prep and the table and a saved verdict would quietly go stale.
//
// Two layouts over one set of requests. "list" is the DM console's: the
// prepared fights as compact entries with the create form underneath. "rows"
// is the workshop's: the what-if workbench folded into a card at the top,
// one full-width row per fight with a CR budget bar, and the editor in a
// sheet. The bar's thresholds come from the target party the caller passes,
// through the same thresholdsForParty the workbench route and the target
// party bar read, so the three never disagree about what "deadly" is.

// At a table the AI narrates (where the lead cues fights), the storyteller
// cuts a fight beyond the party down to fit, or holds it when even its
// strongest creature is too much (src/lib/dm/prepared-fit.ts); a DM's own
// Deploy is refused as written, for the DM to change.
function refusedLine(t: (key: string, vars?: Record<string, string | number>) => string, readout: TemplateReadout, cue: boolean): string {
  if (!readout.tooDeadly) {
    return "";
  }
  if (cue && readout.held) {
    return t(". Beyond the party even cut down: the storyteller holds it until they are stronger.");
  }
  if (cue && readout.scaledWithout) {
    return t(". The storyteller cuts it to fit: it runs without {name}.", { name: readout.scaledWithout });
  }
  return t(". The engine will refuse this as written.");
}

// The verdict the server prints is its own words ("easy for this party",
// read by the model too); the band word renders in the reader's language,
// while English keeps the server's line exactly as it was.
// A prepared fight as the editor's draft.
function draftOfTemplate(template: PreparedEncounter): EncounterDraft {
  return {
    name: template.name,
    enemies: formatRoster(template.enemies),
    battlefield: template.battlefield,
    scene: template.map.scene ?? "",
    notes: template.notes,
    mapId: template.map.mapId ?? "",
    extras: template.extras,
  };
}

const VERDICT_KEYS: Record<string, string> = {
  trivial: "trivial",
  easy: "easy",
  medium: "medium",
  hard: "hard",
  deadly: "deadly",
  beyond_deadly: "beyond deadly",
};

function DifficultyLine({ readout, cue }: { readout: TemplateReadout; cue: boolean }) {
  const t = useT();
  const tp = useTp();
  const locale = useLocale();
  if (readout.unknownMonster) {
    return (
      <p className="text-[11px] text-red-400">
        {t("Nothing in this world is called \"{name}\".", { name: readout.unknownMonster })}
      </p>
    );
  }
  const band = readout.verdict.replace(/ for this party$/, "");
  const verdict = locale === "fr" ? t(VERDICT_KEYS[band] ?? "medium") : readout.verdict;
  return (
    <p
      className={cn(
        "text-[11px]",
        !readout.tooDeadly ? "text-stone-400" : cue && readout.scaledWithout && !readout.held ? "text-amber-400" : "text-red-400",
      )}
    >
      {tp("{count} creature, {verdict} ({xp} XP against a {ceiling} ceiling)", "{count} creatures, {verdict} ({xp} XP against a {ceiling} ceiling)", {
        count: readout.count,
        verdict,
        xp: readout.adjustedXp,
        ceiling: readout.ceiling,
      })}
      {refusedLine(t, readout, cue)}
    </p>
  );
}

export function DmEncounterPrepPanel({
  campaignId,
  layout = "list",
  targetParty,
  cue = false,
  openOnArrival,
  only = false,
  onClose,
  testFight,
  sheets,
}: {
  campaignId: string;
  // The fight to open on arrival, by id: a World entry's "Add to a fight"
  // (src/app/workshop/world/BoundRecords.tsx), a place's "Open encounter"
  // (PlaceBattleMaps.tsx).
  openOnArrival?: string | null;
  // That one fight's form and nothing else, in a sheet that calls onClose
  // when it shuts: the table's World tab, which has no list of its own.
  only?: boolean;
  onClose?: () => void;
  layout?: "list" | "rows";
  // The lead's desk at an AI-narrated table (#154): Deploy becomes a cue the
  // storyteller runs when the scene reaches the fight, and can be taken back.
  cue?: boolean;
  // Read only in rows mode: the party the CR budget bar is drawn against. A
  // workshop declares one; a real campaign has no need of it because the
  // console never shows the bar.
  targetParty?: TargetParty;
  // The workshop's Encounters, which has no table to deploy to: each fight's
  // button tests it on a table of its own instead (issue 553,
  // src/lib/workshop/test-fight.ts).
  testFight?: { workshopId: string };
  // The table's characters, for the Deploy dialog's "Not at this fight".
  sheets?: CharacterSheet[];
}) {
  const t = useT();
  const [testing, setTesting] = useState<PreparedEncounter | null>(null);
  const test = useTestFight(testFight?.workshopId ?? null);
  const [templates, setTemplates] = useState<PreparedEncounter[]>([]);
  const [draft, setDraft] = useState<EncounterDraft>(EMPTY_ENCOUNTER_DRAFT);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [maps, setMaps] = useState<MapOption[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  // In a shared workshop: a turn on the fight open, and a save over another
  // author's newer one refused to compare (SharedRecord.tsx). Nothing at a
  // play table.
  const shared = useSharedRecord("fight", editingId, Boolean(editingId) && editorOpen);
  const locked = Boolean(editingId) && shared.locked;
  const rows = layout === "rows";
  // A GM's Deploy asks how the fight opens first (DeployOpeningDialog.tsx);
  // the lead's cue and an older host deploy at once.
  const capabilities = useCapabilities();
  const asksOpening = !cue && !testFight && capabilities !== null && hostOffers(capabilities, "deployOpening");
  const [fitting, setFitting] = useState<PreparedEncounter | null>(null);
  const [opening, setOpening] = useState<PreparedEncounter | null>(null);

  // The state lands in a .then callback rather than after an await, so the
  // refetch reads as "subscribe to an external system" to React and to the
  // effect linter, which is what it is.
  // A refused or failed list is settled, not dropped (issue 140), so the
  // list says "nothing prepared" only once the server has said so.
  // The list it read, or null when it could not, so a create whose answer
  // was lost can look for its fight.
  const { loaded, loadError, settle } = useLoadStatus();
  const load = useCallback(
    () =>
      readLoad<{ templates: PreparedEncounter[] }>(t, fetch(`/api/campaigns/${campaignId}/dm/encounter-templates`), t("The prepared fights")).then(
        (outcome) => {
          if (outcome.payload) {
            setTemplates(outcome.payload.templates);
          }
          settle(outcome);
          return outcome.payload?.templates ?? null;
        },
      ),
    [ campaignId, settle, t ],  );

  // The map drawer, for the "On which map" link. Same load-once shape as the
  // templates themselves.
  const loadMaps = useCallback(
    () =>
      fetch(`/api/campaigns/${campaignId}/dm/maps`)
        .then((response) => (response.ok ? response.json() : null))
        .then((payload: { maps: MapOption[] } | null) => {
          if (payload) {
            setMaps(payload.maps);
          }
        })
        .catch(() => {
          // transient; the picker just offers the generator until the next load
        }),
    [campaignId],
  );

  // The server costs every roster against the party it knows about, so when
  // the workshop's target party changes the readouts are stale until refetched.
  const partyKey = targetParty ? `${targetParty.size}:${targetParty.level}` : "";
  useEffect(() => {
    void load();
    void loadMaps();
  }, [load, loadMaps, partyKey]);

  // The tour's "open the editor" step, answered only where the editor is a
  // sheet; in the console the form is always on screen.
  useTourPrepare((name) => {
    if (name !== "open-encounter-editor") return;
    if (rows && !editorOpen) openEditor(null);
    return true;
  });

  useOpenOnArrival(openOnArrival, loaded ? templates : null, openEditor);

  function openEditor(template: PreparedEncounter | null) {
    setError("");
    setNote("");
    setEditingId(template?.id ?? null);
    setDraft(template ? draftOfTemplate(template) : EMPTY_ENCOUNTER_DRAFT);
    setEditorOpen(true);
  }

  // One request for both a new fight and an edit to an old one: the create
  // and update routes take the same body, so the only difference is where it
  // goes. The list layout never sets editingId and so always creates.
  function showEditor(open: boolean) {
    setEditorOpen(open);
    if (!open && only) onClose?.();
  }

  // Every write goes through readWrite (WA-05), so one that dies on the
  // connection is said here and leaves the roster in the form. A create
  // whose answer was lost never clears the form and never invites a blind
  // second press: the list is read again first, and the fight found there
  // counts as prepared.
  function lostCreate(found: LostCreate, what: { made: string; missing: string; unknown: string }) {
    if (found === "made") {
      setNote(what.made);
      return true;
    }
    setError(found === "missing" ? what.missing : what.unknown);
    return false;
  }

  // `over`: the other author's save that "Keep mine" knowingly replaces.
  async function save(over?: string) {
    if (locked) return;
    setBusy(true);
    setError("");
    setNote("");
    try {
      const base = `/api/campaigns/${campaignId}/dm/encounter-templates`;
      const request = fetch(editingId ? `${base}/${editingId}` : base, {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: draft.name,
          enemies: draft.enemies,
          battlefield: draft.battlefield,
          notes: draft.notes,
          map: { mapId: draft.mapId || null, scene: draft.scene || null },
          extras: draft.extras,
          ...(editingId ? shared.baseFields(over) : {}),
        }),
      });
      if (await shared.clashed(await request.catch(() => null))) return;
      const sent = await readWrite(t, request, t("That could not be saved."));
      if (sent.error !== null) {
        if (sent.unanswered && !editingId) {
          const name = draft.name.trim();
          const found = await findLostCreate(loaded ? templates : null, load, (template) => template.name === name);
          const prepared = lostCreate(found, {
            made: t("Prepared. The server's answer was lost on the way, so the list was read again to make sure."),
            missing: t("The server did not answer and the fight is not in the list, so it was not prepared. Your roster is kept; press Prepare it again."),
            unknown: t("The server could not be reached, so it is not known yet whether the fight was prepared. Your roster is kept. Check the list before preparing it again."),
          });
          if (prepared) {
            setDraft(EMPTY_ENCOUNTER_DRAFT);
            setEditingId(null);
            showEditor(false);
          }
          return;
        }
        setError(sent.unanswered ? `${sent.error}${t(" Your changes are kept here; the list was read again.")}` : sent.error);
        // An edit with no answer may have landed all the same.
        if (sent.unanswered) await load();
        return;
      }
      setDraft(EMPTY_ENCOUNTER_DRAFT);
      setEditingId(null);
      showEditor(false);
      await load();
      // A roster edit that let go of a saved set-up's creatures says which.
      const setupNote = (sent.payload as { setupNote?: unknown } | null)?.setupNote;
      if (typeof setupNote === "string") {
        setNote(setupNote);
      }
    } finally {
      setBusy(false);
    }
  }

  // A second copy of the fight, for the version-two-of-this-ambush workflow:
  // same create route, name suffixed, linked map carried along.
  async function duplicate(template: PreparedEncounter) {
    setBusy(true);
    setError("");
    setNote("");
    try {
      const name = `${template.name} (copy)`.slice(0, TEMPLATE_NAME_MAX);
      const sent = await readWrite(t,
        fetch(`/api/campaigns/${campaignId}/dm/encounter-templates`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            enemies: formatRoster(template.enemies),
            battlefield: template.battlefield,
            notes: template.notes,
            map: template.map,
            extras: template.extras,
          }),
        }),
        t("That could not be copied."),
      );
      if (sent.error !== null) {
        if (sent.unanswered) {
          const copy = name.trim();
          const found = await findLostCreate(loaded ? templates : null, load, (row) => row.name === copy);
          lostCreate(found, {
            made: t("Copied. The server's answer was lost on the way, so the list was read again to make sure."),
            missing: t("The server did not answer and the copy is not in the list, so it was not made. Duplicate it again.", { context: "dm.prep.copyMissingLost" }),
            unknown: t("The server could not be reached, so it is not known yet whether the copy was made. Check the list before duplicating it again.", { context: "dm.prep.copyUnknownLost" }),
          });
          return;
        }
        setError(sent.error);
        return;
      }
      await load();
    } finally {
      setBusy(false);
    }
  }

  // Asks first, and a refusal is shown rather than swallowed.
  async function remove(template: PreparedEncounter) {
    const id = template.id;
    if (!(await appConfirm(t("Delete the prepared fight \"{name}\"?", { name: template.name }), { actionLabel: t("Delete") }))) {
      return;
    }
    setError("");
    setNote("");
    const sent = await readWrite(t, fetch(`/api/campaigns/${campaignId}/dm/encounter-templates/${id}`, { method: "DELETE" }), t("That could not be deleted."));
    if (sent.error !== null) {
      setError(sent.error);
      // No answer: it may be gone all the same, and the list says which.
      if (sent.unanswered) await load();
      return;
    }
    if (editingId === id) {
      setEditingId(null);
      setEditorOpen(false);
    }
    await load();
  }

  // Forgets the moment a test saved (issue 685): the fight opens as its
  // roster and plan make it again, at a test and at a table.
  async function removeSetup(template: PreparedEncounter) {
    if (
      !(await appConfirm(t("Remove the saved set-up of \"{name}\"? Its tests and tables open as the roster and plan make it again. The map it kept stays.", { name: template.name }), {
        actionLabel: t("Remove the set-up"),
      }))
    ) {
      return;
    }
    setError("");
    setNote("");
    const sent = await readWrite(
      t,
      fetch(`/api/campaigns/${campaignId}/dm/encounter-templates/${template.id}/setup`, { method: "DELETE" }),
      t("The set-up could not be removed."),
    );
    if (sent.error !== null) {
      setError(sent.error);
      if (sent.unanswered) await load();
      return;
    }
    await load();
  }

  // A GM's Deploy opens the dialog; its answer deploys with the opening.
  function pressDeploy(template: PreparedEncounter) {
    if (asksOpening) {
      setOpening(template);
      return;
    }
    void deploy(template.id, !template.cued);
  }

  const deployDialog = opening ? (
    <DeployOpeningDialog
      key={opening.id}
      open
      name={opening.name}
      sheets={sheets ?? []}
      busy={busy}
      onCancel={() => setOpening(null)}
      onDeploy={(options) => {
        const id = opening.id;
        setOpening(null);
        void deploy(id, true, options);
      }}
    />
  ) : null;

  async function deploy(id: string, cueIt = true, options: Record<string, unknown> = {}) {
    setBusy(true);
    setError("");
    setNote("");
    try {
      const sent = await readWrite<{ mapError?: string | null; cued?: boolean }>(t,
        fetch(`/api/campaigns/${campaignId}/dm/encounter-templates/${id}/deploy`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(cue ? { cue: cueIt } : options),
        }),
        t("That could not be deployed."),
      );
      if (sent.error !== null) {
        // A deploy with no answer may have put the fight on the table; a
        // second press would put it there twice.
        setError(sent.unanswered ? `${sent.error}${t(" The fight may already be on the table; look before deploying it again.")}` : sent.error);
        if (sent.unanswered) await load();
        return;
      }
      const payload = sent.payload;
      if (payload.cued !== undefined) {
        setNote(payload.cued ? t("Cued. The storyteller runs it, map and plan included, as soon as the scene allows. The players are not told.") : t("Cue taken back."));
        await load();
        return;
      }
      setNote(payload.mapError ? t("The fight is on the table. Its saved map could not be used: {error}", { error: payload.mapError }) : t("The fight is on the table. Ask the party for initiative."));
    } finally {
      setBusy(false);
    }
  }

  // In the sheet the sentence sits under a long form; a new one is scrolled
  // to, so it is seen as well as announced.
  const sheetFeedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) sheetFeedback.current?.scrollIntoView({ block: "nearest" });
  }, [error]);

  const feedback = (
    <>
      {error ? <PanelError className="text-[11px]">{error}</PanelError> : null}
      {note ? <p className="live-in text-[11px] text-emerald-400">{note}</p> : null}
    </>
  );

  // Whose turn it is on the fight open, and a refused save laid beside the form.
  const turns = editingId ? (
    <SharedRecordNotices
      shared={shared}
      mine={draft}
      project={(theirs) => draftOfTemplate(theirs as PreparedEncounter)}
      busy={busy}
      onKeepTheirs={(theirs) => setDraft(draftOfTemplate(theirs as PreparedEncounter))}
      onKeepMine={(base) => void save(base)}
    />
  ) : null;

  if (only) {
    const editing = templates.find((template) => template.id === editingId) ?? null;
    return (
      <Sheet open={editorOpen} onOpenChange={showEditor} title={editing ? editing.name : t("Encounter")} className="lg:w-[min(92vw,40rem)]">
        {turns}
        <fieldset disabled={locked} className="contents">
          <EncounterForm campaignId={campaignId} value={draft} onChange={setDraft} maps={maps} busy={busy} submitLabel={t("Save", { context: "dm.prep.save" })} onSubmit={() => void save()} variant="sheet" recordId={editingId ?? undefined} />
        </fieldset>
        <div ref={sheetFeedback} className="mt-2">{feedback}</div>
      </Sheet>
    );
  }

  if (rows) {
    const thresholds = targetParty ? thresholdsForParty(targetPartyLevels(targetParty)) : null;
    const editing = templates.find((template) => template.id === editingId) ?? null;
    return (
      <div className="space-y-3">
        <DmWorkbenchPanel campaignId={campaignId} collapsible />
        {testFight ? <OpenTestFightCard workshopId={testFight.workshopId} info={test.info} onEnded={test.reload} /> : null}
        <Listed loaded={loaded} error={loadError} onRetry={() => void load()} loading={t("Opening the fights...")}>
          <EncounterRows
            encounters={templates}
            maps={maps}
            thresholds={thresholds}
            busy={busy}
            onOpen={openEditor}
            onDeploy={(template) => {
              if (!testFight) {
                pressDeploy(template);
                return;
              }
              // What the sheet offers is read again as it opens: a model set
              // up, or a test ended, since this tool was opened.
              test.reload();
              setTesting(template);
            }}
            deployLabel={testFight ? t("Test fight") : undefined}
            workshopId={testFight?.workshopId ?? null}
            onDuplicate={(template) => void duplicate(template)}
            onDelete={(template) => void remove(template)}
            onRemoveSetup={(template) => void removeSetup(template)}
            onFit={hostOffers(capabilities, "fitEncounter") ? setFitting : undefined}
          />
        </Listed>
        {feedback}
        {deployDialog}
        <FitFightSheet
          campaignId={campaignId}
          encounter={fitting}
          party={targetParty ?? { size: 4, level: 3 }}
          onClose={() => setFitting(null)}
          onKept={(name) => {
            setFitting(null);
            setNote(t("{name} is kept beside the first.", { name }));
            void load();
          }}
        />
        {testFight ? (
          <TestFightSheet workshopId={testFight.workshopId} encounter={testing} info={test.info} onClose={() => setTesting(null)} />
        ) : null}
        <Sheet
          open={editorOpen}
          onOpenChange={showEditor}
          title={editing ? editing.name : t("New encounter")}
          className="lg:w-[min(92vw,40rem)]"
        >
          {turns}
          <fieldset disabled={locked} className="contents">
          <EncounterForm
            campaignId={campaignId}
            value={draft}
            onChange={setDraft}
            maps={maps}
            busy={busy}
            submitLabel={editing ? t("Save", { context: "dm.prep.save" }) : t("Prepare it")}
            onSubmit={() => void save()}
            variant="sheet"
            fresh={!editing}
            recordId={editing?.id}
          />
          </fieldset>
          <div ref={sheetFeedback} className="mt-2">{feedback}</div>
        </Sheet>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <section>
        <SectionHead
          title={t("Prepared encounters")}
          glyph="system-encounters"
          aside={templates.length ? <span key={templates.length} className="count-pop">{templates.length}</span> : undefined}
        />
        <Listed loaded={loaded} error={loadError} onRetry={() => void load()} loading={t("Opening the fights...")}>
        {templates.length ? (
          <ul className="stagger space-y-1.5">
            {templates.map((template) => {
              // Deploy stays the row's one visible button; the two that were
              // icons keep the names they announced, in the row's menu.
              const deployLabel = cue ? (template.cued ? t("Take back the cue") : t("Cue the storyteller")) : t("Deploy");
              const items: ContextMenuItem[] = [
                {
                  id: "deploy",
                  label: deployLabel,
                  glyph: "tab-battle",
                  disabled: busy,
                  onSelect: () => pressDeploy(template),
                },
                { id: "duplicate", label: t("Duplicate {name}", { name: template.name }), glyph: "ui-duplicate", disabled: busy, onSelect: () => void duplicate(template) },
                { id: "delete", label: t("Delete {name}", { name: template.name }), glyph: "ui-delete", tone: "danger", separated: true, onSelect: () => void remove(template) },
              ];
              return (
                <ContextMenu key={template.id} as="li" items={items} label={template.name} className={panelRow}>
                  <div className="flex items-start gap-2">
                    <GameIcon icon={{ kind: "glyph", key: "system-encounters" }} size="size-7" className="mt-0.5 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-stone-100">
                        {template.name}
                        {cue && template.cued ? (
                          <span className="live-in ml-1.5 rounded-sm border border-amber-500/40 px-1 text-[10px] text-amber-300">
                            {t("cued")}
                          </span>
                        ) : null}
                      </p>
                      <p className="truncate text-xs text-stone-400">
                        {rosterSummary(template.enemies, template.readout.names)}
                        {template.battlefield ? t(" on {name}", { name: template.battlefield }) : ""}
                      </p>
                      <DifficultyLine readout={template.readout} cue={cue} />
                      <ArrivalWarnings readout={template.readout} />
                      <EncounterWarningList warnings={template.readout.warnings} compact />
                      {template.notes ? (
                        <p className="reveal mt-0.5 whitespace-pre-wrap text-[11px] text-stone-500">
                          {template.notes}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        disabled={busy}
                        aria-busy={busy}
                        onClick={() => pressDeploy(template)}
                        className={cn(cue && template.cued ? ui.btnSecondary : ui.btnPrimary, "h-9 px-3 text-[11px]")}
                      >
                        {cue ? (template.cued ? t("Take back") : t("Cue")) : t("Deploy")}
                      </button>
                      <RowMenu items={items} label={template.name} />
                    </div>
                  </div>
                </ContextMenu>
              );
            })}
          </ul>
        ) : (
          <EmptyState
            size="sm"
            art="map"
            title={t("Nothing prepared. Write a roster below and it is one button at the table.")}
            hint={t("Pick monsters from the Bestiary or the rulebook and a map to fight on; the difficulty is measured against the party.")}
          />
        )}
        </Listed>
      </section>

      {/* A new form, and a new pick to undo, after each one prepared. */}
      <EncounterForm
        key={templates.length}
        fresh
        campaignId={campaignId}
        value={draft}
        onChange={setDraft}
        maps={maps}
        busy={busy}
        submitLabel={t("Prepare it")}
        onSubmit={() => void save()}
      />

      {feedback}
      {deployDialog}
    </div>
  );
}
