import { toldNewsLine } from "@/lib/world/news-told-logic";
import { readRitualOutcomes, type RitualOutcome } from "@/lib/dm/ritual-outcome";
import { normalizeSpeaker, normalizeSpokenLines, type Speaker, type SpokenLine } from "@/lib/dm/speech";
import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { touchCampaign } from "@/lib/db/campaigns";
import type { GeneratedImage, ImageRequest } from "@/lib/types";
import { parseMessageIntent, type MessageIntent } from "@/lib/dm/intent-logic";
import type { PROLOGUE_GLYPH } from "@/lib/dm/ooc-question";
import { isSystemGlyph, type SystemGlyph } from "@/lib/system-glyphs";
import { noteNamesHeard } from "@/lib/dm/cast";
import { noteFactionsHeard } from "@/lib/dm/factions-heard";
import { noteWhereabouts } from "@/lib/dm/whereabouts";
import { isHaltedTurnNotice } from "@/lib/campaign-types";
import { isLocale, type Locale } from "@/lib/i18n/translate";
import type { MessageTranslation } from "@/lib/story-language-logic";
import { asTold, sealedSpeakers, type HeardWords, type SpokenWords } from "@/lib/language/spoken-logic";
import { sealTakes, type SealedTakes } from "@/lib/language/spoken-words";

export type CampaignMessage = {
  id: string;
  campaignId: string;
  seq: number;
  authorType: "player" | "dm" | "system";
  userId: string | null;
  characterId: string | null;
  content: string;
  // A player's own words, when they wrote in another language than the
  // table's; content is what the table's engine and GM read of them.
  original?: { content: string; locale: Locale };
  // The message in the language its reader reads the story in. Set by the
  // routes that send a seat its transcript, never stored on the message.
  translation?: MessageTranslation;
  imageRequest?: ImageRequest;
  generatedImage?: GeneratedImage;
  // Set on DM messages that moved the party somewhere new; the chat renders
  // that location's map inline (the map itself lives on the locations row).
  locationId?: string;
  // Narration rerolls: every prose variant of this message the lead has
  // generated, oldest first, with variants[0] the prose originally published.
  // Absent until the first reroll; content always mirrors the selected entry.
  variants?: string[];
  variantIndex?: number;
  // The take in variants a person wrote by editing the narration; the
  // narrator's takes stay beside it (issue #460). Absent when nobody has.
  editedTake?: number;
  // The dm_turns row this message came from, serving two features. On a DM
  // narration it is the turn a reroll replays the stored conversation of. On
  // the "DM ran into a problem" system notice it is the turn the lead can
  // retry, and it is cleared the moment a retry is claimed, which is what
  // makes the banner disappear for every client at once. Absent on messages
  // written before either feature existed.
  dmTurnId?: string;
  // Who a DM message is spoken as (docs/vtt-parity-implementation-plan.md
  // 8.1): an NPC or a monster on the board. Absent for the narrator.
  speaker?: Speaker;
  // The card a player's action was played from, when it came from the Hand.
  intent?: MessageIntent;
  // Why that card did not happen: no call of the turn carried it out, so it
  // went back to its player's hand (issue 570). Absent when it happened.
  cardReturned?: string;
  // When the GM resolved that card as played from the console's waiting
  // list (issue 685): it is answered. Absent otherwise.
  cardResolvedAt?: string;
  // A system line's icon, stored by its writer. Absent on other messages and
  // on lines written before it, which draw the neutral bell.
  glyph?: SystemGlyph;
  // Who speaks each quoted line of a DM message, stored by its writer
  // (src/lib/dm/speech.ts). Empty where nobody speaks or before it existed.
  speech: SpokenLine[];
  ritualOutcomes?: RitualOutcome[];
  // The shop a "<shop> is open" system line announces; the chat draws it
  // with a Browse wares button that opens the Market on that shop.
  shopId?: string;
  // The rolls a table note carries, drawn as cards above its line (a
  // person's adjudication, src/lib/dm/persons-record.ts). Its words stand
  // alone for a screen that does not know this field. Only rolls every seat
  // is sent; absent everywhere else.
  rollIds?: string[];
  // The languages of the world somebody speaks in this passage (issue
  // #1609). content holds each line only as it sounds; its words are read
  // through spokenWordsOf and are never on the message, so no reader of the
  // transcript can hand them on by accident.
  spokenIn?: string[];
  // Those words, for a seat whose hero follows them. Set where a message is
  // sent to one seat (src/lib/table-delivery.ts), never stored on it.
  heard?: HeardWords[];
  createdAt: string;
};

type MessageRow = {
  id: string;
  campaign_id: string;
  seq: number;
  author_type: "player" | "dm" | "system";
  user_id: string | null;
  character_id: string | null;
  content: string;
  original_content?: string | null;
  original_locale?: string | null;
  image_request_json: string | null;
  generated_image_json: string | null;
  location_id: string | null;
  variants_json: string | null;
  variant_index: number | null;
  edited_take?: number | null;
  dm_turn_id: string | null;
  speaker_json: string | null;
  intent_json?: string | null;
  card_returned?: string | null;
  card_resolved_at?: string | null;
  glyph?: string | null;
  speech_json?: string | null;
  shop_id?: string | null;
  roll_ids_json?: string | null;
  ritual_outcomes_json?: string | null;
  spoken_json?: string | null;
  created_at: string;
};

const spokenOf = (json: string | null | undefined): SpokenWords[] => parseJson<SpokenWords[] | null>(json ?? "null", null) ?? [];

const inTake = (spoken: readonly SpokenWords[], take: number | null | undefined) => spoken.filter((entry) => (entry.take ?? 0) === (take ?? 0));

function rollIdsOf(json: string | null | undefined): { rollIds?: string[] } {
  const ids = parseJson<unknown>(json ?? "null", null);
  const rollIds = Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
  return rollIds.length ? { rollIds } : {};
}

function spokenIn(spoken: readonly SpokenWords[]): { spokenIn?: string[] } {
  return spoken.length ? { spokenIn: [...new Set(spoken.map((entry) => entry.language))] } : {};
}

function mapMessage(row: MessageRow): CampaignMessage {
  const outcomes = row.author_type === "dm" ? readRitualOutcomes(parseJson<unknown>(row.ritual_outcomes_json ?? "null", null)) : [];
  return {
    id: row.id,
    campaignId: row.campaign_id,
    seq: row.seq,
    authorType: row.author_type,
    userId: row.user_id,
    characterId: row.character_id,
    // A line of news written when it still carried the GM's notes.
    content: row.author_type === "system" ? toldNewsLine(row.content) : row.content,
    ...(row.original_content && isLocale(row.original_locale) ? { original: { content: row.original_content, locale: row.original_locale } } : {}),
    imageRequest: parseJson<ImageRequest | undefined>(row.image_request_json, undefined),
    generatedImage: parseJson<GeneratedImage | undefined>(row.generated_image_json, undefined),
    locationId: row.location_id ?? undefined,
    variants: parseJson<string[] | undefined>(row.variants_json, undefined),
    variantIndex: row.variant_index ?? undefined,
    editedTake: row.edited_take ?? undefined,
    dmTurnId: row.dm_turn_id ?? undefined,
    speaker: normalizeSpeaker(parseJson<unknown>(row.speaker_json ?? "null", null)) ?? undefined,
    intent: parseMessageIntent(parseJson<unknown>(row.intent_json ?? "null", null)) ?? undefined,
    ...(row.card_returned ? { cardReturned: row.card_returned } : {}),
    ...(row.card_resolved_at ? { cardResolvedAt: row.card_resolved_at } : {}),
    glyph: isSystemGlyph(row.glyph) ? row.glyph : undefined,
    speech: normalizeSpokenLines(parseJson<unknown>(row.speech_json ?? "null", null)),
    shopId: row.shop_id ?? undefined,
    ...rollIdsOf(row.roll_ids_json),
    ...(outcomes.length ? { ritualOutcomes: outcomes } : {}),
    ...(row.spoken_json ? spokenIn(inTake(spokenOf(row.spoken_json), row.variant_index)) : {}),
    createdAt: row.created_at,
  };
}

export function insertCampaignMessage(
  input: {
    campaignId: string;
    seq: number;
    userId?: string | null;
    characterId?: string | null;
    content: string;
    imageRequest?: ImageRequest;
    locationId?: string;
    // People given a line in it from somewhere else (dm/presence.ts).
    afar?: ReadonlySet<string>;
    dmTurnId?: string;
    speaker?: Speaker | null;
    intent?: MessageIntent | null;
    // A system line always carries its icon (src/lib/system-glyphs.ts), the
    // prologue has one by which it is told from a narration, and a
    // DM message who speaks its quoted lines (src/lib/dm/speech.ts).
  } & (
    | { authorType: "player"; glyph?: never; speech?: never; original?: { content: string; locale: Locale } | null }
    | { authorType: "dm"; glyph?: typeof PROLOGUE_GLYPH; speech: readonly SpokenLine[]; ritualOutcomes?: readonly RitualOutcome[] }
    | { authorType: "system"; glyph: SystemGlyph; speech?: never; shopId?: string; rollIds?: readonly string[] }
  ),
): CampaignMessage {
  const id = crypto.randomUUID();
  // What is said in a language of the world goes in sealed: from here on the
  // passage everyone reads is the only one there is (spoken-logic.ts).
  const sealed = input.authorType === "dm" ? sealTakes(input.campaignId, [input.content]) : { texts: [input.content], spoken: [] };
  const speech = input.speech ? sealedSpeakers(input.speech, sealed.texts, sealed.spoken) : [];
  getDatabase()
    .prepare(
      `
        INSERT INTO campaign_messages (
          id, campaign_id, seq, author_type, user_id, character_id, content,
          image_request_json, location_id, dm_turn_id, speaker_json, intent_json, glyph, speech_json, shop_id, roll_ids_json, ritual_outcomes_json, spoken_json, original_content, original_locale, created_at,
          told_at_location_id
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          -- Where the scene stood as the GM told this (schema/campaign-columns.ts).
          CASE WHEN ? = 'dm' THEN (SELECT id FROM locations WHERE campaign_id = ? AND is_current = 1 LIMIT 1) END)
      `,
    )
    .run(
      id,
      input.campaignId,
      input.seq,
      input.authorType,
      input.userId ?? null,
      input.characterId ?? null,
      sealed.texts[0],
      input.imageRequest ? JSON.stringify(input.imageRequest) : null,
      input.locationId ?? null,
      input.dmTurnId ?? null,
      input.speaker && input.speaker.kind !== "narrator" ? JSON.stringify(input.speaker) : null,
      input.intent ? JSON.stringify(input.intent) : null,
      input.glyph ?? null,
      speech.length ? JSON.stringify(speech) : null,
      (input.authorType === "system" && input.shopId) || null,
      input.authorType === "system" && input.rollIds?.length ? JSON.stringify(input.rollIds) : null,
      input.authorType === "dm" && input.ritualOutcomes?.length ? JSON.stringify(input.ritualOutcomes) : null,
      sealed.spoken.length ? JSON.stringify(sealed.spoken) : null,
      (input.authorType === "player" && input.original?.content) || null,
      (input.authorType === "player" && input.original?.locale) || null,
      nowIso(),
      input.authorType,
      input.campaignId,
    );
  touchCampaign(input.campaignId);

  const message = getCampaignMessage(id);
  if (!message) {
    throw new Error("Failed to insert campaign message.");
  }
  namesHeardIn(message);
  if (message.authorType === "dm") {
    noteWhereabouts(message.campaignId, message.speech.filter((spoken) => message.content.includes(spoken.line)), message.locationId ?? null, input.afar);
  }
  return message;
}

// The names a GM or system message says to the table, as it now reads,
// are known from here on (src/lib/dm/cast.ts noteNamesHeard, issue 650), a
// faction's or a god's among them (src/lib/dm/factions-heard.ts).
// The speakers counted are those of the lines this text still holds: a
// reroll's speech covers every take, and a take not shown said nothing.
function namesHeardIn(message: CampaignMessage | null) {
  if (message && message.authorType !== "player") {
    noteNamesHeard(message.campaignId, message.content, message.speech.filter((spoken) => message.content.includes(spoken.line)));
    noteFactionsHeard(message.campaignId, message.content);
  }
}

export function getCampaignMessage(messageId: string): CampaignMessage | null {
  const row = getDatabase()
    .prepare(`SELECT * FROM campaign_messages WHERE id = ?`)
    .get(messageId) as MessageRow | undefined;
  return row ? mapMessage(row) : null;
}

// The words said in a language of the world in these messages, by message: of
// the take each shows, in the order they stand there. For the few who may
// have them: the seats whose heroes followed them
// (src/lib/table-delivery.ts), and the GM (toldMessages below).
export function spokenWordsOf(messages: ReadonlyArray<Pick<CampaignMessage, "id" | "spokenIn" | "variantIndex">>): Map<string, SpokenWords[]> {
  const read = getDatabase().prepare(`SELECT spoken_json FROM campaign_messages WHERE id = ?`);
  return new Map(
    messages.flatMap((message) => {
      const row = message.spokenIn ? (read.get(message.id) as { spoken_json: string | null } | undefined) : undefined;
      return row ? [[message.id, inTake(spokenOf(row.spoken_json), message.variantIndex)] as const] : [];
    }),
  );
}

// Messages as the GM told them, words and all: for the GM's own reading of
// the story and nobody else's.
export function toldMessages<T extends CampaignMessage>(messages: readonly T[]): T[] {
  const spoken = spokenWordsOf(messages);
  return messages.map((message) => (message.spokenIn ? { ...message, content: asTold(message.content, spoken.get(message.id) ?? []) } : message));
}

// What a change to a message's takes starts from: the takes as they stand and
// the lines they hold.
function sealedTakesOf(messageId: string): (SealedTakes & { campaignId: string }) | null {
  const row = getDatabase()
    .prepare(`SELECT campaign_id, content, variants_json, variant_index, spoken_json FROM campaign_messages WHERE id = ?`)
    .get(messageId) as Pick<MessageRow, "campaign_id" | "content" | "variants_json" | "variant_index" | "spoken_json"> | undefined;
  return row
    ? { campaignId: row.campaign_id, texts: parseJson<string[] | null>(row.variants_json ?? "null", null) ?? [row.content], spoken: spokenOf(row.spoken_json), shown: row.variant_index ?? 0 }
    : null;
}

// Messages inside a seq span (chapter transcripts), ascending.
export function listMessagesInSeqRange(
  campaignId: string,
  seqStart: number,
  seqEnd: number,
): CampaignMessage[] {
  const rows = getDatabase()
    .prepare(
      `SELECT * FROM campaign_messages WHERE campaign_id = ? AND seq >= ? AND seq <= ? ORDER BY seq ASC`,
    )
    .all(campaignId, seqStart, seqEnd) as MessageRow[];
  return rows.map(mapMessage);
}

// When each line since a moment was written, ascending: the table's activity
// over a span (a fight's time at the table, encounter-summary-store.ts).
export function listMessageTimesSince(campaignId: string, sinceIso: string): string[] {
  const rows = getDatabase()
    .prepare(`SELECT created_at AS createdAt FROM campaign_messages WHERE campaign_id = ? AND created_at >= ? ORDER BY created_at ASC`)
    .all(campaignId, sinceIso) as Array<{ createdAt: string }>;
  return rows.map((row) => row.createdAt);
}

// How many messages exist at or below a seq (compaction watermark resets).
export function countMessagesUpToSeq(campaignId: string, seq: number): number {
  const row = getDatabase()
    .prepare(`SELECT COUNT(*) AS n FROM campaign_messages WHERE campaign_id = ? AND seq <= ?`)
    .get(campaignId, seq) as { n: number };
  return row.n;
}

// Most recent `limit` messages in ascending seq order.
export function listRecentMessages(campaignId: string, limit = 100): CampaignMessage[] {
  const rows = getDatabase()
    .prepare(
      `
        SELECT * FROM (
          SELECT * FROM campaign_messages WHERE campaign_id = ? ORDER BY seq DESC LIMIT ?
        ) ORDER BY seq ASC
      `,
    )
    .all(campaignId, limit) as MessageRow[];
  return rows.map(mapMessage);
}

// Whether a line already carries this roll's card: a roll its site posted a
// line for has that line as its home (src/lib/dm/roll-record.ts), and is
// listed on no other.
export function lineCarriesRoll(campaignId: string, rollId: string): boolean {
  const found = getDatabase()
    .prepare(
      `SELECT 1 FROM campaign_messages AS m, json_each(m.roll_ids_json) AS listed
       WHERE m.campaign_id = ? AND m.roll_ids_json IS NOT NULL AND listed.value = ? LIMIT 1`,
    )
    .get(campaignId, rollId);
  return Boolean(found);
}

// The GM's own messages from `sinceSeq` on, the newest `limit` of them, in
// ascending seq order (src/lib/dm/improvise.ts reads the place's narration).
export function listDmMessagesSince(campaignId: string, sinceSeq: number, limit: number): CampaignMessage[] {
  const rows = getDatabase()
    .prepare(
      `
        SELECT * FROM (
          SELECT * FROM campaign_messages WHERE campaign_id = ? AND author_type = 'dm' AND seq >= ? ORDER BY seq DESC LIMIT ?
        ) ORDER BY seq ASC
      `,
    )
    .all(campaignId, sinceSeq, limit) as MessageRow[];
  return rows.map(mapMessage);
}

// A page of transcript ending just before `beforeSeq` (the newest page when
// null), ascending, and whether anything older is left to page to.
export function listMessagesBefore(
  campaignId: string,
  beforeSeq: number | null,
  limit: number,
): { messages: CampaignMessage[]; hasOlder: boolean } {
  const rows = getDatabase()
    .prepare(
      `SELECT * FROM campaign_messages WHERE campaign_id = ? AND seq < ? ORDER BY seq DESC LIMIT ?`,
    )
    .all(campaignId, beforeSeq ?? Number.MAX_SAFE_INTEGER, limit + 1) as MessageRow[];
  return { messages: rows.slice(0, limit).reverse().map(mapMessage), hasOlder: rows.length > limit };
}

export function listAllMessages(campaignId: string): CampaignMessage[] {
  const rows = getDatabase()
    .prepare(`SELECT * FROM campaign_messages WHERE campaign_id = ? ORDER BY seq ASC`)
    .all(campaignId) as MessageRow[];
  return rows.map(mapMessage);
}

// A window of the seq-ascending transcript: offset is an index into that
// ordering, matching the compaction engine's coveredCount semantics.
export function listMessagesPage(
  campaignId: string,
  offset: number,
  limit: number,
): CampaignMessage[] {
  const rows = getDatabase()
    .prepare(
      `SELECT * FROM campaign_messages WHERE campaign_id = ? ORDER BY seq ASC LIMIT ? OFFSET ?`,
    )
    .all(campaignId, limit, offset) as MessageRow[];
  return rows.map(mapMessage);
}

export function countMessages(campaignId: string): number {
  const row = getDatabase()
    .prepare(`SELECT COUNT(*) AS count FROM campaign_messages WHERE campaign_id = ?`)
    .get(campaignId) as { count: number };
  return row.count;
}

// Attaches an image request to a message already in the transcript. The AI
// path sets this at insert time, because its picture and its narration land
// together; a human DM narrates first and illustrates after, so the request
// has to be able to arrive later. The caller publishes message_updated.
export function setMessageImageRequest(messageId: string, request: ImageRequest) {
  const result = getDatabase()
    .prepare(`UPDATE campaign_messages SET image_request_json = ? WHERE id = ?`)
    .run(JSON.stringify(request), messageId);
  return result.changes > 0;
}

export function setMessageGeneratedImage(messageId: string, image: GeneratedImage) {
  const result = getDatabase()
    .prepare(`UPDATE campaign_messages SET generated_image_json = ? WHERE id = ?`)
    .run(JSON.stringify(image), messageId);
  return result.changes > 0;
}

// Retry claim: drops a halted notice's link to its DM turn so the retry
// banner stops being offered. Conditional on the turn id, so it doubles as a
// second guard against two leads retrying the same turn (better-sqlite3 is
// synchronous, so only one caller can see changes > 0). The caller publishes
// message_updated.
export function clearMessageDmTurn(messageId: string, dmTurnId: string): CampaignMessage | null {
  const result = getDatabase()
    .prepare(`UPDATE campaign_messages SET dm_turn_id = NULL WHERE id = ? AND dm_turn_id = ?`)
    .run(messageId, dmTurnId);
  return result.changes > 0 ? getCampaignMessage(messageId) : null;
}

// A turn taken back keeps its passage (what was said was said), but not the
// receipts under it (src/lib/dm/ritual-outcome.ts): a card that says the
// server finished a ritual would stand beside a clock that no longer shows
// its ten minutes. The passages changed; the caller publishes message_updated.
export function clearRitualOutcomesOfTurn(campaignId: string, dmTurnId: string): CampaignMessage[] {
  const db = getDatabase();
  const held = db
    .prepare(`SELECT id FROM campaign_messages WHERE campaign_id = ? AND dm_turn_id = ? AND author_type = 'dm' AND ritual_outcomes_json IS NOT NULL`)
    .all(campaignId, dmTurnId) as Array<{ id: string }>;
  const clear = db.prepare(`UPDATE campaign_messages SET ritual_outcomes_json = NULL WHERE id = ?`);
  return held.flatMap(({ id }) => {
    clear.run(id);
    return getCampaignMessage(id) ?? [];
  });
}

// The halted notice pointing at a turn, if it is still offering a retry.
// The notice alone: a lair action the turn posted carries the same link, and
// sits after the notice when the notice took the narration's earlier slot
// (src/lib/dm/narration-slot.ts), so the newest linked row was the lair's
// and the Retry cleared its link while the notice kept offering itself.
export function findMessageForDmTurn(dmTurnId: string): CampaignMessage | null {
  const rows = getDatabase()
    .prepare(`SELECT * FROM campaign_messages WHERE dm_turn_id = ? AND author_type = 'system' ORDER BY seq DESC`)
    .all(dmTurnId) as MessageRow[];
  return rows.map(mapMessage).find(isHaltedTurnNotice) ?? null;
}

// A card no call of its turn carried out goes back to its player (issue
// 570, src/lib/dm/turn.ts): its line says why. The caller publishes
// message_updated.
export function markCardReturned(messageId: string, reason: string): CampaignMessage | null {
  const result = getDatabase()
    .prepare(`UPDATE campaign_messages SET card_returned = ? WHERE id = ? AND author_type = 'player'`)
    .run(reason.slice(0, 300), messageId);
  return result.changes > 0 ? getCampaignMessage(messageId) : null;
}

// The GM resolving a waiting card as played (issue 685,
// src/lib/dm/resolve-card.ts) claims it first, in one statement, so two
// presses or two GM seats cannot both cast it: false when it was answered
// already, returned to its player, or is no player's card. The claim is let
// go again when the engine refuses the card's first call, since nothing
// happened.
export function claimCardResolution(messageId: string): boolean {
  return (
    getDatabase()
      .prepare(
        `UPDATE campaign_messages SET card_resolved_at = ? WHERE id = ? AND author_type = 'player' AND intent_json IS NOT NULL AND card_resolved_at IS NULL AND card_returned IS NULL`,
      )
      .run(nowIso(), messageId).changes > 0
  );
}

export function releaseCardResolution(messageId: string): void {
  getDatabase().prepare(`UPDATE campaign_messages SET card_resolved_at = NULL WHERE id = ?`).run(messageId);
}

// Lore-check accept: replaces a message's text in place (the lead applying
// an approved consistency rewrite), with who speaks its lines. The caller
// publishes message_updated.
export function updateMessageContent(messageId: string, content: string, speech: readonly SpokenLine[]): CampaignMessage | null {
  const before = sealedTakesOf(messageId);
  if (!before) {
    return null;
  }
  const sealed = sealTakes(before.campaignId, [content], before);
  const lines = sealedSpeakers(speech, sealed.texts, sealed.spoken);
  const result = getDatabase()
    .prepare(
      // Clearing the reroll takes keeps content === variants[variant_index]:
      // an accepted rewrite supersedes every take, and browsing back to one
      // afterwards would silently undo the fix.
      `UPDATE campaign_messages SET content = ?, speech_json = ?, spoken_json = ?, variants_json = NULL, variant_index = NULL, edited_take = NULL WHERE id = ?`,
    )
    .run(sealed.texts[0], lines.length ? JSON.stringify(lines) : null, sealed.spoken.length ? JSON.stringify(sealed.spoken) : null, messageId);
  const message = result.changes > 0 ? getCampaignMessage(messageId) : null;
  namesHeardIn(message);
  return message;
}

// A message's speakers read again (src/lib/dm/speech-reread.ts): only who
// speaks its lines changes, and only while its words are still the ones that
// were read. The caller publishes message_updated.
export function setMessageSpeech(messageId: string, content: string, speech: readonly SpokenLine[]): CampaignMessage | null {
  const result = getDatabase()
    .prepare(`UPDATE campaign_messages SET speech_json = ? WHERE id = ? AND content = ?`)
    .run(speech.length ? JSON.stringify(speech) : null, messageId, content);
  const message = result.changes > 0 ? getCampaignMessage(messageId) : null;
  namesHeardIn(message);
  return message;
}

// The newest DM narration in the campaign. Rerolls are offered on this
// message only: an older one has already been read, reacted to, and built on.
// An out-of-character answer is not narration (src/lib/dm/ooc-question.ts),
// and neither is a companion's line the server posts after a narration that
// left out what the table was owed (issue 615, ooc-question.ts
// voicedByServer), nor the prologue (isPrologue): a reroll, a continue, an X-card's withdrawal and a picture
// all mean the passage before it.
export function getLatestDmMessage(campaignId: string): CampaignMessage | null {
  const row = getDatabase()
    .prepare(
      `SELECT * FROM campaign_messages WHERE campaign_id = ? AND author_type = 'dm' AND content NOT LIKE '(ooc)%' AND glyph IS NULL
         AND NOT COALESCE(user_id IS NULL AND dm_turn_id IS NULL AND json_array_length(speech_json) = 1 AND json_extract(speech_json, '$[0].speaker.kind') = 'pc', 0)
       ORDER BY seq DESC LIMIT 1`,
    )
    .get(campaignId) as MessageRow | undefined;
  return row ? mapMessage(row) : null;
}

// Narration reroll: stores the variant set and which one stands, keeping
// content in sync with the selection in one statement so no reader can see
// a message whose text disagrees with its own variant index. `speech` holds
// who speaks the lines of every take (src/lib/dm/speech.ts mergeLines).
export function setMessageVariants(
  messageId: string,
  variants: string[],
  index: number,
  speech: readonly SpokenLine[],
  // Which take a person wrote (an edit, issue #460); left out, it is kept.
  editedTake?: number,
): CampaignMessage | null {
  const before = variants[index] === undefined ? null : sealedTakesOf(messageId);
  if (!before) {
    return null;
  }
  const sealed = sealTakes(before.campaignId, variants, before);
  const lines = sealedSpeakers(speech, sealed.texts, sealed.spoken);
  const stored = [JSON.stringify(sealed.texts), index, sealed.texts[index], lines.length ? JSON.stringify(lines) : null, sealed.spoken.length ? JSON.stringify(sealed.spoken) : null];
  const db = getDatabase();
  const result =
    editedTake === undefined
      ? db
          .prepare(`UPDATE campaign_messages SET variants_json = ?, variant_index = ?, content = ?, speech_json = ?, spoken_json = ? WHERE id = ?`)
          .run(...stored, messageId)
      : db
          .prepare(`UPDATE campaign_messages SET variants_json = ?, variant_index = ?, content = ?, speech_json = ?, spoken_json = ?, edited_take = ? WHERE id = ?`)
          .run(...stored, editedTake, messageId);
  const message = result.changes > 0 ? getCampaignMessage(messageId) : null;
  namesHeardIn(message);
  return message;
}
