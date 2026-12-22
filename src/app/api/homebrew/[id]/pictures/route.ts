import { z } from "zod";
import { currentUser, unauthorized } from "@/lib/auth";
import { shelfOwnerFor } from "@/lib/db/workshop-coauthors";
import { isErrorResponse, requireMember } from "@/lib/campaign-api";
import { imagesAvailable } from "@/lib/capabilities";
import { getHomebrew, setSpeciesPicture } from "@/lib/db/homebrew";
import { readSpeciesPictures, SPECIES_LOOKS, type SpeciesLook } from "@/lib/homebrew/species-pictures-logic";
import { mayReadMedia } from "@/lib/media-access";
import { queueSpeciesPortrait, speciesPortraitStatus } from "@/lib/portrait";
import { requestT } from "@/lib/request-locale";
import { isUploadedImagePath } from "@/lib/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A workshop species' faces (issue 1375), one per look: set the moment one
// is added or taken away, rather than with the editor's Save, because a
// painting lands while the form is open and a Save mid-paint must not undo
// it (the PATCH route keeps whatever this one stored).

const setSchema = z.object({
  look: z.enum(SPECIES_LOOKS),
  // A picture /api/upload wrote for this account, or null to take it away.
  url: z.string().max(200).nullable(),
});

const paintSchema = z.object({
  look: z.enum(SPECIES_LOOKS),
  // The workshop it was asked from: painted in its look, from its language.
  campaignId: z.string().max(80).optional(),
});

function painting(entryId: string): Record<SpeciesLook, string | null> {
  return Object.fromEntries(SPECIES_LOOKS.map((look) => [look, speciesPortraitStatus(entryId, look)])) as Record<SpeciesLook, string | null>;
}

async function ownSpecies(id: string, request: Request) {
  const user = await currentUser();
  if (!user) {
    return { response: unauthorized() } as const;
  }
  // From inside a shared workshop, its owner's shelf (workshop-coauthors.ts).
  const shelf = shelfOwnerFor(new URL(request.url).searchParams.get("workshop"), user.id);
  const entry = getHomebrew(shelf, id);
  if (!entry || entry.kind !== "race") {
    return { response: Response.json({ error: "That is not one of your species." }, { status: 404 }) } as const;
  }
  return { user, entry, shelf } as const;
}

// The pictures it has and where each look's painting is.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const own = await ownSpecies((await params).id, request);
  if ("response" in own) {
    return own.response;
  }
  return Response.json({ pictures: readSpeciesPictures(own.entry.data.pictures), painting: painting(own.entry.id) });
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const own = await ownSpecies((await params).id, request);
  if ("response" in own) {
    return own.response;
  }
  const t = requestT(request);
  const parsed = setSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: t("Name a look (feminine, masculine or neutral) and a picture, or none to take it away.") }, { status: 400 });
  }
  const { look, url } = parsed.data;
  // Only a picture this server stored, and one its author may open: an
  // address typed in could otherwise lend a species another table's art.
  if (url !== null && (!isUploadedImagePath(url) || !mayReadMedia(own.user, url))) {
    return Response.json({ error: t("That picture was not uploaded here. Upload it again.") }, { status: 400 });
  }
  const updated = setSpeciesPicture(own.shelf, own.entry.id, look, url);
  if (!updated) {
    return Response.json({ error: "That is not one of your species." }, { status: 404 });
  }
  return Response.json({ entry: updated, pictures: readSpeciesPictures(updated.data.pictures) });
}

// Paints one look from what the species says of itself; the picture is set
// on the species when it lands.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const own = await ownSpecies((await params).id, request);
  if ("response" in own) {
    return own.response;
  }
  const t = requestT(request);
  const parsed = paintSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: t("Name the look to paint: feminine, masculine or neutral.") }, { status: 400 });
  }
  const { look, campaignId } = parsed.data;
  const context = campaignId ? await requireMember(campaignId) : null;
  if (context && isErrorResponse(context)) {
    return context;
  }
  if (!(await imagesAvailable())) {
    return Response.json({ error: t("This server has no image model to paint with. Upload a picture instead.") }, { status: 409 });
  }
  // A second press while one is painting answers that one.
  const state = speciesPortraitStatus(own.entry.id, look);
  if (state === "queued" || state === "generating") {
    return Response.json({ ok: true, status: state }, { status: 202 });
  }
  queueSpeciesPortrait(own.shelf, own.entry.id, look, context?.campaign);
  return Response.json({ ok: true, status: "queued" }, { status: 202 });
}
