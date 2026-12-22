import { textKey } from "@/lib/language/text-logic";
import { getDatabase, nowIso } from "@/lib/db/core";
import { listBeats } from "@/lib/db/workshop-beats";
import { listPrepCards } from "@/lib/db/prep-cards";
import { forgetWorldSecret, getWorldDoc, hasWorldDoc, worldDocSavedAt } from "@/lib/db/world-forge";
import { MAX_CLUES, normalizeClueTarget, type Clue, type ClueDraft } from "@/lib/story/clues-logic";

// Secrets and clues, stored. What a clue accepts and what the board warns
// about is src/lib/story/clues-logic.ts; giving a clue at the table, with its
// event and its line in the chronicle, is src/lib/dm/story-progress.ts.

type Row = {
  id: string;
  campaign_id: string;
  revelation_id: string;
  text: string;
  target_kind: string;
  target_id: string;
  target_name: string;
  delivered_at: string | null;
  delivered_how: string;
  sort: number;
  created_at: string;
  updated_at: string;
};

function mapRow(row: Row): Clue {
  return {
    id: row.id,
    revelationId: row.revelation_id,
    text: row.text,
    target: normalizeClueTarget({ kind: row.target_kind, id: row.target_id, name: row.target_name }),
    deliveredAt: row.delivered_at,
    deliveredHow: row.delivered_how,
    createdAt: row.created_at,
  };
}

export function listStoryClues(campaignId: string): Clue[] {
  return (
    getDatabase()
      .prepare(`SELECT * FROM story_clues WHERE campaign_id = ? ORDER BY sort, created_at, rowid`)
      .all(campaignId) as Row[]
  ).map(mapRow);
}

export function countStoryClues(campaignId: string): number {
  return (getDatabase().prepare(`SELECT COUNT(*) AS n FROM story_clues WHERE campaign_id = ?`).get(campaignId) as { n: number }).n;
}

export function getStoryClue(campaignId: string, clueId: string): Clue | null {
  const row = getDatabase()
    .prepare(`SELECT * FROM story_clues WHERE campaign_id = ? AND id = ?`)
    .get(campaignId, clueId) as Row | undefined;
  return row ? mapRow(row) : null;
}

export function insertStoryClue(
  campaignId: string,
  draft: ClueDraft & Partial<Pick<Clue, "deliveredAt" | "deliveredHow">>,
): Clue | { error: string } {
  if (countStoryClues(campaignId) >= MAX_CLUES) {
    return { error: `A board holds at most ${MAX_CLUES} clues.` };
  }
  const now = nowIso();
  const id = crypto.randomUUID();
  const sort = (getDatabase().prepare(`SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM story_clues WHERE campaign_id = ?`).get(campaignId) as { n: number }).n;
  getDatabase()
    .prepare(
      `INSERT INTO story_clues
         (id, campaign_id, revelation_id, text, target_kind, target_id, target_name, delivered_at, delivered_how, sort, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      campaignId,
      draft.revelationId,
      draft.text,
      draft.target?.kind ?? "",
      draft.target?.id ?? "",
      draft.target?.name ?? "",
      draft.deliveredAt ?? null,
      draft.deliveredHow ?? "",
      sort,
      now,
      now,
    );
  globalThis.__odmTurnHeadHook?.(campaignId);
  return getStoryClue(campaignId, id) as Clue;
}

export function updateStoryClue(campaignId: string, clueId: string, draft: ClueDraft): Clue | null {
  const result = getDatabase()
    .prepare(
      `UPDATE story_clues SET revelation_id = ?, text = ?, target_kind = ?, target_id = ?, target_name = ?, updated_at = ?
        WHERE campaign_id = ? AND id = ?`,
    )
    .run(
      draft.revelationId,
      draft.text,
      draft.target?.kind ?? "",
      draft.target?.id ?? "",
      draft.target?.name ?? "",
      nowIso(),
      campaignId,
      clueId,
    );
  return result.changes ? getStoryClue(campaignId, clueId) : null;
}

// Given, or taken back (deliveredAt null) when the GM marked it by mistake.
export function setStoryClueDelivered(campaignId: string, clueId: string, deliveredAt: string | null, how: string): void {
  getDatabase()
    .prepare(`UPDATE story_clues SET delivered_at = ?, delivered_how = ?, updated_at = ? WHERE campaign_id = ? AND id = ?`)
    .run(deliveredAt, deliveredAt ? how : "", nowIso(), campaignId, clueId);
}

export function deleteStoryClue(campaignId: string, clueId: string): boolean {
  return getDatabase().prepare(`DELETE FROM story_clues WHERE campaign_id = ? AND id = ?`).run(campaignId, clueId).changes > 0;
}

export type Revelation = {
  // The storyboard card id: a hidden card on this campaign's own board, or
  // the source card an imported prep card keeps. For a WorldForge secret,
  // the secret's own id.
  id: string;
  title: string;
  body: string;
  learnedAt: string | null;
  learnedHow: string;
  // Where its words live and are edited: the Storyboard, a card kept from a
  // workshop import, or the world's WorldForge.
  source: "board" | "import" | "world";
};

type LearnedRow = { revelation_id: string; title: string; learned_how: string; learned_at: string };

export function learnedRevelations(campaignId: string): Map<string, LearnedRow> {
  const rows = getDatabase()
    .prepare(`SELECT revelation_id, title, learned_how, learned_at FROM story_learned WHERE campaign_id = ?`)
    .all(campaignId) as LearnedRow[];
  return new Map(rows.map((row) => [row.revelation_id, row]));
}

// Every revelation a campaign or workshop holds: the hidden cards on its own
// board, then the hidden cards a workshop import kept as prep cards, then
// the secrets of its WorldForge. A card on both (a board imported into
// itself) is listed once.
//
// A WorldForge secret (src/lib/worldforge/model.ts Secret) is the same idea
// as a hidden card, written in the world's own tool with whom it is about
// and who keeps it. It is listed here rather than typed a second time on the
// board: clues hang on it by its id, and "the party knows" is one answer,
// its own switch or a mark of play (src/lib/db/world-forge.ts
// withPlayLearned).
export function listRevelations(campaignId: string): Revelation[] {
  const learned = learnedRevelations(campaignId);
  const seen = new Set<string>();
  const out: Revelation[] = [];
  const add = (id: string, title: string, body: string, source: Revelation["source"], known: string | null = null) => {
    if (seen.has(id)) return;
    seen.add(id);
    const row = learned.get(id);
    out.push({ id, title, body, learnedAt: row?.learned_at ?? known, learnedHow: row?.learned_how ?? "", source });
  };
  for (const beat of listBeats(campaignId)) {
    if (beat.kind === "secret") add(beat.id, beat.title, beat.body, "board");
  }
  for (const card of listPrepCards(campaignId)) {
    if (card.kind === "secret") add(card.cardId, card.title, card.body, "import");
  }
  if (hasWorldDoc(campaignId)) {
    const secrets = getWorldDoc(campaignId).secrets;
    const savedAt = secrets.some((secret) => secret.partyKnows && !secret.revealedAt) ? worldDocSavedAt(campaignId) : null;
    for (const secret of secrets) {
      add(secret.id, secret.title, secret.notes, "world", secret.partyKnows ? secret.revealedAt ?? savedAt : null);
    }
  }
  return out;
}

export function setRevelationLearned(campaignId: string, revelation: Pick<Revelation, "id" | "title">, how: string | null): void {
  const db = getDatabase();
  if (how === null) {
    db.prepare(`DELETE FROM story_learned WHERE campaign_id = ? AND revelation_id = ?`).run(campaignId, revelation.id);
    // A WorldForge secret's own switch goes off with the mark. Only the GM's
    // panel takes a mark back, never a turn, so the document is not written
    // from inside one.
    forgetWorldSecret(campaignId, revelation.id);
    return;
  }
  db.prepare(
    `INSERT INTO story_learned (campaign_id, revelation_id, title, learned_how, learned_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (campaign_id, revelation_id) DO UPDATE SET title = excluded.title, learned_how = excluded.learned_how`,
  ).run(campaignId, revelation.id, revelation.title.slice(0, 120), how.slice(0, 160), nowIso());
}

// Copies clues into another campaign, with each target mapped through
// `target` (null drops the pick and keeps the clue). Delivery is kept only
// when `keepState` says so: a clone carries the table's history, an import
// of prep starts every clue ungiven.
export function copyStoryClues(
  fromCampaignId: string,
  toCampaignId: string,
  options: { keepState: boolean; target: (clue: Clue) => Clue["target"]; only?: (clue: Clue) => boolean; revelation?: (clue: Clue) => string },
): number {
  const keyOf = (clue: Clue) => `${clue.revelationId}\u0000${textKey(clue.text)}`;
  const existing = new Map(listStoryClues(toCampaignId).map((clue) => [keyOf(clue), clue.id]));
  let copied = 0;
  for (const source of listStoryClues(fromCampaignId)) {
    if (options.only && !options.only(source)) continue;
    // What the clue reveals as the copy knows it: its own id, unless the
    // caller says the secret arrived under another.
    const clue = options.revelation ? { ...source, revelationId: options.revelation(source) } : source;
    const key = keyOf(clue);
    const already = existing.get(key);
    if (already) {
      // A clone's import brought the prep first; the clone then carries
      // what the party had been given.
      if (options.keepState && clue.deliveredAt) setStoryClueDelivered(toCampaignId, already, clue.deliveredAt, clue.deliveredHow);
      continue;
    }
    const made = insertStoryClue(toCampaignId, {
      revelationId: clue.revelationId,
      text: clue.text,
      target: options.target(clue),
      ...(options.keepState ? { deliveredAt: clue.deliveredAt, deliveredHow: clue.deliveredHow } : {}),
    });
    if (!("error" in made)) {
      existing.set(key, made.id);
      copied += 1;
    }
  }
  return copied;
}

// Every clue pointing at one card pointed at another (a copied board's card).
export function repointClues(campaignId: string, fromRevelationId: string, toRevelationId: string): void {
  getDatabase()
    .prepare(`UPDATE story_clues SET revelation_id = ? WHERE campaign_id = ? AND revelation_id = ?`)
    .run(toRevelationId, campaignId, fromRevelationId);
}

export function copyLearned(fromCampaignId: string, toCampaignId: string): void {
  getDatabase()
    .prepare(
      `INSERT OR IGNORE INTO story_learned (campaign_id, revelation_id, title, learned_how, learned_at)
       SELECT ?, revelation_id, title, learned_how, learned_at FROM story_learned WHERE campaign_id = ?`,
    )
    .run(toCampaignId, fromCampaignId);
}
