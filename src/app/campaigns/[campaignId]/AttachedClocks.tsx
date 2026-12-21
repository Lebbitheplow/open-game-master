"use client";

import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import type { ClockPayload } from "@/lib/db/story-views";
import type { StoryClock } from "@/lib/story/clocks-logic";
import { ClockFace } from "./ClockFace";
import { StoryClocksPanel } from "./StoryClocksPanel";
import type { ClockAttachFilter } from "./StoryClockForm";

// A faction's or a quest's clocks, shown on its row in the Factions and
// Quests panels for whoever steers the story: the small faces at a glance,
// and the whole clock list for that row (move, edit, add) one tap away.

// One read of the clocks for a whole panel, so a list of twenty factions
// asks the server once. Null while it reads, or where it may not.
export function useStoryClocks(campaignId: string, refreshKey: number, enabled: boolean): StoryClock[] | null {
  const [clocks, setClocks] = useState<StoryClock[] | null>(null);
  const offered = hostOffers(useCapabilities(), "storyPrep");
  useEffect(() => {
    if (!enabled || !offered) return;
    let cancelled = false;
    void fetch(`/api/campaigns/${campaignId}/dm/clocks`)
      .then((response) => (response.ok ? (response.json() as Promise<ClockPayload>) : null))
      .then((payload) => {
        if (!cancelled && payload) setClocks(payload.clocks);
      })
      .catch(() => {
        // The row simply shows no clocks; the Clocks tab says what failed.
      });
    return () => {
      cancelled = true;
    };
  }, [campaignId, refreshKey, enabled, offered]);
  return enabled && offered ? clocks : null;
}

export function AttachedClocks({
  campaignId,
  clocks,
  filter,
  name,
  workshop = false,
  refreshKey,
  onChanged,
}: {
  campaignId: string;
  clocks: StoryClock[];
  filter: ClockAttachFilter;
  // The faction's or quest's name, for the button's accessible name.
  name: string;
  workshop?: boolean;
  refreshKey: number;
  onChanged: () => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const own = clocks.filter((clock) => clock.attachKind === filter.kind && clock.attachId === filter.id);
  return (
    <div className="mt-1.5" data-attached-clocks={filter.id}>
      <button
        type="button"
        onClick={() => {
          if (open) onChanged();
          setOpen((current) => !current);
        }}
        aria-expanded={open}
        aria-label={t("Clocks for {name}", { name })}
        className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-md text-[11px] text-stone-400 hover:text-amber-200"
      >
        {open ? <ChevronDown className="size-3.5" aria-hidden="true" /> : <ChevronRight className="size-3.5" aria-hidden="true" />}
        {own.length ? (
          own.map((clock) => (
            <span key={clock.id} className="flex items-center gap-1">
              <ClockFace segments={clock.segments} filled={clock.filled} size={22} label={t("{name}: {filled} of {segments} filled", { name: clock.name, filled: clock.filled, segments: clock.segments })} />
              <span className="max-w-[9rem] truncate">{clock.name}</span>
            </span>
          ))
        ) : (
          <span>{t("No clock. Add one")}</span>
        )}
      </button>
      {open ? (
        <div className="reveal mt-1 border-l border-amber-500/20 pl-2">
          <StoryClocksPanel campaignId={campaignId} filter={filter} workshop={workshop} compact refreshKey={refreshKey} />
        </div>
      ) : null}
    </div>
  );
}
