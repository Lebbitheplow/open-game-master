import type { SqliteDatabase } from "./driver.ts";

// A character's favour with a god became their player's and the GM's alone.
// What a table wrote while the whole table read it is moved to that audience,
// once, when it upgrades: the blessings and curses a god's ranks laid, the
// facts that told of favour rising or falling, and the copies of both in the
// event log, which any member can replay. A chronicle line the table has
// already read stays where it is: taking it out would rewrite the story.
//
// Run by the migration (src/lib/db/core.ts), and for one campaign after a
// rewind (src/lib/db/snapshots.ts), since a snapshot taken before brings the
// old rows back. Takes the handle rather than opening one: the migration runs
// while the database is still being opened.

type God = { id: string; campaign_id: string; name: string };

export function backfillPrivateFavour(db: SqliteDatabase, campaignId?: string) {
  const gods = (
    campaignId
      ? db.prepare(`SELECT id, campaign_id, name FROM factions WHERE kind = 'deity' AND campaign_id = ?`).all(campaignId)
      : db.prepare(`SELECT id, campaign_id, name FROM factions WHERE kind = 'deity'`).all()
  ) as God[];
  const byCampaign = new Map<string, God[]>();
  for (const god of gods) {
    byCampaign.set(god.campaign_id, [...(byCampaign.get(god.campaign_id) ?? []), god]);
  }
  for (const [id, own] of byCampaign) {
    hideEffects(db, id, own);
    hideFacts(db, id, own);
    scrubEvents(db, id, own);
  }
}

function hideEffects(db: SqliteDatabase, campaignId: string, gods: God[]) {
  const row = db.prepare(`SELECT party_json FROM campaigns WHERE id = ?`).get(campaignId) as { party_json?: string } | undefined;
  const laid = record(parsed(row?.party_json)).rankEffects;
  const godIds = new Set(gods.map((god) => god.id));
  const hide = db.prepare(`UPDATE active_effects SET visible = 0, owner_only = 1 WHERE id = ? AND campaign_id = ?`);
  for (const entry of Array.isArray(laid) ? laid : []) {
    const { effectId, factionId } = record(entry);
    if (typeof effectId === "string" && typeof factionId === "string" && godIds.has(factionId)) {
      hide.run(effectId, campaignId);
    }
  }
}

// The three sentences the server wrote of favour all begin the same way:
// "Aria's favour with The Morning Lord rose" (or fell). One whose character
// is gone, or renamed since, is left to the GM.
const APART = "'s favour with ";

function hideFacts(db: SqliteDatabase, campaignId: string, gods: God[]) {
  const sheets = db.prepare(`SELECT id, name FROM character_sheets WHERE campaign_id = ?`).all(campaignId) as Array<{ id: string; name: string }>;
  const facts = db.prepare(`SELECT id, fact FROM world_facts WHERE campaign_id = ? AND known_by = 'party' AND category = 'world'`).all(campaignId) as Array<{ id: string; fact: string }>;
  const tell = db.prepare(`UPDATE world_facts SET known_by = ? WHERE id = ?`);
  for (const fact of facts) {
    const at = fact.fact.indexOf(APART);
    if (at <= 0) continue;
    const rest = fact.fact.slice(at + APART.length);
    // The word after the god's name is "rose" or "fell": five characters with its space.
    const ofGod = (god: God) => {
      const opening = rest.slice(0, god.name.length + 5);
      return opening === `${god.name} rose` || opening === `${god.name} fell`;
    };
    if (!gods.some(ofGod)) continue;
    const name = fact.fact.slice(0, at);
    const who = sheets.find((sheet) => sheet.name === name);
    tell.run(who ? JSON.stringify([who.id]) : "dm", fact.id);
  }
}

function scrubEvents(db: SqliteDatabase, campaignId: string, gods: God[]) {
  const sources = new Set(gods.map((god) => `favour of ${god.name}`.slice(0, 60)));
  const events = db.prepare(`SELECT seq, payload_json FROM campaign_events WHERE campaign_id = ? AND type = 'effects_updated'`).all(campaignId) as Array<{ seq: number; payload_json: string }>;
  const write = db.prepare(`UPDATE campaign_events SET payload_json = ? WHERE campaign_id = ? AND seq = ?`);
  for (const event of events) {
    const payload = record(parsed(event.payload_json));
    if (!Array.isArray(payload.effects)) continue;
    const effects = payload.effects.filter((effect) => !sources.has(String(record(effect).source ?? "")));
    if (effects.length !== payload.effects.length) {
      write.run(JSON.stringify({ ...payload, effects }), campaignId, event.seq);
    }
  }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function parsed(json: string | undefined): unknown {
  try {
    return JSON.parse(json || "null");
  } catch {
    return null;
  }
}
