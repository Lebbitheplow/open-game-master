import { currentActor, currentMeans } from "@/lib/dm/acting-party";
import { keptConditions } from "@/lib/dm/condition-cap-logic";
import { normalizeLegendaryState, type LegendaryState } from "@/lib/dm/legendary-logic";
import type { EncounterSummary } from "@/lib/dm/encounter-summary";
import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import type { EnemyStats } from "@/lib/bestiary/statblock";
import type { ConditionMetaMap, EquipmentItem } from "@/lib/schemas/sheet";
import type { TurnBudget } from "@/lib/dm/action-budget";
import { normalizeIntents, type EncounterIntents } from "@/lib/db/encounter-intents";
import { restoreOwnForm } from "@/lib/db/enemy-form";
import { shownFromRow, withDormant } from "@/lib/db/level-up-switch";
import { normalizeSides, type SideExceptions } from "@/lib/dm/combat-sides-logic";
import { getSheetById, patchSheet, settleHeldGear } from "@/lib/db/sheets";
import { endUnsensed } from "@/lib/dm/ar-ws-senses-logic";
import { endedByRegain } from "@/lib/dm/condition-logic";
import { noteDominationShift } from "@/lib/db/side-watch";
import { noteGrounding } from "@/lib/db/flight-watch";
import { noteHiding } from "@/lib/db/hide-watch";
import { noteCreatureIncapacity, noteFallUnconscious } from "@/lib/db/incapacity-watch";
import { publishPersisted } from "@/lib/events";
import { isKnockedOut } from "@/lib/dm/knockout";
import { proneAsItFalls } from "@/lib/dm/mt-srd-unconscious";
import { storedGender, type Gender } from "@/lib/gender";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { pickedGender } from "@/lib/actor-sex-logic";
import { drainedBlock } from "@/lib/srd/creature-drain-logic";
import { keepNew, keepRow } from "@/lib/db/turn-rows";
import { isCompanyJob, type CompanyJob } from "@/lib/worldforge/company";
import { leadWays, saysLeadWays, type LeadWays } from "@/lib/dm/lead-ways-logic";
import { readFightSource, type FightSource } from "@/lib/dm/fight-prep-logic";

// Server-authoritative combat state. Enemy HP lives here and changes ONLY
// through the encounter tools; the AI DM narrates from tool results, never
// from imagination. Nothing in this file is client-safe: what a player is
// allowed to know is src/lib/db/encounter-view.ts, which carries vague
// health states and no numbers.

export type OrderEntry =
  // `reflex`: the second first-round turn of Thief's Reflexes (SRD 5.1),
  // gone when round 1 ends. Absent on every entry written before it.
  // `extra`: the feature an extra turn taken at once comes from (Strength
  // before Death), on a reflex entry, so the board can name it.
  | { kind: "pc"; characterId: string; userId: string; name: string; initiative: number; reflex?: boolean; extra?: string }
  | { kind: "enemy"; enemyId: string; name: string; initiative: number }
  // A slot a human DM added by hand: an allied captain, a neutral bystander,
  // a swarm counted as one thing. It has no stat block and no hit points
  // because the DM is running it out of their own notes; the engine treats
  // it exactly as it treats an enemy slot, which is to say it walks past it
  // and lets the DM narrate. Only src/lib/dm/initiative-edit.ts creates one.
  | { kind: "npc"; npcId: string; name: string; initiative: number };

// The id that identifies an order entry, whichever kind it is. Every caller
// that used to write `entry.kind === "pc" ? entry.characterId : entry.enemyId`
// asks this instead, so a fourth kind would not need finding them again.
export function orderEntryId(entry: OrderEntry): string {
  if (entry.kind === "pc") {
    return entry.characterId;
  }
  return entry.kind === "enemy" ? entry.enemyId : entry.npcId;
}

// The turn under way, named by its round and its owner, not its slot: an
// entry spliced in above the one acting (an NPC slot, reinforcements, a
// summon, a late joiner) shifts the slot mid-turn and re-armed what happens
// once a turn. A Thief's Reflexes second turn is a turn of its own.
export function turnKey(encounter: Pick<Encounter, "round" | "order" | "turnIndex">): string {
  const entry = encounter.order[encounter.turnIndex];
  const owner = entry ? `${orderEntryId(entry)}${entry.kind === "pc" && entry.reflex ? ":reflex" : ""}` : "";
  return `${encounter.round}:${owner}`;
}

// The fight as the open rolls are held against it (open-roll-logic.ts): when
// it began, its round, and whose turn of that round the pointer rests on.
export function fightNow(encounter: Pick<Encounter, "createdAt" | "round" | "order" | "turnIndex">): { createdAt: string; round: number; turnKey: string } {
  return { createdAt: encounter.createdAt, round: encounter.round, turnKey: turnKey(encounter) };
}

export type EncounterStatus = "active" | "ended";
export type EnemyStatus = "alive" | "dead" | "fled";

// A fight, or a tactical board with nobody to fight on it. Scenes exist so a
// DM can put the party's tokens on a map outside combat; they share this
// table because battle_maps hang off an encounter id, and they are marked
// rather than inferred from "no enemies" so that getActiveEncounter keeps
// meaning "a fight is running" everywhere it is already asked.
export type EncounterKind = "fight" | "scene";

export type Encounter = {
  id: string;
  campaignId: string;
  status: EncounterStatus;
  kind: EncounterKind;
  round: number;
  turnIndex: number;
  // False while initiative entries are still being collected in `order`.
  orderReady: boolean;
  order: OrderEntry[];
  // Campaign seq when the pointer landed on the current PC; advancement
  // requires a player message from them with a later seq.
  waitingSeq: number;
  // Action economy of the combatant currently acting; null before anyone
  // has spent anything. Owned by src/lib/dm/action-budget.ts.
  turnBudget: TurnBudget | null;
  // Combatants who lose their first turn to surprise (character sheet ids
  // and enemy ids). Emptied when round 1 ends.
  surprisedIds: string[];
  // Enemies that have spent their reaction this round (src/lib/dm/opportunity.ts).
  reactionsUsed: string[];
  // Ammunition spent in this fight, keyed "<characterId>|<inventory line>".
  // Empty unless the `ammunition` variant rule is on (src/lib/srd/ammunition.ts).
  // A line whose last one was spent keeps itself beside its count, so what
  // is recovered comes back as that line, its row and tags with it. A magic
  // line counts its pieces that hit (src/lib/dm/ammo-tally.ts), which come
  // back as ordinary ammunition.
  ammoSpent: Record<string, number | { spent: number; line?: EquipmentItem; hits?: number }>;
  // Who attacked whom this round (attacker ref id to target ref ids), so
  // every client draws the same hairlines. Only meaningful while `round`
  // matches the encounter's; written by recordEncounterTarget.
  targets: { round: number; pairs: Record<string, string[]> };
  // What the DM has declared each enemy is about to do (enemy id to the
  // declared intent). Only meaningful while `round` matches the encounter's;
  // written by recordEncounterIntent (src/lib/dm/intent.ts reads it).
  intents: EncounterIntents;
  // The combatants fighting on the side their kind does not (a companion
  // turned on the party, a summon gone wild): combatant id to side. Written
  // only by setEncounterSides (src/lib/dm/combat-sides.ts moves people);
  // saveEncounter leaves it alone. Read sides through src/lib/dm/combatant.ts,
  // which also knows a domination's.
  sides: SideExceptions;
  // The characters this fight goes on without until they arrive (issue 740,
  // src/lib/dm/fight-away-logic.ts). Written only by setEncounterAway;
  // saveEncounter leaves it alone.
  awayIds: string[];
  // Legendary action and resistance pools per enemy, and whether this
  // fight is in a lair (src/lib/dm/legendary-logic.ts).
  legendary: LegendaryState;
  outcome: string;
  summary: string;
  // The after-the-fight card, once the fight has ended.
  summaryCard: EncounterSummary | null;
  // The world clock's instant (minutes) when the fight ended, so a foe who
  // comes back to a later one has had the time since to come to and rest
  // (src/lib/dm/foe-return.ts, issue #667). Null while it runs, and on a
  // fight that ended before it was kept.
  endedInstant: number | null;
  // How it ended, in the words end_encounter's reason gave; "" when none
  // were given, and on a fight the server closed itself.
  endReason: string;
  // The place the party stood at when it began (locations.id); null at a
  // table with no place on record, and on a fight from before it was kept.
  locationId: string | null;
  // When the turn under way began, in ms (saveEncounter keeps it): what a
  // turn timer counts from. Absent on a fight no save has touched since the
  // column came.
  turnSince?: number;
  createdAt: string;
  updatedAt: string;
};

export type EncounterEnemy = {
  id: string;
  encounterId: string;
  campaignId: string;
  slug: string;
  displayName: string;
  maxHp: number;
  currentHp: number;
  ac: number;
  initiative: number | null;
  status: EnemyStatus;
  cr: number;
  xp: number;
  conditions: string[];
  conditionMeta: ConditionMetaMap;
  // Spell this enemy is concentrating on, or null. Best-effort server
  // tracking (src/lib/dm/enemy-damage.ts breaks it on damage).
  concentration: string | null;
  // Rounds the concentration has left (src/lib/dm/concentration-clock.ts);
  // null = no clock.
  concentrationRounds?: number | null;
  stats: EnemyStats;
  // The Cast NPC this enemy is (src/lib/db/npcs.ts), so their next fight
  // finds them by who they are rather than by a name (issue #667). Empty
  // for a bestiary creature.
  npcId?: string;
  // The enemy row of the fight this creature last fought in, when it came
  // back from it as that fight left it (src/lib/dm/foe-return.ts). Empty
  // for a creature that arrived fresh.
  carriedFrom?: string;
  // Who a nameless foe is: a race id (src/lib/npc-race.ts) as
  // start_encounter told it, and a gender as told or picked when it arrived
  // (insertEnemy). Its flat face and a 3D view's model read them through
  // src/lib/actor-sex-logic.ts foeLook; a Cast NPC's are the Cast's.
  race?: string;
  gender?: Gender;
  // The table has seen what this creature really is (reveal_enemy,
  // src/lib/dm/reveal-tools.ts): in a genre that draws a disguised monster
  // as a person, its token is the creature it fights as from here on. Kept
  // on the row, so a new name, damage and a later fight do not put the mask
  // back. Absent while the disguise holds.
  revealed?: true;
  // The enemy row this one rides, as its mount (issue 1055): the pair stands
  // on this rider's token and the mount's own turn moves it
  // (src/lib/dm/enemy-riders.ts). Empty on foot.
  ridesEnemyId?: string;
  // On a mount's row: the rider steering it (a controlled mount, ruling 2).
  // It has no turn and no place in the order, moves on that rider's turn
  // and takes only the Dash, Disengage and Dodge actions. Absent for a mount
  // that acts as it wishes, the default.
  ledBy?: string;
  // That rider is off it: it takes a turn of its own from now on, and the
  // next walk of the order makes sure of its place there
  // (src/lib/dm/enemy-riders.ts seatFreedMounts).
  slotOwed?: true;
  // That mount's size, which is the space the pair's one token fills (ruling
  // 1): read with the row, so every measure from the token finds it.
  pairSize?: string;
  // Its nerve broke in this fight (issue 1501, src/lib/dm/morale.ts): it
  // makes no attack and spends its turns getting away, or yields. Kept on
  // the row of this fight only: a foe that comes back to a later one arrives
  // on a new row with its nerve whole.
  broken?: true;
  // A rally has reached it in this fight (issue 1501, step 3,
  // src/lib/dm/rally.ts): it rolled to turn back once, and no later rally
  // asks it again, whichever way that roll went.
  rallied?: true;
  // Its prepared fight names it the side's leader (morale-logic.ts leaderOf
  // reads it before any challenge rating). Set as the fight opens and never
  // after.
  leads?: true;
  // Its job in its side, when its prepared fight was filled from a usual
  // company (issue 1500, src/lib/dm/intent.ts standoffAttack). Set as the
  // fight opens and never after.
  job?: CompanyJob;
  createdAt: string;
  updatedAt: string;
};

type EncounterRow = {
  id: string;
  campaign_id: string;
  status: EncounterStatus;
  kind: EncounterKind;
  round: number;
  turn_index: number;
  order_ready: number;
  order_json: string;
  waiting_seq: number;
  turn_budget_json: string | null;
  surprised_ids_json: string | null;
  reactions_used_json: string | null;
  ammo_spent_json: string | null;
  targets_json: string | null;
  intents_json: string | null;
  sides_json?: string | null;
  away_ids_json?: string | null;
  outcome: string;
  summary: string;
  legendary_json: string | null;
  summary_json: string | null;
  ended_instant?: number | null;
  end_reason?: string | null;
  location_id?: string | null;
  turn_since?: number | null;
  created_at: string;
  updated_at: string;
};

type EnemyRow = {
  id: string;
  encounter_id: string;
  campaign_id: string;
  slug: string;
  display_name: string;
  max_hp: number;
  current_hp: number;
  ac: number;
  initiative: number | null;
  status: EnemyStatus;
  cr: number;
  xp: number;
  conditions_json: string;
  condition_meta_json: string | null;
  concentration: string | null;
  concentration_rounds?: number | null;
  stat_json: string;
  npc_id?: string | null;
  carried_from?: string | null;
  race?: string | null;
  gender?: string | null;
  revealed?: number | null;
  rides_enemy_id?: string | null;
  led_by_enemy_id?: string | null;
  broken?: number | null;
  rallied?: number | null;
  leads?: number | null;
  company_job?: string | null;
  created_at: string;
  updated_at: string;
};

function normalizeTargets(raw: unknown): Encounter["targets"] {
  const record = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const round = typeof record.round === "number" ? record.round : 0;
  const pairs: Record<string, string[]> = {};
  const rawPairs =
    record.pairs && typeof record.pairs === "object"
      ? (record.pairs as Record<string, unknown>)
      : {};
  for (const [attacker, targets] of Object.entries(rawPairs)) {
    if (Array.isArray(targets)) {
      pairs[attacker] = targets.filter((entry): entry is string => typeof entry === "string");
    }
  }
  return { round, pairs };
}

// One attacker naming one target this round. Kept separate from
// saveEncounter so a handler holding a stale Encounter cannot clobber it,
// and keyed by round so a new round simply supersedes the old lines.
export function recordEncounterTarget(
  encounterId: string,
  round: number,
  attackerRef: string,
  targetRef: string,
) {
  const db = getDatabase();
  const row = db
    .prepare(`SELECT targets_json FROM encounters WHERE id = ?`)
    .get(encounterId) as { targets_json: string | null } | undefined;
  if (!row) {
    return;
  }
  const current = normalizeTargets(parseJson<unknown>(row.targets_json ?? "{}", {}));
  const pairs = current.round === round ? current.pairs : {};
  const list = pairs[attackerRef] ?? [];
  if (!list.includes(targetRef)) {
    pairs[attackerRef] = [...list, targetRef].slice(-6);
  }
  keepRow("encounters", encounterId);
  db.prepare(`UPDATE encounters SET targets_json = ? WHERE id = ?`).run(
    JSON.stringify({ round, pairs }),
    encounterId,
  );
}

function mapEncounter(row: EncounterRow): Encounter {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    status: row.status,
    kind: row.kind === "scene" ? "scene" : "fight",
    round: row.round,
    turnIndex: row.turn_index,
    orderReady: Boolean(row.order_ready),
    order: parseJson<OrderEntry[]>(row.order_json, []),
    waitingSeq: row.waiting_seq,
    turnBudget: parseJson<TurnBudget | null>(row.turn_budget_json, null),
    surprisedIds: parseJson<string[]>(row.surprised_ids_json, []),
    reactionsUsed: parseJson<string[]>(row.reactions_used_json, []),
    ammoSpent: parseJson<Encounter["ammoSpent"]>(row.ammo_spent_json, {}),
    targets: normalizeTargets(parseJson<unknown>(row.targets_json ?? "{}", {})),
    intents: normalizeIntents(parseJson<unknown>(row.intents_json ?? "{}", {})),
    sides: normalizeSides(parseJson<unknown>(row.sides_json ?? "{}", {})),
    awayIds: parseJson<string[]>(row.away_ids_json ?? "[]", []),
    legendary: normalizeLegendaryState(parseJson<unknown>(row.legendary_json ?? "{}", {})),
    outcome: row.outcome,
    summary: row.summary,
    summaryCard: parseJson<EncounterSummary | null>(row.summary_json ?? "null", null),
    endedInstant: typeof row.ended_instant === "number" ? row.ended_instant : null,
    endReason: row.end_reason ?? "",
    locationId: row.location_id || null,
    ...(typeof row.turn_since === "number" ? { turnSince: row.turn_since } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapEnemy(row: EnemyRow): EncounterEnemy {
  const { conditions, meta: conditionMeta } = shownFromRow(row.campaign_id, row.conditions_json, row.condition_meta_json);
  return {
    id: row.id,
    encounterId: row.encounter_id,
    campaignId: row.campaign_id,
    slug: row.slug,
    displayName: row.display_name,
    maxHp: row.max_hp,
    currentHp: row.current_hp,
    ac: row.ac,
    initiative: row.initiative,
    status: row.status,
    cr: row.cr,
    xp: row.xp,
    conditions,
    conditionMeta,
    concentration: row.concentration ?? null,
    concentrationRounds: row.concentration_rounds ?? null,
    // The block as a drained creature fights with it (a shadow's Strength
    // Drain): the row keeps its own numbers, so the drain lifts with its
    // condition (creature-drain-logic.ts).
    stats: drainedBlock(parseJson<EnemyStats>(row.stat_json, {
      ac: row.ac,
      maxHp: row.max_hp,
      dexMod: 0,
      speed: "30",
      attacks: [],
      traits: [],
      resist: "",
      immune: "",
      vulnerable: "",
      conditionImmune: "",
      cr: row.cr,
      xp: row.xp,
    }), conditions, conditionMeta),
    ...(row.npc_id ? { npcId: row.npc_id } : {}),
    ...(row.carried_from ? { carriedFrom: row.carried_from } : {}),
    ...(row.race ? { race: row.race } : {}),
    ...(storedGender(row.gender) ? { gender: storedGender(row.gender) } : {}),
    ...(row.revealed ? { revealed: true as const } : {}),
    ...(row.rides_enemy_id ? { ridesEnemyId: row.rides_enemy_id, ...pairSizeOf(row.rides_enemy_id) } : {}),
    ...(row.led_by_enemy_id === SLOT_OWED ? { slotOwed: true as const } : row.led_by_enemy_id ? { ledBy: row.led_by_enemy_id } : {}),
    ...(row.broken ? { broken: true as const } : {}),
    ...(row.rallied ? { rallied: true as const } : {}),
    ...(row.leads ? { leads: true as const } : {}),
    ...(isCompanyJob(row.company_job) ? { job: row.company_job } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createEncounter(
  campaignId: string,
  summary: string,
  kind: EncounterKind = "fight",
): Encounter | null {
  // One board at a time, and the fight always wins it. A fight breaking out
  // on an exploration map closes the scene here rather than in each caller,
  // so two active rows can never both claim to own the battle map; a scene
  // asked for while a fight is running is refused instead, because a fight
  // is not something to quietly clear off the table.
  if (getActiveEncounter(campaignId)) {
    return null;
  }
  const scene = getActiveScene(campaignId);
  if (scene) {
    if (kind === "scene") {
      return null;
    }
    endEncounter(scene.id, "the fight began");
  }
  const id = crypto.randomUUID();
  const now = nowIso();
  getDatabase()
    .prepare(
      `INSERT INTO encounters (id, campaign_id, status, kind, summary, location_id, created_at, updated_at)
       VALUES (?, ?, 'active', ?, ?, (SELECT id FROM locations WHERE campaign_id = ? AND is_current = 1 LIMIT 1), ?, ?)`,
    )
    .run(id, campaignId, kind, summary.slice(0, 300), campaignId, now, now);
  // A fight a GM turn began goes with the turn's revert (issue 685).
  keepNew("encounters", id, campaignId);
  // A sheet saved before every sheet said what it holds says so now, as the
  // fight that makes it matter begins (src/lib/dm/held-default.ts).
  if (kind !== "scene") {
    for (const sheet of settleHeldGear(campaignId)) {
      publishPersisted(campaignId, "sheet_updated", { sheet });
    }
  }
  return getEncounter(id);
}

export function getEncounter(id: string): Encounter | null {
  const row = getDatabase().prepare(`SELECT * FROM encounters WHERE id = ?`).get(id) as
    | EncounterRow
    | undefined;
  return row ? mapEncounter(row) : null;
}

// "Is a fight running?" Scenes are deliberately invisible here: every combat
// rule in the engine asks this question, and none of them should fire because
// the party is standing on an exploration map.
// Whose turn counts a duration begun now that has no combatant of this
// fight for its source: the combatant whose turn it is (condition-logic.ts
// countsOn, active-effects.ts). Undefined outside a fight, or when the
// source is in the order and counts it itself.
export function turnCounterFor(campaignId: string, source?: string): string | undefined {
  const encounter = getActiveEncounter(campaignId);
  if (!encounter || (source && encounter.order.some((entry) => orderEntryId(entry) === source))) {
    return undefined;
  }
  const entry = encounter.order[encounter.turnIndex];
  return entry ? orderEntryId(entry) : undefined;
}

export function getActiveEncounter(campaignId: string): Encounter | null {
  const row = getDatabase()
    .prepare(
      `SELECT * FROM encounters WHERE campaign_id = ? AND status = 'active' AND kind = 'fight'
       ORDER BY created_at DESC LIMIT 1`,
    )
    .get(campaignId) as EncounterRow | undefined;
  return row ? mapEncounter(row) : null;
}

// The fight's ammunition tally alone, for a writer that holds no fresh copy
// of the whole encounter (src/lib/dm/ally-thrown.ts marks a thrown weapon in
// the middle of an attack, whose other steps save the turn's budget).
export function setEncounterAmmoSpent(id: string, tally: Encounter["ammoSpent"]) {
  getDatabase().prepare(`UPDATE encounters SET ammo_spent_json = ?, updated_at = ? WHERE id = ?`).run(JSON.stringify(tally), nowIso(), id);
}

// When the campaign's last fight ended, or null when it has had none: what
// a roll is older or newer than (src/lib/dm/encounter-open.ts carryHides
// reads a hide made since).
export function getLastFightEndTime(campaignId: string): string | null {
  const row = getDatabase()
    .prepare(`SELECT updated_at FROM encounters WHERE campaign_id = ? AND status = 'ended' ORDER BY updated_at DESC LIMIT 1`)
    .get(campaignId) as { updated_at?: string } | undefined;
  return row?.updated_at ?? null;
}

// The fight that closed last, for a call that arrives after the server has
// already closed it (src/lib/dm/encounter-tools.ts handleEndEncounter).
export function getLatestEndedEncounter(campaignId: string): Encounter | null {
  const row = getDatabase()
    .prepare(
      `SELECT * FROM encounters WHERE campaign_id = ? AND status = 'ended' AND kind = 'fight'
       ORDER BY updated_at DESC LIMIT 1`,
    )
    .get(campaignId) as EncounterRow | undefined;
  return row ? mapEncounter(row) : null;
}

// Every fight the party has finished, oldest first: what an export tells the
// campaign's battles from. Scenes are boards nobody fought on.
export function listEndedFights(campaignId: string): Encounter[] {
  const rows = getDatabase()
    .prepare(`SELECT * FROM encounters WHERE campaign_id = ? AND status = 'ended' AND kind = 'fight' ORDER BY created_at, rowid`)
    .all(campaignId) as EncounterRow[];
  return rows.map(mapEncounter);
}

export function getActiveScene(campaignId: string): Encounter | null {
  const row = getDatabase()
    .prepare(
      `SELECT * FROM encounters WHERE campaign_id = ? AND status = 'active' AND kind = 'scene'
       ORDER BY created_at DESC LIMIT 1`,
    )
    .get(campaignId) as EncounterRow | undefined;
  return row ? mapEncounter(row) : null;
}

// Whatever owns the tactical board right now. Only the map layer asks this:
// the fight comes first, because createEncounter closes any scene the moment
// one starts, so the two can never both be open.
export function getActiveBoard(campaignId: string): Encounter | null {
  return getActiveEncounter(campaignId) ?? getActiveScene(campaignId);
}

// The turn a turn timer runs for: the turn under way, and the enemies' pass
// held before it as a turn of its own (enemies-due.ts), so the player's time
// starts when the GM hands the turn on, not while the monsters act. Empty
// while the order is still collected.
export function timedTurnKey(encounter: Pick<Encounter, "round" | "order" | "turnIndex" | "orderReady" | "legendary">): string {
  if (!encounter.orderReady) {
    return "";
  }
  return `${turnKey(encounter)}${encounter.legendary.due?.length ? ":enemies" : ""}`;
}

// An ended fight is never written back: a copy read while it ran (a handler
// that held it across the blow that ended it) set it running again, and the
// fight moved on to an empty turn and paid its XP twice (issue 1492). Ending
// is endEncounter's, and an ended fight is not reopened.
export function saveEncounter(encounter: Encounter) {
  // The fight as the GM turn found it, kept for its revert (issue 685).
  keepRow("encounters", encounter.id);
  const key = timedTurnKey(encounter);
  getDatabase()
    .prepare(
      `UPDATE encounters SET status = ?, round = ?, turn_index = ?, order_ready = ?,
       order_json = ?, waiting_seq = ?, turn_budget_json = ?, surprised_ids_json = ?,
       reactions_used_json = ?, ammo_spent_json = ?, legendary_json = ?, outcome = ?, updated_at = ?,
       turn_since = CASE WHEN turn_key IS ? AND turn_since IS NOT NULL THEN turn_since ELSE ? END,
       turn_key = ? WHERE id = ? AND status <> 'ended'`,
    )
    .run(
      encounter.status,
      encounter.round,
      encounter.turnIndex,
      encounter.orderReady ? 1 : 0,
      JSON.stringify(encounter.order),
      encounter.waitingSeq,
      encounter.turnBudget ? JSON.stringify(encounter.turnBudget) : null,
      JSON.stringify(encounter.surprisedIds),
      JSON.stringify(encounter.reactionsUsed),
      JSON.stringify(encounter.ammoSpent),
      JSON.stringify(encounter.legendary),
      encounter.outcome,
      nowIso(),
      key,
      Date.now(),
      key,
      encounter.id,
    );
}

// The one writer of an encounter's side exceptions (combat-sides-logic.ts).
// Kept apart from saveEncounter, as the target lines are, so a handler that
// read the encounter before a side changed cannot write the old sides back.
export function setEncounterSides(encounterId: string, sides: SideExceptions) {
  keepRow("encounters", encounterId);
  getDatabase()
    .prepare(`UPDATE encounters SET sides_json = ?, updated_at = ? WHERE id = ?`)
    .run(JSON.stringify(sides), nowIso(), encounterId);
}

// The target lines and declared intents as a creature leaves them that was
// taken out of the fight, or put back in it (fight-removal.ts). Everything
// else adds to them one at a time (recordEncounterTarget,
// recordEncounterIntent), and saveEncounter never writes them.
export function setEncounterDeclarations(encounterId: string, declared: Pick<Encounter, "targets" | "intents">) {
  keepRow("encounters", encounterId);
  getDatabase()
    .prepare(`UPDATE encounters SET targets_json = ?, intents_json = ?, updated_at = ? WHERE id = ?`)
    .run(JSON.stringify(declared.targets), JSON.stringify(declared.intents), nowIso(), encounterId);
}

// A creature's own row, gone from the fight (fight-removal.ts keeps what
// puts it back). A death or a flight keeps its row: it was there.
export function deleteEnemy(enemyId: string) {
  keepRow("encounter_enemies", enemyId);
  getDatabase().prepare(`DELETE FROM encounter_enemies WHERE id = ?`).run(enemyId);
}

// The one writer of who a fight goes on without, apart from saveEncounter for
// the reason setEncounterSides is.
export function setEncounterAway(encounterId: string, awayIds: string[]) {
  keepRow("encounters", encounterId);
  getDatabase()
    .prepare(`UPDATE encounters SET away_ids_json = ?, updated_at = ? WHERE id = ?`)
    .run(JSON.stringify(awayIds), nowIso(), encounterId);
}

// A prepared fight's notes for the storyteller (issue 1500): the GM's prep,
// so they are kept off the Encounter that the views and the event stream
// read, and no client is sent them by a field added to a projection later.
export function setEncounterNote(encounterId: string, note: string) {
  keepRow("encounters", encounterId);
  getDatabase()
    .prepare(`UPDATE encounters SET prepared_note = ?, updated_at = ? WHERE id = ?`)
    .run(note, nowIso(), encounterId);
}

export function getEncounterNote(encounterId: string): string {
  const row = getDatabase().prepare(`SELECT prepared_note FROM encounters WHERE id = ?`).get(encounterId) as
    | { prepared_note?: string | null }
    | undefined;
  return row?.prepared_note ?? "";
}

// What the party has read of who leads the enemy side (issue 1501, step 5,
// src/lib/dm/leader-logic.ts): '' for nothing, an enemy's id, or '-' and a
// count for a side they read and found leaderless (readNobody). Apart from saveEncounter for the
// reason setEncounterSides is.
export function setEncounterLeaderRead(encounterId: string, read: string) {
  keepRow("encounters", encounterId);
  getDatabase()
    .prepare(`UPDATE encounters SET leader_read = ?, updated_at = ? WHERE id = ?`)
    .run(read, nowIso(), encounterId);
}

export function getEncounterLeaderRead(encounterId: string): string {
  const row = getDatabase().prepare(`SELECT leader_read FROM encounters WHERE id = ?`).get(encounterId) as
    | { leader_read?: string | null }
    | undefined;
  return row?.leader_read ?? "";
}

// Whose fight it is and how they fight (issue 1500, src/lib/dm/
// fight-prep-logic.ts): the GM's prep, kept off the Encounter for the reason
// its notes are.
export function setEncounterSource(encounterId: string, source: FightSource) {
  keepRow("encounters", encounterId);
  getDatabase()
    .prepare(`UPDATE encounters SET prepared_source = ?, updated_at = ? WHERE id = ?`)
    .run(JSON.stringify(source), nowIso(), encounterId);
}

export function getEncounterSource(encounterId: string): FightSource | null {
  const row = getDatabase().prepare(`SELECT prepared_source FROM encounters WHERE id = ?`).get(encounterId) as
    | { prepared_source?: string | null }
    | undefined;
  if (!row?.prepared_source) {
    return null;
  }
  try {
    return readFightSource(JSON.parse(row.prepared_source));
  } catch {
    return null;
  }
}

// How the enemy side is led, as its prepared fight said (issue 1500, step
// 4, src/lib/dm/lead-ways-logic.ts): the answers as JSON, or '' for a fight
// that says none. Apart from saveEncounter for the reason setEncounterSides
// is.
export function setEncounterLeadWays(encounterId: string, ways: LeadWays) {
  keepRow("encounters", encounterId);
  getDatabase()
    .prepare(`UPDATE encounters SET lead_ways = ?, updated_at = ? WHERE id = ?`)
    .run(saysLeadWays(ways) ? JSON.stringify(leadWays(ways)) : "", nowIso(), encounterId);
}

export function getEncounterLeadWays(encounterId: string): LeadWays {
  const row = getDatabase().prepare(`SELECT lead_ways FROM encounters WHERE id = ?`).get(encounterId) as
    | { lead_ways?: string | null }
    | undefined;
  if (!row?.lead_ways) {
    return {};
  }
  try {
    return leadWays(JSON.parse(row.lead_ways));
  } catch {
    return {};
  }
}

export function setEncounterSummary(encounterId: string, summary: EncounterSummary, line: string) {
  keepRow("encounters", encounterId);
  getDatabase()
    .prepare(`UPDATE encounters SET summary_json = ?, summary = ?, updated_at = ? WHERE id = ?`)
    .run(JSON.stringify(summary), line.slice(0, 600), nowIso(), encounterId);
}

// `endedInstant`: the world clock's instant the fight ended at, for a foe
// who comes back to a later one (issue #667). A scene closing passes none.
export function endEncounter(id: string, outcome: string, endedInstant?: number) {
  keepRow("encounters", id);
  getDatabase()
    .prepare(`UPDATE encounters SET status = 'ended', outcome = ?, ended_instant = COALESCE(?, ended_instant), updated_at = ? WHERE id = ?`)
    .run(outcome.slice(0, 60), endedInstant ?? null, nowIso(), id);
}

// The story's words for how a fight ended, kept with it once it is over.
export const END_REASON_MAX = 300;

export function setEncounterEndReason(id: string, reason: string) {
  keepRow("encounters", id);
  getDatabase().prepare(`UPDATE encounters SET end_reason = ? WHERE id = ?`).run(reason.trim().slice(0, END_REASON_MAX), id);
}

// The size on a mount's block, for its rider's row.
function pairSizeOf(mountId: string): { pairSize?: string } {
  const row = getDatabase().prepare(`SELECT stat_json FROM encounter_enemies WHERE id = ?`).get(mountId) as { stat_json?: string } | undefined;
  const size = row ? parseJson<{ size?: string }>(row.stat_json ?? "{}", {}).size : undefined;
  return size ? { pairSize: size } : {};
}

export function insertEnemy(input: {
  encounterId: string;
  campaignId: string;
  slug: string;
  displayName: string;
  initiative: number;
  stats: EnemyStats;
  // The Cast NPC this enemy is, so their next fight finds them (issue #667).
  npcId?: string;
  // Who a nameless foe is, for its face and a 3D view's model
  // (src/lib/actor-sex-logic.ts); "" or absent for unspecified. A nameless
  // foe told no gender takes a pick from its own id here, once, and keeps
  // it; a Cast NPC's look is the Cast's, read live, so theirs stays "".
  race?: string;
  gender?: Gender;
  // Already seen for what it is in an earlier fight (reveal_enemy).
  revealed?: boolean;
  // A creature come back from an earlier fight as it left them
  // (src/lib/dm/foe-return.ts): its hit points, its conditions, the XP the
  // earlier fight did not already pay, and the row it came from. Absent, it
  // arrives whole and fresh.
  arrives?: {
    currentHp: number;
    conditions: string[];
    conditionMeta: ConditionMetaMap;
    xp: number;
    carriedFrom: string;
  };
}): EncounterEnemy {
  const id = crypto.randomUUID();
  const now = nowIso();
  const arrives = input.arrives;
  // Only a creature still knocked out arrives at 0: anyone else standing in
  // the fight has at least 1 hit point.
  const down = arrives ? isKnockedOut({ status: "alive", currentHp: arrives.currentHp, conditions: arrives.conditions, conditionMeta: arrives.conditionMeta }) : false;
  const currentHp = arrives
    ? Math.min(input.stats.maxHp, Math.max(down ? 0 : 1, Math.round(arrives.currentHp)))
    : input.stats.maxHp;
  getDatabase()
    .prepare(
      `INSERT INTO encounter_enemies (
        id, encounter_id, campaign_id, slug, display_name, max_hp, current_hp,
        ac, initiative, status, cr, xp, stat_json, conditions_json, condition_meta_json,
        npc_id, carried_from, race, gender, revealed, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'alive', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.encounterId,
      input.campaignId,
      input.slug,
      input.displayName.slice(0, 80),
      input.stats.maxHp,
      currentHp,
      input.stats.ac,
      input.initiative,
      input.stats.cr,
      arrives ? Math.max(0, Math.round(arrives.xp)) : input.stats.xp,
      JSON.stringify(input.stats),
      JSON.stringify(arrives ? keptConditions(arrives.conditions, arrives.conditionMeta) : []),
      JSON.stringify(arrives ? arrives.conditionMeta : {}),
      input.npcId ?? "",
      arrives?.carriedFrom ?? "",
      input.race ?? "",
      input.gender || (input.npcId ? "" : pickedGender(id)),
      input.revealed ? 1 : 0,
      now,
      now,
    );
  // A creature a GM turn brought in leaves with the turn's revert (issue 685).
  keepNew("encounter_enemies", id, input.campaignId);
  const enemy = getEnemy(id);
  if (!enemy) {
    throw new Error("Failed to create encounter enemy.");
  }
  return enemy;
}

export function getEnemy(id: string): EncounterEnemy | null {
  const row = getDatabase().prepare(`SELECT * FROM encounter_enemies WHERE id = ?`).get(id) as
    | EnemyRow
    | undefined;
  return row ? mapEnemy(row) : null;
}

export function listEnemies(encounterId: string): EncounterEnemy[] {
  const rows = getDatabase()
    .prepare(`SELECT * FROM encounter_enemies WHERE encounter_id = ? ORDER BY created_at ASC`)
    .all(encounterId) as EnemyRow[];
  return rows.map(mapEnemy);
}

// Everyone in the running fight, and in a fight that ended since `since`,
// by the names the prose would use, or none. `since` is the start of the
// turn being posted: the order a turn recites as its fight ends names that
// fight, which is no longer running when the turn's narration is posted.
export function fightNames(campaignId: string, since: string): string[] {
  const rows = getDatabase()
    .prepare(`SELECT * FROM encounters WHERE campaign_id = ? AND kind = 'fight' AND (status = 'active' OR updated_at >= ?)`)
    .all(campaignId, since) as EncounterRow[];
  return rows
    .map(mapEncounter)
    .flatMap((encounter) => [...encounter.order.map((entry) => entry.name), ...listEnemies(encounter.id).map((enemy) => enemy.displayName)]);
}

// The foes that died in a fight since `since`, by the names they fought
// under. A fled or spared foe is not among them. The story arc reads this
// for a boss it was saving for a later act (src/lib/dm/arc.ts
// fallenPlannedBosses).
export function slainFoeNames(campaignId: string, since: string): string[] {
  const rows = getDatabase()
    .prepare(
      `SELECT enemy.display_name AS name FROM encounter_enemies enemy
       JOIN encounters fight ON fight.id = enemy.encounter_id
       WHERE fight.campaign_id = ? AND fight.kind = 'fight' AND fight.updated_at >= ? AND enemy.status = 'dead'`,
    )
    .all(campaignId, since) as Array<{ name: string }>;
  return rows.map((row) => row.name);
}

// The dead of one fight, each with who killed it and with what, by name; ""
// where nothing on record says (a hazard, a hand on the GM's console). Not on
// EncounterEnemy: the players' view of the board has no use for it.
export type Fall = { foe: string; by: string; with: string };
export function listFalls(encounterId: string): Fall[] {
  const rows = getDatabase()
    .prepare(`SELECT id, display_name AS name, status, felled_by AS felled FROM encounter_enemies WHERE encounter_id = ? ORDER BY created_at ASC`)
    .all(encounterId) as Array<{ id: string; name: string; status: string; felled: string | null }>;
  return rows.filter((row) => row.status === "dead").map(({ name, felled }) => {
    const blow = parseJson<{ kind?: string; ref?: string; with?: string } | null>(felled || "null", null);
    // A call may name a creature by its id or by its name on the board.
    const by = blow?.ref ? (blow.kind === "sheet" ? getSheetById(blow.ref)?.name : rows.find((row) => row.id === blow.ref || row.name === blow.ref)?.name) : "";
    return { foe: name, by: by ?? "", with: blow?.with ?? "" };
  });
}

// The foes of the fights that ended since `since` and were worth
// experience, by the names they fought under: what a later award's reason is
// read against, so a fight the server paid is not paid again under its foes'
// names (src/lib/dm/story-xp.ts). An ally on the board is worth none and is
// not among them.
export function listPaidFoeNames(campaignId: string, since: string): string[] {
  const rows = getDatabase()
    .prepare(
      `SELECT enemy.display_name AS name FROM encounter_enemies enemy
       JOIN encounters fight ON fight.id = enemy.encounter_id
       WHERE fight.campaign_id = ? AND fight.kind = 'fight' AND fight.status = 'ended' AND fight.updated_at >= ? AND enemy.xp > 0`,
    )
    .all(campaignId, since) as Array<{ name: string }>;
  return rows.map((row) => row.name);
}

// A prepared encounter's overrides: this one is called Snik, that one has
// 3 hit points. Written before anybody has acted, so the stat snapshot
// keeps the printed block. The damage a creature already carries stays
// taken (issue #667: one come back hurt from an earlier fight was healed
// by a rename): the new maximum less what it had lost.
export function patchEnemyIdentity(
  enemyId: string,
  patch: { displayName?: string; maxHp?: number },
): EncounterEnemy | null {
  keepRow("encounter_enemies", enemyId);
  const existing = getEnemy(enemyId);
  if (!existing) {
    return null;
  }
  const displayName = patch.displayName?.trim().slice(0, 80) || existing.displayName;
  const maxHp = patch.maxHp && patch.maxHp > 0 ? Math.round(patch.maxHp) : existing.maxHp;
  const lost = Math.max(0, existing.maxHp - existing.currentHp);
  const currentHp = isKnockedOut(existing) ? 0 : Math.max(1, maxHp - lost);
  getDatabase()
    .prepare(
      `UPDATE encounter_enemies SET display_name = ?, max_hp = ?, current_hp = ?, updated_at = ?
       WHERE id = ?`,
    )
    .run(displayName, maxHp, currentHp, nowIso(), enemyId);
  return getEnemy(enemyId);
}

// The maximum moved by `delta` (an active effect's maxHp, effects-logic.ts):
// a raise lifts the current hit points with it, a drop only caps them.
export function shiftEnemyMaxHp(enemyId: string, delta: number): EncounterEnemy | null {
  keepRow("encounter_enemies", enemyId);
  const existing = getEnemy(enemyId);
  if (!existing || !delta) {
    return existing;
  }
  const maxHp = Math.max(1, existing.maxHp + delta);
  const currentHp = delta > 0 ? existing.currentHp + delta : Math.min(existing.currentHp, maxHp);
  getDatabase()
    .prepare(`UPDATE encounter_enemies SET max_hp = ?, current_hp = ?, updated_at = ? WHERE id = ?`)
    .run(maxHp, currentHp, nowIso(), enemyId);
  return getEnemy(enemyId);
}

// A new name and nothing else, mid-fight: hit points, conditions and the
// stat snapshot stay exactly as the fight left them (patchEnemyIdentity
// above may set a new maximum, which is right only before anybody has acted).
export function renameEnemy(enemyId: string, displayName: string) {
  keepRow("encounter_enemies", enemyId);
  getDatabase()
    .prepare(`UPDATE encounter_enemies SET display_name = ?, updated_at = ? WHERE id = ?`)
    .run(displayName.trim().slice(0, 80), nowIso(), enemyId);
}

export function patchEnemyHp(
  enemyId: string,
  currentHp: number,
  status: EnemyStatus,
): EncounterEnemy | null {
  keepRow("encounter_enemies", enemyId);
  const before = getEnemy(enemyId);
  getDatabase()
    .prepare(
      `UPDATE encounter_enemies SET current_hp = ?, status = ?, updated_at = ? WHERE id = ?`,
    )
    .run(currentHp, status, nowIso(), enemyId);
  if (before && (before.status === "dead") !== (status === "dead")) {
    const actor = status === "dead" ? currentActor() : null;
    getDatabase()
      .prepare(`UPDATE encounter_enemies SET felled_by = ? WHERE id = ?`)
      .run(actor ? JSON.stringify({ kind: actor.kind, ref: actor.ref, with: currentMeans() }) : "", enemyId);
  }
  if (before) {
    let conditions = before.conditions;
    let meta: ConditionMetaMap = { ...before.conditionMeta };
    let changed = false;
    // A hit point regained ends a caltrops wound, by whatever path the enemy
    // healed (issue #570: only a character's heal did).
    const mended = endedByRegain(conditions, meta, before.currentHp, currentHp);
    if (mended) {
      conditions = mended.conditions;
      meta = mended.meta;
      changed = true;
    }
    // A creature knocked out comes to the moment it regains a hit point (SRD
    // 5.1: unconscious ends then; it stays prone until it stands). Every heal
    // of an enemy lands here: a golem's Absorption, a legendary resistance's
    // refund, a drain, an aura (issue #667: they left it unconscious with hit
    // points, out of the fight and never waking).
    if (currentHp > 0 && status === "alive" && isKnockedOut(before)) {
      conditions = conditions.filter((entry) => !isConditionNamed(entry, "unconscious"));
      delete meta.unconscious;
      changed = true;
    }
    if (changed) {
      patchEnemyConditions(enemyId, conditions, meta);
    }
  }
  return getEnemy(enemyId);
}

// A character fighting against the party is struck, cursed and made to
// save through a foe view whose id is the sheet's (src/lib/dm/sheet-foe.ts),
// so a condition or a concentration those paths write by that id is the
// sheet's: it lands there, and the table hears of it as any sheet change.
// Whether `id` is no enemy row but a character's sheet.
function sheetBehind(id: string): boolean {
  return !getDatabase().prepare(`SELECT 1 FROM encounter_enemies WHERE id = ?`).get(id) && getSheetById(id) !== null;
}

function patchSheetAsFoe(id: string, patch: Parameters<typeof patchSheet>[1]) {
  const updated = patchSheet(id, patch);
  if (updated) {
    publishPersisted(updated.campaignId, "sheet_updated", { sheet: updated });
  }
}

export function patchEnemyConditions(
  enemyId: string,
  written: string[],
  writtenMeta?: ConditionMetaMap,
): EncounterEnemy | null {
  keepRow("encounter_enemies", enemyId);
  // A hold that lasts only while the creature can see or hear its source
  // ends as it is blinded and deafened both (ar-ws-senses-logic.ts).
  const unsensed = endUnsensed(written, writtenMeta ?? (sheetBehind(enemyId) ? undefined : getEnemy(enemyId)?.conditionMeta));
  const conditions = unsensed?.conditions ?? written;
  const conditionMeta = unsensed?.meta ?? writtenMeta;
  if (sheetBehind(enemyId)) {
    patchSheetAsFoe(enemyId, { conditions, ...(conditionMeta !== undefined ? { conditionMeta } : {}) });
    return null;
  }
  const before = getEnemy(enemyId);
  // A creature that falls unconscious falls prone, whichever route laid it
  // (mt-srd-unconscious.ts).
  const fallen = proneAsItFalls(before?.conditions ?? [], conditions) ?? conditions;
  // The cap drops the oldest free mark, never the condition just laid
  // (condition-cap-logic.ts).
  const { conditions: kept, meta: keptMeta } = withDormant("encounter_enemies", enemyId, {
    conditions: keptConditions(fallen, conditionMeta ?? before?.conditionMeta),
    meta: conditionMeta ?? {},
  });
  if (conditionMeta !== undefined) {
    getDatabase()
      .prepare(
        `UPDATE encounter_enemies SET conditions_json = ?, condition_meta_json = ?, updated_at = ? WHERE id = ?`,
      )
      .run(JSON.stringify(kept), JSON.stringify(keptMeta), nowIso(), enemyId);
  } else {
    getDatabase()
      .prepare(`UPDATE encounter_enemies SET conditions_json = ?, updated_at = ? WHERE id = ?`)
      .run(JSON.stringify(kept), nowIso(), enemyId);
  }
  // A Polymorph ends with its condition whichever way that goes (the
  // caster's concentration, its hour, Dispel Magic): the own block returns.
  const after = getEnemy(enemyId);
  // A Dominate starting or ending moves the creature's side (side-watch.ts).
  noteDominationShift(after?.campaignId ?? before?.campaignId ?? "", before, after);
  // A flyer knocked prone or held to a speed of 0 falls (flight-watch.ts).
  noteGrounding(after?.campaignId ?? before?.campaignId ?? "", before, after);
  // A creature that hid leaves the players' board; one found or striking
  // from hiding is on it again (hide-watch.ts).
  noteHiding(enemyId, before?.conditions, after?.conditions);
  // Taken out of action by whatever wrote it: its concentration and grapples
  // end (incapacity-watch.ts).
  noteCreatureIncapacity(enemyId, before, after);
  // And one that falls unconscious lets go of what it took up (fallen-gear.ts).
  if (after?.status === "alive") {
    noteFallUnconscious({ kind: "creature", id: enemyId }, before, after);
  }
  const own = after?.stats.polymorphedFrom;
  if (!own || after.conditions.some((name) => name.toLowerCase() === "polymorphed")) {
    return after;
  }
  restoreOwnForm(enemyId, own);
  return getEnemy(enemyId);
}

// A fresh initiative count, for a DM's reset of the order.
// Who a foe is, laid back from a saved fight set-up (src/lib/workshop/
// fight-setup.ts): a field left undefined stays as the row has it.
export function setEnemyLook(enemyId: string, look: { gender?: Gender; race?: string }) {
  keepRow("encounter_enemies", enemyId);
  getDatabase()
    .prepare(`UPDATE encounter_enemies SET gender = COALESCE(?, gender), race = COALESCE(?, race), updated_at = ? WHERE id = ?`)
    .run(look.gender ?? null, look.race ?? null, nowIso(), enemyId);
}

// Whether a creature's nerve has broken in this fight (src/lib/dm/morale.ts).
// The one writer of the mark, apart from every other patch of the row for
// the reason setEncounterSides is apart from saveEncounter.
export function setEnemyBroken(enemyId: string, broken: boolean) {
  keepRow("encounter_enemies", enemyId);
  getDatabase()
    .prepare(`UPDATE encounter_enemies SET broken = ?, updated_at = ? WHERE id = ?`)
    .run(broken ? 1 : 0, nowIso(), enemyId);
}

// A rally has reached this creature (src/lib/dm/rally.ts): the mark that
// keeps it to one rally in a fight. Written alone, as `broken` is, and never
// taken back while the fight lasts.
export function markEnemyRallied(enemyId: string) {
  keepRow("encounter_enemies", enemyId);
  getDatabase()
    .prepare(`UPDATE encounter_enemies SET rallied = 1, updated_at = ? WHERE id = ?`)
    .run(nowIso(), enemyId);
}

// The one enemy its prepared fight names the leader (template-apply.ts):
// the mark on it, and off every other row of the fight, so a side has one.
export function nameEnemyLeader(encounterId: string, enemyId: string) {
  keepRow("encounter_enemies", enemyId);
  getDatabase()
    .prepare(`UPDATE encounter_enemies SET leads = CASE WHEN id = ? THEN 1 ELSE 0 END, updated_at = ? WHERE encounter_id = ? AND (id = ? OR leads = 1)`)
    .run(enemyId, nowIso(), encounterId, enemyId);
}

// The job a creature's prepared fight gives it (template-apply.ts).
export function setEnemyJob(enemyId: string, job: CompanyJob) {
  keepRow("encounter_enemies", enemyId);
  getDatabase()
    .prepare(`UPDATE encounter_enemies SET company_job = ?, updated_at = ? WHERE id = ?`)
    .run(job, nowIso(), enemyId);
}

// Whether the table has seen what a disguised creature really is
// (reveal_enemy, src/lib/dm/reveal-tools.ts); false puts the mask back.
export function setEnemyRevealed(enemyId: string, revealed: boolean) {
  keepRow("encounter_enemies", enemyId);
  getDatabase()
    .prepare(`UPDATE encounter_enemies SET revealed = ?, updated_at = ? WHERE id = ?`)
    .run(revealed ? 1 : 0, nowIso(), enemyId);
}

// Puts this enemy on a mount, another row of its fight, or takes it off
// (null): issue 1055, src/lib/dm/enemy-riders.ts. `controlled`: the rider
// steers it (ruling 2), marked on the mount's row; whatever this rider
// steered before is steered by nobody.
export function setEnemyMount(riderId: string, mountId: string | null, controlled = false) {
  const db = getDatabase();
  keepRow("encounter_enemies", riderId);
  db.prepare(`UPDATE encounter_enemies SET rides_enemy_id = ?, updated_at = ? WHERE id = ?`).run(mountId ?? "", nowIso(), riderId);
  for (const led of db.prepare(`SELECT id FROM encounter_enemies WHERE led_by_enemy_id = ?`).all(riderId) as Array<{ id: string }>) {
    keepRow("encounter_enemies", led.id);
    db.prepare(`UPDATE encounter_enemies SET led_by_enemy_id = '', updated_at = ? WHERE id = ?`).run(nowIso(), led.id);
  }
  if (mountId && controlled) {
    keepRow("encounter_enemies", mountId);
    db.prepare(`UPDATE encounter_enemies SET led_by_enemy_id = ?, updated_at = ? WHERE id = ?`).run(riderId, nowIso(), mountId);
  }
}

// A controlled mount whose rider is off it is owed a place in the order,
// or has been given it.
const SLOT_OWED = "+";
export function setEnemySlotOwed(enemyId: string, owed: boolean) {
  keepRow("encounter_enemies", enemyId);
  getDatabase()
    .prepare(`UPDATE encounter_enemies SET led_by_enemy_id = ?, updated_at = ? WHERE id = ?`)
    .run(owed ? SLOT_OWED : "", nowIso(), enemyId);
}

export function setEnemyInitiative(enemyId: string, initiative: number) {
  keepRow("encounter_enemies", enemyId);
  getDatabase()
    .prepare(`UPDATE encounter_enemies SET initiative = ?, updated_at = ? WHERE id = ?`)
    .run(initiative, nowIso(), enemyId);
}

export function setEnemyConcentration(
  enemyId: string,
  spell: string | null,
  // The spell's duration in rounds, counted down as the enemy's turns start
  // (src/lib/dm/concentration-clock.ts); null for none or no clock.
  rounds: number | null = null,
): EncounterEnemy | null {
  keepRow("encounter_enemies", enemyId);
  getDatabase()
    .prepare(`UPDATE encounter_enemies SET concentration = ?, concentration_rounds = ?, updated_at = ? WHERE id = ?`)
    .run(spell, spell ? rounds : null, nowIso(), enemyId);
  return getEnemy(enemyId);
}

// The rounds an enemy's concentration has left, without touching the spell.
export function setEnemyConcentrationRounds(enemyId: string, rounds: number | null) {
  keepRow("encounter_enemies", enemyId);
  getDatabase()
    .prepare(`UPDATE encounter_enemies SET concentration_rounds = ?, updated_at = ? WHERE id = ?`)
    .run(rounds, nowIso(), enemyId);
}
