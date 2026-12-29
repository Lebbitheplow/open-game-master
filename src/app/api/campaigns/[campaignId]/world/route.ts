import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { compressedJson } from "@/lib/compressed-json";
import { followPins } from "@/lib/db/atlas-region";
import { cardsUsing } from "@/lib/db/card-secrets";
import { getLocation } from "@/lib/db/locations";
import { partyAtlasChanged } from "@/lib/db/party-atlas";
import { partyWebChanged } from "@/lib/db/player-world";
import { patchWorldDoc, worldAnswerFor, worldCounts } from "@/lib/db/world-forge";
import { publishEphemeral } from "@/lib/events";
import { recordSaved } from "@/lib/workshop/record-guard";
import { recordsChanged } from "@/lib/workshop/record-events";
import { z } from "zod";
import { lastEdits } from "@/lib/db/workshop-coauthors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The slices pass through as sent: patchWorldDoc reads each through its
// floor (readSlice), and a second copy of those readers here would drift.
// The row operations and a folder move are what it reads by hand.
const worldPatchSchema = z.looseObject({
  ops: z.record(z.string(), z.unknown()).optional(),
  moveFolder: z.object({ from: z.string().optional(), to: z.string().optional() }).nullable().optional(),
});

// The workshop's WorldForge (src/lib/worldforge/model.ts): its document and
// the records it describes (each entry's WorldForge data once, on its
// record, for a caller that asks with ?lean=1: worldAnswerFor), gzipped when big (compressedJson). The DM's alone,
// hidden truths and all.
// ?counts=1 answers with the hub card's numbers only.
export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  if (new URL(request.url).searchParams.get("counts")) {
    return Response.json({ counts: worldCounts(campaignId) });
  }
  // Who last saved each entry (src/lib/db/workshop-coauthors.ts), for "Last
  // edited by" in a shared workshop. Empty, and so left out, until someone
  // saves one.
  const edits = lastEdits(campaignId);
  return compressedJson(request, { ...worldAnswerFor(request, campaignId), ...(Object.keys(edits).length ? { edits } : {}) });
}

// Changes slices (types, links, folders, calendars, events, secrets, stubs,
// maps, pins) by row operations, or replaces whole ones, each read through
// its floor (src/lib/db/world-forge.ts patchWorldDoc); entries change one at
// a time through /world/entities. Rows changed by someone else since the
// editor saw them come back in `conflicts`, untouched. A pin bound to a
// place on the Region (src/lib/db/atlas-region.ts) that moved takes the
// place's Region marker with it; `region` names each marker that moved and
// where it stood before.
export async function PATCH(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = worldPatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Expected the slices to change." }, { status: 400 });
  }
  const { conflicts, before, doc } = patchWorldDoc(campaignId, parsed.data);
  const region = followPins(campaignId, before, doc);
  partyAtlasChanged(campaignId, before);
  partyWebChanged(campaignId, before);
  publishEphemeral(campaignId, "world_updated", { at: Date.now() });
  // Each realm whose Region map a bound pin moved a place on is drawn again
  // at every seat (issue 1352).
  for (const realmId of new Set(region.map((move) => getLocation(move.locationId)?.realmId ?? ""))) {
    publishEphemeral(campaignId, "region_updated", { realmId });
  }
  recordsChanged(campaignId, "world");
  // A Storyboard card that uses a secret changed here was saved with it, so
  // a card editor left open on the old words is told rather than believed.
  const was = new Map(before.secrets.map((secret) => [secret.id, secret]));
  const reworded = doc.secrets.filter((secret) => was.has(secret.id) && (was.get(secret.id)?.title !== secret.title || was.get(secret.id)?.notes !== secret.notes));
  for (const card of cardsUsing(campaignId, reworded.map((secret) => secret.id))) recordSaved(card.campaignId, "story", card.cardId, context.user.id);
  return compressedJson(request, { ...worldAnswerFor(request, campaignId), ...(conflicts.length ? { conflicts } : {}), ...(region.length ? { region } : {}) });
}
