import { z } from "zod";
import { currentUser, unauthorized } from "@/lib/auth";
import { PASTE_KINDS, PASTE_MAX } from "@/lib/paste-import/paste-logic";
import { pastePreview } from "@/lib/paste-import/paste";
import { nowIso } from "@/lib/db/core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// "Paste a stat block" (src/lib/paste-import): the text read into a draft
// for the editor of its kind, with what was read line by line and its SRD
// 5.1 match. Nothing is stored; the draft opens unsaved. No model is asked,
// so every server answers it.

const bodySchema = z.object({
  text: z.string().max(PASTE_MAX),
  // The author's correction of the guessed kind; left out, it is guessed.
  kind: z.enum(PASTE_KINDS).optional(),
  // An SRD 5.1 creature whose numbers the draft takes, or null to keep the
  // pasted ones.
  srd: z.string().trim().max(120).nullable().optional(),
});

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return unauthorized();
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: `Paste up to ${PASTE_MAX.toLocaleString("en")} characters of one creature, spell or item.` }, { status: 400 });
  }
  return Response.json({ preview: pastePreview({ ...parsed.data, at: nowIso() }) });
}
