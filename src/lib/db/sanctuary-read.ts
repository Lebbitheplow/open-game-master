import { randomUUID } from "node:crypto";
import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { textKey } from "@/lib/language/text-logic";
import type { SheetPet } from "@/lib/schemas/sheet";
import type { MountState } from "@/lib/srd/mounts";
import { formPlaceholder } from "@/lib/placeholders";
import {
  bondOf,
  careLeft,
  dayOf,
  familyOf,
  hasOwnName,
  storyLinesAbout,
  storyPoints,
  ZONE_OF,
  type Bond,
  type CareAction,
  type Family,
  type MomentKind,
  type ResidentKind,
  type Zone,
} from "@/lib/sanctuary/sanctuary-logic";

// What the sanctuary page reads, and the care and visits it writes. The
// notes that bring creatures in from play are sanctuary.ts.

export type ResidentView = {
  id: string;
  name: string;
  kind: ResidentKind;
  form: string;
  family: Family;
  zone: Zone;
  creatureType: string | null;
  // The painted portrait, when one was painted or uploaded; else the plate.
  portrait: string | null;
  plate: string;
  characterName: string;
  campaignTitle: string;
  // Still bound to its character at a running table.
  adventuring: boolean;
  favorite: boolean;
  bond: Bond;
  counts: Record<MomentKind, number>;
  metAt: string;
  // The owner's own: how much today's care still counts, and their last
  // visit (a long absence is met at the gate). Absent for a visitor.
  careLeft?: number;
  lastVisitAt?: string | null;
};

type ResidentRow = {
  id: string;
  user_id: string;
  kind: string;
  name: string;
  form: string;
  creature_type: string | null;
  origin_campaign_id: string | null;
  campaign_title: string;
  character_id: string | null;
  character_name: string;
  created_at: string;
  points: number | null;
  day: string | null;
  today: number | null;
  favorite: number | null;
  released: number | null;
  portrait_url: string | null;
  last_visit_at: string | null;
};

const SELECT_RESIDENT = `SELECT r.*, c.points, c.day, c.today, c.favorite, c.released, c.portrait_url, c.last_visit_at
  FROM sanctuary_residents r LEFT JOIN sanctuary_care c ON c.resident_id = r.id`;

function placeholders(count: number): string {
  return Array.from({ length: count }, () => "?").join(", ");
}

function emptyCounts(): Record<MomentKind, number> {
  return { met: 0, fought: 0, felled: 0, fell: 0, rode: 0 };
}

function countsFor(ids: string[]): Map<string, Record<MomentKind, number>> {
  const counts = new Map<string, Record<MomentKind, number>>();
  if (!ids.length) return counts;
  const rows = getDatabase()
    .prepare(`SELECT resident_id, kind, COUNT(*) AS n FROM sanctuary_moments WHERE resident_id IN (${placeholders(ids.length)}) GROUP BY resident_id, kind`)
    .all(...ids) as Array<{ resident_id: string; kind: MomentKind; n: number }>;
  for (const row of rows) {
    const entry = counts.get(row.resident_id) ?? emptyCounts();
    if (row.kind in entry) entry[row.kind] = row.n;
    counts.set(row.resident_id, entry);
  }
  return counts;
}

// Which residents are still with their character at the table: a pet on
// the sheet, a mount in the campaign's map.
function adventuringIds(rows: ResidentRow[]): Set<string> {
  const db = getDatabase();
  const sheetIds = [...new Set(rows.map((row) => row.character_id).filter((id): id is string => Boolean(id)))];
  if (!sheetIds.length) return new Set();
  const sheets = db
    .prepare(`SELECT id, campaign_id, pets_json FROM character_sheets WHERE id IN (${placeholders(sheetIds.length)})`)
    .all(...sheetIds) as Array<{ id: string; campaign_id: string; pets_json: string | null }>;
  const bySheet = new Map(sheets.map((sheet) => [sheet.id, sheet]));
  const campaignIds = [...new Set(sheets.map((sheet) => sheet.campaign_id))];
  const mounts = new Map<string, Record<string, MountState>>();
  if (campaignIds.length) {
    for (const row of db.prepare(`SELECT id, mounts_json FROM campaigns WHERE id IN (${placeholders(campaignIds.length)})`).all(...campaignIds) as Array<{ id: string; mounts_json: string | null }>) {
      mounts.set(row.id, parseJson<Record<string, MountState>>(row.mounts_json ?? "{}", {}) ?? {});
    }
  }
  const out = new Set<string>();
  for (const row of rows) {
    const sheet = row.character_id ? bySheet.get(row.character_id) : undefined;
    if (!sheet) continue;
    const key = textKey(row.name);
    const onSheet = parseJson<SheetPet[]>(sheet.pets_json, []).some((pet) => textKey(pet?.name ?? "") === key);
    const riding = textKey(mounts.get(sheet.campaign_id)?.[sheet.id]?.name ?? "") === key;
    if (onSheet || riding) out.add(row.id);
  }
  return out;
}

function liveTitles(rows: ResidentRow[]): Map<string, string> {
  const ids = [...new Set(rows.map((row) => row.origin_campaign_id).filter((id): id is string => Boolean(id)))];
  if (!ids.length) return new Map();
  const found = getDatabase().prepare(`SELECT id, title FROM campaigns WHERE id IN (${placeholders(ids.length)})`).all(...ids) as Array<{ id: string; title: string }>;
  return new Map(found.map((row) => [row.id, row.title]));
}

function viewOf(row: ResidentRow, extra: { counts: Record<MomentKind, number>; adventuring: boolean; title: string | undefined; self: boolean; today: string }): ResidentView {
  const kind = (row.kind as ResidentKind) ?? "other";
  const family = familyOf({ form: row.form, name: row.name, kind, creatureType: row.creature_type });
  const points = storyPoints(extra.counts) + (row.points ?? 0);
  return {
    id: row.id,
    name: row.name,
    kind,
    form: row.form,
    family,
    zone: ZONE_OF[family],
    creatureType: row.creature_type,
    portrait: row.portrait_url,
    plate: formPlaceholder(row.form || row.name, row.creature_type && row.creature_type !== "beast" ? row.creature_type : kind === "drake" ? "dragon" : "beast"),
    characterName: row.character_name,
    campaignTitle: extra.title ?? row.campaign_title,
    adventuring: extra.adventuring,
    favorite: row.favorite === 1,
    bond: bondOf(points),
    counts: extra.counts,
    metAt: row.created_at,
    ...(extra.self ? { careLeft: careLeft({ day: row.day ?? "", today: row.today ?? 0 }, extra.today), lastVisitAt: row.last_visit_at } : {}),
  };
}

function viewsOf(rows: ResidentRow[], self: boolean): ResidentView[] {
  const counts = countsFor(rows.map((row) => row.id));
  const adventuring = adventuringIds(rows);
  const titles = liveTitles(rows);
  const today = dayOf(new Date());
  return rows.map((row) =>
    viewOf(row, { counts: counts.get(row.id) ?? emptyCounts(), adventuring: adventuring.has(row.id), title: row.origin_campaign_id ? titles.get(row.origin_campaign_id) : undefined, self, today }),
  );
}

// Everyone at home in a player's sanctuary: favourites first, then the
// deepest bonds, then the newest arrivals.
export function listResidents(ownerId: string, options: { self: boolean }): ResidentView[] {
  const rows = getDatabase()
    .prepare(`${SELECT_RESIDENT} WHERE r.user_id = ? AND COALESCE(c.released, 0) = 0 ORDER BY r.created_at`)
    .all(ownerId) as ResidentRow[];
  return viewsOf(rows, options.self).sort(
    (a, b) => Number(b.favorite) - Number(a.favorite) || b.bond.points - a.bond.points || (a.metAt < b.metAt ? 1 : a.metAt > b.metAt ? -1 : 0),
  );
}

export function getResident(residentId: string): (ResidentView & { ownerId: string; campaignId: string | null }) | null {
  const row = getDatabase().prepare(`${SELECT_RESIDENT} WHERE r.id = ? AND COALESCE(c.released, 0) = 0`).get(residentId) as ResidentRow | undefined;
  if (!row) return null;
  const [view] = viewsOf([row], true);
  return { ...view, ownerId: row.user_id, campaignId: row.origin_campaign_id };
}

export type Memory = { kind: MomentKind; detail: string; at: string; campaignTitle: string };
export type StoryLine = { text: string; campaignTitle: string };
export type Visit = { username: string; action: string; at: string };

// A resident's memories: the moments its story gave it (each fight and each
// day ridden is counted, not listed: the first of each is the memory), the
// lines the story wrote about it by name, and who came by. The story's own
// words and the visitors are its owner's alone; a friend sees the moments.
export function residentMemories(residentId: string, options: { self: boolean }): { moments: Memory[]; story: StoryLine[]; visits: Visit[] } {
  const db = getDatabase();
  const resident = db.prepare(`SELECT name, form, origin_campaign_id, campaign_title FROM sanctuary_residents WHERE id = ?`).get(residentId) as
    | { name: string; form: string; origin_campaign_id: string | null; campaign_title: string }
    | undefined;
  if (!resident) return { moments: [], story: [], visits: [] };
  const title = resident.origin_campaign_id
    ? ((db.prepare(`SELECT title FROM campaigns WHERE id = ?`).get(resident.origin_campaign_id) as { title?: string } | undefined)?.title ?? resident.campaign_title)
    : resident.campaign_title;
  const rows = db
    .prepare(`SELECT kind, detail, created_at FROM sanctuary_moments WHERE resident_id = ? ORDER BY created_at, rowid`)
    .all(residentId) as Array<{ kind: MomentKind; detail: string; created_at: string }>;
  const firsts = new Set<MomentKind>();
  const moments: Memory[] = [];
  for (const row of rows) {
    if ((row.kind === "fought" || row.kind === "rode") && firsts.has(row.kind)) continue;
    firsts.add(row.kind);
    moments.push({ kind: row.kind, detail: row.detail, at: row.created_at, campaignTitle: title });
  }
  moments.reverse();
  if (!options.self) {
    return { moments: moments.slice(0, 30), story: [], visits: [] };
  }
  let story: StoryLine[] = [];
  if (resident.origin_campaign_id && hasOwnName(resident.name, resident.form)) {
    const texts = (
      db
        .prepare(`SELECT content FROM campaign_messages WHERE campaign_id = ? AND author_type = 'dm' AND instr(content, ?) > 0 ORDER BY seq DESC LIMIT 60`)
        .all(resident.origin_campaign_id, resident.name) as Array<{ content: string }>
    ).map((row) => row.content);
    story = storyLinesAbout(resident.name, texts, 4).map((text) => ({ text, campaignTitle: title }));
  }
  const visits = (
    db
      .prepare(
        `SELECT u.username AS username, v.action AS action, v.created_at AS at FROM sanctuary_visits v JOIN users u ON u.id = v.visitor_user_id
         WHERE v.resident_id = ? ORDER BY v.created_at DESC LIMIT 12`,
      )
      .all(residentId) as Visit[]
  ).map((visit) => ({ ...visit }));
  return { moments: moments.slice(0, 30), story, visits };
}

function ensureCare(residentId: string, userId: string): void {
  getDatabase()
    .prepare(`INSERT OR IGNORE INTO sanctuary_care (resident_id, user_id, updated_at) VALUES (?, ?, ?)`)
    .run(residentId, userId, nowIso());
}

// The owner opened this resident: remember when, and say when they were last
// here, so a long absence is met with a welcome and never with a reproach.
export function noteOwnerVisit(residentId: string, userId: string): string | null {
  ensureCare(residentId, userId);
  const db = getDatabase();
  const before = (db.prepare(`SELECT last_visit_at FROM sanctuary_care WHERE resident_id = ?`).get(residentId) as { last_visit_at: string | null } | undefined)?.last_visit_at ?? null;
  db.prepare(`UPDATE sanctuary_care SET last_visit_at = ?, updated_at = ? WHERE resident_id = ?`).run(nowIso(), nowIso(), residentId);
  return before;
}

export type CareOutcome = { gained: number; bond: Bond; levelUp: boolean; careLeft: number };

// A touch from its owner. Every touch is answered on the page; only the
// day's first few deepen the bond.
export function careFor(residentId: string, userId: string): CareOutcome | null {
  const resident = getResident(residentId);
  if (!resident || resident.ownerId !== userId) return null;
  ensureCare(residentId, userId);
  const db = getDatabase();
  const today = dayOf(new Date());
  const row = db.prepare(`SELECT points, day, today FROM sanctuary_care WHERE resident_id = ?`).get(residentId) as { points: number; day: string; today: number };
  const left = careLeft(row, today);
  const gained = left > 0 ? 1 : 0;
  const counted = (row.day === today ? row.today : 0) + gained;
  db.prepare(`UPDATE sanctuary_care SET points = points + ?, day = ?, today = ?, updated_at = ? WHERE resident_id = ?`).run(gained, today, counted, nowIso(), residentId);
  const bond = bondOf(resident.bond.points + gained);
  return { gained, bond, levelUp: bond.level > resident.bond.level, careLeft: Math.max(0, left - gained) };
}

// A friend's visit: kept once a day per creature, so the owner hears who came
// by without a line for every pat. True when it is the day's first.
export function noteVisit(residentId: string, visitorId: string, action: CareAction): boolean {
  const result = getDatabase()
    .prepare(`INSERT OR IGNORE INTO sanctuary_visits (id, resident_id, visitor_user_id, action, day, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(randomUUID(), residentId, visitorId, action, dayOf(new Date()), nowIso());
  return result.changes > 0;
}

export function setResidentCare(residentId: string, userId: string, patch: { favorite?: boolean; released?: boolean; portraitUrl?: string | null }): boolean {
  const resident = getDatabase().prepare(`SELECT user_id FROM sanctuary_residents WHERE id = ?`).get(residentId) as { user_id: string } | undefined;
  if (!resident || resident.user_id !== userId) return false;
  ensureCare(residentId, userId);
  const sets: string[] = [];
  const values: unknown[] = [];
  if (patch.favorite !== undefined) {
    sets.push("favorite = ?");
    values.push(patch.favorite ? 1 : 0);
  }
  if (patch.released !== undefined) {
    sets.push("released = ?");
    values.push(patch.released ? 1 : 0);
  }
  if (patch.portraitUrl !== undefined) {
    sets.push("portrait_url = ?");
    values.push(patch.portraitUrl);
  }
  if (!sets.length) return true;
  getDatabase()
    .prepare(`UPDATE sanctuary_care SET ${sets.join(", ")}, updated_at = ? WHERE resident_id = ?`)
    .run(...values, nowIso(), residentId);
  return true;
}

// Whose sanctuary a painted portrait hangs in (media-access.ts: a friend
// visiting sees the faces there).
export function sanctuaryPortraitOwners(url: string): string[] {
  return (getDatabase().prepare(`SELECT DISTINCT user_id FROM sanctuary_care WHERE portrait_url = ?`).all(url) as Array<{ user_id: string }>).map((row) => row.user_id);
}
