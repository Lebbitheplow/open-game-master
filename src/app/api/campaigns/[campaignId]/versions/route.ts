import { z } from "zod";
import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { listRecordVersions, RECORD_VERSION_KINDS, type RecordVersion, type RecordVersionKind } from "@/lib/db/record-versions";
import { getLoreEntry } from "@/lib/db/lore";
import { getEncounterTemplate } from "@/lib/db/encounter-templates";
import { getBeatIn } from "@/lib/db/workshop-beats";
import { worldEntities } from "@/lib/db/world-forge";
import { parseRef } from "@/lib/worldforge/model";
import { versionSummary } from "@/lib/workshop/version-summary";
import { getStoryClue } from "@/lib/db/story-clues";
import { getStoryClock } from "@/lib/db/story-clocks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A campaign record's earlier versions, the latest first, for whoever writes
// it (src/lib/db/record-versions.ts): a lore entry, a WorldForge entry by its
// ref, a prepared fight, a Storyboard card, a clue, a progress clock. Each
// comes with who saved it, in a shared workshop, and the editor's own
// fields, which the editor fills in when one is opened; nothing is written.
const querySchema = z.object({
  kind: z.enum(RECORD_VERSION_KINDS),
  id: z.string().trim().min(1).max(120),
});

// The record must be one of this campaign's, so the list answers for no
// other table's ids.
function recordHere(kind: RecordVersionKind, campaignId: string, id: string): boolean {
  if (kind === "lore") return getLoreEntry(id)?.campaignId === campaignId;
  if (kind === "encounter") return getEncounterTemplate(id)?.campaignId === campaignId;
  if (kind === "card") return Boolean(getBeatIn(campaignId, id));
  if (kind === "clue") return Boolean(getStoryClue(campaignId, id));
  if (kind === "clock") return Boolean(getStoryClock(campaignId, id));
  return Boolean(parseRef(id)) && worldEntities(campaignId).some((entity) => entity.ref === id);
}

export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const url = new URL(request.url);
  const parsed = querySchema.safeParse({ kind: url.searchParams.get("kind"), id: url.searchParams.get("id") });
  if (!parsed.success) {
    return Response.json({ error: "Name the record whose earlier versions to read." }, { status: 400 });
  }
  const { kind, id } = parsed.data;
  if (!recordHere(kind, campaignId, id)) {
    return Response.json({ error: "Not found." }, { status: 404 });
  }
  return Response.json({
    versions: listRecordVersions(kind, campaignId, id).map((version: RecordVersion) => ({
      id: version.id,
      name: version.name,
      savedAt: version.savedAt,
      savedBy: version.savedBy,
      summary: versionSummary(kind, version.data),
      data: version.data,
    })),
  });
}
