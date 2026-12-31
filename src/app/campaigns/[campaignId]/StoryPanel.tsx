"use client";

import { readLoad, useLoadStatus } from "@/lib/load-state";
import { EmptyState } from "@/components/EmptyState";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, Crosshair, Loader2, Pencil, Plus, RefreshCw, Rewind, Scissors, Share2, SkipForward, X } from "lucide-react";
import { Book } from "@/components/ui/Book";
import { ContextMenu, type ContextMenuItem } from "@/components/ui/ContextMenu";
import { GameIcon } from "@/components/ui/GameIcon";
import { SectionHead } from "@/components/ui/SectionHead";
import { KitButton, LoadFailed, PanelError, panelField, PanelLoading, RowMenu } from "./PanelKit";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useArcChanged } from "./arc-changed";
import { cn } from "@/lib/cn";
import { offerCorrectionReason } from "@/lib/correction-offer";
import { ui } from "@/lib/ui";
import type { Chapter } from "@/lib/db/chapters";
import { romanNumeral, type PublicAct, type StoryArc } from "@/lib/dm/arc-logic";
import { partNow, villainLine, type MainQuest, type Villain } from "@/lib/dm/main-quest-logic";
import { MAX_BEAT_TEXT, type BeatEdit } from "@/lib/dm/arc-edit-logic";
import type { PlanningFailure } from "@/lib/dm/arc-planning-logic";
import { hostOffers, offersStoryModel, useCapabilities } from "@/lib/use-capabilities";
import { answerStoryEnding } from "@/app/campaigns/[campaignId]/StoryEndingBanner";
import { ExportMenu } from "./ExportMenu";
import { NpcReviewPanel } from "./NpcReviewPanel";
import { DictateField } from "@/components/DictateField";
import { appendDictation } from "@/lib/dictation";
import { storyPanelArcForCampaign, visibleStoryChapters } from "@/lib/dm/story-panel-logic";
import { useT, useTp } from "@/lib/locale";
import { useShare } from "@/components/share/useShare";
import { useShareCampaign } from "@/components/share/share-context";
import { chapterCard } from "@/lib/share/specs-logic";
import { takeStoryChapterAsk, useStoryChapterAsked } from "@/app/workshop/world/table-place";

// Confirmation for a chapter rewind (the server answered 409 with the
// consequences). Rewinds are destructive: everything after the boundary is
// deleted and the world snaps back to how it stood.
function ConfirmRewindDialog({
  chapterIndex,
  warnings,
  busy,
  onConfirm,
  onCancel,
}: {
  chapterIndex: number;
  warnings: string[];
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  return (
    <AlertDialog.Root open onOpenChange={(open) => !open && onCancel()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="dialog-overlay fixed inset-0 z-50 bg-[#05030d]/70 backdrop-blur-sm" />
        <AlertDialog.Content
          className={cn(
            ui.dialog,
            "fixed left-1/2 top-1/2 z-50 max-h-[85vh] w-[min(92vw,22rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto",
          )}
        >
          <AlertDialog.Title className="gold-title font-display text-lg tracking-wide">
            {t("Rewind to Chapter {chapter}?", { chapter: chapterIndex })}
          </AlertDialog.Title>
          <AlertDialog.Description className="mt-2 text-xs text-stone-400">
            {t("The story returns to the start of Chapter {chapter}. Sheets, NPCs, facts, and the world roll back with it. This cannot be undone.", { chapter: chapterIndex })}
          </AlertDialog.Description>
          <ul className="stagger mt-2 space-y-1">
            {warnings.slice(0, 8).map((warning, index) => (
              <li key={index} className="text-xs leading-5 text-amber-300/80">
                {warning}
              </li>
            ))}
          </ul>
          <div className="mt-4 flex justify-end gap-2">
            <AlertDialog.Cancel className={ui.btnSmall}>{t("Cancel")}</AlertDialog.Cancel>
            <button type="button" onClick={onConfirm} disabled={busy} aria-busy={busy} className={ui.btnPrimary}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : null} {t("Rewind")}
            </button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

// The rule between acts in the chapter list: the act's number in small
// caps on a gold hairline, its name, and the recap the table heard when
// it ended. Reveals with the list's stagger.
function ActHeading({ act, title, recap }: { act: number; title: string; recap: string }) {
  const t = useT();
  return (
    <li className="reveal pt-2">
      <div className="flex items-center gap-2">
        <span className="h-px flex-1 bg-gradient-to-r from-transparent to-amber-500/60" aria-hidden="true" />
        <span className="font-display text-[11px] uppercase tracking-[0.14em] text-amber-300">
          {t("Act {act}", { act: romanNumeral(act) })}
        </span>
        <span className="h-px flex-1 bg-gradient-to-l from-transparent to-amber-500/60" aria-hidden="true" />
      </div>
      {title ? <p className="mt-1 text-center font-display text-base text-amber-100">{title}</p> : null}
      {recap ? <p className="mt-1 text-center text-xs leading-5 text-stone-400">{recap}</p> : null}
    </li>
  );
}

// Who is behind the whole story and what they are about: the GM's side of the
// arc panel only. `named`: the antagonist line above already says who it is.
function VillainPlan({ villain, named }: { villain: Villain; named: boolean }) {
  const t = useT();
  return (
    <div className="reveal space-y-2" data-villain="">
      {named ? null : <p className="text-xs leading-5 text-stone-400">{t("The villain behind it all: {name}", { name: villainLine(villain) })}</p>}
      {villain.steps.length ? (
        <>
          <SectionHead title={t("Their plan, step by step")} glyph="tab-timeline" level="h4" className="mb-1 section-head-wraps" />
          <ol className="mt-0.5 list-decimal space-y-0.5 pl-4">
            {villain.steps.map((step, index) => (
              <li key={index} className="text-xs leading-5 text-stone-400">
                {step}
              </li>
            ))}
          </ol>
        </>
      ) : null}
      {villain.successor ? <p className="text-xs leading-5 text-stone-500">{t("If they fall early, {name} carries the plan on.", { name: villain.successor })}</p> : null}
    </div>
  );
}

function QuestParts({ quest }: { quest: MainQuest }) {
  const t = useT();
  return (
    <div className="reveal">
      <SectionHead title={t("Parts of the main quest")} glyph="tab-story" level="h4" className="mb-1 section-head-wraps" />
      <ol className="mt-0.5 list-decimal space-y-0.5 pl-4">
        {quest.parts.map((part) => (
          <li key={part.part} aria-current={part.status === "now" ? "step" : undefined} className={cn("text-xs leading-5", part.status === "now" ? "text-amber-100" : "text-stone-400", part.status === "done" && "text-stone-500 line-through")}>
            &ldquo;{part.title}&rdquo;: {part.goal}
            {part.boss ? <span className="text-stone-500"> &middot; {t("ends on: {name}", { name: part.boss.name })}</span> : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

// Story-so-far browser: every closed chapter with its title, highlights,
// and expandable summary, plus the chapter in progress. The party lead can
// close the open chapter and touch up recorded history.
function ChapterCard({
  campaignId,
  chapter,
  steersStory,
  onRewind,
  asked,
}: {
  campaignId: string;
  chapter: Chapter;
  steersStory: boolean;
  onRewind?: () => void;
  // Above zero when the World tab's Timeline asked for this chapter, and
  // higher at each new ask: the card opens, comes into view and takes the
  // keyboard's place.
  asked: number;
}) {
  const [expanded, setExpanded] = useState(asked > 0);
  const [seenAsk, setSeenAsk] = useState(asked);
  if (asked !== seenAsk) {
    setSeenAsk(asked);
    if (asked) setExpanded(true);
  }
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const button = toggle.current;
    if (!asked || !button) return;
    button.closest("li")?.scrollIntoView({ block: "start" });
    button.focus({ preventScroll: true });
  }, [asked]);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(chapter.title);
  const [summary, setSummary] = useState(chapter.summary);
  const [busy, setBusy] = useState(false);
  const t = useT();
  const { share, dialog: shareDialog } = useShare();
  const where = useShareCampaign();

  async function save() {
    setBusy(true);
    try {
      await fetch(`/api/campaigns/${campaignId}/chapters/${chapter.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim() || chapter.title, summary }),
      });
      setEditing(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="panel group scroll-mt-2 rounded-lg p-2.5" data-chapter={chapter.index}>
      {shareDialog}
      <button
        ref={toggle}
        type="button"
        onClick={() => setExpanded((current) => !current)}
        aria-expanded={expanded}
        className="pk-tap flex w-full items-start gap-1.5 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40 motion-press"
      >
        {expanded ? (
          <ChevronDown className="mt-1 size-3.5 shrink-0 text-amber-400/80" />
        ) : (
          <ChevronRight className="mt-1 size-3.5 shrink-0 text-amber-400/80" />
        )}
        <span className="min-w-0">
          <span className="gold-title block font-display text-sm">
            {chapter.index}. {chapter.title || t("Chapter {n}", { n: chapter.index })}
          </span>
        </span>
      </button>
      {chapter.highlights.length && !editing ? (
        <ul className="reveal mt-1.5 space-y-0.5 pl-5">
          {(expanded ? chapter.highlights : chapter.highlights.slice(0, 2)).map(
            (highlight, index) => (
              <li key={index} className="list-disc text-xs leading-5 text-stone-400">
                {highlight}
              </li>
            ),
          )}
        </ul>
      ) : null}
      {expanded && !editing ? (
        <div className="reveal mt-2 space-y-1.5 pl-5">
          {chapter.abridged ? (
            <div className="skeleton-block h-10 rounded-md" role="status" aria-label={t("Reading the summary")} />
          ) : chapter.summary ? (
            <p className="reveal whitespace-pre-wrap font-serif text-xs leading-5 text-stone-300">
              {chapter.summary}
            </p>
          ) : (
            <p className="text-xs italic text-stone-500">{t("No summary recorded.")}</p>
          )}
          {chapter.summary && !chapter.abridged ? (
            <div className="reveal flex flex-wrap items-center gap-1.5">
              <KitButton
                onClick={() =>
                  share({
                    kind: "card",
                    label: chapter.title || t("Chapter {n}", { n: chapter.index }),
                    spec: chapterCard({
                      t,
                      index: chapter.index,
                      title: chapter.title || t("Chapter {n}", { n: chapter.index }),
                      summary: chapter.summary,
                      when: chapter.clockLabel,
                      campaignName: where?.campaignName,
                    }),
                    sources: {},
                    campaignId: where?.campaignId ?? campaignId,
                  })
                }
                title={t("Make a picture of this chapter to post or send")}
              >
                <Share2 className="size-3" /> {t("Share")}
              </KitButton>
            </div>
          ) : null}
          {steersStory ? (
            <div className="reveal flex flex-wrap items-center gap-1.5">
              <KitButton
                // The draft starts from the chapter as it is now, not as it
                // was when the card first drew: an older chapter's summary
                // arrives after the card (StoryPanel's own fetch), and an
                // edit from elsewhere may have landed since.
                onClick={() => {
                  setTitle(chapter.title);
                  setSummary(chapter.summary);
                  setEditing(true);
                }}
                disabled={chapter.abridged}
                title={chapter.abridged ? t("Reading this chapter's summary…") : undefined}
              >
                <Pencil className="size-3" /> {t("Edit")}
              </KitButton>
              {onRewind ? (
                <KitButton tone="danger" onClick={onRewind} title={t("Rewind the whole campaign to the start of this chapter")}>
                  <Rewind className="size-3" /> {t("Rewind to start")}
                </KitButton>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
      {editing ? (
        <div className="reveal mt-2 space-y-1.5 pl-5">
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={80}
            aria-label={t("Chapter title")}
            className={panelField}
          />
          <DictateField label={t("Chapter summary")} onTranscript={(text) => setSummary((current) => appendDictation(current, text, 4000))}>
            <textarea
              value={summary}
              onChange={(event) => setSummary(event.target.value)}
              rows={6}
              maxLength={4000}
              aria-label={t("Chapter summary")}
              className={cn(panelField, "leading-5")}
            />
          </DictateField>
          <div className="flex gap-1.5">
            <KitButton tone="primary" onClick={save} disabled={busy} busy={busy}>
              {busy ? null : <Check className="size-3.5" />}
              {t("Save", { context: "action.save" })}
            </KitButton>
            <KitButton
              onClick={() => {
                setEditing(false);
                setTitle(chapter.title);
                setSummary(chapter.summary);
              }}
            >
              <X className="size-3.5" /> {t("Cancel")}
            </KitButton>
          </div>
        </div>
      ) : null}
    </li>
  );
}


// Lead-only NPC roster hygiene, collapsed by default so it costs nothing
// until asked for: the panel fetches the roster the moment it mounts.
function NpcReviewCard({ campaignId }: { campaignId: string }) {
  const [expanded, setExpanded] = useState(false);
  const t = useT();
  return (
    <div className="panel rounded-lg p-2.5">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
        className="pk-tap flex w-full items-center gap-1.5 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40 motion-press"
      >
        {expanded ? (
          <ChevronDown className="size-3.5 shrink-0 text-amber-400/80" />
        ) : (
          <ChevronRight className="size-3.5 shrink-0 text-amber-400/80" />
        )}
        <span className="flex items-center gap-1.5">
          <GameIcon icon={{ kind: "glyph", key: "system-cast" }} size="size-6" />
          <span className="section-head-title">{t("NPC roster")}</span>
        </span>
      </button>
      {expanded ? (
        <div className="reveal mt-2 pl-5">
          <NpcReviewPanel campaignId={campaignId} />
        </div>
      ) : null}
    </div>
  );
}

// Lead-only view of the DM's secret story arc: the main beats the AI is
// steering by plus the open quest threads, editable a beat at a time, with a
// regenerate escape hatch for when the whole spine no longer fits.
//
// Beats that already played are deliberately not editable. They are a record
// of what happened at the table rather than a plan, and the server refuses
// those edits regardless; the UI just does not offer them.
function ArcCard({ campaignId }: { campaignId: string }) {
  const [expanded, setExpanded] = useState(false);
  const t = useT();
  const tp = useTp();
  const [loadingRequest, setLoadingRequest] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  // `planning`: the last plan the storyteller could not write, until one is
  // written; `plotting`: one is being written now. Both absent on a server
  // from before they were told, which reads as neither.
  const [loadedArc, setLoadedArc] = useState<{
    campaignId: string;
    arc: StoryArc | null;
    dmOutline: string;
    planning?: PlanningFailure | null;
    plotting?: boolean;
  } | null>(null);
  const [reloadArc, setReloadArc] = useState(0);
  // A beat approved from a planning ask shows here without a reopen.
  useArcChanged(useCallback(() => setReloadArc((value) => value + 1), []));
  const currentArc = storyPanelArcForCampaign(loadedArc, campaignId);
  const arc = currentArc?.arc ?? null;
  const outline = currentArc?.dmOutline ?? "";
  const loading = expanded && (loadingRequest || !currentArc);
  // 1-based beat number being renamed, or an act number being added to.
  const [editingBeat, setEditingBeat] = useState<number | null>(null);
  const [addingToAct, setAddingToAct] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [beatBusy, setBeatBusy] = useState(false);
  const [beatError, setBeatError] = useState("");
  // Plotting an arc is the story model's work; with none configured the
  // button and the promise that one gets written both go.
  const capabilities = useCapabilities();
  const canPlot = offersStoryModel(capabilities);
  // Whether the host says when a plan failed and takes "plan the next act"
  // (capabilities.ts storyPlanStatus); an older one would regenerate.
  const tellsPlanning = hostOffers(capabilities, "storyPlanStatus");
  // The story at rest (src/lib/dm/story-ending.ts): the choice the lead's
  // banner offered stays here after "Not now".
  const asksEnding = hostOffers(capabilities, "storyEnding");
  const [endingBusy, setEndingBusy] = useState(false);
  const [endingError, setEndingError] = useState("");

  useEffect(() => {
    if (!expanded) {
      return;
    }

    let current = true;
    void fetch(`/api/campaigns/${campaignId}/arc`)
      .then(async (response) => {
        if (!response.ok) {
          if (current) setLoadedArc({ campaignId, arc: null, dmOutline: "" });
          return;
        }
        const data = (await response.json()) as { arc: StoryArc | null; dmOutline: string; planning?: PlanningFailure | null; plotting?: boolean };
        if (current) setLoadedArc({ campaignId, arc: data.arc, dmOutline: data.dmOutline, planning: data.planning ?? null, plotting: data.plotting === true });
      })
      .catch(() => {
        if (current) setLoadedArc({ campaignId, arc: null, dmOutline: "" });
      })
      .finally(() => {
        if (current) setLoadingRequest(false);
      });

    return () => {
      current = false;
    };
  }, [campaignId, expanded, reloadArc]);

  async function editBeat(edit: BeatEdit) {
    setBeatBusy(true);
    setBeatError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/arc`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(edit),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setBeatError(data.error ?? t("That edit did not go through."));
        return false;
      }
      setLoadedArc({ campaignId, arc: data.arc, dmOutline: outline, planning: currentArc?.planning ?? null, plotting: currentArc?.plotting ?? false });
      return true;
    } catch {
      setBeatError(t("That edit did not go through."));
      return false;
    } finally {
      setBeatBusy(false);
    }
  }

  function closeEditor() {
    setEditingBeat(null);
    setAddingToAct(null);
    setDraft("");
    setBeatError("");
  }

  async function submitDraft() {
    const text = draft.trim();
    if (!text) {
      return;
    }
    const edit: BeatEdit =
      addingToAct !== null
        ? { op: "add", act: addingToAct, text }
        : { op: "rename", beat: editingBeat ?? 0, text };
    if (await editBeat(edit)) {
      closeEditor();
    }
  }

  function toggle() {
    const next = !expanded;
    if (next) setLoadingRequest(true);
    setExpanded(next);
  }

  // `planNext`: the act (or the saga) the story is waiting for is planned
  // now and nothing is thrown away, for a lead told that it could not be.
  async function regenerate(planNext = false) {
    setRegenerating(true);
    setLoadedArc(null);
    setLoadingRequest(true);
    try {
      await fetch(`/api/campaigns/${campaignId}/arc`, {
        method: "POST",
        ...(planNext ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "plan_next" }) } : {}),
      });
    } finally {
      // The arc is written on the DM queue; a short hold avoids
      // double-submits, then the view refetches.
      setTimeout(() => {
        setRegenerating(false);
        setReloadArc((current) => current + 1);
      }, 6_000);
    }
  }

  // A plan takes the storyteller a minute or two: while one is being
  // written the view looks again, so it shows the plan, or that it failed,
  // without being closed and opened.
  const plotting = tellsPlanning && currentArc?.plotting === true;
  useEffect(() => {
    if (!expanded || !plotting) {
      return;
    }
    const timer = setTimeout(() => setReloadArc((current) => current + 1), 4_000);
    return () => clearTimeout(timer);
  }, [expanded, plotting, currentArc]);
  async function answerEnding(answer: "continue" | "end") {
    if (endingBusy || !arc?.saga) {
      return;
    }
    setEndingBusy(true);
    setEndingError("");
    const problem = await answerStoryEnding(campaignId, answer, arc.saga.title, t);
    setEndingError(problem);
    if (problem || answer === "end") {
      setEndingBusy(false);
      return;
    }
    // The new saga is written on the GM's queue; the card reads it again
    // when it lands (arc_updated), and after a short hold either way.
    setTimeout(() => {
      setEndingBusy(false);
      setReloadArc((current) => current + 1);
    }, 6_000);
  }

  const openThreads = arc?.subArcs.filter(
    (subArc) => subArc.status === "active" || subArc.status === "pending",
  );
  const cast = arc?.cast.filter((npc) => npc.status === "active");
  const plannedEvents = arc?.events.filter((event) => event.status === "pending");
  // Beats carry their act, so the flat list renders as act groups while the
  // displayed numbers stay the arc's own 1-based beat numbers.
  const actGroups = arc
    ? Array.from(new Set(arc.beats.map((beat) => beat.act))).sort((a, b) => a - b)
    : [];
  // Acts still ahead exist only as saga sketches; they render as muted rows
  // below the detailed acts.
  const aheadSketches =
    arc?.saga?.sketches.filter((sketch) => sketch.status === "sketch" && sketch.act > arc.acts) ??
    [];
  const currentAct = arc
    ? (arc.beats.find((beat) => beat.status === "active")?.act ?? arc.acts)
    : 0;
  // The last plan that could not be written, in words: what, why, and what
  // happens next. Shown until a plan is written.
  const failure = tellsPlanning ? (currentArc?.planning ?? null) : null;
  const failed = failure
    ? `${
        failure.what === "saga"
          ? t("The story's plan could not be written.")
          : failure.what === "sequel"
            ? t("The story's next saga could not be planned.")
            : t("The story's next act could not be planned.")
      } ${
        failure.reason === "unreachable"
          ? t("The storyteller could not be reached.")
          : t("The storyteller's answer was not a plan that could be read, twice over.")
      } ${failure.what === "saga" ? t("Play goes on without a plan until one is written.") : t("Play goes on, and it is tried again when the chapter closes.")}`
    : "";
  // Every beat played and nothing ahead: the story waits for its next act.
  const waiting = Boolean(arc) && arc!.beats.every((beat) => beat.status === "done" || beat.status === "skipped");

  return (
    <div className="panel ornate rounded-lg p-2.5">
      <button type="button" onClick={toggle} aria-expanded={expanded} className="pk-tap flex w-full items-center gap-1.5 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40 motion-press">
        {expanded ? (
          <ChevronDown className="size-3.5 shrink-0 text-amber-400/80" />
        ) : (
          <ChevronRight className="size-3.5 shrink-0 text-amber-400/80" />
        )}
        <span className="flex items-center gap-1.5">
          <GameIcon icon={{ kind: "glyph", key: "system-storyboard" }} size="size-6" />
          <span className="section-head-title">{t("GM story arc (secret)")}</span>
        </span>
      </button>
      {expanded ? (
        <div className="reveal mt-2 space-y-2 pl-5">
          {loading ? (
            <PanelLoading label={t("Loading...")} rows={2} />
          ) : arc ? (
            <>
              {arc.mainQuest ? (
                <p className="reveal text-[11px] font-medium leading-4 text-amber-200" data-main-quest="">
                  {t("Main quest: {title}", { title: arc.mainQuest.title })}
                  <span className="font-normal text-stone-400">
                    {" "}
                    {t("· part {part} of {total}", { part: partNow(arc.mainQuest)?.part ?? arc.mainQuest.parts.length, total: arc.mainQuest.parts.length })}
                  </span>
                </p>
              ) : null}
              {arc.saga ? (
                <p className="reveal text-[11px] font-medium leading-4 text-amber-200">
                  {arc.saga.sagaIndex > 1 && !arc.mainQuest ? t("Saga {n} (sequel): ", { n: arc.saga.sagaIndex }) : ""}
                  &ldquo;{arc.saga.title}&rdquo;
                  <span className="font-normal text-stone-400">
                    {" "}
                    {t("· act {act} of {total}", { act: currentAct, total: arc.saga.plannedActs })}
                  </span>
                </p>
              ) : null}
              {asksEnding && arc.saga?.rest && aheadSketches.length === 0 && arc.beats.every((beat) => beat.status === "done" || beat.status === "skipped") ? (
                <div className="reveal rounded-lg border border-amber-500/35 bg-amber-500/[0.07] p-2.5" data-story-rests="">
                  <p className="eyebrow text-[10px] text-amber-300/90">{t("The story has reached its end")}</p>
                  <p className="mt-1 text-xs leading-5 text-stone-300">
                    {t("Nothing new is planned while the story rests. Keep playing and a new story is written for this party, or end the campaign here.")}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <button type="button" disabled={endingBusy} onClick={() => void answerEnding("continue")} className={ui.btnSmall} data-story-rests-answer="continue">
                      {endingBusy ? <Loader2 className="size-3.5 animate-spin" /> : null}
                      {t("Keep playing")}
                    </button>
                    <button type="button" disabled={endingBusy} onClick={() => void answerEnding("end")} className={ui.btnSmall} data-story-rests-answer="end">
                      {t("End the story here")}
                    </button>
                  </div>
                  {endingError ? <p className="live-in mt-1 text-xs text-red-300">{endingError}</p> : null}
                </div>
              ) : null}
              <p className="text-xs leading-5 text-stone-300">{arc.premise}</p>
              {arc.stakes ? (
                <p className="reveal text-xs leading-5 text-stone-400">{t("Stakes: {stakes}", { stakes: arc.stakes })}</p>
              ) : null}
              {arc.antagonist ? (
                <p className="reveal text-xs leading-5 text-stone-400">{t("Antagonist: {name}", { name: arc.antagonist })}</p>
              ) : null}
              {arc.villain ? <VillainPlan villain={arc.villain} named={arc.antagonist === villainLine(arc.villain)} /> : null}
              {arc.mainQuest ? <QuestParts quest={arc.mainQuest} /> : null}
              {actGroups.map((act) => (
                <div key={act}>
                  <SectionHead title={t("Act {act}", { act })} glyph="tab-story" level="h4" className="mb-1" />
                  <ol className="mt-0.5 space-y-0.5">
                    {arc.beats.map((beat, index) => {
                      if (beat.act !== act) {
                        return null;
                      }
                      const number = index + 1;
                      const settled = beat.status === "done" || beat.status === "skipped";
                      if (editingBeat === number) {
                        return (
                          <li key={index} className="list-none">
                            <DictateField single label={t("Beat")} onTranscript={(text) => setDraft((current) => appendDictation(current, text, MAX_BEAT_TEXT))}>
                              <input
                                value={draft}
                                // eslint-disable-next-line jsx-a11y/no-autofocus -- the beat's box opens because the GM just asked to edit that beat
                                autoFocus
                                maxLength={MAX_BEAT_TEXT}
                                onChange={(event) => setDraft(event.target.value)}
                                onKeyDown={(event) => {
                                  if (event.key === "Enter") {
                                    void submitDraft();
                                  } else if (event.key === "Escape") {
                                    closeEditor();
                                  }
                                }}
                                className={panelField}
                              />
                            </DictateField>
                            <div className="mt-1 flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void submitDraft()}
                                disabled={beatBusy || !draft.trim()}
                                className={cn(ui.btnSmall, "pk-tap px-2.5 py-1 text-xs")}
                              >
                                <Check className="size-3" /> {t("Save", { context: "action.save" })}
                              </button>
                              <button
                                type="button"
                                onClick={closeEditor}
                                className={cn(ui.btnSmall, "pk-tap px-2.5 py-1 text-xs")}
                              >
                                {t("Cancel")}
                              </button>
                            </div>
                          </li>
                        );
                      }
                      const beatItems: ContextMenuItem[] = settled
                        ? []
                        : [
                            ...(beat.status === "active"
                              ? []
                              : [{ id: "now", label: t("Make this the beat in play"), glyph: "quest-active", disabled: beatBusy, onSelect: () => void editBeat({ op: "setNow", beat: number }) }]),
                            { id: "up", label: t("Move up"), glyph: "ui-up", disabled: beatBusy, onSelect: () => void editBeat({ op: "move", beat: number, direction: "up" }) },
                            { id: "down", label: t("Move down"), glyph: "ui-down", disabled: beatBusy, onSelect: () => void editBeat({ op: "move", beat: number, direction: "down" }) },
                            {
                              id: "reword",
                              label: t("Reword this beat"),
                              glyph: "ui-edit",
                              disabled: beatBusy,
                              onSelect: () => {
                                closeEditor();
                                setEditingBeat(number);
                                setDraft(beat.text);
                              },
                            },
                            { id: "skip", label: t("Skip this beat"), glyph: "ui-skip", separated: true, disabled: beatBusy, onSelect: () => void editBeat({ op: "skip", beat: number }) },
                          ];
                      return (
                        <ContextMenu
                          as="li"
                          items={beatItems}
                          label={t("Beat {n}", { n: number })}
                          key={index}
                          className={`group flex items-start gap-1 text-xs leading-5 ${
                            settled
                              ? "text-stone-600 line-through"
                              : beat.status === "active"
                                ? "text-amber-200"
                                : "text-stone-400"
                          }`}
                        >
                          <span className="min-w-0 flex-1">
                            {number}. {beat.status === "active" ? t("(now) ") : ""}
                            {beat.status === "skipped" ? t("(skipped) ") : ""}
                            {beat.text}
                            {beat.detail ? (
                              <span className="text-stone-500"> [{beat.detail}]</span>
                            ) : null}
                            {/* The beat's checklist: the server ticks these from the DM's tools; the lead corrects it by hand. */}
                            {!settled && beat.waypoints?.length ? (
                              <ul className="stagger mt-1 space-y-0.5">
                                {beat.waypoints.map((waypoint, at) => (
                                  <li key={at}>
                                    <label className="flex cursor-pointer items-start gap-1.5 text-[11px] leading-4 text-stone-400">
                                      <input
                                        type="checkbox"
                                        className="mt-0.5 size-3 shrink-0 accent-amber-400"
                                        checked={waypoint.done}
                                        disabled={beatBusy}
                                        aria-label={t("Waypoint: {text}", { text: waypoint.text })}
                                        onChange={(event) =>
                                          void editBeat({ op: "waypoint", beat: number, index: at, done: event.target.checked })
                                        }
                                      />
                                      <span className={waypoint.done ? "text-stone-600 line-through" : ""}>
                                        {waypoint.text} <span className="text-stone-600">({waypoint.kind})</span>
                                      </span>
                                    </label>
                                  </li>
                                ))}
                              </ul>
                            ) : null}
                          </span>
                          {settled ? null : (
                            <span className="flex shrink-0 items-center">
                              {/* A mouse gets the five on hover; a finger gets the kebab and the long press. */}
                              <span className="flex items-center [@media(pointer:coarse)]:hidden">
                              {beat.status === "active" ? null : (
                                <button
                                  type="button"
                                  disabled={beatBusy}
                                  onClick={() => void editBeat({ op: "setNow", beat: number })}
                                  className={cn(ui.iconAction, "p-1")}
                                  title={t("Make this the beat in play")}
                                  aria-label={t("Make this the beat in play")}
                                >
                                  <Crosshair className="size-3" />
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={beatBusy}
                                onClick={() =>
                                  void editBeat({ op: "move", beat: number, direction: "up" })
                                }
                                className={cn(ui.iconAction, "p-1")}
                                title={t("Move up")}
                                aria-label={t("Move up")}
                              >
                                <ArrowUp className="size-3" />
                              </button>
                              <button
                                type="button"
                                disabled={beatBusy}
                                onClick={() =>
                                  void editBeat({ op: "move", beat: number, direction: "down" })
                                }
                                className={cn(ui.iconAction, "p-1")}
                                title={t("Move down")}
                                aria-label={t("Move down")}
                              >
                                <ArrowDown className="size-3" />
                              </button>
                              <button
                                type="button"
                                disabled={beatBusy}
                                onClick={() => {
                                  closeEditor();
                                  setEditingBeat(number);
                                  setDraft(beat.text);
                                }}
                                className={cn(ui.iconAction, "p-1")}
                                title={t("Reword this beat")}
                                aria-label={t("Reword this beat")}
                              >
                                <Pencil className="size-3" />
                              </button>
                              <button
                                type="button"
                                disabled={beatBusy}
                                onClick={() => void editBeat({ op: "skip", beat: number })}
                                className={cn(ui.iconAction, "p-1")}
                                title={t("Skip this beat")}
                                aria-label={t("Skip this beat")}
                              >
                                <SkipForward className="size-3" />
                              </button>
                              </span>
                              <RowMenu items={beatItems} label={t("Beat {n}", { n: number })} className="p-1" />
                            </span>
                          )}
                        </ContextMenu>
                      );
                    })}
                  </ol>
                  {addingToAct === act ? (
                    <div className="reveal mt-1">
                      <DictateField single label={t("Beat")} onTranscript={(text) => setDraft((current) => appendDictation(current, text, MAX_BEAT_TEXT))}>
                        <input
                          value={draft}
                          // eslint-disable-next-line jsx-a11y/no-autofocus -- the new beat's box opens because the GM just asked to add a beat
                          autoFocus
                          maxLength={MAX_BEAT_TEXT}
                          placeholder={t("What happens in this beat")}
                          onChange={(event) => setDraft(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              void submitDraft();
                            } else if (event.key === "Escape") {
                              closeEditor();
                            }
                          }}
                          className={panelField}
                        />
                      </DictateField>
                      <div className="mt-1 flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void submitDraft()}
                          disabled={beatBusy || !draft.trim()}
                          className={cn(ui.btnSmall, "pk-tap px-2.5 py-1 text-xs")}
                        >
                          <Check className="size-3" /> {t("Add")}
                        </button>
                        <button
                          type="button"
                          onClick={closeEditor}
                          className={cn(ui.btnSmall, "pk-tap px-2.5 py-1 text-xs")}
                        >
                          {t("Cancel")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <KitButton
                      tone="link"
                      onClick={() => {
                        closeEditor();
                        setAddingToAct(act);
                      }}
                      className="mt-0.5"
                    >
                      <Plus className="size-3" /> {t("Add a beat")}
                    </KitButton>
                  )}
                </div>
              ))}
              {beatError ? <PanelError>{beatError}</PanelError> : null}
              {aheadSketches.length ? (
                <div>
                  <SectionHead title={t("Acts ahead (sketches)")} glyph="quest-hidden" level="h4" className="mb-1" />
                  <ul className="mt-0.5 space-y-0.5">
                    {aheadSketches.map((sketch) => (
                      <li key={sketch.act} className="list-none text-xs leading-5 text-stone-500">
                        {t("Act {act}: {milestone}", { act: sketch.act, milestone: sketch.milestone })}
                        {sketch.boss ? (
                          <span className="text-stone-600"> {t("· boss: {name}", { name: sketch.boss.name })}</span>
                        ) : null}
                        {sketch.allies.length ? (
                          <span className="text-stone-600">
                            {" "}
                            &middot; {tp("{count} planned ally", "{count} planned allies", { count: sketch.allies.length })}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {arc.finale ? (
                <p className="reveal text-xs leading-5 text-stone-400">
                  {t("Finale: {text}", { text: arc.finale })}
                  {arc.saga?.finaleBoss ? (
                    <span className="text-stone-500">
                      {" "}
                      {t("· final boss: {name}", { name: arc.saga.finaleBoss.name })}
                    </span>
                  ) : null}
                </p>
              ) : null}
              {cast?.length ? (
                <div>
                  <SectionHead title={t("Recurring cast")} glyph="system-cast" level="h4" className="mb-1" />
                  <ul className="mt-0.5 space-y-0.5">
                    {cast.map((npc) => (
                      <li key={npc.id} className="list-none text-xs leading-5 text-stone-400">
                        {npc.name}
                        {npc.role ? `, ${npc.role}` : ""}
                        {npc.agenda ? (
                          <span className="text-stone-500"> {t("wants: {agenda}", { agenda: npc.agenda })}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {plannedEvents?.length ? (
                <div>
                  <SectionHead title={t("Planned events (may never fire)")} glyph="tab-timeline" level="h4" className="mb-1 section-head-wraps" />
                  <ul className="mt-0.5 space-y-0.5">
                    {plannedEvents.map((event) => (
                      <li key={event.id} className="list-none text-xs leading-5 text-stone-400">
                        {event.name}
                        <span className="text-stone-500">
                          {" "}
                          [{({ "npc_encounter": t("An encounter with someone"), "ally": t("An ally"), "twist": t("A twist"), "betrayal": t("A betrayal"), "deadline": t("A deadline"), "discovery": t("A discovery"), "setpiece": t("A set-piece") } as Record<string, string>)[event.kind] ?? String(event.kind)}]
                          {event.trigger ? ` ${t("when {trigger}", { trigger: event.trigger })}` : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {openThreads?.length ? (
                <div>
                  <SectionHead title={t("Open threads")} glyph="quest-active" level="h4" className="mb-1" />
                  <ul className="mt-0.5 space-y-0.5">
                    {openThreads.map((subArc) => (
                      <li key={subArc.id} className="list-none text-xs leading-5 text-stone-400">
                        {subArc.name}: {subArc.goal}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {arc.saga?.priorSagas.length ? (
                <div>
                  <SectionHead title={t("Previous sagas")} glyph="quest-done" level="h4" className="mb-1" />
                  <ul className="mt-0.5 space-y-0.5">
                    {arc.saga.priorSagas.map((prior, index) => (
                      <li key={index} className="list-none text-xs leading-5 text-stone-500">
                        &ldquo;{prior.title}&rdquo;
                        {prior.resolution ? (
                          <span className="text-stone-600"> &middot; {prior.resolution}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </>
          ) : outline ? (
            <p className="reveal whitespace-pre-wrap text-xs leading-5 text-stone-400">{outline}</p>
          ) : (
            <EmptyState size="sm" art="scrolls" title={canPlot ? t("No story arc yet. It is written when the adventure begins, or generate one now.") : t("No story arc yet.")} />
          )}
          {!loading && plotting ? (
            <p role="status" className="reveal flex items-center gap-1.5 text-xs text-stone-400" data-arc-plotting>
              <Loader2 className="size-3 animate-spin" aria-hidden="true" /> {t("The storyteller is plotting the story now.")}
            </p>
          ) : null}
          {!loading && failed && !plotting ? (
            <div role="status" className="reveal-banner rounded-lg border border-amber-500/30 bg-stone-950/80 px-3 py-2 text-xs leading-5 text-amber-100" data-arc-plan-failed={failure?.what}>
              <p>{failed}</p>
              {waiting && canPlot ? (
                <KitButton className="mt-1.5 min-h-10" onClick={() => void regenerate(true)} disabled={regenerating} title={t("Have the GM plan what comes next now, keeping everything already written")}>
                  <RefreshCw className="size-3" /> {failure?.what === "sequel" ? t("Plan the next saga now") : t("Plan the next act now")}
                </KitButton>
              ) : null}
            </div>
          ) : null}
          {!loading && canPlot && !plotting ? (
            <KitButton onClick={() => void regenerate()} disabled={regenerating} title={t("Discard the current arc and have the GM plot a fresh one from the premise")}>
              {regenerating ? (
                <>
                  <Loader2 className="size-3 animate-spin" /> {t("Plotting a new arc...")}
                </>
              ) : (
                <>
                  <RefreshCw className="size-3" /> {failure?.what === "saga" && !arc ? t("Plot the arc again") : t("Regenerate arc")}
                </>
              )}
            </KitButton>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function StoryPanel({
  campaignId,
  chapters: tableChapters,
  steersStory,
  seesGmSide = steersStory,
}: {
  campaignId: string;
  chapters: Chapter[];
  steersStory: boolean;
  // The arc, the cast's review and the GM's copy are the GM's side; closing
  // and rewinding a chapter are controls, and stay with steersStory for a
  // lead who plays unspoiled (issue 1688).
  seesGmSide?: boolean;
}) {
  const t = useT();
  const [closing, setClosing] = useState(false);
  const [rewindable, setRewindable] = useState<number[]>([]);
  // A refused or failed read is shown in the server's words with a way to
  // ask again, never as "nothing here yet" (issue 140).
  const { loaded, loadError, settle } = useLoadStatus();
  const [reloads, setReloads] = useState(0);
  const [rewindTarget, setRewindTarget] = useState<{
    chapterIndex: number;
    warnings: string[];
  } | null>(null);
  const [rewindBusy, setRewindBusy] = useState(false);
  const [reading, setReading] = useState(false);
  // The chapter the World tab's Timeline asked for (table-place.ts): taken as
  // the panel is drawn, or as it is asked when the panel is on screen.
  const [asked, setAsked] = useState<{ id: string; count: number } | null>(() => {
    const id = takeStoryChapterAsk(campaignId);
    return id ? { id, count: 1 } : null;
  });
  useStoryChapterAsked(
    useCallback(() => {
      const id = takeStoryChapterAsk(campaignId);
      if (id) setAsked((current) => ({ id, count: (current?.count ?? 0) + 1 }));
    }, [campaignId]),
  );
  // The acts the table has been told about: names and recaps for the
  // headings between chapters (issue #31). Player-safe by construction.
  const [acts, setActs] = useState<PublicAct[]>([]);
  // The whole list as /chapters answers it. It can also include Chapter 1
  // when the first campaign snapshot landed before the queued chapter setup.
  // Snapshot and stream copies win for live state; this list fills in older
  // summaries omitted from the snapshot.
  const [fullChapters, setFullChapters] = useState<Map<string, Chapter>>(() => new Map());
  const chapters = useMemo(
    () => visibleStoryChapters(tableChapters, [...fullChapters.values()]),
    [tableChapters, fullChapters],
  );
  const closed = chapters.filter((chapter) => chapter.status === "closed");
  const open = chapters.find((chapter) => chapter.status === "open");

  // The acts for everyone; which chapters have a boundary snapshot to
  // rewind to is lead-only UI and only arrives for the lead.
  useEffect(() => {
    let cancelled = false;
    readLoad<{ acts?: unknown; rewindableChapters?: unknown; chapters?: unknown }>(t, fetch(`/api/campaigns/${campaignId}/chapters`), t("The chapters")).then((outcome) => {
      if (cancelled) {
        return;
      }
      settle(outcome);
      const data = outcome.payload;
      if (!data) {
        return;
      }
      if (Array.isArray(data.acts)) {
        setActs(data.acts as PublicAct[]);
      }
      if (Array.isArray(data.chapters)) {
        setFullChapters(new Map((data.chapters as Chapter[]).map((chapter) => [chapter.id, chapter])));
      }
      if (steersStory && Array.isArray(data.rewindableChapters)) {
        setRewindable(data.rewindableChapters as number[]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [ campaignId, steersStory, tableChapters.length, reloads, settle, t ]);
  async function postRewind(chapterIndex: number, confirm: boolean) {
    setRewindBusy(true);
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/chapters/rollback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chapterIndex, confirm }),
      });
      if (response.status === 409) {
        const data = await response.json().catch(() => ({}));
        setRewindTarget({
          chapterIndex,
          warnings: Array.isArray(data.warnings) ? data.warnings : [],
        });
        return;
      }
      // Success or failure, the confirm dialog is done; the campaign_rewound
      // event reloads the whole view.
      if (response.ok) {
        offerCorrectionReason(campaignId, await response.json().catch(() => null));
      }
      setRewindTarget(null);
    } finally {
      setRewindBusy(false);
    }
  }

  async function closeChapter() {
    setClosing(true);
    try {
      await fetch(`/api/campaigns/${campaignId}/chapters`, { method: "POST" });
    } finally {
      // The chapter_closed event updates the list; a short hold avoids
      // double-submits while the summary is being written.
      setTimeout(() => setClosing(false), 4_000);
    }
  }

  if (!closed.length && !open) {
    return (
      <div className="space-y-2">
        {seesGmSide ? <ArcCard campaignId={campaignId} /> : null}
        {seesGmSide ? <NpcReviewCard campaignId={campaignId} /> : null}
        {loadError ? (
          <LoadFailed error={loadError} onRetry={() => setReloads((current) => current + 1)} />
        ) : loaded ? (
          <EmptyState
            art="scrolls"
            size="sm"
            title={t("The story has not begun")}
            hint={t("The first chapter opens with the first scene.")}
            action={
              <KitButton onClick={() => setReloads((current) => current + 1)}>
                <RefreshCw className="size-3" /> {t("Check again")}
              </KitButton>
            }
          />
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {seesGmSide ? <ArcCard campaignId={campaignId} /> : null}
      {seesGmSide ? <NpcReviewCard campaignId={campaignId} /> : null}
      <ExportMenu campaignId={campaignId} steersStory={seesGmSide} />
      {closed.length ? (
        <KitButton tone="secondary" onClick={() => setReading(true)} title={t("Read the closed chapters as a book, one spread each")} className="h-10 w-full border-amber-500/50 text-amber-100">
          <GameIcon icon={{ kind: "glyph", key: "tab-story" }} size="size-6" /> {t("Open the chronicle")}
        </KitButton>
      ) : null}
      <div className="panel rounded-lg p-2.5">
        <SectionHead
          title={`${open?.act ? `${t("Act {act}", { act: romanNumeral(open.act) })}, ` : ""}${t("Chapter {n} in progress", { n: open?.index ?? closed.length + 1 })}`}
          glyph="tab-journal"
          className="mb-0"
        />
        {steersStory ? (
          <KitButton onClick={closeChapter} disabled={closing} title={t("Seal this chapter; the GM writes its title and summary")} className="mt-2 w-full justify-center">
            {closing ? (
              <>
                <Loader2 className="size-3 animate-spin" /> {t("Writing the chapter...")}
              </>
            ) : (
              <>
                <Scissors className="size-3" /> {t("Close chapter")}
              </>
            )}
          </KitButton>
        ) : null}
        {steersStory && open && rewindable.includes(open.index) ? (
          <KitButton tone="danger" onClick={() => void postRewind(open.index, false)} disabled={rewindBusy} busy={rewindBusy} title={t("Discard this chapter's progress and return to how it began")} className="mt-1.5 w-full justify-center">
            {rewindBusy ? null : <Rewind className="size-3" />} {t("Restart this chapter")}
          </KitButton>
        ) : null}
      </div>
      <ol className="stagger space-y-2">
        {[...closed].reverse().map((chapter, index, list) => {
          // Newest first, so an act's heading sits above the newest chapter
          // of that act. Chapters sealed before acts were stamped have none
          // and run on without a heading.
          const previous = index > 0 ? list[index - 1] : null;
          const boundary =
            chapter.act !== null &&
            (!previous || previous.act !== chapter.act || (previous.saga ?? 1) !== (chapter.saga ?? 1));
          const act = boundary
            ? acts.find((entry) => entry.act === chapter.act && entry.sagaIndex === (chapter.saga ?? 1))
            : undefined;
          return (
            <Fragment key={chapter.id}>
              {boundary && chapter.act !== null ? (
                <ActHeading act={chapter.act} title={act?.title ?? ""} recap={act?.recap ?? ""} />
              ) : null}
              <ChapterCard
                campaignId={campaignId}
                chapter={chapter}
                steersStory={steersStory}
                asked={asked?.id === chapter.id ? asked.count : 0}
                onRewind={
                  steersStory && rewindable.includes(chapter.index)
                    ? () => void postRewind(chapter.index, false)
                    : undefined
                }
              />
            </Fragment>
          );
        })}
      </ol>
      <Book
        open={reading}
        onOpenChange={setReading}
        title={t("The chronicle")}
        startAt={closed.length - 1}
        entries={closed.map((chapter) => ({
          id: chapter.id,
          kicker: `${chapter.act ? `${t("Act {act}", { act: romanNumeral(chapter.act) })}, ` : ""}${t("Chapter {n}", { n: chapter.index })}`,
          heading: chapter.title || t("Chapter {n}", { n: chapter.index }),
          body: chapter.summary || t("No summary was recorded for this chapter."),
          note: chapter.highlights.length ? chapter.highlights.join("\n") : undefined,
        }))}
      />
      {rewindTarget ? (
        <ConfirmRewindDialog
          chapterIndex={rewindTarget.chapterIndex}
          warnings={rewindTarget.warnings}
          busy={rewindBusy}
          onConfirm={() => void postRewind(rewindTarget.chapterIndex, true)}
          onCancel={() => setRewindTarget(null)}
        />
      ) : null}
    </div>
  );
}
