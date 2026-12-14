import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { insertCopy, sourceRows } from "@/lib/db/content-copy-rows";
import { realmFor } from "@/lib/db/content-copy-realms";
import type { CopyContext } from "@/lib/db/content-copy";
import { listChapters } from "@/lib/db/chapters";
import { normalizeStoryArc, publicActs } from "@/lib/dm/arc-logic";
import { storySoFar } from "@/lib/story-so-far-logic";
import { EARLIER_EVENT_SEQ, libraryBondKey, prologueBody } from "@/lib/sequel-logic";
import { dedupeName } from "@/lib/workshop/import";
import { textKey } from "@/lib/language/text-logic";

// Continuing a campaign in a new one (issue 1352: "start a new campaign in
// said other world with the same cast/facts"). It is one more kind of an
// ordinary import from a played campaign, "Continue the story", so the
// creator's Start from picker offers it beside the cast, places and region
// maps it leans on (src/lib/workshop/import-kinds.ts brings those with it).
// On top of that copy it carries what a plain import leaves behind as the
// source table's play:
//
//   - the cast as the party met them: who was met and whose name was heard
//     (content-copy.ts copyNpcRow reads context.story);
//   - what the party knows: every active fact the party holds;
//   - the story so far, as a pinned prologue lore entry;
//   - each hero's standing with the cast, keyed by the library character
//     until its player brings that character here, when it moves onto the
//     hero's sheet (bindSequelRelationships);
//   - each hero's earlier deeds (character events), copied here under
//     EARLIER_EVENT_SEQ.
//
// Why the events are copied rather than left where they are: a campaign's
// rows go with it when it is deleted (character_events cascades on its
// campaign), and the old campaign may well be deleted once the sequel runs.
// A copy keyed to the sequel survives that with no change to the table, the
// delete path or the schema revision, and its seq marks it as earlier than
// this story, so the sequel's rollback, compaction and session log never
// count it as their own.

// Whether a source has a story to continue: a played campaign with chapters
// told, people met, things the party learned or deeds on record. A workshop
// has none.
export function storyToContinue(sourceId: string): boolean {
  const db = getDatabase();
  const kind = (db.prepare(`SELECT kind FROM campaigns WHERE id = ?`).get(sourceId) as { kind?: string } | undefined)?.kind;
  if (!kind || kind === "workshop") {
    return false;
  }
  const any = (sql: string) => Boolean(db.prepare(sql).get(sourceId));
  return (
    any(`SELECT 1 FROM chapters WHERE campaign_id = ? AND status = 'closed' LIMIT 1`) ||
    any(`SELECT 1 FROM npcs WHERE campaign_id = ? AND (met_at <> '' OR heard_at <> '') LIMIT 1`) ||
    any(`SELECT 1 FROM world_facts WHERE campaign_id = ? AND status = 'active' AND known_by = 'party' LIMIT 1`) ||
    any(`SELECT 1 FROM character_events WHERE campaign_id = ? AND library_character_id IS NOT NULL LIMIT 1`) ||
    any(`SELECT 1 FROM campaigns WHERE id = ? AND story_summary <> ''`)
  );
}

// Writes the story's half of a sequel. Runs inside the import's transaction
// after the cast and places have been copied, so relationships and facts
// find them. Returns how many rows it wrote.
export function copySequel(context: CopyContext): number {
  return copyFacts(context) + writePrologue(context) + copyRelationships(context) + copyEarlierEvents(context);
}

// The facts the party holds, as the sequel's opening knowledge. A secret the
// GM kept, and anything superseded or retired, stays behind; a fact the
// target already holds word for word is not doubled.
function copyFacts(context: CopyContext): number {
  const db = getDatabase();
  const here = new Set(
    (db.prepare(`SELECT fact FROM world_facts WHERE campaign_id = ? AND status = 'active'`).all(context.campaignId) as Array<{ fact: string }>).map((row) => textKey(row.fact)),
  );
  let written = 0;
  for (const row of sourceRows("world_facts", context.sourceId)) {
    if (row.status !== "active" || row.known_by !== "party" || here.has(textKey(String(row.fact ?? "")))) {
      continue;
    }
    here.add(textKey(String(row.fact ?? "")));
    insertCopy("world_facts", row, {
      id: crypto.randomUUID(),
      campaign_id: context.campaignId,
      // A seq of the old table's transcript means nothing in this one.
      source_seq: null,
      embedding: null,
      realm_id: row.realm_id ? realmFor(context, row.realm_id) : "",
      created_at: context.now,
      updated_at: context.now,
    });
    written += 1;
  }
  return written;
}

// The story so far as a pinned, party-visible lore entry: what a returning
// table is told at the door, from the chapters and the recaps the Story tab
// already shows every member. Nothing secret: no arc, no milestone.
function writePrologue(context: CopyContext): number {
  const db = getDatabase();
  const source = db.prepare(`SELECT title, story_arc_json, story_summary FROM campaigns WHERE id = ?`).get(context.sourceId) as
    | { title: string; story_arc_json: string | null; story_summary: string | null }
    | undefined;
  if (!source) {
    return 0;
  }
  const arc = normalizeStoryArc(parseJson(source.story_arc_json ?? "", null));
  const story = storySoFar({ chapters: listChapters(context.sourceId), acts: arc ? publicActs(arc) : [] });
  const body = prologueBody(story, source.story_summary ?? "");
  if (!body) {
    return 0;
  }
  const taken = new Set((db.prepare(`SELECT title FROM lore_entries WHERE campaign_id = ?`).all(context.campaignId) as Array<{ title: string }>).map((row) => textKey(row.title)));
  const title = `Prologue: ${source.title}`.slice(0, 200);
  if (taken.has(textKey(title))) {
    // An earlier continue already wrote it, and the GM may have edited it.
    return 0;
  }
  db.prepare(
    `INSERT INTO lore_entries (id, campaign_id, category, title, body, tags_json, pinned, visibility, image_path, style, realm_id, created_at, updated_at)
     VALUES (?, ?, 'history', ?, ?, ?, 1, 'party', '', 'plain', '', ?, ?)`,
  ).run(crypto.randomUUID(), context.campaignId, dedupeName(title, taken), body, JSON.stringify(["prologue"]), context.now, context.now);
  return 1;
}

// Each hero's standing with the cast. A relationship is keyed by the hero's
// sheet, and the sequel has no sheets yet, so it is keyed by the library
// character behind the sheet until that character takes a seat here. A hero
// with no library character (a companion, a sheet built at the table) has
// nothing to carry it.
function copyRelationships(context: CopyContext): number {
  const db = getDatabase();
  const libraryOf = db.prepare(`SELECT library_character_id FROM character_sheets WHERE id = ?`);
  const exists = db.prepare(`SELECT 1 FROM relationships WHERE campaign_id = ? AND character_id = ? AND subject_name = ?`);
  let written = 0;
  for (const row of sourceRows("relationships", context.sourceId)) {
    const library = (libraryOf.get(row.character_id) as { library_character_id?: string | null } | undefined)?.library_character_id;
    if (!library) {
      continue;
    }
    const key = libraryBondKey(library);
    if (exists.get(context.campaignId, key, row.subject_name)) {
      continue;
    }
    insertCopy("relationships", row, {
      id: crypto.randomUUID(),
      campaign_id: context.campaignId,
      character_id: key,
      subject_id: row.subject_id ? (context.resolve("npcs", String(row.subject_id)) ?? "") : "",
      // Counters kept in the old table's turns and chapters start again.
      last_shift_turn: "",
      apart_chapters: 0,
      advance_ready_until: 0,
      advance_cooldown_until: 0,
      held_step_json: "",
      pacing_json: "",
      // A scheme is the old story's thread; the new GM may start another.
      pretense_json: "",
      created_at: context.now,
      updated_at: context.now,
    });
    written += 1;
  }
  return written;
}

// Each hero's deeds on record, copied here as earlier than this story. The
// old campaign's own copies of a campaign before it come too, so a third
// chapter still knows the first.
function copyEarlierEvents(context: CopyContext): number {
  const db = getDatabase();
  const here = db.prepare(
    `SELECT 1 FROM character_events WHERE campaign_id = ? AND library_character_id = ? AND summary = ? AND created_at = ?`,
  );
  let written = 0;
  for (const row of sourceRows("character_events", context.sourceId, "created_at, seq")) {
    if (!row.library_character_id || here.get(context.campaignId, row.library_character_id, row.summary, row.created_at)) {
      continue;
    }
    insertCopy("character_events", row, { id: crypto.randomUUID(), campaign_id: context.campaignId, seq: EARLIER_EVENT_SEQ });
    written += 1;
  }
  return written;
}

// A hero takes its seat in a sequel: the standing its library character
// carried in moves onto its sheet, under the name it has here. A pair the
// sheet already has (made here before the hero sat down) keeps the one
// made here.
export function bindSequelRelationships(campaignId: string, sheet: { id: string; name: string; libraryCharacterId: string | null }): number {
  if (!sheet.libraryCharacterId) {
    return 0;
  }
  const db = getDatabase();
  const key = libraryBondKey(sheet.libraryCharacterId);
  const moved = db
    .prepare(`UPDATE OR IGNORE relationships SET character_id = ?, character_name = ?, updated_at = ? WHERE campaign_id = ? AND character_id = ?`)
    .run(sheet.id, sheet.name, nowIso(), campaignId, key).changes;
  db.prepare(`DELETE FROM relationships WHERE campaign_id = ? AND character_id = ?`).run(campaignId, key);
  return moved;
}
