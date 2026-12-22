import { currentUser, unauthorized } from "@/lib/auth";
import { describeMonster, draftFromData } from "@/lib/bestiary/monster-draft";
import { normalizeOrigin, normalizeRecipe } from "@/lib/bestiary/origin-logic";
import { getHomebrew } from "@/lib/db/homebrew";
import { shelfOwnerFor } from "@/lib/db/workshop-coauthors";
import { listVersions } from "@/lib/db/homebrew-versions";
import { describeHomebrew } from "@/lib/homebrew/gear";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// An entry as it was before each of its saves, the latest first, for its
// author, each with who saved it. A creature comes as the bestiary's editor
// opens one. ?workshop=<id> reads a shared workshop's shelf, as the entry
// route does.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const { id } = await params;
  const entry = getHomebrew(shelfOwnerFor(new URL(request.url).searchParams.get("workshop"), user.id), id);
  if (!entry) {
    return Response.json({ error: "Not found." }, { status: 404 });
  }
  return Response.json({
    versions: listVersions(id).map((version) => {
      if (entry.kind !== "monster") {
        return { id: version.id, name: version.name, savedAt: version.savedAt, savedBy: version.savedBy, summary: describeHomebrew(entry.kind, version.data), data: version.data };
      }
      const draft = draftFromData(version.name, version.data);
      const origin = normalizeOrigin(version.data.origin);
      return {
        id: version.id,
        name: version.name,
        savedAt: version.savedAt,
        savedBy: version.savedBy,
        summary: describeMonster(draft),
        monster: { draft, desc: typeof version.data.desc === "string" ? version.data.desc : "", ...(origin ? { origin, adjust: normalizeRecipe(version.data.adjust) } : {}) },
      };
    }),
  });
}
