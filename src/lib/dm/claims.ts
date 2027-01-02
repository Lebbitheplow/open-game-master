import { createHash } from "node:crypto";
import { z } from "zod";
import { getCampaignById, type Campaign } from "@/lib/db/campaigns";
import { aiPlaysSheet, commanderOf } from "@/lib/dm/companion-command";
import { conscienceOn, consciousCompanions } from "@/lib/dm/conscience";
import { getActiveEncounter, listEnemies, orderEntryId } from "@/lib/db/encounters";
import { budgetApplies } from "@/lib/dm/action-budget";
import { listCastNpcs, npcNamedIn } from "@/lib/db/npcs";
import { underEpithet } from "@/lib/dm/entity-logic";
import { listFactions } from "@/lib/db/factions";
import { listRecentMessages } from "@/lib/db/messages";
import { listRollsSince } from "@/lib/db/rolls";
import { getSheetById } from "@/lib/db/sheets";
import { grappledBy } from "@/lib/dm/drag";
import { justRested } from "@/lib/db/clock";
import { turnClockMinutes } from "@/lib/db/clock-moves";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { playerWord, sentMeanwhile, wordsThisTurn } from "@/lib/dm/player-word";
import type { DmTurn } from "@/lib/db/dm-turns";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { askReader, noteReaderOpening } from "@/lib/dm/reader-call";
import { stripReasoningArtifacts } from "@/lib/story-prompt";
import { SRD_SKILLS } from "@/lib/srd";
import spellManifest from "@/lib/srd/manifest/spells.json";
import {
  collectExchanges,
  guardOutcomes,
  normalizeSpellName,
  type EarlierSwing,
  type GuardMessage,
  type LiveState,
  type ResolvedOutcomes,
  passedTime,
} from "@/lib/dm/engine-boundary";
import { hasQuotedLine, type Speaker } from "@/lib/dm/speech";
import { soundsLikeCombatResult, textKey, words } from "@/lib/language/text-logic";
import { turnEndInWords } from "@/lib/dm/turn-end-words-logic";
import { mergedCallText } from "@/lib/dm/tool-merge-logic";
import { bondRefs, exchangeWords, type ExchangeWords } from "@/lib/dm/story-moves";
import { namedPeople } from "@/lib/dm/story-moves-logic";
import {
  checkClaims,
  claimKindsFor,
  shortRefs,
  englishEndsTurn,
  englishKeepsTurn,
  englishOnlyDeclares,
  namedSpeakers,
  parseReaderReply,
  readerSystem,
  renderReaderInput,
  type ClaimKind,
  type NarrationClaim,
  type PartRead,
  type ReaderGate,
  type RitualReadingHint,
} from "@/lib/dm/claims-logic";
import { ABSENT_WORDS, ABSENT_WORDS_LONG, type Absent } from "@/lib/dm/presence-logic";
import { FAITH_KINDS, faithKindsFor, type FaithContext, type FaithKind } from "@/lib/dm/story-faith-logic";

// The claims reader's rim: one utility-model call that reads a passage of
// narration, in any language, into the claims src/lib/dm/claims-logic.ts
// checks and src/lib/dm/engine-boundary.ts rules on. Made outside any
// transaction, and only when the gate found something to ask.
//
// A reader that fails or answers something unreadable fails open: the
// passage counts as claiming nothing, so the turn is persisted as it would
// have been, the way a retrieval with no embedder never breaks a turn. It is
// never silent: the failure is logged, naming the turn and never the text
// (PRIVACY: narration is story text; only DM_DEBUG logs it).

type ManifestSpell = { n: string; l: number; a?: string[] };

let leveled: Set<string> | null = null;

// Every leveled spell in the bundled spell checklist, with its aliases,
// normalized the way the guard compares names. Cantrips are left out:
// casting one spends nothing, so a missing tool call proves nothing.
export function leveledSpellNames(): ReadonlySet<string> {
  leveled ??= new Set(
    (spellManifest as { spells: ManifestSpell[] }).spells
      .filter((spell) => spell.l >= 1)
      .flatMap((spell) => [spell.n, ...(spell.a ?? [])])
      .map(normalizeSpellName)
      .filter((name) => name.length >= 3),
  );
  return leveled;
}

// The running fight's enemies as they stand now, after every call this
// turn made: what a tool-less kill or a refused attack is checked against.
// The swings the server rolled since the GM's last narration was stored: the
// enemies it played itself when their turn was skipped (encounter-tools.ts
// advanceAfterTurn), after the story they belong to was already told. Telling
// one now is telling what happened: the Curator's slam on Isk, 23 damage by the
// table note above the turn, was sent back twice as a blow nobody rolled (full
// arc run 2026-12-28).
function swingsSinceTold(campaignId: string, encounter: NonNullable<ReturnType<typeof getActiveEncounter>>): EarlierSwing[] {
  const told = listRecentMessages(campaignId, 40).findLast((message) => message.authorType === "dm");
  const since = told && told.createdAt > encounter.createdAt ? told.createdAt : encounter.createdAt;
  const enemies = new Map(listEnemies(encounter.id).map((enemy) => [enemy.id, enemy.displayName]));
  const thrown = listRollsSince(campaignId, since).flatMap((roll) => {
    const target = roll.targetEnemyId ? enemies.get(roll.targetEnemyId) : roll.characterId ? getSheetById(roll.characterId)?.name : undefined;
    return target && roll.attacker?.kind === "enemy" && (roll.kind === "attack" || roll.kind === "damage") ? [{ roll, target, by: roll.attacker.name }] : [];
  });
  // An enemy's attack row holds no verdict: it hit when its damage follows.
  return thrown.map((swing, at) => {
    const next = thrown[at + 1];
    const hit = swing.roll.kind === "damage" || (next?.roll.kind === "damage" && next.by === swing.by && next.target === swing.target);
    return { target: swing.target, by: swing.by, hit, ...(swing.roll.kind === "damage" ? { damage: swing.roll.total } : {}) };
  });
}

// What a foe told as held, frozen or asleep may be (engine-boundary.ts
// foesHeldInWords).
const HELD_CONDITIONS = ["paralyzed", "stunned", "unconscious", "asleep", "restrained", "grappled", "charmed", "incapacitated", "petrified", "dazed", "slowed"];

export function liveStateFor(campaignId: string): LiveState | null {
  const encounter = getActiveEncounter(campaignId);
  if (!encounter) {
    return null;
  }
  // The swings the acting combatant's turn already rolled; a budget left
  // from an earlier turn says nothing about this one.
  const current = encounter.orderReady ? encounter.order[encounter.turnIndex] : undefined;
  const struck = current && budgetApplies(encounter.turnBudget, orderEntryId(current), encounter.round) ? encounter.turnBudget.struck : undefined;
  const untold = swingsSinceTold(campaignId, encounter);
  // Who of the party holds a foe in a grapple, for a grapple the prose
  // breaks with no escape rolled (engine-boundary.ts brokenGrapples).
  const holders = encounter.order.flatMap((entry) => (entry.kind === "pc" && entry.characterId ? [{ id: entry.characterId, name: entry.name }] : []));
  return {
    enemies: listEnemies(encounter.id).map((enemy) => {
      const holder = holders.find((entry) => grappledBy(enemy, entry.id));
      return {
        id: enemy.id,
        name: enemy.displayName,
        hp: enemy.currentHp,
        maxHp: enemy.maxHp,
        status: enemy.status,
        ...(HELD_CONDITIONS.some((name) => enemy.conditions.some((condition) => isConditionNamed(condition, name))) ? { bound: true } : {}),
        ...(holder ? { heldBy: holder.name } : {}),
      };
    }),
    ...(struck?.length || untold.length ? { struck: [...(struck ?? []), ...untold] } : {}),
    // The party's fighters, so a blow the prose lands on one of them is
    // checked like a blow on an enemy (engine-boundary.ts unrolledBlowOn).
    // With their hit points, so a drop the prose alone tells of one of them
    // is ruled as an enemy's is (ruleClaims). A wild shape's hit points are
    // the form's, not the sheet's: none are given for it.
    party: encounter.order.flatMap((entry) => {
      if (entry.kind !== "pc" || !entry.characterId) {
        return [];
      }
      const sheet = getSheetById(entry.characterId);
      const vitals = sheet && !sheet.wildShape ? { hp: sheet.currentHp, out: sheet.conditions.some((condition) => isConditionNamed(condition, "unconscious")) } : {};
      return [{ id: entry.characterId, name: entry.name, ...vitals }];
    }),
  };
}

// The player's character whose turn the narration may end by handing it on
// (the turn_over claim): the fight's pointer rests on them, their player's
// word has come in since the DM last spoke, and no call of this DM turn
// ended it. The default local models wrote "It is now Bram's turn" and left
// the pointer where it was, so Bram's player was refused and the next words
// went to the same character (the skirmish smoke, 2026-10-20). A companion's
// turn is the model's to play whole, unless a player commands it. Null when
// no such turn waits.
//
// Two turns a narration cannot end, whatever it reads as (issues 1099 and
// 1101). One is a turn whose only word from its player came in while this DM
// turn was already running: a card queued during the fight's opening was not
// in the prompt, so nothing of this narration answers it. The other is the
// first turn of a fight this DM turn opened, when no call has resolved
// anything for its character since: the narration that announces the order
// ("Jason (12) > The Sentry (12). It is your turn.") was read as handing the
// turn on, the player's turn ended before they had one, and the enemies
// went.
export function turnOverFor(campaignId: string, turn: Pick<DmTurn, "id" | "resolvedCharacterIds" | "createdAt" | "conversation">): string | null {
  const encounter = getActiveEncounter(campaignId);
  if (!encounter || !encounter.orderReady || encounter.kind === "scene") {
    return null;
  }
  const current = encounter.order[encounter.turnIndex];
  if (current?.kind !== "pc" || !current.characterId || turn.resolvedCharacterIds.includes(current.characterId)) {
    return null;
  }
  const sheet = getSheetById(current.characterId);
  if (!sheet || aiPlaysSheet(getCampaignById(campaignId), sheet)) {
    return null;
  }
  if (encounter.createdAt >= turn.createdAt && !ruledFor(turn.conversation, sheet, OPENS_NO_TURN)) {
    return null;
  }
  // A third (issue 1103): their player sent another move while this DM turn
  // was running. The narration read the move before it and not this one, so
  // the next reply answers it on a turn that is still theirs.
  if (sentMeanwhile(campaignId, sheet.id, turn.id)) {
    return null;
  }
  // A player who chose to stay put and do nothing may have the turn handed
  // on; words from before the fight, or a question, end nothing.
  const word = playerWord(campaignId, sheet.id, turn.createdAt);
  return word.declares || word.why === "held" ? sheet.id : null;
}

// The calls that rule on nothing a character does with a turn of their own:
// a roll asked of them before the fight or for its order.
const OPENS_NO_TURN: ReadonlySet<string> = new Set(["request_roll", "group_check"]);

// Whether this DM turn ruled on something the character did: a call that
// names them ran and answered, as a result or a refusal (a swing out of
// reach, a walk with no movement left). Asking them a question is no ruling.
export function ruledFor(conversation: readonly GuardMessage[], sheet: Pick<CharacterSheet, "id" | "name">, except: ReadonlySet<string> = new Set()): boolean {
  return collectExchanges(conversation).some((exchange) => {
    if (!exchange.result || exchange.name === "request_player_input" || except.has(exchange.name)) {
      return false;
    }
    try {
      // Under the names the call ran by: an older name (a walk's tokenName)
      // names the character all the same.
      const args = JSON.parse(mergedCallText(exchange.name, exchange.arguments || "{}").rawArguments || "{}") as Record<string, unknown>;
      // move_token names its walker by name or id.
      const walker = typeof args.token === "string" ? args.token : "";
      return args.characterId === sheet.id || args.casterId === sheet.id || args.casterCharacterId === sheet.id || args.healerId === sheet.id || walker === sheet.id || (walker !== "" && textKey(walker) === textKey(sheet.name));
    } catch {
      return false;
    }
  });
}

// Whether this DM turn asked the character for their answer with
// request_player_input: the character, or for a companion a player commands,
// that player's own character. The GM is then waiting on them, so a narration
// read as handing their turn on does not end it (issue 761: the GM asked
// whether the fighter used the last step, and the turn passed before the
// player could answer).
export function askedThisTurn(
  campaign: Campaign,
  conversation: readonly GuardMessage[],
  sheets: readonly CharacterSheet[],
  characterId: string,
): boolean {
  const sheet = sheets.find((entry) => entry.id === characterId);
  const commander = sheet?.isCompanion ? commanderOf(campaign, sheet) : null;
  const askable = new Set([characterId, ...(commander ? sheets.filter((entry) => entry.userId === commander && !entry.isCompanion).map((entry) => entry.id) : [])]);
  return collectExchanges(conversation).some((exchange) => {
    if (exchange.name !== "request_player_input") {
      return false;
    }
    try {
      const args = JSON.parse(exchange.arguments || "{}") as { characterIds?: unknown };
      return Array.isArray(args.characterIds) && args.characterIds.some((id) => typeof id === "string" && askable.has(id));
    } catch {
      return false;
    }
  });
}

// Whether the player's own words end the turn the fight still waits on
// ("I close in and attack it, then I end my turn"), once the DM ruled on what
// they did (ruledFor). gpt-oss-20b answered that line by asking what they do
// next, and the next player's words went to the same character (the skirmish
// smoke, 2026-10-20). Read like the narration, in any language; one reader
// call, made only for a turn that would otherwise stay open.
export async function readTurnEndInWords(
  campaign: Campaign,
  sheets: readonly CharacterSheet[],
  turn: Pick<DmTurn, "id" | "conversation">,
  characterId: string,
): Promise<boolean> {
  const text = wordsThisTurn(campaign.id, characterId);
  if (!text.trim()) {
    return false;
  }
  const english = campaign.gameSettings.tableLanguage === "english";
  // German, French and Spanish by their plain phrasings (turn-end-words-logic.ts),
  // the reader for anything they leave open.
  const decided = english ? null : turnEndInWords(text, campaign.gameSettings.tableLanguage);
  if (decided !== null) {
    return decided;
  }
  const walker = sheets.find((sheet) => sheet.id === characterId);
  if (english) {
    if (englishEndsTurn(text, walker ? [walker.name, words(walker.name)[0] ?? ""] : [])) {
      return true;
    }
    if (englishKeepsTurn(text)) {
      return false;
    }
  }
  const claims = await readClaims(campaign, {
    label: `turn ${turn.id}`,
    text,
    kinds: ["turn_over"],
    outcomes: guardOutcomes(turn.conversation, null, campaign.gameSettings.tableLanguage),
    sheets,
    heading: "Player's words",
  });
  return claims.some((claim) => claim.kind === "turn_over" && !(english && englishOnlyDeclares(claim.quote)));
}

// What the guard can rule on, from engine state alone: the part of the
// reader's gate shared by the turn loop's reads and the end-of-turn guard.
export function guardGate(
  campaign: Campaign,
  outcomes: ResolvedOutcomes,
  sheets: readonly CharacterSheet[],
): Pick<ReaderGate, "guard" | "attacks" | "fight" | "creatures" | "numbers" | "party" | "deeds" | "bonds"> {
  return {
    guard: campaign.gameSettings.narrationGuard,
    attacks: outcomes.attacks.size > 0,
    fight: Boolean(outcomes.liveFight),
    creatures: outcomes.creatures.size > 0,
    numbers: outcomes.numbers.size > 0 || Boolean(outcomes.liveFight),
    party: sheets.length > 0,
    // Read in the same call as the rest, never one of its own (issue 503).
    // A faction or a god is moved by a deed done to its people or by its
    // worshipper (faction-deeds.ts), so a table with one reads deeds too: a
    // storyteller that narrated freeing a faction's captives and recorded
    // nothing left its standing where it was (live run, 2026-12-21).
    deeds: (conscienceOn(campaign) && consciousCompanions(sheets).length > 0) || (campaign.kind !== "workshop" && sheets.length > 0 && listFactions(campaign.id).length > 0),
    // The same (issue 641); readClaims drops it from a passage that names
    // nobody it could be about.
    bonds: campaign.gameSettings.relationships !== "off" && sheets.length > 0,
  };
}

const SKILL_IDS = SRD_SKILLS.map((skill) => skill.id);

// Everyone who may speak a line at this table, by the ref the reader copies:
// the cast (src/lib/dm/cast.ts wholeCast), the party, the
// fight's creatures, the NPCs the reply being read registers, whose row does
// not exist yet, and the story plan's cast still in play, who has no row until
// the narrator registers them (both id-less speakers, resolved by name when
// the message is written: src/lib/dm/speech-lines.ts). The plan's cast is
// listed because the narrator brings them on stage by name, as GAME STATE
// names them, without always calling set_npc first: Captain Mira's lines
// went to nobody (issue 1027). Aliases and the gender field ride along for
// the reading of person-written text.
export function speakerRoster(
  campaignId: string,
  sheets: readonly CharacterSheet[],
  creatures: ReadonlyMap<string, string> = new Map(),
  registering: readonly string[] = [],
  planned: Campaign["storyArc"] = null,
): Map<string, Speaker> {
  const roster = new Map<string, Speaker>();
  // A companion's own row stands behind its sheet, which speaks for them.
  const npcs = listCastNpcs(campaignId).filter((npc) => !npc.archived);
  for (const npc of npcs) {
    roster.set(npc.id, { kind: "npc", id: npc.id, name: npc.name, aliases: npc.aliases, gender: npc.gender });
  }
  const taken = new Set(npcs.map((npc) => textKey(npc.name)));
  for (const sheet of sheets) {
    if (!sheet.summon && !taken.has(textKey(sheet.name))) {
      roster.set(sheet.id, { kind: "pc", id: sheet.id, name: sheet.name, gender: sheet.gender });
    }
  }
  for (const [ref, display] of creatures) {
    roster.set(ref, { kind: "monster", id: "", name: display });
  }
  for (const name of registering) {
    if (!taken.has(textKey(name))) {
      roster.set(`new:${name}`, { kind: "npc", id: "", name });
      taken.add(textKey(name));
    }
  }
  // A party character answers to their sheet, never to a planned row.
  for (const sheet of sheets) {
    taken.add(textKey(sheet.name));
  }
  for (const entry of planned?.cast ?? []) {
    if (entry.status === "gone" || !entry.name.trim() || taken.has(textKey(entry.name))) {
      continue;
    }
    // A planned person the table already tracks, under an alias or under
    // their name with a title beside it (db/npcs.ts npcNamedIn), is that
    // person: the planned name rides as another name of theirs. Listed as a
    // speaker of their own, "Ferryman Corl" was given the tracked Corl's
    // lines and registered as a second person (arc run 2026-12-26, F207).
    // So is a second entry of the plan for a person it already has (arc run
    // 2026-12-28, #79): "Hessa Thorn of the Cartography Guild" beside "Hessa
    // Thorn", or a role that opens with who they turned out to be ("The
    // Curator, revealed as ..."). Two people with one short word between
    // them, and the reader could give neither of them a line.
    const tracked = npcNamedIn(npcs, entry.name, entry.role) ?? npcNamedIn(npcs, revealedAs(entry.role));
    const known = tracked ? roster.get(tracked.id) : plannedTwin(roster, entry.name, entry.role);
    if (known) {
      known.aliases = [...(known.aliases ?? []), entry.name.trim()];
    } else {
      roster.set(`plan:${entry.id}`, { kind: "npc", id: "", name: entry.name.trim() });
    }
    taken.add(textKey(entry.name));
  }
  return roster;
}

// The name a planned role opens with, before its first comma; "" when it has
// none. Only a name the table or the plan already has counts for anything.
function revealedAs(role: string): string {
  return role.includes(",") ? role.split(",")[0].trim() : "";
}

function plannedTwin(roster: ReadonlyMap<string, Speaker>, name: string, role: string): Speaker | undefined {
  const twins = [...roster].filter(([ref, one]) => ref.startsWith("plan:") && (underEpithet(name, one.name) || underEpithet(one.name, name) || (revealedAs(role) !== "" && textKey(revealedAs(role)) === textKey(one.name))));
  return twins.length === 1 ? twins[0][1] : undefined;
}

// Whom of those elsewhere a passage names outside its quoted lines.
export function absentNamed(text: string, absent: readonly Absent[]): Absent[] {
  if (!absent.length) {
    return [];
  }
  const named = namedSpeakers(text, new Map(absent.map((one) => [one.id, { kind: one.kind === "party" ? "pc" : "npc", id: one.id, name: one.name, aliases: one.aliases } satisfies Speaker])));
  return absent.filter((one) => named.has(one.id));
}

// The sentences of a passage that name one of them.
function wordsNaming(text: string, one: Absent): string[] {
  return (text.match(/[^.!?\n]+[.!?]*["”»’']*/gu) ?? [])
    .map((sentence) => sentence.trim())
    .filter((sentence) => absentNamed(sentence, [one]).length > 0)
    .slice(0, ABSENT_WORDS)
    .map((sentence) => sentence.slice(0, ABSENT_WORDS_LONG));
}

// Readings kept for a few minutes, a bounded handful (see readClaims).
const READING_TTL_MS = 10 * 60_000;
const READINGS_KEPT = 64;

declare global {
  var __odmReaderReplies: Map<string, { at: number; reply: string }> | undefined;
}

function readings() {
  return (globalThis.__odmReaderReplies ??= new Map());
}

function rememberedReading(key: string): string | null {
  const known = readings().get(key);
  return known && Date.now() - known.at < READING_TTL_MS ? known.reply : null;
}

function rememberReading(key: string, reply: string) {
  const map = readings();
  map.set(key, { at: Date.now(), reply });
  if (map.size > READINGS_KEPT) {
    map.delete(map.keys().next().value as string);
  }
}

export async function readClaims(
  campaign: Campaign,
  input: {
    // Who is reading, for the log line: a turn id, never text.
    label: string;
    text: string;
    kinds: readonly ClaimKind[];
    outcomes: ResolvedOutcomes;
    sheets: readonly CharacterSheet[];
    // NPC names the reply being read registers (set_npc), for a speaker
    // claim on their first line.
    registering?: readonly string[];
    // A player's own words rather than narration (readTurnEndInWords).
    heading?: "Player's words";
    // Told when the reader failed or its reply was unreadable, so the
    // narration guard can say "unread" rather than "quiet" (issue #460):
    // either way the passage counts as claiming nothing.
    onUnread?: () => void;
    // The players' words this exchange, read for a bond beside the
    // narration (issue 641, src/lib/dm/story-moves.ts exchangeWords).
    words?: readonly ExchangeWords[];
    ritual?: RitualReadingHint;
    // Where the map has the party, for an arrival (issue 1315).
    location?: string;
    // The party character the narration's "you" means (readMissedDeeds).
    you?: string;
    // The checks and the questions the passage is held to (story-faith.ts).
    faith?: FaithContext;
    // Whom the record has elsewhere (presence.ts), for a passage that has one
    // of them in the scene.
    absent?: readonly Absent[];
  },
): Promise<NarrationClaim[]> {
  if (!input.kinds.length || !input.text.trim()) {
    return [];
  }
  const creatures = new Map<string, string>();
  for (const [ref, fact] of [...input.outcomes.creatures, ...input.outcomes.attacks]) {
    creatures.set(ref, fact.display);
  }
  const party = new Map(input.sheets.map((sheet) => [sheet.id, sheet.name]));
  // In a running fight the party's fighters are creatures a blow can land on
  // (issue 931): listed beside the enemies under the key the guard gives
  // them, and a hit or a miss the reader files under a party ref is moved to
  // that key. Kept out of the speakers, who already hold them as themselves.
  const fighters = input.outcomes.party ?? new Map<string, { id: string; display: string }>();
  const targets = new Map(creatures);
  const partyKeys = new Map<string, string>();
  for (const [key, member] of fighters) {
    if (!targets.has(key)) {
      targets.set(key, member.display);
    }
    partyKeys.set(member.id, key);
    partyKeys.set(key, key);
  }
  // Only the party's: a cast claim names a party character.
  const spent = input.outcomes.spends
    .flatMap((spend) => {
      const by = party.get(spend.characterId);
      return by === undefined ? [] : [{ ...spend, by }];
    })
    .map((spend, index) => ({ ...spend, ref: `s${index + 1}` }));
  const speakers = input.kinds.includes("speaker")
    ? speakerRoster(campaign.id, input.sheets, creatures, input.registering, campaign.storyArc)
    : new Map<string, Speaker>();
  // The listed people the passage names: the only refs offered. Who speaks is
  // asked of a passage that names none of them too, so long as it quotes
  // someone, for a name the narrator gave a newcomer it never registered
  // (issue 1027).
  const named = namedSpeakers(input.text, speakers);
  // A bond only of a passage that names someone tracked (issue 641).
  const bonds = input.kinds.includes("bond") ? bondRefs(campaign, input.sheets, input.text, input.words ?? [], Boolean(input.outcomes.liveFight)) : null;
  const faithAsked = faithKindsFor(input.faith);
  const missing = input.kinds.includes("present") ? absentNamed(input.text, input.absent ?? []) : [];
  const kinds = input.kinds.filter(
    (kind) =>
      (kind !== "present" || missing.length > 0) &&
      (kind !== "speaker" || named.size > 0 || hasQuotedLine(input.text)) &&
      (kind !== "bond" || bonds !== null) &&
      (kind !== "arrived" || Boolean(input.location)) &&
      (!(FAITH_KINDS as readonly string[]).includes(kind) || faithAsked.includes(kind as FaithKind)),
  );
  if (!kinds.length) {
    return [];
  }
  const refs = shortRefs(party.keys(), [...named.keys(), ...missing.map((one) => one.id)]);
  const reading = [
    {
      role: "system" as const,
      content: readerSystem(SKILL_IDS, kinds.includes("speaker"), kinds.length > 1, bonds?.mode ?? null, kinds.includes("settled"), kinds.includes("arrived"), kinds.includes("elapsed"), faithAsked.filter((kind) => kinds.includes(kind)), kinds.includes("present")),
    },
    {
      role: "user" as const,
      content: renderReaderInput(
        kinds,
        {
          creatures: [...targets].map(([ref, display]) => ({ ref, display })),
          party: [...party].map(([id, name]) => ({ ref: refs.of(id), name })),
          speakers: [...named].map(([id, speaker]) => ({ ref: refs.of(id), name: speaker.name, aliases: speaker.aliases })),
          spent,
          people: bonds ? [...bonds.people].map(([ref, name]) => ({ ref, name })) : [],
          location: input.location,
          absent: missing.map((one) => ({ ref: refs.of(one.id), name: one.name, place: one.place, words: wordsNaming(input.text, one) })),
          ...(input.faith ? { checks: input.faith.checks, questions: input.faith.questions, before: input.faith.before } : {}),
          ...(input.you && party.has(input.you) ? { you: { ref: refs.of(input.you), name: party.get(input.you) as string } } : {}),
        },
        input.text,
        input.heading,
        bonds?.words ?? "",
        input.ritual ? { ...input.ritual, casterId: refs.of(input.ritual.casterId) } : undefined,
      ),
    },
  ];
  // The same passage read for the same things against the same grounding is
  // answered from the last reading (a retried or resumed turn reads its kept
  // narration again); the key is the whole request, so any change reads anew
  // (the context audit's F10).
  // The model that read it is part of the request: another backend reads anew.
  const route = campaign.settings;
  const key = createHash("sha1")
    .update(
      JSON.stringify([
        campaign.id,
        route.textProvider,
        route.customBaseUrl,
        route.customModel,
        route.localTextModel,
        route.utilityProvider,
        route.utilityBaseUrl,
        route.utilityModel,
        reading,
      ]),
    )
    .digest("hex");
  let reply = rememberedReading(key);
  if (reply === null) {
    noteReaderOpening(campaign.id, reading[0].content);
    reply = await askReader(campaign.settings, reading, { task: "claims" }, (text) => parseReaderReply(stripReasoningArtifacts(text)) !== null);
    if (reply === null) {
      console.error(`[claims] ${input.label}: the reader call failed; the passage counts as claiming nothing`);
      input.onUnread?.();
      return [];
    }
  }
  const raw = parseReaderReply(stripReasoningArtifacts(reply));
  // Only a reading that parsed is kept: an unreadable one is worth asking again.
  if (raw) {
    rememberReading(key, reply);
  }
  if (!raw) {
    console.error(`[claims] ${input.label}: the reader's reply was unreadable; the passage counts as claiming nothing`);
    input.onUnread?.();
    return [];
  }
  const claims = checkClaims(refs.expand(raw), {
    kinds,
    text: input.text,
    attackRefs: new Set(input.outcomes.attacks.keys()),
    creatureRefs: new Set(input.outcomes.creatures.keys()),
    party,
    ...(partyKeys.size ? { partyKeys } : {}),
    leveledSpells: leveledSpellNames(),
    normalizeSpell: normalizeSpellName,
    skills: new Set(SKILL_IDS),
    spent: new Map(spent.map((spend) => [spend.ref, spend.characterId])),
    speakers: named,
    ...(bonds ? { companions: bonds.companions, people: bonds.people, words: input.words ?? [] } : {}),
    ...(input.location ? { location: input.location } : {}),
    ...(missing.length ? { absent: new Map(missing.map((one) => [one.id, one.name])) } : {}),
    ...(input.faith ? { faith: input.faith } : {}),
  });
  if (process.env.DM_DEBUG) {
    console.log(`[dm-debug] claims ${input.label}: asked ${kinds.join(",")}; ${JSON.stringify(claims)}`);
  }
  return claims;
}

const namedSchema = z.object({ name: z.string().trim().min(1).max(80) });

// The names a reply's set_npc and add_companion calls register. The reply is
// read before its tools run, so without them a newcomer's first line would
// find nobody to belong to.
export function registeringNames(calls: ReadonlyArray<{ name: string; rawArguments: string }>): string[] {
  return calls.flatMap((call) => {
    if (call.name !== "set_npc" && call.name !== "add_companion") {
      return [];
    }
    let args: unknown;
    try {
      args = JSON.parse(call.rawArguments || "{}");
    } catch {
      // A model's malformed arguments: its tool call fails on its own.
      return [];
    }
    const parsed = namedSchema.safeParse(args);
    return parsed.success ? [parsed.data.name] : [];
  });
}

// One read of a reply's prose, asking only what this moment of the turn
// could act on, who speaks its quoted lines, and which of its sentences are
// the narrator's asides, which never reach the table.
export async function readReply(
  campaign: Campaign,
  sheets: readonly CharacterSheet[],
  turn: Pick<DmTurn, "id" | "conversation" | "resolvedCharacterIds" | "createdAt">,
  text: string,
  // attempts: the turn can still send the narrator back to roll a deed its
  // prose settled with no check (turn.ts, issue 1226). arrival: where the map
  // has the party, while the turn can still send the narrator back to
  // move_party for an arrival its prose told with no move (issue 1315).
  // clock: the turn can still send it back to take_rest or pass_time for a
  // rest or hours its prose told with no clock. hours: or for far more hours
  // than its clock did pass (time-short-logic.ts).
  // endNudged: the one correction for a fight the prose ended is spent
  // (turn.ts, issue 1316).
  // fleeNudged: the same for a foe the prose ran off.
  state: {
    inEncounter: boolean;
    encounterNudged: boolean;
    endNudged?: boolean;
    fleeNudged?: boolean;
    damageNudged: boolean;
    registering: readonly string[];
    attempts?: boolean;
    ritual?: RitualReadingHint;
    arrival?: string;
    clock?: boolean;
    hours?: boolean;
    faith?: FaithContext;
    // Whom the record has elsewhere (presence.ts absentThrough).
    absent?: readonly Absent[];
  },
): Promise<PartRead & { outcomes: ResolvedOutcomes }> {
  const outcomes = guardOutcomes(turn.conversation, liveStateFor(campaign.id), campaign.gameSettings.tableLanguage);
  const kinds = claimKindsFor({
    ...guardGate(campaign, outcomes, sheets),
    rollAsk: true,
    fightStart: !state.inEncounter && !state.encounterNudged,
    fightEnd: state.inEncounter && !state.endNudged,
    foesFlee: state.inEncounter && !state.fleeNudged,
    unrolled: !state.damageNudged && !outcomes.damageNumbers.length,
    speech: hasQuotedLine(text),
    aside: true,
    turnOver: Boolean(turnOverFor(campaign.id, turn)),
    attempts: !state.inEncounter && Boolean(state.attempts),
    arrival: !state.inEncounter && Boolean(state.arrival),
    clock: !state.inEncounter && Boolean(state.clock),
    hours: !state.inEncounter && Boolean(state.hours),
    faith: !state.inEncounter && Boolean(state.faith),
    presence: absentNamed(text, state.absent ?? []).length > 0,
  });
  let unread = false;
  const claims = await readClaims(campaign, {
    label: `turn ${turn.id}`,
    text,
    kinds,
    outcomes,
    sheets,
    registering: state.registering,
    ritual: state.ritual,
    location: state.arrival,
    onUnread: () => {
      unread = true;
    },
    ...(state.faith ? { faith: state.faith } : {}),
    ...(state.absent ? { absent: state.absent } : {}),
    ...(kinds.includes("bond") ? { words: exchangeWords(campaign.id, sheets, turn.createdAt) } : {}),
  });
  // The wide read can miss an otherwise explicit hit in a busy exchange.
  // Give the same reader a narrow second pass only for possible combat
  // claimed hits with no recorded success and no hit/miss in the first pass.
  if (state.inEncounter && kinds.includes("hit") && ![...outcomes.attacks.values()].some((attack) => attack.anyHit)
      && !claims.some((claim) => claim.kind === "hit" || claim.kind === "miss")) {
    const sentences = text.split(/(?<=[.!?])\s+/u);
    const index = sentences.findIndex((sentence) => soundsLikeCombatResult(sentence, campaign.gameSettings.tableLanguage));
    if (index >= 0) {
      // Keep the preceding sentence so references like "it" still have a target.
      const passage = sentences.slice(Math.max(0, index - 1), index + 1).join(" ");
      const blow = await readClaims(campaign, { label: `turn ${turn.id}`, text: passage, kinds: ["hit", "miss"], outcomes, sheets });
      claims.push(...blow);
    }
  }
  if (!unread) {
    const words = kinds.includes("deed") ? exchangeWords(campaign.id, sheets, turn.createdAt) : [];
    claims.push(...(await readMissedDeeds(campaign, sheets, { label: `turn ${turn.id}`, text, kinds, claims, outcomes, words })));
  }
  return { kinds, claims, outcomes, ...(unread ? { unread: true } : {}) };
}

// Whether the passage or the players' words this exchange name a tracked NPC
// who belongs to a faction: someone a deed moves a faction's standing through
// (faction-deeds.ts).
export function namesFactionMember(campaignId: string, text: string, words: readonly ExchangeWords[]): boolean {
  const members = new Map<string, Speaker>(
    listCastNpcs(campaignId)
      .filter((npc) => !npc.archived && npc.factionId)
      .map((npc) => [npc.id, { kind: "npc", id: npc.id, name: npc.name, aliases: npc.aliases }]),
  );
  return members.size > 0 && namedPeople(`${words.map((entry) => entry.text).join("\n")}\n${text}`, members).size > 0;
}

// A deed read on its own, once the wide read found none, where a faction's
// member is named. Among a turn's other kinds (cast, roll_ask, aside, speaker,
// deed, bond...) gpt-oss-20b walked the list, stopped at the quoted line and
// wrote "Aria's actions but not a claim": freeing two captive members of the
// Reed Court was read as nothing on every read, so standing never moved
// (live run 2026-12-21). Asked for deeds alone, the same model filed
// freed_captives on every read, in a few seconds, once it was told who
// "you" is: the narration said "you grab the gags that bind Ferryman Tull
// and Mira", the party had two heroes, and the rule to leave an unclear
// "you" out won on every read. Only where a named member can make the deed
// count, so other tables make no call more.
export async function readMissedDeeds(
  campaign: Campaign,
  sheets: readonly CharacterSheet[],
  input: { label: string; text: string; kinds: readonly ClaimKind[]; claims: readonly NarrationClaim[]; outcomes: ResolvedOutcomes; words: readonly ExchangeWords[] },
): Promise<NarrationClaim[]> {
  if (!input.kinds.includes("deed") || input.kinds.length === 1 || input.claims.some((claim) => claim.kind === "deed")) {
    return [];
  }
  if (!namesFactionMember(campaign.id, input.text, input.words)) {
    return [];
  }
  const players = sheets.filter((sheet) => !sheet.isCompanion && !sheet.summon).map((sheet) => sheet.id);
  const wrote = [...new Set(input.words.map((entry) => entry.characterId))].filter((id) => players.includes(id));
  return readClaims(campaign, { label: input.label, text: input.text, kinds: ["deed"], outcomes: input.outcomes, sheets, ...(wrote.length === 1 ? { you: wrote[0] } : {}) });
}

// The turn passed no hour on the clock, by a tool or otherwise, and the
// party is not waking from a rest the clock has not moved on from: a rest or
// hours told over it would be the prose's alone.
export function clockStood(campaignId: string, sheets: readonly CharacterSheet[], turn: Pick<DmTurn, "id" | "conversation">): boolean {
  return !passedTime(turn.conversation) && turnClockMinutes(campaignId, turn.id) < 60 && !sheets.some((sheet) => justRested(campaignId, sheet.id));
}

// The narrator's asides in prose no reply read covers and that goes to the
// table as it is: the forced final call's and the rescue's after it
// (src/lib/dm/turn.ts), a reroll's take (renarrate.ts) and a continuation
// (continue-scene.ts). Asides are asked, since nothing else found there
// could still run; and, for a take or a continuation of a turn that moved no
// clock, the rests and hours it tells, which have no tools to make them
// (claims-logic.ts withoutUntoldTime).
export async function readAsides(
  campaign: Campaign,
  sheets: readonly CharacterSheet[],
  turn: Pick<DmTurn, "id" | "conversation">,
  text: string,
  heldToClock = false,
  // Whom a take or a continuation may not have in the scene (presence.ts).
  absent: readonly Absent[] = [],
): Promise<NarrationClaim[]> {
  const clock = heldToClock && clockStood(campaign.id, sheets, turn);
  return readClaims(campaign, {
    label: `turn ${turn.id}`,
    text,
    kinds: [...(clock ? (["aside", "rested", "elapsed"] as const) : (["aside"] as const)), ...(absentNamed(text, absent).length ? (["present"] as const) : [])],
    absent,
    outcomes: guardOutcomes(turn.conversation, liveStateFor(campaign.id), campaign.gameSettings.tableLanguage),
    sheets,
  });
}
