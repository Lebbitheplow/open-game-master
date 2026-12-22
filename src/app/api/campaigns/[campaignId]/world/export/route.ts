import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { outsideWorldFile } from "@/lib/db/world-export-outside";
import { checkWorldForgeExport, exportWorldForge } from "@/lib/db/world-forge-io";
import { slugOf } from "@/lib/language/text-logic";
import { attachmentDisposition } from "@/lib/serve-file";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The workshop's world as a WorldForge file (format version 4), pictures
// inline, ready to open in WorldForge. Hidden truths and author notes go
// with it: the file is the author's.
//
// `?check=1` answers, before anything is written, what the file cannot
// carry: each storyboard card's losses as a scene (audit WF-19), and how
// much of what the format has no place for the world holds (`outside`:
// ranks, gods, clocks, clues, lore priorities). The panel asks it first and
// offers the bundle that carries all of it.
export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  if (new URL(request.url).searchParams.get("check")) {
    return Response.json({ ...checkWorldForgeExport(campaignId), outside: outsideWorldFile(campaignId) });
  }
  const world = exportWorldForge(campaignId);
  const name = slugOf(String(world.worldName)) || "world";
  return new Response(JSON.stringify(world), {
    headers: {
      "content-type": "application/json",
      "content-disposition": attachmentDisposition(`${name}.worldforge.json`),
    },
  });
}
