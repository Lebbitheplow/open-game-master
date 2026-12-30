// What one seat is sent of an event, live and on replay.
//
// The stream used to be one text for every member, so whatever had to stay
// with one seat had to be left out when the event was made, at every one of
// the dozens of places that publish a sheet or a roll. This module is the
// single place instead: src/lib/events.ts stores what the WHOLE table may
// read, and asks here what each listener gets. Which seats an event type is
// for at all is written down in src/lib/event-audience.ts; a type missing
// from that table is sent to nobody.
//
//   a sheet is stored and sent without its notes (or its player's hopes for
//   the story); the owner and the DM seats are sent the sheet whole;
//   a roll made for the DM alone ("dm") or for one player ("self") is sent
//   to the seats that may read it, with its number, and to nobody else, not
//   even redacted. That is what the snapshot already did
//   (src/lib/db/rolls.ts listRollsVisibleTo), so the two now agree;
//   a blind roll is sent to everyone without its number, as before;
//   an effect whose numbers are the DM's is stored and sent without the
//   damage figure; seats allowed real enemy numbers are sent it whole. The
//   client used to strip it on arrival, which left the number on every
//   device;
//   the DM's cover is sent to everyone without the brief handed to the AI;
//   the seats that hold the story's secrets are sent it whole;
//   an owner-only offer (a pact's approach, issue 503) is stored as its id
//   alone and sent whole to its own player and the storyteller, and to
//   nobody else, not even as an empty card;
//   the list of active effects is stored and sent without the ones the party
//   cannot tell are there; the seats that read every effect through
//   GET /dm/effects are sent them all, live;
//   a blessing or curse a god's rank laid is among those left out, and its
//   own player is sent it back; the party is stored and sent without anyone's
//   favour with a god (src/lib/dm/party-logic.ts publicParty);
//   a sheet's audit row is stored and sent with the character's notes and
//   opt-ins blanked in its delta; the owner and the DM seats are sent it
//   whole, as they are the sheet;
//   the cast is stored and sent as the people the table knows, met or heard
//   (src/lib/dm/cast-logic.ts, issue 650); the seats that read the whole
//   cast in the GM's people panel are sent it all, each marked, live;
//   a creature the GM keeps off the board is "someone unseen" in every
//   roll, sheet change, message and tracker the table is sent
//   (src/lib/hidden-names-logic.ts); the seats that see the whole map are
//   sent its name, live;
//   a place the GM keeps off the players' map until the party gets there
//   (src/lib/overworld/place-visibility.ts), or any part of one, is sent to
//   the seats that hold the story's secrets and to nobody else, whoever
//   published it: a World tab save, a move to another realm, a map painted
//   for it;
//   a line somebody says in a language of the world (issue #1609) is stored
//   and sent as it sounds (src/lib/language/spoken-logic.ts); the players
//   whose heroes followed it, and the seats that hold the story's secrets,
//   are sent its words beside the message, and in the draft in its place.
import { calledNames } from "@/lib/dm/encounter-logic";
import { campaignSeats, capsFor, getCampaignById, type Campaign } from "@/lib/db/campaigns";
import { spokenWordsOf, type CampaignMessage } from "@/lib/db/messages";
import { getRoll } from "@/lib/db/rolls";
import { getAuditEntry } from "@/lib/db/sheet-audit";
import { getSheetById, listSheetsForUser } from "@/lib/db/sheets";
import { auditEntryForViewer, mayReadNotes, publicAuditEntry, publicSheet } from "@/lib/dm/sheet-view";
import { redactRoll, rollAccessFor, type RollView } from "@/lib/dm/viewer";
import { audienceOf, type SeatRight } from "@/lib/event-audience";
import { offerVisibleTo, publicItemProposal, readProposal } from "@/lib/dm/proposal-view";
import { knownCast } from "@/lib/dm/cast-logic";
import { hiddenFactionIds } from "@/lib/db/factions";
import { publicParty, type PartyState } from "@/lib/dm/party-logic";
import { listEffects } from "@/lib/db/active-effects";
import { getBattleMapForEncounter, getTokenByRef, listHiddenRefIds } from "@/lib/db/battle-maps";
import { getActiveEncounter, listEnemies } from "@/lib/db/encounters";
import { listSheets } from "@/lib/db/sheets";
import { hideNames, namesToHide } from "@/lib/hidden-names-logic";
import { hear, heardLine, heardSpeakers, type HeardWords, type SpokenWords } from "@/lib/language/spoken-logic";
import type { SpokenLine } from "@/lib/dm/speech";
import { seatSentences } from "@/lib/roll-words";
import { projectAreaFx, projectDirectFx, type ResolvedAreaFx, type ResolvedDirectFx } from "@/lib/battlemap/area-fx-view";
import { getLocation, listLocations } from "@/lib/db/locations";
import { placeHiddenFromPlayers, placesShownToPlayers } from "@/lib/overworld/place-visibility";

type Payload = Record<string, unknown>;
type SheetLike = { id: string; userId: string; notes?: string; hopes?: string; openToAdvances?: boolean; openToPacts?: boolean };
type RollLike = RollView & { id?: string; total?: number | null };
type AuditLike = { id?: string; characterId: string; delta: Record<string, unknown> };
type EffectLike = { id?: string; visible?: boolean; targetId?: string; ownerOnly?: boolean };

function asPayload(payload: unknown): Payload | null {
  return payload && typeof payload === "object" && !Array.isArray(payload)
    ? (payload as Payload)
    : null;
}

function sheetOf(type: string, payload: unknown): SheetLike | null {
  if (type !== "sheet_updated") {
    return null;
  }
  const sheet = asPayload(payload)?.sheet as SheetLike | undefined;
  return sheet && typeof sheet.id === "string" && typeof sheet.userId === "string" ? sheet : null;
}

function rollOf(type: string, payload: unknown): RollLike | null {
  if (type !== "roll_result") {
    return null;
  }
  const roll = asPayload(payload)?.roll as RollLike | undefined;
  return roll && typeof roll === "object" && typeof roll.visibility === "string" ? roll : null;
}

// A sheet's audit row (src/lib/db/sheet-audit.ts).
function auditOf(type: string, payload: unknown): AuditLike | null {
  if (type !== "sheet_audit") {
    return null;
  }
  const entry = asPayload(asPayload(payload)?.entry) as AuditLike | null;
  return entry && typeof entry.characterId === "string" && asPayload(entry.delta) ? entry : null;
}

// The active effects (src/lib/db/active-effects.ts).
function effectsOf(type: string, payload: unknown): EffectLike[] | null {
  if (type !== "effects_updated") {
    return null;
  }
  const effects = asPayload(payload)?.effects;
  return Array.isArray(effects) ? (effects as EffectLike[]) : null;
}

// The cast (src/lib/dm/cast.ts), each member marked known or not.
function castOf(type: string, payload: unknown): Array<{ known?: boolean }> | null {
  if (type !== "cast_updated") {
    return null;
  }
  const cast = asPayload(payload)?.cast;
  return Array.isArray(cast) ? (cast as Array<{ known?: boolean }>) : null;
}

// An effect whose damage figure is the DM's (src/lib/battlemap/fx-plan.ts).
function dmNumberedFx(type: string, payload: unknown): Payload | null {
  if (type !== "fx") {
    return null;
  }
  const fx = asPayload(payload);
  return fx && fx.numbers === "dm" && typeof fx.amount === "number" ? fx : null;
}

// The DM's cover, when it carries a brief for the AI.
function coverBriefOf(type: string, payload: unknown): string | null {
  if (type !== "dm_cover_changed") {
    return null;
  }
  const cover = asPayload(asPayload(payload)?.cover);
  return cover && typeof cover.brief === "string" && cover.brief ? cover.brief : null;
}

// An owner-only offer's event (issue 503): the offer's id, or null.
function ownerOnlyOfferOf(type: string, payload: unknown): { id: string; userId?: string } | null {
  if (type !== "item_proposal_added" && type !== "item_proposal_resolved") {
    return null;
  }
  const proposal = asPayload(asPayload(payload)?.proposal);
  return proposal && proposal.ownerOnly === true && typeof proposal.id === "string"
    ? { id: proposal.id, ...(typeof proposal.userId === "string" ? { userId: proposal.userId } : {}) }
    : null;
}

// A place's event (its row, or its map arriving) for a place the players may
// not see yet. Asked of the places as they stand now, so a part of a hidden
// place is as hidden as the place, and an old event replays to a player once
// the party has got there. A place no longer on record is judged by the row
// the event carries.
function keptPlaceOf(type: string, payload: unknown): boolean {
  if (type !== "location_updated" && type !== "location_map_ready") {
    return false;
  }
  const body = asPayload(payload);
  const row = asPayload(body?.location);
  const id = typeof row?.id === "string" ? row.id : typeof body?.locationId === "string" ? body.locationId : "";
  if (!id) {
    return false;
  }
  const campaignId = typeof row?.campaignId === "string" ? row.campaignId : getLocation(id)?.campaignId;
  const places = campaignId ? listLocations(campaignId) : [];
  if (places.some((place) => place.id === id)) {
    return !placesShownToPlayers(places).some((place) => place.id === id);
  }
  return Boolean(row) && placeHiddenFromPlayers({ hidden: row!.hidden === true, visited: row!.visited === true, isCurrent: row!.isCurrent === true });
}

// True for an event no seat is sent unless it may read it.
export function isSeatOnly(type: string, payload: unknown): boolean {
  const audience = audienceOf(type);
  if (!audience || audience.kind === "dm") {
    return true;
  }
  if (keptPlaceOf(type, payload)) {
    return true;
  }
  if (ownerOnlyOfferOf(type, payload)) {
    return true;
  }
  const roll = rollOf(type, payload);
  return roll !== null && (roll.visibility === "dm" || roll.visibility === "self" || roll.visibility === "secret");
}

// The payload as the whole table may hold it, which is what the log stores
// and what the fast path sends every seat. `campaignId`: whose factions the
// party has not heard of are kept out of its record.
export function tablePayload(type: string, payload: unknown, campaignId?: string): unknown {
  // Named casts carry private sight records. There is no table-wide safe
  // original: project live for each authenticated seat, never on replay.
  const effect = type === "fx" ? asPayload(payload) : null;
  if (effect?.kind === "template" || effect?.spell || effect?.seen) return null;
  const offer = ownerOnlyOfferOf(type, payload);
  if (offer) {
    return { proposal: { id: offer.id, ownerOnly: true } };
  }
  const sheet = sheetOf(type, payload);
  if (sheet) {
    return { ...(payload as Payload), sheet: publicSheet(sheet) };
  }
  const entry = auditOf(type, payload);
  if (entry) {
    const blanked = publicAuditEntry(entry);
    return blanked === entry ? payload : { ...(payload as Payload), entry: blanked };
  }
  const effects = effectsOf(type, payload);
  if (effects) {
    // Nor one on an enemy the DM keeps off the board, which its target id
    // alone would give away (active-effects.ts effectsUpdate names them).
    const rest = { ...(payload as Payload) };
    const hidden = new Set(Array.isArray(rest.hiddenTargets) ? (rest.hiddenTargets as unknown[]).map(String) : []);
    delete rest.hiddenTargets;
    return { ...rest, effects: effects.filter((effect) => effect.visible === true && !hidden.has(String(effect.targetId ?? ""))) };
  }
  if (type === "party_updated") {
    const party = asPayload(asPayload(payload)?.party);
    return party ? { ...(payload as Payload), party: publicParty(party as unknown as PartyState, campaignId ? hiddenFactionIds(campaignId) : new Set()) } : payload;
  }
  const cast = castOf(type, payload);
  if (cast) {
    return { ...(payload as Payload), cast: knownCast(cast) };
  }
  const roll = rollOf(type, payload);
  // A caller that forgot to redact does not get to publish the number.
  if (roll && roll.visibility !== "public" && typeof roll.total === "number") {
    return {
      ...(payload as Payload),
      roll: redactRoll(roll as Parameters<typeof redactRoll>[0]),
    };
  }
  if (draftWords(type, payload)) {
    const rest = { ...(payload as Payload) };
    delete rest.spoken;
    delete rest.said;
    return rest;
  }
  const fx = dmNumberedFx(type, payload);
  if (fx) {
    const rest = { ...fx };
    delete rest.amount;
    return rest;
  }
  if (coverBriefOf(type, payload)) {
    const cover = asPayload((payload as Payload).cover)!;
    return { ...(payload as Payload), cover: { ...cover, brief: "" } };
  }
  return payload;
}

// The events whose words or entries can name a creature in a fight. The
// narration's own words are the model's, told "someone unseen" in its game
// state; its stream (dm_delta, a token at a time) is left out of this.
// A roll card waiting on its dice says whom its roll is against, as the
// roll will (issue #1064): its words, its reason and its targets.
const NAMING_TYPES: ReadonlySet<string> = new Set(["roll_result", "roll_pending", "sheet_audit", "message_added", "message_translated", "encounter_updated", "fx"]);

// The creatures of a campaign's fight its table has not seen, by encounter:
// one whose token the GM hides, kept as it leaves the board (a creature that
// flees or falls while unseen takes its token with it, and its last order
// entry named it), and given up once its token is shown.
const unseenByCampaign = new Map<string, { encounterId: string; names: Map<string, string> }>();

const NOTHING_UNSEEN: { names: string[]; ids: ReadonlySet<string> } = { names: [], ids: new Set() };

// The names to keep from the table, and the creatures themselves by id: a
// roll's target is matched by its id, since a name can sit inside another's.
function unseenOf(campaignId: string): { names: string[]; ids: ReadonlySet<string> } {
  const encounter = getActiveEncounter(campaignId);
  if (!encounter) {
    unseenByCampaign.delete(campaignId);
    return NOTHING_UNSEEN;
  }
  const known = unseenByCampaign.get(campaignId);
  const names = known && known.encounterId === encounter.id ? known.names : new Map<string, string>();
  const map = getBattleMapForEncounter(encounter.id);
  const hidden = new Set(map ? listHiddenRefIds(map.id) : []);
  const enemies = listEnemies(encounter.id);
  for (const enemy of enemies) {
    if (hidden.has(enemy.id)) {
      names.set(enemy.id, enemy.displayName);
    } else if (map && names.has(enemy.id) && getTokenByRef(map.id, enemy.id)) {
      // Its token is on the board for all to see now.
      names.delete(enemy.id);
    }
  }
  unseenByCampaign.set(campaignId, { encounterId: encounter.id, names });
  if (!names.size) {
    return NOTHING_UNSEEN;
  }
  const shown = [
    ...enemies.filter((enemy) => !names.has(enemy.id)).map((enemy) => enemy.displayName),
    ...listSheets(campaignId).map((sheet) => sheet.name),
  ];
  // What a telling calls it: "Goblin 3" gives Goblin 3, spear away as well.
  return { names: namesToHide([...names.values()].flatMap(calledNames), shown.flatMap(calledNames)), ids: new Set(names.keys()) };
}

// What a seat reads outside the event stream (a page's first load, the
// routes that read its lists one by one, the board's words for the viewer's
// own square): the stream's own replacement, for a seat that does not see
// the whole map. The stream alone used to make it, so a reload showed a
// player the creature the live table had kept from them. Hand it only what
// the table reads and never sends back: a text a seat edits (a sheet, a
// note) would be saved with the replacement in it.
export function hiddenFromSeat<T>(campaignId: string, fullMap: boolean, value: T): T {
  if (fullMap) {
    return value;
  }
  const unseen = unseenOf(campaignId);
  // Nobody is unseen outside a fight; in one, a row from before it began is
  // left as written (hidden-names-logic.ts hideNames).
  const fight = unseen.names.length || unseen.ids.size ? getActiveEncounter(campaignId) : null;
  return fight
    ? hideNames(value, unseen.names, { ids: unseen.ids, reword: seatSentences, since: fight.createdAt })
    : value;
}

// ---- what is said in a language of the world ----

function followed(spoken: readonly SpokenWords[], seat: { sheetIds: readonly string[]; every: boolean }): HeardWords[] {
  return spoken.filter((entry) => seat.every || entry.by.some((id) => seat.sheetIds.includes(id))).map(heardLine);
}

// Messages as one seat is sent them, outside the stream or in it: with the
// words of the lines its heroes followed. A creature the seat is not told of
// is unseen in those words too.
export function withHeard<T extends CampaignMessage>(campaignId: string, seat: { sheetIds: readonly string[]; every: boolean; fullMap: boolean }, messages: readonly T[]): T[] {
  const spoken = messages.some((message) => message.spokenIn) ? spokenWordsOf(messages) : null;
  if (!spoken) {
    return [...messages];
  }
  return messages.map((message) => {
    const heard = followed(spoken.get(message.id) ?? [], seat);
    return heard.length ? { ...message, heard: hiddenFromSeat(campaignId, seat.fullMap, heard) } : message;
  });
}

const spokenMessage = (payload: unknown): CampaignMessage | null => {
  const message = asPayload(payload)?.message as CampaignMessage | undefined;
  return message?.spokenIn ? message : null;
};

// The narration as it is written: { text, spoken, lines, said }: the lines of
// the text that are said in a language, and those of the whole call when the
// event names who speaks (a speaker can be settled after the words went out).
// The table is sent the text and the speakers alone.
const draftWords = (type: string, payload: unknown): { spoken: SpokenWords[]; said: SpokenWords[] } | null => {
  const draft = type === "dm_delta" || type === "dm_draft_reset" ? asPayload(payload) : null;
  const listed = (value: unknown) => (Array.isArray(value) ? (value as SpokenWords[]) : []);
  return draft && (draft.spoken || draft.said) ? { spoken: listed(draft.spoken), said: listed(draft.said) } : null;
};

// Whether a table event is more to one seat than to another, though the log
// holds it as it was published.
export function differsBySeat(payload: unknown): boolean {
  return spokenMessage(payload) !== null;
}

function heardBySeat(type: string, stored: unknown, viewer: Viewer | null, original: unknown): unknown {
  const message = spokenMessage(stored);
  const draft = draftWords(type, original);
  const campaign = message || draft ? viewer?.campaign() : null;
  if (!viewer || !campaign) {
    return stored;
  }
  const caps = capsFor(campaign, viewer.userId);
  const seat = { sheetIds: viewer.owned(), every: caps.secretStory, fullMap: caps.fullMap };
  if (message) {
    return { ...(stored as Payload), message: withHeard(campaign.id, seat, [message])[0] };
  }
  const { text, lines } = stored as { text?: unknown; lines?: SpokenLine[] };
  return {
    ...(stored as Payload),
    text: hear(String(text ?? ""), followed(draft?.spoken ?? [], seat)),
    ...(lines ? { lines: heardSpeakers(lines, followed(draft?.said ?? [], seat)) } : {}),
  };
}

// The payload as the whole table may hold it, for a campaign: tablePayload,
// with the creatures the table has not seen kept out of it. Every event of
// a campaign is stored and sent through this (src/lib/events.ts).
const NAMES_HIDDEN = new WeakSet<object>();
export function tablePayloadFor(campaignId: string, type: string, payload: unknown): unknown {
  const stored = tablePayload(type, payload, campaignId);
  if (!NAMING_TYPES.has(type) || !stored || typeof stored !== "object") {
    return stored;
  }
  const unseen = unseenOf(campaignId);
  const hiddenFrom = hideNames(stored, unseen.names, { ids: unseen.ids, reword: seatSentences });
  if (hiddenFrom !== stored && hiddenFrom && typeof hiddenFrom === "object") {
    NAMES_HIDDEN.add(hiddenFrom);
  }
  return hiddenFrom;
}

// One listener's view of a campaign, worked out once per event and only when
// an event needs it.
export type Viewer = {
  userId: string;
  campaign: () => Campaign | null;
  owned: () => string[];
};

export function viewerFor(campaignId: string, userId: string): Viewer {
  let campaign: Campaign | null | undefined;
  let owned: string[] | undefined;
  return {
    userId,
    campaign: () => (campaign === undefined ? (campaign = getCampaignById(campaignId)) : campaign),
    owned: () => (owned ??= listSheetsForUser(campaignId, userId).map((sheet) => sheet.id)),
  };
}

function holds(viewer: Viewer | null, right: SeatRight): boolean {
  const campaign = viewer?.campaign();
  return Boolean(viewer && campaign && capsFor(campaign, viewer.userId)[right]);
}

// The seats GET /dm/effects answers with every effect.
function readsEveryEffect(viewer: Viewer | null): boolean {
  const campaign = viewer?.campaign();
  const caps = viewer && campaign ? capsFor(campaign, viewer.userId) : null;
  return Boolean(caps && (caps.adjudicates || caps.secretStory));
}

// What `viewer` is sent of a stored event: the payload, or null for nothing.
// A null viewer is a listener nobody vouched for, who gets the table's view
// of a table event and nothing of the rest. `original` is the payload as it
// was published, when it is still at hand (live); a replay reads what the
// log left out back from the database.
export function payloadForViewer(
  type: string,
  stored: unknown,
  viewer: Viewer | null,
  original?: unknown,
): unknown | null {
  const effect = type === "fx" ? asPayload(original) : null;
  const area = effect?.kind === "template";
  if (area || effect?.spell || effect?.seen) {
    const campaign = viewer?.campaign();
    if (!viewer || !campaign) return null;
    const caps = capsFor(campaign, viewer.userId);
    // Use this seat's sight at the instant of the cast. The spell may
    // already have moved a creature or ended the fight (area-fx-view.ts).
    if (area) {
      const resolved = original as ResolvedAreaFx;
      return projectAreaFx(resolved, resolved.seen?.[viewer.userId], caps.enemyNumbers);
    }
    const resolved = original as ResolvedDirectFx;
    if (resolved.tableHides?.length && !caps.fullMap) return null;
    return projectDirectFx(resolved, resolved.seen?.[viewer.userId], caps.enemyNumbers);
  }
  const audience = audienceOf(type);
  if (!audience) {
    return null;
  }
  // The seats that see the whole map are sent the hidden creature's name,
  // live; the log keeps the table's words.
  if (stored && typeof stored === "object" && NAMES_HIDDEN.has(stored) && original !== undefined && holds(viewer, "fullMap")) {
    stored = tablePayload(type, original);
  }
  if (audience.kind === "dm") {
    return holds(viewer, audience.right) ? stored : null;
  }
  if (audience.kind === "table") {
    // A party logged before its favour was kept out of the log is filtered
    // on the way out as well.
    return type === "party_updated" ? tablePayload(type, stored, viewer?.campaign()?.id) : heardBySeat(type, stored, viewer, original);
  }

  if (type === "location_updated" || type === "location_map_ready") {
    return keptPlaceOf(type, stored) && !holds(viewer, "secretStory") ? null : stored;
  }

  const offer = ownerOnlyOfferOf(type, stored);
  if (offer) {
    const campaign = viewer?.campaign();
    // Live, the offer is still on the published payload; on replay it is
    // read back as it stands now.
    const live = ownerOnlyOfferOf(type, original) ? (original as Payload) : null;
    const whole = live ? null : readProposal(offer.id);
    const owner = live ? ownerOnlyOfferOf(type, original)?.userId : whole?.userId;
    if (!viewer || !campaign || !owner || !offerVisibleTo({ ownerOnly: true, userId: owner }, viewer.userId, capsFor(campaign, viewer.userId))) {
      return null;
    }
    return live ?? (whole ? { proposal: publicItemProposal(whole) } : null);
  }

  const roll = rollOf(type, stored);
  if (roll && isSeatOnly(type, stored)) {
    const campaign = viewer?.campaign();
    if (!viewer || !campaign) {
      return null;
    }
    const access = rollAccessFor(roll, capsFor(campaign, viewer.userId), viewer.owned());
    if (access !== "full") {
      return null;
    }
    // The whole row is read back for the seat it is for, and is owed the
    // table's replacement like any other row a seat reads: a creature kept
    // from the map is kept from a roll only its player sees, too.
    const whole = roll.id ? getRoll(roll.id) : null;
    return whole ? { ...(stored as Payload), roll: hiddenFromSeat(campaign.id, capsFor(campaign, viewer.userId).fullMap, whole) } : stored;
  }

  const sheet = sheetOf(type, stored);
  if (sheet && viewer) {
    const campaign = viewer.campaign();
    if (!campaign || !mayReadNotes(sheet, campaignSeats(campaign), viewer.userId)) {
      return stored;
    }
    const whole = sheetOf(type, original) ?? getSheetById(sheet.id);
    // The notes, the player's hopes for the story, the advances opt-in
    // (issue 501) and the pacts opt-in (issue 503) are the fields the table's
    // copy blanks; the owner and a DM seat get them back.
    return whole?.notes || whole?.hopes || whole?.openToAdvances || whole?.openToPacts
      ? {
          ...(stored as Payload),
          sheet: {
            ...sheet,
            notes: whole.notes ?? "",
            hopes: whole.hopes ?? "",
            openToAdvances: Boolean(whole.openToAdvances),
            openToPacts: Boolean(whole.openToPacts),
          },
        }
      : stored;
  }

  const entry = auditOf(type, stored);
  if (entry) {
    // Nothing in it is private (most rows: hit points, gold, a condition),
    // so every seat reads the same, and no seat is looked up for it.
    const blanked = publicAuditEntry(entry);
    if (blanked === entry) {
      return stored;
    }
    // Or this seat is not owed it back. Blanked again on the way out: a row
    // logged before the table's copy was blanked holds the values whole.
    const campaign = viewer?.campaign();
    if (!viewer || !campaign || auditEntryForViewer(entry, campaignSeats(campaign), viewer.userId, viewer.owned()) !== entry) {
      return { ...(stored as Payload), entry: blanked };
    }
    // Live, the row is still whole on the published payload; on replay it
    // is read back from the database, which never held it blanked.
    const whole = auditOf(type, original) ?? (entry.id ? getAuditEntry(entry.id) : null);
    return whole ? { ...(stored as Payload), entry: whole } : stored;
  }

  // The hidden effects ride only live: a replay is the table's list, and the
  // DM's console reads the whole list from GET /dm/effects when it opens.
  const listed = effectsOf(type, stored);
  if (listed) {
    if (readsEveryEffect(viewer) && effectsOf(type, original)) {
      return original;
    }
    // The table's list, filtered again on the way out: one logged before it
    // was filtered when stored holds the hidden effects too. A blessing its
    // god laid on the viewer's own character is added back, live from the
    // event and on replay from the database as it stands.
    const shown = tablePayload(type, stored) as Payload;
    const owned = viewer?.owned() ?? [];
    const campaignId = viewer?.campaign()?.id;
    if (!owned.length || !campaignId) {
      return shown;
    }
    const all = effectsOf(type, original) ?? (listEffects(campaignId) as EffectLike[]);
    const own = all.filter((effect) => effect.ownerOnly === true && owned.includes(String(effect.targetId ?? "")));
    return own.length ? { ...shown, effects: [...(effectsOf(type, shown) ?? []), ...own] } : shown;
  }

  // The whole cast rides only live: cast_updated is ephemeral, and a fresh
  // load reads it from the snapshot, which asks the same right.
  // A change to the part only the story's seats see (src/lib/dm/cast.ts
  // syncCast) reaches no other seat at all.
  if (castOf(type, stored)) {
    if (holds(viewer, "secretStory") && castOf(type, original)) {
      return original;
    }
    return (stored as Payload).storyOnly === true ? null : tablePayload(type, stored);
  }

  // The figure rides only live: an effect is ephemeral and never replayed.
  const fx = dmNumberedFx(type, original);
  if (fx) {
    return holds(viewer, "enemyNumbers") ? fx : stored;
  }

  // Live, the brief is still on the published payload; on replay it is
  // read back from the campaign's current cover, when the stored event is
  // that cover (a cover already handed back has nothing to add).
  if (type === "dm_cover_changed" && holds(viewer, "secretStory")) {
    const cover = asPayload((stored as Payload).cover);
    const brief =
      coverBriefOf(type, original) ??
      (() => {
        const current = viewer!.campaign()?.dmCover;
        return current && cover && current.startedAt === cover.startedAt ? current.brief : null;
      })();
    if (cover && brief) {
      return { ...(stored as Payload), cover: { ...cover, brief } };
    }
  }
  return stored;
}
