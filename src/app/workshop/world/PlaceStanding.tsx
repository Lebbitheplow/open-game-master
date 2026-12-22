"use client";

import { PlaceHistory, PlaceStateChip } from "@/app/campaigns/[campaignId]/PlaceStateChip";
import { placeStateOf, usePlaceStates } from "@/app/campaigns/[campaignId]/usePlaceStates";
import { NpcLately, useWorldNews } from "@/app/campaigns/[campaignId]/WorldNewsPanel";
import { lately } from "@/lib/world/news-logic";
import { useT } from "@/lib/locale";

// What has happened to a place at this table (held, besieged, razed and so
// on) and the latest news of it, on the place's own World page: a burned
// town read as it was written there. The same chip the region map and the
// place card use, read from the same routes, which answer each seat with
// what it may see. The World tab is the story's seat, so a state the party
// has not heard shows here marked "Only you know this", as it does on the
// map. Nothing in a workshop, where no table has played.
export function PlaceStanding({ campaignId, placeId, names, refreshKey }: { campaignId: string; placeId: string; names: string[]; refreshKey: number }) {
  const t = useT();
  const record = placeStateOf(usePlaceStates(campaignId, refreshKey), placeId);
  const news = useWorldNews(campaignId, refreshKey);
  if (!record && !lately(news?.items ?? [], names).length) return null;
  return (
    <section className="flex flex-col gap-1" aria-label={t("What has happened here")} data-testid="world-place-standing">
      {record?.state ? <PlaceStateChip state={record.state} /> : null}
      {record ? <PlaceHistory history={record.history} /> : null}
      <NpcLately items={news?.items} names={names} />
    </section>
  );
}
