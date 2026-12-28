"use client";

import { BookmarkCheck, BookmarkPlus, BookOpen, ChevronDown } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { KitButton } from "@/app/campaigns/[campaignId]/PanelKit";
import { romanNumeral } from "@/lib/dm/arc-logic";
import { chapterBand, eventFromChapter, type BandChapter, type ChapterBandRow } from "@/lib/worldforge/chapter-band";
import type { WorldEvent } from "@/lib/worldforge/model";
import type { WorldApi, WorldState } from "./useWorld";
import { useT, useTp } from "@/lib/locale";

// The campaign's story under its world's history (chapter-band.ts): at a
// table, the closed chapters in play order, after the world's events. Only
// the World tab draws this, and only whoever runs the story has that tab, so
// everyone who sees a chapter here may keep it as an event. A workshop has no
// chapters and never mounts it.
// `refreshKey` changes when a chapter closes, gets its summary or is rewound.
// `onOpenChapter` turns to the Story tab with that chapter open, on a table
// whose layout can turn to it.
export function TimelineChapters({ campaignId, api, world, onOpenEvent, onOpenChapter, refreshKey }: { campaignId: string; api: WorldApi; world: WorldState; onOpenEvent: (event: WorldEvent) => void; onOpenChapter?: (chapterId: string) => void; refreshKey?: string }) {
  const t = useT();
  const tp = useTp();
  const { doc } = world;
  const [chapters, setChapters] = useState<BandChapter[]>([]);
  const [owed, setOwed] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [keeping, setKeeping] = useState<string | null>(null);

  // The whole list, summaries and all, as the story panel reads it.
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/campaigns/${campaignId}/chapters`)
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { chapters?: unknown; summariesOwed?: unknown } | null) => {
        if (cancelled || !Array.isArray(payload?.chapters)) return;
        setChapters(payload.chapters as BandChapter[]);
        setOwed(Array.isArray(payload.summariesOwed) ? (payload.summariesOwed as string[]) : []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [campaignId, refreshKey]);

  const rows = useMemo(() => chapterBand(chapters, doc.events, owed), [chapters, doc.events, owed]);
  if (rows.length === 0) return null;

  const nameOf = (row: ChapterBandRow) => row.title || t("Chapter {n}", { n: row.index });
  async function keep(row: ChapterBandRow) {
    if (keeping) return;
    setKeeping(row.id);
    const event = eventFromChapter(row, doc.calendars[0]?.id ?? "", t("Chapter {n}", { n: row.index }));
    const saved = await api.patch({ events: [...doc.events, event] });
    setKeeping(null);
    if (saved) onOpenEvent(event);
  }

  return (
    <section className="flex flex-col gap-2" aria-label={t("This campaign's chapters")} data-testid="timeline-chapters">
      <h3 className="eyebrow text-[10px] text-amber-400/80">{tp("{count} chapter of this campaign", "{count} chapters of this campaign", { count: rows.length })}</h3>
      <p className="text-[11px] text-stone-500">
        {t("The story as this table played it, in order, each chapter under the day it closed on. That day is the table clock's, so a chapter is not placed among the world's years. Keep one as an event to write it into the world's history.")}
      </p>
      <ol className="relative flex flex-col gap-2 border-l border-dashed border-amber-500/25 pl-5">
        {rows.map((row) => {
          const shown = open === row.id;
          const kept = row.keptAs ? doc.events.find((event) => event.id === row.keptAs) : undefined;
          return (
            <li key={row.id} className="relative" data-chapter={row.index}>
              <span className="absolute -left-[1.62rem] top-3.5 size-2.5 rotate-45 border border-amber-400/70 bg-stone-950" aria-hidden="true" />
              <div className="panel rounded-lg p-2.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                  <button
                    type="button"
                    aria-expanded={shown}
                    disabled={!row.summary}
                    onClick={() => setOpen(shown ? null : row.id)}
                    className="min-w-0 flex-1 basis-48 text-left motion-press"
                  >
                    {row.when ? <span className="block font-display text-sm text-amber-200">{row.when}</span> : null}
                    <span className="text-sm text-stone-100">
                      {row.index}. {nameOf(row)}
                    </span>{" "}
                    {/* The act and the mark stay on one line together. */}
                    <span className="whitespace-nowrap">
                      {row.act !== null ? <span className="text-[10px] uppercase tracking-[0.12em] text-stone-500">{t("Act {act}", { act: romanNumeral(row.act) })}</span> : null}
                      {row.summary ? <ChevronDown className={cn("ml-1.5 inline size-3.5 align-[-0.15em] text-stone-500 transition-transform", shown && "rotate-180")} aria-hidden="true" /> : null}
                    </span>
                  </button>
                  {kept ? (
                    <KitButton tone="link" className="shrink-0" onClick={() => onOpenEvent(kept)} title={t("Open the event this chapter was kept as")}>
                      <BookmarkCheck className="size-3.5" /> {t("Kept as an event")}
                    </KitButton>
                  ) : (
                    <KitButton tone="small" className="shrink-0" onClick={() => void keep(row)} disabled={keeping !== null || row.owed} busy={keeping === row.id} title={row.owed ? t("This chapter's summary is still being written. It can be kept once it is there.") : t("Write a draft event from this chapter's title and summary, then edit it")}>
                      <BookmarkPlus className="size-3.5" /> {t("Keep as an event")}
                    </KitButton>
                  )}
                  {onOpenChapter ? <OpenChapterButton onOpen={() => onOpenChapter(row.id)} /> : null}
                </div>
                {shown && row.summary ? <p className="mt-1.5 whitespace-pre-wrap text-sm text-stone-300">{row.summary}</p> : null}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// The way from a chapter on the Timeline to the same chapter in the Story
// tab, where its highlights are and where it is edited or rewound to.
function OpenChapterButton({ onOpen }: { onOpen: () => void }) {
  const t = useT();
  return (
    <KitButton tone="small" className="shrink-0" onClick={onOpen} title={t("Open this chapter in Story, with its highlights and its summary")} data-testid="timeline-open-chapter">
      <BookOpen className="size-3.5" /> {t("Open in Story")}
    </KitButton>
  );
}
