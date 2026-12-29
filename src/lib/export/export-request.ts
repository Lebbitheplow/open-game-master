import { z } from "zod";
import { capsFor, seesStorytellerSecrets, type MemberContext } from "@/lib/campaign-api";
import { campaignSessionSpans } from "@/lib/db/voice-transcript";
import type { ExportReader, ExportScope } from "@/lib/export/export-collect";
import { EXPORT_FORMATS, EXPORT_SECTION_IDS } from "@/lib/export/export-model";

// What an export request may ask for, checked at the door: a format, the
// sections, one session or the whole campaign, and the GM's copy, which only
// whoever steers the story is given.

export const exportBodySchema = z.object({
  format: z.enum(EXPORT_FORMATS),
  sections: z.array(z.enum(EXPORT_SECTION_IDS)).max(EXPORT_SECTION_IDS.length).optional(),
  session: z.number().int().min(1).max(100_000).nullable().optional(),
  copy: z.enum(["player", "gm"]).default("player"),
  // One session of the campaign data would be fights with no places to them.
}).refine((body) => body.format !== "json" || !body.session);

export function exportReaderFor(context: MemberContext, wantsGmCopy: boolean): ExportReader {
  const caps = capsFor(context);
  return {
    userId: context.user.id,
    // The GM's copy is the GM's side: not a lead's who plays unspoiled.
    steersStory: caps.secretStory,
    gmCopy: wantsGmCopy && caps.secretStory,
    storytellerSecrets: seesStorytellerSecrets(context),
    fullMap: caps.fullMap,
  };
}

// One session's span, or the whole campaign; null for a session the table
// has not had.
export function exportScopeFor(campaignId: string, session: number | null | undefined): ExportScope | null {
  if (!session) {
    return { kind: "campaign" };
  }
  const span = campaignSessionSpans(campaignId).find((entry) => entry.number === session);
  return span ? { kind: "session", span } : null;
}
