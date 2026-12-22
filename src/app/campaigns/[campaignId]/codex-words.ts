"use client";

import { useT, useTp } from "@/lib/locale";
import type { CodexUnit } from "@/lib/codex/codex-logic";

// How the codex words its spans: "Session 4", "3 sessions", or chapters at a
// table that has never ended a session (src/lib/codex/codex-logic.ts).
export function useSpanWords() {
  const t = useT();
  const tp = useTp();
  return {
    span: (unit: CodexUnit, n: number) => (unit === "session" ? t("Session {n}", { n }) : t("Chapter {n}", { n })),
    spans: (unit: CodexUnit, count: number) =>
      unit === "session" ? tp("{count} session", "{count} sessions", { count }) : tp("{count} chapter", "{count} chapters", { count }),
  };
}

// A rename everywhere just made, offered for an undo.
export type RenameDone = { id: string; from: string; to: string; total: number };
