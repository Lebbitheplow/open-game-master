import { z } from "zod";
import { capsFor, isErrorResponse, requireMember, requireStoryAuthority } from "@/lib/campaign-api";
import { publishEphemeral } from "@/lib/events";
import { createRealm, listCrossings, listRealms, partyRealm } from "@/lib/db/realms";
import { REALM_KINDS } from "@/lib/realms/realm-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The realms of a campaign (issue 1352): the separate lands it spans, each
// with a region map of its own. A player sees the realms the table has
// discovered and the crossings they know or that lead somewhere they know;
// whoever steers the story sees all of them.
export async function GET(_request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const secrets = capsFor(context).steersStory;
  const realms = listRealms(campaignId).filter((realm) => secrets || realm.discovered);
  const shown = new Set(realms.map((realm) => realm.id));
  const crossings = listCrossings(campaignId).filter(
    (crossing) => secrets || (shown.has(crossing.fromRealm) && (crossing.known || shown.has(crossing.toRealm))),
  );
  const here = partyRealm(campaignId);
  return Response.json({
    realms: realms.map((realm) =>
      secrets
        ? realm
        : { id: realm.id, name: realm.name, kind: realm.kind, parentId: realm.parentId, discovered: true },
    ),
    crossings: secrets
      ? crossings
      : crossings.map(({ requirement: _requirement, ...crossing }) => {
          void _requirement;
          return crossing;
        }),
    partyRealm: shown.has(here) ? here : null,
  });
}

const createSchema = z.object({
  name: z.string().trim().min(1).max(80),
  kind: z.enum(REALM_KINDS).default("realm"),
  parentId: z.string().max(40).optional(),
  climate: z.string().max(40).optional(),
  danger: z.number().int().min(0).max(400).optional(),
  flavor: z.string().max(600).optional(),
  discovered: z.boolean().optional(),
});

// A new realm, made by whoever steers the story. It starts undiscovered: the
// players learn of it when the party reaches it, hears of it, or the GM
// shows it.
export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = createSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "A realm needs a name and one of the kinds of land." }, { status: 400 });
  }
  const made = createRealm(campaignId, parsed.data);
  if ("error" in made) {
    return Response.json({ error: made.error }, { status: 400 });
  }
  publishEphemeral(campaignId, "realms_updated", { at: Date.now() });
  return Response.json({ realm: made });
}
