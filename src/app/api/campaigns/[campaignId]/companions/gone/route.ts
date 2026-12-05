import { isErrorResponse, requireMember } from "@/lib/campaign-api";
import { campaignSeats } from "@/lib/db/campaigns";
import { goneCompanions } from "@/lib/db/companion-npcs";
import { listDepartures } from "@/lib/db/departures";
import { listAwaySheets } from "@/lib/db/sheets";
import { sheetForViewer } from "@/lib/dm/sheet-view";
import { LEFT_TABLE_HOW, decidesRemoval } from "@/lib/leave-table-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The Party panel's Gone list (issue 503): the lasting companions who left
// this party, with how they went as the table saw it. Every seat reads the
// same list: a departure happens in front of everyone. A plan a companion
// still in the party holds is a storyteller secret and is never here.
//
// The characters of players who left the table are here too (issue 997):
// kept, out of play, and back with their player. Whoever decides who is
// removed is also sent what they need to act on one: whether the invite
// code is shut to that player (to open it again), and the sheet itself, so
// its Adjust can still hand a quest item to someone in the party.
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const seats = campaignSeats(context.campaign);
  const decides = decidesRemoval(seats, context.user.id);
  const departures = listDepartures(campaignId);
  const byPlayer = new Map(departures.map((departure) => [departure.userId, departure]));
  const away = listAwaySheets(campaignId).filter((sheet) => !sheet.isCompanion);
  const heroes = away.flatMap((sheet) => {
    const departure = byPlayer.get(sheet.userId);
    if (!departure) {
      return [];
    }
    return [
      {
        kind: "hero" as const,
        sheetId: sheet.id,
        name: sheet.name,
        how: LEFT_TABLE_HOW,
        at: departure.leftAt,
        portraitUrl: sheet.portrait?.url ?? "",
        race: sheet.race,
        class: sheet.class,
        gender: sheet.gender ?? "",
        userId: sheet.userId,
        player: departure.username,
        // The numbers and the gear; the notes stay their player's.
        ...(decides ? { mayRejoin: departure.mayRejoin, sheet: sheetForViewer(sheet, seats, context.user.id) } : {}),
      },
    ];
  });
  // A player removed before they had a character leaves no card behind, and
  // whoever decides still has to be able to let them back.
  const withHero = new Set(away.map((sheet) => sheet.userId));
  const players = decides
    ? departures
        .filter((departure) => !departure.mayRejoin && !withHero.has(departure.userId))
        .map((departure) => ({
          kind: "player" as const,
          name: departure.username,
          how: "Removed from the table",
          at: departure.leftAt,
          portraitUrl: "",
          race: "",
          class: "",
          gender: "",
          userId: departure.userId,
          player: departure.username,
          mayRejoin: false,
        }))
    : [];
  const gone = [...goneCompanions(campaignId), ...heroes, ...players].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  return Response.json({ gone });
}
