import { z } from "zod";
import { isErrorResponse, requireDm } from "@/lib/campaign-api";
import { workshopBook, workshopBookContents } from "@/lib/db/workshop-book";
import { PICK_KINDS } from "@/lib/book/book-pick-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The manifest is checked where the bundle reads it
// (workshop-bundle-export.ts bundleManifestSchema), the same declaration the
// bundle and the world pack ask for.
const idsSchema = z.array(z.string().max(80)).max(5_000).optional();
const bodySchema = z.object({
  manifest: z.unknown().optional(),
  // What the book holds, by kind (book-pick-logic.ts BookPick). Absent for
  // the whole workshop.
  only: z.object(Object.fromEntries(PICK_KINDS.map((kind) => [kind, idsSchema])) as Record<(typeof PICK_KINDS)[number], typeof idsSchema>).nullish(),
  // The whole workshop at once, under its own title: no manifest is asked
  // for, and the book says its author has declared nothing.
  quick: z.boolean().optional(),
});

// GET /api/campaigns/[campaignId]/dm/bundle/book
//
// What a book of this workshop could hold, for the author to choose from.
export async function GET(_request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireDm(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const result = workshopBookContents(campaignId);
  return "error" in result ? Response.json({ error: result.error }, { status: result.status }) : Response.json(result);
}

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
  const result = workshopBook(campaignId, parsed.data.manifest, parsed.data.quick ? null : parsed.data.only ?? null, parsed.data.quick);
  if ("error" in result) {
    return Response.json({ error: result.error }, { status: result.status });
  }
  return Response.json(result);
}
