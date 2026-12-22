"use client";

import { Check, FileDown, RefreshCw, Search, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import { SectionHead } from "@/components/ui/SectionHead";
import { Select } from "@/components/ui/Select";
import { cn } from "@/lib/cn";
import { readLoad, readWrite, useLoadStatus } from "@/lib/load-state";
import { useLocale, useT } from "@/lib/locale";
import { ExportDialog } from "./ExportDialog";
import { KitButton, LoadFailed, PanelError, PanelLoading, panelField } from "./PanelKit";
import { clockOf, TranscriptLineRow, type ShownLine } from "./TranscriptLineRow";

// Story > Transcript: what was said aloud at the table, a session at a
// time. Every member reads it (they heard it, or they missed it and want to
// know); a search reaches every session; the GM corrects a misheard line or
// a speaker, and renames a voice across a session at once; whoever said a
// line can take it back. A session's transcript is exported from here.

type SessionSummary = {
  number: number;
  ended: boolean;
  lines: number;
  firstAt: string | null;
  lastAt: string | null;
  speakers: Array<{ name: string; lines: number }>;
};

type Page = {
  sessions: SessionSummary[];
  session: number | null;
  lines: ShownLine[];
  total: number;
  canEdit: boolean;
  speakerChoices: string[];
  transcribing: boolean;
  search?: { query: string; lines: ShownLine[]; more: boolean };
};

// Lines drawn at once; a long session shows more on request, so a three
// hour night does not lay out thousands of rows before the first is read.
const PAGE = 300;

function SpeakerRename({
  campaignId,
  session,
  from,
  choices,
  onDone,
}: {
  campaignId: string;
  session: number;
  from: string;
  choices: string[];
  onDone: () => void;
}) {
  const t = useT();
  const options = choices.filter((choice) => choice !== from);
  const [to, setTo] = useState(options[0] ?? "");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const name = to === "\u0000other" ? typed.trim() : to;
  async function save() {
    if (!name) {
      setError(t("Say whose lines these are."));
      return;
    }
    setBusy(true);
    const outcome = await readWrite(
      t,
      fetch(`/api/campaigns/${campaignId}/transcript/speakers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session, from, to: name }),
      }),
      t("The lines were not renamed."),
    );
    setBusy(false);
    if (outcome.error !== null) {
      setError(outcome.error);
      return;
    }
    onDone();
  }
  return (
    <div className="reveal panel mt-2 space-y-2 rounded-lg p-2.5" role="group" aria-label={t("Rename a speaker")}>
      <p className="text-xs text-stone-300">{t("Every line {name} said in session {n} becomes:", { name: from, n: session })}</p>
      <Select<string>
        label={t("New speaker")}
        size="sm"
        value={to}
        onChange={setTo}
        options={[...options.map((choice) => ({ value: choice, label: choice })), { value: "\u0000other", label: t("Someone else...") }]}
        className="w-full"
      />
      {to === "\u0000other" ? <input aria-label={t("Their name")} placeholder={t("Their name")} value={typed} maxLength={80} onChange={(event) => setTyped(event.target.value)} className={panelField} /> : null}
      {error ? <PanelError>{error}</PanelError> : null}
      <div className="flex flex-wrap gap-2">
        <KitButton onClick={() => void save()} disabled={busy} busy={busy}>
          {busy ? null : <Check className="size-3.5" />} {t("Rename")}
        </KitButton>
        <KitButton onClick={onDone} disabled={busy}>
          <X className="size-3.5" /> {t("Cancel")}
        </KitButton>
      </div>
    </div>
  );
}

export function TranscriptPanel({ campaignId, steersStory, refreshKey = 0 }: { campaignId: string; steersStory: boolean; refreshKey?: number }) {
  const t = useT();
  const locale = useLocale();
  const { loaded, loadError, settle } = useLoadStatus();
  const [page, setPage] = useState<Page | null>(null);
  const [wanted, setWanted] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [asked, setAsked] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [focusLine, setFocusLine] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [reloads, setReloads] = useState(0);

  // A search waits for the typing to stop, so each key is not a request.
  useEffect(() => {
    const timer = window.setTimeout(() => setAsked(query.trim()), 280);
    return () => window.clearTimeout(timer);
  }, [query]);

  const load = useCallback(() => {
    const params = new URLSearchParams();
    if (wanted !== null) params.set("session", String(wanted));
    if (asked) params.set("q", asked);
    return readLoad<Page>(t, fetch(`/api/campaigns/${campaignId}/transcript?${params}`), t("The transcript"));
  }, [asked, campaignId, t, wanted]);

  useEffect(() => {
    let cancelled = false;
    void load().then((outcome) => {
      if (cancelled) return;
      settle(outcome);
      if (outcome.payload) setPage(outcome.payload);
    });
    return () => {
      cancelled = true;
    };
  }, [load, refreshKey, reloads, settle]);

  const session = page?.sessions.find((entry) => entry.number === page.session) ?? null;
  const sessionOptions = useMemo(
    () =>
      (page?.sessions ?? []).map((entry) => {
        const day = entry.firstAt ? new Date(entry.firstAt).toLocaleDateString(locale, { month: "short", day: "numeric" }) : "";
        return {
          value: String(entry.number),
          label: entry.ended ? t("Session {n}", { n: entry.number }) : t("Session {n}, in play", { n: entry.number }),
          hint: [day, t("{count} lines", { count: entry.lines })].filter(Boolean).join(" · "),
        };
      }),
    [locale, page?.sessions, t],
  );

  if (loadError && !page) {
    return <LoadFailed error={loadError} onRetry={() => setReloads((value) => value + 1)} />;
  }
  if (!loaded || !page) {
    return <PanelLoading label={t("Reading the transcript...")} />;
  }

  if (!page.total) {
    // Says how a transcript gets made, without pressing anyone to turn
    // anything on: most tables never need one.
    return (
      <EmptyState
        art="scrolls"
        size="sm"
        title={t("Nothing has been said aloud here yet")}
        hint={
          page.transcribing
            ? t("Transcription is on. When the table talks in the voice room, each person's words land here with their name, session by session.")
            : t("When a table plays in the voice room with transcription on, what each person says lands here with their name, session by session. The party lead decides that in Settings, Live voice chat.")
        }
        action={
          <KitButton onClick={() => setReloads((value) => value + 1)}>
            <RefreshCw className="size-3" /> {t("Check again")}
          </KitButton>
        }
      />
    );
  }

  const searching = Boolean(asked && page.search);
  const lines = searching ? (page.search?.lines ?? []) : page.lines;
  // A line opened from a search may sit past the first page of its session.
  const focusAt = focusLine && !searching ? lines.findIndex((line) => line.id === focusLine) : -1;
  const visible = lines.slice(0, Math.max(shown, focusAt + 1 + PAGE / 2));
  const openSession = (number: number, lineId?: string) => {
    setQuery("");
    setAsked("");
    setWanted(number);
    setShown(PAGE);
    setRenaming(null);
    setFocusLine(lineId ?? null);
  };

  return (
    <div className="space-y-2">
      <div className="panel space-y-2 rounded-lg p-2.5">
        <SectionHead title={t("What was said aloud")} glyph="ui-voice" className="mb-0" />
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1">
            <Select<string>
              label={t("Which session")}
              size="sm"
              value={page.session === null ? "" : String(page.session)}
              onChange={(value) => openSession(Number(value))}
              options={sessionOptions}
              className="w-full"
            />
          </span>
          <KitButton onClick={() => setExporting(true)} title={t("Export this session's story and transcript")} className="h-10 sm:h-auto">
            <FileDown className="size-3.5" /> {t("Export")}
          </KitButton>
        </div>
        {session ? (
          <p className="text-[11px] text-stone-500">
            {[
              session.firstAt && session.lastAt ? t("{from} to {to}", { from: clockOf(session.firstAt, locale), to: clockOf(session.lastAt, locale) }) : "",
              t("{count} lines", { count: session.lines }),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        ) : null}
        <label className="relative block">
          <span className="sr-only">{t("Search everything said")}</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-stone-500" aria-hidden="true" />
          <input
            type="search"
            value={query}
            maxLength={200}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("Search everything said, every session")}
            className={cn(panelField, "h-10 pl-8")}
          />
        </label>
        {session && !searching ? (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={page.canEdit ? t("Speakers: choose one to rename their lines in this session") : t("Speakers")}>
            {session.speakers.map((speaker) =>
              page.canEdit ? (
                <button
                  key={speaker.name}
                  type="button"
                  aria-pressed={renaming === speaker.name}
                  onClick={() => setRenaming((current) => (current === speaker.name ? null : speaker.name))}
                  className={cn("session-subtab motion-press min-h-8", renaming === speaker.name && "ring-1 ring-amber-400/60")}
                  title={t("Rename every line {name} said in this session", { name: speaker.name })}
                >
                  {speaker.name} <span className="tabular-nums text-stone-500">{speaker.lines}</span>
                </button>
              ) : (
                <span key={speaker.name} className="rounded-full border border-stone-700/60 px-2 py-0.5 text-[11px] text-stone-400">
                  {speaker.name} <span className="tabular-nums text-stone-500">{speaker.lines}</span>
                </span>
              ),
            )}
          </div>
        ) : null}
        {renaming && page.session !== null ? (
          <SpeakerRename campaignId={campaignId} session={page.session} from={renaming} choices={page.speakerChoices} onDone={() => setRenaming(null)} />
        ) : null}
      </div>
      {loadError ? <PanelError>{loadError}</PanelError> : null}
      {searching ? (
        <p className="px-1 text-xs text-stone-400" aria-live="polite">
          {lines.length
            ? page.search?.more
              ? t("The first {count} lines that match, newest session first.", { count: lines.length })
              : t("{count} lines match, newest session first.", { count: lines.length })
            : t("Nothing said matches that.")}
        </p>
      ) : null}
      <ol key={`${searching ? "search" : page.session}`} className="stagger space-y-0.5" aria-label={searching ? t("Lines that match") : t("Session {n}", { n: page.session ?? 0 })}>
        {visible.map((line) => (
          <TranscriptLineRow
            key={line.id}
            campaignId={campaignId}
            line={line}
            canEdit={page.canEdit}
            choices={page.speakerChoices}
            showSession={searching}
            highlighted={focusLine === line.id}
            onOpenSession={openSession}
          />
        ))}
      </ol>
      {lines.length > visible.length ? (
        <KitButton onClick={() => setShown((count) => count + PAGE)} className="w-full justify-center">
          {t("Show {count} more lines", { count: Math.min(PAGE, lines.length - visible.length) })}
        </KitButton>
      ) : null}
      <ExportDialog open={exporting} onOpenChange={setExporting} campaignId={campaignId} steersStory={steersStory} session={page.session} />
    </div>
  );
}
