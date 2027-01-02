import type { CharacterSheet } from "@/lib/schemas/sheet";

// The two refusals sendOwed writes itself (the server's own error text rides
// through as it came): matched by identity at the render site and said in
// the reader's language there (the engineRefusalKey pattern,
// src/lib/battlemap/hand-core.ts). Values stay the English the route's
// callers have always read.
const REFUSED = "The pick was refused.";
const UNREACHABLE = "Could not reach the server.";

// A refusal as the reader reads it: the sheet's own two words in the
// reader's language, a server error as the server said it.
export function owedRefusalWords(t: (key: string, vars?: Record<string, string | number> & { context?: string }) => string, refusal: string): string {
  return refusal === REFUSED
    ? t("The pick was refused.")
    : refusal === UNREACHABLE
      ? t("Could not reach the server.", { context: "sheet.owed.unreachable" })
      : refusal;
}

// An owed choice sent to the sheet (POST /sheet/owed); null once it is kept,
// else what refused it.
export async function sendOwed(sheet: CharacterSheet, body: Record<string, unknown>): Promise<string | null> {
  try {
    const response = await fetch(`/api/campaigns/${sheet.campaignId}/sheet/owed`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ characterId: sheet.id, ...body }),
    });
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      return data.error || REFUSED;
    }
    return null;
  } catch {
    return UNREACHABLE;
  }
}
