import { isDm, isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { revealSecret, tellSecret, worldAnswerFor } from "@/lib/db/world-forge";
import { loreBodyOverflow, normalizeLoreInput, type WorldLoreEntry } from "@/lib/dm/world-lore-logic";
import { LIMITS, type Secret } from "@/lib/worldforge/model";
import { publishHandout } from "@/lib/dm/scene-state";
import { publishEphemeral } from "@/lib/events";
import { z } from "zod";
import { loreEntryBodySchema } from "@/lib/schemas/lore-entry";
import { recordsChanged } from "@/lib/workshop/record-events";
import { engineLine } from "@/lib/i18n/engine-lines";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const characterIds = z.array(z.string().min(1).max(80)).max(LIMITS.toldTo);
const revealSchema = loreEntryBodySchema.pick({ category: true, title: true, body: true }).extend({ show: z.boolean().optional(), characters: characterIds.optional() });
// A secret some characters were told, told to more of them or to the rest.
const tellSchema = z.object({ tell: z.union([z.literal("party"), characterIds.min(1)]) });

// "Reveal to the party" (audit WF-10): a secret of this campaign's world,
// told to the table on purpose. The words are the story authority's own,
// written in the form before they press Reveal, and become a lore entry
// every player reads; the secret is marked learned with the record of the
// telling (src/lib/db/world-forge.ts revealSecret). The secret's notes, its
// keepers and the rest of the world stay behind requireStoryAuthority.
//
// `characters` tells it to those player characters only: the same entry,
// read by whoever plays them, and the party as a whole does not know yet.
// `tell` (with no words: they are written already) then tells more of them,
// or "party" for the rest, which opens that entry to the table.
//
// A workshop has no party to tell, and its secrets reach a campaign as a
// copy, so a reveal is a campaign's alone: the workshop it came from keeps
// its secret as it was.
export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string; secretId: string }> }) {
  const { campaignId, secretId } = await params;
  const t = requestT(request);
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  if (context.campaign.kind === "workshop") {
    return Response.json({ error: t("A workshop has no party to tell. Reveal it from a campaign's World tab.") }, { status: 400 });
  }
  const sent: unknown = await request.json().catch(() => ({}));
  const more = tellSchema.safeParse(sent);
  if (more.success) {
    const outcome = tellSecret(campaignId, secretId, Array.isArray(more.data.tell) ? more.data.tell : null);
    if ("error" in outcome) {
      return Response.json({ error: engineLine(outcome.error, t) }, { status: outcome.status ?? 400 });
    }
    return answer(request, campaignId, outcome);
  }
  const parsed = revealSchema.safeParse(sent);
  if (!parsed.success) {
    return Response.json({ error: t("Write what the party learns: a title and the words they will read.") }, { status: 400 });
  }
  const raw = parsed.data;
  // Over the cap is refused with what would be lost, never cut (issue #302).
  const overflow = loreBodyOverflow(raw.body);
  if (overflow) {
    return Response.json({ error: engineLine(overflow, t) }, { status: 400 });
  }
  const told = normalizeLoreInput({ category: raw.category ?? "other", title: raw.title, body: raw.body });
  if (!told) {
    return Response.json({ error: t("Write what the party learns: a title and the words they will read.") }, { status: 400 });
  }
  // A handout is the DM seat's to put up, as "Show this now" is (dm/invoke).
  const show = raw.show === true;
  if (show && !isDm(context)) {
    return Response.json({ error: t("Only the Game Master can put a handout on every screen.") }, { status: 403 });
  }
  const outcome = revealSecret(campaignId, secretId, told, raw.characters ?? []);
  if ("error" in outcome) {
    return Response.json({ error: engineLine(outcome.error, t) }, { status: outcome.status ?? 400 });
  }
  const { entry } = outcome;
  if (show) {
    // The entry's own readers: the table, or whoever plays the characters
    // told (src/lib/db/lore.ts).
    publishHandout(campaignId, { loreId: entry.id, title: entry.title, style: "parchment", audience: entry.audience });
  }
  return answer(request, campaignId, outcome);
}

// Players' lore lists read themselves again (a contentless ping to the
// whole table: each seat's GET /lore answers for that seat); the world's
// editors read the world again.
function answer(request: Request, campaignId: string, outcome: { secret: Secret; entry: WorldLoreEntry }) {
  publishEphemeral(campaignId, "lore_updated", { at: Date.now() });
  publishEphemeral(campaignId, "world_updated", { at: Date.now() });
  recordsChanged(campaignId, "lore", "world");
  return Response.json({ secret: outcome.secret, entry: outcome.entry, ...worldAnswerFor(request, campaignId) });
}
