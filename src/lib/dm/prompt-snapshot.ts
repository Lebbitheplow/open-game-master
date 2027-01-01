// A narrator's first messages, kept on its own disk and put back instead of
// read again.
//
// A turn's first message holds the rules and the tools, and llama.cpp reads
// the whole prompt again when it changes (src/lib/dm/turn-warmup.ts): a
// fight's start and end, the first turn after the server or the app starts,
// another table taking the slot. On a BC-250 that is 33K to 42K tokens, 80
// to 125 seconds each, and more than half of all the time its narrator spent
// in a measured session (2026-11-14). llama-server can keep what it read:
// in memory when it has memory to spare (--cache-ram, on by default), and on
// disk for a server that has none, which is what this module drives. Started
// with --slot-save-path, the server saves a slot's prompt to a file and
// restores it in a few seconds, so each first message is read once and
// restored from then on.
//
// What the app does for such a server, and for no other:
//   - a table's turns go to one slot (id_slot), and everything else sent to
//     the same server goes to another when it has one, so a helper call never
//     takes the turn's prompt;
//   - before a call whose first message the slot does not hold, its snapshot
//     is restored when there is one;
//   - after a turn or a warm-up, a first message with no snapshot is saved;
//   - a server that keeps the slot and still cannot go back to the first
//     message (below) has it put back after each turn, while the table reads;
//   - a server that reports it reused nothing between two calls of one turn
//     has the slot put back before the next (Narrator.lost);
//   - after a turn the next one's prompt is read ahead as far as it is known
//     (src/lib/dm/turn-ahead.ts), and for such a server the slot is saved
//     again when that took much reading, so the file follows the story.
//
// A model with a recurrent state (Qwen4, and hybrids like it) cannot drop the
// end of a prompt: llama-server goes back only to a checkpoint it made on the
// way, keeps a few of them a slot (--ctx-checkpoints, 63 MB each on Qwen4
// 35B), and throws the oldest away first, which is the one at the end of the
// first message. A turn of four calls was enough: the next one read 57K to
// 65K tokens again, 122 to 148 seconds on a BC-250 (2026-12-22). A snapshot
// written at a turn's end has lost that checkpoint too, so for such a server
// it is written right after a turn's first call.
// That one file was then put back after every turn of a recorded campaign
// (2026-12-26: 3 saves, 178 restores), and it held the first turn's prompt:
// its only checkpoint the next turn could use was the one at the end of the
// rules, so each turn read 7,500 to 24,000 tokens again.
// A second file follows the story (keepPromptAhead): written after a
// read-ahead that had much to read (RESAVE_AFTER_TOKENS says when), with the
// checkpoint that request left at the end of the state and the transcript.
// Never over the first: each read-ahead adds checkpoints, the oldest goes
// when a slot is full, and the one at the end of the rules is what a changed
// state, a fight's start or a transcript cut short goes back to. Without it
// the server reads everything from the first token, which is also why a turn
// whose prompt left what was sent ahead has the rules' file put back before
// its first call (readyPromptHead `parted`).
// A server that does not offer it is asked once and left alone, but for its
// slots: with two or more, a table's turns and the helper calls still keep
// apart (Narrator.actions).
//
// The files: SNAPSHOT_FILES of the rules and STORY_FILES of the story for
// each narrator (prompt-snapshot-logic.ts), each pool written over from its
// own oldest, so a story never takes a file of the rules. A table has three
// at most: its rules in and out of a fight, and its story.
import { createHash } from "node:crypto";
import { getAppSetting, setAppSetting } from "@/lib/db/app-settings";
import { normalizeBaseUrl } from "@/lib/dm/context-probe-logic";
import {
  besideSlotFor,
  fileToWrite,
  helperSlotFor,
  slotActionsOffered,
  slotIsEmpty,
  snapshotServes,
  tableTurnSlot,
  type TableTurn,
  turnSlotFor,
  unsavedSlot,
  withEntry,
  withoutFile,
  type HelperHold,
  type SnapshotEntry,
} from "@/lib/dm/prompt-snapshot-logic";
import { endpointKind } from "@/lib/dm/sampling-logic";
import { backendKeyFor } from "@/lib/model-client";
import { serverEnv } from "@/lib/server-env";

// A server that offers snapshots is asked again after half an hour (it may
// have been restarted without them), one that does not after five minutes.
const OFFERED_TTL_MS = 30 * 60_000;
const REFUSED_TTL_MS = 5 * 60_000;
const PROBE_TIMEOUT_MS = 2_000;
// A save or a restore waits for the slot to finish what it is doing, then
// moves about a gigabyte. Exported for the turn that waits on one
// (turn-warmup.ts readyTurnHead): its watchdog allows the same.
export const SNAPSHOT_ACTION_TIMEOUT_MS = 180_000;
const STORE_SETTING = "promptSnapshots";
// A call that reused less than this of a restored prompt restored the wrong
// one: the file is forgotten and written again.
export const REUSED_AT_LEAST_TOKENS = 1_000;
// A read-ahead that read more than this past its snapshot has the slot saved
// again. A save writes more than a gigabyte (1.2 to 1.6 GB for a 60K-token
// prompt, two seconds), so not each time: every fourth or fifth turn as the
// transcript grows, and when the state was written afresh. The next read-ahead
// goes on from the file, since a turn that changes the state leaves it standing
// and tells the change after the transcript (kept-state-logic.ts). Before that
// a file was stale at the next change, and was written only once the state had
// stood still for a turn: 106 of 237 read-aheads in the arc run of 2026-12-28
// found nothing changed and no file, and read the state and the transcript
// again from the end of the rules, 20 minutes in all.
const RESAVE_AFTER_TOKENS = 4_000;

type Narrator = {
  id: string;
  base: string;
  // Named in every request about the slots: a llama-server that hosts several
  // models (router mode, which the desktop app's own AI engine runs in) hands
  // it to the one that owns them, and refuses one that names none. A server
  // with one model ignores it.
  model: string;
  auth: string;
  // The names of this narrator's files on its disk.
  prefix: string;
  // Whether the app drives this server's slots at all: it offers snapshot
  // actions, or it has a second slot to keep helper calls off the turn's.
  offered: boolean;
  // Whether save and restore work, which takes --slot-save-path. A server
  // with slots and no such path still keeps the helpers on their own.
  actions: boolean;
  totalSlots: number;
  checkedAt: number;
  // What each slot was last sent as a first message, as far as the app
  // knows; null after a call that may have taken it.
  holds: Map<number, string | null>;
  // The same for the slots that take everything else.
  helpers: Map<number, HelperHold>;
  // The tables, in the order they first called.
  tables: string[];
  // On a server that saves no snapshots: the tables playing now, each with
  // the slot its turns keep (tableTurnSlot).
  playing: Map<string, TableTurn>;
  saving: Set<string>;
  // The file restored for the call a slot is about to take.
  restored: Map<number, string>;
  // Slots whose next first call was sent to a prompt they were believed to
  // hold: what it reuses says whether the server forgot it.
  expected: Set<number>;
  // Slots whose call was sent to a prompt the server has shown it can go on
  // from, and how often in this turn it reused none of it all the same. Three
  // calls of one turn each read 66,000 tokens again, minutes in front of the
  // players, with the story's file on the disk beside them (full epic run
  // 2027-01-01, #45): the slot was believed to hold the prompt, so nobody
  // looked at the file.
  believed: Set<number>;
  lost: Map<number, number>;
  // Slots put back to their first message with nothing sent since, and those
  // being put back.
  fresh: Set<number>;
  // Of those, the ones a read-ahead left holding more than the first
  // message: what the next call saves of the slot is no snapshot of the
  // rules (keepPromptAhead).
  ahead: Set<number>;
  refreshing: Map<number, Promise<void>>;
};

declare global {
  var __odmSnapshotNarrators: Map<string, Narrator> | undefined;
  var __odmSnapshotProbes: Map<string, Promise<Narrator | null>> | undefined;
}

function narrators() {
  return (globalThis.__odmSnapshotNarrators ??= new Map<string, Narrator>());
}

export type NarratorAddress = { baseUrl: string; model: string; apiKey?: string };

function narratorId(address: NarratorAddress): string {
  return `${normalizeBaseUrl(address.baseUrl)}|${address.model.trim()}`;
}

// One key per narrator, model, first message and tool list: two that match
// render the same prompt start.
export function promptHeadKey(address: NarratorAddress, first: string, tools: readonly unknown[] | undefined): string {
  return createHash("sha1")
    .update(JSON.stringify([(address.baseUrl || "").trim(), address.model, first, tools ?? []]))
    .digest("hex");
}

// Whether the address is one whose server may be asked about its slots: a
// custom address with a model named. What the server answers decides the
// rest (probe).
function askable(address: NarratorAddress): boolean {
  return Boolean(address.model.trim()) && Boolean(normalizeBaseUrl(address.baseUrl)) && endpointKind(address.baseUrl) === "local";
}

// Whether the app drives the server's slots (pins calls to them, saves and
// restores): DM_PROMPT_SNAPSHOTS=0 leaves them alone.
function asked(address: NarratorAddress): boolean {
  return serverEnv("DM_PROMPT_SNAPSHOTS") !== "0" && askable(address);
}

function headers(narrator: Pick<Narrator, "auth">, json: boolean): Record<string, string> {
  return {
    ...(json ? { "Content-Type": "application/json" } : {}),
    ...(narrator.auth ? { Authorization: `Bearer ${narrator.auth}` } : {}),
  };
}

// Never redirected: the address is a campaign's (see model-client's
// fetchBackend).
async function post(narrator: Pick<Narrator, "base" | "auth">, path: string, body: unknown, timeoutMs: number) {
  const response = await fetch(`${narrator.base}${path}`, {
    method: "POST",
    headers: headers(narrator, true),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
    redirect: "error",
  });
  return { status: response.status, text: (await response.text()).slice(0, 2_000) };
}

async function getJson(narrator: Pick<Narrator, "base" | "auth">, path: string): Promise<unknown> {
  try {
    const response = await fetch(`${narrator.base}${path}`, {
      headers: headers(narrator, false),
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      redirect: "error",
    });
    return response.ok ? ((await response.json()) as unknown) : null;
  } catch {
    return null;
  }
}

const modelQuery = (narrator: Pick<Narrator, "model">) => `model=${encodeURIComponent(narrator.model)}`;

// Asks the server whether it saves slots, and how many it has. An action it
// does not know is refused by name only when slot actions are on, and touches
// no slot (a restore of a file that is not there would clear one).
async function probe(address: NarratorAddress): Promise<Narrator | null> {
  const id = narratorId(address);
  const base = normalizeBaseUrl(address.baseUrl);
  const auth = backendKeyFor(address.baseUrl.trim(), address.apiKey ?? "");
  const known = narrators().get(id);
  const narrator: Narrator = known ?? {
    id,
    base,
    model: address.model.trim(),
    auth,
    prefix: `ogm-${createHash("sha1").update(id).digest("hex").slice(0, 8)}`,
    offered: false,
    actions: false,
    totalSlots: 1,
    checkedAt: 0,
    holds: new Map(),
    helpers: new Map(),
    tables: [],
    playing: new Map(),
    saving: new Set(),
    restored: new Map(),
    expected: new Set(),
    believed: new Set(),
    lost: new Map(),
    fresh: new Set(),
    ahead: new Set(),
    refreshing: new Map(),
  };
  narrator.auth = auth;
  try {
    const answer = await post(narrator, "/slots/0?action=probe", { model: narrator.model }, PROBE_TIMEOUT_MS);
    narrator.actions = slotActionsOffered(answer.status, answer.text);
    // How many slots: /props says, and the slots themselves when it does not
    // (asked only of a server that offers their actions).
    const props = (await getJson(narrator, `/props?${modelQuery(narrator)}`)) as { total_slots?: unknown } | null;
    const said = Number(props?.total_slots);
    const slots = said >= 1 || !narrator.actions ? null : await getJson(narrator, `/slots?${modelQuery(narrator)}`);
    narrator.totalSlots = Math.max(1, Math.floor(said >= 1 ? said : Array.isArray(slots) ? slots.length : 1));
    // Two slots or more without --slot-save-path: nothing is saved or put
    // back, but a table's turns keep a slot and the helper calls the others.
    // Left to the server, a helper took whichever slot was free and threw a
    // turn's 50K prompt away (3 of 11 turns in the night test of 2026-12-23).
    narrator.offered = narrator.actions || narrator.totalSlots >= 2;
  } catch {
    // Not listening, or not a llama-server: nothing is offered.
    narrator.offered = false;
    narrator.actions = false;
  }
  if (!narrator.offered) {
    narrator.holds.clear();
    narrator.helpers.clear();
    narrator.restored.clear();
    narrator.expected.clear();
    narrator.believed.clear();
    narrator.lost.clear();
    narrator.fresh.clear();
    narrator.ahead.clear();
  }
  narrator.checkedAt = Date.now();
  narrators().set(id, narrator);
  return narrator.offered ? narrator : null;
}

// The narrator as its server last answered, asked again when the answer is
// old; null when it offers nothing.
async function answered(address: NarratorAddress): Promise<Narrator | null> {
  if (!askable(address)) {
    return null;
  }
  const id = narratorId(address);
  const known = narrators().get(id);
  if (known && Date.now() - known.checkedAt < (known.offered ? OFFERED_TTL_MS : REFUSED_TTL_MS)) {
    return known.offered ? known : null;
  }
  const probes = (globalThis.__odmSnapshotProbes ??= new Map());
  const running = probes.get(id);
  if (running) {
    return running;
  }
  const next = probe(address).finally(() => probes.delete(id));
  probes.set(id, next);
  return next;
}

async function narratorFor(address: NarratorAddress): Promise<Narrator | null> {
  return asked(address) ? answered(address) : null;
}

// Whether the narrator's server has shown that it keeps a prompt in slots
// the app can send a table's turns to: it refused an unknown slot action by
// name, which a llama-server started with --slot-save-path does, or it
// reported two slots or more on /props, so a table's turns keep one and the
// helper calls another. Only such a server is read ahead after every turn
// and given the prompt order that goes with it (src/lib/dm/turn-ahead.ts):
// any other custom address is a service the app knows nothing of, which may
// bill each request and keep nothing between them. Decided by what the
// server answers, never by its host or its model's name, and whatever
// DM_PROMPT_SNAPSHOTS says (that switch only leaves the slots undriven).
// Asks the server when the answer is unknown or old.
export async function askPromptSlots(address: NarratorAddress): Promise<boolean> {
  return (await answered(address)) !== null;
}

// The same from the last answer, without asking: false until one came.
export function keepsPromptSlots(address: NarratorAddress): boolean {
  return askable(address) && narrators().get(narratorId(address))?.offered === true;
}

// The narrator as last asked, without asking: null until a turn has.
function knownNarrator(address: NarratorAddress): Narrator | null {
  if (!asked(address)) {
    return null;
  }
  const known = narrators().get(narratorId(address));
  return known?.offered ? known : null;
}

function readEntries(narrator: Narrator): SnapshotEntry[] {
  const stored = getAppSetting<Record<string, unknown>>(STORE_SETTING, {});
  const list = stored && typeof stored === "object" ? stored[narrator.id] : null;
  return Array.isArray(list)
    ? list.filter(
        (entry): entry is SnapshotEntry =>
          Boolean(entry) && typeof entry.file === "string" && entry.file.startsWith(`${narrator.prefix}-`) && typeof entry.key === "string" && typeof entry.at === "number",
      )
    : [];
}

function writeEntries(narrator: Narrator, entries: SnapshotEntry[]): void {
  try {
    const stored = getAppSetting<Record<string, unknown>>(STORE_SETTING, {});
    setAppSetting(STORE_SETTING, { ...(stored && typeof stored === "object" ? stored : {}), [narrator.id]: entries });
  } catch (error) {
    console.warn("[dm] could not record the narrator's prompt snapshots", error);
  }
}

// Whether this narrator was seen to forget a first message its slot still
// held. Kept with the snapshots: an app started again would otherwise pay for
// one whole reading to learn it.
const forgetsKey = (narrator: Narrator) => `${narrator.id}#forgets`;

function forgets(narrator: Narrator): boolean {
  return getAppSetting<Record<string, unknown>>(STORE_SETTING, {})?.[forgetsKey(narrator)] === true;
}

function noteForgets(narrator: Narrator): void {
  try {
    const stored = getAppSetting<Record<string, unknown>>(STORE_SETTING, {});
    setAppSetting(STORE_SETTING, { ...(stored && typeof stored === "object" ? stored : {}), [forgetsKey(narrator)]: true });
  } catch (error) {
    console.warn("[dm] could not record that the narrator forgets its prompt", error);
  }
}

async function slotAction(narrator: Narrator, slot: number, action: "save" | "restore", file: string): Promise<boolean> {
  if (!narrator.actions) {
    return false;
  }
  const started = Date.now();
  try {
    const answer = await post(narrator, `/slots/${slot}?action=${action}`, { model: narrator.model, filename: file }, SNAPSHOT_ACTION_TIMEOUT_MS);
    if (answer.status !== 200) {
      console.warn(`[dm] the narrator could not ${action} a prompt snapshot (${answer.status}): ${answer.text.slice(0, 200)}`);
      return false;
    }
    if (serverEnv("DM_DEBUG") === "1") {
      console.log(`[dm-debug] prompt snapshot ${action} slot ${slot} ${file}: ${Date.now() - started} ms ${answer.text.slice(0, 160)}`);
    }
    return true;
  } catch (error) {
    console.warn(`[dm] the narrator did not answer a prompt snapshot ${action}`, error);
    return false;
  }
}

function tableSlot(narrator: Narrator, campaignId: string): number {
  let ordinal = narrator.tables.indexOf(campaignId);
  if (ordinal < 0) {
    ordinal = narrator.tables.push(campaignId) - 1;
  }
  return turnSlotFor(narrator.totalSlots, ordinal);
}

async function restartedSince(narrator: Narrator, slot: number): Promise<boolean> {
  return slotIsEmpty(await getJson(narrator, `/slots?${modelQuery(narrator)}`), slot);
}

// Before a table's call whose first message is `key`: the slot the call goes
// to, with that first message restored when the slot holds another and a
// snapshot of it exists. Undefined for a narrator that offers no snapshots,
// whose calls go as they always did. `check` asks the server first whether
// the slot still holds anything (a turn's first call: the server may have
// been restarted since the last).
// `from.story`: the key of the table's story snapshot (keepPromptAhead),
// when the call's prompt goes on from what that file holds; it is restored
// in place of the rules'. A turn's first call asks for it too: where its
// slot was taken since the read-ahead (a helper call on a server with one
// slot, another table on a shared one, a restart), the file is what saves
// it the state and the transcript. `from.parted`: the prompt does not go on from what
// the slot was last put back to or read ahead with, so a server that forgets
// has a snapshot put back even over a slot nothing was sent to since.
export async function readyPromptHead(
  address: NarratorAddress,
  campaignId: string,
  key: string,
  check = false,
  from: { story?: string; parted?: boolean } = {},
): Promise<number | undefined> {
  const { story } = from;
  const narrator = await narratorFor(address);
  if (!narrator) {
    return undefined;
  }
  if (!narrator.actions) {
    const own = tableTurnSlot(narrator.playing, campaignId, narrator.totalSlots, Date.now());
    if (own === null) {
      narrator.holds.clear();
      return undefined;
    }
    const slot = unsavedSlot(narrator.totalSlots, own);
    narrator.holds.set(slot, key);
    return slot;
  }
  const slot = tableSlot(narrator, campaignId);
  await narrator.refreshing.get(slot);
  let held = narrator.holds.get(slot) ?? null;
  if (held === key && check && (await restartedSince(narrator, slot))) {
    held = null;
  }
  narrator.restored.delete(slot);
  narrator.expected.delete(slot);
  const fresh = narrator.fresh.delete(slot);
  if (held === key && check && (!fresh || from.parted)) {
    if (forgets(narrator) && snapshotServes(readEntries(narrator).find((entry) => entry.key === key), undefined)) {
      held = null;
    } else if (!fresh) {
      narrator.expected.add(slot);
    }
  }
  // Lost once this turn: the story's file holds the state and the transcript,
  // so it goes back before the next call. The rules' alone would throw away
  // what the last call has just read, and is worth it only when that was lost
  // as well.
  if (check) {
    narrator.lost.delete(slot);
  }
  const losses = narrator.lost.get(slot) ?? 0;
  if (held === key && losses > 0 && readEntries(narrator).some((entry) => entry.key === story || (losses > 1 && entry.key === key))) {
    held = null;
  }
  narrator.believed.delete(slot);
  if (held === key && !narrator.expected.has(slot)) {
    narrator.believed.add(slot);
  }
  if (held !== key) {
    narrator.ahead.delete(slot);
    const entries = readEntries(narrator);
    const entry = (story ? entries.find((candidate) => candidate.key === story) : undefined) ?? entries.find((candidate) => candidate.key === key);
    if (entry) {
      if (await slotAction(narrator, slot, "restore", entry.file)) {
        narrator.restored.set(slot, entry.file);
        // The story's file may no longer reach back to the end of the rules:
        // nothing the next call leaves in the slot is saved as theirs.
        if (entry.story) {
          narrator.ahead.add(slot);
        }
        writeEntries(narrator, withEntry(readEntries(narrator), { ...entry, at: Date.now() }));
      } else {
        // Gone, or written by another model: the call reads the prompt, and
        // the first message is saved again after it.
        writeEntries(narrator, withoutFile(readEntries(narrator), entry.file));
      }
    }
  }
  narrator.holds.set(slot, key);
  return slot;
}

// After the call readyPromptHead prepared: what it reused says whether the
// snapshot restored for it was the right one, and whether the server forgot a
// first message it was believed to hold. `first` is a turn's first call, with
// the fight's rules it carried when one is on: a server that forgets has its
// snapshot written now, ahead of the turn's next call, unless one serves.
export function notePromptReuse(
  address: NarratorAddress,
  campaignId: string,
  cachedTokens: number | undefined,
  first?: { key: string; fight?: string },
): void {
  const narrator = knownNarrator(address);
  if (!narrator?.actions) {
    return;
  }
  const slot = tableSlot(narrator, campaignId);
  const file = narrator.restored.get(slot);
  narrator.restored.delete(slot);
  const reread = cachedTokens !== undefined && cachedTokens < REUSED_AT_LEAST_TOKENS;
  if (file && reread) {
    console.warn(`[dm] a restored prompt snapshot (${file}) was not reused; it will be written again`);
    writeEntries(narrator, withoutFile(readEntries(narrator), file));
  }
  if (narrator.expected.delete(slot) && reread) {
    noteForgets(narrator);
  }
  if (narrator.believed.delete(slot) && reread && !file) {
    narrator.lost.set(slot, (narrator.lost.get(slot) ?? 0) + 1);
    console.warn("[dm] the model server lost the table's prompt between two calls and read all of it again; the saved one is put back before the next");
  }
  // After a read-ahead the slot holds the story, whose checkpoints may no
  // longer reach back to the rules: nothing of it is saved as theirs.
  const ahead = narrator.ahead.delete(slot);
  if (first && forgets(narrator) && !ahead) {
    const fight = first.fight ? createHash("sha1").update(first.fight).digest("hex").slice(0, 12) : undefined;
    if (!snapshotServes(readEntries(narrator).find((entry) => entry.key === first.key), fight)) {
      void writeSnapshot(narrator, slot, first.key, { clean: true, ...(fight ? { fight } : {}) });
    }
  }
}

// Whether the request about to go to the table's slot is the one that shows
// whether this server can go back in a prompt it read, with a snapshot on its
// disk to put back if it cannot: the caller then need not wait for all of it
// to be read again (turn-warmup.ts askUntilForgotten).
export function promptInDoubt(address: NarratorAddress, campaignId: string, key: string): boolean {
  const narrator = knownNarrator(address);
  return Boolean(narrator?.actions && narrator.expected.has(tableSlot(narrator, campaignId)) && !forgets(narrator) && snapshotServes(readEntries(narrator).find((entry) => entry.key === key), undefined));
}

// That request came back saying the server had kept nothing.
export function notePromptForgotten(address: NarratorAddress, campaignId: string): void {
  const narrator = knownNarrator(address);
  if (narrator?.actions) {
    narrator.expected.delete(tableSlot(narrator, campaignId));
    noteForgets(narrator);
  }
}

// A read-ahead whose state was written afresh is going to the table's slot. A
// server that cannot go back to the end of the rules starts it from nothing,
// and one stopped there leaves the slot with its first piece: a turn that took
// the slot to hold its first messages still read 58,565 tokens in front of its
// player, 125 seconds (live run of 2026-12-29). So the slot holds nothing known
// until that request is answered (notePromptRead), and a call before then has
// the snapshot put back.
export function notePromptInReading(address: NarratorAddress, campaignId: string): void {
  const narrator = knownNarrator(address);
  if (narrator?.actions) {
    narrator.holds.delete(tableSlot(narrator, campaignId));
  }
}

export function notePromptRead(address: NarratorAddress, campaignId: string, key: string): void {
  const narrator = knownNarrator(address);
  if (narrator?.actions) {
    narrator.holds.set(tableSlot(narrator, campaignId), key);
  }
}

// Whether this narrator was found to keep prompt snapshots (a turn has asked).
export function keepsPromptSnapshots(address: NarratorAddress): boolean {
  return knownNarrator(address)?.actions === true;
}

// After a turn, or after a warm-up (`clean`: nothing but the first message
// was read): saves the first message the table's slot holds when no snapshot
// of it exists. Resolves true once one does. A server that forgets gets its
// first message put back instead, and nothing written that would not serve.
// Never throws.
export async function keepPromptHead(address: NarratorAddress, campaignId: string, key: string, clean = false): Promise<boolean> {
  const narrator = knownNarrator(address);
  if (!narrator?.actions) {
    return false;
  }
  const slot = tableSlot(narrator, campaignId);
  if (narrator.holds.get(slot) !== key) {
    return false;
  }
  const entry = readEntries(narrator).find((candidate) => candidate.key === key);
  if (!clean && forgets(narrator)) {
    if (entry?.clean) {
      await putBack(narrator, slot, entry);
    }
    return Boolean(entry?.clean);
  }
  return entry ? true : writeSnapshot(narrator, slot, key, { clean });
}

// The key a table's story snapshot is filed under: its own, beside the one
// for its rules.
export function storySnapshotKey(key: string, campaignId: string): string {
  return createHash("sha1").update(JSON.stringify([key, campaignId, "story"])).digest("hex");
}

// After a read-ahead on the table's slot (turn-warmup.ts): the slot holds
// the next turn's prompt up to the moment, with the server's checkpoint at
// its end, and is marked as put back, so the turn's first call goes on from
// it instead of restoring a file. What is saved: the rules' snapshot when
// none serves (the request then read from the rules on, or all of it); for a
// server that forgets, the story's when the request had much to read
// (RESAVE_AFTER_TOKENS).
// `cachedTokens`: what the request reused. Only one that read from the first
// token on leaves the checkpoint at the end of the rules for certain: one
// that went on from what a turn left may have lost it, so its slot is saved
// as a turn's end was (not clean), and never for a server that forgets,
// which such a file does not serve.
// Says which. Never throws.
export async function keepPromptAhead(
  address: NarratorAddress,
  campaignId: string,
  key: string,
  read: { readTokens?: number; cachedTokens?: number; fight?: string },
): Promise<"rules" | "story" | null> {
  const narrator = knownNarrator(address);
  if (!narrator?.actions) {
    return null;
  }
  const slot = tableSlot(narrator, campaignId);
  if (narrator.holds.get(slot) !== key) {
    return null;
  }
  const fight = read.fight ? createHash("sha1").update(read.fight).digest("hex").slice(0, 12) : undefined;
  const clean = read.cachedTokens !== undefined && read.cachedTokens < REUSED_AT_LEAST_TOKENS;
  const made = { clean, ...(fight ? { fight } : {}) };
  const rules = readEntries(narrator).find((candidate) => candidate.key === key);
  const story = storySnapshotKey(key, campaignId);
  let saved: "rules" | "story" | null = null;
  // The rules' snapshot serves a fight too here: the fight's rules are read
  // once behind play and kept by the story's snapshot from then on, and a
  // fight's own snapshot written now could have lost the checkpoint at the
  // end of the rules to a long transcript's.
  if (forgets(narrator) ? clean && !snapshotServes(rules, undefined) : !rules) {
    saved = (await writeSnapshot(narrator, slot, key, made)) ? "rules" : null;
  } else if (forgets(narrator) && (read.readTokens ?? 0) > RESAVE_AFTER_TOKENS) {
    saved = (await writeSnapshot(narrator, slot, story, { clean: true, story: true, ...(fight ? { fight } : {}) }, key)) ? "story" : null;
  }
  if (narrator.holds.get(slot) === key) {
    narrator.fresh.add(slot);
    narrator.ahead.add(slot);
  }
  return saved;
}

// Puts a slot back to its first message while the table reads, once until
// the next call takes it.
async function putBack(narrator: Narrator, slot: number, entry: SnapshotEntry): Promise<void> {
  if (narrator.fresh.has(slot) || narrator.refreshing.has(slot)) {
    return narrator.refreshing.get(slot);
  }
  const work = slotAction(narrator, slot, "restore", entry.file).then((done) => {
    narrator.refreshing.delete(slot);
    if (done && narrator.holds.get(slot) === entry.key) {
      narrator.fresh.add(slot);
    } else if (!done) {
      writeEntries(narrator, withoutFile(readEntries(narrator), entry.file));
    }
  });
  narrator.refreshing.set(slot, work);
  return work;
}

async function writeSnapshot(narrator: Narrator, slot: number, key: string, made: Pick<SnapshotEntry, "clean" | "fight" | "story">, holds: string | undefined = key): Promise<boolean> {
  try {
    if (narrator.saving.has(key)) {
      return false;
    }
    narrator.saving.add(key);
    try {
      const file = fileToWrite(readEntries(narrator), key, narrator.prefix, undefined, made.story === true);
      // The file is being written over: it holds nothing known until done.
      writeEntries(narrator, withoutFile(readEntries(narrator), file));
      const saved = await slotAction(narrator, slot, "save", file);
      // The server saves when the slot is free. A call with another first
      // message that reached it first is what the file holds now: unknown.
      // (`holds`: the first message the slot was asked for, which a story
      // snapshot is filed beside, not under.)
      if (!saved || (holds !== undefined && narrator.holds.get(slot) !== holds)) {
        return false;
      }
      writeEntries(narrator, withEntry(readEntries(narrator), { file, key, at: Date.now(), ...made }));
      return true;
    } finally {
      narrator.saving.delete(key);
    }
  } catch (error) {
    console.warn("[dm] could not save a prompt snapshot", error);
    return false;
  }
}

// Whether two helper calls can run at once without taking a turn's slot, as
// far as the server has said: one that reported no slots is asked one thing
// after another.
export function helperRoom(address: NarratorAddress): boolean {
  const narrator = knownNarrator(address);
  return Boolean(narrator && besideSlotFor(narrator.totalSlots, "second") !== null);
}

// Where a call that is not a table's turn goes on a narrator that keeps
// snapshots: the slot that holds its first message (a turn's rescue, the
// guard's rewrite, an out-of-character answer: the turn's own prompt), else
// the helper slot. On a server with one slot the call takes the turn's, and
// what that slot held is forgotten, so the next turn restores it. Undefined
// for any other narrator.
// `side`: the call belongs to one of two pieces of work that run side by side
// (side-by-side.ts), which keep to a helper slot each.
export function slotForOtherCall(address: NarratorAddress, first: unknown, tools: readonly unknown[] | undefined, side: "first" | "second" | null = null): number | undefined {
  const narrator = knownNarrator(address);
  if (!narrator) {
    return undefined;
  }
  if (typeof first === "string" && tools?.length) {
    const key = promptHeadKey(address, first, tools);
    for (const [slot, held] of narrator.holds) {
      if (held === key) {
        narrator.fresh.delete(slot);
        narrator.ahead.delete(slot);
        return slot;
      }
    }
  }
  const long = typeof first === "string" ? { key: promptHeadKey(address, first, tools), chars: first.length } : undefined;
  const kept = [...narrator.playing.values()].flatMap((turn) => turn.slot ?? []);
  if (!narrator.actions && narrator.playing.size && !kept.length) {
    // More tables than slots: their turns are not pinned, nor is this.
    return undefined;
  }
  const turns = narrator.actions ? undefined : Math.max(0, ...kept) + 1;
  const own = side ? besideSlotFor(narrator.totalSlots, side, turns) : null;
  if (own !== null) {
    // What a reader's instructions left there is gone.
    narrator.helpers.delete(own);
    return narrator.actions ? own : unsavedSlot(narrator.totalSlots, own);
  }
  const helper = helperSlotFor(narrator.totalSlots, long, narrator.helpers, turns);
  if (helper === null) {
    narrator.holds.clear();
    narrator.fresh.clear();
    narrator.ahead.clear();
    return undefined;
  }
  if (long) {
    narrator.helpers.set(helper, { key: long.key, at: Date.now() });
  }
  return narrator.actions ? helper : unsavedSlot(narrator.totalSlots, helper);
}
