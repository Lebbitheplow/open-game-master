import { z } from "zod";
import { isErrorResponse, requireDm } from "@/lib/campaign-api";
import { workshopBook } from "@/lib/db/workshop-book";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The manifest is checked where the bundle reads it
// (workshop-bundle-export.ts bundleManifestSchema), the same declaration the
// bundle and the world pack ask for.
const bodySchema = z.object({ manifest: z.unknown() });

// POST /api/campaigns/[campaignId]/dm/bundle/book
//
// The workshop as an adventure book (src/lib/book/book-model.ts), for the
// browser to set as a PDF. It goes through the bundle export like the world
// pack does, so a book can only ever print what a bundle would carry.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireDm(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Send the book's name, blurb and credits as a manifest." }, { status: 400 });
  }
  const result = workshopBook(campaignId, parsed.data.manifest);
  if ("error" in result) {
    return Response.json({ error: result.error }, { status: result.status });
  }
  return Response.json(result);
}
