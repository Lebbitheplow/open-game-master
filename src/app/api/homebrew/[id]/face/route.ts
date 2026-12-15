import { z } from "zod";
import { currentUser, unauthorized } from "@/lib/auth";
import { speciesFace } from "@/lib/db/species-faces";
import { genderOfLook, SPECIES_LOOKS } from "@/lib/homebrew/species-pictures-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const faceQuery = z.object({
  look: z.enum(SPECIES_LOOKS).default("neutral"),
  class: z.string().trim().max(80).optional(),
  genre: z.string().trim().max(80).optional(),
  w: z.enum(["256", "1024"]).default("256"),
});

// The face of a hero of a workshop species with no portrait of their own
// (issue 1375), where src/lib/placeholders.ts characterPlaceholder sends
// every token, rail and log line that draws one: a redirect to the
// species' picture for this look, or to the plate the hero would draw
// without one. A redirect and not the bytes, so the picture is served,
// sized and cached by the file route that checks who may open it. Never a
// 404: a face that cannot be shown falls back to a plate, as before.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const { id } = await params;
  const query = new URL(request.url).searchParams;
  const parsed = faceQuery.safeParse({
    look: query.get("look") ?? undefined,
    class: query.get("class") ?? undefined,
    genre: query.get("genre") ?? undefined,
    w: query.get("w") ?? undefined,
  });
  if (!parsed.success) {
    return Response.json({ error: "Ask for a look (feminine, masculine or neutral), a class, a genre and a width of 256 or 1024." }, { status: 400 });
  }
  const { look, w, ...rest } = parsed.data;
  const target = speciesFace({ userId: user.id }, id, { ...rest, gender: genderOfLook(look) }, w === "1024" ? 1024 : 256);
  // A minute: a picture the author replaces reaches the table soon, without
  // a request per token per render.
  return new Response(null, { status: 302, headers: { Location: target, "Cache-Control": "private, max-age=60" } });
}
