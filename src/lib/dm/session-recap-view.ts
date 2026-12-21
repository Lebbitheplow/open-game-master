import { listFactsVisibleTo } from "@/lib/db/facts";
import { listLocations } from "@/lib/db/locations";
import { listNpcs } from "@/lib/db/npcs";
import { getRecapRow, listSeats, type Attendee } from "@/lib/db/session-recaps";
import { listSheets } from "@/lib/db/sheets";
import type { GmRecap, PartyRecap, RecapProgress, SeatRecap } from "@/lib/dm/session-recap-logic";
import { recapLinks, type RecapLink } from "@/lib/dm/session-recap-links-logic";
import { listSessions, sessionsMissingRecaps } from "@/lib/dm/session-recap";
import { getDatabase } from "@/lib/db/core";

// What one reader is sent of the table's session recaps. A player gets the
// party's recap, their own seat's, and the people and places it names with
// the facts they may see about them; whoever steers the story also gets the
// GM's track and every seat's recap (to check what each player was told).
// Nothing a seat may not read leaves the server for it.

export type Viewer = { userId: string; steersStory: boolean };

export type SessionListEntry = {
  number: number;
  startedAt: string;
  endedAt: string;
  status: "queued" | "writing" | "ready" | "failed" | "cancelled" | "none";
  progress: RecapProgress | null;
  attendees: Array<Pick<Attendee, "name" | "characterName">>;
  source: "model" | "record" | "";
  unread: boolean;
  leftOff: string;
};

export type RecapView = {
  number: number;
  status: SessionListEntry["status"];
  progress: RecapProgress | null;
  startedAt: string;
  endedAt: string;
  attendees: Array<Pick<Attendee, "name" | "characterName">>;
  source: "model" | "record" | "";
  editedAt: string | null;
  error: string;
  party: PartyRecap | null;
  mine: (SeatRecap & { characterName: string }) | null;
  unread: boolean;
  links: RecapLink[];
  // Whoever steers the story only.
  gm?: GmRecap | null;
  seats?: Array<SeatRecap & { userId: string; name: string; characterName: string }>;
};

function unreadFor(campaignId: string, userId: string): Set<number> {
  const rows = getDatabase()
    .prepare(`SELECT number FROM session_recap_seats WHERE campaign_id = ? AND user_id = ? AND read_at IS NULL`)
    .all(campaignId, userId) as Array<{ number: number }>;
  return new Set(rows.map((row) => row.number));
}

export function sessionList(campaignId: string, viewer: Viewer): { sessions: SessionListEntry[]; missing: number } {
  const unread = unreadFor(campaignId, viewer.userId);
  const sessions = listSessions(campaignId).map((session) => ({
    number: session.number,
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    status: session.status,
    progress: session.progress,
    attendees: session.attendees.map((entry) => ({ name: entry.name, characterName: entry.characterName })),
    source: session.source,
    unread: session.status === "ready" && unread.has(session.number),
    leftOff: session.leftOff,
  }));
  return { sessions, missing: viewer.steersStory ? sessionsMissingRecaps(campaignId) : 0 };
}

export function recapView(campaignId: string, number: number, viewer: Viewer): RecapView | null {
  const row = getRecapRow(campaignId, number);
  if (!row) return null;
  const seats = listSeats(campaignId, number);
  const own = seats.find((seat) => seat.userId === viewer.userId) ?? null;
  const ready = row.status === "ready" || Boolean(row.party);
  const party = ready ? row.party : null;
  const mine = own?.seat && own.characterId ? { ...own.seat, characterName: own.characterName } : null;
  const ownedIds = listSheets(campaignId)
    .filter((sheet) => sheet.userId === viewer.userId)
    .map((sheet) => sheet.id);
  const text = [party?.leftOff ?? "", ...(party?.inShort ?? []), ...(party?.story ?? []), ...(mine?.did ?? []), ...(mine?.rest ?? [])].join("\n");
  const links = text.trim()
    ? recapLinks({
        text,
        people: listNpcs(campaignId)
          .filter((npc) => viewer.steersStory || npc.metAt || npc.heardAt)
          .map((npc) => ({ name: npc.name })),
        places: listLocations(campaignId)
          .filter((place) => viewer.steersStory || place.visited)
          .map((place) => place.name),
        // What the party knows, at every seat: the GM may be showing their
        // screen, and the secrets have their own box in the GM's track.
        facts: listFactsVisibleTo(campaignId, ownedIds, false).map((fact) => ({ subject: fact.subject, fact: fact.fact })),
      })
    : [];
  const view: RecapView = {
    number: row.number,
    status: row.status,
    progress: row.progress,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    attendees: row.attendees.map((entry) => ({ name: entry.name, characterName: entry.characterName })),
    source: row.source,
    editedAt: row.editedAt,
    error: row.error,
    party,
    mine,
    unread: Boolean(own && !own.readAt && ready),
    links,
  };
  if (viewer.steersStory) {
    view.gm = row.gm;
    view.seats = seats
      .filter((seat) => seat.seat && seat.characterId)
      .map((seat) => ({ ...seat.seat!, userId: seat.userId, name: row.attendees.find((entry) => entry.userId === seat.userId)?.name ?? "", characterName: seat.characterName }));
  }
  return view;
}
