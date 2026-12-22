import { z } from "zod";
import { isErrorResponse, requirePrepAuthority } from "@/lib/campaign-api";
import { getTemplateSetup, insertEncounterTemplate, listEncounterTemplates } from "@/lib/db/encounter-templates";
import { describeFightSetup } from "@/lib/workshop/fight-setup-logic";
import {
  checkRoster,
  normalizeTemplateExtras,
  normalizeTemplateMap,
  parseRoster,
  rosterSize,
  TEMPLATE_HINT_MAX,
  TEMPLATE_NAME_MAX,
  TEMPLATE_NOTES_MAX,
} from "@/lib/dm/encounter-template-logic";
import { templateDifficulty } from "@/lib/dm/encounter-templates";
import { EVENTS_REFUSAL, EXTRAS_INPUT, eventsUnreadable } from "@/lib/dm/fight-event-logic";
import { requestT } from "@/lib/request-locale";
import { fitPlanToMap } from "@/lib/dm/fight-ground";
import { getPreparedMap } from "@/lib/db/prepared-maps";
import { MAP_THEMES } from "@/lib/battlemap/generate";
import { sceneIds } from "@/lib/ambience/catalog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const AMBIENTS = ["bright", "dim", "dark"];

const bodySchema = z.object({
  name: z.string().trim().min(1).max(TEMPLATE_NAME_MAX),
  // The roster as typed: "goblin x4" on its own line, the same shorthand the
  // console's Start a fight box takes.
  enemies: z.string().trim().min(1).max(2_000),
  battlefield: z.string().trim().max(TEMPLATE_HINT_MAX).default(""),
  notes: z.string().trim().max(TEMPLATE_NOTES_MAX).default(""),
  map: z.unknown().optional(),
  // Placements, hidden slots, overrides, rewards and phases, cleaned
  // against the roster by the pure normalizer.
  // Its events are checked here (fight-event-logic.ts): an action of a
  // kind no event has, a die or a result, is refused, not dropped.
  extras: EXTRAS_INPUT.optional(),
});

// Each template carries its difficulty readout, computed fresh: the party
// levels up between the prep and the session, and a saved verdict would go
// quietly stale. And the set-up a test of it saved, in words (issue 685):
// null for none.
function withReadout(
  campaign: Parameters<typeof templateDifficulty>[0],
  templates: ReturnType<typeof listEncounterTemplates>,
  t: Parameters<typeof templateDifficulty>[3],
) {
  return templates.map((template) => {
    const setup = getTemplateSetup(template.id);
    return {
      ...template,
      readout: templateDifficulty(campaign, template.enemies, template.extras, t),
      setup: setup ? describeFightSetup(setup) : null,
      // A party from another table is no party a test here can seat again
      // (fight-setup-logic.ts portableSetup): the Test sheet offers none.
      setupParty: setup && setup.party.kind !== "elsewhere" ? setup.party : null,
    };
  });
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requirePrepAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  return Response.json({
    templates: withReadout(context.campaign, listEncounterTemplates(campaignId), requestT(request)),
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requirePrepAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  const body: unknown = await request.json().catch(() => ({}));
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: eventsUnreadable(body) ? EVENTS_REFUSAL : t("A prepared encounter needs a name and a roster.") },
      { status: 400 },
    );
  }
  const roster = checkRoster(parseRoster(parsed.data.enemies));
  if ("error" in roster) {
    return Response.json({ error: roster.error }, { status: 400 });
  }
  const map = normalizeTemplateMap(parsed.data.map, { themes: MAP_THEMES, ambients: AMBIENTS, scenes: sceneIds() });
  // The pure normalizer only shape-checks the id; whether the map is really
  // in this campaign's drawer is answered here, where the DB is.
  if (map.mapId && !getPreparedMap(campaignId, map.mapId)) {
    return Response.json(
      { error: t("That prepared map is not in this campaign's drawer.") },
      { status: 400 },
    );
  }
  const template = insertEncounterTemplate({
    campaignId,
    name: parsed.data.name,
    enemies: roster.rows,
    battlefield: parsed.data.battlefield,
    map,
    notes: parsed.data.notes,
    extras: fitPlanToMap(campaignId, normalizeTemplateExtras(parsed.data.extras, rosterSize(roster.rows)), map.mapId),
    createdByUserId: context.user.id,
  });
  return Response.json(
    { template: { ...template, readout: templateDifficulty(context.campaign, template.enemies, template.extras, requestT(request)) } },
    { status: 201 },
  );
}
