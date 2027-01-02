import { getDatabase, nowIso } from "@/lib/db/core";
import { getRename, markRenameUndone, recordRename, renameChanges, type CodexRename } from "@/lib/db/codex";
import { listLocations, getLocation } from "@/lib/db/locations";
import { embedPendingLore } from "@/lib/db/lore";
import { listNotesVisibleTo } from "@/lib/db/notes";
import { getNpcById, listNpcs, touchCast } from "@/lib/db/npcs";
import { publishEphemeral } from "@/lib/events";
import { mergeAliases } from "@/lib/dm/entity-logic";
import { textKey } from "@/lib/language/text-logic";
import { isStorytellerFact, parseKnownBy } from "@/lib/dm/fact-logic";
import { forgetCodexScan } from "@/lib/codex/codex";
import { getWorldDoc, hasWorldDoc } from "@/lib/db/world-forge";
import { refOf } from "@/lib/worldforge/model";
import { docTexts } from "@/lib/worldforge/rename-texts";
import { toldFact, toldNewsLine } from "@/lib/world/news-told-logic";
import { WORLD, worldSession, type WorldSession } from "@/lib/codex/rename-world";
import type { CodexKind } from "@/lib/codex/codex-logic";
import {
  planRename,
  planUndo,
  renameRefusal,
  type RenameCell,
  type RenameChange,
  type RenameGroup,
  type RenameGroupPreview,
} from "@/lib/codex/rename-logic";

// Rename everywhere (notes wave C1; the rules are rename-logic.ts): every
// record the table keeps that names this person or place, read, previewed,
// written in one transaction and kept for an undo.

// The tables and columns a rename may write, and nothing else: a change read
// back from the undo log names its table and column, and only these are
// ever written to.
const WRITABLE: Record<string, readonly string[]> = {
  npcs: ["name", "aliases_json", "face_seed", "trait", "location", "goals_json", "relations_json"],
  locations: ["name", "aliases_json", "layout_description", "connections_json", "parent_name"],
  relationships: ["subject_name", "memories_json"],
  factions: ["blurb", "goal"],
  campaigns: ["story_arc_json"],
  lore_entries: ["title", "body"],
  campaign_notes: ["title", "body"],
  world_facts: ["subject", "fact"],
  quests: ["title", "objectives_json"],
  chapters: ["title", "summary", "highlights_json"],
  campaign_messages: ["content", "speech_json", "speaker_json", "variants_json", "spoken_json"],
  dm_beats: ["body"],
  scene_chunks: ["text"],
  session_recaps: ["party_json", "gm_json"],
  session_recap_seats: ["seat_json"],
};

// The session recaps (notes wave R1) are kept by campaign and session
// number (and seat), not by an id of their own: a change names their row
// by those columns, as a JSON list, in the column order here.
const KEYS: Record<string, readonly string[]> = {
  session_recaps: ["campaign_id", "number"],
  session_recap_seats: ["campaign_id", "number", "user_id"],
};

function rowKey(...parts: Array<string | number>): string {
  return JSON.stringify(parts);
}

// The WHERE clause and its values for a change's row.
function whereRow(table: string, id: string): { sql: string; args: unknown[] } | null {
  const columns = KEYS[table];
  if (!columns) {
    return { sql: "id = ?", args: [id] };
  }
  let parts: unknown;
  try {
    parts = JSON.parse(id);
  } catch {
    return null;
  }
  if (!Array.isArray(parts) || parts.length !== columns.length) {
    return null;
  }
  return { sql: columns.map((column) => `${column} = ?`).join(" AND "), args: parts };
}

// A person's faceSeed: the name their stand-in face was first drawn from.
type Subject = { kind: CodexKind; id: string; name: string; aliases: string[]; faceSeed?: string };

function subjectOf(campaignId: string, kind: CodexKind, id: string): Subject | null {
  if (kind === "person") {
    const npc = getNpcById(id);
    return npc && npc.campaignId === campaignId ? { kind, id, name: npc.name, aliases: npc.aliases, faceSeed: npc.faceSeed } : null;
  }
  const place = getLocation(id);
  return place && place.campaignId === campaignId ? { kind, id, name: place.name, aliases: place.aliases } : null;
}

function rows<T>(sql: string, ...args: unknown[]): T[] {
  return getDatabase().prepare(sql).all(...args) as T[];
}

// Who asked: their own notes are theirs to change, and the storyteller's own
// secret facts are changed for everyone but quoted only to a seat that may
// read them (an AI table's lead may not, src/lib/dm/viewer.ts).
// `worldGroup` says the reader's dialog lists WorldForge's texts as their own
// group. An app built before that group existed has no words for it, so for
// such a reader those texts are counted with the entries they describe.
export type RenameViewer = { userId: string; storyteller: boolean; worldGroup?: boolean };

// Every stored text the rename reads, for the GM who asked. Notes are the
// ones that GM may read: another player's private notes are their own words,
// and are left as written.
function cellsFor(campaignId: string, subject: Subject, viewer: RenameViewer): RenameCell[] {
  const cells: RenameCell[] = [];
  const add = (group: RenameGroup, table: string, id: string, column: string, value: string | null, label: string, json = false) => {
    if (value) {
      cells.push({ group, table, id, column, value, label, ...(json ? { json } : {}) });
    }
  };
  // Each record's name by its WorldForge ref, for the document's texts below.
  const names = new Map<string, string>();
  // The person or place themselves is changed structurally (below); every
  // other person and place that mentions them is a text like any other.
  for (const row of rows<{ id: string; name: string; trait: string; location: string; goals_json: string; relations_json: string }>(
    `SELECT id, name, trait, location, goals_json, relations_json FROM npcs WHERE campaign_id = ?`,
    campaignId,
  )) {
    names.set(refOf("npc", row.id), row.name);
    add("entries", "npcs", row.id, "trait", row.trait, row.name);
    add("entries", "npcs", row.id, "location", row.location, row.name);
    add("entries", "npcs", row.id, "goals_json", row.goals_json, row.name, true);
    add("entries", "npcs", row.id, "relations_json", row.relations_json, row.name, true);
  }
  for (const place of listLocations(campaignId)) {
    names.set(refOf("location", place.id), place.name);
    if (subject.kind === "place" && place.id === subject.id) {
      add("entries", "locations", place.id, "layout_description", place.layoutDescription, place.name);
      continue;
    }
    add("entries", "locations", place.id, "layout_description", place.layoutDescription, place.name);
    add("entries", "locations", place.id, "connections_json", JSON.stringify(place.connections), place.name, true);
    add("entries", "locations", place.id, "parent_name", place.parentName, place.name);
  }
  for (const row of rows<{ id: string; subject_name: string; character_name: string; memories_json: string }>(`SELECT id, subject_name, character_name, memories_json FROM relationships WHERE campaign_id = ?`, campaignId)) {
    add("entries", "relationships", row.id, "subject_name", row.subject_name, row.character_name);
    add("entries", "relationships", row.id, "memories_json", row.memories_json, row.character_name, true);
  }
  for (const row of rows<{ id: string; name: string; blurb: string; goal: string }>(`SELECT id, name, blurb, goal FROM factions WHERE campaign_id = ?`, campaignId)) {
    names.set(refOf("faction", row.id), row.name);
    add("entries", "factions", row.id, "blurb", row.blurb, row.name);
    add("entries", "factions", row.id, "goal", row.goal, row.name);
  }
  for (const row of rows<{ id: string; story_arc_json: string }>(`SELECT id, story_arc_json FROM campaigns WHERE id = ?`, campaignId)) {
    add("entries", "campaigns", row.id, "story_arc_json", row.story_arc_json, "", true);
  }
  for (const row of rows<{ id: string; title: string; body: string }>(`SELECT id, title, body FROM lore_entries WHERE campaign_id = ?`, campaignId)) {
    names.set(refOf("lore", row.id), row.title);
    add("lore", "lore_entries", row.id, "title", row.title, row.title);
    add("lore", "lore_entries", row.id, "body", row.body, row.title);
  }
  // WorldForge's own words about the same people and places: each entry's
  // article, hidden truth, notes and written fields, the secrets, the dated
  // events, the stubs and the names on the atlas. The storyteller's world
  // block quotes them, so they follow the name. What is the GM's alone there
  // is changed for everyone and quoted only to a seat that may read it, as
  // the storyteller's facts are.
  if (hasWorldDoc(campaignId)) {
    const group: RenameGroup = viewer.worldGroup ? "world" : "entries";
    for (const text of docTexts(getWorldDoc(campaignId), names)) {
      cells.push({ group, table: WORLD, id: text.id, column: text.column, value: text.value, label: text.label, max: text.max, ...(text.secret && !viewer.storyteller ? { quiet: true } : {}) });
    }
  }
  for (const note of listNotesVisibleTo(campaignId, viewer.userId, true)) {
    add("notes", "campaign_notes", note.id, "title", note.title, note.title || "");
    add("notes", "campaign_notes", note.id, "body", note.body, note.title || "");
  }
  for (const row of rows<{ id: string; subject: string; fact: string; known_by: string; source: string }>(
    `SELECT id, subject, fact, known_by, source FROM world_facts WHERE campaign_id = ? AND status = 'active'`,
    campaignId,
  )) {
    // News the party heard still holds the GM's note behind it: renamed with
    // the rest, and counted, never quoted to a seat that plays.
    const told = toldFact(row);
    const quiet = !viewer.storyteller && (isStorytellerFact(parseKnownBy(row.known_by)) || told.fact !== row.fact || told.subject !== row.subject);
    for (const column of ["subject", "fact"] as const) {
      if (row[column]) {
        cells.push({ group: "facts", table: "world_facts", id: row.id, column, value: row[column], label: row.subject, ...(quiet ? { quiet } : {}), ...(column === "subject" ? { pointer: true } : {}) });
      }
    }
  }
  for (const row of rows<{ id: string; title: string; objectives_json: string }>(`SELECT id, title, objectives_json FROM quests WHERE campaign_id = ?`, campaignId)) {
    add("quests", "quests", row.id, "title", row.title, row.title);
    add("quests", "quests", row.id, "objectives_json", row.objectives_json, row.title, true);
  }
  for (const row of rows<{ id: string; chapter_index: number; title: string; summary: string; highlights_json: string }>(`SELECT id, chapter_index, title, summary, highlights_json FROM chapters WHERE campaign_id = ?`, campaignId)) {
    const label = row.title ? `${row.chapter_index}. ${row.title}` : String(row.chapter_index);
    add("chapters", "chapters", row.id, "title", row.title, label);
    add("chapters", "chapters", row.id, "summary", row.summary, label);
    add("chapters", "chapters", row.id, "highlights_json", row.highlights_json, label, true);
  }
  // What the story said: the GM's and the system's lines (a player's own
  // words stay theirs), the GM's written beats, and the memory index's copy
  // of the transcript, so recall finds the new name.
  for (const row of rows<{ id: string; seq: number; author_type: string; content: string; speech_json: string | null; speaker_json: string | null; variants_json: string | null; spoken_json: string | null }>(
    `SELECT id, seq, author_type, content, speech_json, speaker_json, variants_json, spoken_json FROM campaign_messages WHERE campaign_id = ? AND author_type IN ('dm', 'system') ORDER BY seq`,
    campaignId,
  )) {
    if (row.content) {
      // A news line from before the party was told less than the GM.
      const quiet = !viewer.storyteller && row.author_type === "system" && toldNewsLine(row.content) !== row.content;
      cells.push({ group: "story", table: "campaign_messages", id: row.id, column: "content", value: row.content, label: "", ...(quiet ? { quiet } : {}) });
    }
    add("story", "campaign_messages", row.id, "speech_json", row.speech_json, "", true);
    add("story", "campaign_messages", row.id, "speaker_json", row.speaker_json, "", true);
    add("story", "campaign_messages", row.id, "variants_json", row.variants_json, "", true);
    add("story", "campaign_messages", row.id, "spoken_json", row.spoken_json, "", true);
  }
  for (const row of rows<{ id: string; body: string }>(`SELECT id, body FROM dm_beats WHERE campaign_id = ?`, campaignId)) {
    add("story", "dm_beats", row.id, "body", row.body, "");
  }
  for (const row of rows<{ id: string; text: string }>(`SELECT id, text FROM scene_chunks WHERE campaign_id = ?`, campaignId)) {
    // The index's copy of lines already shown above: changed, never sampled twice.
    cells.push({ group: "story", table: "scene_chunks", id: row.id, column: "text", value: row.text, label: "", quiet: true });
  }
  // The session recaps (notes wave R1): the party's, every seat's own, and
  // the GM's track, so a recap read after the rename says the new name. The
  // GM's track holds the storyteller's secrets: changed for everyone, quoted
  // only to a seat that may read them, as the facts are.
  for (const row of rows<{ number: number; party_json: string; gm_json: string }>(
    `SELECT number, party_json, gm_json FROM session_recaps WHERE campaign_id = ? ORDER BY number`,
    campaignId,
  )) {
    const label = `Session ${row.number}`;
    const id = rowKey(campaignId, row.number);
    if (row.party_json) {
      cells.push({ group: "recaps", table: "session_recaps", id, column: "party_json", value: row.party_json, label, json: true, readable: true });
    }
    if (row.gm_json) {
      cells.push({ group: "recaps", table: "session_recaps", id, column: "gm_json", value: row.gm_json, label, json: true, readable: true, ...(viewer.storyteller ? {} : { quiet: true }) });
    }
  }
  for (const row of rows<{ number: number; user_id: string; character_name: string; seat_json: string }>(
    `SELECT number, user_id, character_name, seat_json FROM session_recap_seats WHERE campaign_id = ? AND seat_json != '' ORDER BY number, character_name`,
    campaignId,
  )) {
    const label = row.character_name ? `Session ${row.number}, ${row.character_name}` : `Session ${row.number}`;
    cells.push({ group: "recaps", table: "session_recap_seats", id: rowKey(campaignId, row.number, row.user_id), column: "seat_json", value: row.seat_json, label, json: true, readable: true });
  }
  return cells;
}

// The person or place's own record: the new name, and the old one kept as a
// name they answer to, so recall, the merge review and a story that still
// says the old name all find them.
function ownChanges(subject: Subject, to: string): RenameChange[] {
  const table = subject.kind === "person" ? "npcs" : "locations";
  const aliases = mergeAliases(subject.aliases.filter((alias) => textKey(alias) !== textKey(to)), subject.name);
  const changes: RenameChange[] = [
    { group: "entries", table, id: subject.id, column: "name", before: subject.name, after: to.trim(), count: 1 },
  ];
  const before = JSON.stringify(subject.aliases);
  const after = JSON.stringify(aliases);
  if (before !== after) {
    changes.push({ group: "entries", table, id: subject.id, column: "aliases_json", before, after, count: 0 });
  }
  // A person with no portrait draws a stand-in face picked from their name
  // (src/lib/placeholders.ts npcFaceSeed). The name it was picked from is
  // kept, so the table goes on seeing the face it knows.
  if (subject.kind === "person" && !subject.faceSeed) {
    changes.push({ group: "entries", table, id: subject.id, column: "face_seed", before: "", after: subject.name, count: 0 });
  }
  return changes;
}

function takenNames(campaignId: string, subject: Subject): string[] {
  return subject.kind === "person"
    ? listNpcs(campaignId).filter((npc) => npc.id !== subject.id).flatMap((npc) => [npc.name])
    : listLocations(campaignId).filter((place) => place.id !== subject.id).flatMap((place) => [place.name, ...place.aliases]);
}

export type RenamePreview = {
  from: string;
  to: string;
  groups: RenameGroupPreview[];
  total: number;
};

export function previewRename(campaignId: string, kind: CodexKind, id: string, to: string, viewer: RenameViewer): RenamePreview | { error: string } {
  const subject = subjectOf(campaignId, kind, id);
  if (!subject) {
    return { error: kind === "person" ? "That person is not in this campaign." : "That place is not in this campaign." };
  }
  const refusal = renameRefusal(subject.name, to, takenNames(campaignId, subject));
  if (refusal) {
    return { error: refusal };
  }
  const plan = planRename(cellsFor(campaignId, subject, viewer), subject.name, to.trim());
  // The name itself is one more change among the entries.
  const entries = plan.groups.find((group) => group.group === "entries");
  const groups = entries
    ? plan.groups.map((group) => (group.group === "entries" ? { ...group, count: group.count + 1, records: group.records + 1 } : group))
    : [{ group: "entries" as const, count: 1, records: 1, samples: [], quiet: 0 }, ...plan.groups];
  return { from: subject.name, to: to.trim(), groups, total: plan.total + 1 };
}

function writeChange(change: RenameChange, value: string, world: WorldSession) {
  if (change.table === WORLD) {
    world.write(change, value);
    return;
  }
  const columns = WRITABLE[change.table];
  if (!columns?.includes(change.column)) {
    throw new Error(`A rename may not write ${change.table}.${change.column}.`);
  }
  const where = whereRow(change.table, change.id);
  if (!where) {
    throw new Error(`A rename may not write ${change.table} row ${change.id}.`);
  }
  getDatabase().prepare(`UPDATE ${change.table} SET ${change.column} = ? WHERE ${where.sql}`).run(value, ...where.args);
}

function readCell(change: RenameChange, world: WorldSession): string | null {
  if (change.table === WORLD) {
    return world.read(change);
  }
  const columns = WRITABLE[change.table];
  if (!columns?.includes(change.column)) {
    return null;
  }
  const where = whereRow(change.table, change.id);
  if (!where) {
    return null;
  }
  const row = getDatabase().prepare(`SELECT ${change.column} AS value FROM ${change.table} WHERE ${where.sql}`).get(...where.args) as { value: string | null } | undefined;
  return row ? (row.value ?? "") : null;
}

// A party recap the rename wrote counts as changed (its updated_at), so a
// recap already posted to Discord offers "Update the post" to its GM. It is
// never posted again on its own: only a recap being written fires the
// Discord post (src/lib/discord/recap-post.ts recapReady), and a rename
// writes none.
function touchRecaps(changes: readonly RenameChange[]): number[] {
  const numbers = new Set<number>();
  for (const change of changes) {
    if (change.table === "session_recaps" && change.column === "party_json") {
      const where = whereRow(change.table, change.id);
      if (where) {
        getDatabase().prepare(`UPDATE session_recaps SET updated_at = ? WHERE ${where.sql}`).run(nowIso(), ...where.args);
        numbers.add(Number(where.args[1]));
      }
    } else if (change.table === "session_recaps" || change.table === "session_recap_seats") {
      const where = whereRow(change.table, change.id);
      if (where) numbers.add(Number(where.args[1]));
    }
  }
  return [...numbers];
}

// Every seat hears that the record changed: the snapshot is read again, and
// the panels that read their own lists read them again.
function announce(campaignId: string, recaps: readonly number[] = [], world = false) {
  forgetCodexScan(campaignId);
  // An open World tab or WorldForge reads its document again.
  if (world) {
    publishEphemeral(campaignId, "world_updated", { at: Date.now() });
  }
  touchCast(campaignId);
  publishEphemeral(campaignId, "names_rewritten", {});
  publishEphemeral(campaignId, "lore_updated", {});
  publishEphemeral(campaignId, "facts_updated", {});
  publishEphemeral(campaignId, "quests_updated", {});
  publishEphemeral(campaignId, "relationships_updated", {});
  publishEphemeral(campaignId, "codex_updated", {});
  for (const number of recaps) {
    publishEphemeral(campaignId, "session_recap_updated", { number, status: "ready" });
  }
}

// A changed lore entry is indexed again, so search finds it by its new words.
function reindex(campaignId: string, changes: readonly RenameChange[]) {
  const lore = changes.filter((change) => change.table === "lore_entries").map((change) => change.id);
  if (lore.length) {
    const clear = getDatabase().prepare(`UPDATE lore_entries SET embedding = NULL WHERE id = ?`);
    for (const id of new Set(lore)) {
      clear.run(id);
    }
    void embedPendingLore(campaignId).catch(() => undefined);
  }
}

export type RenameResult = { rename: Pick<CodexRename, "id" | "from" | "to" | "total">; groups: RenameGroupPreview[] };

// Applies the rename, leaving out the groups the GM unticked. One
// transaction: a failure part way writes nothing.
export function applyRename(input: {
  campaignId: string;
  kind: CodexKind;
  id: string;
  to: string;
  skip: RenameGroup[];
  userId: string;
  storyteller: boolean;
  worldGroup?: boolean;
}): RenameResult | { error: string } {
  const subject = subjectOf(input.campaignId, input.kind, input.id);
  if (!subject) {
    return { error: input.kind === "person" ? "That person is not in this campaign." : "That place is not in this campaign." };
  }
  const refusal = renameRefusal(subject.name, input.to, takenNames(input.campaignId, subject));
  if (refusal) {
    return { error: refusal };
  }
  const to = input.to.trim();
  const skip = new Set<RenameGroup>(input.skip.filter((group) => group !== "entries"));
  const plan = planRename(
    cellsFor(input.campaignId, subject, { userId: input.userId, storyteller: input.storyteller, worldGroup: input.worldGroup }).filter((cell) => !skip.has(cell.group)),
    subject.name,
    to,
  );
  const changes = [...ownChanges(subject, to), ...plan.changes];
  const total = plan.total + 1;
  let rename: CodexRename;
  let recaps: number[] = [];
  let worldChanged = false;
  try {
    rename = getDatabase().transaction(() => {
      const world = worldSession(input.campaignId);
      for (const change of changes) {
        writeChange(change, change.after, world);
      }
      worldChanged = world.save();
      recaps = touchRecaps(changes);
      if (subject.kind === "place") {
        getDatabase().prepare(`UPDATE locations SET updated_at = ? WHERE id = ?`).run(nowIso(), subject.id);
      }
      return recordRename({ campaignId: input.campaignId, kind: input.kind, subjectId: input.id, from: subject.name, to, changes, total, userId: input.userId });
    })();
  } catch (error) {
    console.error(`[codex] ${input.campaignId}: rename failed (${error instanceof Error ? error.message : "error"})`);
    return { error: "The rename could not be written, and nothing was changed. Try again." };
  }
  reindex(input.campaignId, changes);
  announce(input.campaignId, recaps, worldChanged);
  return { rename: { id: rename.id, from: rename.from, to: rename.to, total: rename.total }, groups: plan.groups };
}

// Puts every text back as it was before the rename, except one edited since,
// which keeps its edit. The person or place takes the old name back.
export function undoRename(campaignId: string, renameId: string): { restored: number; kept: number; from: string; to: string } | { error: string } {
  const rename = getRename(renameId);
  if (!rename || rename.campaignId !== campaignId) {
    return { error: "That rename is not in this campaign." };
  }
  if (rename.undoneAt) {
    return { error: "That rename was already undone." };
  }
  const subject = subjectOf(campaignId, rename.kind, rename.subjectId);
  if (!subject) {
    return { error: "That entry is gone, so the rename cannot be undone." };
  }
  const changes = renameChanges(renameId);
  // The old name back: refused when something else took it since.
  if (renameRefusal(subject.name, rename.from, takenNames(campaignId, subject)) && subject.name !== rename.from) {
    return { error: `${rename.from} is now somebody or somewhere else, so the rename cannot be undone.` };
  }
  const reading = worldSession(campaignId);
  const { restore, kept } = planUndo(changes, (change) => readCell(change, reading));
  let recaps: number[] = [];
  let worldChanged = false;
  try {
    getDatabase().transaction(() => {
      const world = worldSession(campaignId);
      for (const change of restore) {
        writeChange(change, change.before, world);
      }
      worldChanged = world.save();
      recaps = touchRecaps(restore);
      markRenameUndone(renameId);
    })();
  } catch (error) {
    console.error(`[codex] ${campaignId}: undo failed (${error instanceof Error ? error.message : "error"})`);
    return { error: "The undo could not be written, and nothing was changed. Try again." };
  }
  reindex(campaignId, restore);
  announce(campaignId, recaps, worldChanged);
  return { restored: restore.length, kept, from: rename.from, to: rename.to };
}
