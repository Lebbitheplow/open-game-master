import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { deleteFaction, getFaction, updateFaction } from "@/lib/db/factions";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { normalizeFactionAttitude } from "@/lib/dm/faction-logic";
import { reconcileRankEffects, setStanding, worshippersOf } from "@/lib/dm/faction-ranks";
import { factionsShown } from "@/lib/dm/factions-heard";
import { publishEphemeral } from "@/lib/events";
import { requestT } from "@/lib/request-locale";
import { factionBodySchema } from "@/lib/schemas/faction";
import { isUploadedImagePath } from "@/lib/uploads";
import { recordClash, recordSaved, takeBase } from "@/lib/workshop/record-guard";
import { refOf } from "@/lib/worldforge/model";
import { factionFell } from "@/lib/world/place-credit";
import { hasFallen } from "@/lib/world/place-credit-logic";
import type { PlaceCause } from "@/lib/world/place-state-logic";
import { requestT } from "@/lib/request-locale";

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
  // A god's favour is each worshipper's own: the ladder names whose.
  const kind = raw.kind ?? found.faction.kind;
  const worshipper = raw.characterId ? getSheetById(raw.characterId) : null;
  if (typeof raw.standing === "number" && kind === "deity" && (!worshipper || worshipper.campaignId !== campaignId)) {
    return Response.json({ error: "A god's favour belongs to one character: say whose." }, { status: 400 });
  }
  // A god someone at the table worships is one the table has heard of.
  if (raw.hidden && !found.faction.hidden) {
    const faithful = worshippersOf(campaignId, factionId);
    if (faithful.length) {
      return Response.json({ error: requestT(request)("{god} is the patron god of {names}, so the party has heard of it. Change their patron first.", { god: found.faction.name, names: faithful.map((sheet) => sheet.name).join(", ") }) }, { status: 409 });
    }
  }
  const updated = updateFaction(factionId, {
    ...(typeof raw.name === "string" && raw.name.trim() ? { name: raw.name } : {}),
    ...(typeof raw.blurb === "string" ? { blurb: raw.blurb } : {}),
    ...(typeof raw.goal === "string" ? { goal: raw.goal } : {}),
    ...(raw.attitude !== undefined ? { attitude: normalizeFactionAttitude(raw.attitude) } : {}),
    ...(typeof raw.power === "number" ? { power: raw.power } : {}),
    ...(Array.isArray(raw.tags) ? { tags: raw.tags.filter((tag): tag is string => typeof tag === "string") } : {}),
    ...(raw.portraitPath !== undefined ? { portraitPath: typeof raw.portraitPath === "string" ? raw.portraitPath : "" } : {}),
    ...(raw.kind ? { kind: raw.kind } : {}),
    ...(raw.ranks ? { ranks: raw.ranks } : {}),
    ...(raw.values ? { values: raw.values } : {}),
    ...(raw.hidden !== undefined ? { hidden: raw.hidden } : {}),
  });
  if (updated && found.faction.hidden && !updated.hidden && found.campaign.kind !== "workshop") {
    factionsShown(campaignId, [updated]);
  }
  // The DM may set standing directly; the tools move it a step at a time.
  // Either way a rank reached or lost settles the same way.
  if (typeof raw.standing === "number" && updated) {
    const moved = setStanding(found.campaign, updated, raw.standing, kind === "deity" ? worshipper?.id : undefined);
    return Response.json({ faction: updated, ranks: moved.notes });
  }
  // Its power spent to nothing by this save: the faction has fallen, and the
  // GM said who brought it down. The party's doing moves its standing with
  // what is left of the faction, its enemies and its allies.
  let fall: string[] = [];
  if (updated && raw.fellBy && !hasFallen(found.faction.power) && hasFallen(updated.power) && found.campaign.kind !== "workshop") {
    const sheets = raw.fellBy.kind === "characters" ? listSheets(campaignId).filter((sheet) => !sheet.isCompanion && raw.fellBy?.kind === "characters" && raw.fellBy.ids.includes(sheet.id)) : [];
    if (raw.fellBy.kind === "characters" && !sheets.length) {
      return Response.json({ error: "Whoever brought it down is not a character of this campaign. Pick again." }, { status: 400 });
    }
    const cause: PlaceCause = raw.fellBy.kind === "characters" ? { kind: "characters", ids: sheets.map((sheet) => sheet.id), names: sheets.map((sheet) => sheet.name) } : { kind: raw.fellBy.kind };
    fall = factionFell(found.campaign, updated, cause);
  }
  // A rank's blessing edited, added or taken out reaches whoever holds it now,
  // and one from a faction just hidden is lifted: it names the faction on the
  // hero's sheet, for the whole table to read.
  if ((raw.ranks || (raw.hidden && !found.faction.hidden)) && found.campaign.kind !== "workshop") {
    reconcileRankEffects(campaignId);
  }
  recordSaved(campaignId, "world", refOf("faction", factionId), found.user.id);
  publishEphemeral(campaignId, "factions_updated", { at: Date.now() });
  return Response.json({ faction: updated, ...(fall.length ? { standing: fall } : {}) });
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
  // Its blessings and curses go with it.
  reconcileRankEffects(campaignId);
  publishEphemeral(campaignId, "factions_updated", { at: Date.now() });
  return Response.json({ ok: true });
}
