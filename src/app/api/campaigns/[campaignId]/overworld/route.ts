import { z } from "zod";
import {
  capsFor,
  isErrorResponse,
  requireGmSide,
  requireMember,
} from "@/lib/campaign-api";
import { followAnchor, type PinMove } from "@/lib/db/atlas-region";
import { partyAtlasChanged } from "@/lib/db/party-atlas";
import { getWorldDoc } from "@/lib/db/world-forge";
import { publishEphemeral, publishPersisted } from "@/lib/events";
import {
  getLocation,
  insertKnownLocation,
  listLocations,
  renameLocation,
  setLocationParent,
  setLocationHidden,
} from "@/lib/db/locations";
import { textKey } from "@/lib/language/text-logic";
import { placeHiddenFromPlayers } from "@/lib/overworld/place-visibility";
import {
  overworldView,
  regenerateOverworld,
  setOverworldAnchor,
  setOverworldBackdrop,
  setOverworldLabels,
  setOverworldNotes,
  setOverworldParty,
  setOverworldPaths,
  setOverworldPins,
  paintOverworldKingdoms,
  paintOverworldTerrain,
  restoreKingdomLand,
  setOverworldKingdom,
  setOverworldKingdomRuler,
} from "@/lib/db/overworld";
import { OVERWORLD_SIZE_LIMITS } from "@/lib/overworld/features";
import { KINGDOM_LIMITS } from "@/lib/overworld/kingdoms";
import { normalizeOverworldParams } from "@/lib/overworld/logic";
import { isUploadedImagePath } from "@/lib/uploads";
import {
  MAX_BRUSH_RADIUS,
  MAX_STROKES,
  OVERWORLD_BRUSHES,
} from "@/lib/overworld/paint";
import { recordsChanged } from "@/lib/workshop/record-events";
import { recordClash, recordSaved, takeBase } from "@/lib/workshop/record-guard";
import { getRealm, partyRealm } from "@/lib/db/realms";
import { requestT } from "@/lib/request-locale";
import { takeWorkshopSnapshot } from "@/lib/db/workshop-snapshots";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The overworld view lives in the rim (overworldView) so the Azgaar import
// route can answer with the same shape.
//
// `?realm=` picks a realm's map (issue 1352); without it, the realm the party
// stands in, which is what every screen built before realms asks for. A
// player may only open a realm the table has discovered.
export async function GET(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const url = new URL(request.url);
  // "View as a player": the story's seat asks for the map as a player
  // receives it, through the same projection (overworldView with no secrets).
  const secrets = capsFor(context).secretStory && url.searchParams.get("as") !== "player";
  const asked = url.searchParams.get("realm");
  if (asked !== null) {
    const realm = getRealm(campaignId, asked);
    if (!realm || (!secrets && !realm.discovered)) {
      return Response.json({ error: "There is no such realm on this table's map." }, { status: 404 });
    }
  }
  return Response.json(overworldView(campaignId, secrets, asked ?? undefined));
}

const xySchema = z.object({ x: z.number(), y: z.number() });

const patchSchema = z.object({
  // Whose map this changes (issue 1352): a realm id, "" for the home realm.
  // Absent, the realm the party stands in, as GET reads.
  realmId: z.string().max(40).optional(),
  regenerate: z.boolean().optional(),
  // A named seed makes the preview and the map the table ends up with the
  // same map; without one a reroll is a fresh roll, as it always was.
  seed: z.number().int().min(0).max(0xffffffff).optional(),
  params: z.unknown().optional(),
  // The size the next roll is made at. Read only with `regenerate`, because
  // resizing IS a reroll: the noise field has no edges to extend.
  width: z.number().int().min(OVERWORLD_SIZE_LIMITS.minWidth).max(OVERWORLD_SIZE_LIMITS.maxWidth).optional(),
  height: z.number().int().min(OVERWORLD_SIZE_LIMITS.minHeight).max(OVERWORLD_SIZE_LIMITS.maxHeight).optional(),
  // Roads, rivers, borders and labels, each sent whole like pins. Shapes are
  // checked by the feature normalizer, which is also what a bundle and an
  // Azgaar file go through.
  paths: z.array(z.unknown()).max(200).optional(),
  labels: z.array(z.unknown()).max(200).optional(),
  // An /api/upload path, or "" to take the picture away.
  backdropPath: z.string().max(300).optional(),
  pins: z
    .array(
      z.object({
        id: z.string().max(80).default(""),
        x: z.number(),
        y: z.number(),
        label: z.string().max(60),
        // Left out, a pin keeps what it had (overworld.ts setOverworldPins).
        hidden: z.boolean().optional(),
      }),
    )
    .max(40)
    .optional(),
  // null clears the marker, which is the honest state for a party in transit.
  partyXy: xySchema.nullable().optional(),
  anchor: z.object({ locationId: z.string().min(1) }).merge(xySchema).optional(),
  rename: z.object({ locationId: z.string().min(1), name: z.string().trim().min(1).max(80) }).optional(),
  // Files a place under a bigger one, or ("") says it is a place of its own
  // (issue 548). The bigger place is named, as move_party's partOf names it.
  parent: z.object({ locationId: z.string().min(1), parentName: z.string().trim().max(80) }).optional(),
  // Keeps a place off the players' map until the party gets there, or shows
  // it now (src/lib/overworld/place-visibility.ts).
  placeHidden: z.object({ locationId: z.string().min(1), hidden: z.boolean() }).optional(),
  notes: z.string().max(4_000).optional(),
  // Hand-painting the region. Applied before anything else in the handler,
  // because a stroke that widens a lake changes what an anchor drag in the
  // same request is dragging onto.
  strokes: z
    .array(
      z.object({
        x: z.number(),
        y: z.number(),
        brush: z.enum(OVERWORLD_BRUSHES),
        radius: z.number().int().min(0).max(MAX_BRUSH_RADIUS).optional(),
      }),
    )
    .max(MAX_STROKES)
    .optional(),
  // The kingdoms of the map (issue 1590, src/lib/overworld/kingdoms.ts): one
  // made (no id) or renamed, one taken off, a brush pass over the land they
  // hold ("." gives land up), and the land put back as an undo sends it.
  kingdom: z.object({ id: z.string().length(1).optional(), name: z.string().trim().min(1).max(KINGDOM_LIMITS.nameLength) }).optional(),
  dropKingdom: z.string().length(1).optional(),
  // Who rules a kingdom's land: a faction's id, or "" for nobody said.
  kingdomRuler: z.object({ id: z.string().length(1), ruler: z.string().max(64) }).optional(),
  kingdomStrokes: z
    .array(
      z.object({
        x: z.number(),
        y: z.number(),
        kingdom: z.string().length(1),
        radius: z.number().int().min(0).max(MAX_BRUSH_RADIUS).optional(),
      }),
    )
    .max(MAX_STROKES)
    .optional(),
  // The stroke claims water as well as land.
  kingdomSea: z.boolean().optional(),
  kingdomGrid: z.string().max(OVERWORLD_SIZE_LIMITS.maxWidth * OVERWORLD_SIZE_LIMITS.maxHeight).optional(),
  // Places the DM knows about but the party has not reached: they render as
  // ghost markers until someone walks in.
  places: z
    .array(z.object({ name: z.string().trim().min(1).max(80), blurb: z.string().max(300).default("") }))
    .max(8)
    .optional(),
});

// The places a change touched, sent to the table the way an arrival is, so
// the area list and its "Routes" line (read from the stream, not from this
// route) show the change without a reload.
function announcePlaces(campaignId: string, ids: string[]) {
  for (const id of new Set(ids)) {
    const location = getLocation(id);
    // The stream reaches every seat, so a place the players may not see yet
    // is not announced; the story's seats refetch on records_changed.
    if (location && !placeHiddenFromPlayers(location)) {
      publishPersisted(campaignId, "location_updated", { location });
    }
  }
}

// The places whose routes or parent name a place, after a rename has
// repointed them to its new name.
function partsNaming(campaignId: string, name: string): string[] {
  const key = textKey(name);
  return listLocations(campaignId)
    .filter(
      (place) =>
        (place.parentName && textKey(place.parentName) === key) ||
        place.connections.some((connection) => textKey(connection) === key),
    )
    .map((place) => place.id);
}

// Authoring controls. Everything here belongs to whoever steers the story.
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireGmSide(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const { base, rest } = takeBase(await request.json().catch(() => ({})));
  const parsed = patchSchema.safeParse(rest);
  if (!parsed.success) {
    return Response.json({ error: "Invalid overworld update." }, { status: 400 });
  }
  const patch = parsed.data;
  if (patch.realmId !== undefined && !getRealm(campaignId, patch.realmId)) {
    return Response.json({ error: "There is no such realm in this campaign." }, { status: 400 });
  }
  const realmId = patch.realmId ?? partyRealm(campaignId);
  // In a shared workshop a realm's region map is held whole: an edit made
  // over another author's newer one is refused, and the editor reads the
  // map again (src/lib/workshop/record-guard.ts). Keyed as the editor names
  // the realm, "home" when it names none.
  const regionKey = patch.realmId ?? "home";
  const clash = recordClash(campaignId, "region", regionKey, base, context.user.id, () => overworldView(campaignId, true, realmId));
  if (clash) return clash;
  // Where the party stands is play, and a workshop has no party (issue 553):
  // an import would leave the marker behind without a word. Clearing an old
  // one stays allowed.
  if (patch.partyXy && context.campaign.kind === "workshop") {
    return Response.json({ error: "A workshop has no party to place. The party is placed at the table, as it travels." }, { status: 400 });
  }
  // Painting first: a refused paint is the DM's picture being rejected, and
  // they should hear about it instead of it being buried under whatever else
  // the same request happened to carry.
  let stranded: Array<{ id: string; name: string }> = [];
  if (patch.strokes?.length) {
    const painted = paintOverworldTerrain(campaignId, patch.strokes, realmId);
    if ("error" in painted) {
      return Response.json({ error: painted.error }, { status: 400 });
    }
    stranded = painted.stranded.map((anchor) => ({ id: anchor.id, name: anchor.name }));
  }
  if (patch.regenerate) {
    // A reroll replaces the ground under every place: a workshop keeps a
    // safety copy first (src/lib/db/workshop-snapshots.ts).
    takeWorkshopSnapshot(campaignId, "region-reroll", "Before rolling a new Region map");
    regenerateOverworld(campaignId, {
      seed: patch.seed,
      params: patch.params === undefined ? undefined : normalizeOverworldParams(patch.params),
      width: patch.width,
      height: patch.height,
      realmId,
    });
  }
  if (patch.backdropPath !== undefined) {
    if (patch.backdropPath !== "" && !isUploadedImagePath(patch.backdropPath)) {
      return Response.json({ error: "That is not an uploaded image." }, { status: 400 });
    }
    setOverworldBackdrop(campaignId, patch.backdropPath, realmId);
  }
  if (patch.paths) {
    setOverworldPaths(campaignId, patch.paths, realmId);
  }
  if (patch.labels) {
    setOverworldLabels(campaignId, patch.labels, realmId);
  }
  const claims = [
    patch.kingdom ? () => setOverworldKingdom(campaignId, patch.kingdom!, realmId) : null,
    patch.dropKingdom ? () => setOverworldKingdom(campaignId, { drop: patch.dropKingdom! }, realmId) : null,
    patch.kingdomRuler ? () => setOverworldKingdomRuler(campaignId, patch.kingdomRuler!, realmId) : null,
    patch.kingdomStrokes?.length
      ? () => paintOverworldKingdoms(campaignId, { strokes: patch.kingdomStrokes!, sea: patch.kingdomSea }, realmId)
      : null,
    patch.kingdomGrid !== undefined ? () => restoreKingdomLand(campaignId, patch.kingdomGrid!, realmId) : null,
  ];
  for (const claim of claims) {
    const claimed = claim?.();
    if (claimed && "error" in claimed) {
      return Response.json({ error: requestT(request)(claimed.error) }, { status: 400 });
    }
  }
  if (patch.places) {
    const added = patch.places.flatMap((place) => {
      const location = insertKnownLocation({ campaignId, name: place.name, layoutDescription: place.blurb, realmId });
      return location ? [location.id] : [];
    });
    announcePlaces(campaignId, added);
  }
  if (patch.rename) {
    const renamed = renameLocation(campaignId, patch.rename.locationId, patch.rename.name);
    if (!renamed) {
      return Response.json({ error: "That name is already taken here." }, { status: 409 });
    }
    // The area list reads places from the table's stream, which has to hear
    // the new name and the parts that now name it.
    announcePlaces(campaignId, [renamed.id, ...partsNaming(campaignId, renamed.name)]);
  }
  if (patch.parent) {
    const filed = setLocationParent(campaignId, patch.parent.locationId, patch.parent.parentName);
    if ("error" in filed) {
      return Response.json({ error: filed.error }, { status: 400 });
    }
    announcePlaces(campaignId, [filed.id]);
  }
  if (patch.placeHidden) {
    const marked = setLocationHidden(campaignId, patch.placeHidden.locationId, patch.placeHidden.hidden);
    if (!marked) {
      return Response.json({ error: "That place is not in this campaign." }, { status: 404 });
    }
    // Shown now: the players' area list hears of it the way it hears of an
    // arrival. Hidden: their map refetches below and leaves it out.
    announcePlaces(campaignId, [marked.id]);
  }
  if (patch.pins) {
    setOverworldPins(campaignId, patch.pins, realmId);
  }
  if (patch.partyXy !== undefined) {
    setOverworldParty(campaignId, patch.partyXy, realmId);
  }
  // A place bound to an Atlas pin (src/lib/db/atlas-region.ts) takes the
  // pin with it; `atlas` names each pin that moved and where it stood.
  let atlas: PinMove[] = [];
  if (patch.anchor) {
    setOverworldAnchor(campaignId, patch.anchor.locationId, {
      x: patch.anchor.x,
      y: patch.anchor.y,
    }, realmId);
    const world = getWorldDoc(campaignId);
    atlas = followAnchor(campaignId, patch.anchor.locationId);
    if (atlas.length) {
      partyAtlasChanged(campaignId, world);
      publishEphemeral(campaignId, "world_updated", { at: Date.now() });
      recordsChanged(campaignId, "world");
    }
  }
  if (patch.notes !== undefined) {
    setOverworldNotes(campaignId, patch.notes, realmId);
  }
  // `stranded` names the places the paint left standing in sea or on a peak.
  // Reported, never moved: setOverworldAnchor accepts both on the grounds
  // that a DM who puts a lighthouse on a reef means it.
  // Only places and their names are records; paint and pins are the map's.
  if (patch.places || patch.rename || patch.parent || patch.placeHidden) recordsChanged(campaignId, "location", "world");
  // Every other seat refetches this realm's map: paint, pins, the party
  // marker and the rest used to reach the table only when a place changed.
  recordSaved(campaignId, "region", regionKey, context.user.id);
  publishEphemeral(campaignId, "region_updated", { realmId });
  return Response.json({ ...overworldView(campaignId, true, realmId), stranded, ...(atlas.length ? { atlas } : {}) });
}
