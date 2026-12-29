import { createHash } from "node:crypto";
import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { parseJson } from "@/lib/db/core";
import { getActiveEncounter } from "@/lib/db/encounters";
import { insertFact, listActiveFacts, setFactStatus } from "@/lib/db/facts";
import { listOpenItemProposals } from "@/lib/db/item-proposals";
import { getSheetById } from "@/lib/db/sheets";
import { contentName } from "@/lib/content/names";
import { localeOfTableLanguage } from "@/lib/i18n/locale";
import { readerSystem } from "@/lib/dm/claims-logic";
import { collectExchanges, type GuardMessage } from "@/lib/dm/engine-boundary";
import { gearKindOf } from "@/lib/dm/gear-hands";
import { treasureCalls } from "@/lib/dm/hoard";
import { lootLookedOnly } from "@/lib/dm/player-word";
import { askReader, lastReaderOpening } from "@/lib/dm/reader-call";
import { normalizeSubject } from "@/lib/dm/fact-logic";
import {
  ITEM_NOTE,
  ITEM_NOTES_PER_EXCHANGE,
  engineItemCall,
  foundCoin,
  foundThing,
  isProvision,
  isUsedUp,
  itemNote,
  itemNoteSubject,
  itemMoves,
  tradeHalves,
  unrecordedItems,
  wordsName,
  wordsNameHead,
  type EngineItemCall,
  type ItemCall,
} from "@/lib/dm/item-claims-logic";
import { checkItemMoves, itemRequest, needsSecondLook, secondLookAnswer, secondLookRequest, type ItemClaim, needsYes } from "@/lib/dm/item-read-logic";
import { storyThingsText, thingsSpokenOf, type StoryThing } from "@/lib/dm/unsheeted-logic";
import { openActBeats } from "@/lib/dm/waypoint-logic";
import { tickWaypointsFromCalls } from "@/lib/dm/waypoint-tick";
import { exchangeWords, type ExchangeWords } from "@/lib/dm/story-moves";
import { mergedCallText } from "@/lib/dm/tool-merge-logic";
import { publishEphemeral } from "@/lib/events";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { SRD_SKILLS } from "@/lib/srd";
import { purseCopper } from "@/lib/srd/currency";
import { lineNamed } from "@/lib/srd/item-row";
import { isPlainStoryItem } from "@/lib/dm/mutation-math";
import { stripReasoningArtifacts } from "@/lib/story-prompt";

// The database and model half of the item claims (issue 1097; the read's
// words are src/lib/dm/item-read-logic.ts and the rulings
// src/lib/dm/item-claims-logic.ts): the one utility
// call that reads an exchange for hand-offs, which claims stay open against
// the turn's calls and the sheets as they stand, and what the end of a turn
// does about them. Runs where the claims reader runs: the storyteller's turn
// (src/lib/dm/turn.ts) and a connected agent program's narration
// (src/lib/dm/agent-turn.ts), which gets the notes alone. The second look at
// a gain or a payment (standingClaims) is the storyteller's turn's only:
// with no helper model set, a call at an agent program's table starts the
// program once more, and all an untaken thing costs there is a note that
// says to leave it if it did not happen.
//
// A read that fails or answers something unreadable fails open, as the
// claims reader does (src/lib/dm/claims.ts): the passage counts as moving
// nothing, the turn is told as it would have been, and the failure is
// logged, naming the turn and never the text.

// A pack is listed line by line; past this many the rest go unlisted, and a
// thing from them is simply not read (a sheet holds sixty at most).
const LINES_LISTED = 40;

// What each party character carries, by the ref the reader copies: the lines
// a thing can leave. A summoned creature carries nothing of its own.
export function carriedRefs(sheets: readonly CharacterSheet[]): Map<string, { characterId: string; name: string; qty: number; by: string }> {
  const refs = new Map<string, { characterId: string; name: string; qty: number; by: string }>();
  for (const sheet of sheets.filter((entry) => !entry.summon)) {
    for (const line of sheet.equipment.slice(0, LINES_LISTED)) {
      refs.set(`i${refs.size + 1}`, { characterId: sheet.id, name: line.name, qty: line.qty, by: sheet.name });
    }
  }
  return refs;
}

// Whether an exchange is read at all: the table's outcome check on and a
// pack or a purse to move. In a fight the prose names weapons in every line
// and a turn has four calls to spend, so it is read only when a player's own
// words name something they carry that is no weapon, armor or shield (a
// potion drunk, a rope thrown to a friend). The same holds at a table a
// connected agent program narrates: with no helper model set, a read goes
// through the program and starts one (party-split.ts readParting keeps off it
// for the same reason), so it is made only on a player's own word.
//
// `narration`: the passage about to be read. In a fight it is read too when
// it names a story item one of the party carries (a line no list knows: the
// relic, the letter, the key), by its whole name: such a thing is no weapon
// the prose swings in every line, and a climax is where the story uses it
// up. On the arc run of 2026-12-26 a relic "sinks into Osseth's mark ... and
// the mark drinks it" as the last fight ended, and stayed in the pack (F210).
// Never for an agent program's narration, where a read starts the program.
export function itemsReadable(campaign: Campaign, sheets: readonly CharacterSheet[], words: readonly ExchangeWords[], narration = ""): boolean {
  const party = sheets.filter((sheet) => !sheet.summon);
  if (!campaign.gameSettings.narrationGuard || !party.length) {
    return false;
  }
  if (!getActiveEncounter(campaign.id) && campaign.settings.textProvider !== "harness") {
    return true;
  }
  const language = campaign.gameSettings.tableLanguage;
  if (narration && campaign.settings.textProvider !== "harness" && party.some((sheet) => sheet.equipment.some((line) => isPlainStoryItem(line) && wordsName(narration, line.name, language)))) {
    return true;
  }
  const locale = localeOfTableLanguage(language);
  // A potion, a scroll or food is named by its kind alone ("I drink my
  // potion"), and at a French table by the catalog's own name for the line
  // ("ma potion de guérison" for a Potion of Healing): item-claims-logic.ts
  // wordsNameHead. Anything else carried needs its whole name, as before.
  const named = (text: string, line: CharacterSheet["equipment"][number]) => {
    if (wordsName(text, line.name, language)) {
      return true;
    }
    if (!isUsedUp(line)) {
      return false;
    }
    const local = locale === "en" ? line.name : contentName("items", line.srdName ?? line.name, locale);
    return wordsNameHead(text, line.name, language) || (local !== line.name && (wordsName(text, local, language) || wordsNameHead(text, local, language)));
  };
  return words.some((entry) => {
    const sheet = party.find((member) => member.id === entry.characterId);
    return Boolean(sheet?.equipment.some((line) => gearKindOf(line) === "carried" && named(entry.text, line)));
  });
}

const SKILL_IDS = SRD_SKILLS.map((skill) => skill.id);

// The system prompt the read rides (see the head of item-read-logic.ts): the
// claims reader's own, as it last read this table, or as a read that asks no
// speaker and no bond sends it.
function rides(campaignId: string): string {
  return lastReaderOpening(campaignId) ?? readerSystem(SKILL_IDS, false);
}

// Readings kept for a few minutes, a bounded handful: a retried or resumed
// turn reads its kept narration again, and the same request is the same
// answer (src/lib/dm/claims.ts keeps its own the same way).
const READING_TTL_MS = 10 * 60_000;
const READINGS_KEPT = 64;

declare global {
  var __odmItemReadings: Map<string, { at: number; reply: string }> | undefined;
}

function readings() {
  return (globalThis.__odmItemReadings ??= new Map());
}

// The things this exchange speaks of that the plan wants found or a hero's own
// story says they carry, and no sheet holds (unsheeted-logic.ts).
function unsheetedThings(campaign: Campaign, sheets: readonly CharacterSheet[], words: readonly ExchangeWords[], narration: string): StoryThing[] {
  const arc = campaign.storyArc;
  const toFind = arc ? openActBeats(arc).flatMap(({ beat }) => (beat.waypoints ?? []).filter((step) => step.kind === "item" && !step.done).map((step) => step.text)) : [];
  const heroes = sheets
    .filter((sheet) => !sheet.summon)
    .map((sheet) => ({
      name: sheet.name,
      story: [sheet.backstory, sheet.persona?.bond].filter(Boolean).join("\n"),
      carried: sheet.equipment.map((line) => line.name),
      said: words.filter((entry) => entry.characterId === sheet.id).map((entry) => entry.text).join("\n"),
    }));
  return thingsSpokenOf({ toFind, heroes, narration }, campaign.gameSettings.tableLanguage);
}

// One read of a passage of narration for the things and money it moves,
// beside what the players wrote this exchange. The claims that may act, or
// none when nothing could be read.
export async function readItemMoves(
  campaign: Campaign,
  input: {
    // Who is reading, for the log line: a turn id, never text.
    label: string;
    text: string;
    sheets: readonly CharacterSheet[];
    words: readonly ExchangeWords[];
  },
): Promise<ItemClaim[]> {
  if (!input.text.trim()) {
    return [];
  }
  // The packs as they stand: a call of this turn may have changed them.
  const sheets = input.sheets.map((sheet) => getSheetById(sheet.id) ?? sheet);
  const carried = carriedRefs(sheets);
  const party = sheets.filter((sheet) => !sheet.summon).map((sheet) => ({ ref: sheet.id, name: sheet.name }));
  const messages = [
    { role: "system" as const, content: rides(campaign.id) },
    {
      role: "user" as const,
      content: itemRequest(
        { party, carried: [...carried].map(([ref, line]) => ({ ref, name: line.name, qty: line.qty, by: line.by })) },
        input.words.map((entry) => `${entry.name}: ${entry.text}`).join("\n"),
        input.text,
        storyThingsText(unsheetedThings(campaign, sheets, input.words, input.text)),
      ),
    },
  ];
  // The model that read it is part of the request: another backend reads anew.
  // The opening it rode is not: that changes with the turn, never the question.
  const route = campaign.settings;
  const key = createHash("sha1")
    .update(JSON.stringify([campaign.id, route.textProvider, route.customBaseUrl, route.customModel, route.localTextModel, route.utilityProvider, route.utilityBaseUrl, route.utilityModel, messages[1].content]))
    .digest("hex");
  const known = readings().get(key);
  let reply = known && Date.now() - known.at < READING_TTL_MS ? known.reply : null;
  const check = (text: string) =>
    checkItemMoves(stripReasoningArtifacts(text), {
      text: input.text,
      party: new Map(party.map((member) => [member.ref, member.name])),
      carried,
      language: campaign.gameSettings.tableLanguage,
    });
  if (reply === null) {
    reply = await askReader(campaign.settings, messages, { task: "item_moves" }, (text) => check(text) !== null);
    if (reply === null) {
      console.error(`[items] ${input.label}: the reader call failed; the passage counts as moving nothing`);
      return [];
    }
  }
  const claims = check(reply);
  if (!claims) {
    console.error(`[items] ${input.label}: the reader's reply was unreadable; the passage counts as moving nothing`);
    return [];
  }
  // Only a reading that parsed is kept: an unreadable one is worth asking again.
  const kept = readings();
  kept.set(key, { at: Date.now(), reply });
  if (kept.size > READINGS_KEPT) {
    kept.delete(kept.keys().next().value as string);
  }
  if (process.env.DM_DEBUG) {
    console.log(`[dm-debug] items ${input.label}: ${JSON.stringify(claims)}`);
  }
  return claims;
}

// How many open claims one exchange is asked about again; any past them
// stand as they were read.
const SECOND_LOOKS = 4;

declare global {
  var __odmItemLooks: Map<string, { at: number; stands: boolean }> | undefined;
}

function looks() {
  return (globalThis.__odmItemLooks ??= new Map());
}

// The second look (item-read-logic.ts): of the claims that are the
// narrator's to settle, each gain and each amount of money is asked about
// once more on its own, and one the reader then says was not taken or not
// paid is dropped, so a lantern only held out sends nobody back and leaves
// no note. `text` is the narration the claims were read in and `words` what
// the players wrote. A look that fails or answers neither way leaves the
// claim standing, as it stood before there was a second look, except one that
// needs a yes (item-read-logic.ts needsYes). An answer is
// kept by the claim and the words it quoted, so the end of the turn asks
// nothing the turn already asked.
export async function standingClaims(
  campaign: Campaign,
  input: { label: string; text: string; words: readonly ExchangeWords[]; claims: readonly ItemClaim[] },
): Promise<ItemClaim[]> {
  const said = input.words.map((entry) => `${entry.name}: ${entry.text}`).join("\n");
  const route = campaign.settings;
  const stands: ItemClaim[] = [];
  let asked = 0;
  for (const claim of input.claims) {
    // Coin a call paid in another amount was paid: the amounts are what is
    // open, and no look settles those.
    if (!needsSecondLook(claim) || claim.moved !== undefined || !input.text.trim()) {
      stands.push(claim);
      continue;
    }
    const key = createHash("sha1")
      .update(JSON.stringify([campaign.id, route.textProvider, route.customBaseUrl, route.customModel, route.localTextModel, route.utilityProvider, route.utilityBaseUrl, route.utilityModel, claim.character, claim.change, claim.item, claim.qty ?? 1, claim.again ?? false, claim.quote]))
      .digest("hex");
    const known = looks().get(key);
    let answer = known && Date.now() - known.at < READING_TTL_MS ? known.stands : null;
    if (answer === null && asked < SECOND_LOOKS) {
      asked += 1;
      const messages = [
        { role: "system" as const, content: rides(campaign.id) },
        { role: "user" as const, content: secondLookRequest(claim, said, input.text) },
      ];
      const reply = await askReader(campaign.settings, messages, { task: "item_look" }, (text) => secondLookAnswer(stripReasoningArtifacts(text)) !== null);
      answer = reply === null ? null : secondLookAnswer(stripReasoningArtifacts(reply));
      if (answer === null) {
        console.error(`[items] ${input.label}: the second look could not be read; the claim ${needsYes(claim) ? "is dropped" : "stands as it was read"}`);
      } else {
        const kept = looks();
        kept.set(key, { at: Date.now(), stands: answer });
        if (kept.size > READINGS_KEPT) {
          kept.delete(kept.keys().next().value as string);
        }
      }
    }
    if (answer === true) {
      stands.push({ ...claim, confirmed: true });
    } else if (answer !== false && !needsYes(claim)) {
      stands.push(claim);
    } else if (process.env.DM_DEBUG) {
      console.log(`[dm-debug] items ${input.label}: not ${claim.change === "gains" ? "taken" : "paid"}: ${claim.name} ${claim.change} ${claim.item}`);
    }
  }
  return stands;
}

// The turn's calls as the rulings read them: under the names the engine
// reads now, so a call sent by a retired name still counts.
function callsOf(conversation: readonly GuardMessage[]): ItemCall[] {
  return collectExchanges(conversation)
    .filter((exchange) => exchange.name)
    .map((exchange) => {
      const merged = mergedCallText(exchange.name, exchange.arguments || "{}");
      let args: Record<string, unknown> = {};
      try {
        const parsed: unknown = JSON.parse(merged.rawArguments || "{}");
        args = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
      } catch {
        // Arguments that never parsed ran nothing.
      }
      return { name: merged.name, args, result: exchange.result };
    });
}

// How many of a thing a sheet carries.
function heldOf(sheet: CharacterSheet | undefined, item: string): number {
  const line = sheet?.equipment[lineNamed(sheet.equipment, item)];
  return line?.qty ?? 0;
}

export type OpenItems = {
  // What the engine carries out itself, with the call that does it.
  settled: Array<{ claim: ItemClaim; call: EngineItemCall }>;
  // What is the narrator's to settle.
  owed: ItemClaim[];
};

// The item claims no call recorded, split by who settles them, against the
// sheets as they stand now (a thing a call of this very turn already took is
// no longer carried, and is no claim).
export function openItems(
  campaign: Campaign,
  input: {
    turn: (Pick<DmTurn, "conversation" | "createdAt"> & { id?: string }) | null;
    sheets: readonly CharacterSheet[];
    claims: readonly ItemClaim[];
    // The calls of a reply being read, which have not answered yet.
    pending?: readonly ItemCall[];
    // The narration the claims were read in: an amount of coin told is held
    // to what the calls moved (item-claims-logic.ts unrecordedItems).
    told?: string;
  },
): OpenItems {
  const open: OpenItems = { settled: [], owed: [] };
  if (!input.claims.length) {
    return open;
  }
  // What a rest or the road ate is read off the carried line, which says
  // what it is where its name is the table's own.
  const eaten = (claim: ItemClaim) => {
    const pack = getSheetById(claim.character)?.equipment ?? [];
    const line = pack[lineNamed(pack, claim.item)];
    return Boolean(line) && isProvision(line);
  };
  const unrecorded = unrecordedItems(
    input.claims,
    [...callsOf(input.turn?.conversation ?? []), ...(input.turn?.id ? treasureCalls(campaign, input.turn.id) : []), ...(input.pending ?? [])],
    eaten,
    input.told ? { text: input.told, language: campaign.gameSettings.tableLanguage } : null,
  );
  if (!unrecorded.length) {
    return open;
  }
  const said = new Map(exchangeWords(campaign.id, input.sheets, input.turn?.createdAt).map((entry) => [entry.characterId, entry.text]));
  // A buy or a sale told with neither half recorded is the narrator's to
  // settle whole with purchase (item-claims-logic.ts tradeHalves).
  const trade = tradeHalves(unrecorded);
  for (const claim of unrecorded) {
    const sheet = getSheetById(claim.character);
    if (!sheet) {
      continue;
    }
    // Gone from the pack since it was read: whatever took it recorded it.
    if (claim.carried && lineNamed(sheet.equipment, claim.item) < 0) {
      continue;
    }
    // One more of a thing they carried when the turn began: the pack holds
    // more of it now, so whatever put it there (a hoard, a craft, a grant
    // under another name) recorded it.
    if (claim.again && heldOf(sheet, claim.item) > heldOf(input.sheets.find((entry) => entry.id === sheet.id), claim.item)) {
      continue;
    }
    // A purse with nothing in it pays nothing.
    if (claim.copper !== undefined && claim.change !== "gains" && purseCopper(sheet) <= 0) {
      continue;
    }
    const receiver = input.claims.find((other) => other.change === "gains" && other.character !== claim.character && other.copper === undefined && lineNamed([{ name: claim.item }], other.item) >= 0);
    const call = trade.has(claim) ? null : engineItemCall(claim, {
      said: said.get(claim.character) ?? "",
      language: campaign.gameSettings.tableLanguage,
      others: input.sheets.filter((other) => other.id !== claim.character && !other.summon).map((other) => ({ id: other.id, name: other.name })),
      receiverId: receiver?.character ?? null,
      purse: purseCopper(sheet),
    });
    if (call) {
      open.settled.push({ claim, call });
    } else {
      open.owed.push(claim);
    }
  }
  // A thing the engine hands to a party character is their gain too.
  const handed = new Set(open.settled.flatMap(({ call }) => (call.name === "handle_item" ? [`${String(call.args.toCharacterId)}|${String(call.args.item)}`] : [])));
  open.owed = open.owed.filter((claim) => !(claim.change === "gains" && [...handed].some((key) => key.startsWith(`${claim.character}|`) && lineNamed([{ name: key.slice(claim.character.length + 1) }], claim.item) >= 0)));
  return open;
}

// By the subject's first words, as the facts table keeps it (normalized).
function isItemNote(subject: string): boolean {
  return subject.startsWith(`${normalizeSubject(ITEM_NOTE)} `);
}

// A note lasts the one exchange it was written for.
function expireItemNotes(campaignId: string): boolean {
  let changed = false;
  for (const fact of listActiveFacts(campaignId).filter((entry) => isItemNote(entry.subject))) {
    setFactStatus(fact.id, "retired");
    changed = true;
  }
  return changed;
}

// The end of an exchange: last exchange's notes expire; each claim the engine
// may settle is carried out through `run`, the turn's own rails (a model's
// call would take the same road, and it joins the turn's conversation, so a
// turn read again finds it recorded); and what is left, with whatever the
// rules refused, is a note the GM reads next turn. Without `run` (an agent
// program's narration, which the engine does not own) everything open is a
// note.
export async function settleItemClaims(
  campaign: Campaign,
  input: {
    turn: DmTurn | null;
    sheets: readonly CharacterSheet[];
    claims: readonly ItemClaim[];
    run?: (call: EngineItemCall) => Promise<Record<string, unknown>>;
    // The second look at what is the narrator's to settle (standingClaims),
    // where the turn has the narration to ask it of.
    look?: (owed: readonly ItemClaim[]) => Promise<ItemClaim[]>;
    // The narrator was never sent back to its tools for what the turn moved
    // (turn.ts: its tools ran out first): found coin is then the engine's to
    // credit (foundCoin), from an amount `told`, the narration that stands,
    // writes out.
    unasked?: boolean;
    told?: string;
  },
): Promise<{ applied: number; noted: number; unresolved: readonly ItemClaim[]; pendingTransfers: readonly ItemClaim[] }> {
  let changed = expireItemNotes(campaign.id);
  const open = openItems(campaign, input);
  const looked = input.look ? await input.look(open.owed) : open.owed.filter((claim) => !needsYes(claim));
  let applied = 0;
  // A thing that is kept (a waterskin, a journal, a tool: anything not eaten,
  // drunk or read) leaves a pack by the server's own hand only when a second
  // look says the hero has parted with it. Read once, a waterskin offered
  // and set down again was taken from its owner (arc run 2026-12-26, F63).
  // What is used up goes as it always did, with no call more: a ration handed
  // over is issue 1097's own case.
  const kept = (claim: ItemClaim) => {
    const pack = getSheetById(claim.character)?.equipment ?? [];
    const line = pack[lineNamed(pack, claim.item)];
    return claim.change === "gives" && claim.copper === undefined && Boolean(line) && !isUsedUp(line);
  };
  const weighed = open.settled.filter(({ claim }) => kept(claim)).map(({ claim }) => claim);
  const parted = input.look && weighed.length ? await input.look(weighed) : weighed;
  const settled = open.settled.filter(({ claim }) => !weighed.includes(claim) || parted.some((stands) => stands.character === claim.character && stands.item === claim.item && stands.change === claim.change));
  // What a player's own words declared goes first: coin one hero counts out
  // to another is credited below only once it has left the giver's purse.
  const refused: ItemClaim[] = [];
  for (const { claim, call } of settled) {
    const result = input.run ? await input.run(call) : null;
    if (result && typeof result.error !== "string") {
      applied += 1;
    } else {
      refused.push(claim);
    }
  }
  // Coin the story put in a hero's purse, with its amount, that the second
  // look confirmed and the narrator never had a call left to book: Qwen3.6-
  // 35B told a reward of 20 gp and a found purse on a turn's last call,
  // where no tool can be called, and the note it left the next turn went
  // unread (play-test 2026-12-19). Never once the narrator was asked and
  // answered with no tool: it alone may say the coin was only offered. And
  // never while coin another of the party paid or lost in the same exchange
  // is still in their purse: "Arin hands Bela ten gold" is read as Arin's
  // payment and Bela's gain, and crediting the gain alone made ten gold out
  // of nothing.
  // A thing taken is booked the same way (foundThing): the journal a hero
  // carries out of a camp is on their sheet when the turn ends, not in a note
  // that lasts one exchange (arc run 2026-12-28, #65).
  // Nor for words that only counted a purse or looked at something, which the
  // narrator's own modify_gold is refused for (player-word.ts lookedOnly): a
  // count told as coin found is a note for the GM and pays nothing.
  const counted = input.turn !== null && lootLookedOnly(campaign.id, input.turn) !== null;
  const trade = tradeHalves(open.owed);
  const unpaid = (claim: ItemClaim) => [...looked, ...refused].some((other) => other.character !== claim.character && other.copper !== undefined && other.change !== "gains");
  const left: ItemClaim[] = [];
  for (const claim of looked) {
    const sheet = input.unasked && input.run && input.told !== undefined && !counted && !trade.has(claim) && !unpaid(claim) ? getSheetById(claim.character) : null;
    const call = sheet
      ? (foundCoin(claim, { told: input.told ?? "", language: campaign.gameSettings.tableLanguage, purse: purseCopper(sheet) }) ??
        foundThing(claim, input.sheets.flatMap((other) => getSheetById(other.id)?.equipment ?? [])))
      : null;
    const result = call && input.run ? await input.run(call) : null;
    if (call && result && typeof result.error !== "string") {
      applied += 1;
      // The act's step that wanted it found is done, as with the GM's own grant.
      if (call.name === "grant_item") {
        await tickWaypointsFromCalls(campaign.id, [{ name: call.name, rawArguments: JSON.stringify(call.args) }]);
      }
    } else {
      left.push(claim);
    }
  }
  left.push(...refused);
  const byCharacter = new Map<string, ItemClaim[]>();
  for (const claim of left) {
    const known = byCharacter.get(claim.character);
    if (known) {
      known.push(claim);
    } else if (byCharacter.size < ITEM_NOTES_PER_EXCHANGE) {
      byCharacter.set(claim.character, [claim]);
    }
  }
  for (const claims of byCharacter.values()) {
    insertFact({ campaignId: campaign.id, category: "party", subject: itemNoteSubject(claims[0].name), fact: itemNote(claims), knownBy: "dm", source: "manual" });
    changed = true;
  }
  if (changed) {
    publishEphemeral(campaign.id, "facts_updated", {});
  }
  if (applied || byCharacter.size) {
    console.warn(`[items] turn ${input.turn?.id ?? "(none)"}: the server carried out ${applied} hand-off(s) the story showed and left ${byCharacter.size} note(s) for the GM`);
  }
  // An offer can be valid without the player having taken it. Reuse the
  // validated claims and normalized item moves, but only match the same
  // character and named item against a still open offer from this turn.
  const offered = campaign.gameSettings.inventoryApprovals && input.turn && input.claims.length
    ? itemMoves(listOpenItemProposals(campaign.id)
      .filter((proposal) => proposal.turnId === input.turn?.id && (proposal.toolName === "grant_item" || proposal.toolName === "remove_item"))
      .map((proposal) => ({ name: proposal.toolName, args: { ...parseJson<Record<string, unknown>>(proposal.argsJson, {}) }, result: { ok: true } })))
    : [];
  const pendingTransfers = input.claims.filter((claim) =>
    claim.copper === undefined && offered.some((move) =>
      move.who === claim.character && move.way === (claim.change === "gains" ? "in" : "out") && !move.money && move.item !== undefined
      && lineNamed([{ name: move.item }], claim.item) >= 0));
  return { applied, noted: byCharacter.size, unresolved: left, pendingTransfers };
}
