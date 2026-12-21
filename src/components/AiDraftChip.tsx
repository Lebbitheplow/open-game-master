"use client";

import { useT } from "@/lib/locale";

// Marks an entry a GM's own AI client drafted over MCP
// (src/lib/agents/ai-draft-logic.ts), wherever the entry is listed, so the
// GM knows to read it through before it reaches a table.
export function AiDraftChip() {
  const t = useT();
  return (
    <span
      className="reveal rounded-sm border border-sky-500/40 bg-sky-500/10 px-1.5 py-0.5 font-display text-[10px] tracking-wider text-sky-300"
      title={t("Drafted by your own AI client. Read it through before you use it.")}
      data-testid="ai-draft-chip"
    >
      {t("AI draft")}
    </span>
  );
}
