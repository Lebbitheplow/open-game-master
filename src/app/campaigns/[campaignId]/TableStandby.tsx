"use client";

import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";

// The standby screen the GM lowers (src/lib/dm/table-curtain.ts): over a
// player's board while the GM sets up, and over the whole TV view. A slow
// drift of light behind the words says the table is waiting, not frozen.
export function TableStandby({ title, full = false }: { title?: string; full?: boolean }) {
  const t = useT();
  return (
    <div
      role="status"
      aria-live="polite"
      data-table-standby=""
      className={cn("table-standby", full ? "fixed inset-0 z-[30]" : "absolute inset-0 z-30 rounded-lg")}
    >
      <div className="table-standby-glow" aria-hidden="true" />
      <div className="table-standby-card">
        {title ? <p className="table-standby-title">{title}</p> : null}
        <p className="table-standby-words">{t("The GM is setting the scene")}</p>
        <span className="table-standby-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
      </div>
    </div>
  );
}
