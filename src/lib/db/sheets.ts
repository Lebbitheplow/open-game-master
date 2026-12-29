import { normalizeHandLayout, type HandLayout } from "@/lib/battlemap/hand-layout";
import { bindSequelRelationships } from "@/lib/db/sequel";
import { withStartingCharges } from "@/lib/srd/item-charge-rules";
import { rollExpression } from "@/lib/dice";
import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { touchCampaign } from "@/lib/db/campaigns";
import { awaySheet } from "@/lib/db/departures";
import { shownFromRow, withDormant } from "@/lib/db/level-up-switch";
import { effectiveMaxHp, endedByRegain, maxHpRiders, removeConditions, tempHpClaims, withoutTempHpClaims, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import { settlePact, vanishStrays } from "@/lib/dm/mt-srd-pact";
import { endedByFallingUnconscious, endedByLosingWeapon, fellUnconscious, proneAsItFalls, rageSuspension } from "@/lib/dm/mt-srd-unconscious";
import { keptFromDrain } from "@/lib/dm/ar-ws-inured";
import { canonicalSubclassName, populateFeaturesForClasses } from "@/lib/srd/features";
import { populateResources } from "@/lib/srd/class-resources";
import { attunementAtDeath } from "@/lib/srd/death-attunement";
import { withoutFlames } from "@/lib/srd/magic-gear";
import { itemProficiencyBonus, proficiencyBonusOf } from "@/lib/srd/proficiency";
import { XP_THRESHOLDS, acBreakdownFor, deriveAc, findClass, type AcSource } from "@/lib/srd";
import { defaultHeld, keepHeldGuess, unguessed, wearGained } from "@/lib/dm/held-default";
import { guessStands } from "@/lib/dm/gear-hands";
import { lastAttackRoll } from "@/lib/db/rolls";
import { rollWeaponRow } from "@/lib/roll-parts";
import { wearingIsExplicit } from "@/lib/srd/armor";
import { endedByDonning } from "@/lib/dm/armor-donned-logic";
import { settleLevelChange, withoutDuplicateClasses } from "@/lib/srd/level-change";
import { holdsFormerSpellName, withCurrentSpellNames } from "@/lib/characters/former-spell-names";
import { normalizeSpellcasting } from "@/lib/srd/spell-lists";
import { settleAttunement, type Wearer } from "@/lib/srd/magic-items";
import { itemWeightByName, repairedWeight } from "@/lib/content";
import { homebrewLabel, homebrewRaceLabel, hydrateHomebrewGear } from "@/lib/db/homebrew";
import { subclassExtrasForTable } from "@/lib/db/subclass-extras";
import { storedGender } from "@/lib/gender";
import { attractionJson, normalizeAttraction } from "@/lib/attraction";
import { backgroundFeatureFor } from "@/lib/backgrounds";
import { registerSpeciesReader } from "@/lib/srd/race-id";
import { featsAsRun } from "@/lib/srd/feat-effects";
import { repairedTraining } from "@/lib/srd/subclass-training";
import { serverSpeciesName, serverSpeciesRules } from "@/lib/characters/species-rules";
import {
  keyedFeatChoices,
  personaSchema,
  type CharacterSheet,
  type CreateSheetInput,
  type EquipmentItem,
  type ExtraFeat,
  type FullPatchSheetInput,
} from "@/lib/schemas/sheet";
import { textKey } from "@/lib/language/text-logic";
import { noteDominationShift } from "@/lib/db/side-watch";
import { noteGrounding } from "@/lib/db/flight-watch";
import { noteFallUnconscious, noteIncapacity } from "@/lib/db/incapacity-watch";
import { repairedPets } from "@/lib/srd/familiar-forms";
import { noteSheetPets } from "@/lib/db/sanctuary";
import { rowName } from "@/lib/srd/item-row";

type FeatChoices = NonNullable<CreateSheetInput["featChoices"]>;

// Every rule that reads a species by id reads a pack or workshop species
// through this (src/lib/srd/race-id.ts); every sheet the engines touch
// comes through this module first.
registerSpeciesReader(serverSpeciesRules);

type SheetRow = {
  id: string;
  campaign_id: string;
  user_id: string;
  library_character_id: string | null;
  name: string;
  race: string;
  class: string;
  subclass: string;
  background: string;
  alignment: string;
  gender: string | null;
  level: number;
  xp: number;
  abilities_json: string;
  max_hp: number;
  current_hp: number;
  temp_hp: number;
  ac: number;
  ac_override: number | null;
  speed: number;
  hit_dice_json: string;
  classes_json: string | null;
  hit_dice_pools_json: string | null;
  proficiencies_json: string;
  equipment_json: string;
  gold: number;
  copper: number;
  feats_json: string;
  features_json: string | null;
  spellcasting_json: string;
  conditions_json: string;
  condition_meta_json: string | null;
  resources_json: string | null;
  wild_shape_json: string | null;
  pets_json: string | null;
  summon_json?: string | null;
  foretold_json?: string | null;
  omen?: string | null;
  watching_encounter_id?: string | null;
  exhaustion: number | null;
  death_saves_json: string | null;
  concentrating_on: string | null;
  concentration_rounds?: number | null;
  portrait_json: string | null;
  notes: string;
  backstory: string | null;
  hopes?: string | null;
  persona_json?: string | null;
  appearance?: string | null;
  is_companion: number | null;
  companion_kind: string | null;
  commanded_by?: string | null;
  played_by?: string | null;
  personality: string | null;
  hand_layout_json?: string | null;
  feat_choices_json?: string | null;
  extra_feats_json?: string | null;
  attraction_json?: string | null;
  former_sheet_ids_json?: string | null;
  open_to_advances?: number | null;
  open_to_pacts?: number | null;
  created_at: string;
  updated_at: string;
};

const EMPTY_PROFICIENCIES = {
  saves: [],
  skills: [],
  expertise: [],
  languages: [],
  tools: [],
  armor: [],
  weapons: [],
};

function mapSheet(row: SheetRow): CharacterSheet {
  // Sheets created before the `known` spell list existed lack the field.
  const parsedCasting = parseJson<CharacterSheet["spellcasting"]>(row.spellcasting_json, null);
  if (parsedCasting && !Array.isArray(parsedCasting.known)) {
    parsedCasting.known = [];
  }
  // Sheets from before the cantrip list kept cantrips in prepared/known.
  const spellcasting = normalizeSpellcasting(parsedCasting);
  // A homebrew species by its author's name, a content-pack one by the
  // builder's ("Minotaur (Bhain Kwai)"); a bundled id reads as its words.
  const raceLabel = homebrewRaceLabel(row.user_id, row.race, row.campaign_id) ?? serverSpeciesName(row.race) ?? undefined;
  const backgroundLabel = homebrewLabel(row.user_id, row.background, "background", row.campaign_id);
  const held = shownFromRow(row.campaign_id, row.conditions_json, row.condition_meta_json);
  const sheet: CharacterSheet = {
    id: row.id,
    campaignId: row.campaign_id,
    userId: row.user_id,
    libraryCharacterId: row.library_character_id,
    name: row.name,
    race: row.race,
    ...(raceLabel ? { raceLabel } : {}),
    class: row.class,
    subclass: row.subclass ?? "",
    background: row.background,
    ...(backgroundLabel ? { backgroundLabel } : {}),
    alignment: row.alignment,
    gender: storedGender(row.gender),
    attraction: normalizeAttraction(row.attraction_json ?? ""),
    ...formerSheetIdsOf(row.former_sheet_ids_json),
    openToAdvances: row.open_to_advances === 1,
    openToPacts: row.open_to_pacts === 1,
    level: row.level,
    xp: row.xp,
    abilities: parseJson(row.abilities_json, { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }),
    maxHp: row.max_hp,
    currentHp: row.current_hp,
    tempHp: row.temp_hp,
    ac: row.ac,
    acOverride: row.ac_override === 1,
    speed: row.speed,
    hitDice: parseJson(row.hit_dice_json, { die: "d8" as const, total: 1, spent: 0 }),
    classes: parseJson<CharacterSheet["classes"]>(row.classes_json, []),
    hitDicePools: parseJson<CharacterSheet["hitDicePools"]>(row.hit_dice_pools_json, null),
    // Rows stored before the expertise field existed lack it; heal on read.
    proficiencies: (() => {
      const parsed = parseJson<CharacterSheet["proficiencies"]>(
        row.proficiencies_json,
        EMPTY_PROFICIENCIES,
      );
      return { ...parsed, expertise: parsed.expertise ?? [] };
    })(),
    // In play the gear's mechanics come from the table's owner and DM
    // seats, so a player's own homebrew is not a second source of rules.
    equipment: withItemWeights(
      hydrateHomebrewGear(row.user_id, parseJson(row.equipment_json, []), { campaignId: row.campaign_id }),
    ),
    gold: row.gold,
    copper: row.copper ?? 0,
    feats: parseJson(row.feats_json, []),
    features: parseJson(row.features_json, []),
    spellcasting,
    conditions: held.conditions,
    conditionMeta: held.meta as CharacterSheet["conditionMeta"],
    resources: parseJson<CharacterSheet["resources"]>(row.resources_json, {}),
    wildShape: parseJson<CharacterSheet["wildShape"]>(row.wild_shape_json, null),
    // A familiar stored with an attack the creature table has since put
    // right takes the table's (src/lib/srd/familiar-forms.ts).
    pets: repairedPets(parseJson<CharacterSheet["pets"]>(row.pets_json, [])),
    summon: parseJson<CharacterSheet["summon"]>(row.summon_json ?? null, null),
    foretold: parseJson<number[]>(row.foretold_json ?? null, []),
    omen: row.omen === "weal" || row.omen === "woe" ? row.omen : null,
    watchingEncounterId: row.watching_encounter_id ?? null,
    exhaustion: row.exhaustion ?? 0,
    deathSaves: parseJson<CharacterSheet["deathSaves"]>(row.death_saves_json, null),
    concentratingOn: row.concentrating_on ?? null,
    concentrationRounds: row.concentration_rounds ?? null,
    portrait: parseJson<CharacterSheet["portrait"]>(row.portrait_json, null),
    notes: row.notes,
    backstory: row.backstory ?? "",
    ...personaOf(row.persona_json),
    appearance: row.appearance ?? "",
    hopes: row.hopes ?? "",
    isCompanion: row.is_companion === 1,
    companionKind:
      row.companion_kind === "party" || row.companion_kind === "guest"
        ? row.companion_kind
        : null,
    commandedBy: row.commanded_by ?? null,
    playedBy: row.played_by ?? null,
    personality: row.personality ?? "",
    ...handLayoutOf(row.hand_layout_json),
    ...featChoicesOf(row.feat_choices_json),
    ...extraFeatsOf(row.extra_feats_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  // A sheet written while the bundled spells still went by a wizard's name.
  return holdsFormerSpellName(row.spellcasting_json, row.features_json, row.resources_json, row.equipment_json, row.feat_choices_json, row.extra_feats_json, row.hand_layout_json)
    ? withCurrentSpellNames(sheet)
    : sheet;
}

// Present only once its player has arranged the Hand, so a sheet that never
// was carries nothing extra.
function handLayoutOf(json: string | null | undefined): { handLayout?: HandLayout } {
  const layout = json ? normalizeHandLayout(parseJson(json, null)) : null;
  return layout ? { handLayout: layout } : {};
}

// The picks the sheet's feats and subclass grants were made with, when it
// records any (issue #430), under the keys featChoice reads: a map stored
// under the earlier lower-case keys is re-keyed here.
function featChoicesOf(json: string | null | undefined): { featChoices?: FeatChoices } {
  const choices = json ? parseJson<FeatChoices | null>(json, null) : null;
  return choices && typeof choices === "object" && Object.keys(choices).length ? { featChoices: keyedFeatChoices(choices) } : {};
}

const featChoicesJson = (choices: FeatChoices | undefined): string | null =>
  choices && Object.keys(choices).length ? JSON.stringify(choices) : null;

// The feats beyond what was earned, present only where there are some.
function extraFeatsOf(json: string | null | undefined): { extraFeats?: ExtraFeat[] } {
  const extras = json ? parseJson<ExtraFeat[] | null>(json, null) : null;
  return Array.isArray(extras) && extras.length ? { extraFeats: extras } : {};
}

const extraFeatsJson = (extras: ExtraFeat[] | undefined): string | null => (extras?.length ? JSON.stringify(extras) : null);

// The player's arrangement of this character's Hand (issue 231), or null to
// go back to the automatic split. Only the layout column is written: it is a
// preference, so nothing else on the sheet moves and updated_at stays.
export function setHandLayout(sheetId: string, layout: HandLayout | null): CharacterSheet | null {
  getDatabase()
    .prepare(`UPDATE character_sheets SET hand_layout_json = ? WHERE id = ?`)
    .run(layout ? JSON.stringify(layout) : null, sheetId);
  return getSheetById(sheetId);
}

const SHEET_COLUMNS = `
  id, campaign_id, user_id, library_character_id, name, race, class, subclass,
  background, alignment, gender, level, xp,
  abilities_json, max_hp, current_hp, temp_hp, ac, ac_override, speed, hit_dice_json,
  classes_json, hit_dice_pools_json,
  proficiencies_json, equipment_json, gold, copper, feats_json, features_json,
  spellcasting_json, conditions_json, condition_meta_json, resources_json, wild_shape_json, pets_json, summon_json, foretold_json, omen, watching_encounter_id, exhaustion, death_saves_json, concentrating_on, concentration_rounds,
  portrait_json, notes, backstory, hopes, persona_json, appearance, is_companion, companion_kind, commanded_by, played_by, personality, hand_layout_json, feat_choices_json, extra_feats_json,
  attraction_json, open_to_advances, open_to_pacts, former_sheet_ids_json, created_at, updated_at
`;

// The owner's answer to "Open to advances from NPCs" (issue 501), for this
// table only. Like the Hand layout it is a preference, not an edit, so
// nothing else on the sheet moves and updated_at stays.
export function setOpenToAdvances(sheetId: string, open: boolean): CharacterSheet | null {
  getDatabase()
    .prepare(`UPDATE character_sheets SET open_to_advances = ? WHERE id = ?`)
    .run(open ? 1 : 0, sheetId);
  return getSheetById(sheetId);
}

// The owner's answer to "Pacts may approach me" (issue 503 Phase 7), for
// this table only: a preference, like the advances opt-in above.
export function setOpenToPacts(sheetId: string, open: boolean): CharacterSheet | null {
  getDatabase()
    .prepare(`UPDATE character_sheets SET open_to_pacts = ? WHERE id = ?`)
    .run(open ? 1 : 0, sheetId);
  return getSheetById(sheetId);
}

// Flags a freshly created sheet as an AI companion. Kept out of the main
// INSERT so every existing creation path stays untouched.
// A returned companion's earlier sheet ids, as the sheet carries them: only
// when there are any, so every other sheet reads as it always has.
function formerSheetIdsOf(json: string | null | undefined): { formerSheetIds?: string[] } {
  const ids = parseJson<unknown>(json ?? "", []);
  const list = Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string" && id.length > 0) : [];
  return list.length ? { formerSheetIds: [...new Set(list)] } : {};
}

// The server's record that a companion who came back held these sheets
// before (src/lib/dm/companion-return.ts). Its own write: patchSheet and every
// edit route leave the column alone.
export function recordFormerSheetIds(sheetId: string, ids: readonly string[]): CharacterSheet | null {
  const list = [...new Set(ids.filter((id) => id && id !== sheetId))];
  getDatabase()
    .prepare(`UPDATE character_sheets SET former_sheet_ids_json = ? WHERE id = ?`)
    .run(list.length ? JSON.stringify(list) : "", sheetId);
  return getSheetById(sheetId);
}

export function markSheetAsCompanion(
  sheetId: string,
  kind: "party" | "guest",
  personality: string,
): CharacterSheet | null {
  getDatabase()
    .prepare(
      `UPDATE character_sheets SET is_companion = 1, companion_kind = ?, personality = ? WHERE id = ?`,
    )
    .run(kind, personality, sheetId);
  return getSheetById(sheetId);
}

// Who takes an AI companion's turns in a fight: a player's id, or null for
// the DM (src/lib/dm/companion-command.ts). Kept out of patchSheet like the
// companion mark: no sheet edit can hand a companion to somebody.
export function setCompanionCommander(sheetId: string, userId: string | null): CharacterSheet | null {
  getDatabase()
    .prepare(`UPDATE character_sheets SET commanded_by = ?, updated_at = ? WHERE id = ? AND is_companion = 1`)
    .run(userId, nowIso(), sheetId);
  return getSheetById(sheetId);
}

// The player standing in for a character's own player (issue 997,
// src/lib/lent-character-logic.ts), or null to give it back. Kept out of patchSheet
// like the commander: no sheet edit hands a character to somebody. Never an
// ally's: a player commands one of those instead.
export function setSheetBorrower(sheetId: string, userId: string | null): CharacterSheet | null {
  getDatabase()
    .prepare(`UPDATE character_sheets SET played_by = ?, updated_at = ? WHERE id = ? AND COALESCE(is_companion, 0) = 0`)
    .run(userId, nowIso(), sheetId);
  return getSheetById(sheetId);
}

// Every character at the table goes back to its own player: End session,
// so a stand-in for tonight is not still one next week. The ids changed.
export function returnBorrowed(campaignId: string): string[] {
  const db = getDatabase();
  const rows = db
    .prepare(`SELECT id FROM character_sheets WHERE campaign_id = ? AND played_by IS NOT NULL`)
    .all(campaignId) as Array<{ id: string }>;
  if (rows.length) {
    db.prepare(`UPDATE character_sheets SET played_by = NULL, updated_at = ? WHERE campaign_id = ? AND played_by IS NOT NULL`).run(
      nowIso(),
      campaignId,
    );
  }
  return rows.map((row) => row.id);
}

// A member who left the table, or took a GM seat, stands in for nobody. The
// ids changed.
export function returnBorrowedBy(campaignId: string, userId: string): string[] {
  const db = getDatabase();
  const rows = db
    .prepare(`SELECT id FROM character_sheets WHERE campaign_id = ? AND played_by = ?`)
    .all(campaignId, userId) as Array<{ id: string }>;
  if (rows.length) {
    db.prepare(`UPDATE character_sheets SET played_by = NULL, updated_at = ? WHERE campaign_id = ? AND played_by = ?`).run(
      nowIso(),
      campaignId,
      userId,
    );
  }
  return rows.map((row) => row.id);
}

// A sheet seated as a player character that its library row files as an
// ally the DM plays (issue 192) becomes the party companion it was meant to
// be: the bot takes ownership and the mark is set. Everything else on the
// row, hit points, experience, gear, conditions, stays as play left it, and
// the id stays, so an initiative slot or a token keeps pointing at it.
export function adoptSheetAsCompanion(
  sheetId: string,
  botUserId: string,
  personality: string,
): CharacterSheet | null {
  getDatabase()
    .prepare(
      `UPDATE character_sheets SET user_id = ?, is_companion = 1, companion_kind = 'party', personality = ?, updated_at = ? WHERE id = ?`,
    )
    .run(botUserId, personality, nowIso(), sheetId);
  return getSheetById(sheetId);
}

// Marks a sheet as a creature a spell or feature made (src/lib/dm/summon-store.ts),
// or clears the mark. Kept out of patchSheet like the companion flag above.
// The fight a wizard watches for Portent (src/lib/dm/foresight.ts): a choice of
// the moment, so it is no audited change to the character.
export function setSheetWatching(sheetId: string, encounterId: string | null): CharacterSheet | null {
  getDatabase().prepare(`UPDATE character_sheets SET watching_encounter_id = ? WHERE id = ?`).run(encounterId, sheetId);
  return getSheetById(sheetId);
}

export function setSheetSummon(sheetId: string, summon: CharacterSheet["summon"]): CharacterSheet | null {
  getDatabase()
    .prepare(`UPDATE character_sheets SET summon_json = ? WHERE id = ?`)
    .run(summon ? JSON.stringify(summon) : null, sheetId);
  return getSheetById(sheetId);
}

// The personality as stored: '' when none of the four lines holds anything,
// so a blank panel and a sheet from before the field read alike.
function personaJson(persona: CharacterSheet["persona"]): string {
  return persona && (persona.trait || persona.ideal || persona.bond || persona.flaw) ? JSON.stringify(persona) : "";
}

function personaOf(raw: string | null | undefined): Pick<CharacterSheet, "persona"> {
  const parsed = raw ? personaSchema.safeParse(parseJson<unknown>(raw, null)) : null;
  return parsed?.success ? { persona: parsed.data } : {};
}

// Backgrounds grant a named feature ("Shelter of the Faithful"). It is added
// once at creation with source "background", which populateFeatures keeps
// across level-ups and boot resyncs.
function withBackgroundFeature(
  features: CreateSheetInput["features"],
  background: string,
): NonNullable<CreateSheetInput["features"]> {
  const list = features ?? [];
  const granted = backgroundFeatureFor(background);
  if (!granted) {
    return list;
  }
  // The sheet schema holds feature names to 80 characters.
  const label = `${granted.name} (${granted.background})`.slice(0, 80);
  if (list.some((feature) => textKey(feature.name) === textKey(label))) {
    return list;
  }
  return [...list, { name: label, source: "background" as const }];
}

// The attunement cap is enforced here rather than in the UI so no path
// (player toggle, DM update_sheet, undo) can slip a fourth item through;
// extras past the third are simply un-attuned, keeping the earlier picks.
// Fills a pack's missing per-unit weights from the content pack. Done on
// read rather than on write so sheets written before the field existed are
// weighed too, and only for rows that have no weight yet, so a number a
// player typed by hand survives. The lookup is an in-memory map; the
// optional encumbrance rule (src/lib/srd/encumbrance.ts) is the only
// consumer and falls back to the SRD armor table for what is still missing.
// A filled weight is saved with the next write, so a weight an old pack got
// wrong (a dart at 14 lb, issue #205) is put right here first; any other
// number is left as it is.
function withItemWeights(equipment: CharacterSheet["equipment"]): CharacterSheet["equipment"] {
  return equipment.map((item) => {
    const stored = repairedWeight(rowName(item), item.weight);
    if (typeof stored === "number") {
      return stored === item.weight ? item : { ...item, weight: stored };
    }
    const line = { ...item };
    delete line.weight;
    const weight = itemWeightByName(rowName(item));
    return weight === null ? (item.weight === undefined ? item : line) : { ...line, weight };
  });
}

// Attunement the rules deny (a fourth item, a second copy, an item that
// needs none, one whose text keeps this character out) is taken off here,
// whatever path wrote the pack. An item whose charges are dice gets its
// starting count rolled here too (item-charge-rules.ts withStartingCharges),
// so every door that adds a row writes it with its charges.
function capAttunement(
  equipment: CharacterSheet["equipment"],
  wearer: Wearer,
): CharacterSheet["equipment"] {
  return settleAttunement(equipment.map((item) => withStartingCharges(item, (expression) => rollExpression(expression).total)), wearer);
}

// A new sheet says what it wears and holds (src/lib/dm/held-default.ts):
// the marks are worked out on the pack as the rules read it (homebrew rows
// with their blocks) and kept on the rows as stored. The armor and shield it
// marks are the ones the armor class already counted, so the AC is the same.
// Each weapon row it decides carries the guess's mark (`heldGuess`).
function withDefaultHeld(
  stored: EquipmentItem[],
  read: EquipmentItem[],
  source: Omit<AcSource, "equipment"> & { proficiencies: { armor: string[]; weapons?: string[] } },
  preferred: string | null = null,
): EquipmentItem[] {
  if (read.length !== stored.length) {
    return stored;
  }
  const armor = acBreakdownFor({ ...source, equipment: read });
  const held = defaultHeld(read, armor, source.proficiencies.weapons ?? [], Boolean(source.spellcasting), preferred);
  return held
    ? stored.map((item, at) => {
        const { heldGuess: _guess, ...rest } = item;
        void _guess;
        return { ...rest, equipped: held[at]?.equipped ?? false, ...(held[at]?.heldGuess ? { heldGuess: true as const } : {}) };
      })
    : stored;
}

// The weapon row a character's own latest attack roll was made with, when
// one is stored and they still carry it (src/lib/db/rolls.ts).
function lastAttackedWith(sheet: CharacterSheet): string | null {
  const roll = lastAttackRoll(sheet.campaignId, sheet.id);
  return roll ? (rollWeaponRow(roll, sheet.equipment)?.name ?? null) : null;
}

// Every sheet in a campaign that never said what it holds, or whose marks
// are still the engine's guess, is given the default as a fight begins
// (src/lib/dm/held-default.ts): the weapon its last attack roll used when
// one is stored, else the first that fits. Its armor class is unchanged.
// The sheets that changed, for the caller to announce.
export function settleHeldGear(campaignId: string): CharacterSheet[] {
  const changed: CharacterSheet[] = [];
  for (const sheet of listSheets(campaignId)) {
    const guessed = guessStands(sheet.equipment);
    if (sheet.isCompanion || (wearingIsExplicit(sheet.equipment) && !guessed)) {
      continue;
    }
    const row = getDatabase().prepare(`SELECT equipment_json FROM character_sheets WHERE id = ?`).get(sheet.id) as { equipment_json: string } | undefined;
    const stored = parseJson<EquipmentItem[]>(row?.equipment_json ?? "[]", []);
    const equipment = withDefaultHeld(stored, guessed ? unguessed(sheet.equipment) : sheet.equipment, sheet, lastAttackedWith(sheet));
    const same = equipment === stored || (guessed && equipment.every((item, at) => item.equipped === stored[at]?.equipped));
    const updated = same ? null : patchSheet(sheet.id, { equipment }, { guessing: true });
    if (updated) {
      changed.push(updated);
    }
  }
  return changed;
}

// What a sheet holds once it sits at a table, beyond what it was built
// with: its class features and racial traits for the level, the counters
// they size, the gear in hand and the armor class that gear gives.
// createSheet stores these; the workshop's fight simulator
// (src/lib/workshop/fight-sim.ts) reads them for heroes it never seats, so
// a simulated Fighter swings with the Extra Attack and Second Wind a test
// table's would have. Reads the table's homebrew, writes nothing.
export function seatedSheetParts(
  campaignId: string,
  userId: string,
  level: number,
  input: CreateSheetInput,
  options: { companion?: boolean } = {},
) {
  // Every creation path lands here, so the SRD class features and racial
  // traits are always granted for the level the sheet actually starts at.
  // A multiclassed library character re-entering play grants per class.
  const classList =
    (input.classes ?? []).length > 1
      ? input.classes
      : [{ id: input.class, subclass: input.subclass, level }];
  const features = populateFeaturesForClasses(
    withBackgroundFeature(input.features ?? [], input.background),
    classList,
    input.race,
    featsAsRun(input.feats, campaignId),
    // A workshop or pack subclass's features, read from the table's tables.
    subclassExtrasForTable(campaignId, userId),
  );
  // Limited-use counters (Rage, Ki, Second Wind...) sized for the features
  // just granted; the resource engine spends and refills them.
  const abilityMods = Object.fromEntries(
    Object.entries(input.abilities).map(([ability, score]) => [
      ability,
      Math.floor((score - 10) / 2),
    ]),
  );
  const resources = populateResources(
    features,
    level,
    abilityMods,
    undefined,
    classList.length > 1 ? classList : undefined,
    input.feats,
    campaignId,
    // The race's spells' counters (issue #833), and whose workshop features' uses are its own.
    { race: input.race, variant: input.racialChoices?.variant, class: input.class, subclass: input.subclass, classes: classList, background: input.background },
    // An Ioun Stone of Mastery among the gear (src/lib/srd/proficiency.ts).
    proficiencyBonusOf({ ...input, level, equipment: capAttunement(input.equipment ?? [], { ...input, level }) }),
  );
  // Unless the AC is pinned, it comes from the gear they are actually
  // carrying rather than the builder's suggestion. An absent flag means a
  // library character stored before the engine: its equipment list has no
  // armor in it, so its saved AC is the only truthful number available.
  const acOverride = input.acOverride ?? true;
  // Homebrew armour is read with its mechanics, so a sheet created in it
  // stores its armor class at once.
  const carried = capAttunement(input.equipment ?? [], { ...input, level });
  const equipment = options.companion ? carried : withDefaultHeld(carried, hydrateHomebrewGear(userId, carried, { campaignId }), {
    class: input.class,
    level,
    classes: classList.length > 1 ? classList : undefined,
    abilities: input.abilities,
    proficiencies: input.proficiencies,
    features,
    race: input.race,
    alignment: input.alignment,
    spellcasting: input.spellcasting,
    campaignId,
  });
  const ac = acOverride
    ? input.ac
    : deriveAc({
        class: input.class,
        level,
        classes: classList.length > 1 ? classList : undefined,
        abilities: input.abilities,
        proficiencies: input.proficiencies,
        equipment: hydrateHomebrewGear(userId, equipment, { campaignId }),
        features,
        race: input.race,
        alignment: input.alignment,
        spellcasting: input.spellcasting,
        // What the character holds at this table, for its workshop features'
        // and feats' standing effects (src/lib/srd/workshop-effects.ts).
        campaignId,
        feats: input.feats,
        subclass: input.subclass,
        background: input.background,
      });

  return { classList, features, resources, acOverride, equipment, ac };
}

export function createSheet(
  campaignId: string,
  userId: string,
  level: number,
  input: CreateSheetInput,
  libraryCharacterId?: string | null,
  // `companion`: a companion the storyteller plays, which keeps the old
  // reading of its gear (src/lib/dm/held-default.ts).
  options: { xp?: number; companion?: boolean } = {},
): CharacterSheet {
  const db = getDatabase();
  const id = crypto.randomUUID();
  const now = nowIso();
  // A character of a level holds at least the experience that level takes
  // (SRD 5.1, Character Advancement), so the next level costs what the table
  // says and not the whole climb from nothing.
  const xp = Math.max(XP_THRESHOLDS[Math.max(1, Math.min(20, level)) - 1] ?? 0, options.xp ?? 0);
  const { classList, features, resources, acOverride, equipment, ac } = seatedSheetParts(campaignId, userId, level, input, options);

  db.prepare(
    `
      INSERT INTO character_sheets (
        id, campaign_id, user_id, library_character_id, name, race, class,
        subclass, background, alignment, gender,
        level, xp, abilities_json, max_hp, current_hp, temp_hp, ac, ac_override, speed,
        hit_dice_json, classes_json, hit_dice_pools_json, proficiencies_json, equipment_json, gold, copper, feats_json,
        features_json, resources_json, spellcasting_json, conditions_json, portrait_json,
        notes, backstory, hopes, persona_json, appearance, feat_choices_json, extra_feats_json, attraction_json, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
  ).run(
    id,
    campaignId,
    userId,
    libraryCharacterId ?? null,
    input.name,
    input.race,
    input.class,
    input.subclass,
    input.background,
    input.alignment,
    // Older library sheet_json blobs and companion drafts predate the field.
    input.gender ?? "",
    level,
    xp,
    JSON.stringify(input.abilities),
    input.maxHp,
    input.maxHp,
    ac,
    acOverride ? 1 : 0,
    input.speed,
    JSON.stringify(input.hitDice),
    classList.length > 1 ? JSON.stringify(classList) : null,
    classList.length > 1 && input.hitDicePools?.length
      ? JSON.stringify(input.hitDicePools)
      : null,
    // Expertise stands on a proficiency, and three items are attuned at
    // most, whichever door the sheet came through.
    JSON.stringify({
      ...input.proficiencies,
      expertise: (input.proficiencies.expertise ?? []).filter((skill) =>
        input.proficiencies.skills.includes(skill),
      ),
    }),
    JSON.stringify(equipment),
    input.gold,
    input.copper,
    JSON.stringify(input.feats),
    JSON.stringify(features),
    JSON.stringify(resources),
    JSON.stringify(normalizeSpellcasting(input.spellcasting)),
    input.portrait ? JSON.stringify(input.portrait) : null,
    input.notes,
    // Older library sheet_json blobs predate the field.
    input.backstory ?? "",
    input.hopes ?? "",
    personaJson(input.persona),
    // How they look comes to the table with them (issue 1238). Older
    // library sheet_json blobs and companion drafts predate the field.
    (input.appearance ?? "").trim().slice(0, 500),
    featChoicesJson(input.featChoices),
    extraFeatsJson(input.extraFeats),
    // Older library sheet_json blobs and companion drafts predate the field.
    attractionJson(input.attraction),
    now,
    now,
  );
  touchCampaign(campaignId);

  const sheet = getSheetById(id);
  if (!sheet) {
    throw new Error("Failed to create character sheet.");
  }
  // A hero taking its seat in a sequel takes the standing with the cast its
  // library character carried in (issue 1352, src/lib/db/sequel.ts).
  if (libraryCharacterId) {
    bindSequelRelationships(campaignId, sheet);
  }
  return sheet;
}

export function getSheetById(sheetId: string): CharacterSheet | null {
  const row = getDatabase()
    .prepare(`SELECT ${SHEET_COLUMNS} FROM character_sheets WHERE id = ?`)
    .get(sheetId) as SheetRow | undefined;
  return row ? mapSheet(row) : null;
}

// The character this user is playing: the one their seat marks active
// when they have several (docs/vtt-parity-implementation-plan.md 11.3),
// else the first they made.
export function getSheetForUser(campaignId: string, userId: string): CharacterSheet | null {
  const db = getDatabase();
  const seat = db
    .prepare(`SELECT active_character_id FROM campaign_members WHERE campaign_id = ? AND user_id = ?`)
    .get(campaignId, userId) as { active_character_id?: string | null } | undefined;
  if (seat?.active_character_id) {
    const active = db
      .prepare(`SELECT ${SHEET_COLUMNS} FROM character_sheets WHERE id = ? AND campaign_id = ? AND user_id = ?`)
      .get(seat.active_character_id, campaignId, userId) as SheetRow | undefined;
    if (active) {
      return mapSheet(active);
    }
  }
  // Two sheets made in the same millisecond are told apart by the order
  // they were stored in, so "the first" is always the same one.
  const row = db
    .prepare(`SELECT ${SHEET_COLUMNS} FROM character_sheets WHERE campaign_id = ? AND user_id = ? ORDER BY created_at ASC, rowid ASC`)
    .get(campaignId, userId) as SheetRow | undefined;
  return row ? mapSheet(row) : null;
}

// A character a player names for an action of theirs, by id: one of their
// own at this table, not a companion (the GM's to run) and not fallen. Null
// for anything else. A connected agent names the character its link wakes
// (issue 654), which at a table where everyone plays several characters at
// once need not be the one its player has selected.
export function ownLivingSheet(campaignId: string, userId: string, characterId: string): CharacterSheet | null {
  const sheet = getSheetById(characterId);
  return sheet && sheet.campaignId === campaignId && sheet.userId === userId && !sheet.isCompanion && sheet.deathSaves?.dead !== true
    ? sheet
    : null;
}

// Every character this user made here, oldest first.
export function listSheetsForUser(campaignId: string, userId: string): CharacterSheet[] {
  const rows = getDatabase()
    .prepare(`SELECT ${SHEET_COLUMNS} FROM character_sheets WHERE campaign_id = ? AND user_id = ? ORDER BY created_at ASC, rowid ASC`)
    .all(campaignId, userId) as SheetRow[];
  return rows.map(mapSheet);
}

// Lobby-only character removal (delete, switch, or recreate); returns the
// removed sheet so callers can publish sheet_deleted. Dependent rows
// (pending rolls, tokens) cascade via foreign keys where defined; the lobby
// has none of them yet.
export function deleteSheetForUser(campaignId: string, userId: string): CharacterSheet | null {
  const existing = getSheetForUser(campaignId, userId);
  if (!existing) {
    return null;
  }
  getDatabase().prepare(`DELETE FROM character_sheets WHERE id = ?`).run(existing.id);
  touchCampaign(campaignId);
  return existing;
}

// One named sheet of the player's, for a lobby edit that replaces the copy
// of the character it edited rather than whichever sheet the seat is on: at
// a table where a player fields several, those differ.
export function deleteSheetById(campaignId: string, userId: string, sheetId: string): CharacterSheet | null {
  const existing = getSheetById(sheetId);
  if (!existing || existing.campaignId !== campaignId || existing.userId !== userId) {
    return null;
  }
  getDatabase().prepare(`DELETE FROM character_sheets WHERE id = ?`).run(existing.id);
  touchCampaign(campaignId);
  return existing;
}

// All campaign copies of a library character; used to land the auto-generated
// portrait on sheets cloned before the render finished.
export function listSheetsForLibraryCharacter(libraryCharacterId: string): CharacterSheet[] {
  const rows = getDatabase()
    .prepare(`SELECT ${SHEET_COLUMNS} FROM character_sheets WHERE library_character_id = ?`)
    .all(libraryCharacterId) as SheetRow[];
  return rows.map(mapSheet);
}

// A campaign sheet tied to the library entry it is now kept as: a companion
// the GM wrote in, saved to its keeper's characters
// (src/lib/characters/keep-companion.ts). "Save to my characters" then
// writes its progress back there, as a player's own sheet does.
export function linkSheetToLibrary(sheetId: string, libraryCharacterId: string): CharacterSheet | null {
  getDatabase()
    .prepare(`UPDATE character_sheets SET library_character_id = ?, updated_at = ? WHERE id = ?`)
    .run(libraryCharacterId, nowIso(), sheetId);
  return getSheetById(sheetId);
}

// The name of the character this user plays in each of their campaigns,
// keyed by campaign id. One query for the whole roster, because the home
// screen lists every campaign at once and a per-campaign lookup would cost
// one round trip per tile. Companions are a bot user's sheets, never the
// player's own, and are left out.
export function playingAsByCampaign(userId: string): Map<string, string> {
  const rows = getDatabase()
    .prepare(
      `SELECT campaign_id, name FROM character_sheets
       WHERE user_id = ? AND (is_companion IS NULL OR is_companion = 0) AND NOT ${awaySheet()}
       ORDER BY created_at ASC`,
    )
    .all(userId) as Array<{ campaign_id: string; name: string }>;
  const names = new Map<string, string>();
  for (const row of rows) {
    if (!names.has(row.campaign_id)) {
      names.set(row.campaign_id, row.name);
    }
  }
  return names;
}

// The characters at the table. One whose player left it for good (issue
// 997, src/lib/db/departures.ts) is not among them: the sheet is kept, so
// the lines they spoke keep their name and the same character comes back
// with their player, but nothing that asks for the party finds them. That
// is what takes them out of the fight order's roll call, the rests, the
// experience shares, the difficulty of a fight and the GM's party list at
// once. listAwaySheets has the others.
export function listSheets(campaignId: string): CharacterSheet[] {
  const rows = getDatabase()
    .prepare(
      `SELECT ${SHEET_COLUMNS} FROM character_sheets WHERE campaign_id = ? AND NOT ${awaySheet()} ORDER BY created_at ASC, rowid ASC`,
    )
    .all(campaignId) as SheetRow[];
  return rows.map(mapSheet);
}

// Each character's name by its id, one whose player has left included: who
// a line of the transcript was written as, for the helper calls that read a
// transcript (src/lib/dm/scene-logic.ts transcriptLine).
export function sheetNamesById(campaignId: string): Map<string, string> {
  const rows = getDatabase().prepare(`SELECT id, name FROM character_sheets WHERE campaign_id = ?`).all(campaignId) as Array<{ id: string; name: string }>;
  return new Map(rows.map((row) => [row.id, row.name]));
}

// The characters kept for players who left the table: the Gone list, the
// clean-up as a player goes, and what a rewind sweeps out of a restored
// fight.
export function listAwaySheets(campaignId: string): CharacterSheet[] {
  const rows = getDatabase()
    .prepare(
      `SELECT ${SHEET_COLUMNS} FROM character_sheets WHERE campaign_id = ? AND ${awaySheet()} ORDER BY created_at ASC, rowid ASC`,
    )
    .all(campaignId) as SheetRow[];
  return rows.map(mapSheet);
}

// Whether this character's player has left the table.
export function sheetIsAway(sheetId: string): boolean {
  return getDatabase().prepare(`SELECT 1 FROM character_sheets WHERE id = ? AND ${awaySheet()}`).get(sheetId) !== undefined;
}

// Mirror of per-class hit-die pools into the legacy single hitDice field:
// die = the primary class's pool, totals and spents summed. Every existing
// consumer (UI counters, prompt, rest planners) keeps reading hitDice.
function poolsMirror(
  pools: NonNullable<CharacterSheet["hitDicePools"]>,
  primaryClassId: string | undefined,
): CharacterSheet["hitDice"] {
  const primary =
    pools.find((pool) => pool.classId.toLowerCase() === (primaryClassId ?? "").toLowerCase()) ??
    pools[0];
  const total = Math.min(20, pools.reduce((sum, pool) => sum + pool.total, 0));
  const spent = Math.min(total, pools.reduce((sum, pool) => sum + pool.spent, 0));
  return { die: primary.die, total, spent };
}

// A bare hitDice patch (the usage +/- buttons, short-rest spends) arrives as
// a change to the summed mirror; fold the spent delta into the pools,
// biggest die first in both directions (spending big dice heals more, and
// recovering them first is strictly kinder).
function adjustPoolsSpent(
  pools: NonNullable<CharacterSheet["hitDicePools"]>,
  delta: number,
): NonNullable<CharacterSheet["hitDicePools"]> {
  const next = pools.map((pool) => ({ ...pool }));
  const byDie = [...next].sort(
    (a, b) => Number(b.die.slice(1)) - Number(a.die.slice(1)),
  );
  let remaining = delta;
  while (remaining > 0) {
    const pool = byDie.find((candidate) => candidate.spent < candidate.total);
    if (!pool) {
      break;
    }
    pool.spent += 1;
    remaining -= 1;
  }
  while (remaining < 0) {
    const pool = byDie.find((candidate) => candidate.spent > 0);
    if (!pool) {
      break;
    }
    pool.spent -= 1;
    remaining += 1;
  }
  return next;
}

// A Flame Tongue's flames last "until you drop or sheathe the sword": whatever
// puts it away puts it out.
function sheathedFlames(equipment: CharacterSheet["equipment"]): CharacterSheet["equipment"] {
  return equipment.some((row) => row.ablaze) && wearingIsExplicit(equipment)
    ? equipment.map((row) => (row.ablaze && row.equipped !== true ? withoutFlames(row) : row))
    : equipment;
}

export function patchSheet(
  sheetId: string,
  input: FullPatchSheetInput,
  // An undo putting back what a change took (src/lib/sheet-undo.ts): the hit
  // points it returns were never lost, so nothing ends on their regain.
  // `guessing`: the engine's own guess at what is in hand, which keeps its
  // marks (src/lib/dm/held-default.ts keepHeldGuess).
  // undone: the conditions the change being taken back had written.
  options: { restoring?: boolean; guessing?: boolean; undone?: readonly string[] } = {},
): CharacterSheet | null {
  const existing = getSheetById(sheetId);
  if (!existing) {
    return null;
  }
  // A hit point regained ends a caltrops wound by whatever path the
  // character healed: a potion, hit dice, a drain, Second Wind (issue #570;
  // src/lib/dm/condition-logic.ts endedByRegain).
  const mended = input.currentHp !== undefined && !options.restoring
    ? endedByRegain(input.conditions ?? existing.conditions, input.conditionMeta ?? existing.conditionMeta, existing.currentHp, input.currentHp)
    : null;
  // A class under its table's id ("Fighter" is "fighter"): the feature
  // tables are keyed by it, so a class written in another case took every
  // class feature off the sheet.
  const tableClass = (id: string) => (findClass(id) ? id : (findClass(textKey(id).replace(/ /g, "_"))?.id ?? id));
  const patch: FullPatchSheetInput = {
    ...(mended ? { ...input, conditions: mended.conditions, conditionMeta: mended.meta } : input),
    ...(input.class !== undefined ? { class: tableClass(input.class) } : {}),
  };

  // Multiclass: the classes array is authoritative when present, and the
  // scalar class/subclass/level fields are mirrors of it. Scalar patches on
  // a multiclass sheet (lead edits, update_sheet) fold into the primary
  // entry so the two shapes can never disagree.
  // A subclass a patch names is stored under the table's own name
  // (features.ts canonicalSubclassName): the lead's edit, the console and an
  // undo all write through here, and "life" stored as typed gave the Life
  // Domain's features with none of its training (arc run, F17). Read only
  // when the patch names one, so no other write pays for the lookup.
  const namedExtras =
    patch.subclass !== undefined || patch.classes !== undefined ? subclassExtrasForTable(existing.campaignId, existing.userId) : null;
  const tableName = (classId: string, subclass: string) => (namedExtras ? canonicalSubclassName(classId, subclass, namedExtras) : subclass);
  let classes = patch.classes
    ? patch.classes.map((entry) => ({ ...entry, id: tableClass(entry.id), subclass: tableName(tableClass(entry.id), entry.subclass ?? "") }))
    : existing.classes;
  if (!patch.classes && existing.classes.length > 0) {
    classes = existing.classes.map((entry, index) =>
      index === 0
        ? {
            ...entry,
            id: patch.class ?? entry.id,
            subclass: patch.subclass !== undefined ? tableName(patch.class ?? entry.id, patch.subclass) : entry.subclass,
            level:
              patch.level !== undefined
                ? Math.max(1, Math.min(20, entry.level + (patch.level - existing.level)))
                : entry.level,
          }
        : entry,
    );
  }
  classes = withoutDuplicateClasses(classes, existing.classes);
  const usingClasses = classes.length > 0;
  const summedLevel = Math.min(
    20,
    classes.reduce((sum, entry) => sum + entry.level, 0),
  );

  let hitDicePools =
    patch.hitDicePools !== undefined ? patch.hitDicePools : existing.hitDicePools;
  if (
    hitDicePools?.length &&
    patch.hitDicePools === undefined &&
    patch.hitDice !== undefined
  ) {
    hitDicePools = adjustPoolsSpent(
      hitDicePools,
      patch.hitDice.spent - existing.hitDice.spent,
    );
  }

  // The proficiency bonus the counters sized by it read, with an attuned
  // Ioun Stone of Mastery's +1 (src/lib/srd/proficiency.ts); a stone put on,
  // set down or attuned re-sizes them as a level would.
  const levelAfter = usingClasses ? summedLevel : (patch.level ?? existing.level);
  const stoneMoved = patch.equipment !== undefined && itemProficiencyBonus(patch.equipment, existing) !== itemProficiencyBonus(existing.equipment, existing);

  const next = {
    name: patch.name ?? existing.name,
    race: patch.race ?? existing.race,
    class: usingClasses ? classes[0].id : (patch.class ?? existing.class),
    classes,
    hitDicePools,
    background: patch.background ?? existing.background,
    alignment: patch.alignment ?? existing.alignment,
    speed: patch.speed ?? existing.speed,
    abilities: patch.abilities ?? existing.abilities,
    // A bare `expertise` patch (level-up picks) merges into proficiencies;
    // only skills the sheet is proficient in count.
    proficiencies:
      patch.proficiencies ??
      (patch.expertise !== undefined
        ? {
            ...existing.proficiencies,
            expertise: patch.expertise.filter((skill) =>
              existing.proficiencies.skills.includes(skill),
            ),
          }
        : existing.proficiencies),
    currentHp: patch.currentHp ?? existing.currentHp,
    tempHp: patch.tempHp ?? existing.tempHp,
    maxHp: patch.maxHp ?? existing.maxHp,
    // Setting an AC by hand pins it; clearing the flag hands it back to the
    // armor engine, which recomputes it below.
    acOverride: patch.acOverride ?? (patch.ac !== undefined ? true : existing.acOverride),
    ac: patch.ac ?? existing.ac,
    xp: patch.xp ?? existing.xp,
    level: usingClasses ? summedLevel : (patch.level ?? existing.level),
    gold: patch.gold ?? existing.gold,
    copper: patch.copper ?? existing.copper,
    conditions: patch.conditions ?? existing.conditions,
    conditionMeta: patch.conditionMeta ?? existing.conditionMeta,
    foretold: patch.foretold ?? existing.foretold,
    omen: patch.omen !== undefined ? patch.omen : existing.omen,
    // Resources track features and level: any patch touching them re-sizes
    // the counters (spent uses preserved, clamped). An explicit resources
    // patch (rests, use_resource) wins.
    resources:
      patch.resources ??
      (patch.level !== undefined ||
      patch.features !== undefined ||
      patch.abilities !== undefined ||
      patch.classes !== undefined ||
      stoneMoved
        ? populateResources(
            patch.features ?? existing.features,
            usingClasses ? summedLevel : (patch.level ?? existing.level),
            Object.fromEntries(
              Object.entries(patch.abilities ?? existing.abilities).map(([ability, score]) => [
                ability,
                Math.floor((score - 10) / 2),
              ]),
            ),
            existing.resources,
            classes.length ? classes : undefined,
            patch.feats ?? existing.feats,
            existing.campaignId,
            { race: patch.race ?? existing.race, class: patch.class ?? existing.class, subclass: patch.subclass ?? existing.subclass, classes, background: patch.background ?? existing.background },
            proficiencyBonusOf({ ...existing, level: levelAfter, equipment: patch.equipment ?? existing.equipment }),
          )
        : existing.resources),
    // The dead are attuned to nothing (SRD 5.1, Attunement).
    equipment: attunementAtDeath(
      sheathedFlames(patch.equipment ?? existing.equipment),
      existing.id,
      existing.deathSaves?.dead === true,
      (patch.deathSaves !== undefined ? patch.deathSaves : existing.deathSaves)?.dead === true,
    ),
    hitDice: hitDicePools?.length
      ? poolsMirror(hitDicePools, classes[0]?.id)
      : (patch.hitDice ?? existing.hitDice),
    wildShape: patch.wildShape !== undefined ? patch.wildShape : existing.wildShape,
    pets: patch.pets ?? existing.pets,
    exhaustion: patch.exhaustion ?? existing.exhaustion,
    spellcasting: patch.spellcasting !== undefined ? patch.spellcasting : existing.spellcasting,
    deathSaves: patch.deathSaves !== undefined ? patch.deathSaves : existing.deathSaves,
    concentratingOn:
      patch.concentratingOn !== undefined ? patch.concentratingOn : existing.concentratingOn,
    // A new spell (or none) starts with no clock unless the patch sets one.
    concentrationRounds:
      patch.concentrationRounds !== undefined
        ? patch.concentrationRounds
        : patch.concentratingOn !== undefined && patch.concentratingOn !== existing.concentratingOn
          ? null
          : (existing.concentrationRounds ?? null),
    feats: patch.feats ?? existing.feats,
    features: patch.features ?? existing.features,
    subclass: usingClasses ? classes[0].subclass : patch.subclass !== undefined ? tableName(patch.class ?? existing.class, patch.subclass) : existing.subclass,
    portrait: patch.portrait !== undefined ? patch.portrait : existing.portrait,
    notes: patch.notes ?? existing.notes,
    backstory: patch.backstory ?? existing.backstory,
    persona: patch.persona ?? existing.persona,
    hopes: patch.hopes ?? existing.hopes ?? "",
    featChoices: patch.featChoices ?? existing.featChoices,
    extraFeats: patch.extraFeats ?? existing.extraFeats,
  };

  // A level or a class that changed, by any path, brings its features, hit
  // dice, slot row and experience floor with it (src/lib/srd/level-change.ts),
  // so a level the DM sets leaves a sheet that can be played at that level.
  const levelChanged = next.level !== existing.level;
  const classChanged =
    next.class !== existing.class ||
    next.subclass !== existing.subclass ||
    JSON.stringify(next.classes) !== JSON.stringify(existing.classes);
  if (levelChanged || classChanged) {
    const settled = settleLevelChange(
      {
        class: next.class,
        subclass: next.subclass,
        race: next.race,
        level: next.level,
        xp: next.xp,
        classes: next.classes,
        features: next.features,
        feats: featsAsRun(next.feats, existing.campaignId),
        // A spent count the patch itself carries is the newest word on it.
        hitDice: patch.hitDice ?? existing.hitDice,
        hitDicePools: patch.hitDicePools !== undefined ? patch.hitDicePools : existing.hitDicePools,
        spellcasting: next.spellcasting,
        loneClassBefore: existing.classes.length ? null : existing.class,
        levelBefore: existing.level,
      },
      { spellcasting: patch.spellcasting !== undefined, xp: patch.xp !== undefined },
      subclassExtrasForTable(existing.campaignId, existing.userId),
    );
    next.features = settled.features;
    next.hitDice = settled.hitDice;
    next.hitDicePools = settled.hitDicePools;
    next.spellcasting = settled.spellcasting;
    next.xp = settled.xp;
    // The counters follow the features just granted. Counters the patch
    // itself wrote are the newest word on what is spent, and are sized the
    // same way, so the sheet reads the same after the next boot's resync.
    next.resources = populateResources(
      next.features,
      next.level,
      Object.fromEntries(
        Object.entries(next.abilities).map(([ability, score]) => [
          ability,
          Math.floor((score - 10) / 2),
        ]),
      ),
      patch.resources ?? existing.resources,
      next.classes.length ? next.classes : undefined,
      next.feats,
      existing.campaignId,
      { race: next.race, class: next.class, subclass: next.subclass, classes: next.classes, background: next.background },
      proficiencyBonusOf(next),
    );
    // The training a subclass grants comes with it, as its features do: a
    // lead who corrected a cleric's domain got "Bonus Proficiency (heavy
    // armor)" on the sheet and no heavy armor in its training. Only ever
    // adds (subclass-training.ts repairedTraining), and never over training
    // the patch itself wrote.
    if (patch.proficiencies === undefined) {
      const trained = repairedTraining(
        { proficiencies: next.proficiencies, abilities: next.abilities, featChoices: next.featChoices },
        next.classes.length ? next.classes : [{ id: next.class, level: next.level, subclass: next.subclass }],
        namedExtras ?? subclassExtrasForTable(existing.campaignId, existing.userId),
      );
      if (trained) {
        next.proficiencies = trained;
      }
    }
  }

  // Maximum hit points that ride conditions (Aid, Heroes' Feast, a Life
  // Drain): the stored maximum follows them whichever route adds or removes
  // the condition (a cast, a clear_condition, an expiry, a rest, a lead's
  // edit), so a recast never stacks and an ending never leaves the bonus
  // behind (src/lib/dm/condition-logic.ts maxHpRiders). A bonus that lands
  // raises the current hit points with it (SRD 5.1, Aid).
  if (patch.conditions !== undefined || patch.conditionMeta !== undefined) {
    const before = maxHpRiders(existing.conditions, existing.conditionMeta as ConditionMetaMap);
    // Inured to Undeath: no drain lands on a holder (src/lib/dm/ar-ws-inured.ts).
    Object.assign(next, keptFromDrain(existing, next));
    const after = maxHpRiders(next.conditions, next.conditionMeta as ConditionMetaMap);
    const bonusDelta = after.bonus - before.bonus;
    const drainDelta = after.drain - before.drain;
    // Exact deltas, so taking a rider away gives back what it took and no
    // more: a drain may bring the maximum to 0 (a death), never past it on
    // its own (src/lib/dm/enemy-hit.ts drainMaxHp caps it).
    if (bonusDelta || drainDelta) {
      next.maxHp = next.maxHp + bonusDelta - drainDelta;
      if (bonusDelta > 0) {
        next.currentHp = next.currentHp + bonusDelta;
      }
    }
    // A Dominate starting or ending moves the character's side (side-watch.ts).
    noteDominationShift(existing.campaignId, existing, next);
  }
  // A fall unconscious ends a rage and a sacred weapon, whichever route laid
  // it, and a sacred weapon ends with the weapon gone (mt-srd-unconscious.ts).
  // And the one who falls unconscious falls prone, whichever route laid it.
  next.conditions = proneAsItFalls(existing.conditions, next.conditions) ?? next.conditions;
  const asleep = [...endedByFallingUnconscious(existing.conditions, next.conditions), ...endedByLosingWeapon(next)];
  if (asleep.length) {
    const awake = removeConditions(next.conditions, next.conditionMeta as ConditionMetaMap, asleep);
    next.conditions = awake.conditions;
    next.conditionMeta = awake.meta;
  }
  // A druid knocked out in a beast's shape is back in their own.
  if (next.wildShape?.kind === "wildshape" && fellUnconscious(existing.conditions, next.conditions)) {
    next.wildShape = null;
  }
  // A Berserker's rage sets charm and fear aside, and its end gives them back.
  const suspended = rageSuspension(next);
  if (suspended) {
    next.conditions = suspended.conditions;
    next.conditionMeta = suspended.conditionMeta as typeof next.conditionMeta;
  }
  // A warlock's pact weapon out of their hands, and what a death takes with
  // it (mt-srd-pact.ts).
  const pactStrays = settlePact(sheetId, existing, next);
  // A flyer knocked prone, or held or exhausted to a speed of 0, falls
  // (flight-watch.ts).
  noteGrounding(existing.campaignId, existing, next);
  // Falling incapacitated is answered by Faithful Summons (incapacity-watch.ts).
  noteIncapacity(existing.campaignId, sheetId, existing, next);
  // And falling unconscious lets go of what is in hand (fallen-gear.ts); an
  // undo putting the fall back is no new fall.
  if (!options.restoring) {
    noteFallUnconscious({ kind: "sheet", campaignId: existing.campaignId, id: sheetId }, existing, next);
  }

  // Temporary hit points a spell granted for its duration go when it ends
  // (False Life, Heroism): the instance that granted them carries the claim.
  // A new pool from anything else takes their place (they never stack) and
  // is no spell's to take away.
  if (patch.tempHp !== undefined && next.tempHp > existing.tempHp) {
    next.conditionMeta = withoutTempHpClaims(next.conditionMeta as ConditionMetaMap);
  } else if (
    next.tempHp > 0 &&
    tempHpClaims(next.conditions, next.conditionMeta as ConditionMetaMap) < tempHpClaims(existing.conditions, existing.conditionMeta as ConditionMetaMap)
  ) {
    next.tempHp = 0;
  }

  // The armor engine owns the AC unless a human pinned it: buying a
  // breastplate, equipping a shield, or gaining Unarmored Defense changes
  // the number here rather than waiting for someone to retype it.
  // Attunement is judged against the sheet as it now stands (class, race,
  // alignment, spellcasting may have changed with the same patch).
  // A mark set by anyone ends the engine's guess at what is in hand, on
  // every path that writes the pack (src/lib/dm/held-default.ts). An undo
  // puts back the pack as it was, guess and all.
  // Gear gained unmarked arrives as wearGained says (a cloak worn, a sword
  // packed); an undo puts the pack back exactly as it was.
  const gained = options.restoring
    ? next.equipment
    : wearGained(existing.equipment, next.equipment, hydrateHomebrewGear(existing.userId, next.equipment, { campaignId: existing.campaignId }));
  next.equipment = capAttunement(keepHeldGuess(existing.equipment, gained, options.guessing || options.restoring), next);
  // Mage Armor ends when its creature dons armor (armor-donned-logic.ts); an
  // undo puts back the sheet as it was.
  const doffed = options.restoring ? null : endedByDonning(existing, { ...next, conditionMeta: next.conditionMeta as ConditionMetaMap });
  if (doffed) {
    next.conditions = doffed.conditions;
    next.conditionMeta = doffed.conditionMeta as typeof next.conditionMeta;
  }
  if (!next.acOverride) {
    next.ac = deriveAc({
      class: next.class,
      level: next.level,
      classes: next.classes.length ? next.classes : undefined,
      abilities: next.abilities,
      proficiencies: next.proficiencies,
      equipment: hydrateHomebrewGear(existing.userId, next.equipment, { campaignId: existing.campaignId }),
      features: next.features,
      race: next.race,
      alignment: next.alignment,
      spellcasting: next.spellcasting,
      // What the character holds at this table, for its workshop features'
      // and feats' standing effects (src/lib/srd/workshop-effects.ts); the
      // browser reads the whole sheet, so the stored number agrees with it.
      campaignId: existing.campaignId,
      feats: next.feats,
      subclass: next.subclass,
      background: next.background,
      // Effect conditions (Shield of Faith, Mage Armor, Barkskin) move the
      // stored AC while they hold; expiry recomputes it right back.
      conditions: next.conditions,
      // Durable Magic's +2 holds while a spell is concentrated on.
      concentratingOn: next.concentratingOn,
      // A bonus while below half hit points (Skin Like Scripture) moves with them.
      currentHp: next.currentHp,
      maxHp: next.maxHp,
    });
  }

  const kept = withDormant("character_sheets", sheetId, { conditions: next.conditions, meta: next.conditionMeta as ConditionMetaMap }, options.undone);
  getDatabase()
    .prepare(
      `
        UPDATE character_sheets SET
          name = ?, race = ?, class = ?, background = ?, alignment = ?,
          speed = ?, abilities_json = ?, proficiencies_json = ?,
          current_hp = ?, temp_hp = ?, max_hp = ?, ac = ?, ac_override = ?, xp = ?, level = ?,
          gold = ?, copper = ?, conditions_json = ?, condition_meta_json = ?, resources_json = ?, equipment_json = ?, hit_dice_json = ?,
          spellcasting_json = ?, wild_shape_json = ?, pets_json = ?, foretold_json = ?, omen = ?, exhaustion = ?, death_saves_json = ?, concentrating_on = ?, concentration_rounds = ?,
          feats_json = ?, features_json = ?, subclass = ?,
          classes_json = ?, hit_dice_pools_json = ?,
          portrait_json = ?, notes = ?, backstory = ?, hopes = ?, persona_json = ?, feat_choices_json = ?, extra_feats_json = ?, updated_at = ?
        WHERE id = ?
      `,
    )
    .run(
      next.name,
      next.race,
      next.class,
      next.background,
      next.alignment,
      next.speed,
      JSON.stringify(next.abilities),
      JSON.stringify(next.proficiencies),
      // Never above the maximum the character really has: exhaustion level 4
      // halves it for as long as it lasts (dm/condition-logic.ts).
      Math.min(next.currentHp, effectiveMaxHp(next)),
      next.tempHp,
      next.maxHp,
      next.ac,
      next.acOverride ? 1 : 0,
      next.xp,
      next.level,
      next.gold,
      next.copper,
      JSON.stringify(kept.conditions),
      JSON.stringify(kept.meta),
      JSON.stringify(next.resources),
      JSON.stringify(next.equipment),
      JSON.stringify(next.hitDice),
      JSON.stringify(normalizeSpellcasting(next.spellcasting)),
      next.wildShape ? JSON.stringify(next.wildShape) : null,
      next.pets.length ? JSON.stringify(next.pets) : null,
      next.foretold?.length ? JSON.stringify(next.foretold) : null,
      next.omen ?? null,
      next.exhaustion,
      next.deathSaves ? JSON.stringify(next.deathSaves) : null,
      next.concentratingOn,
      next.concentratingOn ? (next.concentrationRounds ?? null) : null,
      JSON.stringify(next.feats),
      JSON.stringify(next.features),
      next.subclass,
      next.classes.length ? JSON.stringify(next.classes) : null,
      next.hitDicePools?.length ? JSON.stringify(next.hitDicePools) : null,
      next.portrait ? JSON.stringify(next.portrait) : null,
      next.notes,
      next.backstory,
      next.hopes ?? "",
      personaJson(next.persona),
      featChoicesJson(next.featChoices),
      extraFeatsJson(next.extraFeats),
      nowIso(),
      sheetId,
    );
  touchCampaign(existing.campaignId);
  // The minute apart ran out, or the warlock died: the pact weapon is gone
  // from wherever it lies (mt-srd-pact.ts).
  if (pactStrays) {
    vanishStrays(existing.campaignId, sheetId);
  }
  // A creature bound here, or fallen, is kept in its player's sanctuary
  // (src/lib/db/sanctuary.ts): this is the one writer of a sheet's pets.
  if (patch.pets !== undefined) {
    noteSheetPets(existing, existing.pets, next.pets);
  }

  return getSheetById(sheetId);
}
