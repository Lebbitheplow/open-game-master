"use client";

import { Brush } from "lucide-react";
import { KitButton } from "@/app/campaigns/[campaignId]/PanelKit";
import { PaintPanel, usePaintJobs } from "@/app/workshop/world/PaintJobs";
import type { LoreEntryView } from "@/app/workshop/lore/types";
import { useT } from "@/lib/locale";

// "Paint from this entry", under an opened entry in the table's Lore panel
// for whoever writes the lore, on a table with pictures on. It is
// WorldForge's Paint on the entry (src/lib/dm/world-ai.ts paintEntry): a job
// the server keeps from queued to the GM's decision, so a reload finds it
// where it was, a failure says why and offers Retry, and the finished picture
// waits beside the entry's own until it is kept. The party sees a picture
// only once it is kept, and it is painted from the words they may read.
export function LorePaint({
  campaignId,
  entry,
  onPictureChanged,
}: {
  campaignId: string;
  entry: Pick<LoreEntryView, "id" | "title" | "imagePath">;
  onPictureChanged: () => void;
}) {
  const t = useT();
  const paint = usePaintJobs(campaignId, `lore:${entry.id}`, entry.imagePath, onPictureChanged);
  const working = paint.running !== null;
  return (
    <div className="space-y-2" data-testid="lore-paint">
      <div className="flex flex-wrap items-center gap-1.5">
        <KitButton
          tone="secondary"
          busy={paint.busy === "paint"}
          disabled={paint.busy !== null || working}
          onClick={() => void paint.start()}
          data-testid="lore-paint-start"
        >
          {paint.busy === "paint" ? null : <Brush className="size-3.5" aria-hidden="true" />}
          {working ? t("Painting...") : entry.imagePath ? t("Paint a new picture from this entry") : t("Paint from this entry")}
        </KitButton>
      </div>
      <p className="text-[11px] leading-4 text-stone-500">
        {t("Painted from what the entry says, in the table's art style. Secret passages are left out, and the party sees the picture only after you keep it.")}
      </p>
      <PaintPanel entity={{ shelf: "lore", portrait: entry.imagePath, name: entry.title }} paint={paint} canPaint />
    </div>
  );
}
