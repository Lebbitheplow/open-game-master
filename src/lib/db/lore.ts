import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { embed, vectorToBuffer } from "@/lib/embeddings";
import {
  normalizeLoreAudience,
  normalizeLoreStyle,
  normalizeLoreVisibility,
  type LoreStyle,
  type LoreVisibility,
  type WorldLoreCategory,
  type WorldLoreEntry,
} from "@/lib/dm/world-lore-logic";
import { isUploadedImagePath, isUploadedPdfPath } from "@/lib/uploads";
import { loreStanding, type LoreStanding } from "@/lib/db/world-publication";
import { priorityFromColumn, priorityToColumn, type LorePriority } from "@/lib/dm/lore-keys-logic";
import { forgetRecordVersions, keepRecordVersion } from "@/lib/db/record-versions";
import { toldReaders, type ToldCharacter } from "@/lib/worldforge/secret-reach";

// World lore builder storage (lore_entries): lead-authored world bible
// entries the DM prompt samples from and search_lore queries. Embeddings
// fill in asynchronously; a NULL embedding only means keyword fallback.

type LoreRow = {
  id: string;
  campaign_id: string;
  category: WorldLoreCategory;
  title: string;
  body: string;
  tags_json: string;
  pinned: number;
  visibility: string | null;
  image_path: string | null;
  audience_json: string | null;
  attachment_path: string | null;
  style: string | null;
  realm_id?: string;
  priority?: number;
  created_at: string;
  updated_at: string;
};

const LORE_COLUMNS =
  "id, campaign_id, category, title, body, tags_json, pinned, visibility, image_path, audience_json, attachment_path, style, realm_id, priority, created_at, updated_at";

// The table's characters as far as reading goes, read once for a list of
// entries and only when one of them is kept to some.
type Cast = () => ToldCharacter[];
function castOf(campaignId: string): Cast {
  let cast: ToldCharacter[] | null = null;
  return () =>
    (cast ??= (
      getDatabase()
        .prepare(`SELECT id, user_id, played_by, is_companion FROM character_sheets WHERE campaign_id = ?`)
        .all(campaignId) as Array<{ id: string; user_id: string; played_by: string | null; is_companion: number | null }>
    ).map((sheet) => ({ id: sheet.id, userId: sheet.user_id, playedBy: sheet.played_by, isCompanion: sheet.is_companion === 1 })));
}

function mapEntry(row: LoreRow): WorldLoreEntry {
  const image = row.image_path ?? "";
  return {
    id: row.id,
    campaignId: row.campaign_id,
    category: row.category,
    title: row.title,
    body: row.body,
    tags: parseJson<string[]>(row.tags_json, []),
    pinned: Boolean(row.pinned),
    visibility: normalizeLoreVisibility(row.visibility),
    // Refused rather than trusted: a path this app did not write reads back
    // as no picture.
    imagePath: image && isUploadedImagePath(image) ? image : "",
    audience: normalizeLoreAudience(parseJson<unknown>(row.audience_json ?? "null", null)),
    attachmentPath: isUploadedPdfPath(row.attachment_path) ? row.attachment_path : "",
    style: normalizeLoreStyle(row.style),
    ...(row.realm_id ? { realmId: row.realm_id } : {}),
    priority: priorityFromColumn(row.priority),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// An entry as its world's WorldForge has it stand
// (src/lib/db/world-publication.ts): one it holds back is marked unpublished
// for the readers, with the canon state that holds it back for the model
// paths; one a secret was told in to some characters is kept to whoever
// plays them now. That is worked out on every read, so a character that
// changes hands takes what it knows along, and it is nobody at all (an empty
// list, not the table) when none of them is at the table.
function withWorld(entry: WorldLoreEntry, world: LoreStanding, cast: Cast): WorldLoreEntry {
  const canon = world.held.get(entry.id);
  const toldTo = world.told.get(entry.id);
  return canon || toldTo
    ? { ...entry, ...(canon ? { unpublished: true, canon } : {}), ...(toldTo ? { toldTo, audience: toldReaders(toldTo, cast()) } : {}) }
    : entry;
}

export function listLoreEntries(campaignId: string): WorldLoreEntry[] {
  const rows = getDatabase()
    .prepare(
      `SELECT ${LORE_COLUMNS} FROM lore_entries
       WHERE campaign_id = ? ORDER BY category ASC, created_at ASC`,
    )
    .all(campaignId) as LoreRow[];
  const world = loreStanding(campaignId);
  const cast = castOf(campaignId);
  return rows.map((row) => withWorld(mapEntry(row), world, cast));
}

// Every entry carrying a PDF, across campaigns; the startup re-read in
// src/lib/dm/lore-attachments.ts walks these.
export function listLoreEntriesWithAttachments(): WorldLoreEntry[] {
  const rows = getDatabase()
    .prepare(
      `SELECT ${LORE_COLUMNS} FROM lore_entries
       WHERE attachment_path IS NOT NULL AND attachment_path != ''
       ORDER BY created_at ASC`,
    )
    .all() as LoreRow[];
  return rows.map(mapEntry);
}

export function getLoreEntry(entryId: string): WorldLoreEntry | null {
  const row = getDatabase()
    .prepare(`SELECT ${LORE_COLUMNS} FROM lore_entries WHERE id = ?`)
    .get(entryId) as LoreRow | undefined;
  if (!row) {
    return null;
  }
  return withWorld(mapEntry(row), loreStanding(row.campaign_id), castOf(row.campaign_id));
}

export function insertLoreEntry(input: {
  campaignId: string;
  category: WorldLoreCategory;
  title: string;
  body: string;
  tags: string[];
  visibility?: LoreVisibility;
  imagePath?: string;
  audience?: string[] | null;
  attachmentPath?: string;
  style?: LoreStyle;
  // The realm it belongs to (issue 1352), "" or absent for the whole world.
  realmId?: string;
  priority?: LorePriority;
}): WorldLoreEntry {
  const now = nowIso();
  const id = crypto.randomUUID();
  getDatabase()
    .prepare(
      `INSERT INTO lore_entries (id, campaign_id, category, title, body, tags_json, pinned, visibility, image_path, audience_json, attachment_path, style, realm_id, priority, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.campaignId,
      input.category,
      input.title,
      input.body,
      JSON.stringify(input.tags),
      normalizeLoreVisibility(input.visibility),
      input.imagePath && isUploadedImagePath(input.imagePath) ? input.imagePath : "",
      input.audience ? JSON.stringify(normalizeLoreAudience(input.audience)) : null,
      input.attachmentPath && isUploadedPdfPath(input.attachmentPath) ? input.attachmentPath : "",
      normalizeLoreStyle(input.style),
      input.realmId ?? "",
      priorityToColumn(input.priority ?? "normal"),
      now,
      now,
    );
  void embedLoreEntry(id);
  return getLoreEntry(id)!;
}

export function updateLoreEntry(
  entryId: string,
  patch: {
    category?: WorldLoreCategory;
    title?: string;
    body?: string;
    tags?: string[];
    pinned?: boolean;
    visibility?: LoreVisibility;
    // "" takes the picture away.
    imagePath?: string;
    // null opens the entry to the table again.
    audience?: string[] | null;
    // "" takes the PDF away.
    attachmentPath?: string;
    style?: LoreStyle;
    priority?: LorePriority;
  },
): WorldLoreEntry | null {
  const entry = getLoreEntry(entryId);
  if (!entry) {
    return null;
  }
  const textChanged =
    (patch.title !== undefined && patch.title !== entry.title) ||
    (patch.body !== undefined && patch.body !== entry.body);
  const imagePath =
    patch.imagePath === undefined
      ? entry.imagePath
      : patch.imagePath && isUploadedImagePath(patch.imagePath)
        ? patch.imagePath
        : "";
  // An entry kept to some characters has no list of people of its own: who
  // reads it is its secret's to say, so nothing is stored.
  const audience = entry.toldTo ? null : patch.audience === undefined ? entry.audience : normalizeLoreAudience(patch.audience);
  const attachmentPath =
    patch.attachmentPath === undefined
      ? entry.attachmentPath
      : isUploadedPdfPath(patch.attachmentPath)
        ? patch.attachmentPath
        : "";
  const next: WorldLoreEntry = {
    ...entry,
    category: patch.category ?? entry.category,
    title: patch.title ?? entry.title,
    body: patch.body ?? entry.body,
    tags: patch.tags ?? entry.tags,
    visibility: patch.visibility ?? entry.visibility,
    imagePath,
    audience: entry.toldTo ? entry.audience : audience,
    attachmentPath,
    style: normalizeLoreStyle(patch.style ?? entry.style),
    priority: patch.priority ?? entry.priority ?? "normal",
  };
  // The entry as it was, for "Earlier versions" (src/lib/db/record-versions.ts).
  // Pinning is a switch beside the entry, not an edit of it, and keeps none.
  keepRecordVersion("lore", entry.campaignId, entry.id, { name: entry.title, data: loreVersionData(entry), savedAt: entry.updatedAt }, { name: next.title, data: loreVersionData(next) });
  getDatabase()
    .prepare(
      `UPDATE lore_entries
       SET category = ?, title = ?, body = ?, tags_json = ?, pinned = ?, visibility = ?, image_path = ?,
           audience_json = ?, attachment_path = ?, style = ?, priority = ?, updated_at = ?
       WHERE id = ?`,
    )
    .run(
      patch.category ?? entry.category,
      patch.title ?? entry.title,
      patch.body ?? entry.body,
      JSON.stringify(patch.tags ?? entry.tags),
      patch.pinned === undefined ? (entry.pinned ? 1 : 0) : patch.pinned ? 1 : 0,
      patch.visibility ?? entry.visibility,
      imagePath,
      audience ? JSON.stringify(audience) : null,
      attachmentPath,
      normalizeLoreStyle(patch.style ?? entry.style),
      priorityToColumn(patch.priority ?? entry.priority ?? "normal"),
      nowIso(),
      entryId,
    );
  if (textChanged) {
    void embedLoreEntry(entryId);
  }
  return getLoreEntry(entryId);
}

export function deleteLoreEntry(entryId: string) {
  const entry = getLoreEntry(entryId);
  getDatabase().prepare(`DELETE FROM lore_entries WHERE id = ?`).run(entryId);
  if (entry) {
    forgetRecordVersions("lore", entry.campaignId, entryId);
  }
}

// What a saved version of an entry holds: the editor's own fields, so
// opening one fills the form (src/app/workshop/lore/LoreEditorForm.tsx).
export function loreVersionData(entry: WorldLoreEntry): Record<string, unknown> {
  return {
    category: entry.category,
    title: entry.title,
    body: entry.body,
    tags: entry.tags,
    visibility: entry.visibility,
    // The people an entry kept to some characters is read by are worked out,
    // never the editor's to restore.
    audience: entry.toldTo ? null : entry.audience,
    style: entry.style,
    priority: entry.priority ?? "normal",
    imagePath: entry.imagePath,
    attachmentPath: entry.attachmentPath,
  };
}

// Retrieval view: entries with their embedding buffers (NULL = not yet
// indexed; callers fall back to keyword scoring), each marked with the canon
// state WorldForge holds it back by.
export function listLoreWithEmbeddings(
  campaignId: string,
): Array<{ entry: WorldLoreEntry; embedding: Buffer | null }> {
  const rows = getDatabase()
    .prepare(`SELECT ${LORE_COLUMNS}, embedding FROM lore_entries WHERE campaign_id = ?`)
    .all(campaignId) as Array<LoreRow & { embedding: Buffer | null }>;
  const world = loreStanding(campaignId);
  const cast = castOf(campaignId);
  return rows.map((row) => ({ entry: withWorld(mapEntry(row), world, cast), embedding: row.embedding }));
}

// Background pass over every entry in a campaign that still has no vector.
// Rows written in bulk (a workshop import) skip the per-insert embed so the
// copy stays one transaction; this is how they catch up afterwards.
export async function embedPendingLore(campaignId: string) {
  const pending = getDatabase()
    .prepare(`SELECT id FROM lore_entries WHERE campaign_id = ? AND embedding IS NULL`)
    .all(campaignId) as Array<{ id: string }>;
  for (const row of pending) {
    await embedLoreEntry(row.id);
  }
}

// Fire-and-forget embedding of title+body; failures leave the
// embedding NULL, which retrieval treats as keyword-only.
async function embedLoreEntry(entryId: string) {
  try {
    const entry = getLoreEntry(entryId);
    if (!entry) {
      return;
    }
    const [vector] = await embed([`${entry.title}\n${entry.body}`]);
    if (vector) {
      getDatabase()
        .prepare(`UPDATE lore_entries SET embedding = ? WHERE id = ?`)
        .run(vectorToBuffer(vector), entryId);
    }
  } catch (error) {
    console.error("[lore] embedding failed", error);
  }
}
