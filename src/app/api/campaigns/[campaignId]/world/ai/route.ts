import { z } from "zod";
import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { applyForge } from "@/lib/db/world-forge-io";
import { askTheWorld, draftEntry, forgeFromInterview, forgeFromNotes, interviewQuestion, paintEntry } from "@/lib/dm/world-ai";
import { INTERVIEW_CHARS, INTERVIEW_STYLE_MAX, INTERVIEW_STYLES, INTERVIEW_TOPIC_MAX, INTERVIEW_TURN_MAX, INTERVIEW_TURNS, interviewLength } from "@/lib/worldforge/interview";
import { FORGE_APPLY } from "@/lib/worldforge/forge-reading";
import { codexPictureWords } from "@/lib/codex/codex";
import { publishEphemeral } from "@/lib/events";
import { requestT } from "@/lib/request-locale";
import { parseRef } from "@/lib/worldforge/model";
import { recordsChanged } from "@/lib/workshop/record-events";
import { engineLine } from "@/lib/i18n/engine-lines";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// WorldForge's AI tools (src/lib/dm/world-ai.ts), the DM's alone. The forge,
// its interview, ask and draft only answer; nothing is written until the DM keeps it
// ("apply" writes a forge preview's ticked rows). Paint queues a picture on
// the media queue and answers at once with its job, which the entry's
// paint route (world/entities/[ref]/paint) reads and decides; a refusal
// answers with the failed job and its reason.
const ref = z.string().max(100).refine((value) => parseRef(value) !== null);
// The forge's interview so far (src/lib/worldforge/interview.ts), sent whole
// with each request: the server keeps none of it.
const talk = {
  topic: z.string().trim().max(INTERVIEW_TOPIC_MAX).default(""),
  turns: z.array(z.object({ role: z.enum(["asks", "answers"]), text: z.string().trim().min(1).max(INTERVIEW_TURN_MAX) })).max(INTERVIEW_TURNS).default([]),
};
// One part of a text the page reads a part at a time
// (src/lib/worldforge/forge-reading.ts): what the parts before it listed, by
// the page's own row keys.
const reading = z
  .object({
    found: z.array(z.object({ key: z.string().regex(/^new:\d{1,5}$/), name: z.string().trim().min(1).max(80), aliases: z.array(z.string().trim().max(80)).max(10).default([]) })).max(500),
    from: z.number().int().min(0).max(99_999),
  })
  .optional();
const bodySchema = z.discriminatedUnion("tool", [
  // How to ask goes with the question alone; the forge is never told it.
  z.object({ tool: z.literal("interview"), ...talk, style: z.enum(INTERVIEW_STYLES).default("plain"), custom: z.string().trim().max(INTERVIEW_STYLE_MAX).default("") }),
  z.object({ tool: z.literal("forge_interview"), ...talk, hint: z.string().trim().max(300).default(""), reading }),
  z.object({ tool: z.literal("forge"), text: z.string().trim().min(1).max(20_000), hint: z.string().trim().max(300).default(""), reading }),
  // build: help with building (src/lib/worldforge/ask-build.ts). The answer
  // comes with suggestions, sent apart; nothing is written.
  z.object({ tool: z.literal("ask"), question: z.string().trim().min(1).max(1_000), build: z.boolean().default(false) }),
  z.object({ tool: z.literal("draft"), ref, hint: z.string().trim().max(300).default("") }),
  // from "codex": "Paint from this entry" on a Codex person or place,
  // painted from what the party may read of them alone.
  z.object({ tool: z.literal("paint"), ref, from: z.literal("codex").optional() }),
  z.object({ tool: z.literal("apply"), entities: z.array(z.unknown()).max(FORGE_APPLY.entities), links: z.array(z.unknown()).max(FORGE_APPLY.links), stubs: z.array(z.string().max(120)).max(FORGE_APPLY.stubs).default([]), notes: z.array(z.unknown()).max(FORGE_APPLY.notes).default([]) }),
]);

export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const t = requestT(request);
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: t("That request is not one WorldForge knows.") }, { status: 400 });
  }
  const body = parsed.data;
  const answer = (result: object) =>
    "error" in result ? Response.json({ ...result, error: engineLine(String(result.error), t) }, { status: 502 }) : Response.json(result);
  if ((body.tool === "interview" || body.tool === "forge_interview") && interviewLength(body.topic, body.turns) > INTERVIEW_CHARS) {
    return Response.json({ error: t("This interview is too long to read whole. Forge what was said, then start another.") }, { status: 400 });
  }
  switch (body.tool) {
    case "interview":
      return answer(await interviewQuestion(context.campaign, body.topic, body.turns, { style: body.style, custom: body.custom }));
    case "forge_interview":
      return answer(await forgeFromInterview(context.campaign, body.topic, body.turns, body.hint, body.reading));
    case "forge":
      return answer(await forgeFromNotes(context.campaign, body.text, body.hint, { reading: body.reading }));
    case "ask":
      return answer(await askTheWorld(context.campaign, body.question, { build: body.build }));
    case "draft":
      return answer(await draftEntry(context.campaign, body.ref, body.hint));
    case "paint": {
      let partyWords: string | undefined;
      if (body.from === "codex") {
        const target = parseRef(body.ref);
        if (target?.shelf !== "npc" && target?.shelf !== "location") {
          return Response.json({ error: t("Only a person or a place in the Codex is painted from it.") }, { status: 400 });
        }
        partyWords = codexPictureWords(context.campaign, target.shelf === "npc" ? "person" : "place", target.id);
      }
      const painted = await paintEntry(context.campaign, body.ref, context.user, partyWords === undefined ? {} : { partyWords });
      if ("error" in painted) {
        const { status, error, ...rest } = painted;
        return Response.json({ ...rest, error: engineLine(error, t) }, { status });
      }
      return Response.json(painted);
    }
    case "apply": {
      const result = applyForge(campaignId, body);
      publishEphemeral(campaignId, "world_updated", { at: Date.now() });
      recordsChanged(campaignId, "npc", "lore", "location", "faction", "world");
      return Response.json(result);
    }
  }
}
