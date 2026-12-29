"use client";

import { BookmarkCheck, BookmarkPlus, Check, ChevronDown, Link2, X, BookOpen } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { KitButton } from "@/app/campaigns/[campaignId]/PanelKit";
import { romanNumeral } from "@/lib/dm/arc-logic";
import { ui } from "@/lib/ui";
import { Select } from "@/components/ui/Select";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { chapterBand, eventFromChapter, type BandChapter, type ChapterBandRow } from "@/lib/worldforge/chapter-band";
import { chapterWhen, placeChapters, worldYearOf, type ClockYears, type DatedChapter } from "@/lib/worldforge/chapter-dates";
import { formatYear } from "@/lib/worldforge/time";
import type { WorldEvent, YearValue } from "@/lib/worldforge/model";
import type { WorldApi, WorldState } from "./useWorld";
import { useT, useTp } from "@/lib/locale";

// The campaign's story on its world's Timeline, at a table. Only the World
// tab draws this, and only whoever runs the story has that tab, so everyone
// who sees a chapter here may keep it as an event. A workshop has no
// chapters and never asks.
//
// Where each chapter goes is chapter-dates.ts's to say: among the world's
// events at its year once the campaign has said how its clock's years read
// in one of the world's calendars, and otherwise in the band after them
// (chapter-band.ts).

// What /world/clock-years answers (its route).
type ClockAnswer = { clockYears: ClockYears | null; year: number; chapterYears: Record<string, number> };

export type TimelineStory = {
  // Chapters that stand among the events, and those that keep the band.
  placed: DatedChapter[];
  band: ChapterBandRow[];
  // The clock-to-calendar setting; null where the host has none to give (an
  // older host, a workshop), and the control is then not drawn.
  clock: ClockAnswer | null;
  setClockYears: (calendarId: string, worldYear: number) => Promise<boolean>;
  clearClockYears: () => Promise<boolean>;
  keeping: string | null;
  keep: (row: ChapterBandRow) => Promise<void>;
};

// `campaignId` is undefined in a workshop: nothing is asked and nothing is
// drawn. `refreshKey` changes when a chapter closes, gets its summary or is
// rewound.
export function useTimelineStory({ campaignId, api, world, onOpenEvent, refreshKey }: { campaignId?: string; api: WorldApi; world: WorldState; onOpenEvent: (event: WorldEvent) => void; refreshKey?: string }): TimelineStory {
  const t = useT();
  const { doc } = world;
  const offersDates = hostOffers(useCapabilities(), "chapterDates");
  const [chapters, setChapters] = useState<BandChapter[]>([]);
  const [owed, setOwed] = useState<string[]>([]);
  const [clock, setClock] = useState<ClockAnswer | null>(null);
  const [keeping, setKeeping] = useState<string | null>(null);

  // The whole list, summaries and all, as the story panel reads it.
  useEffect(() => {
    if (!campaignId) return;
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

  // The clock's years, asked again when a chapter closes (it has a year
  // then). A host that cannot answer leaves every chapter in the band.
  const calendarIds = doc.calendars.map((calendar) => calendar.id).join(" ");
  useEffect(() => {
    if (!campaignId || !offersDates) return;
    let cancelled = false;
    fetch(`/api/campaigns/${campaignId}/world/clock-years`)
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: ClockAnswer | null) => {
        if (!cancelled) setClock(payload && typeof payload.year === "number" ? payload : null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // A calendar removed or added changes what the setting reads as.
  }, [campaignId, offersDates, refreshKey, calendarIds]);

  const send = useCallback(
    async (method: "PUT" | "DELETE", body?: unknown) => {
      if (!campaignId) return false;
      const response = await fetch(`/api/campaigns/${campaignId}/world/clock-years`, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
      if (!response?.ok) return false;
      setClock((await response.json()) as ClockAnswer);
      return true;
    },
    [campaignId],
  );
  const year = clock?.year ?? 0;
  const setClockYears = useCallback((calendarId: string, worldYear: number) => send("PUT", { calendarId, clockYear: year, worldYear }), [send, year]);
  const clearClockYears = useCallback(() => send("DELETE"), [send]);

  const rows = useMemo(() => (campaignId ? chapterBand(chapters, doc.events, owed) : []), [campaignId, chapters, doc.events, owed]);
  const { placed, band } = useMemo(() => placeChapters(rows, clock?.chapterYears ?? {}, clock?.clockYears ?? null, doc.calendars), [rows, clock, doc.calendars]);

  async function keep(row: ChapterBandRow) {
    if (keeping) return;
    setKeeping(row.id);
    // Under its year in the world's calendar when it has one.
    const when = chapterWhen(row, clock?.chapterYears ?? {}, clock?.clockYears ?? null, doc.calendars);
    const event = eventFromChapter(row, doc.calendars[0]?.id ?? "", t("Chapter {n}", { n: row.index }), when);
    const saved = await api.patch({ events: [...doc.events, event] });
    setKeeping(null);
    if (saved) onOpenEvent(event);
  }

  return { placed, band, clock, setClockYears, clearClockYears, keeping, keep };
}

// How the table clock's years read in the world's calendars: one sentence,
// and the form that changes it. Drawn under the calendars, at a table.
export function ClockYearsLine({ story, world }: { story: TimelineStory; world: WorldState }) {
  const t = useT();
  const { doc } = world;
  const { clock } = story;
  const [editing, setEditing] = useState(false);
  const [calendarId, setCalendarId] = useState("");
  const [worldYear, setWorldYear] = useState("");
  const [busy, setBusy] = useState(false);
  if (!clock) return null;
  const setting = clock.clockYears;

  function open() {
    setCalendarId(setting?.calendarId ?? doc.calendars[0]?.id ?? "");
    setWorldYear(setting ? String(clock!.year + setting.shift) : "");
    setEditing(true);
  }
  async function settle(action: () => Promise<boolean>) {
    setBusy(true);
    const done = await action();
    setBusy(false);
    if (done) setEditing(false);
  }
  const typed = worldYear.trim() === "" ? NaN : Math.round(Number(worldYear));

  if (editing) {
    return (
      <form
        className="panel motion-pop flex flex-col gap-2 rounded-lg p-3"
        data-testid="clock-years-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (Number.isFinite(typed) && calendarId) void settle(() => story.setClockYears(calendarId, typed));
        }}
      >
        <p className="text-sm text-stone-200">{t("Which year of the world is year {year} on the table's clock?", { year: clock.year })}</p>
        <div className="grid gap-2 @lg:grid-cols-[8rem_12rem]">
          {/* eslint-disable-next-line jsx-a11y/no-autofocus -- the form opens because the game master just asked to tie the clock */}
          <input className={ui.input} type="number" aria-label={t("Year in the world's calendar")} placeholder={t("Year")} value={worldYear} onChange={(change) => setWorldYear(change.target.value)} autoFocus />
          <Select label={t("Calendar")} value={calendarId} onChange={setCalendarId} options={doc.calendars.map((entry) => ({ value: entry.id, label: entry.abbrev || entry.name, hint: entry.name }))} />
        </div>
        <p className="text-[11px] text-stone-500">{t("Each chapter then stands among the world's events at the year it closed in. Nothing here moves the table's clock, and you can change or untie this at any time.")}</p>
        <div className="flex flex-wrap justify-end gap-1.5">
          {setting ? (
            <KitButton tone="small" className="mr-auto" disabled={busy} onClick={() => void settle(story.clearClockYears)}>
              {t("Untie the clock")}
            </KitButton>
          ) : null}
          <KitButton tone="small" onClick={() => setEditing(false)}>
            <X className="size-3.5" /> {t("Cancel")}
          </KitButton>
          <KitButton tone="primary" type="submit" disabled={busy || !Number.isFinite(typed) || !calendarId} busy={busy}>
            <Check className="size-3.5" /> {t("Save")}
          </KitButton>
        </div>
      </form>
    );
  }

  if (doc.calendars.length === 0) {
    return <p className="text-[11px] text-stone-500" data-testid="clock-years">{t("Add a calendar to place this campaign's chapters among the world's years.")}</p>;
  }
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-stone-500" data-testid="clock-years">
      {setting ? (
        <span>
          {t("Year {year} on the table's clock is {worldYear}. A chapter stands among the world's events at the year it closed in.", { year: clock.year, worldYear: formatYear(worldYearOf(clock.year, setting), doc.calendars).primary })}
        </span>
      ) : (
        <span>{t("The table's clock is not tied to the world's years, so this campaign's chapters stand after the world's events.")}</span>
      )}
      <KitButton tone="link" onClick={open}>
        <Link2 className="size-3.5" /> {setting ? t("Change") : t("Tie the clock to a calendar")}
      </KitButton>
    </p>
  );
}

// One chapter, on the line or in the band: its date, number and title, its
// act, its summary on a click, and the way to keep it as an event. `when`
// is its year in the world's calendar, for a chapter on the line.
// `onOpenChapter` turns to the Story tab with it open, on a table whose
// layout can turn to it.
export function ChapterCard({ row, when, story, world,  void })=>onOpenEvent, onOpenChapter }: { row: ChapterBandRow; when?: YearValue; story: TimelineStory; world: WorldState; onOpenEvent: (event: WorldEvent) => void; onOpenChapter?: (chapterId: string) => void })=> void }) {
  const t = useT();
  const { doc } = world;
  const [shown, setShown] = useState(false);
  const kept = row.keptAs ? doc.events.find((event) => event.id === row.keptAs) : undefined;
  const year = when ? formatYear(when, doc.calendars) : null;
  return (
    <div className={cn("panel rounded-lg p-2.5", year && "border-dashed")}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <button type="button" aria-expanded={shown} disabled={!row.summary} onClick={() => setShown(!shown)} className="min-w-0 flex-1 basis-48 text-left motion-press">
          {year ? (
            <span className="block">
              <span className="font-display text-sm text-amber-200">{year.primary}</span>
              {row.when ? <span className="ml-2 text-[11px] text-stone-500">{row.when}</span> : null}
            </span>
          ) : row.when ? (
            <span className="block font-display text-sm text-amber-200">{row.when}</span>
          ) : null}
          {year ? <span className="mr-1.5 text-[10px] uppercase tracking-[0.12em] text-amber-400/80">{t("Chapter")}</span> : null}
          <span className="text-sm text-stone-100">
            {row.index}. {row.title || t("Chapter {n}", { n: row.index })}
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
          <KitButton tone="small" className="shrink-0" onClick={() => void story.keep(row)} disabled={story.keeping !== null || row.owed} busy={story.keeping === row.id} title={row.owed ? t("This chapter's summary is still being written. It can be kept once it is there.") : t("Write a draft event from this chapter's title and summary, then edit it")}>
            <BookmarkPlus className="size-3.5" /> {t("Keep as an event")}
          </KitButton>
        )}
        {onOpenChapter ? <OpenChapterButton onOpen={() => onOpenChapter(row.id)} /> : null}
      </div>
      {year?.conversions ? <p className="text-[11px] text-stone-500">{year.conversions}</p> : null}
      {shown && row.summary ? <p className="mt-1.5 whitespace-pre-wrap text-sm text-stone-300">{row.summary}</p> : null}
    </div>
  );
}

// The band after the world's events: the chapters with no place among them,
// in play order.
 void })=>export function TimelineChapters({ story, world, onOpenEvent, onOpenChapter }: { story: TimelineStory; world: WorldState; onOpenEvent: (event: WorldEvent) => void; onOpenChapter?: (chapterId: string) => void })=> void }) {
  const t = useT();
  const tp = useTp();
  const rows = story.band;
  if (rows.length === 0) return null;
  return (
    <section className="flex flex-col gap-2" aria-label={t("This campaign's chapters")} data-testid="timeline-chapters">
      <h3 className="eyebrow text-[10px] text-amber-400/80">{tp("{count} chapter of this campaign", "{count} chapters of this campaign", { count: rows.length })}</h3>
      <p className="text-[11px] text-stone-500">
        {story.clock?.clockYears
          ? t("These chapters have no place among the world's years: they closed before the table clock's moment was kept with a chapter, or they are already kept as an event.")
          : t("The story as this table played it, in order, each chapter under the day it closed on. That day is the table clock's, so a chapter is not placed among the world's years. Keep one as an event to write it into the world's history.")}
      </p>
      <ol className="relative flex flex-col gap-2 border-l border-dashed border-amber-500/25 pl-5">
        {rows.map((row) => (
          <li key={row.id} className="relative" data-chapter={row.index}>
            <span className="absolute -left-[1.62rem] top-3.5 size-2.5 rotate-45 border border-amber-400/70 bg-stone-950" aria-hidden="true" />
            <ChapterCard row={row} story={story} world={world} onOpenEvent={onOpenEvent} onOpenChapter={onOpenChapter} />
          </li>
        ))}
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
