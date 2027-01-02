// A connected agent program in the DM seat (src/lib/agents/workbench.ts)
// reaches the engine through the human DM's routes, signed in as the person
// who connected it. It is still a program, not that person: it gets the AI's
// rails, not the console's correction power.
//
// So its adjudications run as actor kind "ai" on a turn of its own, which
// keeps the per-turn caps, refuses the fields update_sheet leaves to the
// rules, and records each call and its result the way the turn loop's
// conversation does. Its narration is then checked by the same guard as the
// built-in storyteller's, against those results and the live encounter; a
// contradiction is refused with the reason, which is the agent's rewrite
// prompt. Posting narration closes the turn, so the next stretch of play
// starts a fresh one, as a new player action starts a new AI turn.
import { getDatabase } from "@/lib/db/core";
import { createDmTurn, getDmTurn, saveDmTurn, type DmTurn } from "@/lib/db/dm-turns";
import { listSheets } from "@/lib/db/sheets";
import type { Campaign } from "@/lib/db/campaigns";
import { getCurrentLocation } from "@/lib/db/locations";
import { guardOutcomes, movedParty, ruleClaims, unmovedArrivalPrompt } from "@/lib/dm/engine-boundary";
import { absentNamed, liveStateFor, readClaims, readMissedDeeds } from "@/lib/dm/claims";
import { namesPlaceBeyond, noteUnmovedArrival, strayArrival } from "@/lib/dm/arrival-told";
import { absentThrough, firstStrayArrival, heardFromAfar, openPresence, settlePresence, toldElsewhere, toldTwice, withoutMisplaced } from "@/lib/dm/presence";
import { misplaced, misplacedPrompt } from "@/lib/dm/presence-logic";
import type { ClaimKind } from "@/lib/dm/claims-logic";
import { castUntold, guardKinds } from "@/lib/dm/narration-guard";
import { castAsked } from "@/lib/dm/cast-asked";
import { AGENT_MARK } from "@/lib/dm/agent-mark";
import { hasQuotedLine, spokenClaim, type SpokenLine } from "@/lib/dm/speech";
import { modelTextLines } from "@/lib/dm/speech-lines";
import { noteUnrecordedDeeds } from "@/lib/dm/deed-claims";
import { exchangeWords } from "@/lib/dm/story-moves";
import { settleStoryMoves } from "@/lib/dm/story-moves-settle";
import { withOpenQuotes } from "@/lib/language/spoken-words";
import { placeAcrossRealms } from "@/lib/realms/realm-here";
import { itemsReadable, readItemMoves, settleItemClaims } from "@/lib/dm/item-claims";

// Every request an agent program sends carries this header
// (src/lib/agents/workbench.ts workbenchCall).
export function isAgentRequest(request: Request): boolean {
  return request.headers.get("x-odm-client") === "agent";
}

// A turn row the agent's calls hang on is marked by its first message, so
// it is never mistaken for a storyteller turn (whose first message is the
// system prompt): src/lib/dm/agent-mark.ts.

export function isAgentTurn(turn: Pick<DmTurn, "conversation">): boolean {
  return turn.conversation[0]?.content === AGENT_MARK;
}

function findAgentTurn(campaignId: string): DmTurn | null {
  const rows = getDatabase()
    .prepare(
      `SELECT id FROM dm_turns WHERE campaign_id = ? AND actor = 'ai' AND status = 'running' ORDER BY created_at DESC LIMIT 5`,
    )
    .all(campaignId) as Array<{ id: string }>;
  for (const row of rows) {
    const turn = getDmTurn(row.id);
    if (turn && isAgentTurn(turn)) {
      return turn;
    }
  }
  return null;
}

// How long into a break an agent program's running turn may still finish.
// The storyteller's turn ends on its own within that; an agent's turn ends
// when it narrates, and one that never did would otherwise play on through
// the whole break.
const AGENT_TURN_FINISH_MS = 5 * 60_000;

// Whether the agent program's open turn began before `at` (ms since the
// epoch), the start of a break, and the break is young enough for it to be
// finishing. A table break lets that turn finish, its calls and its
// narration, as it lets the storyteller's running turn finish; a turn the
// agent would open during the break waits for Resume
// (src/lib/dm/table-break.ts).
export function agentTurnBegunBefore(campaignId: string, at: number): boolean {
  if (Date.now() - at > AGENT_TURN_FINISH_MS) {
    return false;
  }
  const turn = findAgentTurn(campaignId);
  return turn !== null && Date.parse(turn.createdAt) < at;
}

export function agentTurnFor(campaignId: string): DmTurn {
  return findAgentTurn(campaignId) ?? createDmTurn(campaignId, [{ role: "user", content: AGENT_MARK }]);
}

// One adjudication and what the engine answered, in the conversation's own
// shape, so the guard can read it later.
export function recordAgentCall(
  turnId: string,
  name: string,
  args: Record<string, unknown>,
  result: Record<string, unknown>,
) {
  const turn = getDmTurn(turnId);
  if (!turn) {
    return;
  }
  const id = `agent_${turn.conversation.length}`;
  turn.conversation.push(
    {
      role: "assistant",
      content: "",
      tool_calls: [{ id, type: "function", function: { name, arguments: JSON.stringify(args) } }],
    },
    { role: "tool", tool_call_id: id, content: JSON.stringify(result) },
  );
  saveDmTurn(turn);
}

// What in the agent's narration contradicts the engine, as one sentence for
// the refusal, or null (nothing, with the guard switched off at the table),
// and who speaks its quoted lines. The narration is read by the same claims
// reader as the storyteller's (src/lib/dm/claims.ts), in the table's
// language. `text` is what stands of it, and `afar` whose lines in it were
// heard from another place (presence.ts).
export type AgentReading = { problem: string | null; lines: SpokenLine[]; text: string; afar: ReadonlySet<string> };

export async function readAgentNarration(campaign: Campaign, narration: string): Promise<AgentReading> {
  const turn = findAgentTurn(campaign.id);
  const sheets = listSheets(campaign.id);
  const outcomes = guardOutcomes(turn?.conversation ?? [], liveStateFor(campaign.id), campaign.gameSettings.tableLanguage);
  const guarded = guardKinds(campaign, outcomes, sheets);
  // Who the record has elsewhere, and where the map has the party: held to
  // both as the storyteller is (turn.ts), each told once a turn. A passage
  // with nothing adjudicated before it opens its turn here, which posting it
  // closes.
  const seat = agentTurnFor(campaign.id).id;
  openPresence(campaign, seat, sheets);
  const absent = absentNamed(narration, absentThrough(campaign, seat, sheets));
  const moved = movedParty(turn?.conversation ?? []);
  const here = getCurrentLocation(campaign.id)?.name ?? "";
  const arrives = campaign.gameSettings.narrationGuard && !outcomes.liveFight && Boolean(here) && (!moved || namesPlaceBeyond(campaign.id, narration));
  const kinds: ClaimKind[] = [
    ...guarded,
    ...(hasQuotedLine(narration) ? (["speaker"] as const) : []),
    ...(arrives ? (["arrived"] as const) : []),
    ...(absent.length ? (["present"] as const) : []),
  ];
  const words = exchangeWords(campaign.id, sheets);
  const label = `agent turn ${turn?.id ?? "(none yet)"}`;
  const claims = await readClaims(campaign, { label, text: narration, kinds, outcomes, sheets, words, location: arrives ? here : undefined, absent });
  claims.push(...(await readMissedDeeds(campaign, sheets, { label, text: narration, kinds, claims, outcomes, words })));
  const lines = modelTextLines(
    campaign,
    narration,
    claims.flatMap((claim) => (claim.kind === "speaker" ? [spokenClaim(claim)] : [])),
  );
  // A cast the reader filed for a passage with no word of casting is no cast
  // (narration-guard.ts castUntold), as for the storyteller: the refusal's
  // way out is to resolve the action with its tool, and a search the reader
  // took for Detect Thoughts has no tool to resolve. Not when the caster's
  // player asked for that spell this exchange: the program then owes the cast.
  const asked = exchangeWords(campaign.id, sheets);
  const found: ReturnType<typeof ruleClaims> = [];
  for (const entry of ruleClaims(claims, outcomes)) {
    const cast = entry.cast;
    // Only a passage with no word of casting needs the player's words.
    if (!castUntold(campaign, entry) || (cast && (await castAsked(campaign, cast, asked.filter((words) => words.characterId === cast.casterId).map((words) => ({ content: words.text })), sheets.map((sheet) => sheet.name))))) {
      found.push(entry);
    }
  }
  const arrival = arrives ? strayArrival(campaign.id, claims, moved) : null;
  const across = arrival ? placeAcrossRealms(campaign.id, arrival.place) : null;
  const elsewhere = misplaced(claims, absent).filter((entry) => !toldTwice(seat, entry.who.id));
  const standing = [
    ...(arrival && firstStrayArrival(seat) ? [unmovedArrivalPrompt(arrival, here, across)] : []),
    ...elsewhere.map((entry) => misplacedPrompt(entry, here, Boolean(outcomes.liveFight))),
  ].map((prompt) => prompt.slice("[System]".length + 1));
  toldElsewhere(seat, elsewhere.map((entry) => entry.who.id));
  if (!found.length && !standing.length) {
    // The narration stands: a deed it showed that no relationship_beat
    // recorded is noted for the agent, as for the storyteller (issue 503,
    // which this read dropped), and so is a romantic move or a kindness,
    // which the engine records where the player declared it (issue 641).
    // Neither quotes the words of a line said in a language of the world.
    const open = withOpenQuotes(campaign.id, narration, claims.flatMap((claim) => (claim.kind === "deed" || claim.kind === "bond" ? [claim] : [])));
    noteUnrecordedDeeds(campaign, turn?.conversation ?? [], open.flatMap((claim) => (claim.kind === "deed" ? [claim] : [])));
    settleStoryMoves(campaign, { turn, sheets, claims: open, record: turn !== null });
    // And a thing or money it moved that no adjudication recorded (issue
    // 1097): the program is the GM, so it is told, never done for it.
    const said = exchangeWords(campaign.id, sheets);
    const itemMoves = itemsReadable(campaign, sheets, said) ? await readItemMoves(campaign, { label: `agent turn ${turn?.id ?? "(none yet)"}`, text: narration, sheets, words: said }) : [];
    await settleItemClaims(campaign, { turn, sheets, claims: itemMoves });
    // What it was told once and tells again is settled as the storyteller's
    // is: one of the party is cut, a person of the story has come, and an
    // arrival nothing made is a note for the next passage.
    noteUnmovedArrival(campaign, { id: seat }, arrival);
    const text = withoutMisplaced(narration, settlePresence(campaign, seat, claims, absent));
    return { problem: null, lines: lines.filter(({ line }) => text.includes(line)), text, afar: heardFromAfar(seat) };
  }
  return {
    problem: [
      ...(found.length
        ? [
            `The narration contradicts what the engine resolved: ${found
              .slice(0, 4)
              .map((entry) => `${entry.detail} ("${entry.clause}")`)
              .join("; ")}. Rewrite it to match the results, or resolve the action with its tool first.`,
          ]
        : []),
      ...standing,
    ].join(" "),
    lines,
    text: narration,
    afar: new Set(),
  };
}

// Narration posted: the agent's stretch of play is over.
export function closeAgentTurn(campaignId: string) {
  const turn = findAgentTurn(campaignId);
  if (turn) {
    turn.status = "done";
    saveDmTurn(turn);
  }
}
