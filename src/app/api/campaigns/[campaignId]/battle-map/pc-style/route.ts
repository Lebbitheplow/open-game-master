import { addonManifestSchema, boardViewSchema } from "@/lib/addons/manifest";
import { pcStyleChoice } from "@/lib/addons/pc-style-logic";
import { savePcStyle } from "@/lib/addons/pc-styles";
import { buildPlayerMapView } from "@/lib/battlemap/view";
import { capsFor, isErrorResponse, requireMember } from "@/lib/campaign-api";
import { ownSheetFor } from "@/lib/character-seat";
import { getDatabase } from "@/lib/db/core";
import { publishBattleMapUpdate } from "@/lib/dm/map-tools";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";

const change = pcStyleChoice.extend({
  addonId: addonManifestSchema.shape.id,
  addonVersion: addonManifestSchema.shape.version,
  viewId: boardViewSchema.shape.id,
});

export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) return context;
  const t = requestT(request);
  const parsed = change.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: t("Invalid style choice.") }, { status: 400 });

  const { user } = context;
  const { addonId, addonVersion, viewId, ...choice } = parsed.data;
  const accepted = getDatabase().transaction(() => {
    const view = buildPlayerMapView(campaignId, user.id, { fullVision: capsFor(context).fullMap, readOnly: true });
    const token = view?.tokens.find((entry) => entry.id === choice.tokenId && entry.mine && entry.kind === "pc");
    if (!view || !token?.refId) return false;
    const sheet = ownSheetFor(campaignId, user.id, token.refId);
    return !!sheet && savePcStyle(view, sheet, { addonId, addonVersion, viewId }, choice);
  })();
  if (!accepted) return Response.json({ error: t("That style is no longer available.") }, { status: 409 });
  publishBattleMapUpdate(campaignId);
  return Response.json({ ok: true });
}
