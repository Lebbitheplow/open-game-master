"use client";

import { Brush } from "lucide-react";
import { PaintPanel, usePaintJobs } from "@/app/workshop/world/PaintJobs";
import type { CodexKind } from "@/lib/codex/codex-logic";
import { useT } from "@/lib/locale";
import { KitButton } from "./PanelKit";

// "Paint from this entry" on a Codex person or place that has no picture of
// its own, for whoever runs the story on a table with pictures on. It is the
// Lore panel's Paint (src/app/workshop/lore/LorePaint.tsx) on the entry's
// WorldForge record: a job the server keeps from queued to the GM's
// decision, so a reload finds it where it was, a failure says why and offers
// Retry, and the finished picture waits until it is kept. Painted from what
// the party may read of them (src/lib/codex/codex.ts codexPictureWords),
// never the GM's notes: kept, it is the face or the picture every seat's
// Codex, the board and the Cast show.
export function CodexPaint({
  campaignId,
  entry,
  onPictureChanged,
}: {
  campaignId: string;
  entry: { kind: CodexKind; id: string; name: string };
  onPictureChanged: () => void;
}) {
  const t = useT();
  const shelf = entry.kind === "person" ? "npc" : "location";
  const paint = usePaintJobs(campaignId, `${shelf}:${entry.id}`, "", onPictureChanged, "codex");
  const working = paint.running !== null;
  return (
    <div className="reveal space-y-2 pt-1" data-testid="codex-paint">
      <KitButton
        className="min-h-10"
        busy={paint.busy === "paint"}
        disabled={paint.busy !== null || working}
        onClick={() => void paint.start()}
        data-testid="codex-paint-start"
      >
        {paint.busy === "paint" ? null : <Brush className="size-3.5" aria-hidden="true" />}
        {working ? t("Painting...") : t("Paint from this entry")}
      </KitButton>
      <p className="text-[11px] leading-4 text-stone-500">
        {entry.kind === "person"
          ? t("Painted from what the party knows of them, in the table's art style, and kept as their portrait. Secrets and your notes are left out, and the party sees it only after you keep it.")
          : t("Painted from what the party knows of it, in the table's art style, and kept as its picture. Secrets and your notes are left out, and the party sees it only after you keep it.")}
      </p>
      <PaintPanel entity={{ shelf, portrait: "", name: entry.name }} paint={paint} canPaint />
    </div>
  );
}
