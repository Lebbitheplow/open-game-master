import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { listFactions } from "@/lib/db/factions";
import { listLocations } from "@/lib/db/locations";
import { listLoreEntries } from "@/lib/db/lore";
import { listNpcs } from "@/lib/db/npcs";
import { ordinaryPlayerAtlas } from "@/lib/db/party-atlas";
import { getWorldDoc, withPlayLearned } from "@/lib/db/world-forge";
import { playerWorld } from "@/lib/worldforge/player-view-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// "View as a player" in WorldForge: the world as an ordinary player of this
// table receives it (src/lib/worldforge/player-view-logic.ts says what each
// part is and which projection it reuses). The story's seat only: it is the
// GM checking their own work, and it counts what it leaves out.
export async function GET(_request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  // A secret worked out in play is one the party knows, as everywhere else.
  const doc = withPlayLearned(campaignId, getWorldDoc(campaignId));
  return Response.json(
    playerWorld({
      lore: listLoreEntries(campaignId),
      places: listLocations(campaignId),
      factions: listFactions(campaignId),
      npcs: listNpcs(campaignId),
      secrets: doc.secrets,
      atlas: ordinaryPlayerAtlas(campaignId),
      maps: doc.maps.length,
    }),
  );
}
