import { currentUser, unauthorized } from "@/lib/auth";
import { carriesTune, installedCounts, installedTracks } from "@/lib/ambience/library";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Which ambience cues this install can actually play, every take of each,
// and who to credit.
//
// Not campaign-scoped: the library is one set of files shared by every
// table, and the answer is identical for every seat. Clients ask once on
// load and play only the cues named here, so a table that has never
// installed the library gets silence instead of a 404 on every scene change.
export async function GET() {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const tracks = installedTracks();
  // A take's loop points ride along only when its file declares them, and
  // `tune` only on a room sound that is music, so an older client reads the
  // same shape it always did.
  const byCue: Record<string, Array<{ url: string; title: string; loopStart?: number; loopEnd?: number; tune?: true }>> = {};
  for (const track of tracks) {
    (byCue[track.cueId] ??= []).push({
      url: track.url,
      // The name an admin typed, on the panel only: the credits below keep the
      // recording's own title.
      title: track.name ?? track.title,
      ...(track.loop ? { loopStart: track.loop.start } : {}),
      ...(track.loop?.end !== undefined ? { loopEnd: track.loop.end } : {}),
      ...(carriesTune(track) ? { tune: true as const } : {}),
    });
  }
  return Response.json({
    tracks: byCue,
    counts: installedCounts(tracks),
    credits: tracks.map(({ cueId, file, title, author, source, license }) => ({
      cueId,
      file,
      title,
      author,
      source,
      license,
    })),
  });
}
