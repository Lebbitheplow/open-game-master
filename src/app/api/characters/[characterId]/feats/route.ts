import { currentUser, unauthorized } from "@/lib/auth";
import { refusal } from "@/lib/characters/admit";
import { armorClassOnShelf, extraFeatContextFor, giverName } from "@/lib/characters/extra-feats";
import { libraryWords } from "@/lib/characters/species-rules";
import { getCharacterForUser, listAssignmentsForCharacter, updateCharacter } from "@/lib/db/characters";
import { portraitStatus } from "@/lib/portrait";
import { requestT } from "@/lib/request-locale";
import { changeExtraFeats, giftChangeSchema } from "@/lib/srd/extra-feats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/characters/[characterId]/feats
//
// The owner gives their own hero a feat beyond what its level earned, or
// takes one back (issue 1542). It is kept apart as an extra feat: at a table
// they run it comes along, and at anybody else's it waits for whoever runs
// the story (src/lib/characters/extra-feats.ts seatExtraFeats). A copy
// already at a table is that table's and does not change.
const changeSchema = giftChangeSchema.pick({ give: true, take: true }).strict();

export async function POST(request: Request, { params }: { params: Promise<{ characterId: string }> }) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const { characterId } = await params;
  const t = requestT(request);
  const parsed = changeSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: t("Those feats could not be read.") }, { status: 400 });
  }
  const stored = getCharacterForUser(user.id, characterId);
  if (!stored) {
    return Response.json({ error: t("Character not found.") }, { status: 404 });
  }
  const changed = changeExtraFeats(
    stored.sheet,
    stored.level,
    parsed.data,
    { by: giverName(user.id), campaignId: null },
    extraFeatContextFor([user.id]),
  );
  if (!changed.ok) {
    return refusal(changed.problems);
  }
  const character = updateCharacter(user.id, characterId, stored.level, armorClassOnShelf(changed.sheet, stored.level, user.id));
  if (!character) {
    return Response.json({ error: t("Character not found.") }, { status: 404 });
  }
  return Response.json({
    character: {
      ...character,
      ...libraryWords(character),
      portraitStatus: portraitStatus(character.id),
      campaigns: listAssignmentsForCharacter(user.id, characterId),
    },
  });
}
