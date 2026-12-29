import { z } from "zod";
import { hasPrepAuthority, isErrorResponse, requireMember, requirePrepAuthority, steersStory } from "@/lib/campaign-api";
import { getHeroPlace } from "@/lib/db/hero-place";
import { getCurrentLocation, listLocations } from "@/lib/db/locations";
import { listNpcs } from "@/lib/db/npcs";
import { insertShop, listShops, normalizeStock, shopRefProblem, shopAtHand, stockLineSchema } from "@/lib/db/shops";
import { SIZE_MARKUP, stockFromPool } from "@/lib/dm/shop-logic";
import { shopView } from "@/lib/db/shop-view";
import { getSheetForUser } from "@/lib/db/sheets";
import { announceShop, stockPool } from "@/lib/dm/shop-tools";
import { getClock } from "@/lib/db/clock";
import { publishEphemeral } from "@/lib/events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Shops (docs/vtt-parity-implementation-plan.md 11.1). A member reads the
// shops at the party's place with asking prices worked out; whoever steers
// the story reads all of them. Whoever holds the prep (the DM seat, or the
// lead of an AI-narrated table, #171) opens, stocks and closes them, and
// reads the places and cast a shop can stand at and be kept by.

export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  // Where the viewer's own hero stands: in a split party that is not always
  // where the scene is (src/lib/db/hero-place.ts).
  const viewerId = getSheetForUser(campaignId, context.user.id)?.id ?? null;
  const here = getHeroPlace(campaignId, viewerId);
  const dm = steersStory(context);
  const prep = hasPrepAuthority(context);
  const shops = dm ? listShops(campaignId) : listShops(campaignId).filter((shop) => shopAtHand(campaignId, shop, here));
  return Response.json({
    // standsHere: whether the shop is where the viewer's hero is now, which is where
    // its counter trades (the trade route asks the same). Only a viewer who
    // steers the story is shown a shop elsewhere, to prep it, and the shops
    // the party can reach come first.
    shops: shops
      .map((shop) => ({ ...shopView(shop, prep, viewerId), standsHere: shopAtHand(campaignId, shop, here) }))
      .sort((a, b) => Number(b.standsHere) - Number(a.standsHere)),
    // apart: the viewer's hero is not where the scene is, so what the panel
    // says of a place is said of them and not of the party.
    here: here ? { id: here.id, name: here.name, apart: here.id !== getCurrentLocation(campaignId)?.id } : null,
    places: dm ? listLocations(campaignId).map((location) => ({ id: location.id, name: location.name })) : [],
    // Who may keep a shop: the cast, for the prep holder's editor.
    keepers: prep ? listNpcs(campaignId).filter((npc) => !npc.archived).map((npc) => ({ id: npc.id, name: npc.name })) : [],
    canPrep: prep,
  });
}

const createSchema = z.object({
  name: z.string().trim().min(1).max(80),
  kind: z.string().default("general"),
  size: z.string().default("village"),
  locationId: z.string().trim().max(80).default(""),
  locationName: z.string().trim().max(120).default(""),
  keeperNpcId: z.string().trim().max(80).default(""),
  buys: z.boolean().default(true),
  restockDays: z.number().int().min(0).max(365).default(7),
  markup: z.number().min(0.5).max(3).optional(),
  // Stock the shelves from the pack, or start bare.
  stockFromPack: z.boolean().default(true),
  // Or start with a shelf written line by line, which is also what the
  // shop restocks to.
  stock: z.array(stockLineSchema).max(60).optional(),
});

export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requirePrepAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = createSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "A shop needs a name." }, { status: 400 });
  }
  const body = parsed.data;
  const problem = shopRefProblem(campaignId, { locationId: body.locationId, keeperNpcId: body.keeperNpcId });
  if (problem) {
    return Response.json({ error: problem }, { status: 400 });
  }
  const here = getHeroPlace(campaignId, getSheetForUser(campaignId, context.user.id)?.id);
  const place = body.locationId ? listLocations(campaignId).find((location) => location.id === body.locationId) : here;
  const size = (["hamlet", "village", "town", "city"] as const).includes(body.size as "village") ? (body.size as keyof typeof SIZE_MARKUP) : "village";
  // A shelf written by hand, or a bare one, is the shop's prepared shelf; a
  // shop stocked from the pack rerolls from it.
  const written = body.stock ? normalizeStock(body.stock) : body.stockFromPack ? null : [];
  const shop = insertShop(campaignId, {
    name: body.name,
    kind: body.kind,
    size,
    locationId: place?.id ?? "",
    locationName: place?.name ?? body.locationName,
    keeperNpcId: body.keeperNpcId,
    buys: body.buys,
    restockDays: body.restockDays,
    stock: written ?? stockFromPool(stockPool(body.kind, context.campaign.gameSettings.levelUp, body.name), size),
    preparedStock: written,
    markup: body.markup ?? SIZE_MARKUP[size],
    restockedAt: getClock(campaignId).instant,
  });
  publishEphemeral(campaignId, "shops_updated", { at: Date.now() });
  // A shop opened where the party stands is open to them now: the chat
  // says so, as it does for one the AI DM opens.
  if (place && place.id === here?.id) {
    announceShop(campaignId, shop);
  }
  return Response.json({ shop: shopView(shop) });
}
