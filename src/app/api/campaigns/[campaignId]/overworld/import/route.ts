import { z } from "zod";
import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { insertKnownLocation } from "@/lib/db/locations";
import { overworldView, replaceOverworldTerrain, setOverworldAnchor, setOverworldLabels, setOverworldPaths } from "@/lib/db/overworld";
import { isWatabouCity, parseWatabouCity } from "@/lib/battlemap/watabou";
import { AZGAAR_LIMITS, importAzgaar } from "@/lib/overworld/azgaar";
import { getOverworld } from "@/lib/db/overworld";
import { getRealm, partyRealm } from "@/lib/db/realms";
import { publishEphemeral } from "@/lib/events";
import { requestT } from "@/lib/request-locale";
import { recordsChanged } from "@/lib/workshop/record-events";
import { recordSaved } from "@/lib/workshop/record-guard";
import { takeWorkshopSnapshot } from "@/lib/db/workshop-snapshots";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A map drawn in Azgaar's Fantasy Map Generator, read into the region grid
// (src/lib/overworld/azgaar.ts). The files arrive as text; the importer
// decides what each feature is. What it makes replaces the ground, the
// lines over it and the kingdoms that hold it, and each burg becomes a known
// place anchored where the file put it. Pins, labels, notes and the backdrop are carried the way a
// reroll carries them (src/lib/db/overworld.ts).
//
// `realmId` names whose Region map (issue 1352): absent, the realm the
// party stands in, as GET /overworld reads. Only that realm's map changes,
// and the places made lie in that realm. A place of that name already in
// another realm stays where it is and is not counted.

const bodySchema = z.object({
  files: z.array(z.string().max(AZGAAR_LIMITS.maxChars)).min(1).max(AZGAAR_LIMITS.maxFiles),
  width: z.number().int().optional(),
  height: z.number().int().optional(),
  realmId: z.string().max(40).optional(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: requestT(request)("Hand over one or more map files.") }, { status: 400 });
  }
  if (parsed.data.realmId !== undefined && !getRealm(campaignId, parsed.data.realmId)) {
    return Response.json({ error: "There is no such realm in this campaign." }, { status: 400 });
  }
  const realmId = parsed.data.realmId ?? partyRealm(campaignId);
  const current = getOverworld(campaignId, realmId);
  // A place this import made or found in this realm, anchored where the
  // file put it.
  const land = (name: string, blurb: string, at: { x: number; y: number }) => {
    const location = insertKnownLocation({ campaignId, name, layoutDescription: blurb, realmId });
    if (!location || (location.realmId ?? "") !== realmId) return false;
    setOverworldAnchor(campaignId, location.id, at, realmId);
    return true;
  };
  const done = (summary: Record<string, number>) => {
    recordsChanged(campaignId, "location", "world");
    // The whole map was just rewritten: a co-author still looking at the old
    // one has their next edit refused rather than laid over this.
    recordSaved(campaignId, "region", parsed.data.realmId ?? "home", context.user.id);
    publishEphemeral(campaignId, "region_updated", { realmId });
    return Response.json({ ...overworldView(campaignId, true, realmId), summary });
  };
  // What it makes replaces the ground and adds places: a workshop keeps a
  // safety copy first (src/lib/db/workshop-snapshots.ts).
  takeWorkshopSnapshot(campaignId, "region-import", "Before reading in a Region map");
  // A Watabou city (docs/vtt-parity-implementation-plan.md 12.2) is not a
  // region: it lands as roads and district names around the party's spot
  // (or the map's centre) and becomes a known place there.
  const cityText = parsed.data.files.find((text) => {
    try {
      return isWatabouCity(JSON.parse(text));
    } catch {
      return false;
    }
  });
  if (cityText) {
    const at = current.partyXy ?? { x: Math.floor(current.width / 2), y: Math.floor(current.height / 2) };
    const city = parseWatabouCity(JSON.parse(cityText), { width: current.width, height: current.height }, at);
    if ("error" in city) {
      return Response.json({ error: city.error }, { status: 400 });
    }
    setOverworldPaths(campaignId, [...current.paths, ...city.city.paths], realmId);
    setOverworldLabels(campaignId, [...current.labels, ...city.city.labels], realmId);
    const places = city.city.name && land(city.city.name, city.city.blurb, at) ? 1 : 0;
    return done({ cells: 0, places, rivers: city.city.paths.filter((path) => path.kind === "river").length, routes: city.city.paths.filter((path) => path.kind === "road").length });
  }
  const read = importAzgaar(
    parsed.data.files,
    { width: parsed.data.width, height: parsed.data.height },
    { width: current.width, height: current.height },
  );
  if ("error" in read) {
    return Response.json({ error: read.error }, { status: 400 });
  }
  const replaced = replaceOverworldTerrain(campaignId, read, realmId);
  if ("error" in replaced) {
    return Response.json({ error: replaced.error }, { status: 400 });
  }
  // Burgs become places. insertKnownLocation hands back the existing row
  // for a name already on the map, so an import run twice moves the marker
  // rather than doubling the place.
  let places = 0;
  for (const place of read.places) {
    if (land(place.name, place.blurb, place.at)) places += 1;
  }
  return done({ ...read.summary, places });
}
