import type { Campaign } from "@/lib/db/campaigns";
import { getCampaignById } from "@/lib/db/campaigns";
import { getTranslation, saveTranslation, setStoryReader, storyReaders, translationsOf } from "@/lib/db/message-translations";
import { getCampaignMessage, listRecentMessages, spokenWordsOf, type CampaignMessage } from "@/lib/db/messages";
import { listLocations } from "@/lib/db/locations";
import { listSheets } from "@/lib/db/sheets";
import { contentName } from "@/lib/content/names";
import { wholeCast } from "@/lib/dm/cast";
import { knownCast } from "@/lib/dm/cast-logic";
import { helperCost, helperSharesLocalNarrator, requestUtilityMessage, type HelperCost } from "@/lib/dm/model";
import { onlineUserIds, publishEphemeral, publishPersisted } from "@/lib/events";
import type { Locale } from "@/lib/i18n/translate";
import { placesShownToPlayers } from "@/lib/overworld/place-visibility";
import type { TableLanguage } from "@/lib/schemas/game-settings-options";
import spellManifest from "@/lib/srd/manifest/spells.json";
import { isStoryText, storyLocaleFor, type StoryReader } from "@/lib/story-language-logic";
import {
  contentHash,
  localeName,
  maskText,
  namesIn,
  readTranslation,
  replyTokensFor,
  targetName,
  translationMessages,
  wroteIn,
  type Glossary,
} from "@/lib/story-translation-logic";
import { stripReasoningArtifacts } from "@/lib/story-prompt";
import { hiddenFromSeat } from "@/lib/table-delivery";
import { runInUsageScope } from "@/lib/usage/scope";

// One table, several languages: the story as each player reads it.
//
// The campaign keeps one table language, and the engine, the story's memory
// and the GM read and write only that. What this module makes is views: a GM
// message or a player's line, translated once for each other language read at
// the table (never once per player) and stored with the words it was made
// from (src/lib/db/message-translations.ts). A player who writes in their
// own language has the line put into the table's before anything reads it;
// their own words stay beside it on the message.
//
// It never speaks for the game: a translation that fails leaves the reader
// the table's own words, and a line that cannot be translated is posted as
// it was typed.
//
// Secrecy: only what the whole table was sent is translated (messages, as
// hiddenFromSeat shows them to a seat without the full map), so a
// translation can hold nothing its source did not. Whispers, side chat and
// a secret action are not messages, and are never read here.

const NARRATION_TIMEOUT_MS = 180_000;
// A player's line is waited for while it is being sent.
const LINE_TIMEOUT_MS = 30_000;
const ATTEMPTS = 2;
// How much of the story so far is translated for someone who sits down.
const BACKLOG = 10;
// How long a page load leaves a message alone whose translation just failed.
// Every load used to ask for it again, two calls a message, on a model the
// host may be paying for; the reader's own "Try again" is never held back.
const FAILED_REST_MS = 10 * 60_000;

type Job = { messageId: string; live: boolean };
type Lane = { waiting: Job[]; at: string | null; running: boolean };

declare global {
  // One lane per campaign and language, so a language's messages come in the
  // order they were told. On globalThis for the reason the event bus is
  // (src/lib/events.ts).
  var __odmTranslationLanes: Map<string, Lane> | undefined;
  // The words each message was last sent in, by language: a picture landing
  // on a message sends no translation again.
  var __odmTranslationsSent: Map<string, string> | undefined;
  // Translations being made, so one asked for by hand while it is already on
  // its way is waited for rather than paid for twice.
  var __odmTranslationsMaking: Map<string, Promise<void>> | undefined;
  // When a message's words last failed in a language (FAILED_REST_MS).
  var __odmTranslationsFailed: Map<string, number> | undefined;
  // A player's line just translated: a post refused for the floor is sent
  // again word for word a moment later.
  var __odmTranslatedLines: Map<string, { content: string; original: CampaignMessage["original"] | null }> | undefined;
}
const making = (): Map<string, Promise<void>> => (globalThis.__odmTranslationsMaking ??= new Map());
const lanes = (): Map<string, Lane> => (globalThis.__odmTranslationLanes ??= new Map());
const sent = (): Map<string, string> => (globalThis.__odmTranslationsSent ??= new Map());
const failed = (): Map<string, number> => (globalThis.__odmTranslationsFailed ??= new Map());
const translatedLines = (): NonNullable<typeof globalThis.__odmTranslatedLines> => (globalThis.__odmTranslatedLines ??= new Map());

function remember<V>(map: Map<string, V>, key: string, value: V, most: number) {
  map.delete(key);
  map.set(key, value);
  if (map.size > most) {
    map.delete(map.keys().next().value as string);
  }
}

// ---- who reads what ----

// The other languages read at the table, by everyone seated or by those in
// `among`.
export function storyLanguages(campaignId: string, tableLanguage: TableLanguage, among?: readonly string[]): Locale[] {
  const found = new Set<Locale>();
  for (const [userId, reader] of storyReaders(campaignId)) {
    const locale = !among || among.includes(userId) ? storyLocaleFor(reader, tableLanguage) : null;
    if (locale) {
      found.add(locale);
    }
  }
  return [...found].sort();
}

// What a page load says of the language its reader reads. The host's switch
// hears of a language nobody at the table read before.
export function noteStoryReader(campaign: Campaign, userId: string, reader: StoryReader): void {
  const { tableLanguage } = campaign.gameSettings;
  const before = storyLanguages(campaign.id, tableLanguage).join();
  if (!setStoryReader(campaign.id, userId, reader)) {
    return;
  }
  const languages = storyLanguages(campaign.id, tableLanguage);
  if (languages.join() !== before) {
    publishEphemeral(campaign.id, "story_languages", { languages });
  }
}

// Whether this table's story is translated: by itself where it costs the
// host nothing, and on a paid model once the host has said yes.
export function storyTranslationOf(campaign: Campaign): { cost: HelperCost; active: boolean } {
  const cost = helperCost(campaign.id, campaign.settings);
  return { cost, active: cost === "free" || (cost === "paid" && campaign.gameSettings.storyTranslation) };
}

// ---- one translation ----

// Names stay as the table writes them, so the name in the story is the name
// on the sheet, the token and the map; a spell takes the name its card has
// in the reader's menus. Only names the passage already holds are told to
// the translator, or, for a player's line, names the players know.
function glossaryFor(campaign: Campaign, text: string, target: Locale | null): Glossary {
  const cast = wholeCast(campaign.id);
  const places = listLocations(campaign.id);
  const known = target === null;
  const names = [
    ...listSheets(campaign.id).map((sheet) => sheet.name),
    ...(known ? knownCast(cast) : cast).flatMap((member) => [member.name, ...(member.aliases ?? [])]),
    ...(known ? placesShownToPlayers(places) : places).map((place) => place.name),
  ];
  if (known) {
    // A line in another script holds none of the table's names as written.
    return { names: [...new Set(names)].slice(0, 60), terms: [] };
  }
  const terms =
    campaign.gameSettings.tableLanguage === "english"
      ? namesIn(text, SPELL_NAMES.filter((name) => text.includes(name)))
          .map((from) => ({ from, to: contentName("spells", from, target) }))
          .filter(({ from, to }) => from !== to)
          .slice(0, 20)
      : [];
  const spells = new Set(terms.map(({ from }) => from));
  return { names: namesIn(text, names).filter((name) => !spells.has(name)), terms };
}

const SPELL_NAMES = (spellManifest as { spells: Array<{ n: string }> }).spells.map((spell) => spell.n);

async function translate(
  campaign: Campaign,
  text: string,
  options: { target: Locale | null; from: string | null; kind: "narration" | "player"; background: boolean; timeoutMs: number; attempts: number; kept?: readonly string[] },
): Promise<string | null> {
  const masked = maskText(text, options.kept);
  if (!/\p{L}/u.test(masked.text)) {
    return text;
  }
  const target = options.target ?? { table: campaign.gameSettings.tableLanguage };
  const messages = translationMessages(masked, { language: targetName(target), from: options.from }, glossaryFor(campaign, masked.text, options.target), options.kind);
  for (let attempt = 0; attempt < options.attempts; attempt += 1) {
    const reply = await runInUsageScope({ campaignId: campaign.id }, () =>
      requestUtilityMessage(campaign.settings, messages, {
        meta: { task: "story_translation" },
        timeoutMs: options.timeoutMs,
        thinking: false,
        maxOutputTokens: replyTokensFor(masked.text),
        background: options.background,
        freeOnly: !campaign.gameSettings.storyTranslation,
      }),
    );
    if (reply.error || reply.finishReason === "length") {
      continue;
    }
    const translated = readTranslation(stripReasoningArtifacts(String(reply.message?.content ?? "")), masked, target);
    if (translated) {
      return translated;
    }
  }
  return null;
}

// ---- the story, for its readers ----

// The words a message is translated from: its author's own where there are
// some, or a Chinese line would reach a Russian reader through English.
const sourceOf = (message: Pick<CampaignMessage, "content" | "original">) => message.original?.content ?? message.content;

const owed = (message: CampaignMessage, locale: Locale) => isStoryText(message) && message.original?.locale !== locale;

function publishTranslation(campaignId: string, messageId: string, locale: Locale, hash: string, content: string) {
  remember(sent(), `${messageId}|${locale}`, hash, 2_000);
  publishPersisted(campaignId, "message_translated", { messageId, locale, content });
}

// Makes one message's translation, unless it is stored or already being
// made.
async function translateMessage(messageId: string, locale: Locale): Promise<void> {
  const message = getCampaignMessage(messageId);
  const campaign = message ? getCampaignById(message.campaignId) : null;
  if (!message || !campaign || !owed(message, locale)) {
    return;
  }
  const hash = contentHash(sourceOf(message));
  const stored = getTranslation(messageId, locale, hash);
  if (stored !== null) {
    if (sent().get(`${messageId}|${locale}`) !== hash) {
      publishTranslation(campaign.id, messageId, locale, hash, stored);
    }
    return;
  }
  if (!storyTranslationOf(campaign).active) {
    return;
  }
  const key = `${messageId}|${locale}|${hash}`;
  let work = making().get(key);
  if (!work) {
    work = makeTranslation(campaign, message, locale, hash).finally(() => making().delete(key));
    making().set(key, work);
  }
  await work;
}

// Asks the model, stores what it answers and tells the table. The message is
// read again once the model has answered: one edited, rerolled or taken back
// meanwhile is not sent the words it no longer says.
async function makeTranslation(campaign: Campaign, message: CampaignMessage, locale: Locale, hash: string): Promise<void> {
  const messageId = message.id;
  publishEphemeral(campaign.id, "message_translating", { messageId, locale, state: "working" });
  const translated = await translate(campaign, sourceOf(hiddenFromSeat(campaign.id, false, message)), {
    target: locale,
    from: message.original ? localeName(message.original.locale) : targetName({ table: campaign.gameSettings.tableLanguage }),
    kind: message.authorType === "player" ? "player" : "narration",
    // On the storyteller's own machine a translation waits for a turn's
    // calls, as any upkeep does.
    background: await helperSharesLocalNarrator(campaign.settings),
    timeoutMs: NARRATION_TIMEOUT_MS,
    attempts: ATTEMPTS,
    kept: (spokenWordsOf([message]).get(messageId) ?? []).map((line) => line.shown),
  });
  const now = getCampaignMessage(messageId);
  if (!now || contentHash(sourceOf(now)) !== hash) {
    return;
  }
  const key = `${messageId}|${locale}|${hash}`;
  if (translated === null) {
    remember(failed(), key, Date.now(), 2_000);
    publishEphemeral(campaign.id, "message_translating", { messageId, locale, state: "failed" });
    return;
  }
  failed().delete(key);
  saveTranslation(messageId, locale, hash, translated);
  publishTranslation(campaign.id, messageId, locale, hash, translated);
}

function queue(campaignId: string, locale: Locale, jobs: readonly Job[]) {
  const key = `${campaignId}|${locale}`;
  const lane: Lane = lanes().get(key) ?? { waiting: [], at: null, running: false };
  lanes().set(key, lane);
  for (const job of jobs) {
    lane.waiting = lane.waiting.filter((entry) => entry.messageId !== job.messageId);
    lane.waiting.push(job);
  }
  if (!lane.running) {
    lane.running = true;
    void run(key, lane, locale);
  }
}

// What is being told now goes ahead of the story so far.
async function run(key: string, lane: Lane, locale: Locale) {
  for (;;) {
    const at = Math.max(0, lane.waiting.findIndex((job) => job.live));
    const [job] = lane.waiting.splice(at, 1);
    if (!job) {
      lanes().delete(key);
      return;
    }
    lane.at = job.messageId;
    try {
      await translateMessage(job.messageId, locale);
    } catch (error) {
      console.error("[translation] a message could not be translated", error);
    }
  }
}

// The messages on their way in one language, for a page that loads while they
// are: the events that said so went before it.
export function translationsUnderWay(campaignId: string, locale: Locale | null): string[] {
  const lane = locale ? lanes().get(`${campaignId}|${locale}`) : undefined;
  return lane ? [...(lane.at ? [lane.at] : []), ...lane.waiting.map((job) => job.messageId)] : [];
}

// Every message event of every campaign passes here (src/lib/events.ts), so
// a table that reads one language is let go after one small read.
export function onMessageEvent(campaignId: string, type: string, payload: unknown) {
  if (type !== "message_added" && type !== "message_updated") {
    return;
  }
  const message = (payload as { message?: CampaignMessage } | null)?.message;
  if (!message?.id || !isStoryText(message)) {
    return;
  }
  const campaign = storyReaders(campaignId).size ? getCampaignById(campaignId) : null;
  if (!campaign) {
    return;
  }
  // The author reads their own words, so a line is not put into a language
  // only they read.
  const readers = onlineUserIds(campaignId).filter((userId) => message.authorType !== "player" || userId !== message.userId);
  const { active } = storyTranslationOf(campaign);
  for (const locale of storyLanguages(campaignId, campaign.gameSettings.tableLanguage, readers)) {
    const key = `${message.id}|${locale}`;
    if (owed(message, locale) && !(type === "message_updated" && sent().get(key) === contentHash(sourceOf(message)))) {
      // Screens let go of a translation whose words changed, so going back to
      // the earlier take sends its own again.
      sent().delete(key);
      if (active) {
        publishEphemeral(campaignId, "message_translating", { messageId: message.id, locale, state: "working" });
      }
      queue(campaignId, locale, [{ messageId: message.id, live: true }]);
    }
  }
}

globalThis.__odmStoryTranslationHook = (campaignId, type, payload) => {
  try {
    onMessageEvent(campaignId, type, payload);
  } catch (error) {
    // The message itself is stored and sent; only its translation is not.
    console.error("[translation] a message event could not be read", error);
  }
};

// A page of the transcript as one reader is sent it: each message with its
// translation into their language, where there is one.
export function withTranslations(messages: readonly CampaignMessage[], locale: Locale | null): CampaignMessage[] {
  if (!locale || !messages.length) {
    return [...messages];
  }
  const stored = translationsOf(messages.map((message) => message.id), locale);
  return messages.map((message) => {
    const content = owed(message, locale) ? stored.get(`${message.id}|${contentHash(sourceOf(message))}`) : undefined;
    return content === undefined ? message : { ...message, translation: { locale, content } };
  });
}

function failedLately(message: CampaignMessage, locale: Locale): boolean {
  const at = failed().get(`${message.id}|${locale}|${contentHash(sourceOf(message))}`);
  return at !== undefined && Date.now() - at < FAILED_REST_MS;
}

// The newest of the story so far, for someone who sits down or a language
// the host has just said yes to. Newest first: it is what they read first.
// `reader` is one person's page: their own lines are left out of it.
export function translateRecent(campaignId: string, locales: readonly Locale[], reader?: string): void {
  const recent = locales.length ? listRecentMessages(campaignId, 40).filter((message) => !reader || message.userId !== reader) : [];
  for (const locale of locales) {
    // The newest ones first, and only then which of them are missing: taken
    // the other way round, each reload reached ten further back.
    const newest = recent.filter((message) => owed(message, locale)).slice(-BACKLOG);
    const missing = withTranslations(newest, locale)
      .filter((message) => !message.translation && !failedLately(message, locale))
      .reverse();
    if (missing.length) {
      queue(campaignId, locale, missing.map((message) => ({ messageId: message.id, live: false })));
    }
  }
}

// One message a reader asked for by hand: an older one, or one that failed.
// Waits for it, and says whether it came.
export async function translateNow(message: CampaignMessage, locale: Locale): Promise<string | null> {
  const stored = () => getTranslation(message.id, locale, contentHash(sourceOf(message)));
  if (stored() === null) {
    await translateMessage(message.id, locale);
  }
  return stored();
}

// ---- a player's own line ----

// The line as the table reads it, and the player's own words when those are
// another language's. A line in the table's language, or one that could not
// be translated in time, is posted as typed. Never called with the words a
// Hand card wrote: those are the server's own sentence.
export async function lineForTable(
  campaign: Campaign,
  userId: string,
  text: string,
): Promise<{ content: string; original: CampaignMessage["original"] | null }> {
  const typed = { content: text, original: null };
  const { tableLanguage } = campaign.gameSettings;
  const reader = storyReaders(campaign.id).get(userId);
  const locale = reader ? storyLocaleFor(reader, tableLanguage) : null;
  const written = locale ? wroteIn(text, locale, tableLanguage) : "table";
  if (!locale || written === "table" || !storyTranslationOf(campaign).active) {
    return typed;
  }
  const key = `${campaign.id}|${locale}|${tableLanguage}|${contentHash(text)}`;
  const held = translatedLines().get(key);
  if (held) {
    return held;
  }
  const translated = await translate(campaign, text, {
    target: null,
    from: written === "reader" ? localeName(locale) : null,
    kind: "player",
    background: false,
    timeoutMs: LINE_TIMEOUT_MS,
    attempts: 1,
  });
  if (translated === null) {
    return typed;
  }
  // Returned as it was: it was already the table's language.
  const line = translated.trim() === text.trim() ? typed : { content: translated, original: { content: text, locale } };
  remember(translatedLines(), key, line, 200);
  return line;
}
