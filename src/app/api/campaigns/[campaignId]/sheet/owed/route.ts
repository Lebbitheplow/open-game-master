import { z } from "zod";
import { isErrorResponse, requireMember } from "@/lib/campaign-api";
import { getSheetForUser, ownLivingSheet, patchSheet } from "@/lib/db/sheets";
import { tableAuthors } from "@/lib/db/homebrew";
import { subclassExtrasFor } from "@/lib/db/subclass-extras";
import { raceGrantsFor, spellFactsFor } from "@/lib/characters/catalog";
import { applySheetPicks, sheetOwed, sheetPicksSchema, type SheetPicksContext } from "@/lib/characters/owed-on-sheet";
import { seatPicksContextFor } from "@/lib/characters/seat-preview";
import { publishPersisted } from "@/lib/events";
import { featChoicesSchema, type CharacterSheet, type FullPatchSheetInput } from "@/lib/schemas/sheet";
import { freeCantripCount } from "@/lib/srd/free-cantrips";
import { applyOwedPicks } from "@/lib/srd/owed-picks-logic";
import { requestT } from "@/lib/request-locale";
import { requestField, requestProblem } from "@/lib/schemas/request-problem-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The choices a character's levels earned and left open, made from the sheet.
//
// GET ?characterId=: what the level-ups left and the sheet can take now, as
// the pickers need it: the subclass and what the table offers, improvements,
// class skills, expertise, the spells the class still teaches
// (src/lib/characters/owed-on-sheet.ts).
//
// POST `picks`: those, made. POST `features` and `featChoices`: a class
// feature's own pick (issue #833): a dragon ancestor for a sorcerer saved
// before the pick existed, a favored enemy, a fighting style, the language a
// ranger's Favored Enemy teaches. Only what the sheet owes, judged as the
// level-up judges its picks (src/lib/srd/owed-picks-logic.ts), on the
// player's own character; whoever runs the table changes anything else
// through their own tools.
const owedSchema = z.object({
  characterId: z.string().min(1).max(80).optional(),
  // Each an owed option by its feature name ("Dragon Ancestor: Red").
  features: z.array(z.string().trim().min(1).max(120)).max(12).optional(),
  // An owed training pick, keyed by the grant's name.
  featChoices: featChoicesSchema.optional(),
  picks: sheetPicksSchema.optional(),
});

// A living character of the player's own, as the level-up reads it: the
// dead make no picks.
function ownSheet(campaignId: string, userId: string, named: string | null | undefined): CharacterSheet | null {
  if (named) {
    return ownLivingSheet(campaignId, userId, named);
  }
  const seated = getSheetForUser(campaignId, userId);
  return seated && !seated.isCompanion && seated.deathSaves?.dead !== true ? seated : null;
}

// The table's catalog, and the cantrips the hero's race gives on top of the
// class's (the level-up's own count, src/app/api/campaigns/[campaignId]/sheet/route.ts).
function picksContext(campaignId: string, sheet: CharacterSheet): SheetPicksContext {
  const race = raceGrantsFor(sheet.race, tableAuthors(campaignId));
  return { ...seatPicksContextFor({ id: campaignId }), freeCantrips: freeCantripCount(sheet, race?.cantripChoice?.count ?? 0) };
}

export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const sheet = ownSheet(campaignId, context.user.id, new URL(request.url).searchParams.get("characterId"));
  if (!sheet) {
    return Response.json({ error: requestT(request)("That is not one of your living characters.") }, { status: 404 });
  }
  return Response.json(sheetOwed(sheet, picksContext(campaignId, sheet)));
}

export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  const raw: unknown = await request.json().catch(() => ({}));
  const parsed = owedSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: requestProblem(parsed.error, raw, t, t("Say which owed pick to make.")), ...requestField(parsed.error) }, { status: 400 });
  }
  const sheet = ownSheet(campaignId, context.user.id, parsed.data.characterId);
  if (!sheet) {
    return Response.json({ error: t("That is not one of your living characters.") }, { status: 404 });
  }
  if (parsed.data.picks) {
    const made = applySheetPicks(sheet, parsed.data.picks, picksContext(campaignId, sheet));
    if (!made.ok) {
      return Response.json({ error: made.error, ...(made.field ? { field: made.field } : {}) }, { status: 400 });
    }
    return saved(campaignId, sheet.id, made.patch, made.made, t);
  }
  // The table's workshop and pack subclasses and its workshop feats, so the
  // regrant keeps what they grant (owed-picks-logic.ts OwedContext).
  const authors = tableAuthors(campaignId);
  const applied = applyOwedPicks(
    sheet,
    { features: parsed.data.features, featChoices: parsed.data.featChoices },
    { extras: subclassExtrasFor(authors), campaignId, spellOf: (name) => spellFactsFor(name, authors) },
  );
  if (!applied.ok) {
    return Response.json({ error: applied.error }, { status: 400 });
  }
  return saved(
    campaignId,
    sheet.id,
    {
      features: applied.features,
      ...(applied.proficiencies ? { proficiencies: applied.proficiencies } : {}),
      ...(applied.featChoices ? { featChoices: applied.featChoices } : {}),
      ...(applied.spellcasting ? { spellcasting: applied.spellcasting } : {}),
    },
    applied.made,
    t,
  );
}

function saved(campaignId: string, sheetId: string, patch: FullPatchSheetInput, made: string[], t: ReturnType<typeof requestT>): Response {
  const updated = patchSheet(sheetId, patch);
  if (!updated) {
    return Response.json({ error: t("Could not save the pick.") }, { status: 500 });
  }
  publishPersisted(campaignId, "sheet_updated", { sheet: updated });
  return Response.json({ sheet: updated, made });
}
