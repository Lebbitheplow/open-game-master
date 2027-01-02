import { keptThroughRewrite, numbersIn } from "@/lib/dm/draft-keep-logic";
import { withLanguage } from "@/lib/dm/table-language-logic";
import { noteTurnCall, turnCallOptions } from "@/lib/dm/turn-fit";
import { buildLinePrompt } from "@/lib/dm/safety-logic";
import { lineViolations } from "@/lib/dm/safety-lines-logic";
import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getLatestEndedEncounter } from "@/lib/db/encounters";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { requestDmMessage } from "@/lib/dm/model";
import { extractStoryText } from "@/lib/story-prompt";
import { stripToolText } from "@/lib/dm/tool-text";
import {
  brokenGrapples,
  foesHeldInWords,
  buildCorrectionPrompt,
  fightStartOwed,
  guardOutcomes,
  movedParty,
  ruleClaims,
  type Contradiction,
  type ResolvedOutcomes,
} from "@/lib/dm/engine-boundary";
import { claimKindsFor, cutKeepingEnough, englishOwnTurn, withoutSentences, type ClaimKind, type NarrationClaim, type PartRead, type RitualReadingHint } from "@/lib/dm/claims-logic";
import { enoughLeft, withoutOrphans } from "@/lib/dm/quote-logic";
import { hasQuotedLine, spokenClaim, type SpokenLine } from "@/lib/dm/speech";
import { castInWords } from "@/lib/dm/cast-words-logic";
import { contentName } from "@/lib/content/names";
import { localeOfTableLanguage } from "@/lib/i18n/locale";
import type { TableLanguage } from "@/lib/schemas/game-settings-options";
import { absentNamed, guardGate, liveStateFor, readClaims, readMissedDeeds, turnOverFor } from "@/lib/dm/claims";
import { exchangeWords } from "@/lib/dm/story-moves";
import { storyFaith } from "@/lib/dm/story-faith";
import { FAITH_KINDS, type FaithClaim } from "@/lib/dm/story-faith-logic";
import { lostBrackets } from "@/lib/language/spoken-words";
import { namesPlaceBeyond, noteUnmovedArrival, strayArrival } from "@/lib/dm/arrival-told";
import { absentThrough, settlePresence } from "@/lib/dm/presence";
import { partingOwed } from "@/lib/dm/party-split";
import { getCurrentLocation } from "@/lib/db/locations";
import type { GuardKind, GuardOutcome, GuardReport } from "@/lib/narrator-quality";

// The DB/model rim of the engine-boundary guard. The ruling lives in
// dm/engine-boundary.ts (pure) and the reading in dm/claims.ts; this file
// only decides what to do about a detection, and its answer is deliberately
// small: ask the model to fix its own prose, once.
//
// That one call is held in reserve outside the turn's four-call budget. The
// turns most likely to contradict their results are the busy ones (an
// attack, the extra attack, end_turn and the enemies), and those are exactly
// the turns that end with the budget spent; a guard that could only log
// there would miss the turns it exists for.
//
// Never touches mechanical state. The dice, the hit points, and the slots
// already resolved through their tools before the narration existed; a
// contradiction is a prose bug, so only prose is ever changed. When the
// rewrite is no better, the original narration stands and the contradiction
// is logged rather than papered over.
//
// Its reads also say who speaks each quoted line of the narration that
// stands, which the turn stores with the message (src/lib/dm/speech.ts).

// The claim kinds the guard rules on for this turn, from engine state alone.
export function guardKinds(
  campaign: Campaign,
  outcomes: ResolvedOutcomes,
  sheets: readonly CharacterSheet[],
): ClaimKind[] {
  return claimKindsFor({
    ...guardGate(campaign, outcomes, sheets),
    rollAsk: false,
    fightStart: false,
    unrolled: false,
    speech: false,
  });
}

// Whether a fight closed while this turn ran: the one that ended last, by
// when its row was closed (encounter-tools.ts handleEndEncounter reads it the
// same way).
export function foughtThisTurn(campaignId: string, turn: Pick<DmTurn, "createdAt">): boolean {
  const ended = getLatestEndedEncounter(campaignId);
  return Boolean(ended && ended.updatedAt >= turn.createdAt);
}

// What the narration contradicts, who speaks its quoted lines, and whose
// waiting turn it hands on (claims.ts turnOverFor): the claims already read
// with each part (the turn loop reads every reply it keeps), plus one read
// of the parts no read covered, ruled against the turn's outcomes and the
// encounter as it now stands.
async function readNarration(
  campaign: Campaign,
  turn: DmTurn,
  sheets: readonly CharacterSheet[],
  parts: readonly string[],
  partReads: ReadonlyMap<string, PartRead>,
  ritual?: RitualReadingHint,
): Promise<{ contradictions: Contradiction[]; lines: SpokenLine[]; keptQuotes: string[]; deeds: DeedClaim[]; bonds: BondClaim[]; fight: FightClaim[]; arrival: ArrivalClaim | null; misplaced: string[]; faith: FaithClaim[]; postsRead: boolean; unread: boolean }> {
  const outcomes = guardOutcomes(turn.conversation, liveStateFor(campaign.id), campaign.gameSettings.tableLanguage);
  const kinds = guardKinds(campaign, outcomes, sheets);
  const waiting = turnOverFor(campaign.id, turn);
  // While a fight runs, whether the narration that stands ends it or takes a
  // foe out of it, guard or no guard: the turn carries out what it told when
  // no call was left to make it (issue 1316, src/lib/dm/fight-told.ts).
  // Out of one, whether it starts a fight the turn could no longer start
  // (engine-boundary.ts fightStartOwed): the next turn's GM reads a note.
  // Never of a turn whose own fight is over: its blows were told while it
  // ran, in passages read then for the fight's kinds, so each was read a
  // second time here, and "the goblin lunges at him" left a note to start
  // the fight the party had just won.
  const fightKinds: ClaimKind[] = outcomes.liveFight ? ["fight_end", "flees"] : !foughtThisTurn(campaign.id, turn) && fightStartOwed(turn.conversation) ? ["fight_start"] : [];
  const asked: ClaimKind[] = [...kinds, ...fightKinds, ...(waiting ? (["turn_over"] as const) : [])];
  // Whom the record has elsewhere, and which of them a part names
  // (presence.ts). Not while a fight runs, whose own absentees are its own.
  const absent = outcomes.liveFight ? [] : absentThrough(campaign, turn.id, sheets);
  const wanted = (part: string): ClaimKind[] => [...asked, ...(hasQuotedLine(part) ? (["speaker"] as const) : []), ...(absentNamed(part, absent).length ? (["present"] as const) : [])];
  // A part read before this turn's outcomes gave the guard more to check (an
  // attack resolved after its prose was read) was never asked those kinds,
  // so it is read again with all of them, and that read replaces its own.
  const covered = (part: string) => {
    const read = partReads.get(part);
    return read && wanted(part).every((kind) => read.kinds.includes(kind)) ? read : null;
  };
  const known = parts.flatMap((part) => covered(part)?.claims ?? []);
  const unread = parts.filter((part) => !covered(part));
  // A reading that failed, here or when the part was read in the loop,
  // checked nothing: with kinds to rule on, the guard says so (issue #460).
  let failedRead = parts.some((part) => covered(part)?.unread);
  const words = exchangeWords(campaign.id, sheets, turn.createdAt);
  // What the dice and the posts say of a passage is asked where a reading is
  // made anyway, never for a reading of its own: every reply of the loop was
  // asked it, and the turn's last reply is read here for who speaks in it.
  const asking = unread.flatMap(wanted);
  const last = parts[parts.length - 1];
  const faith = asking.length && !outcomes.liveFight ? storyFaith(campaign, sheets, turn, { before: parts.slice(0, parts.indexOf(unread[0])).join("\n\n"), whole: unread.includes(last) }) : undefined;
  const readKinds = [...new Set([...asking, ...(faith ? FAITH_KINDS : [])])];
  let readFailed = false;
  const read = await readClaims(campaign, {
    label: `turn ${turn.id}`,
    text: unread.join("\n\n"),
    kinds: readKinds,
    outcomes,
    sheets,
    onUnread: () => {
      readFailed = true;
      failedRead = true;
    },
    words,
    ritual,
    absent,
    ...(faith ? { faith } : {}),
  });
  // A deed the wide read missed where a faction's member is named, as the
  // loop's reads do (claims.ts readMissedDeeds).
  if (!readFailed) {
    read.push(...(await readMissedDeeds(campaign, sheets, { label: `turn ${turn.id}`, text: unread.join("\n\n"), kinds: readKinds, claims: read, outcomes, words })));
  }
  // An arrival told with nothing moving the party, on the parts no read in
  // the loop was asked it of: the turn's last reply, which no correction can
  // follow, and what was told after the one correction was spent. One narrow
  // read, made only then; the next turn's GM reads a note for it
  // (arrival-told.ts). Never in a fight, and beside a move only where another
  // place on record is named. A party split up is read as well: its scene has
  // a place of its own, which is the map's current one, and with no reading
  // here one half of a party was told into another town (a player's report,
  // 2027-01-02).
  const here = !outcomes.liveFight && !partingOwed(campaign) ? getCurrentLocation(campaign.id)?.name : undefined;
  const moved = movedParty(turn.conversation);
  const unreadForArrival = here ? parts.filter((part) => !partReads.get(part)?.kinds.includes("arrived") && (!moved || namesPlaceBeyond(campaign.id, part))) : [];
  const arrivals = [
    ...parts.flatMap((part) => partReads.get(part)?.claims ?? []),
    ...(unreadForArrival.length ? await readClaims(campaign, { label: `turn ${turn.id}`, text: unreadForArrival.join("\n\n"), kinds: ["arrived"], outcomes, sheets, location: here }) : []),
  ];
  // Words that tell the waiting character the turn is theirs ("It is your
  // turn.") hand nothing on and stay in the story (claims-logic.ts
  // englishOwnTurn).
  const waitingName = waiting ? (sheets.find((sheet) => sheet.id === waiting)?.name ?? "") : "";
  const english = campaign.gameSettings.tableLanguage === "english";
  const claims = [...known, ...read].filter((claim) => !(claim.kind === "turn_over" && english && englishOwnTurn(claim.quote, waitingName)));
  const lastRead = covered(last);
  const lastClaims = lastRead ? lastRead.claims : read;
  // turnOverFor only names a player-controlled turn: an AI handoff is not
  // a decision for that player, even when their last attack has resolved.
  // The actual end-turn tools/control and the player's own words are handled
  // by the engine; narration is only checked and corrected here.
  return {
    contradictions: [
      ...ruleClaims(
        claims.filter((claim) => claim.kind !== "deed" && claim.kind !== "unanswered" && kinds.includes(claim.kind)),
        outcomes,
      ),
      // A grapple the prose breaks while the board holds it: read from the
      // words, since the reader has no claim for it.
      ...(campaign.gameSettings.narrationGuard ? [brokenGrapples, foesHeldInWords].flatMap((read) => read(parts.join("\n\n"), liveStateFor(campaign.id), campaign.gameSettings.tableLanguage)) : []),
    ],
    lines: claims.flatMap((claim) => (claim.kind === "speaker" ? [spokenClaim(claim)] : [])),
    keptQuotes: waiting ? claims.flatMap((claim) => (claim.kind === "turn_over" ? [claim.quote] : [])) : [],
    // A deed is no contradiction: the turn notes the ones nothing recorded
    // (src/lib/dm/deed-claims.ts).
    deeds: claims.flatMap((claim) => (claim.kind === "deed" ? [claim] : [])),
    fight: claims.flatMap((claim) => (claim.kind === "fight_end" || claim.kind === "flees" || (claim.kind === "fight_start" && fightKinds.includes("fight_start")) ? [claim] : [])),
    // And the romantic moves and kindnesses (src/lib/dm/story-moves-settle.ts).
    bonds: claims.flatMap((claim) => (claim.kind === "bond" ? [claim] : [])),
    arrival: here ? strayArrival(campaign.id, arrivals, moved) : null,
    // Somebody of the party told where they are not, whom only a move brings.
    misplaced: failedRead ? [] : settlePresence(campaign, turn.id, claims, absentNamed(parts.join("\n\n"), absent)),
    // A question is passed over by the whole telling, so only the reading of its
    // last passage says so, with what was told before it in view.
    faith: [...claims.filter((claim) => claim.kind === "check"), ...lastClaims.filter((claim) => claim.kind === "unanswered")],
    postsRead: lastRead ? !lastRead.unread && lastRead.kinds.includes("question") : !readFailed && faith !== undefined,
    unread: failedRead && kinds.length > 0,
  };
}

// Whether a cast the reader filed is told in no word of casting, nor of the
// spell's own name in English or as the table's language prints it
// (cast-words-logic.ts): such a passage casts nothing, for the storyteller's
// narration and for an agent program's (agent-turn.ts).
export function castUntold(campaign: Campaign, entry: Contradiction): boolean {
  const named = entry.cast?.spell ?? "";
  const language = campaign.gameSettings.tableLanguage;
  return entry.kind === "spell" && castInWords(entry.clause, named, language, named ? contentName("spells", named, localeOfTableLanguage(language)) : "") === false;
}

// A false handoff must not be persisted even when it was all the model
// wrote. Finalization still shows the real rolls/results when prose is empty.
function cutHandOff(turn: DmTurn, quotes: readonly string[]): void {
  if (!quotes.length) {
    return;
  }
  // A claim may quote the whole answer: the table still gets it, less the
  // hand-off's own sentence, never an empty reply (claims-logic.ts
  // cutKeepingEnough).
  const cut = cutKeepingEnough(turn.narrationParts, quotes);
  if (!cut) {
    return;
  }
  if (cut.how !== "all") {
    console.warn(`[engine-boundary] turn ${turn.id}: the hand-off claim quoted most of the answer; ${cut.how === "last" ? "cut only its last sentence" : "kept the narration whole"}`);
  }
  turn.narrationParts.length = 0;
  turn.narrationParts.push(...cut.parts);
}

// What the server did with a spell the prose cast for nothing (castSlotless):
// cast it, rolling something the narration must now follow or not, or
// refused it with the rules' reason. `owed`: the player asked for it and the
// server could not tell how to cast it (at whom), so the story must not have it.
export type SlotlessCast = { rolled: boolean; ritual?: boolean } | { refused: string } | { owed: true };

// What the guard leaves the turn: who speaks the narration's lines, and
// the deeds it shows a party character commit (issue 503), which the
// turn holds against the relationship_beat calls it made. And what the
// guard itself did, for the turn's narrator quality row (issue #460,
// src/lib/narrator-quality.ts GuardOutcome), rather than only a log line.
// And what it told of the fight: an end, or a foe gone from it (issue 1316).
// And where it does not keep to the dice and the posts (story-faith-logic.ts);
// `postsRead`: a reading was asked which questions it passes over.
export type GuardedNarration = { spoken: SpokenLine[]; deeds: DeedClaim[]; bonds?: BondClaim[]; fight?: FightClaim[]; faith?: FaithClaim[]; postsRead?: boolean; guard: GuardReport };

// The contradiction kinds found, and a line crossed, by name only.
function kindsOf(contradictions: readonly Contradiction[], crossed: readonly string[]): GuardKind[] {
  const kinds = new Set<GuardKind>(contradictions.map((entry) => entry.kind));
  if (crossed.length) {
    kinds.add("line");
  }
  return [...kinds];
}

type DeedClaim = Extract<NarrationClaim, { kind: "deed" }>;
type ArrivalClaim = Extract<NarrationClaim, { kind: "arrived" }>;
type FightClaim = Extract<NarrationClaim, { kind: "fight_start" | "fight_end" | "flees" }>;
type BondClaim = Extract<NarrationClaim, { kind: "bond" }>;

// When the rewrite cannot be used, the sentences that contradict the results
// are cut from what the table reads instead: a hit written on a miss, a blow
// nobody rolled, a death that did not happen. A small model's rewrite often
// kept the claim (Qwen3.6-35B at Q2 landed a club on a character whose
// attacker was out of reach, and kept it when asked to fix it). Cut only when
// enough of the story is left to read; otherwise the original stands, as
// before.
function cutContradictions(turn: DmTurn, contradictions: ReadonlyArray<Pick<Contradiction, "clause">>, summary: string): void {
  const quotes = contradictions.map((entry) => entry.clause).filter(Boolean);
  if (!quotes.length) {
    return;
  }
  const before = turn.narrationParts.join("\n\n").trim();
  const parts = turn.narrationParts.map((part) => withoutOrphans(part, withoutSentences(part, quotes)).trim()).filter(Boolean);
  const after = parts.join("\n\n");
  if (after === before || !enoughLeft(before, after)) {
    return;
  }
  turn.narrationParts.length = 0;
  turn.narrationParts.push(...parts);
  console.warn(`[engine-boundary] turn ${turn.id}: cut the sentences the correction left contradicting (${summary})`);
}

// One of the party told where they are not (presence.ts). No call of its own
// for it: the turn's one correction has said where they are, or the turn had
// no call left to say it in.
function cutMisplaced(turn: DmTurn, quotes: readonly string[]): void {
  cutContradictions(turn, quotes.map((clause) => ({ clause })), "one of the party told in two places");
}

// How long the turn's model calls may have taken before a rewrite is only made
// when a cut cannot do its work. The table's reply should take at most about a
// minute; a rewrite begun after this runs past it. Only the calls count: the
// turn also waits on the players' own dice.
export const REWRITE_BUDGET_MS = 30_000;

export function rewriteFits(turn: Pick<DmTurn, "contextTrace">): boolean {
  const worked = (turn.contextTrace?.calls ?? []).reduce((sum, call) => sum + (call.durationMs ?? 0), 0);
  return worked <= REWRITE_BUDGET_MS;
}

// The narration with every contradiction cut out of it, or null when a cut
// does not mend it: a contradiction that quotes no sentence of it (a card
// that goes back to its player), one the cut does not find, or less than half
// the story left.
function cutWhole(turn: DmTurn, contradictions: readonly Contradiction[]): string[] | null {
  const before = turn.narrationParts.join("\n\n").trim();
  if (contradictions.some((entry) => !entry.clause || withoutSentences(before, [entry.clause]) === withoutSentences(before, []))) {
    return null;
  }
  const quotes = contradictions.map((entry) => entry.clause);
  const parts = turn.narrationParts.map((part) => withoutOrphans(part, withoutSentences(part, quotes)).trim()).filter(Boolean);
  return parts.join("\n\n").length * 2 >= before.length ? parts : null;
}

// When no rewrite got rid of a line the table drew, the sentences that cross
// it are cut, as far as any of the story is left. They stood before.
function cutCrossed(turn: DmTurn, lines: string[], language: TableLanguage): void {
  const parts = turn.narrationParts
    .map((part) => withoutSentences(part, (part.match(/[^.!?\n]+[.!?]*/g) ?? []).filter((sentence) => lineViolations(sentence, lines, language).length > 0)).trim())
    .filter(Boolean);
  if (parts.length && parts.join("\n\n") !== turn.narrationParts.join("\n\n").trim()) {
    turn.narrationParts.length = 0;
    turn.narrationParts.push(...parts);
    console.warn(`[engine-boundary] turn ${turn.id}: cut the sentences that crossed a line the table drew`);
  }
}

export async function enforceEngineBoundary(
  campaign: Campaign,
  turn: DmTurn,
  sheets: readonly CharacterSheet[],
  // What each kept reply was read for, by its persisted text.
  partReads: ReadonlyMap<string, PartRead>,
  // The tools the turn's calls were sent, kept in the rewrite's prompt so a
  // local narrator's cache holds (src/lib/dm/turn-context.ts proseOnlyTools).
  tools: readonly unknown[] = [],
  // The cards from the Hand no call carried out, which go back to their
  // players (issue 570, intent-logic.ts returnedCardNote): the story must not
  // tell them happening. Asked whatever the prose says, with the check on.
  returned: readonly string[] = [],
  // Casts a spell the prose cast with nothing behind it, when its caster's
  // player asked for it and their words fix the call (issue 570,
  // src/lib/dm/turn.ts castSlotless): what the engine answered, or null to
  // write it out of the story as before.
  castSlotless?: (cast: NonNullable<Contradiction["cast"]>) => Promise<SlotlessCast | null>,
  ritual?: RitualReadingHint,
): Promise<GuardedNarration> {
  if (!turn.narrationParts.join("\n\n").trim()) {
    noteUnmovedArrival(campaign, turn, null);
    return { spoken: [], deeds: [], guard: { outcome: "none", kinds: [] } };
  }
  // A line crossed is refused the same way a hit written on a miss is
  // (docs/vtt-parity-implementation-plan.md 9.1), whether or not the
  // outcome check is on: safety is not a setting.
  const lines = campaign.gameSettings.safety?.lines ?? [];
  const read = await readNarration(campaign, turn, sheets, turn.narrationParts, partReads, ritual);
  const { lines: spoken, deeds, bonds, unread } = read;
  noteUnmovedArrival(campaign, turn, read.arrival);
  cutHandOff(turn, read.keptQuotes);
  cutMisplaced(turn, read.misplaced);
  // What the table will read, and what a rewrite is asked to mend.
  const narration = turn.narrationParts.join("\n\n").trim();
  const crossed = lineViolations(narration, lines, campaign.gameSettings.tableLanguage);
  const found = kindsOf([...read.contradictions, ...(campaign.gameSettings.narrationGuard ? returned.map(() => ({ kind: "card" as const, detail: "", clause: "" })) : [])], crossed);
  const kept = (outcome: GuardOutcome): GuardedNarration => ({ spoken, deeds, bonds, fight: read.fight, faith: read.faith, postsRead: read.postsRead, guard: { outcome, kinds: found } });
  // A spell the prose cast with nothing behind it, which its player asked
  // for, is cast now rather than written out of the story (issue 570). The
  // rewrite then tells a rolled result as the dice fell; a cast that rolled
  // nothing (a utility spell, a buff on oneself) stands as the prose told
  // it, and a refusal is told instead of the spell.
  let castNow = false;
  // Whether a contradiction's fix has something to tell (what the spell's own
  // roll decided, why it was refused): a cut would leave it untold.
  let owesTelling = false;
  const contradictions: Contradiction[] = [];
  for (const entry of read.contradictions) {
    const cast = entry.kind === "spell" && entry.cast && castSlotless ? await castSlotless(entry.cast) : null;
    // A passage with no word of casting casts nothing the player did not ask
    // for, whatever the reader filed for it (cast-words-logic.ts): rewritten
    // or cut, it took a found heirloom out of the story. A spell the player
    // asked for is cast above however the prose tells it.
    if (!cast && castUntold(campaign, entry)) {
      console.warn(`[engine-boundary] turn ${turn.id}: a cast read in words of no casting, left standing (${entry.detail})`);
      continue;
    }
    if (!cast || !entry.cast || "owed" in cast) {
      contradictions.push(entry);
      continue;
    }
    castNow = true;
    const { caster, spell } = entry.cast;
    owesTelling ||= "refused" in cast || Boolean(cast.ritual) || Boolean(cast.rolled);
    if ("refused" in cast) {
      contradictions.push({ kind: "spell", clause: entry.clause, detail: `${caster} could not cast ${spell}: ${cast.refused.replace(/\.$/, "")}. The narration must tell that instead of the spell taking effect` });
    } else if (cast.ritual) {
      contradictions.push({ kind: "spell", clause: entry.clause, detail: `${caster}'s ${spell} ritual has now been resolved by the server, as requested. Tell the recorded result from the last tool result above. Do not invent a finding, target, or effect the tool did not confirm` });
    } else if (cast.rolled) {
      contradictions.push({ kind: "spell", clause: entry.clause, detail: `${caster}'s ${spell} has now been cast by the server, as their player asked: its result is the last tool result above. Narrate what that result decided (whether it struck, the save, how bad the harm) in words, not what you wrote` });
    }
  }
  if (campaign.gameSettings.narrationGuard) {
    contradictions.push(...returned.map((detail) => ({ kind: "card" as const, detail, clause: "" })));
  }
  if (!contradictions.length && !crossed.length) {
    // Nothing found: because nothing was wrong, because the table turned
    // the check off, or because the reader failed and checked nothing; or
    // all it found was a spell the server has now cast as the prose told it.
    return kept(castNow ? "cast" : !campaign.gameSettings.narrationGuard ? "off" : unread ? "unread" : "quiet");
  }

  const summary = [...contradictions.map((entry) => entry.detail), ...crossed.map((line) => `line crossed: ${line}`)].join("; ");

  // A turn that has already run past its time takes no further model call for
  // a rewrite when cutting the contradicting sentences mends the story by
  // itself: the table gets its reply now. A rewrite is a whole new generation,
  // 20 to 60 seconds on a local model. One is still made for what a cut cannot
  // mend (cutWhole), and always for a line the table drew.
  if (!crossed.length && !owesTelling && !rewriteFits(turn)) {
    const cut = cutWhole(turn, contradictions);
    if (cut) {
      turn.narrationParts.length = 0;
      turn.narrationParts.push(...cut);
      console.warn(`[engine-boundary] turn ${turn.id}: past the time a rewrite may start; cut the contradicting sentences instead (${summary})`);
      return kept("cut_late");
    }
  }

  // The narration is echoed back explicitly: a turn that ended on a pure
  // narration call never pushed that assistant message into the conversation,
  // so without this the model would be asked to rewrite prose it cannot see and
  // would invent a fresh scene instead.
  const rewrite = await requestDmMessage(
    campaign.settings,
    [
      ...turn.conversation,
      { role: "assistant", content: narration },
      {
        role: "user",
        content: withLanguage(
          [contradictions.length ? buildCorrectionPrompt(contradictions) : "", crossed.length ? buildLinePrompt(crossed) : ""]
            .filter(Boolean)
            .join("\n\n"),
          campaign.gameSettings.tableLanguage,
        ),
      },
    ],
    // toolChoice "none": this call exists to rewrite prose, and a tool call
    // here would resolve mechanics a second time (one made anyway is dropped
    // below). It is the reserved call, so it is made whatever the turn's
    // budget has left.
    { tools: [...tools], toolChoice: "none", thinking: false, ...turnCallOptions(campaign, turn, "guard_rewrite") },
  );
  noteTurnCall(turn, "guard_rewrite", [], rewrite);
  const { message, error } = rewrite;
  turn.callIndex += 1;
  if (error) {
    console.warn(`[engine-boundary] turn ${turn.id}: correction call failed (${summary})`);
    cutContradictions(turn, contradictions, summary);
    cutCrossed(turn, lines, campaign.gameSettings.tableLanguage);
    return kept("call_failed");
  }

  // Tool text the rewrite wrote out (a call it was not offered, as brackets,
  // XML or bare JSON) is stripped like every other narration path does;
  // stripToolText also drops hand-written roll markers.
  const corrected = stripToolText(extractStoryText(message?.content)).trim();
  // A stub reply ("Understood.") technically contradicts nothing; the table
  // would rather have the flawed paragraph it already watched stream in.
  if (corrected.length < Math.min(120, Math.floor(narration.length / 3))) {
    console.warn(
      `[engine-boundary] turn ${turn.id}: correction came back too short to use (${summary})`,
    );
    cutContradictions(turn, contradictions, summary);
    cutCrossed(turn, lines, campaign.gameSettings.tableLanguage);
    return kept("kept_short");
  }
  // A rewrite is only an improvement if it actually removes contradictions. A
  // model that swapped one wrong claim for another keeps its original text,
  // which at least the table already saw streaming.
  const retold = await readNarration(campaign, turn, sheets, [corrected], new Map());
  const { contradictions: remaining, lines: respoken, keptQuotes: rekept, fight: refight } = retold;
  const stillCrossed = lineViolations(corrected, lines, campaign.gameSettings.tableLanguage);
  // Nor is one that tells in plain prose what a line said in brackets, which
  // only the heroes who follow its language are shown (spoken-words.ts).
  if (remaining.length + stillCrossed.length >= contradictions.length + crossed.length || lostBrackets(campaign.id, narration, corrected)) {
    console.warn(
      `[engine-boundary] turn ${turn.id}: correction did not resolve the contradiction (${summary})`,
    );
    cutContradictions(turn, contradictions, summary);
    cutCrossed(turn, lines, campaign.gameSettings.tableLanguage);
    return kept("kept_unresolved");
  }
  // What the story that stands shows of deeds, romantic moves and kindnesses:
  // a killing the rewrite took out is noted against nobody, and a kindness it
  // still tells is recorded. A reading that failed leaves the first one's.
  const told = retold.unread ? { deeds, bonds } : { deeds: retold.deeds, bonds: retold.bonds };
  // The rewrite is what stands: an arrival it no longer tells is owed no note.
  noteUnmovedArrival(campaign, turn, retold.arrival);
  // finalize() renders the turn's dice cards between the last narration part
  // and the ones before it, so a multi-part turn keeps that shape: the rewrite
  // splits back at its final paragraph break rather than collapsing to one
  // block and pushing every roll card above the whole message.
  const multiPart = turn.narrationParts.length > 1;
  // A rewrite is one more correction round, and lost story the way the
  // others did (arc run 2026-12-26, #8): what the first telling held before
  // the first thing found wrong, where the rewrite does not tell it again,
  // stays in front of it (draft-keep-logic.ts), with the lines it speaks.
  const results = turn.conversation.flatMap((entry) => (entry.role === "tool" && typeof entry.content === "string" ? [entry.content] : []));
  const whole = crossed.length ? corrected : keptThroughRewrite(narration, corrected, contradictions.map((entry) => entry.clause), numbersIn(results));
  const keptText = whole.slice(0, whole.length - corrected.length);
  const allSpoken = keptText ? [...spoken.filter((entry) => keptText.includes(entry.line)), ...respoken] : respoken;
  if (keptText) {
    console.warn(`[engine-boundary] turn ${turn.id}: kept ${keptText.trim().length} characters of the first telling that the rewrite did not tell again`);
  }
  const paragraphs = whole.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean);
  turn.narrationParts.length = 0;
  if (multiPart && paragraphs.length > 1) {
    turn.narrationParts.push(
      paragraphs.slice(0, -1).join("\n\n"),
      paragraphs[paragraphs.length - 1],
    );
    cutHandOff(turn, rekept);
    cutMisplaced(turn, retold.misplaced);
    return { spoken: allSpoken, ...told, fight: refight, guard: { outcome: "rewritten", kinds: found } };
  }
  turn.narrationParts.push(whole);
  cutHandOff(turn, rekept);
  cutMisplaced(turn, retold.misplaced);
  return { spoken: allSpoken, ...told, fight: refight, guard: { outcome: "rewritten", kinds: found } };
}
