// Suggest, the part that reads the table and asks the helper model (issue
// 1410; the rules and the prompts are src/lib/dm/suggest-logic.ts).
//
// It never costs the table a turn's time:
//   - nothing is stored and no turn is spent, and the storyteller's own
//     prompt is not touched;
//   - it does not run while the GM is at work on this table, and stops the
//     moment a turn begins or the player lets it go (their screen ends the
//     request when they play a card), so no turn waits behind it;
//   - on a storyteller served from this machine with no helper model of its
//     own it goes as upkeep (model.ts helperSharesLocalNarrator), so it never
//     stops the warm-up of the next turn's prompt;
//   - the same state asked twice is answered from the last answer, and one
//     player's new asks are counted (suggest-logic.ts withinBudget).
import { createHash } from "node:crypto";
import type { Campaign } from "@/lib/db/campaigns";
import { getBattleMapForEncounter, getTokenByRef } from "@/lib/db/battle-maps";
import { getActiveEncounter } from "@/lib/db/encounters";
import { activePublicEncounter } from "@/lib/db/encounter-view";
import { listRecentMessages } from "@/lib/db/messages";
import { getSheetById, getSheetForUser, listSheets } from "@/lib/db/sheets";
import { pcMoveBudget } from "@/lib/battlemap/view";
import { chronicleSystemLine } from "@/lib/chronicle-logic";
import { heroFell } from "@/lib/characters/fallen-logic";
import { tilesBetween } from "@/lib/dm/attack-spatial";
import { effectiveMaxHp } from "@/lib/dm/condition-logic";
import { ownTurnOf } from "@/lib/dm/held-turn";
import { intentRefusal } from "@/lib/dm/intent-check";
import { parseMessageIntent, type MessageIntent } from "@/lib/dm/intent-logic";
import { createDmJobControl, runInDmJob } from "@/lib/dm/job-control";
import { helperSharesLocalNarrator, requestUtilityMessage } from "@/lib/dm/model";
import { isNarration } from "@/lib/dm/ooc-question";
import { dmQueueDepth } from "@/lib/dm/queue";
import { withLanguage } from "@/lib/dm/table-language-logic";
import { withoutRollMarkers } from "@/lib/dm/tool-text";
import { arcTextTimeoutMs, type ChatMessage } from "@/lib/model-client";
import { initiativeCharacter } from "@/lib/player-characters";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { withModelTask } from "@/lib/usage/task-scope";
import {
  FIGHT_COACH_SYSTEM,
  SCENE_COACH_SYSTEM,
  SUGGEST_MAX_PAIRS,
  distanceWords,
  fightCoachData,
  parseFightPicks,
  parseSceneIdeas,
  recentChronicle,
  sceneCharacterLine,
  sceneCoachData,
  turnSpentLine,
  withinBudget,
  type CoachCreature,
  type CoachMove,
  type FightMoveInput,
  type FightPick,
  type SceneIdea,
} from "@/lib/dm/suggest-logic";

// A suggestion that has not come in a minute is of no use to a player whose
// turn it is; the backend's own limit when that is shorter.
const COACH_TIMEOUT_MS = 60_000;
// Room for three short picks or drafts, and for the little a model that
// cannot be told not to think still writes first.
const COACH_REPLY_TOKENS = 700;
const WATCH_MS = 250;
// What the scene coach reads of the chronicle: the last few passages, a
// page or so, the latest nearly whole.
const SCENE_MESSAGES = 8;
const SCENE_CHARS = 4_000;
const SCENE_LINE_CHARS = 1_800;

export type SuggestRefusal = { error: string; status: number };
export type FightSuggestion = { mode: "fight"; picks: FightPick[] };
export type SceneSuggestion = { mode: "scene"; ideas: SceneIdea[] };

type Answer = FightSuggestion | SceneSuggestion | SuggestRefusal;
type Seat = {
  // The state last answered, and its answer.
  key: string;
  answer: FightSuggestion | SceneSuggestion | null;
  // The ask under way, and how to let it go.
  flight: { key: string; promise: Promise<Answer>; stop: () => void } | null;
  asks: number[];
};

declare global {
  var __odmSuggestSeats: Map<string, Seat> | undefined;
}

// One per player per table, in memory: a restart forgets an answer nobody
// was promised.
function seatOf(campaignId: string, userId: string): Seat {
  const seats = (globalThis.__odmSuggestSeats ??= new Map<string, Seat>());
  const id = `${campaignId}|${userId}`;
  let seat = seats.get(id);
  if (!seat) {
    seat = { key: "", answer: null, flight: null, asks: [] };
    seats.set(id, seat);
  }
  return seat;
}

function keyOf(parts: unknown): string {
  return createHash("sha1").update(JSON.stringify(parts)).digest("hex");
}

const AT_WORK: SuggestRefusal = { error: "The Game Master is at work. Ask again once the table is yours.", status: 409 };

// One ask of the helper model, let go when the GM's queue takes up work for
// this table or the asker's request ends. Null when it was let go.
async function askCoach(campaign: Campaign, messages: ChatMessage[], signal: AbortSignal | undefined, onStop: (stop: () => void) => void): Promise<string | SuggestRefusal | null> {
  const control = createDmJobControl(campaign.id, "work", () => {});
  const stop = () => control.controller.abort();
  onStop(stop);
  if (signal?.aborted) {
    return null;
  }
  signal?.addEventListener("abort", stop, { once: true });
  const watch = setInterval(() => {
    if (dmQueueDepth(campaign.id) > 0) {
      stop();
    }
  }, WATCH_MS);
  watch.unref?.();
  try {
    const background = await helperSharesLocalNarrator(campaign.settings);
    const reply = await runInDmJob(control, () =>
      withModelTask({ task: "suggest", background }, () =>
        requestUtilityMessage(campaign.settings, messages, {
          meta: { task: "suggest" },
          timeoutMs: Math.min(arcTextTimeoutMs(), COACH_TIMEOUT_MS),
          thinking: false,
          maxOutputTokens: COACH_REPLY_TOKENS,
        }),
      ),
    );
    if (control.controller.signal.aborted) {
      return null;
    }
    if (reply.error) {
      const payload = (await reply.error.json().catch(() => null)) as { error?: string } | null;
      // The host's own refusal (the paid AI policy) is said in its words:
      // asking again would not change it.
      if (reply.error.status === 403 && payload?.error) {
        return { error: payload.error, status: 403 };
      }
      console.error(`[suggest] the model call failed (${reply.error.status}): ${payload?.error ?? "no detail"}`);
      return { error: "The model is unavailable; try again shortly.", status: 502 };
    }
    return typeof reply.message?.content === "string" ? reply.message.content : "";
  } finally {
    clearInterval(watch);
    signal?.removeEventListener("abort", stop);
  }
}

// The same state is answered once: from the last answer, or by joining the
// ask already under way. A new state lets the old ask go.
async function answerOnce(
  campaign: Campaign,
  userId: string,
  key: string,
  signal: AbortSignal | undefined,
  build: (ask: (messages: ChatMessage[]) => Promise<string | SuggestRefusal | null>) => Promise<Answer>,
): Promise<Answer> {
  const seat = seatOf(campaign.id, userId);
  if (seat.answer && seat.key === key) {
    return seat.answer;
  }
  if (seat.flight?.key === key) {
    return seat.flight.promise;
  }
  if (dmQueueDepth(campaign.id) > 0) {
    return AT_WORK;
  }
  const budget = withinBudget(seat.asks, Date.now());
  seat.asks = budget.asks;
  if (!budget.allowed) {
    return { error: "That is a lot of suggestions. Give it a few minutes.", status: 429 };
  }
  seat.flight?.stop();
  seat.asks.push(Date.now());
  let stop = () => {};
  const promise = build((messages) => askCoach(campaign, messages, signal, (let_go) => (stop = let_go))).then((answer) => {
    if (!("error" in answer)) {
      seat.key = key;
      seat.answer = answer;
    }
    return answer;
  });
  const flight = { key, promise, stop: () => stop() };
  seat.flight = flight;
  try {
    return await promise;
  } finally {
    if (seat.flight === flight) {
      seat.flight = null;
    }
  }
}

function hitPoints(sheet: CharacterSheet): string {
  const down = sheet.currentHp <= 0 && !sheet.deathSaves?.dead;
  const state = sheet.deathSaves?.dead ? "dead" : down ? (sheet.deathSaves?.stable ? "down, stable" : "down, dying") : "";
  return [`${sheet.currentHp}/${effectiveMaxHp(sheet)} hit points`, state, ...sheet.conditions].filter(Boolean).join(", ");
}

function wrapped(data: string, ask: string): string {
  return ["READ-ONLY DATA START", data, "READ-ONLY DATA END", "", ask].join("\n");
}

// A fight: the cards the player's Hand holds, each kept only with the
// creatures the engine says it reaches now (the actions route's own check,
// src/lib/dm/intent-check.ts), named and described as the player's screen
// names them. The coach chooses among those.
export async function suggestFightMoves(
  campaign: Campaign,
  userId: string,
  request: { characterId: string; moves: FightMoveInput[] },
  signal?: AbortSignal,
): Promise<FightSuggestion | SuggestRefusal> {
  const encounter = getActiveEncounter(campaign.id);
  const view = activePublicEncounter(campaign.id);
  if (!encounter || !view?.orderReady) {
    return { error: "Suggestions wait for the fight's turn order.", status: 409 };
  }
  const sheets = listSheets(campaign.id);
  // The character they ask for must be theirs to act as (their own hero, one
  // they stand in for, a companion they command) and it must be that
  // character's own turn, which ownTurnOf answers: the pointer already rests
  // on a hero while the enemies before them take theirs (held-turn.ts).
  const acting = initiativeCharacter(sheets, userId, request.characterId);
  if (!acting || !ownTurnOf(encounter, acting.id)) {
    return { error: "It is not your turn.", status: 409 };
  }

  // Who a card may be aimed at, as this player's screen shows them: an enemy
  // their view holds (a hidden one is not in it) by its health word, and the
  // party by hit points, which players already read off each other.
  const creatures: CoachCreature[] = [];
  const places = new Map<string, number>();
  const place = (creature: CoachCreature) => {
    places.set(creature.id, creatures.length);
    creatures.push(creature);
  };
  // How far each stands from the character, where the fight has a board: the
  // player sees it there, and a coach that does not takes a bow to the enemy
  // at their elbow, or cannot say which way to step.
  const apart = (id: string) => {
    const tiles = id === acting.id ? null : tilesBetween(encounter.id, acting.id, id);
    return tiles === null ? [] : [distanceWords(tiles * 5)];
  };
  for (const enemy of view.enemies) {
    if (enemy.hidden || enemy.status !== "alive") continue;
    const state = enemy.knockedOut ? "knocked out" : enemy.health;
    place({ id: enemy.id, name: enemy.name, kind: "enemy", note: [state, ...enemy.conditions, ...apart(enemy.id)].join(", ") });
  }
  for (const sheet of sheets) {
    if (sheet.summon) continue;
    const foe = (view.sides?.[sheet.id] ?? "party") !== (view.sides?.[acting.id] ?? "party");
    place({ id: sheet.id, name: sheet.name, kind: sheet.id === acting.id ? "self" : foe ? "enemy" : "ally", note: [hitPoints(sheet), ...apart(sheet.id)].join(", ") });
  }

  const moves: CoachMove[] = [];
  let asked = 0;
  // End turn is a move the coach may choose (the card is in every hand): with
  // the action spent and nothing left but gear to shuffle, "you are done" is
  // the honest answer, where a coach without it recommended stowing the bow
  // just fired. It is listed last, whatever seat its card keeps.
  let end: CoachMove | null = null;
  for (const offered of request.moves) {
    const intent = parseMessageIntent(offered.intent);
    // A reaction answers a hit and a rider goes with an attack: neither is a
    // move to coach.
    if (!intent || intent.card === "reaction" || intent.card === "rider") {
      continue;
    }
    if (intent.card === "basic" && intent.action === "end-turn") {
      end ??= { id: offered.id, name: offered.name, detail: "", aim: "none", reaches: [], kind: "end" };
      continue;
    }
    // Putting an item away, dropping it or handing it over is never the
    // coach's to suggest: with nothing better listed, a model recommended
    // stowing the bow just fired "to keep it ready".
    if (intent.card === "gear" && (intent.action === "unequip" || intent.action === "drop" || intent.action === "hand")) {
      continue;
    }
    // What the card does, in the route's own words; a card that only puts an
    // item in hand (a draw, a pick-up) is said to be that.
    const said = {
      ...(intent.card === "gear" && intent.action !== "use" ? { kind: "gear" as const } : offered.effect ? { effect: offered.effect } : {}),
    };
    if (offered.aim === "self" || offered.aim === "none") {
      asked += 1;
      if (asked <= SUGGEST_MAX_PAIRS && !intentRefusal(campaign, acting, intent)) {
        moves.push({ id: offered.id, name: offered.name, detail: offered.detail, aim: offered.aim, reaches: [], ...said });
      }
      continue;
    }
    const reaches: number[] = [];
    for (const targetId of offered.targets) {
      const at = places.get(targetId);
      const creature = at === undefined ? undefined : creatures[at];
      // An attack is aimed at the other side and a healing at the card's own:
      // a creature of the wrong side is not one the Hand offers the card.
      if (at === undefined || !creature || creature.kind !== offered.aim || reaches.includes(at)) continue;
      asked += 1;
      if (asked > SUGGEST_MAX_PAIRS) break;
      const aimed: MessageIntent = { ...intent, targetId: creature.id, targetName: creature.name, targetKind: creature.kind };
      if (!intentRefusal(campaign, acting, aimed)) {
        reaches.push(at);
      }
    }
    // An ally card may be aimed at its own holder: the Hand says so by
    // listing them, and the engine is asked of them as of any ally.
    const own = places.get(acting.id);
    if (offered.aim === "ally" && own !== undefined && offered.targets.includes(acting.id) && asked < SUGGEST_MAX_PAIRS) {
      asked += 1;
      if (!intentRefusal(campaign, acting, { ...intent, targetId: acting.id, targetName: acting.name, targetKind: "self" })) {
        reaches.push(own);
      }
    }
    if (reaches.length) {
      // The roll's advantage against each creature kept, as the Hand's aim
      // bar previews it; a creature the engine dropped takes its word with it.
      const among = (ids: string[]) => ids.map((id) => places.get(id)).filter((at): at is number => at !== undefined && reaches.includes(at));
      moves.push({ id: offered.id, name: offered.name, detail: offered.detail, aim: offered.aim, reaches, ...said, easy: among(offered.easy), hard: among(offered.hard) });
    }
  }
  if (!moves.length) {
    // Nothing but End turn can go: that is the suggestion, and no model is
    // asked to find it. Its reason is the Hand's to word in the reader's
    // language (Hand.tsx).
    return end ? { mode: "fight", picks: [{ cardId: end.id, targetId: null, why: "" }] } : { error: "Nothing in your hand can be played right now.", status: 409 };
  }
  if (end) {
    moves.push(end);
  }
  // Only the creatures some card reaches are shown to the coach, renumbered.
  const used = [...new Set(moves.flatMap((move) => move.reaches))].sort((a, b) => a - b);
  const shown = used.map((at) => creatures[at]);
  const renumbered = (list: number[] | undefined) => (list ?? []).map((at) => used.indexOf(at));
  const listed = moves.map((move) => ({ ...move, reaches: renumbered(move.reaches), easy: renumbered(move.easy), hard: renumbered(move.hard) }));

  const budget = view.turn?.ownerId === acting.id ? view.turn : null;
  // The movement still in hand, where the fight has a board to count it on.
  const map = getBattleMapForEncounter(encounter.id);
  const token = map ? getTokenByRef(map.id, acting.id) : null;
  const movementFeet = map && token ? pcMoveBudget(campaign.id, encounter, map, acting, token).tiles * 5 : null;
  const turn = turnSpentLine(budget, movementFeet);
  const data = fightCoachData({ actor: acting.name, state: hitPoints(acting), turn, moves: listed, creatures: shown });
  const key = keyOf(["fight", encounter.id, encounter.round, acting.id, campaign.gameSettings.tableLanguage, data]);
  const answer = await answerOnce(campaign, userId, key, signal, async (ask) => {
    const raw = await ask([
      { role: "system", content: withLanguage(FIGHT_COACH_SYSTEM, campaign.gameSettings.tableLanguage) },
      { role: "user", content: wrapped(data, `Choose ${acting.name}'s best moves this turn.`) },
    ]);
    if (raw === null) return AT_WORK;
    if (typeof raw !== "string") return raw;
    const picks = parseFightPicks(raw, listed, shown, !budget?.actionUsed);
    return picks.length ? { mode: "fight" as const, picks } : { error: "No suggestion came back. Try again.", status: 502 };
  });
  return answer as FightSuggestion | SuggestRefusal;
}

// A scene: the character and the last of the chronicle, which every member
// of the table reads. Nothing a GM keeps (the plan, a secret, a roll made
// out of sight) is read here, so the drafts can give none of it away.
export async function suggestSceneIdeas(
  campaign: Campaign,
  userId: string,
  request: { characterId?: string },
  signal?: AbortSignal,
): Promise<SceneSuggestion | SuggestRefusal> {
  if (getActiveEncounter(campaign.id)) {
    return { error: "In a fight the suggestions are in your hand.", status: 409 };
  }
  const named = request.characterId ? getSheetById(request.characterId) : null;
  const sheet = named && named.campaignId === campaign.id && named.userId === userId && !named.isCompanion ? named : getSheetForUser(campaign.id, userId);
  if (!sheet || sheet.isCompanion) {
    return { error: "Make a character first.", status: 409 };
  }
  if (heroFell(sheet)) {
    return { error: "A fallen hero takes no more part in the story.", status: 409 };
  }
  const messages = listRecentMessages(campaign.id, SCENE_MESSAGES);
  const last = messages[messages.length - 1];
  if (!last || !messages.some(isNarration)) {
    return { error: "Suggestions wait for the story to begin.", status: 409 };
  }
  const names = new Map(listSheets(campaign.id).map((entry) => [entry.id, entry.name]));
  const recent = recentChronicle(
    messages.map((message) => ({
      who: message.authorType === "dm" ? "GM" : message.authorType === "system" ? "Table note" : (message.characterId && names.get(message.characterId)) || "Player",
      text: message.authorType === "system" ? chronicleSystemLine(message.content) : withoutRollMarkers(message.content),
    })),
    SCENE_CHARS,
    SCENE_LINE_CHARS,
  );
  const data = sceneCoachData({
    character: sceneCharacterLine({ name: sheet.name, race: sheet.raceLabel ?? sheet.race, class: sheet.class, level: sheet.level, background: sheet.backgroundLabel ?? sheet.background, skills: sheet.proficiencies.skills }),
    recent,
  });
  const key = keyOf(["scene", sheet.id, last.id, campaign.gameSettings.tableLanguage, data]);
  const answer = await answerOnce(campaign, userId, key, signal, async (ask) => {
    const raw = await ask([
      { role: "system", content: withLanguage(SCENE_COACH_SYSTEM, campaign.gameSettings.tableLanguage) },
      { role: "user", content: wrapped(data, `Offer what ${sheet.name} could try next.`) },
    ]);
    if (raw === null) return AT_WORK;
    if (typeof raw !== "string") return raw;
    const ideas = parseSceneIdeas(raw);
    return ideas.length ? { mode: "scene" as const, ideas } : { error: "No suggestion came back. Try again.", status: 502 };
  });
  return answer as SceneSuggestion | SuggestRefusal;
}
