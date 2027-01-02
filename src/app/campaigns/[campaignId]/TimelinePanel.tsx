"use client";

import { useCalendarReading } from "@/lib/dm/calendar-reading";
import { readLoad, useLoadStatus } from "@/lib/load-state";
import { EmptyState } from "@/components/EmptyState";
import { useEffect, useState } from "react";
import { GameIcon } from "@/components/ui/GameIcon";
import { SectionHead } from "@/components/ui/SectionHead";
import { cn } from "@/lib/cn";
import { LoadFailed, PanelLoading } from "./PanelKit";
import { translateCalendarDate } from "./MessageParts";
import type { TimelineKind, TimelineRow } from "@/lib/dm/timeline-logic";
import { newsWords } from "@/lib/world/news-words";
import { useT } from "@/lib/locale";

// The campaign on one axis (docs/vtt-parity-implementation-plan.md 5.5):
// chapters, facts, sessions and the world's arcs in story order with the
// party marker at now. A list below lg; two columns about a gold rule
// above it. Filters by kind; read-only.

// The kinds' words by value; the keys live with the timeline group.
const KIND_KEYS: Record<TimelineKind, string> = {
  chapter: "Chapters",
  act: "Acts",
  fact: "Facts",
  session: "Sessions",
  arc: "World arcs",
  event: "Calendar",
  now: "Now",
};

const KIND_GLYPH: Record<TimelineKind, string> = {
  chapter: "tab-story",
  act: "tab-story",
  fact: "tab-facts",
  session: "tab-session",
  arc: "system-storyboard",
  event: "daypart-day",
  now: "tab-map",
};

const KIND_TONE: Record<TimelineKind, string> = {
  chapter: "border-amber-700/60 text-amber-200",
  act: "border-amber-400/70 bg-amber-950/40 text-amber-100 shadow-glow-gold",
  fact: "border-stone-700 text-stone-300",
  session: "border-sky-800/60 text-sky-200",
  arc: "border-violet-800/60 text-violet-200",
  event: "border-emerald-800/60 text-emerald-200",
  now: "border-amber-400 bg-amber-950/60 text-amber-100 shadow-glow-gold",
};

// `refreshKey` changes with what the timeline holds besides chapters: facts,
// and the calendar (calendar_updated bumps the quests version). Keyed on the
// chapter count alone, an open timeline missed everything else.
export function TimelinePanel({ campaignId, refreshKey }: { campaignId: string; refreshKey: number | string }) {
  const calendar = useCalendarReading();
  const t = useT();
  const [rows, setRows] = useState<TimelineRow[] | null>(null);
  // A refused or failed read is shown in the server's words with a way to
  // ask again, never as "nothing here yet" (issue 140).
  const { loaded, loadError, settle } = useLoadStatus();
  const [reloads, setReloads] = useState(0);
  const [hidden, setHidden] = useState<Set<TimelineKind>>(new Set());

  useEffect(() => {
    let cancelled = false;
    readLoad<{ rows?: TimelineRow[] }>(t, fetch(`/api/campaigns/${campaignId}/timeline`), t("The timeline")).then((outcome) => {
      if (cancelled) {
        return;
      }
      settle(outcome);
      if (outcome.payload) {
        setRows(outcome.payload.rows ?? []);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [ campaignId, refreshKey, reloads, settle, t ]);
  if (rows === null && loadError) {

    return <LoadFailed error={loadError} onRetry={() => setReloads((current) => current + 1)} />;

  }

  if (rows === null) {
    return <PanelLoading label={t("Laying out the years...")} />;
  }
  const kinds = (Object.keys(KIND_KEYS) as TimelineKind[]).filter((kind) => kind !== "now" && rows.some((row) => row.kind === kind));
  const shown = rows.filter((row) => !hidden.has(row.kind));
  return (
    <div className="space-y-3">
      <SectionHead title={t("Timeline", { context: "timeline.title" })} glyph="tab-timeline" aside={shown.length > 1 ? shown.length - 1 : null} />
      {kinds.length ? (
        <div role="group" aria-label={t("Show on the line")} className="reveal flex flex-wrap items-center gap-1">
          {kinds.map((kind) => {
            const on = !hidden.has(kind);
            return (
              <button
                key={kind}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  setHidden((current) => {
                    const next = new Set(current);
                    if (next.has(kind)) {
                      next.delete(kind);
                    } else {
                      next.add(kind);
                    }
                    return next;
                  })
                }
                data-on={on ? "" : undefined}
                className="pk-pill pk-tap motion-press"
              >
                <GameIcon icon={{ kind: "glyph", key: KIND_GLYPH[kind] }} size="size-4" />
                {t(KIND_KEYS[kind])}
              </button>
            );
          })}
        </div>
      ) : null}
      {shown.length <= 1 ? (
        (loadError ? (
          <LoadFailed
            error={loadError}
            onRetry={() => setReloads((current) => current + 1)}
          />
        ) : loaded ? (
          <EmptyState
            size="sm"
            art="scrolls"
            title={t("Nothing has happened yet. The first closed chapter starts the line.")}
          />
        ) : null)
      ) : null}
      <ol className="stagger relative space-y-2 lg:before:absolute lg:before:bottom-0 lg:before:left-1/2 lg:before:top-0 lg:before:w-px lg:before:bg-gradient-to-b lg:before:from-amber-700/0 lg:before:via-amber-600/70 lg:before:to-amber-700/0">
        {shown.map((row, index) => {
          const left = index % 2 === 0;
          const title = row.kind === "now" ? t("Now") : t(row.title);
          const when = row.when ? translateCalendarDate(t, row.when, calendar) : "";
          const detail = row.detail === row.when ? "" : row.kind === "now" && row.detail ? translateCalendarDate(t, row.detail, calendar) : row.kind === "fact" ? newsWords(t, row.detail) : row.detail;
          return (
            <li key={row.id} className={cn("lg:flex", left ? "lg:justify-start lg:pr-[52%]" : "lg:justify-end lg:pl-[52%]")}>
              <article
                className={cn(
                  "panel w-full rounded-lg px-2.5 py-2",
                  KIND_TONE[row.kind],
                  row.kind === "now" && "lg:w-auto lg:mx-auto",
                )}
              >
                <p className="flex items-center gap-1.5 text-xs font-medium">
                  <GameIcon icon={{ kind: "glyph", key: KIND_GLYPH[row.kind] }} size="size-5" className="shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{title}</span>
                  {when ? <span className="text-[11px] font-normal text-stone-500">{when}</span> : null}
                  {row.secret ? <span className="text-[11px] font-normal text-violet-300">{t("GM")}</span> : null}
                </p>
                {detail ? <p className="reveal mt-0.5 text-xs leading-5 text-stone-400">{detail}</p> : null}
              </article>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
