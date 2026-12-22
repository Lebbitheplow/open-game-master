"use client";

import { EmptyState } from "@/components/EmptyState";
import { EyeOff, Pin, RefreshCw, Search, Undo2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { readLoad, readWrite, useLoadStatus } from "@/lib/load-state";
import { useT } from "@/lib/locale";
import { filterEntries, type CodexEntry, type CodexFilter, type CodexKind, type CodexUnit } from "@/lib/codex/codex-logic";
import { TIER_KEY, TIER_STYLES } from "./BondsPanel";
import { CodexEntrySheet } from "./CodexEntrySheet";
import { takeCodexAsk } from "@/app/workshop/world/table-place";
import { useSpanWords, type RenameDone } from "./codex-words";
import { KitButton, LoadFailed, PanelLoading } from "./PanelKit";

// The Codex (notes wave C1): everyone and everywhere the party has met, in
// the Story tab beside the chapters, newest seen first. A phone reads it as
// a list that opens an entry sheet; a search box and two filters find one
// name in a long campaign. Whoever runs the story sees every entry, the ones
// the table has not met or reached, and the ones they hid, each marked, and
// can pin, hide and rename from the entry.

// picturesOn: the table paints pictures (its Story AI settings), so whoever
// runs the story is offered "Paint from this entry" on an entry with none.
export function CodexPanel({
  campaignId,
  steersStory,
  refreshKey = 0,
  picturesOn = false,
  onOpenWorld,
}: {
  campaignId: string;
  steersStory: boolean;
  // See CodexEntrySheet.
  onOpenWorld?: (ref: string) => void;
  refreshKey?: number | string;
  picturesOn?: boolean;
}) {
  const t = useT();
  const words = useSpanWords();
  const { loaded, loadError, settle } = useLoadStatus();
  const [reload, setReload] = useState(0);
  const [entries, setEntries] = useState<CodexEntry[]>([]);
  const [unit, setUnit] = useState<CodexUnit>("chapter");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<CodexFilter>("all");
  // An entry the World tab asked for opens as the Codex is drawn
  // (src/app/workshop/world/table-place.ts).
  const [open, setOpen] = useState<{ kind: CodexKind; id: string } | null>(() => takeCodexAsk(campaignId));
  // The rename just made, offered for an undo until the GM dismisses it.
  const [done, setDone] = useState<RenameDone | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [undoNote, setUndoNote] = useState("");

  useEffect(() => {
    let cancelled = false;
    readLoad<{ entries?: CodexEntry[]; unit?: CodexUnit }>(t, fetch(`/api/campaigns/${campaignId}/codex`), t("The codex")).then((outcome) => {
      if (cancelled) {
        return;
      }
      settle(outcome);
      if (outcome.payload && Array.isArray(outcome.payload.entries)) {
        setEntries(outcome.payload.entries);
        setUnit(outcome.payload.unit === "session" ? "session" : "chapter");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [campaignId, reload, refreshKey, settle, t]);

  const shown = useMemo(() => filterEntries(entries, filter, query), [entries, filter, query]);
  const people = entries.filter((entry) => entry.kind === "person").length;
  const places = entries.length - people;

  async function undo() {
    if (!done) return;
    setUndoing(true);
    const sent = await readWrite<{ undone?: { kept: number } }>(
      t,
      fetch(`/api/campaigns/${campaignId}/codex/rename/${done.id}`, { method: "DELETE" }),
      t("The rename could not be undone."),
    );
    setUndoing(false);
    if (sent.error !== null) {
      setUndoNote(sent.error);
      return;
    }
    const kept = sent.payload?.undone?.kept ?? 0;
    setDone(null);
    setUndoNote(
      kept
        ? t("{name} has the old name back. {count} edited since the rename kept their edits.", { name: done.from, count: kept })
        : t("{name} has the old name back everywhere.", { name: done.from }),
    );
    setReload((current) => current + 1);
  }

  if (loadError) {
    return <LoadFailed error={loadError} onRetry={() => setReload((current) => current + 1)} />;
  }
  if (!loaded) {
    return <PanelLoading label={t("Opening the codex...")} />;
  }

  return (
    <div className="space-y-2.5" data-codex-panel="">
      {done ? (
        <div role="status" className="reveal panel flex flex-wrap items-center gap-2 rounded-lg border-amber-500/40 p-2.5 text-xs text-stone-300">
          <span className="min-w-0 flex-1">
            {t("{from} is now {to} everywhere ({count} changes).", { from: done.from, to: done.to, count: done.total })}
          </span>
          <KitButton onClick={() => void undo()} disabled={undoing} busy={undoing}>
            {undoing ? null : <Undo2 className="size-3.5" aria-hidden="true" />} {t("Undo")}
          </KitButton>
          <KitButton tone="icon" always onClick={() => setDone(null)} aria-label={t("Dismiss")} title={t("Dismiss")}>
            <X className="size-4" aria-hidden="true" />
          </KitButton>
        </div>
      ) : undoNote ? (
        <p role="status" className="reveal text-xs text-stone-400">
          {undoNote}
        </p>
      ) : null}
      {entries.length ? (
        <>
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-500" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("Search people and places")}
              aria-label={t("Search the codex by name")}
              className={cn(ui.input, "h-10 pl-9 text-sm")}
            />
          </label>
          <div data-pill-group="" role="group" aria-label={t("Show")} className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["all", t("All ({count})", { count: entries.length })],
                ["person", t("People ({count})", { count: people })],
                ["place", t("Places ({count})", { count: places })],
              ] as Array<[CodexFilter, string]>
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                data-on={filter === value ? "" : undefined}
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
                className="session-subtab motion-press min-h-10"
              >
                {label}
              </button>
            ))}
          </div>
        </>
      ) : null}
      {!entries.length ? (
        <EmptyState
          art="scrolls"
          size="sm"
          title={t("Nobody met yet")}
          hint={t("Everyone the story introduces and every place the party reaches is written here, with when they were last seen.")}
          action={
            <KitButton onClick={() => setReload((current) => current + 1)}>
              <RefreshCw className="size-3" aria-hidden="true" /> {t("Check again")}
            </KitButton>
          }
        />
      ) : !shown.length ? (
        <EmptyState size="sm" art="scrolls" title={t("Nothing matches “{query}”", { query: query.trim() })} hint={t("Try part of the name, or show everyone.")} />
      ) : (
        <ul className="stagger space-y-1.5" aria-label={t("People and places")}>
          {shown.map((entry) => (
            <li key={`${entry.kind}:${entry.id}`}>
              <CodexRow entry={entry} unit={unit} words={words} onOpen={() => setOpen({ kind: entry.kind, id: entry.id })} />
            </li>
          ))}
        </ul>
      )}
      <CodexEntrySheet
        campaignId={campaignId}
        steersStory={steersStory}
        picturesOn={picturesOn}
        onOpenWorld={onOpenWorld}
        open={open}
        onOpen={setOpen}
        refreshKey={`${refreshKey}:${reload}`}
        onChanged={() => setReload((current) => current + 1)}
        onRenamed={(rename) => {
          setUndoNote("");
          setDone(rename);
          setReload((current) => current + 1);
        }}
      />
    </div>
  );
}

function CodexRow({
  entry,
  unit,
  words,
  onOpen,
}: {
  entry: CodexEntry;
  unit: CodexUnit;
  words: ReturnType<typeof useSpanWords>;
  onOpen: () => void;
}) {
  const t = useT();
  const last = entry.seen?.last.number ?? null;
  const seenLine =
    last !== null
      ? entry.lastPlace
        ? t("Last seen: {when}, {place}", { when: words.span(unit, last), place: entry.lastPlace })
        : t("Last seen: {when}", { when: words.span(unit, last) })
      : entry.subtitle
        ? ""
        : t("Not seen in the story yet");
  return (
    <button
      type="button"
      onClick={onOpen}
      data-codex-row={entry.kind}
      className={cn(
        ui.cardHover,
        "motion-press flex min-h-14 w-full items-center gap-3 p-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40",
        (entry.hidden || entry.unknown) && "opacity-70",
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={entry.picture}
        alt=""
        loading="lazy"
        className={cn(
          "size-10 shrink-0 border border-amber-500/30 object-cover",
          entry.kind === "person" ? "rounded-full" : "rounded-lg",
        )}
      />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate font-display text-sm text-amber-100">{entry.name}</span>
          {entry.pinned ? <Pin className="size-3 shrink-0 text-amber-300" aria-label={t("Pinned")} /> : null}
          {entry.hidden ? <EyeOff className="size-3 shrink-0 text-stone-400" aria-label={t("Hidden from players")} /> : null}
        </span>
        {entry.subtitle ? <span className="block truncate text-[11px] text-stone-400">{entry.kind === "place" ? t("Part of {place}", { place: entry.subtitle }) : entry.subtitle}</span> : null}
        {seenLine ? <span className="block truncate text-[11px] text-stone-500">{seenLine}</span> : null}
        {entry.lately ? <span className="block truncate text-[11px] italic text-stone-400">{entry.lately}</span> : null}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        {entry.unknown ? (
          <span className="rounded-full border border-stone-700 px-1.5 py-0.5 text-[10px] text-stone-400">
            {entry.kind === "person" ? t("Not met yet") : t("Not reached yet")}
          </span>
        ) : null}
        {entry.bond ? (
          <span className={cn("rounded-full border px-1.5 py-0.5 text-[10px]", TIER_STYLES[entry.bond as keyof typeof TIER_STYLES])}>
            {t(TIER_KEY[entry.bond as keyof typeof TIER_KEY] ?? entry.bond)}
          </span>
        ) : null}
        {entry.seen && entry.seen.count ? <span className="text-[10px] text-stone-500">{words.spans(unit, entry.seen.count)}</span> : null}
      </span>
    </button>
  );
}
