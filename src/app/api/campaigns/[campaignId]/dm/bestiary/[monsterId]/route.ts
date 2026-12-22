import { z } from "zod";
import { readProvenance } from "@/lib/provenance/provenance-logic";
import { isErrorResponse, requireDm } from "@/lib/campaign-api";
import { checkMonsterDraft } from "@/lib/bestiary/monster-draft";
import {
  deleteHomebrewMonster,
  getHomebrewMonster,
  historyFrom,
  updateHomebrewMonster,
} from "@/lib/bestiary/homebrew-monsters";
import { markHomebrewEditor } from "@/lib/db/homebrew";
import { shelfOwnerFor } from "@/lib/db/workshop-coauthors";
import { getUserById } from "@/lib/db/users";
import { staleSave, staleSaveMessage } from "@/lib/workshop/save-conflict-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One hand-built monster: read it, save it, throw it away.
//
// PATCH takes the WHOLE block, not a patch of it. A stat block is one thing
// a person is looking at, and half-saving it is how an armour class and a
// challenge rating end up describing different monsters.
//
// The monster is on the shelf of whoever the campaign path names as its
// keeper: a co-author of a shared workshop works on its owner's
// (src/lib/db/workshop-coauthors.ts shelfOwnerFor), everyone else on their
// own. A save carries `base`, the updatedAt its editor opened; one made over
// a newer save by someone else is refused with that save, to compare.

const patchSchema = z.object({
  draft: z.unknown(),
  desc: z.string().trim().max(8_000).default(""),
  // Where a copy came from and what was adjusted (origin-logic.ts), checked
  // there. Left out, the stored ones stay.
  origin: z.unknown().optional(),
  adjust: z.unknown().optional(),
  // The credit and a model's part (src/lib/provenance/provenance-logic.ts).
  // Left out, the stored provenance stays; sent, its origin still does.
  provenance: z.unknown().optional(),
  base: z.string().max(40).optional(),
});

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ campaignId: string; monsterId: string }> },
) {
  const { campaignId, monsterId } = await params;
  const context = await requireDm(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const monster = getHomebrewMonster(shelfOwnerFor(campaignId, context.user.id), monsterId);
  return monster
    ? Response.json({ monster: { ...monster, ...(monster.updatedBy ? { updatedByName: getUserById(monster.updatedBy)?.username ?? "Someone" } : {}) } })
    : Response.json({ error: "No such monster." }, { status: 404 });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ campaignId: string; monsterId: string }> },
) {
  const { campaignId, monsterId } = await params;
  const context = await requireDm(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = patchSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "That is not a stat block." }, { status: 400 });
  }
  const shelf = shelfOwnerFor(campaignId, context.user.id);
  const current = getHomebrewMonster(shelf, monsterId);
  if (current && staleSave(parsed.data.base, current, context.user.id)) {
    const name = getUserById(current.updatedBy ?? "")?.username ?? "Someone";
    return Response.json({ error: staleSaveMessage(name), conflict: { monster: current, savedBy: name, savedAt: current.updatedAt } }, { status: 409 });
  }
  const checked = checkMonsterDraft(parsed.data.draft);
  if ("error" in checked) {
    return Response.json({ error: checked.error }, { status: 400 });
  }
  const monster = updateHomebrewMonster(
    shelf,
    monsterId,
    checked.draft,
    parsed.data.desc,
    historyFrom(parsed.data),
    readProvenance(parsed.data.provenance),
  );
  if (monster) markHomebrewEditor(monster.id, context.user.id);
  return monster
    ? Response.json({ monster: { ...monster, updatedBy: context.user.id, updatedByName: context.user.username } })
    : Response.json({ error: "No such monster." }, { status: 404 });
}

// Forgets a monster: archived, so what already names it still fights with
// it (src/lib/bestiary/homebrew-monsters.ts). ?purge=1 deletes it for good.
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ campaignId: string; monsterId: string }> },
) {
  const { campaignId, monsterId } = await params;
  const context = await requireDm(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const purge = new URL(request.url).searchParams.get("purge") === "1";
  const shelf = shelfOwnerFor(campaignId, context.user.id);
  // The shelf is its owner's own Bestiary: a co-author forgets a monster
  // (the owner brings it back) and never deletes one for good.
  if (purge && shelf !== context.user.id) {
    return Response.json({ error: "Only the workshop's owner can delete a monster for good. You can forget it, and bring it back." }, { status: 403 });
  }
  return deleteHomebrewMonster(shelf, monsterId, { purge })
    ? Response.json({ ok: true })
    : Response.json({ error: "No such monster." }, { status: 404 });
}
