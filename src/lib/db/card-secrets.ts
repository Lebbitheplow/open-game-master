import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { keepRecordVersion } from "@/lib/db/record-versions";
import { textKey } from "@/lib/language/text-logic";
import { cardVersionData, linksForKind, normalizeLinks, type Beat, type BeatKind } from "@/lib/workshop/board";
import { readSlice, type Secret } from "@/lib/worldforge/model";

// A "Something hidden" card that uses a secret written in WorldForge. The two
// are one thing kept in two places: the card on its board (or among a
// campaign's prep cards), the secret in the world's document. This file is
// what keeps them one.
//
//   - Words. The document's are the words; each card that uses the secret
//     holds a copy, so everything that reads a card (the board, the compile,
//     read_card, a bundle) reads it as it always has. A save on either side
//     writes the other (cardToSave and cardSaved for a card, usedSecrets and
//     secretsSaved for the document).
//   - Clues and "the party knows" hang on the secret's id
//     (src/lib/workshop/board.ts revelationIdOf). The card's own move there
//     when it is linked, and are copied back when it lets go.
//
// settleCardSecrets does all of that for one campaign from what the rows say
// now and changes nothing that already agrees, so whatever puts older rows
// back (a chapter rewind, a safety copy, an import) only has to call it.
//
// Never imports world-forge.ts or workshop-beats.ts: both call in here.

type LinkedCard = { store: "board" | "prep"; id: string; secretId: string };

export function secretsIn(campaignId: string): Map<string, Secret> {
  const row = getDatabase().prepare(`SELECT doc_json FROM world_forge WHERE campaign_id = ?`).get(campaignId) as { doc_json: string } | undefined;
  const doc = row ? parseJson<{ secrets?: unknown }>(row.doc_json, {}) : {};
  return new Map(readSlice("secrets", doc.secrets).map((secret) => [secret.id, secret]));
}

// The shared workshop a chapter draws on, by the same rule as
// src/lib/db/workshop-common.ts getCommonWorkshop: one owner for both.
export function sharedWorkshopOf(campaignId: string): string | null {
  const row = getDatabase()
    .prepare(
      `SELECT w.id FROM campaigns c JOIN campaigns w ON w.id = c.common_workshop_id AND w.owner_user_id = c.owner_user_id AND w.kind = 'workshop'
        WHERE c.id = ? AND c.kind = 'workshop'`,
    )
    .get(campaignId) as { id: string } | undefined;
  return row?.id ?? null;
}

// The secret a card here may use: this campaign's own, or its shared
// workshop's, with the campaign whose document holds it.
export function findCardSecret(campaignId: string, secretId: string): { holderId: string; secret: Secret } | null {
  for (const holderId of [campaignId, sharedWorkshopOf(campaignId)]) {
    const secret = holderId ? secretsIn(holderId).get(secretId) : undefined;
    if (holderId && secret) return { holderId, secret };
  }
  return null;
}

function linkedCards(campaignId: string): LinkedCard[] {
  const db = getDatabase();
  const board = (
    db
      .prepare(`SELECT id, links_json FROM workshop_beats WHERE campaign_id = ? AND kind = 'secret' AND links_json LIKE '%"secretId"%' ORDER BY created_at, rowid`)
      .all(campaignId) as Array<{ id: string; links_json: string }>
  ).map((row): LinkedCard => ({ store: "board", id: row.id, secretId: normalizeLinks(parseJson<unknown>(row.links_json, {})).secretId ?? "" }));
  const prep = db
    .prepare(`SELECT 'prep' AS store, card_id AS id, secret_id AS secretId FROM campaign_prep_cards WHERE campaign_id = ? AND secret_id <> '' ORDER BY created_at, rowid`)
    .all(campaignId) as LinkedCard[];
  return [...board, ...prep].filter((card) => card.secretId);
}

// The campaigns whose cards may use a secret of this one: itself, and the
// chapters that draw on it.
export function placesUsing(campaignId: string): string[] {
  const chapters = getDatabase().prepare(`SELECT id FROM campaigns WHERE common_workshop_id = ? AND kind = 'workshop'`).all(campaignId) as Array<{ id: string }>;
  return [campaignId, ...chapters.map((row) => row.id).filter((id) => sharedWorkshopOf(id) === campaignId)];
}

// The board cards that use any of these secrets of a campaign's world.
export function cardsUsing(campaignId: string, secretIds: string[]): Array<{ campaignId: string; cardId: string }> {
  const wanted = new Set(secretIds);
  if (!wanted.size) return [];
  return placesUsing(campaignId).flatMap((place) =>
    linkedCards(place)
      .filter((card) => card.store === "board" && wanted.has(card.secretId))
      .map((card) => ({ campaignId: place, cardId: card.id })),
  );
}

type CardRow = { title: string; body: string; kind: string; links_json: string; edges_json: string; routes_json: string | null; updated_at: string };

// The secret's words onto a card. A board card keeps the words it had as an
// earlier version, as any other save of it does.
function writeCardWords(campaignId: string, card: LinkedCard, secret: Secret): void {
  const db = getDatabase();
  if (card.store === "prep") {
    db.prepare(`UPDATE campaign_prep_cards SET title = ?, body = ?, updated_at = ? WHERE campaign_id = ? AND card_id = ? AND (title <> ? OR body <> ?)`).run(
      secret.title, secret.notes, nowIso(), campaignId, card.id, secret.title, secret.notes,
    );
    return;
  }
  const row = db.prepare(`SELECT title, body, kind, links_json, edges_json, routes_json, updated_at FROM workshop_beats WHERE id = ?`).get(card.id) as CardRow | undefined;
  if (!row || (row.title === secret.title && row.body === secret.notes)) return;
  const held = {
    kind: row.kind as BeatKind,
    links: normalizeLinks(parseJson<unknown>(row.links_json, {})),
    edges: parseJson<string[]>(row.edges_json, []),
    routes: parseJson<Beat["routes"]>(row.routes_json ?? "{}", {}),
    x: 0,
    y: 0,
  };
  keepRecordVersion(
    "card",
    campaignId,
    card.id,
    { name: row.title, data: cardVersionData({ ...held, title: row.title, body: row.body }), savedAt: row.updated_at },
    { name: secret.title, data: cardVersionData({ ...held, title: secret.title, body: secret.notes }) },
  );
  db.prepare(`UPDATE workshop_beats SET title = ?, body = ?, updated_at = ? WHERE id = ?`).run(secret.title, secret.notes, nowIso(), card.id);
}

type ClueRow = Record<string, unknown> & { id: string; text: string; target_kind: string; target_id: string; target_name: string; delivered_at: string | null; delivered_how: string };

function cluesOn(campaignId: string, revelationId: string): ClueRow[] {
  return getDatabase().prepare(`SELECT * FROM story_clues WHERE campaign_id = ? AND revelation_id = ? ORDER BY sort, created_at, rowid`).all(campaignId, revelationId) as ClueRow[];
}

// A card's clues and its mark moved under the secret it uses. A clue both
// sides had in the same words becomes one, given if either was, found with
// what either named.
function joinToSecret(campaignId: string, cardId: string, secretId: string): void {
  const db = getDatabase();
  const held = new Map(cluesOn(campaignId, secretId).map((clue) => [textKey(clue.text), clue]));
  for (const clue of cluesOn(campaignId, cardId)) {
    const same = held.get(textKey(clue.text));
    if (!same) {
      db.prepare(`UPDATE story_clues SET revelation_id = ? WHERE id = ?`).run(secretId, clue.id);
      held.set(textKey(clue.text), clue);
      continue;
    }
    if (!same.delivered_at && clue.delivered_at) {
      db.prepare(`UPDATE story_clues SET delivered_at = ?, delivered_how = ? WHERE id = ?`).run(clue.delivered_at, clue.delivered_how, same.id);
    }
    if (!same.target_kind && clue.target_kind) {
      db.prepare(`UPDATE story_clues SET target_kind = ?, target_id = ?, target_name = ? WHERE id = ?`).run(clue.target_kind, clue.target_id, clue.target_name, same.id);
    }
    db.prepare(`DELETE FROM story_clues WHERE id = ?`).run(clue.id);
  }
  copyMark(campaignId, cardId, secretId);
  db.prepare(`DELETE FROM story_learned WHERE campaign_id = ? AND revelation_id = ?`).run(campaignId, cardId);
}

function copyMark(campaignId: string, from: string, to: string): void {
  getDatabase()
    .prepare(
      `INSERT OR IGNORE INTO story_learned (campaign_id, revelation_id, title, learned_how, learned_at)
       SELECT campaign_id, ?, title, learned_how, learned_at FROM story_learned WHERE campaign_id = ? AND revelation_id = ?`,
    )
    .run(to, campaignId, from);
}

// A card that no longer uses a secret takes the clues and the mark the two
// shared. The secret keeps its own while it is still here (or another card
// still uses it): each side is whole. With the secret gone from this
// campaign there is no other side, so they move.
function giveBack(campaignId: string, cardId: string, secretId: string, secret: Secret | undefined): void {
  const db = getDatabase();
  const stays = secretsIn(campaignId).has(secretId) || linkedCards(campaignId).some((card) => card.secretId === secretId && card.id !== cardId);
  if (stays) {
    for (const clue of cluesOn(campaignId, secretId)) {
      const copy: Record<string, unknown> = { ...clue, id: crypto.randomUUID(), revelation_id: cardId };
      const columns = Object.keys(copy);
      db.prepare(`INSERT INTO story_clues (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`).run(...columns.map((column) => copy[column]));
    }
  } else {
    db.prepare(`UPDATE story_clues SET revelation_id = ? WHERE campaign_id = ? AND revelation_id = ?`).run(cardId, campaignId, secretId);
  }
  copyMark(campaignId, secretId, cardId);
  // Known by the world's own switch alone, with no mark of play to copy.
  if (secret?.partyKnows) {
    db.prepare(`INSERT OR IGNORE INTO story_learned (campaign_id, revelation_id, title, learned_how, learned_at) VALUES (?, ?, ?, '', ?)`).run(
      campaignId, cardId, secret.title, secret.revealedAt ?? nowIso(),
    );
  }
  if (!stays) db.prepare(`DELETE FROM story_learned WHERE campaign_id = ? AND revelation_id = ?`).run(campaignId, secretId);
}

// Every card here that uses a secret made to agree with it. A card whose
// secret cannot be found (its shared workshop detached) keeps its words and
// its clues under the secret's id, so attaching it again loses nothing.
export function settleCardSecrets(campaignId: string): void {
  const cards = linkedCards(campaignId);
  if (!cards.length) return;
  const shared = sharedWorkshopOf(campaignId);
  const secrets = new Map([...(shared ? secretsIn(shared) : []), ...secretsIn(campaignId)]);
  getDatabase().transaction(() => {
    for (const card of cards) {
      const secret = secrets.get(card.secretId);
      if (secret) writeCardWords(campaignId, card, secret);
      joinToSecret(campaignId, card.id, card.secretId);
    }
  })();
}

// ---- a card saved ----

// The card as it is to be stored. One card a secret on a board: two would be
// the same card twice, so a second one is stored without the link. A card
// that has just picked a secret takes the secret's words, unless the author
// wrote new ones in the same save, which are then the words of both.
export function cardToSave(campaignId: string, before: Beat | null, beat: Omit<Beat, "id">): Omit<Beat, "id"> {
  const links = linksForKind(beat.kind, beat.links);
  const secretId = links.secretId;
  if (!secretId) return { ...beat, links };
  if (linkedCards(campaignId).some((card) => card.store === "board" && card.secretId === secretId && card.id !== before?.id)) {
    const rest = { ...links };
    delete rest.secretId;
    return { ...beat, links: rest };
  }
  const picked = before?.links.secretId !== secretId;
  const untouched = !before || (beat.title === before.title && beat.body === before.body);
  const secret = picked && untouched ? findCardSecret(campaignId, secretId)?.secret : undefined;
  return secret ? { ...beat, links, title: secret.title, body: secret.notes } : { ...beat, links };
}

// After the card's row is written: its words onto the secret, and what the
// card let go of given back.
export function cardSaved(campaignId: string, before: Beat | null, after: Beat): void {
  const was = before?.links.secretId;
  const now = after.links.secretId;
  if (was && was !== now) {
    const found = findCardSecret(campaignId, was);
    // Turned into another kind of card it reveals nothing any more, and
    // moved onto another secret it is that one now: the clues stay with the
    // secret they were written for while it is here to hold them.
    if (after.kind === "secret" && (!now || !found)) giveBack(campaignId, after.id, was, found?.secret);
  }
  if (!now) return;
  const found = findCardSecret(campaignId, now);
  if (found && (found.secret.title !== after.title || found.secret.notes !== after.body)) {
    // The secret's own words are about to be written over by a card that did
    // not hold them until now: they are kept among the card's versions.
    if (was !== now) {
      keepRecordVersion(
        "card", campaignId, after.id,
        { name: found.secret.title, data: cardVersionData({ ...after, title: found.secret.title, body: found.secret.notes }) },
        { name: after.title, data: cardVersionData(after) },
      );
    }
    writeSecretWords(found.holderId, now, after.title, after.body);
    for (const place of placesUsing(found.holderId)) if (place !== campaignId) settleCardSecrets(place);
  }
  settleCardSecrets(campaignId);
}

function writeSecretWords(holderId: string, secretId: string, title: string, notes: string): void {
  const db = getDatabase();
  const row = db.prepare(`SELECT doc_json FROM world_forge WHERE campaign_id = ?`).get(holderId) as { doc_json: string };
  const doc = parseJson<{ secrets?: Array<{ id?: unknown }> }>(row.doc_json, {});
  const secrets = (doc.secrets ?? []).map((secret) => (secret?.id === secretId ? { ...secret, title, notes } : secret));
  db.prepare(`UPDATE world_forge SET doc_json = ?, updated_at = ? WHERE campaign_id = ?`).run(JSON.stringify({ ...doc, secrets }), nowIso(), holderId);
}

// ---- the document saved ----

// The secrets of this world that cards use, read before its document is
// written over, or null when no card uses one.
export function usedSecrets(campaignId: string): Map<string, Secret> | null {
  const used = new Set(placesUsing(campaignId).flatMap(linkedCards).map((card) => card.secretId));
  return used.size ? new Map([...secretsIn(campaignId)].filter(([id]) => used.has(id))) : null;
}

// After it is written: a secret deleted leaves its card whole, and every
// other card reads as its secret now does.
export function secretsSaved(campaignId: string, before: Map<string, Secret>): void {
  const now = secretsIn(campaignId);
  for (const place of placesUsing(campaignId)) {
    for (const card of linkedCards(place)) {
      const secret = before.get(card.secretId);
      if (secret && !now.has(card.secretId)) {
        setLink(place, card, "");
        giveBack(place, card.id, card.secretId, place === campaignId ? secret : undefined);
      }
    }
    settleCardSecrets(place);
  }
}

function setLink(campaignId: string, card: Pick<LinkedCard, "store" | "id">, secretId: string): void {
  const db = getDatabase();
  if (card.store === "prep") {
    db.prepare(`UPDATE campaign_prep_cards SET secret_id = ? WHERE campaign_id = ? AND card_id = ?`).run(secretId, campaignId, card.id);
    return;
  }
  const row = db.prepare(`SELECT links_json FROM workshop_beats WHERE id = ?`).get(card.id) as { links_json: string };
  const links = normalizeLinks(parseJson<unknown>(row.links_json, {}));
  delete links.secretId;
  db.prepare(`UPDATE workshop_beats SET links_json = ? WHERE id = ?`).run(JSON.stringify(secretId ? { ...links, secretId } : links), card.id);
}

// ---- prep cards ----

// The secrets a campaign's prep cards use, by card id, as an import found
// them ("" for a card that uses none here). A card not named is left as it is.
export function linkPrepCards(campaignId: string, links: ReadonlyMap<string, string>): void {
  const held = new Map(linkedCards(campaignId).filter((card) => card.store === "prep").map((card) => [card.id, card.secretId]));
  getDatabase().transaction(() => {
    for (const [cardId, secretId] of links) {
      const was = held.get(cardId) ?? "";
      if (was === secretId) continue;
      setLink(campaignId, { store: "prep", id: cardId }, secretId);
      if (was && !secretId) giveBack(campaignId, cardId, was, secretsIn(campaignId).get(was));
    }
    settleCardSecrets(campaignId);
  })();
}
