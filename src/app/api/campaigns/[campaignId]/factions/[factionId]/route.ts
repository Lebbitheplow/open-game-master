import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { deleteFaction, getFaction, updateFaction } from "@/lib/db/factions";
import { getParty, setParty } from "@/lib/db/party";
import { clampReputation, normalizeFactionAttitude } from "@/lib/dm/faction-logic";
import { publishEphemeral } from "@/lib/events";
import { factionBodySchema } from "@/lib/schemas/faction";
import { isUploadedImagePath } from "@/lib/uploads";
import { recordClash, recordSaved, takeBase } from "@/lib/workshop/record-guard";
import { refOf } from "@/lib/worldforge/model";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireFaction(campaignId: string, factionId: string) {
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const faction = getFaction(factionId);
  if (!faction || faction.campaignId !== campaignId) {
    return Response.json({ error: "Faction not found." }, { status: 404 });
  }
  return { faction, campaign: context.campaign, user: context.user };
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ campaignId: string; factionId: string }> },
) {
  const { campaignId, factionId } = await params;
  const found = await requireFaction(campaignId, factionId);
  if (found instanceof Response) {
    return found;
  }
  const { base, rest } = takeBase(await request.json().catch(() => ({})));
  const parsed = factionBodySchema.safeParse(rest);
  if (!parsed.success) {
    return Response.json({ error: "Invalid faction." }, { status: 400 });
  }
  // In a shared workshop: a save over another author's newer one is refused
  // with theirs, under the key its World tab page uses (record-guard.ts).
  const clash = recordClash(campaignId, "world", refOf("faction", factionId), base, found.user.id, () => getFaction(factionId));
  if (clash) return clash;
  const raw = parsed.data;
  if (raw.portraitPath !== undefined && raw.portraitPath !== "" && !isUploadedImagePath(raw.portraitPath)) {
    return Response.json({ error: "Not an uploaded file." }, { status: 400 });
  }
  // Standing is where a party stands, and a workshop has none (issue 553);
  // no import would carry it. Attitude is the prep that does.
  if (typeof raw.standing === "number" && found.campaign.kind === "workshop") {
    return Response.json({ error: "A workshop has no party to stand with a faction. Set its attitude instead." }, { status: 400 });
  }
  const updated = updateFaction(factionId, {
    ...(typeof raw.name === "string" && raw.name.trim() ? { name: raw.name } : {}),
    ...(typeof raw.blurb === "string" ? { blurb: raw.blurb } : {}),
    ...(typeof raw.goal === "string" ? { goal: raw.goal } : {}),
    ...(raw.attitude !== undefined ? { attitude: normalizeFactionAttitude(raw.attitude) } : {}),
    ...(typeof raw.power === "number" ? { power: raw.power } : {}),
    ...(Array.isArray(raw.tags) ? { tags: raw.tags.filter((tag): tag is string => typeof tag === "string") } : {}),
    ...(raw.portraitPath !== undefined ? { portraitPath: typeof raw.portraitPath === "string" ? raw.portraitPath : "" } : {}),
  });
  // The DM may set standing directly; the tools move it a step at a time.
  if (typeof raw.standing === "number") {
    const party = getParty(campaignId);
    setParty(campaignId, { ...party, reputation: { ...party.reputation, [factionId]: clampReputation(raw.standing) } });
  }
  recordSaved(campaignId, "world", refOf("faction", factionId), found.user.id);
  publishEphemeral(campaignId, "factions_updated", { at: Date.now() });
  return Response.json({ faction: updated });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ campaignId: string; factionId: string }> },
) {
  const { campaignId, factionId } = await params;
  const faction = await requireFaction(campaignId, factionId);
  if (faction instanceof Response) {
    return faction;
  }
  deleteFaction(factionId);
  publishEphemeral(campaignId, "factions_updated", { at: Date.now() });
  return Response.json({ ok: true });
}
