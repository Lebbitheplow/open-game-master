import { z } from "zod";
import { publishCast } from "@/lib/dm/cast";
import { openMarkedAtBegunTable } from "@/lib/dm/known-before";
import { isErrorResponse, requireDm } from "@/lib/campaign-api";
import {
  deleteNpc,
  getNpcById,
  listNpcs,
  setNpcArchived,
  setNpcPortrait,
  updateNpcFromDraft,
} from "@/lib/db/npcs";
import { describePersonality, normalizeNpcDraft } from "@/lib/npcs/forge";
import { isUploadedImagePath } from "@/lib/uploads";
import { queueNpcPortrait } from "@/lib/portrait";
import { recordsChanged } from "@/lib/workshop/record-events";
import { recordClash, recordSaved, takeBase } from "@/lib/workshop/record-guard";
import { refOf } from "@/lib/worldforge/model";
import { textKey } from "@/lib/language/text-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One NPC. PATCH rewrites them, archives them, or gives them a face; DELETE
// forgets them outright.
//
// Archiving and deleting are different things and the panel offers both.
// Archiving takes an NPC out of the prompt's Active NPCs block and nothing
// else, so their attitude, their agency and everything the party did to them
// survives and a name mention brings them back
// (src/lib/dm/npc-archive-logic.ts). Deleting is for an NPC who was written
// by mistake.

const patchSchema = z.object({
  draft: z.record(z.string(), z.unknown()).optional(),
  archived: z.boolean().optional(),
  // A path this app wrote through /api/upload, or "" to take the face away.
  portraitUrl: z
    .string()
    .refine((value) => value === "" || isUploadedImagePath(value), "Not an uploaded file.")
    .optional(),
  // Render one instead of uploading one.
  generatePortrait: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ campaignId: string; npcId: string }> },
) {
  const { campaignId, npcId } = await params;
  const context = await requireDm(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const existing = getNpcById(npcId);
  if (!existing || existing.campaignId !== campaignId) {
    return Response.json({ error: "That NPC is not at this table." }, { status: 404 });
  }
  const { base, rest } = takeBase(await request.json().catch(() => ({})));
  const parsed = patchSchema.safeParse(rest);
  if (!parsed.success) {
    return Response.json({ error: "Invalid NPC." }, { status: 400 });
  }
  const body = parsed.data;
  // In a shared workshop: a rewrite over another author's newer save is
  // refused with theirs, under the key its World tab page uses
  // (src/lib/workshop/record-guard.ts).
  const turn = recordClash(campaignId, "world", refOf("npc", npcId), base, context.user.id, () => existing);
  if (turn && body.draft) return turn;

  if (body.draft) {
    const outcome = normalizeNpcDraft(body.draft);
    if ("error" in outcome) {
      return Response.json({ error: outcome.error }, { status: 400 });
    }
    // A rename onto somebody else's name would make every social check
    // ambiguous, so it is refused; renaming to a different spelling of their
    // own name is fine and is what aliases are for.
    const clash = listNpcs(campaignId).some(
      (npc) => npc.id !== npcId && textKey(npc.name) === textKey(outcome.draft.name),
    );
    if (clash) {
      return Response.json(
        { error: `${outcome.draft.name} is already someone else at this table.` },
        { status: 409 },
      );
    }
    const saved = updateNpcFromDraft(campaignId, npcId, outcome.draft);
    if (!saved) {
      return Response.json({ error: "That NPC is not at this table." }, { status: 404 });
    }
    recordSaved(campaignId, "world", refOf("npc", npcId), context.user.id);
    // Someone the party knew before the story, marked before the GM's first
    // narration, is known from now (issue 731).
    openMarkedAtBegunTable(context.campaign, saved);
    if (body.generatePortrait) {
      // The saved row: an older app sends no race, and the row kept its own.
      queueNpcPortrait(context.campaign, {
        id: npcId,
        gender: saved.gender,
        race: saved.race,
        role: saved.role,
        trait: outcome.draft.trait,
        personality: describePersonality(outcome.draft.personality),
      });
    }
  }

  if (body.portraitUrl !== undefined) {
    setNpcPortrait(npcId, body.portraitUrl);
  }
  if (body.archived !== undefined) {
    setNpcArchived(npcId, body.archived);
  }

  recordsChanged(campaignId, "npc", "world");
  return Response.json({ ok: true, npc: getNpcById(npcId) });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ campaignId: string; npcId: string }> },
) {
  const { campaignId, npcId } = await params;
  const context = await requireDm(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const existing = getNpcById(npcId);
  if (!existing || existing.campaignId !== campaignId) {
    return Response.json({ error: "That NPC is not at this table." }, { status: 404 });
  }
  deleteNpc(npcId);
  publishCast(campaignId);
  recordsChanged(campaignId, "npc", "world");
  return Response.json({ ok: true });
}
