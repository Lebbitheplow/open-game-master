// Who the record has somewhere else while a turn is told (presence-logic.ts
// has the why). The database half; no model call is made here.
import type { Campaign } from "@/lib/db/campaigns";
import { getClock } from "@/lib/db/clock";
import { instantAt } from "@/lib/db/clock-moves";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getCurrentLocation, listLocations } from "@/lib/db/locations";
import { getLatestDmMessage, listRecentMessages } from "@/lib/db/messages";
import { listNpcs, setNpcPlace } from "@/lib/db/npcs";
import { getParty } from "@/lib/db/party";
import { MINUTES_PER_DAY } from "@/lib/dm/calendar";
import { elsewhereBySheet, isUnnamedPlace } from "@/lib/dm/party-split";
import { groupsComingTo } from "@/lib/dm/party-rejoin-logic";
import { registeringNames } from "@/lib/dm/claims";
import { withoutSentences, type NarrationClaim } from "@/lib/dm/claims-logic";
import { movedParty, type GuardMessage } from "@/lib/dm/engine-boundary";
import { misplaced, type Absent } from "@/lib/dm/presence-logic";
import { enoughLeft, withoutOrphans } from "@/lib/dm/quote-logic";
import { minutesFromHere } from "@/lib/dm/ways";
import { alreadyThere } from "@/lib/dm/whereabouts";
import { containsPhrase, textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// Nearer than this, somebody may well have walked over.
const FAR_MINUTES = 120;

export function absentNow(campaign: Campaign, sheets: readonly CharacterSheet[]): Absent[] {
  const here = getCurrentLocation(campaign.id);
  if (!here) {
    return [];
  }
  // In a fight only the party's own: they join it by their initiative roll,
  // which takes them off the record's other place (fight-away.ts), and who of
  // the story runs in is the board's to say.
  return [...partyElsewhere(campaign, sheets, here.name), ...(getActiveEncounter(campaign.id) ? [] : peopleElsewhere(campaign, here))];
}

// The heroes and companions of a party split up, but for those whose own
// words have just put them here: the storyteller is bringing them in.
function partyElsewhere(campaign: Campaign, sheets: readonly CharacterSheet[], here: string): Absent[] {
  const elsewhere = elsewhereBySheet(campaign.id, sheets);
  if (!elsewhere.size) {
    return [];
  }
  const english = (campaign.gameSettings.tableLanguage ?? "english") === "english";
  const coming = new Set(groupsComingTo(getParty(campaign.id).away, listRecentMessages(campaign.id, 60), here, english));
  return sheets
    .filter((sheet) => elsewhere.has(sheet.id) && !sheet.summon && !sheet.deathSaves?.dead && !coming.has(sheet.id))
    .map((sheet) => {
      const place = elsewhere.get(sheet.id) ?? "";
      return { id: sheet.id, name: sheet.name, aliases: [], place: isUnnamedPlace(place) ? "" : place, kind: "party" as const, minutes: null };
    });
}

// The people of the story the party left behind a real journey ago. Only
// those: where a way is unknown, or a few days have passed, they may be
// anywhere the storyteller says, and a record of free text ("her tower") says
// where somebody is usually found rather than where they are today.
function peopleElsewhere(campaign: Campaign, here: { id: string }): Absent[] {
  const ways = minutesFromHere(campaign.id, here.id);
  if (!ways.size) {
    return [];
  }
  const places = listLocations(campaign.id);
  const now = getClock(campaign.id).instant;
  return listNpcs(campaign.id).flatMap((npc) => {
    if (npc.archived || npc.companionSheetId || npc.state.withParty || npc.state.custody === "captive" || npc.state.condition === "dead" || !npc.location || alreadyThere(npc.location, here, places)) {
      return [];
    }
    const minutes = Math.min(...places.filter((place) => containsPhrase(npc.location, place.name)).map((place) => ways.get(place.id) ?? Infinity));
    const since = now - (instantAt(campaign.id, npc.updatedAt) ?? now);
    return Number.isFinite(minutes) && minutes >= FAR_MINUTES && since < minutes * 2 + MINUTES_PER_DAY
      ? [{ id: npc.id, name: npc.name, aliases: npc.aliases, place: npc.location, kind: "person" as const, minutes }]
      : [];
  });
}

// What a turn knows of it: who was elsewhere as it began, whom its
// storyteller was told is elsewhere, and whose lines in it were heard from
// there. In memory: a restart tells the turn anew.
const turns = new Map<string, { absent: Absent[]; told: Set<string>; afar: Set<string>; arrival?: true }>();
const TURNS_KEPT = 32;

// Only with the table's outcome check on, which this is a part of.
export function openPresence(campaign: Campaign, turnId: string, sheets: readonly CharacterSheet[]) {
  if (turns.has(turnId)) {
    return;
  }
  turns.set(turnId, { absent: campaign.gameSettings.narrationGuard ? absentNow(campaign, sheets) : [], told: new Set(), afar: new Set() });
  if (turns.size > TURNS_KEPT) {
    turns.delete(turns.keys().next().value as string);
  }
}

// Who was elsewhere when the turn began and is so still. One the turn itself
// parted from the scene or moved away from was in it a moment ago, and the
// passage may well say goodbye to them. `sending`: the calls of the reply
// being read, which have not run: a move may bring anyone, and a set_npc says
// where its person is.
export function absentThrough(campaign: Campaign, turnId: string, sheets: readonly CharacterSheet[], sending: ReadonlyArray<{ name: string; rawArguments: string }> = []): Absent[] {
  const placed = new Set(registeringNames(sending).map(textKey));
  const began = (turns.get(turnId)?.absent ?? []).filter((one) => !placed.has(textKey(one.name)));
  if (!began.length || sending.some((call) => call.name === "move_party")) {
    return [];
  }
  const now = new Map(absentNow(campaign, sheets).map((one) => [one.id, one]));
  return began.flatMap((one) => now.get(one.id) ?? []);
}

// The one correction of the turn said where these are.
export function toldElsewhere(turnId: string, ids: readonly string[]) {
  ids.forEach((id) => turns.get(turnId)?.told.add(id));
}

export function toldTwice(turnId: string, id: string): boolean {
  return turns.get(turnId)?.told.has(id) ?? false;
}

// Whether an arrival nothing made is this turn's first: an agent program is
// told of it once (agent-turn.ts), as the storyteller is.
export function firstStrayArrival(turnId: string): boolean {
  const turn = turns.get(turnId);
  if (!turn || turn.arrival) {
    return false;
  }
  turn.arrival = true;
  return true;
}

// The narration that stands, settled against the record. Returns the words
// that have one of the party where they are not, which are cut: only a move
// brings them, and the record would have them in both places from here on.
// A person of the story is the storyteller's: told arriving, or kept here by
// a storyteller who was told where they were, they have come. Otherwise the
// record stands, and a line they were given (a letter, a sending, a memory)
// moves them nowhere (whereabouts.ts).
export function settlePresence(campaign: Campaign, turnId: string, claims: readonly NarrationClaim[], named: readonly Absent[]): string[] {
  const turn = turns.get(turnId);
  const here = getCurrentLocation(campaign.id)?.name;
  if (!turn || !here || !named.length) {
    return [];
  }
  const wrong = misplaced(claims, named);
  for (const one of named.filter((entry) => entry.kind === "person")) {
    const came = claims.some((claim) => claim.kind === "present" && claim.id === one.id && claim.as === "comes");
    if (came || (turn.told.has(one.id) && wrong.some((entry) => entry.who.id === one.id))) {
      setNpcPlace(one.id, { location: here });
    } else {
      turn.afar.add(one.id);
    }
  }
  return wrong.filter((entry) => entry.who.kind === "party").flatMap((entry) => entry.quotes);
}

export function heardFromAfar(turnId: string): ReadonlySet<string> {
  return turns.get(turnId)?.afar ?? new Set();
}

// Whom a reroll's take or a continuation of a narration may not have in the
// scene. Either is told with no tools, so nothing in it brings anyone. Only
// of the newest narration: where the scene was for an older one is not on
// record any more.
export function absentFromTake(campaign: Campaign, message: { id: string }, turn: { id: string; conversation: readonly GuardMessage[] }, sheets: readonly CharacterSheet[]): Absent[] {
  if (!campaign.gameSettings.narrationGuard || getLatestDmMessage(campaign.id)?.id !== message.id) {
    return [];
  }
  // Who parted in the turn itself may well be told saying goodbye.
  return movedParty(turn.conversation) ? absentThrough(campaign, turn.id, sheets) : absentNow(campaign, sheets);
}

// A telling less the sentences that have somebody where they are not, as far
// as enough of it is left to read.
export function withoutMisplaced(text: string, quotes: readonly string[]): string {
  const cut = quotes.length ? withoutOrphans(text, withoutSentences(text, quotes)).trim() : text;
  return enoughLeft(text, cut) ? cut : text;
}
