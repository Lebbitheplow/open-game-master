import { z } from "zod";
import { currentUser, unauthorized } from "@/lib/auth";
import { deleteCampaignWithFiles } from "@/lib/campaign-deletion";
import { publicCampaign, type Campaign } from "@/lib/db/campaigns";
import {
  getWorkshopForEditor,
  renameWorkshop,
  setWorkshopTargetParty,
} from "@/lib/db/workshops";
import { listCoauthors } from "@/lib/db/workshop-coauthors";
import { getUserById } from "@/lib/db/users";
import { mayDo, refusalFor } from "@/lib/workshop/coauthors-logic";
import { forgetWorkshopClaims } from "@/lib/workshop/editing-claims";
import { readImportSource } from "@/lib/db/content-import";
import { setCommonWorkshop } from "@/lib/db/workshop-common";
import { IMPORT_KINDS, type ImportKind } from "@/lib/workshop/import";
import { deleteWorkshopTestFights } from "@/lib/workshop/test-fight";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One workshop: read it, rename it, retarget the party it is built for, or
// throw it away. getWorkshopForEditor checks membership, kind and that the
// caller owns or co-authors it together, so a campaign id sent here is a
// 404 rather than a way to reach a playing table through a prep route. A
// co-author reads, renames and retargets it; deleting it and tying it to
// another workshop stay the owner's (src/lib/workshop/coauthors-logic.ts).

const patchSchema = z.object({
  title: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(500).optional(),
  targetParty: z
    .object({
      size: z.number().int().min(1).max(8),
      level: z.number().int().min(1).max(20),
    })
    .partial()
    .optional(),
  // The shared workshop this one draws on (#159); "" detaches it.
  commonWorkshopId: z.string().trim().max(80).optional(),
});

async function resolve(workshopId: string) {
  const user = await currentUser();
  if (!user) {
    return { error: unauthorized() };
  }
  const workshop = getWorkshopForEditor(workshopId, user.id);
  if (!workshop) {
    return { error: Response.json({ error: "Workshop not found." }, { status: 404 }) };
  }
  return { workshop };
}

const refuse = (action: Parameters<typeof refusalFor>[0]) => Response.json({ error: refusalFor(action) }, { status: 403 });

// The same per-kind counts the list route serves, so WorkshopSummary's
// contents field is true from every route that hands one out.
// With who has it: whether the caller owns it or co-authors it, the
// owner's name, and how many write in it beside the owner, so the page
// shows the co-author controls and asks for the turn-taking only when the
// workshop is shared.
function withContents(workshop: Campaign, access: "owner" | "coauthor") {
  const source = readImportSource(workshop.id);
  const contents = Object.fromEntries(
    IMPORT_KINDS.map((kind) => [kind, source[kind].length]),
  ) as Record<ImportKind, number>;
  const coauthors = listCoauthors(workshop.id).filter((row) => row.status === "active").length;
  return { ...publicCampaign(workshop), contents, access, ownerName: getUserById(workshop.ownerUserId)?.username ?? "", coauthors };
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ workshopId: string }> },
) {
  const { workshopId } = await params;
  const resolved = await resolve(workshopId);
  if (resolved.error) {
    return resolved.error;
  }
  return Response.json({ workshop: withContents(resolved.workshop, resolved.workshop.access) });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ workshopId: string }> },
) {
  const { workshopId } = await params;
  const resolved = await resolve(workshopId);
  if (resolved.error) {
    return resolved.error;
  }
  const parsed = patchSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Invalid change." }, { status: 400 });
  }
  const { workshop } = resolved;
  const { title, description, targetParty, commonWorkshopId } = parsed.data;
  if (commonWorkshopId !== undefined && !mayDo(workshop.access, "link_common")) {
    return refuse("link_common");
  }
  if (commonWorkshopId !== undefined) {
    const linked = setCommonWorkshop(workshop, commonWorkshopId);
    if ("error" in linked) {
      return Response.json({ error: linked.error }, { status: 400 });
    }
  }

  if (title !== undefined || description !== undefined) {
    renameWorkshop(
      workshop.id,
      title ?? workshop.title,
      description ?? workshop.description,
    );
  }
  if (targetParty) {
    setWorkshopTargetParty(workshop, targetParty);
  }

  const updated = getWorkshopForEditor(workshop.id, workshop.ownerUserId);
  return Response.json({ workshop: updated ? withContents(updated, workshop.access) : null });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ workshopId: string }> },
) {
  const { workshopId } = await params;
  const resolved = await resolve(workshopId);
  if (resolved.error) {
    return resolved.error;
  }
  if (!mayDo(resolved.workshop.access, "delete")) {
    return refuse("delete");
  }
  forgetWorkshopClaims(resolved.workshop.id);
  // A workshop is a campaign row, so it gets the same sweep a deleted
  // campaign does: the cascades, then the art only it used. Its test fights
  // (src/lib/workshop/test-fight.ts) are tables of their own and go first.
  deleteWorkshopTestFights(resolved.workshop.id);
  deleteCampaignWithFiles(resolved.workshop.id);
  return Response.json({ ok: true });
}
