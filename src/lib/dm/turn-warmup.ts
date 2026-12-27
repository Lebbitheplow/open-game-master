// The next turn's prompt start, read by the narrator before the turn asks.
//
// llama.cpp keeps a prompt's start from one request to the next and reads
// only what follows it, but its cache restarts where a message starts (Qwen's
// hybrid layers, gpt-oss's sliding window), and a turn's first message holds
// the rules and the tools. A fight starting or ending, or a companion joining,
// changes that message, and the next turn read the whole prompt again: about
// 35K tokens, a minute on the Framework Desktop and two on a BC-250 (measured
// 385 tokens a second there, 2026-10-23), while the player waited.
//
// So when a turn ends and the next one's first message will differ from what
// the narrator last read, it is sent ahead asking for almost no reply, while
// the table reads and the player types. The turn that follows reuses it; one
// whose first message turned out different stops it and goes as before. It
// never competes with play: it runs as background work, and stops the moment
// any table's turn calls the same narrator (a two-slot server shares one
// cache, and two long prompts do not fit it together).
//
// After every turn the same request carries the rest of what the next turn
// will open with: the game state as it stands and the transcript up to the
// GM's last reply (src/lib/dm/turn-ahead.ts). The turn's first call then
// reads the date, what the newest lines bring up and the lines themselves,
// where it read everything behind the rules.
import { settingHere } from "@/lib/realms/realm-here";
import { campaignSeats, getCampaignById } from "@/lib/db/campaigns";
import { listSheets } from "@/lib/db/sheets";
import { createDmJobControl, runInDmJob, withJobStage, type DmJobControl } from "@/lib/dm/job-control";
import { MODEL_STAGE_GRACE_MS } from "@/lib/dm/job-stage-logic";
import { interactiveInFlight } from "@/lib/dm/inference-gate";
import { requestDmMessage, storyRouteKey } from "@/lib/dm/model";
import { turnRulesMessage } from "@/lib/dm/prompt";
import { createHash } from "node:crypto";
import { SNAPSHOT_ACTION_TIMEOUT_MS, keepPromptAhead, keepPromptHead, keepsPromptSnapshots, notePromptReuse, promptHeadKey, readyPromptHead, storySnapshotKey, type NarratorAddress } from "@/lib/dm/prompt-snapshot";
import { fightRulesOf, noteSentAhead, opensOn, turnParted } from "@/lib/dm/turn-ahead";
import { getDmStatus } from "@/lib/dm/status";
import { relationshipRosterForPrompt } from "@/lib/dm/relationship-tools";
import { endpointKind } from "@/lib/dm/sampling-logic";
import { THIS_FIGHT_HEADING } from "@/lib/prompt-boundary";
import { hasHumanDm } from "@/lib/dm/viewer";
import { knownCustomModel, resolveCustomModel, type ChatMessage } from "@/lib/model-client";
import { serverEnv } from "@/lib/server-env";
import type { StorySettings } from "@/lib/types";

// What the next turn's first call is offered, from the turn machinery
// (src/lib/dm/turn.ts), which this module does not import: the tools for the
// fight state as the turn left it, and the tuning that chose them.
export type NextTurnCall = {
  tools: readonly unknown[];
  thinking: boolean;
  // The compact and short-rules profiles choose tools and rules from the
  // players' words, so nothing can be sent ahead of those.
  wordsDecide: boolean;
  // The rules a steady tool list goes with (prompt.ts DmGameState).
  steadyRules?: boolean;
  // The next turn's prompt as far as it is known, opening on `rules`, or
  // null (src/lib/dm/turn-state.ts nextTurnPrefix). Handed in by the turn
  // machinery, which reads the table; unset, only the rules are sent.
  prefix?: (rules: string) => Promise<ChatMessage[] | null>;
};

// The longest a turn waits on a warm-up of its own first message: past it,
// the turn goes and reads the rest itself.
const MAX_TURN_WAIT_MS = 180_000;
const WATCH_MS = 250;

// `mark`: what the request reads, so the same is not sent twice. `prefix`:
// the messages it reads, when it reads more than the rules.
type Warming = { key: string; mark: string; prefix: ChatMessage[] | null; control: DmJobControl; done: Promise<void>; awaited: boolean };

declare global {
  var __odmTurnHeads: Map<string, string> | undefined;
  var __odmTurnWarmups: Map<string, Warming> | undefined;
  var __odmTurnsRead: Map<string, string> | undefined;
}

// What each campaign's narrator was last sent ahead and has read, until a
// turn's own call takes the slot.
function readAhead() {
  return (globalThis.__odmTurnsRead ??= new Map<string, string>());
}

// When each table's narrator last took a turn's call, for a table still
// gathering: it is read ahead only while no other table plays.
declare global {
  var __odmTurnsTaken: Map<string, number> | undefined;
}
function turnsTaken() {
  return (globalThis.__odmTurnsTaken ??= new Map<string, number>());
}
const OTHERS_PLAY_MS = 30 * 60_000;

// What each table's story snapshot holds (prompt-snapshot.ts
// keepPromptAhead): the messages read ahead when it was written. A
// read-ahead that goes on from them has that file put back; any other the
// rules', whose checkpoint at the end of the rules is the one it needs.
type AheadMessages = { key: string; messages: ReadonlyArray<{ role: string; content: unknown }> };
declare global {
  var __odmStoriesSaved: Map<string, AheadMessages> | undefined;
  var __odmSlotsAhead: Map<string, AheadMessages> | undefined;
}
function storiesSaved() {
  return (globalThis.__odmStoriesSaved ??= new Map<string, AheadMessages>());
}
// And what each table's slot was last read ahead with, until a turn's call
// takes it: a read-ahead that goes on from that needs nothing put back.
function slotsAhead() {
  return (globalThis.__odmSlotsAhead ??= new Map<string, AheadMessages>());
}
// And what each table was last sent ahead and read, kept across its turns:
// a read-ahead that goes on from it found the state standing as it stood a
// turn ago, which is when the story's snapshot is worth writing
// (prompt-snapshot.ts keepPromptAhead).
declare global {
  var __odmLastAhead: Map<string, AheadMessages> | undefined;
  var __odmAheadPreparing: Map<string, Promise<void>> | undefined;
}
function lastAhead() {
  return (globalThis.__odmLastAhead ??= new Map<string, AheadMessages>());
}
// The read-aheads being built, one at a time for a table: building one reads
// the table and may wait on the lore's search.
function preparing() {
  return (globalThis.__odmAheadPreparing ??= new Map<string, Promise<void>>());
}
const goesOnFrom = opensOn;

// Closes a request sent ahead: the server's checkpoint stands where this
// message starts, which is where the turn's moment will.
const WAITING_NOTE = "(The table is reading. Wait for the players.)";

// What each campaign's narrator last read as a turn's first message.
function heads() {
  return (globalThis.__odmTurnHeads ??= new Map<string, string>());
}

function warmups() {
  return (globalThis.__odmTurnWarmups ??= new Map<string, Warming>());
}

// A turn's wait on the narrator's own server, up to `ms`, told to the turn's
// watchdog as a wait on the model: an engine stage's deadline is for the
// engine's work, and is shorter than what the narrator may take.
const NARRATOR_ASKS_MS = 10_000;
function onNarrator<T>(ms: number, wait: () => Promise<T>): Promise<T> {
  return withJobStage("waiting_model", ms + MODEL_STAGE_GRACE_MS, wait);
}

// One key per narrator, model, first message and tool list: two that match
// render the same prompt start.
export function turnHeadKey(settings: StorySettings, rules: string, tools: readonly unknown[]): string {
  return promptHeadKey(narratorAddress(settings), rules, tools);
}

// The narrator under the name its server runs the model by: the table's own,
// or for a table that names none the one model the server lists
// (model-client.ts knownCustomModel), so both are one narrator with one set
// of slots and snapshots.
function narratorAddress(settings: StorySettings): NarratorAddress {
  return { baseUrl: settings.customBaseUrl || "", model: knownCustomModel(settings.customBaseUrl || "", settings.customModel), apiKey: settings.customApiKey };
}

// Before a turn's call with this first message, on a narrator that keeps
// prompt snapshots (src/lib/dm/prompt-snapshot.ts): the slot the call is
// pinned to, with the first message restored from its snapshot when the slot
// holds another. Undefined for every other narrator.
//
// The restore waits for the slot to finish what it is doing, which is a wait
// on the narrator's server and not a step of the engine's, so it is told to
// the turn's watchdog as one. Told as nothing, it ran inside "setting the
// scene", which may take 90 seconds: a restore queued 76 seconds behind
// another table's warm-up on the same slot had the turn stopped with "it
// went 2 minutes without progress while setting the scene" before its first
// call (live table of 2026-12-12, two tables on a two-slot server just
// restarted).
// `parted`: the call's prompt leaves what the narrator was sent ahead, so a
// server that cannot go back has its rules put back first; left on the slot
// it would read the whole prompt from its first token.
export async function readyTurnHead(settings: StorySettings, campaignId: string, key: string, firstCall: boolean, parted = false): Promise<number | undefined> {
  if (!narratorKeepsPromptStart(settings)) {
    return undefined;
  }
  return onNarrator(SNAPSHOT_ACTION_TIMEOUT_MS + NARRATOR_ASKS_MS, () => readyPromptHead(narratorAddress(settings), campaignId, key, firstCall, parted ? { parted } : {}));
}

// What a call built on the turn's whole prompt is sent with: the slot it is
// pinned to, and, for a turn's first call, what it carries at its start
// (noteTurnReuse).
export type TurnHead = { slot?: number; opening?: { key: string; fight?: string } };

// Before such a call: a turn's reply, a companion's answer to a question, an
// out-of-character answer. The narrator may be reading its first message
// ahead: the same one is waited for, another is stopped, and either way it is
// the one the narrator holds after this call. The last two went out without
// it, on whatever slot was believed to hold their prompt: after the app or
// the server had started, a fight had ended or the rules had changed there
// was none, and the answer read the whole prompt on the helpers' slot, or
// with no slot named, and the next turn read it again on its own.
// `opens`: the turn's first call to the narrator. `pinned`: a first message
// that is the same from turn to turn; the compact set's follows the players'
// words, so it is left alone.
export async function takeTurnHead(
  settings: StorySettings,
  campaignId: string,
  conversation: ReadonlyArray<{ role: string; content?: unknown }>,
  tools: readonly unknown[],
  { opens, pinned }: { opens: boolean; pinned: boolean },
): Promise<TurnHead> {
  const first = conversation[0];
  if (first?.role !== "system" || typeof first.content !== "string") {
    return {};
  }
  const key = turnHeadKey(settings, first.content, tools);
  const head: TurnHead = {};
  await settleTurnWarmup(campaignId, key, conversation);
  const parted = opens && turnParted(campaignId);
  if (pinned) {
    head.slot = await readyTurnHead(settings, campaignId, key, opens, parted);
    if (opens) {
      // The fight's rules, right after the rules.
      const second = conversation[1]?.content;
      head.opening = { key, ...(typeof second === "string" && second.startsWith(THIS_FIGHT_HEADING) ? { fight: second } : {}) };
    }
  }
  noteTurnHead(campaignId, key);
  return head;
}

// After that call: how much of the prompt the narrator reused, and for a
// turn's first call what it carried.
export function noteTurnReuse(
  settings: StorySettings,
  campaignId: string,
  cachedTokens: number | undefined,
  first?: { key: string; fight?: string },
): void {
  if (narratorKeepsPromptStart(settings)) {
    notePromptReuse(narratorAddress(settings), campaignId, cachedTokens, first);
  }
}

// A turn's call went out with this first message: the narrator holds it now,
// and what was read ahead has been built on.
export function noteTurnHead(campaignId: string, key: string): void {
  heads().set(campaignId, key);
  readAhead().delete(campaignId);
  slotsAhead().delete(campaignId);
  turnsTaken().set(campaignId, Date.now());
}

// Called by a turn before its first call. A warm-up of the same first
// message is waited for, since it is reading what the turn needs (up to a
// bound); one of another is stopped, so it never holds the turn up, and so
// is a read-ahead the turn's prompt does not open on.
export async function settleTurnWarmup(campaignId: string, key: string, conversation?: ReadonlyArray<{ role: string; content?: unknown }>): Promise<void> {
  const warming = warmups().get(campaignId);
  if (!warming) {
    return;
  }
  if (warming.key !== key || (warming.prefix && conversation && !opensOn(conversation, warming.prefix))) {
    warming.control.controller.abort();
    return;
  }
  warming.awaited = true;
  await onNarrator(MAX_TURN_WAIT_MS, () => Promise.race([warming.done, new Promise((resolve) => setTimeout(resolve, MAX_TURN_WAIT_MS).unref?.())]));
}

// Only a local OpenAI-compatible narrator (llama.cpp and its kind) keeps a
// prompt's start this way. Exported so a check between turns costs nothing
// at a table whose narrator does not (turn.ts).
export function narratorKeepsPromptStart(settings: StorySettings): boolean {
  return settings.textProvider === "custom" && endpointKind(settings.customBaseUrl) === "local" && Boolean(narratorAddress(settings).model);
}

function warmable(settings: StorySettings, next: NextTurnCall): boolean {
  return narratorKeepsPromptStart(settings) && !next.wordsDecide;
}

// A turn's end is not the only time the next turn's first message changes.
// Between turns a player opens their hero to advances, the lead shortens the
// narration or saves a prepared fight, and each one rewrites the rules or the
// tool list (issue 942: a hero opened to advances added the relationship
// rules' line and relationship_scheme, and the next turn read 54K tokens
// again, six minutes on a 16 GB card, before its first word). So any change
// the table hears of while no turn runs, and anyone sitting down at the
// table, checks again shortly after; a check whose first message the
// narrator already holds sends nothing.
const SETTLE_MS = 1_500;

declare global {
  var __odmTurnHeadChecks: Map<string, ReturnType<typeof setTimeout>> | undefined;
}

export function scheduleNextTurnCheck(campaignId: string, check: () => void): void {
  if (serverEnv("DM_TURN_WARMUP") === "0") {
    return;
  }
  // One check waits at a time and later changes ride it, since it reads the
  // table as it stands when it runs: a stream of typing notices must not
  // push it back past the player's send.
  const timers = (globalThis.__odmTurnHeadChecks ??= new Map());
  if (timers.has(campaignId)) {
    return;
  }
  const timer = setTimeout(() => {
    timers.delete(campaignId);
    // A table that names no model has its server's one model named first:
    // after a restart nothing has asked yet, and the check reads the name.
    void nameNarrator(campaignId).then(check);
  }, SETTLE_MS);
  timer.unref?.();
  timers.set(campaignId, timer);
}

// Never throws: a server that does not answer leaves the name unknown, and
// the check then finds no narrator to send anything to.
async function nameNarrator(campaignId: string): Promise<void> {
  try {
    const settings = getCampaignById(campaignId)?.settings;
    if (settings?.textProvider === "custom" && endpointKind(settings.customBaseUrl) === "local" && !narratorAddress(settings).model) {
      await resolveCustomModel(settings.customBaseUrl, settings.customModel, settings.customApiKey);
    }
  } catch (error) {
    console.warn(`[dm] campaign ${campaignId}: could not ask the narrator for its model`, error);
  }
}

// A turn's first message as the table stands now: the rules, the same in and
// out of a fight (the fight's own ride in the next message, prompt.ts
// buildDmMessages). What a warm-up sends ahead, so it agrees with the turn's
// to the letter.
function rulesNow(campaignId: string, steadyRules: boolean): string | null {
  const campaign = getCampaignById(campaignId);
  if (!campaign) {
    return null;
  }
  return turnRulesMessage({
    campaign,
    sheets: listSheets(campaignId),
    relationships: campaign.gameSettings.relationships === "off" ? [] : relationshipRosterForPrompt(campaignId),
    ruleContext: null,
    steadyRules,
    // The realm's own setting, as the turn reads it (issue 1352).
    setting: settingHere(campaign),
  });
}

// Sends `prefix` (with none, the rules alone) ahead on the table's slot,
// unless the narrator holds it or is reading it. Never throws.
function sendAhead(campaignId: string, settings: StorySettings, next: NextTurnCall, rules: string, key: string, prefix: ChatMessage[] | null, sendsNothing: boolean): void {
  try {
    const { tools } = next;
    const address = narratorAddress(settings);
    const held = heads().get(campaignId) === key;
    const mark = prefix ? createHash("sha1").update(JSON.stringify([key, prefix])).digest("hex") : key;
    if (prefix ? readAhead().get(campaignId) === mark || warmups().get(campaignId)?.mark === mark : held || warmups().get(campaignId)?.key === key) {
      // Held, and read by a turn's own call: a first message with no
      // snapshot yet is saved now, while the table reads, and a server that
      // forgets it has it put back.
      if (!prefix && held) {
        void keepPromptHead(address, campaignId, key);
      }
      return;
    }
    if (sendsNothing) {
      return;
    }
    warmups().get(campaignId)?.control.controller.abort();
    const control = createDmJobControl(campaignId, "work", () => {});
    const routeKey = storyRouteKey(settings);
    const entry: Warming = { key, mark, prefix, control, done: Promise.resolve(), awaited: false };
    // Another table's turn on the same narrator: this gives way at once.
    const watch = setInterval(() => {
      if (!entry.awaited && interactiveInFlight(routeKey) > 0) {
        control.controller.abort();
      }
    }, WATCH_MS);
    watch.unref?.();
    // Whether the state stands as it stood when the table was last read
    // ahead: this prompt goes on from that one.
    const before = lastAhead().get(campaignId);
    const steady = Boolean(prefix && before && before.key === key && goesOnFrom(prefix, before.messages));
    entry.done = runInDmJob(control, async () => {
      // A first message read before is restored from its snapshot, and the
      // request below then reads next to nothing. Sent after a turn, the
      // slot is asked for as a turn's first call asks: a server that lost
      // its checkpoints in the turn has its snapshot put back first, and
      // what this request reuses says whether it lost them.
      const story = storiesSaved().get(campaignId);
      const onStory = Boolean(prefix && story && story.key === key && goesOnFrom(prefix, story.messages));
      const onSlot = slotsAhead().get(campaignId);
      const parted = Boolean(prefix) && !(onSlot && onSlot.key === key && goesOnFrom(prefix ?? [], onSlot.messages));
      slotsAhead().delete(campaignId);
      const slot = await readyPromptHead(address, campaignId, key, Boolean(prefix) && held, {
        ...(onStory ? { story: storySnapshotKey(key, campaignId) } : {}),
        parted,
      });
      const messages = [...(prefix ?? [{ role: "system" as const, content: rules }]), { role: "user" as const, content: WAITING_NOTE }];
      if (prefix) {
        noteSentAhead(campaignId, prefix);
      }
      return requestDmMessage(
        settings,
        messages,
        {
          tools: [...tools],
          // The same thinking request a turn's first call makes, so the
          // prompt renders the same.
          thinking: next.thinking,
          maxOutputTokens: 1,
          background: true,
          turnAhead: true,
          // Streamed as a turn's calls are, so what the server says it
          // reused is read the way a turn's is.
          ...(prefix ? { onDelta: () => {} } : {}),
          meta: { task: "turn_warmup" },
          ...(slot !== undefined ? { slot } : {}),
        },
      );
    })
      .then(async (result) => {
        if (!result.error) {
          heads().set(campaignId, key);
          if (prefix) {
            readAhead().set(campaignId, mark);
            slotsAhead().set(campaignId, { key, messages: prefix });
            lastAhead().set(campaignId, { key, messages: prefix });
            const cached = result.usage?.cachedInputTokens;
            notePromptReuse(address, campaignId, cached);
            const read = result.usage?.inputTokens === undefined || cached === undefined ? undefined : result.usage.inputTokens - cached;
            if ((await keepPromptAhead(address, campaignId, key, { readTokens: read, fight: fightRulesOf(prefix), steady })) === "story") {
              storiesSaved().set(campaignId, { key, messages: prefix });
            }
          } else {
            // Kept before the turn's own call adds to the slot.
            await keepPromptHead(address, campaignId, key, true);
          }
        }
      })
      .catch((error) => {
        console.warn(`[dm] campaign ${campaignId}: the next turn's warm-up failed`, error);
      })
      .finally(() => {
        clearInterval(watch);
        if (warmups().get(campaignId) === entry) {
          warmups().delete(campaignId);
        }
      });
    warmups().set(campaignId, entry);
  } catch (error) {
    console.warn(`[dm] campaign ${campaignId}: could not send the next turn's warm-up`, error);
  }
}

// After a turn: sends the next turn's first message ahead when the narrator
// does not hold it. Never throws and is never waited on.
export function warmNextTurn(campaignId: string, next: NextTurnCall): void {
  // DM_TURN_WARMUP=0 sends nothing ahead (the test suites' scripted models
  // answer requests in order, and a warm-up would take a turn's reply). A
  // narrator that keeps prompt snapshots still has the first message a turn
  // read saved, below.
  const sendsNothing = serverEnv("DM_TURN_WARMUP") === "0";
  try {
    const campaign = getCampaignById(campaignId);
    if (!campaign || campaign.status === "ended" || hasHumanDm(campaignSeats(campaign))) {
      return;
    }
    // A table still gathering (arc run, 2026-12-26: the opening turn's first
    // call read 50,504 tokens of rules and tools, 109 seconds of the four
    // minutes before the first line). The rules are known once the table
    // has its settings, so they are read while the players choose heroes:
    // once someone has one, and only while no other table plays, whose slot
    // this would take. The story's planners cannot run beside it: one card
    // reads or writes.
    if (campaign.status === "lobby") {
      const now = Date.now();
      const othersPlay = [...turnsTaken()].some(([table, at]) => table !== campaignId && now - at < OTHERS_PLAY_MS);
      if (sendsNothing || othersPlay || !listSheets(campaignId).length) {
        return;
      }
    }
    if (sendsNothing && !keepsPromptSnapshots(narratorAddress(campaign.settings))) {
      return;
    }
    if (!warmable(campaign.settings, next)) {
      return;
    }
    const rules = rulesNow(campaignId, next.steadyRules === true);
    if (!rules) {
      return;
    }
    const key = turnHeadKey(campaign.settings, rules, next.tools);
    const build = next.prefix;
    if (sendsNothing || !build) {
      sendAhead(campaignId, campaign.settings, next, rules, key, null, sendsNothing);
      return;
    }
    // The next turn's prompt as far as it is known, when a turn has run and
    // its rules still hold; else the rules alone, as before a table's first
    // turn. Building it reads the table, so one is built at a time, and a
    // turn that began meanwhile is left alone: its own call reads what it
    // needs, and a slot put back under it would have it read all of it.
    const earlier = preparing().get(campaignId) ?? Promise.resolve();
    const work: Promise<void> = earlier
      .then(() => build(rules))
      .then((prefix) => {
        if (getDmStatus(campaignId) === "idle") {
          sendAhead(campaignId, campaign.settings, next, rules, key, prefix, false);
        }
      })
      .catch((error) => {
        console.warn(`[dm] campaign ${campaignId}: could not prepare the next turn's warm-up`, error);
      })
      .finally(() => {
        if (preparing().get(campaignId) === work) {
          preparing().delete(campaignId);
        }
      });
    preparing().set(campaignId, work);
  } catch (error) {
    console.warn(`[dm] campaign ${campaignId}: could not prepare the next turn's warm-up`, error);
  }
}
