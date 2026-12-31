import { z } from "zod";
import { isErrorResponse, requireAdmin } from "@/lib/admin-api";
import { SONG_NAME_MAX } from "@/lib/ambience/song-book-logic";
import { requestT } from "@/lib/request-locale";
import { listSongs, orderSongs, renameSong } from "@/lib/ambience/songs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The songs in the sound library, for the admin panel's list (issue 1683):
// GET reads every room's and mood's takes in the order they play, PATCH
// names one or puts a cue's takes in a new order. Both answer with the list
// as it now stands.
export async function GET() {
  const admin = await requireAdmin();
  if (isErrorResponse(admin)) {
    return admin;
  }
  return Response.json({ cues: listSongs() });
}

const fileSchema = z.string().min(1).max(120);
const bodySchema = z.union([
  z.object({ file: fileSchema, name: z.string().max(SONG_NAME_MAX) }).strict(),
  z.object({ cueId: z.string().min(1).max(60), files: z.array(fileSchema).min(1).max(500) }).strict(),
]);

export async function PATCH(request: Request) {
  const admin = await requireAdmin();
  if (isErrorResponse(admin)) {
    return admin;
  }
  const t = requestT(request);
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: t("Give a song and its name ({max} characters at most), or a cue and its songs in order.", { max: SONG_NAME_MAX }) }, { status: 400 });
  }
  const body = parsed.data;
  const result = "name" in body ? renameSong(body.file, body.name) : orderSongs(body.cueId, body.files);
  if ("error" in result) {
    return Response.json({ error: t(result.error) }, { status: 409 });
  }
  return Response.json({ cues: listSongs() });
}
