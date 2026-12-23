import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { godFromLore, godMove } from "@/lib/db/lore-god";
import { noteEdit } from "@/lib/db/workshop-coauthors";
import { forgetPaintJobs } from "@/lib/db/world-paint-jobs";
import { dropLoreAttachment } from "@/lib/dm/lore-attachments";
import { publishEphemeral } from "@/lib/events";
import { recordsChanged, worldEntryChanged } from "@/lib/workshop/record-events";
import { requestT } from "@/lib/request-locale";
import { parseRef } from "@/lib/worldforge/model";
import { z } from "zod";
import { engineLine } from "@/lib/i18n/engine-lines";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const refIn = (raw: string) => (raw.includes("%") ? decodeURIComponent(raw) : raw);

// What making a god of this lore entry would do, for the author to read
// before they press: what moves, whether the party will know of it, the god
// it would join, and what stays behind.
export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string; ref: string }> }) {
  const { campaignId, ref } = await params;
  const t = requestT(request);
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) return context;
  const move = godMove(campaignId, refIn(ref));
  return "error" in move ? Response.json({ error: engineLine(move.error, t) }, { status: move.status ?? 400 }) : Response.json({ move });
}

const bodySchema = z.object({ join: z.string().max(80).optional() });

// Does it. { join: <faction id> } joins the god of the same name the GET
// named; without it such a god refuses the request.
export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string; ref: string }> }) {
  const { campaignId, ref: raw } = await params;
  const t = requestT(request);
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) return context;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ error: t("Say which god it joins, or none.") }, { status: 400 });
  const ref = refIn(raw);
  const result = godFromLore(campaignId, ref, parsed.data.join ?? "");
  if ("error" in result) return Response.json({ error: engineLine(result.error, t) }, { status: result.status ?? 400 });
  dropLoreAttachment(campaignId, parseRef(ref)!.id);
  forgetPaintJobs(campaignId, ref);
  noteEdit(campaignId, `world:${result.entity.ref}`, context.user.id);
  publishEphemeral(campaignId, "factions_updated", { at: Date.now() });
  publishEphemeral(campaignId, "world_updated", { at: Date.now() });
  recordsChanged(campaignId, "lore", "faction", "world");
  worldEntryChanged(campaignId, ref, true);
  return Response.json(result);
}
