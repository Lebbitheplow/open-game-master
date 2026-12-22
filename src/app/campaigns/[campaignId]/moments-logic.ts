// The words of the rest by the fire (Moments.tsx RestMoment): what a rest
// gave each hero, in the reader's language. Pure, for
// scripts/test-moments-logic.mjs. The audit log keeps its English reason;
// `reasonWords` is the table's own translation of it (MessageParts.tsx
// translateAuditReason), passed in so this file stays free of the chat's
// components.

import type { AuditEntry } from "@/app/campaigns/[campaignId]/useCampaignStream";
import { effectiveMaxHp } from "@/lib/dm/condition-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";

type T = (key: string, vars?: Record<string, string | number>) => string;

export function restLine(
  entry: Pick<AuditEntry, "kind" | "delta" | "reason">,
  sheet: CharacterSheet | undefined,
  t: T,
  reasonWords: (reason: string) => string = (reason) => reason,
): string {
  if (entry.kind === "rest_long") {
    return t("fully restored");
  }
  const hp = typeof entry.delta.currentHp === "number" ? entry.delta.currentHp : null;
  if (hp !== null && sheet) {
    return t("{hp}/{max} hit points", { hp, max: effectiveMaxHp(sheet) });
  }
  return entry.reason ? reasonWords(entry.reason) : t("rested");
}
