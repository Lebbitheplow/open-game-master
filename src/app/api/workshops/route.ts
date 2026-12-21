import { z } from "zod";
import { campaignCreationRefusal, canCreateCampaigns } from "@/lib/shared-host";
import { currentUser, unauthorized } from "@/lib/auth";
import { publicCampaign, type Campaign } from "@/lib/db/campaigns";
import { createWorkshop, listSharedWorkshops, listWorkshopsForUser } from "@/lib/db/workshops";
import { listCoauthors, listInvitesFor } from "@/lib/db/workshop-coauthors";
import { getUserById } from "@/lib/db/users";
import { readImportSource } from "@/lib/db/content-import";
import { IMPORT_KINDS, type ImportKind } from "@/lib/workshop/import";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The workshop list and its create. Everything a workshop CONTAINS is served
// by the ordinary /api/campaigns/{id}/... routes, because a workshop is a
// campaigns row (docs/workshop-plan.md section 1). These two endpoints are
// only the row's own lifecycle.

const createWorkshopSchema = z.object({
  title: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).default(""),
  targetParty: z
    .object({
      size: z.number().int().min(1).max(8),
      level: z.number().int().min(1).max(20),
    })
    .partial()
    .default({}),
});

export async function GET() {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  // Each workshop carries how much of each kind it holds, so the list and
  // the import picker can both say "3 lore, 2 tables" without a second
  // round trip per workshop.
  const counted = (workshop: Campaign) => {
    const source = readImportSource(workshop.id);
    return Object.fromEntries(IMPORT_KINDS.map((kind) => [kind, source[kind].length])) as Record<ImportKind, number>;
  };
  const coauthorCount = (workshop: Campaign) => listCoauthors(workshop.id).filter((row) => row.status === "active").length;
  // The user's own first, as before; then the workshops others share with
  // them (`shared`), marked with whose they are; then the invites waiting on
  // their answer. The import pickers read `workshops` alone, so a shared
  // workshop is never offered as the user's own prep to copy.
  return Response.json({
    workshops: listWorkshopsForUser(user.id).map((workshop) => ({
      ...publicCampaign(workshop as Campaign),
      contents: counted(workshop as Campaign),
      access: "owner" as const,
      coauthors: coauthorCount(workshop as Campaign),
    })),
    shared: listSharedWorkshops(user.id).map((workshop) => ({
      ...publicCampaign(workshop),
      contents: counted(workshop),
      access: "coauthor" as const,
      ownerName: getUserById(workshop.ownerUserId)?.username ?? "",
      coauthors: coauthorCount(workshop),
    })),
    invites: listInvitesFor(user.id),
  });
}

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  if (user.mustChangePassword) {
    return Response.json({ error: "Set a new password to continue." }, { status: 403 });
  }
  if (!canCreateCampaigns(user)) {
    return campaignCreationRefusal();
  }

  const parsed = createWorkshopSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Invalid workshop." }, { status: 400 });
  }

  const workshop = createWorkshop(user.id, parsed.data);
  return Response.json({ workshop: publicCampaign(workshop) }, { status: 201 });
}
