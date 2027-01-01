import { moveRelationshipsToSubject } from "@/lib/db/relationships";
import { publishEphemeral } from "@/lib/events";
import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { byName } from "@/lib/language/text-logic";
import { introducedInStory, titledInStory } from "@/lib/db/npc-story-names";
import { matchEntity, mergeAliases, normalizeName, sameUnderTitle, withoutDeadNote, type EntityMatch } from "@/lib/dm/entity-logic";
import { normalizeSubject } from "@/lib/dm/fact-logic";
import { namesHeard } from "@/lib/dm/cast-logic";
import { normalizeNpcVoice, type NpcDraft, type NpcVoice } from "@/lib/npcs/forge";
import { isUploadedImagePath } from "@/lib/uploads";
import { storedGender, type Gender } from "@/lib/gender";
import { storedRace } from "@/lib/npc-race";
import { attractionJson, keptAttraction, normalizeAttraction, type Attraction } from "@/lib/attraction";
import { DEFAULT_NPC_STATE, parseNpcState, serializeNpcState, type NpcState } from "@/lib/dm/npc-state-logic";
import { knownBeforeColumn, parseKnownBefore, type KnownBefore } from "@/lib/dm/known-before-logic";
import {
  parseBonds,
  parseGoals,
  parsePersonality,
  parsePressure,
  parseRelations,
  type NpcAgency,
} from "@/lib/dm/npc-logic";

// Persistent NPCs and their disposition toward the party. Before this, an
// NPC's attitude lived only in the model's narration and reset every turn;
// now a grudge or a friendship survives sessions and drives the DC of the
// next social check (src/lib/dm/social.ts). The agency columns add inner
// life on top: personality axes, goals advanced by background dice, bonds
// per character, NPC-to-NPC relations, and a pressure meter
// (src/lib/dm/npc-logic.ts).

export type Attitude = "hostile" | "indifferent" | "friendly";

declare global {
  var __odmCastTouched: ((campaignId: string) => void) | undefined;
}

// Told when a write may have changed the cast the seats are sent: a name or
// alias, a face, a voice, who is on the roster, who the table has met or
// heard named. src/lib/dm/cast.ts sends the cast again when what a seat sees
// did change, so a person met through a rule (a reaction roll, a social
// check, a first relationship beat) reaches every open seat's @ menu without
// a reload (issue 733). Registered, not imported, because cast.ts imports
// this module.
export function onCastTouched(listener: (campaignId: string) => void): void {
  globalThis.__odmCastTouched = listener;
}

export function touchCast(campaignId: string): void {
  const listener = globalThis.__odmCastTouched;
  if (listener) {
    listener(campaignId);
    return;
  }
  // cast.ts registers as it loads; a route that has not loaded it yet does now.
  void import("@/lib/dm/cast")
    .then(() => globalThis.__odmCastTouched?.(campaignId))
    .catch(() => undefined);
}

export type Npc = {
  id: string;
  campaignId: string;
  name: string;
  attitude: Attitude;
  trait: string;
  location: string;
  lastShiftTurn: string;
  // Other spellings this NPC has answered to; see src/lib/dm/entity-logic.ts.
  aliases: string[];
  agency: NpcAgency;
  arcCastId: string;
  // A face, as a /uploads/ path, or "". Shown, never read by any rule.
  portraitUrl: string;
  // The name their stand-in face is picked from once they were renamed, ""
  // while it is still their name (npcFaceSeed in src/lib/placeholders.ts).
  faceSeed: string;
  // Their own read-aloud voice, or null for the narrator's.
  voice: NpcVoice | null;
  // The faction they belong to (src/lib/db/factions.ts); "" for none.
  factionId: string;
  // What they do ("merchant", "cyberpunk-fixer", or whatever the DM typed).
  // Picks the placeholder face when portraitUrl is empty; no rule reads it.
  role: string;
  // The stat block they fight with (a monster reference), or "".
  statBlock: string;
  // src/lib/gender.ts; "" for unspecified.
  gender: Gender;
  // An SRD race id (src/lib/npc-race.ts); "" for unrecorded. Picks the
  // placeholder face with role and gender; no rule reads it.
  race: string;
  // Who they are drawn to (src/lib/attraction.ts); blank = undecided.
  attraction: Attraction;
  // The lasting AI companion this row stands behind (#503 Phase 0.1), by
  // sheet id; "" for an ordinary NPC. Kept after a dismissal.
  companionSheetId: string;
  // Kept out of the Active NPCs prompt block; restored on a name mention.
  archived: boolean;
  // When the party first dealt with them through a rule: a reaction roll, a
  // social check, a moment that moved their approval, an attitude the story
  // shifted, or travelling with them as a companion. "" until then. A
  // set_npc alone leaves it "", since the DM registers people the party has
  // only heard of as well as people in the room. A reaction roll is for a
  // stranger (src/lib/dm/social-tools.ts), so it reads this.
  metAt: string;
  // When the story first said their name to the table: in narration, a
  // system line, or as the speaker a quoted line was shown under. "" until
  // then. Met or heard, the table knows them, and only then is their name
  // sent to every seat (src/lib/dm/cast-logic.ts, issue 650).
  heardAt: string;
  // The party already knows them when the story begins, and how (issue 731,
  // src/lib/dm/known-before-logic.ts): an author's mark, opened into every
  // hero's bond as the table begins. Null for everyone else.
  knownBefore: KnownBefore | null;
  // Free or a prisoner, bound or not, standing or down, with the party or
  // not (npc_state, src/lib/dm/npc-state-logic.ts).
  state: NpcState;
  createdAt: string;
  updatedAt: string;
};

type NpcRow = {
  id: string;
  campaign_id: string;
  name: string;
  attitude: Attitude;
  trait: string;
  location: string;
  last_shift_turn: string;
  aliases_json: string;
  personality_json: string;
  goals_json: string;
  relations_json: string;
  bonds_json: string;
  pressure_json: string;
  arc_cast_id: string;
  portrait_url: string | null;
  face_seed?: string | null;
  role: string | null;
  gender: string | null;
  race?: string | null;
  voice_json: string | null;
  faction_id: string | null;
  stat_block?: string | null;
  attraction_json?: string | null;
  companion_sheet_id?: string | null;
  archived: number;
  met_at?: string | null;
  heard_at?: string | null;
  known_before_json?: string | null;
  state_json?: string | null;
  created_at: string;
  updated_at: string;
};

function mapNpc(row: NpcRow): Npc {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    name: row.name,
    attitude: row.attitude,
    trait: row.trait,
    location: row.location,
    role: row.role ?? "",
    gender: storedGender(row.gender),
    race: storedRace(row.race),
    attraction: normalizeAttraction(row.attraction_json ?? ""),
    companionSheetId: row.companion_sheet_id ?? "",
    lastShiftTurn: row.last_shift_turn,
    aliases: parseJson<string[]>(row.aliases_json, []),
    agency: {
      personality: parsePersonality(row.personality_json),
      goals: parseGoals(row.goals_json),
      relations: parseRelations(row.relations_json),
      bonds: parseBonds(row.bonds_json),
      pressure: parsePressure(row.pressure_json),
    },
    arcCastId: row.arc_cast_id,
    // Refused rather than trusted, the same belt and braces a map backdrop
    // gets: a path that is not one this app wrote reads back as no face.
    portraitUrl: isUploadedImagePath(row.portrait_url) ? row.portrait_url : "",
    faceSeed: row.face_seed ?? "",
    voice: normalizeNpcVoice(parseJson<unknown>(row.voice_json ?? "null", null)),
    factionId: row.faction_id ?? "",
    statBlock: row.stat_block ?? "",
    archived: row.archived === 1,
    metAt: row.met_at ?? "",
    heardAt: row.heard_at ?? "",
    knownBefore: parseKnownBefore(row.known_before_json ?? ""),
    state: parseNpcState(row.state_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listNpcs(campaignId: string): Npc[] {
  return (
    getDatabase()
      .prepare(`SELECT * FROM npcs WHERE campaign_id = ?`)
      .all(campaignId) as NpcRow[]
  )
    .map(mapNpc)
    .sort(byName);
}

// The people of the world apart from the party: every NPC but a row that
// stands behind a lasting companion still in the party
// (src/lib/db/companion-npcs.ts). While the companion travels with them, the
// sheet is who speaks, shows a face and has a voice; the row only holds who
// they are inside (their personality axes, who they are drawn to). Once the
// companion leaves, the row is an ordinary person of the world again.
export function listCastNpcs(campaignId: string): Npc[] {
  const live = liveSheetIds(campaignId);
  return listNpcs(campaignId).filter((npc) => !npc.companionSheetId || !live.has(npc.companionSheetId));
}

export function standsBehindLiveCompanion(npc: Npc): boolean {
  return Boolean(npc.companionSheetId) && liveSheetIds(npc.campaignId).has(npc.companionSheetId);
}

function liveSheetIds(campaignId: string): Set<string> {
  return new Set(
    (getDatabase().prepare(`SELECT id FROM character_sheets WHERE campaign_id = ?`).all(campaignId) as Array<{ id: string }>).map(
      (row) => row.id,
    ),
  );
}

// Looks an NPC up by any name they have answered to, by entity resolution
// across every known name and alias, which is what keeps "marla" and
// "MARLA", or "Église" and "église", pointing at one row with one attitude
// and one approval meter instead of forking into two. Compared in
// JavaScript: SQLite folds case only for ASCII letters.
//
// Containment and fuzzy matches are deliberately NOT accepted here.
// "Aldric" and "Alaric" may be two different people, and so may "Bruno the
// smith" and "the smith"; silently answering a social check against the
// wrong NPC is worse than not finding one, so those surface as lead-facing
// suggestions instead (see suggestNpcMerges).
//
// A name that is a known one but for its accents or apostrophes IS that one
// (entity-logic.ts "folded"): "Emile" for the tracked "Émile" is a keyboard,
// not a second person, and no table has both. It resolves here as a match,
// so every tool acts on the one NPC and answers with the name as recorded.
//
// So is a tracked name with a title or a role beside it, when the record's
// own words say that is what the person is (entity-logic.ts sameUnderTitle):
// "Ferryman Corl" for the tracked Corl, "a weathered old ferryman".
// `described` is what the caller knows of the person it names (a trait it is
// about to record, a planned role), read when theirs is the shorter name.
//
// Last, by the story's own words (npc-story-names.ts): a title the story uses
// as a common word, or a name the person gave as theirs.
export function getNpcByName(campaignId: string, name: string, described = ""): Npc | null {
  const roster = listNpcs(campaignId);
  return npcNamedIn(roster, name, described) ?? titledInStory(campaignId, roster, name, described) ?? introducedInStory(campaignId, roster, name);
}

function sameNpc(match: EntityMatch): boolean {
  return !match.needsConfirmation || match.tier === "folded";
}

// getNpcByName over a roster already read, for a reader that names many at
// once (every figure on a board, src/lib/db/npc-faces.ts).
export function npcNamedIn(npcs: Npc[], name: string, described = ""): Npc | null {
  const found = matchRosterIn(npcs, name.trim());
  if (found && sameNpc(found.match)) {
    return found.npc;
  }
  // "Maerin (deceased)" names Maerin (entity-logic.ts withoutDeadNote).
  const told = withoutDeadNote(name);
  if (told.dead) {
    return npcNamedIn(npcs, told.name, described);
  }
  // One person only: a name two tracked people could both be is nobody's.
  const titled = npcs.filter((npc) => [npc.name, ...npc.aliases].some((known) => sameUnderTitle({ name: name.trim(), described }, { name: known, described: describedAs(npc) })));
  return titled.length === 1 ? titled[0] : null;
}

// What the record says a person is, in its own words: what a title beside
// their name is read against.
export function describedAs(npc: Pick<Npc, "trait" | "role">): string {
  return `${npc.trait} ${npc.role}`;
}

// Whether two tracked rows are one person by the record's own words: one
// name is the other with a title beside it (sameUnderTitle). For a table
// that already holds such a pair, which nothing merges unasked.
export function sameTitledNpc(a: Npc, b: Npc): boolean {
  return [a.name, ...a.aliases].some((mine) =>
    [b.name, ...b.aliases].some((theirs) => sameUnderTitle({ name: mine, described: describedAs(a) }, { name: theirs, described: describedAs(b) })),
  );
}

// Another name a tracked person answers to, kept with their row: the plan's
// name for them, once the server has found they are the same person.
export function rememberNpcAlias(npcId: string, alias: string): void {
  const row = getDatabase().prepare(`SELECT campaign_id, name, aliases_json FROM npcs WHERE id = ?`).get(npcId) as { campaign_id: string; name: string; aliases_json: string } | undefined;
  if (!row || normalizeName(alias) === normalizeName(row.name)) {
    return;
  }
  const aliases = parseJson<string[]>(row.aliases_json, []);
  const next = mergeAliases(aliases, alias);
  if (next !== aliases) {
    getDatabase().prepare(`UPDATE npcs SET aliases_json = ?, updated_at = ? WHERE id = ?`).run(JSON.stringify(next), nowIso(), npcId);
    touchCast(row.campaign_id);
  }
}

function matchRosterIn(npcs: Npc[], name: string): { npc: Npc; match: EntityMatch } | null {
  // Aliases are matched alongside canonical names, then mapped back. Every
  // canonical name is listed first, so it wins a tie with another NPC's
  // alias.
  const ownerByName = new Map<string, Npc>(npcs.map((npc) => [npc.name, npc]));
  for (const npc of npcs) {
    // A row recorded before the note was taken off at the door answers to
    // its name without it as well.
    const bare = withoutDeadNote(npc.name);
    for (const alias of [...npc.aliases, ...(bare.dead ? [bare.name] : [])]) {
      if (!ownerByName.has(alias)) {
        ownerByName.set(alias, npc);
      }
    }
  }
  const match = matchEntity(name, [...ownerByName.keys()]);
  const npc = match ? ownerByName.get(match.name) : undefined;
  return match && npc ? { npc, match } : null;
}

// The known NPC a name nearly matches (one name inside the other, or a typo
// away), which getNpcByName never resolves on its own. A tool that misses
// names it to the model, who knows whether the two are one person, so the
// known name is used instead of a duplicate being registered.
export function nearestNpcName(campaignId: string, name: string): string | null {
  const found = matchRosterIn(listNpcs(campaignId), name.trim());
  return found && !sameNpc(found.match) ? found.npc.name : null;
}

// Near-misses across the roster (one name inside another, or a typo away),
// for the party lead to confirm or dismiss. Never applied automatically.
export function suggestNpcMerges(
  campaignId: string,
): Array<{ name: string; matches: string }> {
  const roster = listNpcs(campaignId);
  const suggestions: Array<{ name: string; matches: string }> = [];
  for (let index = 0; index < roster.length; index += 1) {
    const others = roster.slice(index + 1).map((npc) => npc.name);
    const match = matchEntity(roster[index].name, others);
    if (match?.needsConfirmation) {
      suggestions.push({ name: roster[index].name, matches: match.name });
    }
  }
  return suggestions;
}

// Registers an NPC or updates the mutable descriptive fields of an existing
// one by name. Attitude is only overwritten when explicitly provided, so
// re-registering a known NPC never silently resets a grudge. Who they are
// drawn to is written once: the first answer the story gives is who they
// are, so an NPC is never straight toward one character and not another.
export function upsertNpc(input: {
  campaignId: string;
  name: string;
  attitude?: Attitude;
  trait?: string;
  location?: string;
  gender?: Gender;
  race?: string;
  attraction?: Attraction | null;
}): Npc {
  const db = getDatabase();
  const now = nowIso();
  // A note after the name that says they are dead is their condition as
  // well (entity-logic.ts withoutDeadNote). The name is kept as the story
  // wrote it, which is how the table knows; the record now says it too, so
  // the roster reads "dead" and nobody fields them in a fight.
  const told = withoutDeadNote(input.name);
  const existing = getNpcByName(input.campaignId, input.name, input.trait ?? "");
  if (existing) {
    // Registering a known NPC under a new spelling records that spelling
    // rather than creating a second row. The canonical name never changes,
    // so nothing already written about them has to be rewritten.
    const aliases =
      normalizeName(told.name) === normalizeName(withoutDeadNote(existing.name).name)
        ? existing.aliases
        : mergeAliases(existing.aliases, input.name);
    const attraction = keptAttraction(existing.attraction, input.attraction);
    db.prepare(
      `UPDATE npcs
       SET attitude = ?, trait = ?, location = ?, gender = ?, race = ?, attraction_json = ?, aliases_json = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      input.attitude ?? existing.attitude,
      input.trait ?? existing.trait,
      input.location ?? existing.location,
      input.gender ?? existing.gender,
      input.race || existing.race,
      attractionJson(attraction),
      JSON.stringify(aliases),
      now,
      existing.id,
    );
    if (told.dead && existing.state.condition !== "dead") {
      setNpcState(existing.id, { ...existing.state, condition: "dead" });
    }
    // Somebody who has given their name at the table goes by it from here:
    // the run kept "The Rod-Bearer" beside the "Cael Ordry" he had just said
    // he was (arc run 2026-12-28, #79).
    if (introducedInStory(input.campaignId, [existing], input.name)) {
      renameNpc(existing.id, input.name.trim(), mergeAliases(existing.aliases.filter((alias) => normalizeName(alias) !== normalizeName(input.name)), existing.name));
    }
    touchCast(input.campaignId);
    return mapNpc(db.prepare(`SELECT * FROM npcs WHERE id = ?`).get(existing.id) as NpcRow);
  }
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO npcs (id, campaign_id, name, attitude, trait, location, gender, race, attraction_json, last_shift_turn, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)`,
  ).run(
    id,
    input.campaignId,
    input.name.trim(),
    input.attitude ?? "indifferent",
    input.trait ?? "",
    input.location ?? "",
    input.gender ?? "",
    input.race ?? "",
    attractionJson(input.attraction),
    now,
    now,
  );
  if (told.dead) {
    setNpcState(id, { ...DEFAULT_NPC_STATE, condition: "dead" });
  }
  touchCast(input.campaignId);
  return mapNpc(
    db.prepare(`SELECT * FROM npcs WHERE id = ?`).get(id) as NpcRow,
  );
}

// ---- the NPC forge (src/lib/npcs/forge.ts) ----
//
// upsertNpc above is the AI DM's door: it registers a name mentioned in
// narration and deliberately touches only the descriptive fields, so
// re-registering a known NPC never resets a grudge. These two are the
// person's door, and they write the whole record including the agency the
// tools could only ever reach one piece at a time.

export function createNpcFromDraft(campaignId: string, draft: NpcDraft): Npc {
  const db = getDatabase();
  const now = nowIso();
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO npcs
       (id, campaign_id, name, attitude, trait, location, role, gender, race, attraction_json, last_shift_turn,
        aliases_json, personality_json, goals_json, relations_json,
        bonds_json, pressure_json, arc_cast_id, portrait_url, voice_json, faction_id, stat_block, archived, known_before_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, '[]', '', '', '', ?, ?, ?, 0, ?, ?, ?)`,
  ).run(
    id,
    campaignId,
    draft.name,
    draft.attitude,
    draft.trait,
    draft.location,
    draft.role,
    draft.gender,
    draft.race ?? "",
    attractionJson(draft.attraction),
    JSON.stringify(draft.aliases),
    draft.personality ? JSON.stringify(draft.personality) : "",
    JSON.stringify(draft.goals),
    JSON.stringify(draft.relations),
    draft.voice ? JSON.stringify(draft.voice) : null,
    draft.factionId,
    draft.statBlock ?? "",
    knownBeforeColumn(draft.knownBefore),
    now,
    now,
  );
  touchCast(campaignId);
  return mapNpc(db.prepare(`SELECT * FROM npcs WHERE id = ?`).get(id) as NpcRow);
}

// A person with no portrait draws a stand-in face picked from their name
// (npcFaceSeed). Renamed, they keep the face the table knows: the first
// rename pins it to the name it was picked from. Its one value is the new
// name; SQLite reads every right-hand side from the row as it was.
const PIN_FACE_SEED = `face_seed = CASE WHEN face_seed = '' AND name != ? THEN name ELSE face_seed END`;

// The whole record at once. The pressure meter and the arc cast link are
// deliberately absent: pressure is a counter the chapter engine owns, and
// the cast link is name-matched, so a form that wrote either would be
// overwriting something the engine is in the middle of maintaining.
export function updateNpcFromDraft(campaignId: string, npcId: string, draft: NpcDraft): Npc | null {
  const db = getDatabase();
  const row = db
    .prepare(`SELECT * FROM npcs WHERE id = ? AND campaign_id = ?`)
    .get(npcId, campaignId) as NpcRow | undefined;
  if (!row) {
    return null;
  }
  // Renamed here, the old name stays one they answer to (a fight's roster, a
  // wave or a roll-table row is matched by name or alias in encounter-spawn.ts
  // and found nobody), a full list making room by its oldest alias.
  const known = draft.aliases.some((alias) => normalizeName(alias) === normalizeName(row.name));
  const aliases = normalizeName(row.name) && normalizeName(row.name) !== normalizeName(draft.name) && !known ? mergeAliases(draft.aliases.slice(-11), row.name) : draft.aliases;
  db.prepare(
    `UPDATE npcs
     SET ${PIN_FACE_SEED}, name = ?, attitude = ?, trait = ?, location = ?, role = ?, gender = ?, race = ?, attraction_json = ?, aliases_json = ?,
         personality_json = ?, goals_json = ?, relations_json = ?, voice_json = ?, faction_id = ?, stat_block = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    draft.name,
    draft.name,
    draft.attitude,
    draft.trait,
    draft.location,
    draft.role,
    draft.gender,
    // No race in the draft (an older app's form) keeps the stored one.
    draft.race ?? row.race ?? "",
    attractionJson(draft.attraction),
    JSON.stringify(aliases),
    draft.personality ? JSON.stringify(draft.personality) : "",
    JSON.stringify(draft.goals),
    JSON.stringify(draft.relations),
    draft.voice ? JSON.stringify(draft.voice) : null,
    draft.factionId,
    draft.statBlock ?? "",
    nowIso(),
    npcId,
  );
  // Who the party knew before the story, when the form said: a form from an
  // app built before the field says nothing, and keeps it.
  if (draft.knownBefore !== undefined) {
    db.prepare(`UPDATE npcs SET known_before_json = ? WHERE id = ?`).run(knownBeforeColumn(draft.knownBefore), npcId);
  }
  // Renamed in the NPC editor: their bonds follow, as renameNpc's do.
  followBonds(mapNpc(row), draft.name);
  touchCast(campaignId);
  return mapNpc(db.prepare(`SELECT * FROM npcs WHERE id = ?`).get(npcId) as NpcRow);
}

// Their read-aloud voice alone, for the table's voices panel (issue 97):
// the rest of the record is left exactly as it stands.
export function setNpcVoice(campaignId: string, npcId: string, voice: NpcVoice | null): boolean {
  const changed =
    getDatabase()
      .prepare(`UPDATE npcs SET voice_json = ?, updated_at = ? WHERE id = ? AND campaign_id = ?`)
      .run(voice ? JSON.stringify(voice) : null, nowIso(), npcId, campaignId).changes > 0;
  if (changed) {
    touchCast(campaignId);
  }
  return changed;
}

// "" takes the face away. Nothing validates the path here: the routes accept
// only what /api/upload wrote, and the renderer only ever puts it in a src.
export function setNpcPortrait(npcId: string, url: string): Npc | null {
  const db = getDatabase();
  db.prepare(`UPDATE npcs SET portrait_url = ?, updated_at = ? WHERE id = ?`).run(
    url,
    nowIso(),
    npcId,
  );
  return touchedRow(npcId);
}

// The faction they belong to, or where they live, as one World link says
// (src/lib/db/world-forge.ts applyPlayLink): one column, nothing else.
export function setNpcPlace(npcId: string, patch: { factionId: string } | { location: string }): Npc | null {
  const db = getDatabase();
  if ("factionId" in patch) {
    db.prepare(`UPDATE npcs SET faction_id = ?, updated_at = ? WHERE id = ?`).run(patch.factionId, nowIso(), npcId);
  } else {
    db.prepare(`UPDATE npcs SET location = ?, updated_at = ? WHERE id = ?`).run(patch.location, nowIso(), npcId);
  }
  return getNpcById(npcId);
}

// The creature they fight as, by its name in the bestiary: what the story
// says of one who is no person (set_npc's race, src/lib/dm/social-tools.ts).
export function setNpcStatBlock(npcId: string, statBlock: string): Npc | null {
  getDatabase().prepare(`UPDATE npcs SET stat_block = ?, updated_at = ? WHERE id = ?`).run(statBlock, nowIso(), npcId);
  return touchedRow(npcId);
}

// The NPC's body (npc_state, src/lib/dm/npc-state-logic.ts), already checked.
export function setNpcState(npcId: string, state: NpcState): Npc | null {
  getDatabase().prepare(`UPDATE npcs SET state_json = ?, updated_at = ? WHERE id = ?`).run(serializeNpcState(state), nowIso(), npcId);
  return getNpcById(npcId);
}

// Records an attitude change and the turn it happened on (the one-shift-per-
// exchange guard reads last_shift_turn). Every caller moves an attitude the
// party earned (a check, a moment, a companion turning or leaving), so it
// also marks them met.
export function setNpcAttitude(id: string, attitude: Attitude, turnId: string): Npc | null {
  const db = getDatabase();
  const now = nowIso();
  db.prepare(
    `UPDATE npcs SET attitude = ?, last_shift_turn = ?, met_at = CASE WHEN met_at = '' THEN ? ELSE met_at END, updated_at = ? WHERE id = ?`,
  ).run(attitude, turnId, now, now, id);
  return touchedRow(id);
}

// The party has now dealt with them (see Npc.metAt). The first meeting is
// kept: a later one does not move it.
export function markNpcMet(id: string): Npc | null {
  const db = getDatabase();
  db.prepare(`UPDATE npcs SET met_at = ? WHERE id = ? AND met_at = ''`).run(nowIso(), id);
  return touchedRow(id);
}

// The table now knows their name because whoever runs the story said so
// (the Codex's Show to players, for a person introduced at a table that
// plays outside the app). The first hearing is kept.
export function markNpcHeard(id: string): Npc | null {
  getDatabase().prepare(`UPDATE npcs SET heard_at = ? WHERE id = ? AND heard_at = ''`).run(nowIso(), id);
  return touchedRow(id);
}

// The row as it stands after a write, with the cast told of it.
function touchedRow(id: string): Npc | null {
  const row = getDatabase().prepare(`SELECT * FROM npcs WHERE id = ?`).get(id) as NpcRow | undefined;
  if (!row) {
    return null;
  }
  touchCast(row.campaign_id);
  return mapNpc(row);
}

// The story has now said these people's names to the table (see
// Npc.heardAt): the cast not yet met or heard whose name stands in the
// passage (a key from heardKey, src/lib/dm/cast-logic.ts). Returns the ids
// newly marked; the first hearing is kept.
export function markNpcsHeard(campaignId: string, key: string): string[] {
  const db = getDatabase();
  const strangers = db
    .prepare(`SELECT id, name FROM npcs WHERE campaign_id = ? AND met_at = '' AND heard_at = ''`)
    .all(campaignId) as Array<{ id: string; name: string }>;
  const heard = namesHeard(strangers, [key]);
  if (!heard.length) {
    return [];
  }
  const mark = db.prepare(`UPDATE npcs SET heard_at = ? WHERE id = ? AND heard_at = ''`);
  const now = nowIso();
  for (const npc of heard) {
    mark.run(now, npc.id);
  }
  touchCast(campaignId);
  return heard.map((npc) => npc.id);
}

export function deleteNpc(id: string): boolean {
  const db = getDatabase();
  const row = db.prepare(`SELECT campaign_id FROM npcs WHERE id = ?`).get(id) as { campaign_id: string } | undefined;
  const deleted = db.prepare(`DELETE FROM npcs WHERE id = ?`).run(id).changes > 0;
  if (deleted && row) {
    touchCast(row.campaign_id);
  }
  return deleted;
}

// Writes any subset of the agency state; untouched pieces keep their column.
export function patchNpcAgency(
  id: string,
  patch: Partial<NpcAgency> & { arcCastId?: string },
): Npc | null {
  const db = getDatabase();
  const row = db.prepare(`SELECT * FROM npcs WHERE id = ?`).get(id) as NpcRow | undefined;
  if (!row) {
    return null;
  }
  db.prepare(
    `UPDATE npcs
     SET personality_json = ?, goals_json = ?, relations_json = ?,
         bonds_json = ?, pressure_json = ?, arc_cast_id = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    patch.personality !== undefined
      ? patch.personality
        ? JSON.stringify(patch.personality)
        : ""
      : row.personality_json,
    patch.goals !== undefined ? JSON.stringify(patch.goals) : row.goals_json,
    patch.relations !== undefined ? JSON.stringify(patch.relations) : row.relations_json,
    patch.bonds !== undefined ? JSON.stringify(patch.bonds) : row.bonds_json,
    patch.pressure !== undefined ? JSON.stringify(patch.pressure) : row.pressure_json,
    patch.arcCastId !== undefined ? patch.arcCastId : row.arc_cast_id,
    nowIso(),
    id,
  );
  const updated = db.prepare(`SELECT * FROM npcs WHERE id = ?`).get(id) as NpcRow | undefined;
  return updated ? mapNpc(updated) : null;
}

// Roster visibility. Archiving never deletes: a name mention restores the NPC
// with their attitude, agency and history intact (src/lib/dm/npc-archive-logic.ts).
export function setNpcArchived(npcId: string, archived: boolean) {
  getDatabase()
    .prepare(`UPDATE npcs SET archived = ?, updated_at = ? WHERE id = ?`)
    .run(archived ? 1 : 0, nowIso(), npcId);
  touchedRow(npcId);
}

export function getNpcById(npcId: string): Npc | null {
  const row = getDatabase().prepare(`SELECT * FROM npcs WHERE id = ?`).get(npcId) as
    | NpcRow
    | undefined;
  return row ? mapNpc(row) : null;
}

// Party lead: rename an NPC, keeping every spelling they already answered to.
// Nothing already written is rewritten; see entity-review-logic.ts for why.
export function renameNpc(npcId: string, name: string, aliases: string[]): Npc | null {
  const db = getDatabase();
  const npc = getNpcById(npcId);
  if (!npc) {
    return null;
  }
  // The right-hand sides read the row as it was: the face is pinned to the
  // name it was picked from before the name changes (pinFaceSeed).
  db.prepare(
    `UPDATE npcs SET ${PIN_FACE_SEED}, name = ?, aliases_json = ?, updated_at = ? WHERE id = ?`,
  ).run(name, name, JSON.stringify(aliases), nowIso(), npcId);
  // Facts are indexed BY subject, so a rename that left them behind would
  // split one NPC's record in two for retrieval. This is a structured
  // pointer, not narration, which is why it is safe to update. The subject is
  // stored as its key (fact-logic.ts normalizeSubject); compared by the name as
  // written, no rename ever carried a fact along.
  db.prepare(
    `UPDATE world_facts SET subject = ?, updated_at = ?
     WHERE campaign_id = ? AND category = 'npc' AND subject = ?`,
  ).run(normalizeSubject(name), nowIso(), npc.campaignId, normalizeSubject(npc.name));
  // Bonds are kept by name too, for the same reason (issue 580).
  followBonds(npc, name);
  return touchedRow(npcId);
}

// An NPC's bonds follow a new name (issue 580), and the Bonds panel hears of
// it. Not the row behind a companion still in the party: that companion's
// bonds are kept under its sheet's name, which a rename here leaves as it is.
function followBonds(npc: Npc, name: string, keeperId = npc.id) {
  if (standsBehindLiveCompanion(npc)) {
    return;
  }
  if (moveRelationshipsToSubject(npc.campaignId, npc.name, name, keeperId)) {
    publishEphemeral(npc.campaignId, "relationships_updated", {});
  }
}

// Party lead: fold one NPC row into another. The keeper's attitude, trait,
// agency and history all survive untouched; only the absorbed row's spellings
// carry over, and its own row is deleted.
//
// Deliberately does NOT merge attitudes or agency. There is no defensible
// rule for combining two grudges, and silently averaging them would be worse
// than the duplicate the lead is fixing. The lead keeps the row they judged
// to be the real one.
export function mergeNpcs(
  campaignId: string,
  keepId: string,
  mergeId: string,
  aliases: string[],
): Npc | null {
  const db = getDatabase();
  const keep = getNpcById(keepId);
  const merge = getNpcById(mergeId);
  if (!keep || !merge || keep.campaignId !== campaignId || merge.campaignId !== campaignId) {
    return null;
  }
  if (keep.id === merge.id) {
    return null;
  }
  const now = nowIso();
  const apply = db.transaction(() => {
    // The two rows are one person, so the party met them when it met
    // either: the earlier meeting is the one kept.
    const metAt = [keep.metAt, merge.metAt].filter(Boolean).sort()[0] ?? "";
    // So did it hear of them when it heard either name.
    const heardAt = [keep.heardAt, merge.heardAt].filter(Boolean).sort()[0] ?? "";
    db.prepare(`UPDATE npcs SET aliases_json = ?, met_at = ?, heard_at = ?, updated_at = ? WHERE id = ?`).run(
      JSON.stringify(aliases),
      metAt,
      heardAt,
      now,
      keepId,
    );
    db.prepare(
      `UPDATE world_facts SET subject = ?, updated_at = ?
       WHERE campaign_id = ? AND category = 'npc' AND subject = ?`,
    ).run(normalizeSubject(keep.name), now, campaignId, normalizeSubject(merge.name));
    // What each character felt for the absorbed row is what they felt for
    // this person (issue 580); a bond the keeper already has stands.
    followBonds(merge, keep.name, keep.id);
    db.prepare(`DELETE FROM npcs WHERE id = ?`).run(mergeId);
  });
  apply();
  return touchedRow(keepId);
}

// Pairs the lead has already looked at and rejected.
export function listDismissedMerges(campaignId: string): string[] {
  const rows = getDatabase()
    .prepare(`SELECT pair_key FROM npc_merge_dismissals WHERE campaign_id = ?`)
    .all(campaignId) as Array<{ pair_key: string }>;
  return rows.map((row) => row.pair_key);
}

export function dismissMerge(campaignId: string, pairKey: string) {
  getDatabase()
    .prepare(
      `INSERT INTO npc_merge_dismissals (campaign_id, pair_key, dismissed_at)
       VALUES (?, ?, ?)
       ON CONFLICT(campaign_id, pair_key) DO NOTHING`,
    )
    .run(campaignId, pairKey, nowIso());
}
