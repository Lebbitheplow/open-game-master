import type { Campaign } from "@/lib/db/campaigns";
import { askReader } from "@/lib/dm/reader-call";
import { stripReasoningArtifacts } from "@/lib/story-prompt";
import { getClock } from "@/lib/db/clock";
import { getDmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getCurrentLocation, getLocation, listLocations, unlinkLocation } from "@/lib/db/locations";
import { deleteWorldEntity } from "@/lib/db/world-forge";
import { refOf } from "@/lib/worldforge/model";
import { listNpcs } from "@/lib/db/npcs";
import { listShops } from "@/lib/db/shops";
import { insertCampaignMessage, listRecentMessages, type CampaignMessage } from "@/lib/db/messages";
import { getParty, updateParty } from "@/lib/db/party";
import { listSheets } from "@/lib/db/sheets";
import { departureNote, departureOpenings } from "@/lib/dm/departure";
import { currentTurnId } from "@/lib/dm/job-control";
import { marchersThisTurn } from "@/lib/dm/march-place";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { fightingParty } from "@/lib/dm/party-budget";
import { partingAsk, type PartingAsk } from "@/lib/dm/parting-ask-logic";
import { comingTo, groupsComingTo } from "@/lib/dm/party-rejoin-logic";
import { oneSceneMove, type OneScene } from "@/lib/dm/same-site";
import {
  awayIdsOf,
  cutDue,
  cutOwed,
  EVERYONE,
  inScene,
  moveGroups,
  moveNote,
  nameList,
  parseParting,
  partingBlock,
  partingReading,
  regroup,
  restCredit,
  sceneLines,
  sceneRefusal,
  settleAway,
  splitStateBlock,
  tableLine,
  unanswered,
  type MoveOutcome,
  type PartyGroup,
} from "@/lib/dm/party-split-logic";
import type { PartyState } from "@/lib/dm/party-logic";
import { publishPersisted, publishWithSeq } from "@/lib/events";
import { containsPhrase, textKey } from "@/lib/language/text-logic";
import { saidAloud } from "@/lib/dm/ooc-question";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// The party split up, kept on the party record (issue 951; the rules are in
// party-split-logic.ts). Until it was kept, a split was one sentence in
// move_party's result (issue 563): the next turn knew nothing of it, and the
// GM answered a table in two places with one passage for both.
//
// The scene's place is the campaign's current location, as it always was.
// What is added is who is not there: `party.away`, written by move_party and
// read by everything that used to mean "the whole party" when it meant
// "everyone here".

const samePlaceName = (one: string, other: string) => Boolean(one) && textKey(one) === textKey(other);

// A place for those left behind before the party ever had one on record: a
// person's "Who goes" on a table's first move. Needed because the scene cuts
// back to them by the place's name.
const UNNAMED_PLACE = "The Starting Point";

// The stand-in is no place of the story: nothing is written up there
// (turn.ts handleLocationCall).
export function isUnnamedPlace(name: string): boolean {
  return textKey(name) === textKey(UNNAMED_PLACE);
}

// The party in play, as a split counts it: its fielded, living characters
// and the companions with them (party-budget.ts). A summoned creature goes
// with whoever called it.
export function members(campaign: Campaign, sheets?: CharacterSheet[]): CharacterSheet[] {
  return fightingParty(campaign, sheets).filter((sheet) => !sheet.summon);
}

function publishParty(campaignId: string, party: PartyState) {
  publishPersisted(campaignId, "party_updated", { party });
}

// The groups away as they stand now: someone who died, was benched or left
// the table holds no place in one, and a split nobody is left in is over.
// Saved when that changed anything.
export function settledAway(campaign: Campaign, sheets?: CharacterSheet[]): PartyGroup[] {
  const party = getParty(campaign.id);
  if (!party.away.length) {
    return party.away;
  }
  const away = settleAway(party.away, members(campaign, sheets).map((sheet) => sheet.id));
  if (JSON.stringify(away) !== JSON.stringify(party.away)) {
    publishParty(campaign.id, updateParty(campaign.id, (current) => ({ ...current, away })));
  }
  return away;
}

// The sheets in the scene: all of them while the party is together.
export function sceneSheets(campaignId: string, sheets: CharacterSheet[]): CharacterSheet[] {
  return inScene(getParty(campaignId).away, sheets);
}

// The party's own in the scene (members).
export function inTheScene(campaign: Campaign): CharacterSheet[] {
  return inScene(getParty(campaign.id).away, members(campaign));
}

// Who is elsewhere, by id, with the place: for GAME STATE's party lines and
// for what a call may reach.
export function elsewhereBySheet(campaignId: string, sheets: readonly CharacterSheet[]): Map<string, string> {
  const away = getParty(campaignId).away;
  const gone = awayIdsOf(away, sheets);
  return new Map(
    sheets.flatMap((sheet) => {
      if (!gone.has(sheet.id)) {
        return [];
      }
      const group = away.find((entry) => entry.ids.includes(sheet.id) || entry.ids.includes(sheet.summon?.casterId ?? ""));
      return [[sheet.id, group?.place ?? ""] as const];
    }),
  );
}

// The newest line of the transcript the scene has answered, for those a move
// leaves behind (party-split-logic.ts MoveInput): the GM's last reply, and,
// for the AI's own cut mid-turn, every line its prompt read, which are the
// ones made before the turn's row was.
function heardSeqs(campaignId: string, byPerson: boolean): { heard: number; heardHere: number } {
  const recent = listRecentMessages(campaignId, 60);
  const heard = [...recent].reverse().find((message) => message.authorType === "dm")?.seq ?? 0;
  const turnId = byPerson ? null : currentTurnId();
  const turn = turnId ? getDmTurn(turnId) : null;
  return { heard, heardHere: turn ? (recent.filter((message) => message.createdAt <= turn.createdAt).at(-1)?.seq ?? heard) : heard };
}

// `undo`: the move names everyone and the place the scene already stands at,
// so nobody walks anywhere: the split is taken back, as a mistake.
export type PartyMove = { outcome: MoveOutcome; to: string; from: string; byPerson: boolean; undo?: boolean };

// Where the scene's own walked here from, while that walk is still the
// latest thing told: at most one reply has followed it.
function cameFrom(campaignId: string): string {
  const came = getParty(campaignId).came;
  if (!came) {
    return "";
  }
  const since = listRecentMessages(campaignId, 60).filter((message) => message.authorType === "dm" && message.seq > came.at).length;
  return since <= 1 ? came.from : "";
}

// The scene's own walked from one place to another: kept, so the move that
// follows may say who made the walk (moveGroups `back`).
export function noteWalk(campaignId: string, from: string) {
  const at = listRecentMessages(campaignId, 1).at(-1)?.seq ?? 0;
  updateParty(campaignId, (current) => ({ ...current, came: { from, at } }));
}

type PartingReader = (messages: { role: "system" | "user"; content: string }[]) => Promise<string | null>;

// Every name on record of a place the story has, but for the one at hand.
function namesElsewhere(campaignId: string, here: string): { name: string; place: string }[] {
  return listLocations(campaignId)
    .filter((location) => !samePlaceName(location.name, here) && !isUnnamedPlace(location.name))
    .flatMap((location) => [location.name, ...location.aliases].map((name) => ({ name, place: location.name })))
    .filter((entry) => textKey(entry.name) !== "");
}

const placesElsewhere = (campaignId: string) => namesElsewhere(campaignId, getCurrentLocation(campaignId)?.name ?? "").map((entry) => entry.name);

// The place on record that the players' word for where they go names, by the
// name the record has it under, or "". The server only ever moves the scene
// by itself to a place the story already has: a table's reader once answered
// "through the door" for a hero who stood in front of one, and the move the
// server made for it put a place of that name on the map, in every later
// prompt and in the export (arc run 2026-12-26). A place of the players' own
// naming that is new is the storyteller's to name, in its own move_party.
// The longest name wins, so "the old mill yard" is not "The Old Mill".
function placeOnRecord(campaignId: string, to: string, here: string): string {
  if (!to) {
    return "";
  }
  const names = namesElsewhere(campaignId, here)
    .filter((entry) => containsPhrase(to, entry.name))
    .sort((a, b) => textKey(b.name).length - textKey(a.name).length);
  return names[0]?.place ?? "";
}

// The players' words read once as the turn opens: do they part the party
// (party-split-logic.ts partingReading)? What is found is kept on the party
// record for this turn. Asked only where it can matter and is cheap: the
// table's outcome check on, the built-in storyteller (a connected agent
// program names who goes itself, and a read through it would start a
// program), no fight, two or more of the party in the scene, and a move in
// the lines this turn answers that is not only speech. At an English table it
// waits until its answer can matter (parting-ask-logic.ts). A read that fails
// finds nothing, so it never stops play.
const askPartingReader =
  (campaign: Campaign): PartingReader =>
  async (messages) => {
    const reply = await askReader(campaign.settings, messages, { task: "party_split" });
    return reply === null ? null : stripReasoningArtifacts(reply);
  };

// The posts of the running turn whose reading waits, and for what. A restart
// gives the turn up, and its reading with it.
const unread = new Map<string, { lines: readonly CampaignMessage[]; ask: PartingAsk }>();

export async function readParting(campaign: Campaign, history: readonly CampaignMessage[], read: PartingReader = askPartingReader(campaign)): Promise<void> {
  clearParting(campaign.id);
  const lines = unanswered(history);
  if (
    !campaign.gameSettings.narrationGuard ||
    campaign.settings.textProvider === "harness" ||
    !lines.some((line) => !saidAloud(line.content)) ||
    getActiveEncounter(campaign.id)
  ) {
    return;
  }
  const present = inScene(getParty(campaign.id).away, members(campaign));
  if (present.length < 2) {
    return;
  }
  if (isEnglish(campaign)) {
    const ask = partingAsk(lines.map((line) => ({ id: line.characterId, text: line.content })), present, placesElsewhere(campaign.id));
    if (ask !== "first") {
      if (ask !== "never") {
        unread.set(campaign.id, { lines, ask });
      }
      return;
    }
  }
  await readLines(campaign, lines, read);
}

async function readLines(campaign: Campaign, lines: readonly CampaignMessage[], read: PartingReader) {
  const sheets = listSheets(campaign.id);
  const present = inScene(getParty(campaign.id).away, members(campaign, sheets));
  if (present.length < 2 || getActiveEncounter(campaign.id)) {
    return;
  }
  const place = getCurrentLocation(campaign.id)?.name ?? "";
  const posts = lines.map((line) => ({ id: line.characterId, text: line.content }));
  const words = lines.map((line) => `[${sheets.find((sheet) => sheet.id === line.characterId)?.name ?? "Unknown"}] ${line.content.slice(0, 600)}`);
  const reply = await read(partingReading({ party: present.map((sheet) => sheet.name), place, words }));
  const found = reply === null ? null : parseParting(reply, present, posts, place, { english: isEnglish(campaign) });
  if (found) {
    updateParty(campaign.id, (current) => ({ ...current, parting: { ids: found.ids, to: placeOnRecord(campaign.id, found.to, place), at: lines.at(-1)?.seq ?? 0 } }));
  }
}

// The reading that waited, before a move of the storyteller's that names
// nobody: it takes only those the players' words send (whoGoes).
export async function readPartingForMove(campaign: Campaign, moves: readonly Record<string, unknown>[], read: PartingReader = askPartingReader(campaign)): Promise<void> {
  const waiting = unread.get(campaign.id);
  const here = getCurrentLocation(campaign.id)?.name ?? "";
  const everyone = moves.some((args) => !(Array.isArray(args.characterIds) && args.characterIds.length) && typeof args.name === "string" && !samePlaceName(args.name, here));
  if (waiting && everyone) {
    unread.delete(campaign.id);
    await readLines(campaign, waiting.lines, read);
  }
}

// And once the passage is written with no move: the players may have named a
// place on record, where the server takes those who go (partingOwed).
export async function readPartingAtEnd(campaign: Campaign, read: PartingReader = askPartingReader(campaign)): Promise<void> {
  const waiting = unread.get(campaign.id);
  if (waiting?.ask === "end") {
    unread.delete(campaign.id);
    await readLines(campaign, waiting.lines, read);
  }
}

// What the read found for the turn that is running, while it still holds:
// those it names are in the scene with someone to go, and nothing has moved
// them since.
function partingNow(campaign: Campaign, sheets?: CharacterSheet[]): { stays: CharacterSheet[]; goes: CharacterSheet[]; to: string } | null {
  const party = getParty(campaign.id);
  if (!party.parting) {
    return null;
  }
  const present = inScene(party.away, members(campaign, sheets));
  const stays = present.filter((sheet) => party.parting?.ids.includes(sheet.id));
  const goes = present.filter((sheet) => !party.parting?.ids.includes(sheet.id));
  return stays.length && goes.length && stays.length === party.parting.ids.length ? { stays, goes, to: party.parting.to } : null;
}

// The read is spent: applied by a move, or the turn it was read for is over.
export function clearParting(campaignId: string) {
  unread.delete(campaignId);
  if (getParty(campaignId).parting) {
    updateParty(campaignId, (current) => ({ ...current, parting: null }));
  }
}

// The turn ended with the parting its players asked for still unrecorded,
// and their words named a place on record as where the others went
// (placeOnRecord): the move the server makes for it, or null. With no such
// place there is nowhere to put the scene, so the party stays as the record
// has it, and a narration that told an arrival is sent back to move_party
// (turn.ts, the arrival check).
export function partingOwed(campaign: Campaign): { name: string; characterIds: string[] } | null {
  const now = partingNow(campaign);
  if (!now?.to || getActiveEncounter(campaign.id)) {
    return null;
  }
  const characterIds = now.goes.map((sheet) => sheet.id);
  // An errand in the same town, or a doorway, was one scene (same-site.ts):
  // the server parts nobody over it either.
  const present = [...now.stays, ...now.goes].map((sheet) => sheet.id);
  return oneSceneMove(campaign, { to: now.to, partOf: "", distance: null, goers: characterIds, present }) ? null : { name: now.to, characterIds };
}

const isEnglish = (campaign: Campaign) => (campaign.gameSettings.tableLanguage ?? "english") === "english";

// Those a move of this very turn left behind, by the AI's own naming of who
// went. A storyteller that answers both halves of a round in one passage sends
// "move_party Second Chance" for the ferryman and then "move_party The Salted
// Keel" with no names, meaning the others: read as a move of the scene's own,
// it took the ferryman along to the tavern and left the three who sat there on
// record at the quay (full epic run 2027-01-01). In memory: a restart in the
// middle of a turn ends the turn.
const leftThisTurn = new Map<string, { turnId: string; ids: string[] }>();

function othersOfThisTurn(campaign: Campaign, to: string): string[] {
  const left = leftThisTurn.get(campaign.id);
  if (!left || left.turnId !== currentTurnId()) {
    return [];
  }
  const away = getParty(campaign.id).away;
  const still = left.ids.filter((id) => away.some((group) => group.ids.includes(id)));
  // Only where their own posts put them: a second room the one who went walks
  // on into is named the same way.
  return still.length && groupsComingTo(away, listRecentMessages(campaign.id, 60), to, isEnglish(campaign)).some((id) => still.includes(id)) ? still : [];
}

// Who a move_party names, as ids: none for a move of everyone in the scene.
function whoGoes(campaign: Campaign, party: readonly CharacterSheet[], refs: unknown, to: string, from: string, byPerson: boolean): { named: string[]; all: boolean } {
  const wanted = Array.isArray(refs) ? refs.filter((ref): ref is string => typeof ref === "string").map((ref) => ref.trim()) : [];
  // "everyone" is the whole party in play, wherever each of them is: the one
  // call that puts a split party together (party-split-logic.ts EVERYONE).
  const all = wanted.some((ref) => textKey(ref) === EVERYONE);
  const said = party.filter((sheet) => all || wanted.some((ref) => ref === sheet.id || textKey(ref) === textKey(sheet.name))).map((sheet) => sheet.id);
  // The AI's move of "everyone", in a turn whose players parted the party
  // (readParting): a move of those who go.
  const unsaid = !byPerson && !said.length && !samePlaceName(to, from);
  // And so is one that follows a travel of some of them (march-place.ts).
  const marched = unsaid ? marchersThisTurn(campaign.id) : [];
  if (marched.length && marched.every((id) => inTheScene(campaign).some((sheet) => sheet.id === id))) {
    return { named: marched, all };
  }
  const parting = unsaid ? partingNow(campaign) : null;
  return { named: parting ? parting.goes.map((sheet) => sheet.id) : unsaid ? othersOfThisTurn(campaign, to) : said, all };
}

// A move of some of those in the scene to a place that is part of where they
// are: nobody parts (same-site.ts). Null for any other move.
export function errandMove(campaign: Campaign, refs: unknown, to: { name: string; partOf: string; distance: string | null; scene?: string }, from: string): OneScene | null {
  const party = members(campaign);
  const { named } = whoGoes(campaign, party, refs, to.name, from, false);
  const present = inScene(getParty(campaign.id).away, party).map((sheet) => sheet.id);
  return named.length ? oneSceneMove(campaign, { to: to.name, partOf: to.partOf, distance: to.distance, scene: to.scene, goers: named, present }) : null;
}

// One move_party read against who is where, before the place changes. Null
// when the whole party is together and stays so: nothing to keep.
// `heard`: the newest line answered for those left behind, where it is not the
// newest the GM wrote (on-the-road.ts).
export function planPartyMove(campaign: Campaign, refs: unknown, to: string, from: string, byPerson: boolean, heard?: number): PartyMove | null {
  const party = members(campaign);
  const away = getParty(campaign.id).away;
  const { named, all } = whoGoes(campaign, party, refs, to, from, byPerson);
  if (!away.length && !named.length) {
    return null;
  }
  const stayAt = from || UNNAMED_PLACE;
  const outcome = moveGroups({
    away,
    members: party.map((sheet) => sheet.id),
    from: stayAt,
    to,
    named,
    ...heardSeqs(campaign.id, byPerson),
    ...(heard === undefined ? {} : { heard, heardHere: heard }),
    now: getClock(campaign.id).instant,
    back: cameFrom(campaign.id),
    // Whoever is elsewhere and has written that they go to this very place
    // arrives with the scene (party-rejoin-logic.ts).
    coming: away.length ? comingTo(away, listRecentMessages(campaign.id, 60), to) : [],
  });
  return outcome.wasSplit || outcome.split ? { outcome, to, from: outcome.stayedAt, byPerson, undo: all && samePlaceName(to, from) } : null;
}

// The record put right rather than a walk (place-correction.ts): the scene
// is at `to` with those named, and whoever the record already has waiting
// there. Unlike a move, nobody's own words bring them along: whoever steers
// the story has said who is there. Null while the party is together.
export function planCorrection(campaign: Campaign, who: readonly string[], to: string, from: string): PartyMove | null {
  const outcome = moveGroups({
    away: getParty(campaign.id).away,
    members: members(campaign).map((sheet) => sheet.id),
    from: from || UNNAMED_PLACE,
    to,
    named: who,
    ...heardSeqs(campaign.id, true),
    now: getClock(campaign.id).instant,
  });
  return outcome.wasSplit || outcome.split ? { outcome, to, from: outcome.stayedAt, byPerson: true } : null;
}

// Some of the party put where they really are, with the scene left where it
// is. Returns the places that leaves nobody of the party at.
export function correctAway(campaign: Campaign, who: readonly string[], to: string): string[] {
  const { away: before, cut } = getParty(campaign.id);
  const { away, emptied } = regroup({
    away: before,
    members: members(campaign).map((sheet) => sheet.id),
    who,
    to,
    heard: heardSeqs(campaign.id, true).heard,
    now: getClock(campaign.id).instant,
    owed: cutOwed(listRecentMessages(campaign.id, 60), cut),
  });
  const gone = awayIdsOf(away);
  updateParty(campaign.id, (current) => ({
    ...current,
    parting: null,
    away,
    // Whoever has left the scene again is owed nothing in it.
    cut: current.cut && { ...current.cut, from: Object.fromEntries(Object.entries(current.cut.from).filter(([id]) => !gone.has(id))) },
  }));
  return emptied;
}

// A place a mistaken split or correction made, taken off the map: nothing of the story
// stands on it (no part of it is a place, nobody is recorded there, no shop
// is kept there) and the party is not at it. A run's false "Through the
// door" stayed on the map, in every later prompt and in the export.
export function unmakePlaces(campaign: Campaign, ids: readonly string[]): string[] {
  const gone: string[] = [];
  for (const id of ids) {
    const place = getLocation(id);
    if (!place || place.campaignId !== campaign.id || place.isCurrent) {
      continue;
    }
    const key = textKey(place.name);
    const held =
      listLocations(campaign.id).some((other) => other.id !== id && textKey(other.parentName ?? "") === key) ||
      listNpcs(campaign.id).some((npc) => textKey(npc.location) === key) ||
      listShops(campaign.id).some((shop) => shop.locationId === id);
    // Deleted the way the World tab deletes a place, so nothing the table's
    // world document keeps about it is left pointing at nothing.
    if (!held && unlinkLocation(campaign.id, id) && deleteWorldEntity(campaign.id, refOf("location", id))) {
      publishPersisted(campaign.id, "location_removed", { locationId: id });
      gone.push(place.name);
    }
  }
  return gone;
}

// Who travels with the party on this move (src/lib/db/locations.ts): everyone
// who does when it moves whole, and otherwise only those at a place the move
// leaves nobody of the party at. A scout going ahead takes nobody; a cut to
// the others takes nobody either, since nobody walked.
export function followersOf(move: PartyMove | null): true | string[] {
  return move ? move.outcome.emptied : true;
}

// The moves of those the scene has just taken in, made while it was elsewhere.
function waitingLines(campaignId: string, arrived: Record<string, number>, roster: readonly CharacterSheet[]): string[] {
  return listRecentMessages(campaignId, 60)
    .filter((message) => {
      const since = message.characterId ? arrived[message.characterId] : undefined;
      return since !== undefined && message.authorType === "player" && !message.content.startsWith("(ooc)") && message.seq > since;
    })
    .slice(-6)
    .map((message) => `[${roster.find((sheet) => sheet.id === message.characterId)?.name ?? "Unknown"}] ${message.content.slice(0, 300)}`);
}

// The move, kept: who is away now, the table's line about it, and what the
// storyteller is told. After the place has changed, so the line reads below
// anything the move itself said.
export function settlePartyMove(campaign: Campaign, move: PartyMove, madeId: string | null = null): string {
  const { outcome, to, from } = move;
  const roster = listSheets(campaign.id);
  const gone = new Set(outcome.away.flatMap((group) => group.ids));
  const here = members(campaign, roster).map((sheet) => sheet.id).filter((id) => !gone.has(id));
  const came = Object.keys(outcome.arrived).length > 0;
  const line = tableLine(outcome, to, from, here, roster);
  let at = 0;
  if (line) {
    at = tableNoteSeq(campaign.id);
    const message = insertCampaignMessage({ campaignId: campaign.id, seq: at, authorType: "system", glyph: "system-party", content: line });
    publishWithSeq(campaign.id, at, "message_added", { message });
  }
  // The AI's own cut, mid-turn, is handed the moves that waited there in the
  // call's result, so the reply it is writing answers them: nothing is left
  // for the next one. A cut made between turns leaves them to the turn that
  // follows it (party-split-logic.ts sceneLines).
  const handed = !move.byPerson && Boolean(currentTurnId());
  const waiting = came && handed ? waitingLines(campaign.id, outcome.arrived, roster) : [];
  const turnId = move.byPerson ? null : currentTurnId();
  if (turnId && outcome.stayed.length) {
    leftThisTurn.set(campaign.id, { turnId, ids: outcome.stayed });
  } else {
    leftThisTurn.delete(campaign.id);
  }
  const clock = getClock(campaign.id).instant;
  const { made: madeBefore, cut: cutBefore } = getParty(campaign.id);
  const owed = Object.fromEntries(Object.entries(cutOwed(listRecentMessages(campaign.id, 60), cutBefore)).filter(([id]) => !gone.has(id)));
  const party = updateParty(campaign.id, (current) => ({
    ...current,
    // Whatever the players' words asked of this turn is recorded now.
    parting: null,
    away: outcome.away,
    cut: came && at ? { at, from: handed ? {} : { ...owed, ...outcome.arrived }, behind: outcome.behind, clock } : current.cut,
    // A place this move made while the party is apart is one only some of
    // them went to; once they are together it is a place like any other.
    made: outcome.split ? [...new Set([...current.made, ...(madeId ? [madeId] : [])])] : [],
  }));
  publishParty(campaign.id, party);
  // The split taken back as a mistake: the places it made were never the
  // story's.
  const unmade = move.undo && !outcome.split ? unmakePlaces(campaign, madeBefore) : [];
  // Some of the party went and the rest stayed (issue 563): a moment a
  // companion holding a plan to slip away takes. Not a cut: nobody parted.
  const slipped = outcome.stayed.length && !came ? departureOpenings(campaign, "split").map(departureNote).filter(Boolean) : [];
  const offMap = unmade.length ? `${nameList(unmade)} ${unmade.length === 1 ? "was" : "were"} only ever a place of that split, and ${unmade.length === 1 ? "is" : "are"} off the map.` : "";
  return [moveNote(outcome, to, here, roster, waiting), offMap, ...slipped].filter(Boolean).join(" ");
}

// Someone away has come to the scene with no move_party saying so: their
// initiative roll brought them into a fight (fight-away.ts).
export function joinScene(campaign: Campaign, ids: readonly string[]) {
  const party = getParty(campaign.id);
  if (!party.away.some((group) => group.ids.some((id) => ids.includes(id)))) {
    return;
  }
  const away = party.away.map((group) => ({ ...group, ids: group.ids.filter((id) => !ids.includes(id)) })).filter((group) => group.ids.length);
  publishParty(campaign.id, updateParty(campaign.id, (current) => ({ ...current, away })));
}

// The transcript as the turn at this scene reads it.
export function sceneHistory(campaign: Campaign, history: CampaignMessage[]): CampaignMessage[] {
  const party = getParty(campaign.id);
  return party.away.length || party.cut ? sceneLines(history, party.away, party.cut).lines : history;
}

// The group the scene cuts to before the next reply, or null.
export function sceneCutDue(campaign: Campaign, history: readonly CampaignMessage[]): PartyGroup | null {
  if (!getParty(campaign.id).away.length) {
    return null;
  }
  const sheets = listSheets(campaign.id);
  const away = settledAway(campaign, sheets);
  const gone = new Set(away.flatMap((group) => group.ids));
  return cutDue(history, away, getParty(campaign.id).cut, {
    fight: Boolean(getActiveEncounter(campaign.id)),
    present: members(campaign, sheets).filter((sheet) => !gone.has(sheet.id)).length,
  });
}

// GAME STATE's lines about the split, each "" while the party is together
// and stays so this turn: who is away and where (`standing`), and the parting
// the players' newest words bring (`parting`), which no turn before this one
// could know.
export function splitBlocksFor(campaign: Campaign, sheets: readonly CharacterSheet[], place: string, history: readonly CampaignMessage[]): { standing: string; parting: string } {
  const party = getParty(campaign.id);
  const now = partingNow(campaign, [...sheets]);
  const parting = now ? partingBlock({ ids: now.stays.map((sheet) => sheet.id), to: now.to, at: 0 }, [...now.stays, ...now.goes]) : "";
  if (!party.away.length) {
    return { standing: "", parting };
  }
  const gone = new Set(party.away.flatMap((group) => group.ids));
  const here = members(campaign, [...sheets]).map((sheet) => sheet.id).filter((id) => !gone.has(id));
  // Said on the reply that follows the cut, not on every one after it.
  const fresh = party.cut && !history.some((message) => message.authorType === "dm" && message.seq > (party.cut?.at ?? 0));
  return { standing: splitStateBlock({ here, place, away: party.away, roster: sheets, behind: fresh ? restCredit(party.cut, getClock(campaign.id).instant) : 0 }), parting };
}

// Whoever a refused call names, and their own waiting posts put in this scene:
// they are here, and the record is put right before the call runs. Refused, a
// hero's sleight of hand and the stub another tore from a ledger were lost
// with the turn, both done in the very tavern the scene was at (full epic run
// 2027-01-01). False when the posts say nothing of the kind.
function joinedByTheirWords(campaign: Campaign, name: string, args: Record<string, unknown>, roster: readonly { id: string; name: string; place: string }[], here: string): boolean {
  const coming = groupsComingTo(getParty(campaign.id).away, listRecentMessages(campaign.id, 60), here, isEnglish(campaign));
  const left = roster.filter((sheet) => !coming.includes(sheet.id));
  if (!coming.length || left.length === roster.length || sceneRefusal(name, args, left, here)) {
    return false;
  }
  joinScene(campaign, coming);
  return true;
}

// A call that names someone who is not in the scene. A fight's own absentees
// are the fight's to refuse (fight-away-logic.ts): their initiative roll is
// how they arrive, and that call names them.
export function sceneCallRefusal(campaign: Campaign, name: string, args: Record<string, unknown>, sheetsById: ReadonlyMap<string, CharacterSheet>): string | null {
  const away = getParty(campaign.id).away;
  if (!away.length) {
    return null;
  }
  const atFight = new Set(getActiveEncounter(campaign.id)?.awayIds ?? []);
  const sheets = [...sheetsById.values()];
  const elsewhere = elsewhereBySheet(campaign.id, sheets);
  const roster = sheets.filter((sheet) => elsewhere.has(sheet.id) && !atFight.has(sheet.id)).map((sheet) => ({ id: sheet.id, name: sheet.name, place: elsewhere.get(sheet.id) ?? "" }));
  const here = getCurrentLocation(campaign.id)?.name ?? "";
  const refused = roster.length ? sceneRefusal(name, args, roster, here) : null;
  return refused && !getActiveEncounter(campaign.id) && joinedByTheirWords(campaign, name, args, roster, here) ? null : refused;
}

// The time the scene was away from those it is with now, still unspent: a
// rest that fits in it was taken then, and passes no more (rest-tools.ts).
export function meanwhileMinutes(campaignId: string): number {
  const party = getParty(campaignId);
  return party.away.length || party.cut ? restCredit(party.cut, getClock(campaignId).instant) : 0;
}

// The rest was taken in that time: it is spent, so a second one passes its
// own hours.
export function spendMeanwhile(campaignId: string, minutes: number) {
  const party = getParty(campaignId);
  if (party.cut) {
    updateParty(campaignId, (current) => ({ ...current, cut: current.cut ? { ...current.cut, behind: Math.max(0, restCredit(current.cut, getClock(campaignId).instant) - minutes), clock: getClock(campaignId).instant } : null }));
  }
}
