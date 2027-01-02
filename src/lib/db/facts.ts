import { latestSeq } from "@/lib/db/campaigns";
import { parseWitnesses, serializeWitnesses } from "@/lib/dm/witness-logic";
import { getDatabase, nowIso } from "@/lib/db/core";
import { noteFactionsHeard } from "@/lib/dm/factions-heard";
import { toldFact } from "@/lib/world/news-told-logic";
import { realmTagFor } from "@/lib/realms/realm-here";
import {
  classifyCandidate,
  foundingFactKept,
  factVisibleTo,
  normalizeSubject,
  parseKnownBy,
  serializeKnownBy,
  FACT_MAX_CHARS,
  type FactCandidate,
  type FactCategory,
  type FactKnownBy,
} from "@/lib/dm/fact-logic";

// The world-state fact sheet ("divergence register"). Facts arrive from the
// chapter-close extraction, the compaction fallback, manual pins, and the
// world-simulation engines; they render into GAME STATE as server-tracked
// canon so established truths survive long past the message history budget.
//
// PRIVACY: known_by scopes reads. SSE only ever carries a contentless
// facts_updated ephemeral; clients refetch their own filtered view, exactly
// like whispers.

export type WorldFactSource = "chapter" | "compaction" | "manual" | "simulation";
export type WorldFactStatus = "active" | "superseded" | "retired";

export type WorldFact = {
  id: string;
  campaignId: string;
  category: FactCategory;
  subject: string;
  fact: string;
  knownBy: FactKnownBy;
  // Tracked NPCs present when this was established; see witness-logic.ts.
  witnessedBy: string[];
  pinned: boolean;
  status: WorldFactStatus;
  source: WorldFactSource;
  sourceSeq: number | null;
  // The realm this fact belongs to on a table of several (issue 1352), or ""
  // for world-wide, which every fact made before realms is. A fact of a
  // realm reaches the GM only while the party is there. Absent when "".
  realmId?: string;
  // News the world wrote, and when the party heard it (src/lib/world/news-logic.ts).
  // Absent when it is no news.
  news?: { heardAt: string };
  createdAt: string;
  updatedAt: string;
};

type WorldFactRow = {
  id: string;
  campaign_id: string;
  category: FactCategory;
  subject: string;
  fact: string;
  known_by: string;
  witnessed_by: string | null;
  pinned: number;
  status: WorldFactStatus;
  source: WorldFactSource;
  source_seq: number | null;
  realm_id?: string;
  news?: number;
  heard_at?: string;
  created_at: string;
  updated_at: string;
};

// A fact as everything outside this file reads it: news the party has heard is
// what word told them, not the GM's note it was written from
// (src/lib/world/news-told-logic.ts). The row keeps the note.
function mapFact(row: WorldFactRow): WorldFact {
  return { ...storedFact(row), ...toldFact(row) };
}

function storedFact(row: WorldFactRow): WorldFact {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    category: row.category,
    subject: row.subject,
    fact: row.fact,
    knownBy: parseKnownBy(row.known_by),
    witnessedBy: parseWitnesses(row.witnessed_by ?? "[]"),
    pinned: row.pinned === 1,
    status: row.status,
    source: row.source,
    sourceSeq: row.source_seq,
    ...(row.realm_id ? { realmId: row.realm_id } : {}),
    ...(row.news ? { news: { heardAt: row.heard_at ?? "" } } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const FACT_COLUMNS =
  "id, campaign_id, category, subject, fact, known_by, witnessed_by, pinned, status, source, source_seq, realm_id, news, heard_at, created_at, updated_at";

export function getFactById(factId: string): WorldFact | null {
  const row = getDatabase()
    .prepare(`SELECT ${FACT_COLUMNS} FROM world_facts WHERE id = ?`)
    .get(factId) as WorldFactRow | undefined;
  return row ? mapFact(row) : null;
}

// Active facts newest-first; the prompt renderer applies pinning and caps.
export function listActiveFacts(campaignId: string, limit = 200): WorldFact[] {
  return activeRows(campaignId, limit).map(mapFact);
}

function activeRows(campaignId: string, limit = 200): WorldFactRow[] {
  return getDatabase()
    .prepare(
      `
        SELECT ${FACT_COLUMNS} FROM world_facts
        WHERE campaign_id = ? AND status = 'active'
        ORDER BY created_at DESC, id DESC
        LIMIT ?
      `,
    )
    .all(campaignId, limit) as WorldFactRow[];
}

// NULL until embedded (src/lib/dm/memory-index.ts embedPendingFacts).
export function listActiveFactVectors(campaignId: string): Array<{ id: string; embedding: Buffer | null }> {
  return getDatabase()
    .prepare(`SELECT id, embedding FROM world_facts WHERE campaign_id = ? AND status = 'active'`)
    .all(campaignId) as Array<{ id: string; embedding: Buffer | null }>;
}

// Retires the facts an extraction call said to retire
// (src/lib/dm/fact-consolidation-logic.ts). Keyed by campaign, so an id from
// another campaign retires nothing; a pin is a human statement that the fact
// stays, and one can land while the call runs, so a pinned fact is never
// retired.
export function retireFacts(campaignId: string, ids: string[]): number {
  const retire = getDatabase().prepare(
    `UPDATE world_facts SET status = 'superseded', updated_at = ?
     WHERE campaign_id = ? AND id = ? AND status = 'active' AND pinned = 0`,
  );
  const now = nowIso();
  return getDatabase().transaction(() => ids.reduce((count, id) => count + retire.run(now, campaignId, id).changes, 0))();
}

// News no longer true to what the table has played (news-logic.ts newsStands),
// or overtaken before anyone heard it: it is never told and leaves the record.
// Only what the party has not heard.
export function retireUntoldNews(campaignId: string, ids: readonly string[]): number {
  const retire = getDatabase().prepare(
    `UPDATE world_facts SET status = 'retired', updated_at = ?
     WHERE campaign_id = ? AND id = ? AND news = 1 AND known_by = 'dm' AND pinned = 0`,
  );
  const now = nowIso();
  return getDatabase().transaction(() => ids.reduce((count, id) => count + retire.run(now, campaignId, id).changes, 0))();
}

// Facts a member may see, per known_by scoping. DM secrets only surface
// when the lead explicitly requests them; the storyteller's own only for the
// storyteller tier (src/lib/dm/viewer.ts), never for the lead.
export function listFactsVisibleTo(
  campaignId: string,
  ownedCharacterIds: string[],
  includeDmSecrets: boolean,
  includeStorytellerSecrets = false,
): WorldFact[] {
  return listActiveFacts(campaignId).filter((fact) =>
    factVisibleTo(fact.knownBy, ownedCharacterIds, includeDmSecrets, includeStorytellerSecrets),
  );
}

// The world's news, heard or not, newest first: superseded items too, since
// news that was true when it was told stays news (a town held, then razed).
export function listNewsFacts(campaignId: string, limit = 200): WorldFact[] {
  const rows = getDatabase()
    .prepare(
      `SELECT ${FACT_COLUMNS} FROM world_facts
       WHERE campaign_id = ? AND news = 1 AND status != 'retired'
       ORDER BY created_at DESC, id DESC LIMIT ?`,
    )
    .all(campaignId, limit) as WorldFactRow[];
  return rows.map(mapFact);
}

// The party hears these: a GM secret of the world's becomes the party's,
// stamped with when. Only news the GM held; a fact one character alone knows
// or the storyteller keeps is never told this way. The ids it changed.
export function markNewsHeard(campaignId: string, ids: readonly string[]): string[] {
  const db = getDatabase();
  const hear = db.prepare(
    `UPDATE world_facts SET known_by = 'party', heard_at = ?, updated_at = ?
     WHERE campaign_id = ? AND id = ? AND news = 1 AND known_by = 'dm'`,
  );
  const now = nowIso();
  const heard = db.transaction(() => ids.filter((id) => hear.run(now, now, campaignId, id).changes > 0))();
  for (const id of heard) partyReads(getFactById(id));
  return heard;
}

// What the party holds as a fact the party has read: a faction or a god it
// names is one they have heard of (src/lib/dm/factions-heard.ts).
function partyReads(fact: WorldFact | null): WorldFact | null {
  if (fact && serializeKnownBy(fact.knownBy) === "party") noteFactionsHeard(fact.campaignId, `${fact.subject}\n${fact.fact}`);
  return fact;
}

export function insertFact(input: {
  campaignId: string;
  category: FactCategory;
  subject: string;
  fact: string;
  knownBy?: FactKnownBy;
  witnessedBy?: string[];
  pinned?: boolean;
  source: WorldFactSource;
  sourceSeq?: number | null;
  realmId?: string;
  // News the party may hear of later (src/lib/world/news-logic.ts).
  news?: boolean;
}): WorldFact {
  const id = crypto.randomUUID();
  const now = nowIso();
  getDatabase()
    .prepare(
      `
        INSERT INTO world_facts (
          id, campaign_id, category, subject, fact, known_by, witnessed_by, pinned,
          status, source, source_seq, realm_id, news, heard_at, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?)
      `,
    )
    .run(
      id,
      input.campaignId,
      input.category,
      normalizeSubject(input.subject),
      input.fact.slice(0, FACT_MAX_CHARS),
      serializeKnownBy(input.knownBy ?? "party"),
      serializeWitnesses(input.witnessedBy ?? []),
      input.pinned ? 1 : 0,
      input.source,
      // Every fact carries the campaign position it was learned at, so
      // rollback tooling can reason about when a fact entered the world.
      input.sourceSeq ?? latestSeq(input.campaignId),
      input.realmId ?? "",
      input.news ? 1 : 0,
      // News the party is told as it happens is heard then.
      input.news && serializeKnownBy(input.knownBy ?? "party") === "party" ? now : "",
      now,
      now,
    );
  return partyReads(getFactById(id))!;
}

export function setFactPinned(factId: string, pinned: boolean): WorldFact | null {
  getDatabase()
    .prepare(`UPDATE world_facts SET pinned = ?, updated_at = ? WHERE id = ?`)
    .run(pinned ? 1 : 0, nowIso(), factId);
  return getFactById(factId);
}

export function setFactStatus(factId: string, status: WorldFactStatus): WorldFact | null {
  getDatabase()
    .prepare(`UPDATE world_facts SET status = ?, updated_at = ? WHERE id = ?`)
    .run(status, nowIso(), factId);
  return getFactById(factId);
}

// Who knows a fact, changed: a GM's fact the party has now seen for itself
// (src/lib/dm/regional-marks.ts).
export function setFactKnownBy(factId: string, knownBy: FactKnownBy): WorldFact | null {
  getDatabase()
    .prepare(`UPDATE world_facts SET known_by = ?, updated_at = ? WHERE id = ?`)
    .run(serializeKnownBy(knownBy), nowIso(), factId);
  return partyReads(getFactById(factId));
}

export function updateFactText(
  factId: string,
  patch: { fact?: string; subject?: string; category?: FactCategory },
): WorldFact | null {
  const row = getDatabase().prepare(`SELECT ${FACT_COLUMNS} FROM world_facts WHERE id = ?`).get(factId) as WorldFactRow | undefined;
  if (!row) {
    return null;
  }
  // What the edit leaves alone is kept as stored. The form sends back the
  // words it was shown, and for news the party has heard those are not the
  // GM's note: saved unchanged, they would write over it.
  const fact = storedFact(row);
  const shown = mapFact(row);
  const edited = (next: string | undefined, seen: string, kept: string) => (next === undefined || next === seen ? kept : next);
  getDatabase()
    .prepare(
      `UPDATE world_facts SET fact = ?, subject = ?, category = ?, updated_at = ? WHERE id = ?`,
    )
    .run(
      edited(patch.fact, shown.fact, fact.fact).slice(0, FACT_MAX_CHARS),
      normalizeSubject(edited(patch.subject, shown.subject, fact.subject)),
      patch.category ?? fact.category,
      nowIso(),
      factId,
    );
  return partyReads(getFactById(factId));
}

// Retires every active fact sharing the candidate's category+subject; used
// when a newer fact supersedes what was on file about that subject, except
// the `spare` ids.
function supersedeSubject(campaignId: string, category: FactCategory, subject: string, spare: string[]) {
  if (!subject) {
    return;
  }
  getDatabase()
    .prepare(
      `
        UPDATE world_facts SET status = 'superseded', updated_at = ?
        WHERE campaign_id = ? AND category = ? AND subject = ? AND status = 'active'
          AND pinned = 0${spare.length ? ` AND id NOT IN (${spare.map(() => "?").join(", ")})` : ""}
      `,
    )
    .run(nowIso(), campaignId, category, subject, ...spare);
}

// Records a batch of extracted candidates with dedup and supersede
// semantics. Pinned facts are never auto-superseded (a pin is a human
// statement that this exact wording stays). Returns the inserted rows.
export function recordExtractedFacts(
  campaignId: string,
  candidates: FactCandidate[],
  source: WorldFactSource,
  options: {
    knownBy?: FactKnownBy;
    sourceSeq?: number | null;
    witnessedBy?: string[];
    shownIds?: string[];
    news?: boolean;
  } = {},
): WorldFact[] {
  const inserted: WorldFact[] = [];
  for (const candidate of candidates) {
    // As stored, so an arc's next rung still replaces the last one heard.
    const existing = activeRows(campaignId).map(storedFact);
    const verdict = classifyCandidate(candidate, existing);
    if (verdict === "duplicate") {
      continue;
    }
    if (verdict === "supersedes") {
      // Spared: this batch's own facts, since a batch states one moment
      // ("Kara lost the key" and "Kara means to return" are both true), and
      // the facts the call was shown, since it says itself which of those to
      // retire (src/lib/dm/fact-consolidation-logic.ts).
      // And the subject's founding fact, who they are or where it lies,
      // unless this one speaks of the same matter (fact-logic.ts).
      const founding = foundingFactKept(candidate, existing);
      supersedeSubject(
        campaignId,
        candidate.category,
        normalizeSubject(candidate.subject),
        [...(options.shownIds ?? []), ...inserted.map((fact) => fact.id), ...(founding ? [founding] : [])],
      );
    }
    inserted.push(
      insertFact({
        campaignId,
        category: candidate.category,
        subject: candidate.subject,
        fact: candidate.fact,
        knownBy: options.knownBy ?? "party",
        witnessedBy: options.witnessedBy ?? [],
        source,
        sourceSeq: options.sourceSeq ?? null,
        // What the GM's story establishes about a place of the realm the
        // party is in belongs to that realm (src/lib/realms/realm-here.ts
        // realmTagFor); everything else stays world-wide.
        realmId: realmTagFor(campaignId, candidate.subject),
        news: options.news,
      }),
    );
  }
  return inserted;
}
