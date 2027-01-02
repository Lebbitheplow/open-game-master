// Which of a narrator's slots a table's turns use, and which of a few files
// holds each first message it has read (src/lib/dm/prompt-snapshot.ts).
//
// Dependency-free so scripts/test-enforce-prompt-snapshot.mjs can import it directly.

// How many snapshots one narrator keeps on its disk. llama-server offers no
// way to delete one, so the names are a fixed set written over, oldest use
// first: three tables' rules in and out of a fight fit, and a first message
// that changed (a sheet, a setting, a new version's rules) takes the place
// of the one nobody restores any more. A gpt-oss-20b snapshot of a 37K-token
// prompt is 490 MB (BC-250, 2026-11-14), so about 3 GB in all.
export const SNAPSHOT_FILES = 6;
// And how many snapshots of a story it keeps beside them (prompt-snapshot.ts
// keepPromptAhead): one a table at play, under names of their own, so a
// story never writes over a table's rules. A story's file holds the rules,
// the state and the transcript, 1.2 to 1.4 GB at 60K tokens. So a narrator
// has at most eight files, a table at most three of them: its rules in and
// out of a fight, and its story.
export const STORY_FILES = 2;

export type SnapshotEntry = {
  file: string;
  // The first message the file holds (turnHeadKey).
  key: string;
  // When it was last written or restored.
  at: number;
  // Written while the server could still go back to the first message: after
  // a warm-up or a turn's first call, not at the end of a turn.
  clean?: boolean;
  // The fight's rules it holds after the first message (a hash), if any.
  fight?: string;
  // A table's story, not a first message: one of the STORY_FILES.
  story?: boolean;
};

// The slot a table's turns are pinned to. A server's last slot is left to
// everything else sent to it (the claims reader, summaries, another table's
// helper calls) when it has more than one: a helper call that took the turn's
// slot threw its prompt away. On four slots or more the turns keep two, on
// fewer one, and the helpers have the rest (helperSlotFor). The tables share
// the turns' slots in the order they arrived; one that finds another's prompt
// there has its own put back in a second or two.
function turnSlots(total: number): number {
  return total >= 4 ? 2 : 1;
}

export function turnSlotFor(totalSlots: number, ordinal: number): number {
  return Math.abs(Math.floor(ordinal)) % turnSlots(Math.floor(totalSlots));
}

// How long after its last turn a table still counts as playing, for a server
// that saves no snapshots.
export const TABLE_PLAYS_MS = 30 * 60_000;

// The table's turn on a server that saves no snapshots: when each last played.
export type TableTurn = { slot: number | null; at: number };

// The slot a table's turns keep on a server that saves no snapshots, or null
// when there are not enough. Nothing puts a prompt back there, so two tables
// on one slot would each read their whole prompt every turn: every table that
// plays has a slot of its own, with the last left to the helpers. With more
// tables than that none is pinned, and the server chooses, which sends each
// call to the slot that holds most of its prompt. Notes the turn in `tables`.
export function tableTurnSlot(tables: Map<string, TableTurn>, table: string, totalSlots: number, now: number): number | null {
  for (const [id, turn] of tables) {
    if (now - turn.at > TABLE_PLAYS_MS) {
      tables.delete(id);
    }
  }
  tables.set(table, { slot: tables.get(table)?.slot ?? null, at: now });
  if (tables.size > Math.floor(totalSlots) - 1) {
    for (const turn of tables.values()) {
      turn.slot = null;
    }
    return null;
  }
  const own = tables.get(table)!;
  if (own.slot === null) {
    const taken = new Set([...tables.values()].map((turn) => turn.slot));
    own.slot = 0;
    while (taken.has(own.slot)) {
      own.slot += 1;
    }
  }
  return own.slot;
}

// The server's own number for a slot chosen above, where no snapshot can put a
// prompt back: counted from the last. llama-server's slots share one cache by
// default, and when it is full the server empties the idle slot with the
// lowest number, so that must be a helper's 3K and not a table's 50K.
export function unsavedSlot(totalSlots: number, slot: number): number {
  return Math.floor(totalSlots) - 1 - slot;
}

// Whether a snapshot can stand in for what a server forgot: one written while
// it could still go back to the first message, with this fight's rules when
// one is on (a snapshot of a fight serves out of one as well).
export function snapshotServes(entry: SnapshotEntry | undefined, fight: string | undefined): boolean {
  return Boolean(entry?.clean) && (!fight || entry?.fight === fight);
}

// What each helper slot was last sent as a first message, and when.
export type HelperHold = { key: string; at: number };

// A first message shorter than this is read in a second or two: it goes to
// the last slot, and never takes one that holds a reader's long instructions.
export const LONG_HELPER_CHARS = 4_000;

// The slot a call that is not a turn goes to, or null on a server with one
// slot, where it shares the turn's. The readers of a turn (claims-logic.ts
// readerSystem, item-claims.ts) each open with some 2,500 tokens that never
// change, but not the same ones: sent to one slot in turn, each read its own
// again, 6 to 8 seconds apiece on a BC-250 and two or three a turn
// (2026-12-22). With slots to spare, each first message keeps its own.
// `turns`: how many slots the turns have, where that is not turnSlots's.
export function helperSlotFor(totalSlots: number, first?: { key: string; chars: number }, holds?: ReadonlyMap<number, HelperHold>, turns?: number): number | null {
  const total = Math.floor(totalSlots);
  if (total < 2) {
    return null;
  }
  if (total < 3 || !first || first.chars < LONG_HELPER_CHARS) {
    return total - 1;
  }
  const own = turns ?? turnSlots(total);
  const slots = Array.from({ length: total - 1 - own }, (_, index) => index + own);
  if (!slots.length) {
    return total - 1;
  }
  return (
    slots.find((slot) => holds?.get(slot)?.key === first.key) ??
    slots.find((slot) => !holds?.has(slot)) ??
    slots.reduce((oldest, slot) => ((holds?.get(slot)?.at ?? 0) < (holds?.get(oldest)?.at ?? 0) ? slot : oldest))
  );
}

// The slot for a call of one of two pieces of work that run side by side
// (side-by-side.ts): the last for the first, the one before it for the second,
// and never a turn's. Null where the server has no second slot to spare.
export function besideSlotFor(totalSlots: number, side: "first" | "second", turns?: number): number | null {
  const total = Math.floor(totalSlots);
  return total - (turns ?? turnSlots(total)) >= 2 ? total - (side === "first" ? 1 : 2) : null;
}

export function snapshotFileName(prefix: string, index: number): string {
  return `${prefix}-${index}.bin`;
}

export function storyFileName(prefix: string, index: number): string {
  return `${prefix}-story-${index}.bin`;
}

// The file a first message is saved to: the one that already holds it, else
// a name not used yet, else the one used longest ago. A story (`story`) is
// kept among the stories' own names and never takes a first message's file.
export function fileToWrite(entries: readonly SnapshotEntry[], key: string, prefix: string, files = SNAPSHOT_FILES, story = false): string {
  const own = entries.find((entry) => entry.key === key);
  if (own) {
    return own.file;
  }
  const names = Array.from({ length: story ? STORY_FILES : files }, (_, index) => (story ? storyFileName(prefix, index) : snapshotFileName(prefix, index)));
  const unused = names.find((name) => !entries.some((entry) => entry.file === name));
  if (unused) {
    return unused;
  }
  return entries.filter((entry) => names.includes(entry.file)).sort((a, b) => a.at - b.at)[0].file;
}

// The entries after a file was written or restored: one entry per file and
// per first message, newest use recorded.
export function withEntry(entries: readonly SnapshotEntry[], entry: SnapshotEntry): SnapshotEntry[] {
  return [...entries.filter((other) => other.file !== entry.file && other.key !== entry.key), entry];
}

export function withoutFile(entries: readonly SnapshotEntry[], file: string): SnapshotEntry[] {
  return entries.filter((entry) => entry.file !== file);
}

// What the server's answer to an action it does not know says about it:
// a llama-server started with --slot-save-path refuses the action by name
// (400, "Invalid action"), one started without it says so (501), and
// anything else is not a llama-server that keeps slots.
export function slotActionsOffered(status: number, body: string): boolean {
  return status === 400 && /invalid action/i.test(body);
}

// A slot that has read nothing since its server started: whatever the app
// believed it held is gone (the server was restarted).
export function slotIsEmpty(slots: unknown, slot: number): boolean {
  if (!Array.isArray(slots)) {
    return false;
  }
  const row = slots.find((entry) => entry && typeof entry === "object" && Number((entry as { id?: unknown }).id) === slot) as
    | { id_task?: unknown; n_prompt_tokens?: unknown }
    | undefined;
  if (!row) {
    return false;
  }
  return Number(row.id_task) === -1 || Number(row.n_prompt_tokens) === 0;
}
