"use client";

import { useCallback, useEffect, useState } from "react";
import { placeStateLabel } from "./PlaceStateChip";
import { ChevronDown, ChevronRight, Minus, Pencil, Plus, Trash2 } from "lucide-react";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { SectionHead } from "@/components/ui/SectionHead";
import { EmptyState } from "@/components/EmptyState";
import { cn } from "@/lib/cn";
import { readLoad, readWrite, useLoadStatus } from "@/lib/load-state";
import { useT } from "@/lib/locale";
import type { ClockPayload } from "@/lib/db/story-views";
import { type StoryClock } from "@/lib/story/clocks-logic";
import { ClockFace } from "./ClockFace";
import { ClockForm, type ClockAttachFilter } from "./StoryClockForm";
import { KitButton, LoadFailed, PanelError, PanelLoading, panelRow } from "./PanelKit";

// Progress clocks, for whoever steers the story: in a campaign's Story tab,
// under a faction or a quest (filtered to theirs), and beside the workshop's
// Storyboard. Every move here goes through the same engine as the
// storyteller's (src/lib/dm/story-progress.ts), so a clock the GM fills
// raises the same notice and the same planned moment.

type T = ReturnType<typeof useT>;

export function moverWord(t: T, by: StoryClock["history"][number]["by"]): string {
  return by === "time" ? t("Time passing") : by === "storyteller" ? t("The storyteller") : t("You");
}

export function StoryClocksPanel({
  campaignId,
  refreshKey = 0,
  filter,
  workshop = false,
  compact = false,
}: {
  campaignId: string;
  refreshKey?: number;
  // Only the clocks of one faction or quest, and new ones made for it.
  filter?: ClockAttachFilter;
  workshop?: boolean;
  // Inside another panel: no heading of its own, a quieter empty state.
  compact?: boolean;
}) {
  const t = useT();
  const [data, setData] = useState<ClockPayload | null>(null);
  const { loadError, settle } = useLoadStatus();
  const [reload, setReload] = useState(0);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => setReload((current) => current + 1), []);

  useEffect(() => {
    let cancelled = false;
    void readLoad<ClockPayload>(t, fetch(`/api/campaigns/${campaignId}/dm/clocks`), t("The clocks")).then((outcome) => {
      if (cancelled) return;
      settle(outcome);
      if (outcome.payload) setData(outcome.payload);
    });
    return () => {
      cancelled = true;
    };
  }, [campaignId, refreshKey, reload, settle, t]);

  async function move(clock: StoryClock, by: number) {
    setBusy(clock.id);
    setError("");
    try {
      const sent = await readWrite(t,
        fetch(`/api/campaigns/${campaignId}/dm/clocks/${clock.id}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ by }),
        }),
        t("That clock could not be moved."),
      );
      if (sent.error !== null) {
        setError(sent.error);
        if (sent.unanswered) load();
        return;
      }
      const moved = (sent.payload as { clock?: StoryClock } | null)?.clock;
      if (moved) {
        setData((current) => (current ? { ...current, clocks: current.clocks.map((entry) => (entry.id === moved.id ? moved : entry)) } : current));
      } else {
        load();
      }
    } finally {
      setBusy(null);
    }
  }

  async function remove(clock: StoryClock) {
    if (!(await appConfirm(t("Delete the clock \"{name}\" and its history?", { name: clock.name }), { actionLabel: t("Delete"), tone: "danger" }))) {
      return;
    }
    setError("");
    const sent = await readWrite(t, fetch(`/api/campaigns/${campaignId}/dm/clocks/${clock.id}`, { method: "DELETE" }), t("That clock could not be deleted."));
    if (sent.error !== null) setError(sent.error);
    load();
  }

  if (!data) {
    return loadError ? <LoadFailed error={loadError} onRetry={load} /> : <PanelLoading label={t("Reading the clocks...")} rows={2} />;
  }
  const clocks = filter ? data.clocks.filter((clock) => clock.attachKind === filter.kind && clock.attachId === filter.id) : data.clocks;
  const nameOf = (clock: StoryClock) =>
    clock.attachKind === "threat" ? "" : data.attach[clock.attachKind].find((entry) => entry.id === clock.attachId)?.name ?? "";

  return (
    <div className="space-y-2" data-story-clocks="">
      {compact ? null : (
        <SectionHead
          title={t("Clocks")}
          glyph="cue-gong"
          aside={
            !adding ? (
              <KitButton onClick={() => setAdding(true)}>
                <Plus className="size-3.5" /> {t("New clock")}
              </KitButton>
            ) : null
          }
        />
      )}
      {compact ? null : (
        <p className="text-[11px] leading-snug text-stone-500">
          {t("A clock fills one segment at a time as a faction, a quest or a threat moves on. When it fills, what you wrote happens: you get a notice and the storyteller gets it as a moment to play.")}
        </p>
      )}
      {adding ? (
        <ClockForm
          campaignId={campaignId}
          attach={data.attach}
          filter={filter}
          workshop={workshop}
          onDone={(saved) => {
            setAdding(false);
            if (saved) load();
          }}
        />
      ) : null}
      {error ? <PanelError className="text-[11px]">{error}</PanelError> : null}
      {!clocks.length && !adding ? (
        compact ? (
          <p className="text-[11px] text-stone-500">{t("No clock yet.")}</p>
        ) : (
          <EmptyState size="sm" art="scrolls" title={t("No clocks yet. Make one for a plan someone is working on, and watch it fill.")} />
        )
      ) : null}
      <ul className="stagger space-y-1.5">
        {clocks.map((clock) =>
          editing === clock.id ? (
            <li key={clock.id} className="reveal">
              <ClockForm
                campaignId={campaignId}
                attach={data.attach}
                filter={filter}
                workshop={workshop}
                clock={clock}
                onDone={(saved) => {
                  setEditing(null);
                  if (saved) load();
                }}
              />
            </li>
          ) : (
            <ClockRow
              key={clock.id}
              clock={clock}
              belongsTo={filter ? "" : nameOf(clock)}
              busy={busy === clock.id}
              onMove={(by) => void move(clock, by)}
              onEdit={() => setEditing(clock.id)}
              onRemove={() => void remove(clock)}
            />
          ),
        )}
      </ul>
      {compact && !adding ? (
        <KitButton onClick={() => setAdding(true)}>
          <Plus className="size-3.5" /> {t("New clock")}
        </KitButton>
      ) : null}
    </div>
  );
}

function ClockRow({
  clock,
  belongsTo,
  busy,
  onMove,
  onEdit,
  onRemove,
}: {
  clock: StoryClock;
  belongsTo: string;
  busy: boolean;
  onMove: (by: number) => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const full = clock.filled >= clock.segments;
  return (
    <li className={cn(panelRow, full && "border-red-400/40")} data-clock-row={clock.id}>
      <div className="flex items-start gap-2.5">
        <ClockFace
          segments={clock.segments}
          filled={clock.filled}
          label={t("{name}: {filled} of {segments} filled", { name: clock.name, filled: clock.filled, segments: clock.segments })}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-sm font-medium leading-5 text-stone-100">{clock.name}</span>
            <span key={clock.filled} className="count-pop text-[11px] tabular-nums text-stone-400" aria-hidden="true">
              {clock.filled}/{clock.segments}
            </span>
            {full ? <span className="live-in text-[11px] font-semibold text-red-300">{t("Full")}</span> : null}
          </div>
          {belongsTo ? <p className="text-[11px] text-stone-400">{t("For {name}", { name: belongsTo })}</p> : null}
          <p className="text-xs leading-snug text-stone-300">
            <span className="text-stone-500">{t("When it fills:")}</span> {clock.fills}
          </p>
          {clock.placeEffect ? (
            <p className="text-[11px] text-amber-200/90" data-clock-place-effect="">
              {t("Then {place}: {state}", {
                place: clock.placeEffect.place,
                state: placeStateLabel(t, { kind: clock.placeEffect.state, factionName: clock.placeEffect.faction }),
              })}
            </p>
          ) : null}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <KitButton
          disabled={busy || clock.filled <= 0}
          onClick={() => onMove(-1)}
          aria-label={t("Set \"{name}\" back one segment", { name: clock.name })}
          className="min-h-10 min-w-10 justify-center"
        >
          <Minus className="size-4" />
        </KitButton>
        <KitButton
          tone="primary"
          disabled={busy || full}
          busy={busy}
          onClick={() => onMove(1)}
          aria-label={t("Move \"{name}\" on one segment", { name: clock.name })}
          className="min-h-10 min-w-10 justify-center"
        >
          {busy ? null : <Plus className="size-4" />}
        </KitButton>
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          aria-expanded={open}
          className="ml-1 flex min-h-10 items-center gap-1 rounded-md px-1.5 text-[11px] text-stone-400 hover:text-amber-200"
        >
          {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
          {t("History ({count})", { count: clock.history.length })}
        </button>
        <span className="ml-auto flex gap-1">
          <KitButton tone="icon" always onClick={onEdit} aria-label={t("Edit the clock \"{name}\"", { name: clock.name })} className="min-h-10 min-w-10 justify-center">
            <Pencil className="size-3.5" />
          </KitButton>
          <KitButton tone="iconDanger" always onClick={onRemove} aria-label={t("Delete the clock \"{name}\"", { name: clock.name })} className="min-h-10 min-w-10 justify-center">
            <Trash2 className="size-3.5" />
          </KitButton>
        </span>
      </div>
      {open ? (
        <ol className="reveal mt-1.5 space-y-0.5 border-t border-stone-700/50 pt-1.5 text-[11px] text-stone-400">
          {clock.history.length ? (
            [...clock.history].reverse().map((tick, index) => (
              <li key={`${tick.at}-${index}`} className="flex gap-2">
                <span className="tabular-nums text-stone-500">{tick.delta > 0 ? `+${tick.delta}` : tick.delta}</span>
                <span className="tabular-nums">{tick.filled}/{clock.segments}</span>
                <span className="text-stone-300">{moverWord(t, tick.by)}</span>
                {tick.reason ? <span className="min-w-0 flex-1 truncate">{tick.reason}</span> : null}
              </li>
            ))
          ) : (
            <li>{t("It has not moved yet.")}</li>
          )}
        </ol>
      ) : null}
    </li>
  );
}
