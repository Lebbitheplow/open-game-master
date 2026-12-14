"use client";

import { AlertTriangle, Hammer, Info, Loader2 } from "lucide-react";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { FieldLabel } from "@/app/workshop/kit";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ui } from "@/lib/ui";
import { useT, useTp } from "@/lib/locale";
import { translate, type MessageVars } from "@/lib/messages-logic";
import {
  IMPORT_KINDS,
  WORLD_RECORD_KINDS,
  IMPORT_KIND_LABELS,
  SINGULAR_KINDS,
  STORY_NEEDS,
  standingUnsaid,
  type ImportKind,
  type ImportPlan,
} from "@/lib/workshop/import";
import type { ImportSourceSummary } from "@/app/workshop/types";
import { pluralOf } from "@/lib/messages-logic";

// Choosing what crosses over into a table.
//
// The source is a workshop or another campaign. Both are campaigns rows
// holding the same content tables, so both are the same copy, and the server
// decides which ones this person may copy out of
// (src/lib/db/import-sources.ts).
//
// Used in two places with one difference. In the lobby (and the table's
// Setup tab, once play has begun) a campaign already
// exists, so the picker asks the server what the import WOULD do and shows
// the collisions and overwrites. At campaign creation there is no campaign
// yet, so there is nothing to collide with: a fresh table is empty, and the
// counts from the source are the whole truth.

export type ImportSelection = {
  sourceId: string;
  select: ImportKind[];
  houseRules: "replace" | "append";
  // What an earlier import from the same source brought: kept as this
  // campaign has it, or copied again under a number.
  again?: "skip" | "copy";
  // A board meeting the arc the table is playing: left alone, or added as
  // the next act (#157).
  arc?: "leave" | "append";
  // The chosen workshop has pregens ticked Offer to players, so choosing it
  // is worth sending with nothing ticked: the table then starts from it and
  // offers them (src/lib/db/campaign-workshops.ts). Not a control: set when
  // the source is chosen, from what it holds.
  offersParty?: boolean;
};

// Whether a selection brings anything to the table: kinds ticked, or a
// workshop whose offered pregens come with choosing it.
export function bringsSomething(selection: Pick<ImportSelection, "sourceId" | "select" | "offersParty">): boolean {
  return Boolean(selection.sourceId && (selection.select.length || selection.offersParty));
}

// With WorldForge ticked, a record kind it needs that is not ticked is one
// the DM leaves out on purpose (audit finding WF-07): said to the server so
// the plan names what goes, rather than bringing it anyway.
export function exclusionsOf(selection: Pick<ImportSelection, "select">): ImportKind[] {
  return selection.select.includes("world") ? WORLD_RECORD_KINDS.filter((kind) => !selection.select.includes(kind)) : [];
}

export const EMPTY_SELECTION: ImportSelection = {
  sourceId: "",
  select: [],
  houseRules: "replace",
  again: "skip",
  arc: "leave",
  offersParty: false,
};

export function ContentImportPicker({
  campaignId,
  selection,
  onChange,
  onImported,
  storyboardNote,
  onChosen,
}: {
  // Omitted at campaign creation, where the target does not exist yet.
  campaignId?: string;
  selection: ImportSelection;
  onChange: (selection: ImportSelection) => void;
  // Only meaningful with a campaignId: importing happens immediately.
  onImported?: (copied: number) => void;
  // Drawn under the choices when the board being brought in will write the
  // table's story arc (the AI Story Setup warning, issue 249).
  storyboardNote?: (arcComing: boolean) => ReactNode;
  // Told which source is chosen and whether its board will write the arc,
  // so a summary elsewhere (the creator's review) can name it and repeat the
  // warning.
  onChosen?: (chosen: { title: string; arcComing: boolean } | null) => void;
}) {
  const t = useT();
  const tp = useTp();
  const [sources, setSources] = useState<ImportSourceSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  // The preview could not be had: the button waits for one rather than
  // importing blind past collisions and overwrites it would have named.
  const [planFailed, setPlanFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  // The list of sources could not be read, which is not "nothing to copy".
  const [sourcesFailed, setSourcesFailed] = useState(false);
  // What earlier imports kept as this campaign has it and the author has
  // not settled yet (src/lib/worldforge/import-kept.ts), read from the
  // entries themselves, so it is said again after a reload. The entry's
  // page in the World tab is where the author chooses.
  const [standing, setStanding] = useState<string[]>([]);
  const readStanding = useCallback(() => {
    if (!campaignId) return Promise.resolve();
    return fetch(`/api/campaigns/${campaignId}/import?kept=1`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => setStanding(Array.isArray(data?.kept) ? data.kept : []))
      .catch(() => {
        // transient; the next import reads it again
      });
  }, [campaignId]);
  useEffect(() => {
    void readStanding();
  }, [readStanding]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/import-sources")
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((data) => {
        if (!cancelled && data) {
          setSources(data.sources ?? []);
        }
      })
      .catch(() => {
        if (!cancelled) setSourcesFailed(true);
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // A campaign cannot import from itself, and offering it would be the one
  // option guaranteed to fail.
  const offered = sources.filter((source) => source.id !== campaignId);
  const workshops = offered.filter((source) => source.kind === "workshop");
  const campaigns = offered.filter((source) => source.kind !== "workshop");
  const chosen = offered.find((source) => source.id === selection.sourceId) ?? null;

  // The available kinds are the ones this source actually holds. Offering a
  // tickbox for something that would copy nothing is a lie the DM only
  // discovers after pressing the button.
  const available = chosen
    ? IMPORT_KINDS.filter((kind) => (chosen.contents?.[kind] ?? 0) > 0)
    : [];
  // The board writes the table's arc: it compiles into one, it is ticked,
  // and the table has none it would be left out of (the plan says so once a
  // campaign exists to plan against).
  const arcComing =
    Boolean(chosen?.boardArc) && selection.select.includes("storyboard") && !plan?.board?.targetHasArc;
  // The chosen workshop's pregens a table that starts from it offers.
  const offeredPregens = chosen?.kind === "workshop" ? (chosen.offeredPregens ?? []) : [];
  const bringable = bringsSomething(selection);

  const chosenTitle = chosen?.title ?? null;
  useEffect(() => {
    onChosen?.(chosenTitle === null ? null : { title: chosenTitle, arcComing });
  }, [onChosen, chosenTitle, arcComing]);

  // The state lands in a .then callback rather than after an await, so the
  // refetch reads as "subscribe to an external system" to React and to the
  // effect linter, which is what it is. Same shape as DmMapStudioPanel.
  const refreshPlan = useCallback(() => {
    if (!campaignId || !selection.sourceId || !selection.select.length) {
      return Promise.resolve().then(() => {
        setPlan(null);
        setPlanFailed(false);
      });
    }
    const params = new URLSearchParams({
      sourceId: selection.sourceId,
      again: selection.again ?? "skip",
      arc: selection.arc ?? "leave",
    });
    for (const kind of selection.select) {
      params.append("select", kind);
    }
    for (const kind of exclusionsOf({ select: selection.select })) {
      params.append("exclude", kind);
    }
    return fetch(`/api/campaigns/${campaignId}/import?${params}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        setPlan(data?.plan ?? null);
        setPlanFailed(!data?.plan);
      })
      .catch(() => {
        // The next change, or the retry under the choices, asks again.
        setPlan(null);
        setPlanFailed(true);
      });
  }, [campaignId, selection.sourceId, selection.select, selection.again, selection.arc]);

  useEffect(() => {
    void refreshPlan();
  }, [refreshPlan]);

  function choose(source: ImportSourceSummary | null) {
    if (!source) {
      onChange(EMPTY_SELECTION);
      return;
    }
    // Everything the source has, ticked. Bringing all of it is the common
    // case, and unticking is easier than hunting for what exists. Continuing
    // its story is the one thing never ticked for you: last year's prep is
    // often wanted without last year's party (src/lib/db/sequel.ts).
    onChange({
      ...selection,
      sourceId: source.id,
      select: IMPORT_KINDS.filter((kind) => kind !== "story" && (source.contents?.[kind] ?? 0) > 0),
      offersParty: source.kind === "workshop" && Boolean(source.offeredPregens?.length),
    });
  }

  // Ticking WorldForge ticks what it describes too (WF-07): its links,
  // secrets and pins point at those records. Unticking one afterwards is a
  // deliberate exclusion, and the plan says what it loses.
  function toggle(kind: ImportKind) {
    const on = !selection.select.includes(kind);
    // Continuing the story brings the cast, places and region maps it
    // stands on, the same way.
    const needs: readonly ImportKind[] = kind === "world" ? WORLD_RECORD_KINDS : kind === "story" ? STORY_NEEDS : [];
    const brought = on ? needs.filter((other) => available.includes(other)) : [];
    const select = on ? [...new Set([...selection.select, kind, ...brought])] : selection.select.filter((entry) => entry !== kind);
    onChange({ ...selection, select: IMPORT_KINDS.filter((entry) => select.includes(entry)) });
  }

  async function importNow() {
    if (!campaignId || !bringable) {
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      const outcome = await postContentImport(campaignId, selection, t);
      if (!outcome.ok) {
        setNote({ tone: "error", text: outcome.error });
        return;
      }
      setNote({ tone: "ok", text: outcome.note });
      // Clearing the ticks re-runs the plan effect, which clears the plan.
      // Refetching here as well raced it with the old ticks and left the
      // last import's warnings and notes on screen. The table now starts
      // from the workshop, so its pregens need no second send either.
      onChange({ ...selection, select: [], offersParty: false });
      void readStanding();
      onImported?.(outcome.copied);
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <Loader2 className="size-4 animate-spin text-stone-500" />;
  }

  if (sourcesFailed) {
    return (
      <p role="alert" className="flex items-start gap-1.5 text-xs text-amber-300/90">
        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
        <span>{t("Could not load what you can copy from. Check the connection and open this again; nothing has been brought in.")}</span>
      </p>
    );
  }

  if (!offered.length) {
    return (
      <p className="text-xs text-stone-500">{t("You have nothing to copy from yet. Build maps, lore and encounters in the Workshop, or run a campaign, and you can bring any of it straight in here.")}</p>
    );
  }

  // Said beside an import's note too, less what the note already says.
  const unsaid = standingUnsaid(standing, note?.text);
  const unsaidLine = unsaid.length ? (
    <p className="flex items-start gap-1.5 text-xs text-amber-300/90" data-testid="import-kept-standing">
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
      <span>
        {t("Kept from an earlier import, until you choose on the entry in the World tab: {list}", { list: unsaid.join(" ") })}
      </span>
    </p>
  ) : null;

  // What choosing a workshop with offered pregens brings, prep or none.
  const party = offeredPregens.length ? (
    <p className="flex items-start gap-1.5 text-xs text-stone-400" data-testid="import-party">
      <Info className="mt-0.5 size-3.5 shrink-0 text-sky-300/70" />
      <span>{tp("Party: {count} pregen offered to players who join tables you run ({names}). One player each; tick or untick them in the workshop's Party panel.", "Party: {count} pregens offered to players who join tables you run ({names}). One player each; tick or untick them in the workshop's Party panel.", { count: offeredPregens.length, names: offeredPregens.join(", ") })}</span>
    </p>
  ) : null;

  // The button, or at creation what will happen. A plan with nothing left
  // to copy still sends a workshop whose pregens come with it.
  const action = campaignId ? (
    <div className="reveal flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={importNow}
        disabled={busy || !bringable || (Boolean(plan?.empty) && !selection.offersParty) || planFailed}
        className={ui.btnSmall}
      >
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Hammer className="size-3.5" />}
        {t("Bring it in")}
      </button>
      {note ? (
        <span
          role={note.tone === "error" ? "alert" : "status"}
          className={note.tone === "error" ? "motion-shake text-xs text-red-400" : "live-in text-xs text-emerald-400"}
        >
          {note.text}
        </span>
      ) : null}
    </div>
  ) : (
    <p className="text-xs text-stone-500">{t("This lands in the campaign right after it is created. Nothing is removed from where it came from.")}</p>
  );

  return (
    <div className="space-y-3">
      {unsaidLine}
      <div className="block">
        <FieldLabel className="mb-1 block">{t("Start from")}</FieldLabel>
        <Select
          label={t("Start from")}
          value={selection.sourceId}
          onChange={(id) => choose(offered.find((source) => source.id === id) ?? null)}
          options={[
            { value: "", label: t("None", { context: "creator.import.none" }) },
            ...workshops.map((source) => ({
              value: source.id,
              label: source.title,
              group: t("Workshops"),
              icon: { kind: "glyph" as const, key: "system-storyboard" },
            })),
            ...campaigns.map((source) => ({
              value: source.id,
              label: source.title,
              group: t("Campaigns"),
              icon: { kind: "glyph" as const, key: "tab-campaigns" },
            })),
          ]}
        />
      </div>

      {chosen ? (
        available.length ? (
          <>
            <div className="stagger space-y-1">
              {available.map((kind) => (
                <div key={kind} className="flex min-h-9 items-center gap-2 text-sm text-stone-300">
                  <Switch on={selection.select.includes(kind)} onChange={() => toggle(kind)} label={IMPORT_KIND_LABELS[kind]} />
                  <span>{IMPORT_KIND_LABELS[kind]}</span>
                  {SINGULAR_KINDS.has(kind) ? null : (
                    <span className="text-xs text-stone-500">({chosen.contents[kind]})</span>
                  )}
                  {selection.select.includes("world") && (WORLD_RECORD_KINDS as readonly string[]).includes(kind) ? (
                    <span className="text-xs text-stone-500" data-testid={`import-world-needs-${kind}`}>
                      {selection.select.includes(kind) ? t("WorldForge needs these") : t("Left out on purpose")}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>

            {party}

            {selection.select.includes("houseRules") ? (
              <div className="block">
                <FieldLabel className="mb-1 block">{t("Existing house rules")}</FieldLabel>
                <Select<"replace" | "append">
                  label={t("Existing house rules")}
                  value={selection.houseRules}
                  onChange={(houseRules) => onChange({ ...selection, houseRules })}
                  options={[
                    { value: "replace", label: t("Replace them") },
                    { value: "append", label: t("Keep them and add these") },
                  ]}
                />
              </div>
            ) : null}

            {selection.select.includes("storyboard") && plan?.board?.targetHasArc ? (
              <div className="reveal block">
                <FieldLabel className="mb-1 block">{t("The board's beats")}</FieldLabel>
                <Select<"leave" | "append">
                  label={t("The board's beats")}
                  value={selection.arc ?? "leave"}
                  onChange={(arc) => onChange({ ...selection, arc })}
                  options={[
                    {
                      value: "leave",
                      label: t("Leave this campaign's arc alone"),
                      hint: t("Places, quests, fights and notes still land."),
                    },
                    {
                      value: "append",
                      label: t("Add them as act {act}", { act: plan.board.act }),
                      hint: t("After the beats already played. Nothing played is changed."),
                    },
                  ]}
                />
              </div>
            ) : null}

            {storyboardNote?.(arcComing)}

            {plan?.kept || selection.again === "copy" ? (
              <div className="reveal block">
                <FieldLabel className="mb-1 block">{t("Already brought in before")}</FieldLabel>
                <Select<"skip" | "copy">
                  label={t("Already brought in before")}
                  value={selection.again ?? "skip"}
                  onChange={(again) => onChange({ ...selection, again })}
                  options={[
                    { value: "skip", label: t("Keep them as this campaign has them") },
                    { value: "copy", label: t("Bring second copies, numbered") },
                  ]}
                />
              </div>
            ) : null}

            {plan?.warnings.length ? (
              <ul className="stagger space-y-1">
                {plan.warnings.map((warning, index) => (
                  <li
                    key={index}
                    className="flex items-start gap-1.5 text-xs text-amber-300/90"
                  >
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                    <span>{warning.message}</span>
                  </li>
                ))}
              </ul>
            ) : null}

            {plan?.notes?.length ? (
              <ul className="stagger space-y-1">
                {plan.notes.map((note, index) => (
                  <li key={index} className="flex items-start gap-1.5 text-xs text-stone-400">
                    <Info className="mt-0.5 size-3.5 shrink-0 text-sky-300/70" />
                    <span>{note.message}</span>
                  </li>
                ))}
              </ul>
            ) : null}

            {campaignId && planFailed ? (
              <p role="alert" className="flex flex-wrap items-center gap-1.5 text-xs text-amber-300/90">
                <AlertTriangle className="size-3.5 shrink-0" />
                <span>{t("Could not check what this would bring in or replace here.")}</span>
                <button type="button" onClick={() => void refreshPlan()} className={`${ui.btnSmall} min-h-10`}>
                  {t("Check again")}
                </button>
              </p>
            ) : null}

            {action}
          </>
        ) : party ? (
          // A workshop of pregens alone is still a place to start from: the
          // table that does offers them, with nothing to copy.
          <>
            {party}
            {action}
          </>
        ) : (
          <p className="text-xs text-stone-500">
            {chosen.kind === "workshop"
              ? // Homebrew and pregens are not campaign prep: a workshop holding
                // only those is not empty, and saying so sent people looking for
                // a copy step that does not exist (workshop import audit F06).
                // Its pregens come with choosing it once one is offered.
                t("That workshop has no campaign prep to copy: places, cast, maps, fights, lore, tables, shops, the storyboard, WorldForge or house rules. Its Homebrew needs no copy, since it already counts at every table you run. To offer its pregens to players here, tick Offer to players in its Party panel, then choose it again.")
              : t("That campaign has no prep to copy yet.")}
          </p>
        )
      ) : null}
    </div>
  );
}

export type ImportOutcome = { ok: true; copied: number; note: string } | { ok: false; error: string };

// The words the import's own note is built from; English when no t() is
// handed in (a caller without a locale to spare).
type ImportT = (key: string, vars?: MessageVars) => string;

// What an import brought, in one line for the person who asked for it.
function importNote(data: Record<string, unknown>, t: ImportT): string {
  const tp = pluralOf(t);
  const copied = Number(data.copied) || 0;
  const names = (value: unknown) => (Array.isArray(value) ? value.map(String) : []);
  const unresolved = names(data.unresolved);
  // The workshop's pregens its players can take here now; a choice that
  // brought only those is not "0 items".
  const offered = names(data.pregensOffered);
  const lines = [
    copied || !offered.length ? tp("Brought {count} item across.", "Brought {count} items across.", { count: copied }) : "",
    data.kept ? t("Kept {count} already here.", { count: Number(data.kept) }) : "",
    data.beatsAdded ? tp("{count} beat joined the arc.", "{count} beats joined the arc.", { count: Number(data.beatsAdded) }) : "",
    // Names this table's Cast or fights use that nothing here answers to (a
    // monster on another author's shelf), and links both worlds changed
    // (src/lib/db/content-import.ts).
    unresolved.length
      ? t("No monster here answers to {names}: add them to your bestiary, or point those NPCs and fights at another.", { names: unresolved.join(", ") })
      : "",
    names(data.worldConflicts).join(" "),
    // Roll-table rows whose table, NPC or lore entry stayed behind and that
    // now name this campaign's own of that name, or nothing.
    names(data.referenceNotes).join(" "),
    // Hand-built monsters and items this table's authors did not have,
    // copied in so what names them still works (WF-07, WF-17).
    names(data.monstersBrought).length ? t("Copied into this table's bestiary: {list}.", { list: names(data.monstersBrought).join(", ") }) : "",
    names(data.monstersReused).length ? t("Already in this table's bestiary: {list}.", { list: names(data.monstersReused).join(", ") }) : "",
    names(data.itemsBrought).length ? t("Copied into this table's Homebrew: {list}.", { list: names(data.itemsBrought).join(", ") }) : "",
    names(data.itemsReused).length ? t("Already in this table's Homebrew: {list}.", { list: names(data.itemsReused).join(", ") }) : "",
    offered.length ? t("Offered to players here: {list}.", { list: offered.join(", ") }) : "",
  ];
  return lines.filter(Boolean).join(" ");
}

// One import, answered: what it brought, or why it brought nothing. A
// refusal and a dropped connection are both failures the caller must show.
export async function postContentImport(campaignId: string, selection: ImportSelection, t?: ImportT): Promise<ImportOutcome> {
  const say: ImportT = t ?? ((key, vars) => translate("en", key, vars));
  try {
    const response = await fetch(`/api/campaigns/${campaignId}/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...selection, exclude: exclusionsOf(selection) }),
    });
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      return { ok: false, error: typeof data.error === "string" && data.error ? data.error : say("The import was refused.") };
    }
    return { ok: true, copied: Number(data.copied) || 0, note: importNote(data, say) };
  } catch {
    return { ok: false, error: say("Could not reach the server.") };
  }
}

// Posts the chosen import after a campaign row exists, the same pattern as
// submitWorldSetup in src/app/WorldSetupFields.tsx for the same reason: the
// campaign has to exist before anything can be written into it. Null when
// nothing was chosen; otherwise the outcome, which the creator shows, since
// a campaign that was made without the prep it was meant to start from is
// not a finished campaign. A workshop whose pregens come with it is a
// choice even with nothing ticked.
export async function submitContentImport(campaignId: string, selection: ImportSelection): Promise<ImportOutcome | null> {
  if (!bringsSomething(selection)) {
    return null;
  }
  return postContentImport(campaignId, selection);
}
