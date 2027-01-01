// Schema step 5 (src/lib/db/schema/index.ts): the columns effects, fights,
// rolls, lore, realms, npcs, relationships and library characters gained after
// their tables were first made.
import type { SqliteDatabase } from "@/lib/db/driver";
import { columnAdder } from "@/lib/db/schema/columns";

export function addPlayColumns(db: SqliteDatabase) {
  const addColumns = columnAdder(db);

  addColumns("active_effects", [
    // An effect that reaches around its target (Aura of Protection, Spirit
    // Guardians): radius in feet and a tone for the ring the board draws.
    // Null for the ordinary effect that touches one creature.
    ["aura_json", `TEXT`],
    // Whose turn it was in the fight when it began, and the rounds counted
    // toward its next minute (src/lib/dm/effects-logic.ts tickRound).
    ["anchor_id", `TEXT`],
    ["anchor_rounds", `INTEGER NOT NULL DEFAULT 0`],
    // A god's blessing or curse: its own player and the GM read it, the rest
    // of the table does not (src/lib/dm/effects-logic.ts ownerOnly).
    ["owner_only", `INTEGER NOT NULL DEFAULT 0`],
  ]);

  addColumns("encounters", [
    // The world clock's instant (minutes) the fight ended at: a foe who comes
    // back to a later fight has had the time since to come to and to rest
    // (issue #667, src/lib/dm/foe-return.ts). NULL while it runs.
    ["ended_instant", `INTEGER`],
    // How the fight ended in the story's words, as end_encounter's reason
    // gave it ("the rite sealed it beneath the chapel"). The call took the
    // words and kept none of them, so a foe left alive at a victory read as
    // nothing at all in the record (arc run 2026-12-26, F209).
    ["end_reason", `TEXT NOT NULL DEFAULT ''`],
    // Where the party stood as the board was laid (locations.id), so a fight
    // can still be told by its place once the party has moved on. NULL on a
    // row from before it was kept, and at a table with no place on record.
    ["location_id", `TEXT`],
    // Legendary pools per enemy and the lair flag (docs/vtt-parity-
    // implementation-plan.md 4.1), and the after-the-fight card (4.2).
    ["legendary_json", `TEXT NOT NULL DEFAULT '{}'`],
    ["summary_json", `TEXT`],
    // Who attacked whom this round, as {round, pairs: {attackerRef:
    // [targetRef]}}, so every client can draw the same hairlines. Read only
    // while the round matches, so it never needs clearing.
    ["targets_json", `TEXT NOT NULL DEFAULT '{}'`],
    // What each enemy has been declared to do next, as {round, byActor:
    // {enemyId: {verb, targetRef, expected}}} (docs/visual-overhaul-plan.md
    // 5.6). Read only while the round matches, so it never needs clearing.
    ["intents_json", `TEXT NOT NULL DEFAULT '{}'`],
    // Which side each combatant not on its kind's default side fights on, as
    // {combatantId: "party" | "foe"} (issue 503, src/lib/dm/combat-sides-logic.ts):
    // a companion turned on the party, a summon whose maker lost it. Written
    // only by setEncounterSides, never by saveEncounter, so a handler holding
    // a stale Encounter cannot put a turncoat back.
    ["sides_json", `TEXT NOT NULL DEFAULT '{}'`],
    // The characters start_encounter left out of this fight, by sheet id
    // (issue 740, src/lib/dm/fight-away-logic.ts). On the fight's own row, so
    // it ends and reverts with the fight. Written only by setEncounterAway,
    // never by saveEncounter, so a handler holding a stale Encounter cannot
    // send back someone who has arrived.
    ["away_ids_json", `TEXT NOT NULL DEFAULT '[]'`],
    // A prepared fight's notes, copied when the fight was deployed (issue
    // 1500, src/lib/dm/template-apply.ts), for the storyteller's game state
    // while the fight is on. On the fight's own row, so it ends and reverts
    // with the fight, and a note edited in the workshop since does not
    // change a fight already running. Read and written only by
    // getEncounterNote and setEncounterNote: it is never part of the
    // Encounter a client's view is drawn from.
    ["prepared_note", `TEXT NOT NULL DEFAULT ''`],
    // What the party has read of who leads the enemy side (issue 1501, step
    // 5, src/lib/dm/leader-logic.ts): '' for nothing yet, the id of the
    // creature they found to lead it, or '-' and how many were in sight once
    // they read the side and nobody leads it. On the fight's own row, so it ends and reverts with
    // the fight. Read and written only by getEncounterLeaderRead and
    // setEncounterLeaderRead, never by saveEncounter, so a handler holding a
    // stale Encounter cannot take back what a hero found.
    ["leader_read", `TEXT NOT NULL DEFAULT ''`],
    // How the enemy side is led, as its prepared fight said (issue 1500,
    // step 4, src/lib/dm/lead-ways-logic.ts): JSON, or '' for a fight that
    // says nothing. Copied when the fight was deployed, as its notes are, so
    // a plan edited in the workshop since does not change a fight already
    // running. Read and written only by getEncounterLeadWays and
    // setEncounterLeadWays; no client's view and no prompt carries it.
    ["lead_ways", `TEXT NOT NULL DEFAULT ''`],
    // Whose fight it is, where its prepared fight named a faction or a
    // culture that says how it fights (issue 1500, src/lib/dm/
    // fight-prep-logic.ts): the name and the text as JSON, or '' for a fight
    // that names none. Copied when the fight was deployed, as its notes are,
    // and for the same reasons on the fight's own row. Read and written only
    // by getEncounterSource and setEncounterSource; no client's view carries
    // it, and the prompt only as the one text of prep.
    ["prepared_source", `TEXT NOT NULL DEFAULT ''`],
    // Once-a-turn and once-a-round marks of features off the turn budget
    // (Grim Harvest, Keeper of Souls, Form of the Beast's bite), as
    // {key: stamp} (src/lib/dm/turn-marks.ts). In the database, so a restart
    // remembers them; on the fight's own row, so they revert with it. Written
    // only there, never by saveEncounter.
    ["turn_marks_json", `TEXT NOT NULL DEFAULT '{}'`],
    // The action economy of whichever combatant is currently acting: action,
    // bonus action, reaction, attacks made, and movement spent. Rebuilt from
    // scratch whenever the initiative pointer moves, so it never needs a
    // migration of its own (src/lib/dm/action-budget.ts).
    ["turn_budget_json", `TEXT`],
    // Combatants who were surprised when the fight began; they lose their
    // first turn. Cleared once round 1 is over.
    ["surprised_ids_json", `TEXT NOT NULL DEFAULT '[]'`],
    // Enemy ids that have spent their reaction this round (opportunity
    // attacks); emptied when the round wraps.
    ["reactions_used_json", `TEXT NOT NULL DEFAULT '[]'`],
    // Rounds of ammunition each character has spent in this fight, keyed
    // "<characterId>|<inventory line>". Only written when the `ammunition`
    // variant rule is on, and read once at end_encounter to hand half of it
    // back (PHB). Per encounter rather than per turn because that is the
    // span the recovery rule is written against.
    ["ammo_spent_json", `TEXT NOT NULL DEFAULT '{}'`],
    // 'fight' or 'scene'. A scene is a tactical map with nobody to fight:
    // the party's tokens on a board so the table can point at where everyone
    // is standing. It is an encounters row because that is what battle_maps
    // hang off, and it is marked here rather than inferred from "no enemies"
    // because getActiveEncounter must keep meaning "a fight is running" for
    // the seventy-odd places that ask it. Scenes are fetched by name instead
    // (getActiveScene), so no combat rule ever sees one.
    ["kind", `TEXT NOT NULL DEFAULT 'fight'`],
    // The turn under way (turnKey, with the enemies' pass before it as a turn
    // of its own) and the instant in ms it began. Written by saveEncounter
    // only when the key changes, so every screen counts a turn timer from the
    // same moment and a reload does not restart it (src/lib/dm/table-timer-logic.ts).
    ["turn_key", `TEXT`],
    ["turn_since", `INTEGER`],
  ]);

  // The binder (docs/workshop-parity-audit.md phase 14). A lore entry is
  // party-visible by default, as it always was; 'dm' keeps it as the DM's
  // secret. An image makes a party-visible entry a handout.
  addColumns("lore_entries", [
    ["visibility", `TEXT NOT NULL DEFAULT 'party'`],
    ["image_path", `TEXT NOT NULL DEFAULT ''`],
    // Who an entry was written for, a PDF that rides with it, and how it is
    // dressed (docs/vtt-parity-implementation-plan.md sections 5.1 to 5.6).
    ["audience_json", `TEXT`],
    ["attachment_path", `TEXT NOT NULL DEFAULT ''`],
    ["style", `TEXT NOT NULL DEFAULT 'plain'`],
  ]);
  // Results already drawn from a table that draws without replacement, and
  // whether it does (src/lib/dm/roll-table-logic.ts).
  addColumns("roll_tables", [
    ["drawn_json", `TEXT NOT NULL DEFAULT '[]'`],
    ["no_replacement", `INTEGER NOT NULL DEFAULT 0`],
    // Where the rows came from, as a homebrew entry keeps it
    // (src/lib/provenance/provenance-logic.ts): JSON, '' for a table written
    // here. A model's part is never cleared (src/lib/db/roll-tables.ts).
    ["provenance", `TEXT NOT NULL DEFAULT ''`],
  ]);

  // The scene layer (docs/workshop-parity-audit.md phase 13): labels on
  // tiles, door states, patches of light, a picture only the DM sees. Each
  // is a JSON column validated by src/lib/battlemap/scene.ts; the engine
  // reads none of them directly, because the rim resolves locked and secret
  // doors into the terrain string it hands out.
  addColumns("battle_maps", [
    ["labels_json", `TEXT NOT NULL DEFAULT '[]'`],
    ["doors_json", `TEXT NOT NULL DEFAULT '{}'`],
    ["zones_json", `TEXT NOT NULL DEFAULT '[]'`],
    ["overlay_path", `TEXT NOT NULL DEFAULT ''`],
  ]);
  addColumns("prepared_maps", [
    ["labels_json", `TEXT NOT NULL DEFAULT '[]'`],
    // Furniture and bystanders placed with the map, copied onto the board as
    // npc and prop tokens at deploy. Never pcs or enemies: those belong to
    // the fight (docs/workshop-plan.md phase 4).
    ["props_json", `TEXT NOT NULL DEFAULT '[]'`],
    ["doors_json", `TEXT NOT NULL DEFAULT '{}'`],
    ["zones_json", `TEXT NOT NULL DEFAULT '[]'`],
    ["overlay_path", `TEXT NOT NULL DEFAULT ''`],
    // The sound the place makes: cue ids for the bed and the music, played
    // when the map goes on the table.
    ["ambience_json", `TEXT NOT NULL DEFAULT '{}'`],
  ]);
  // Where each enemy starts, who is hidden, hit point and name overrides,
  // and what the fight is worth (src/lib/dm/encounter-template-logic.ts).
  addColumns("encounter_templates", [["extras_json", `TEXT NOT NULL DEFAULT '{}'`]]);
  // The party lead of an AI-narrated table cued this fight for the
  // storyteller to run when the scene reaches it (src/lib/dm/prepared-
  // encounter-tool.ts, #154). Play state: a copy never carries it.
  addColumns("encounter_templates", [["cued", `INTEGER NOT NULL DEFAULT 0`]]);
  // The moment a test of this fight was saved to start from (issue 685,
  // src/lib/workshop/fight-setup-logic.ts): the foes' state wherever it is
  // deployed, and on a test table the party's, the order and the dice. Empty
  // for a fight with none.
  addColumns("encounter_templates", [["setup_json", `TEXT NOT NULL DEFAULT ''`]]);
  // What an arrow on the storyboard means, keyed by the card it points at:
  // one route of several, or a scene that only happens if something holds
  // (src/lib/workshop/board.ts). An arrow with no entry is the plain "then
  // this", which is every arrow drawn before routes existed (#157).
  addColumns("workshop_beats", [["routes_json", `TEXT NOT NULL DEFAULT '{}'`]]);
  // The shared workshop a chapter workshop draws its recurring cast, places,
  // maps and fights from (src/lib/db/workshop-common.ts, #159). '' for none.
  addColumns("campaigns", [["common_workshop_id", `TEXT NOT NULL DEFAULT ''`]]);
  // The secret of this campaign's own WorldForge a hidden prep card uses, as
  // its board card did (src/lib/db/card-secrets.ts). '' for a card of its own.
  addColumns("campaign_prep_cards", [["secret_id", `TEXT NOT NULL DEFAULT ''`]]);

  addColumns("encounter_enemies", [
    // Server-tracked enemy conditions (prone, poisoned, ...), applied via
    // set_enemy_condition / clear_enemy_condition.
    ["conditions_json", `TEXT NOT NULL DEFAULT '[]'`],
    // Duration/save-ends metadata keyed by condition name; ticked at round
    // wrap (src/lib/dm/condition-tick.ts).
    ["condition_meta_json", `TEXT NOT NULL DEFAULT '{}'`],
    // Spell this enemy is concentrating on (best-effort: recorded when the
    // model casts through the tools with casterEnemyId); damage forces the
    // CON save and a break clears the spell's conditions
    // (src/lib/dm/enemy-damage.ts).
    ["concentration", `TEXT`],
    // Rounds the enemy's concentration has left (the spell's duration);
    // NULL = no clock (src/lib/dm/concentration-clock.ts).
    ["concentration_rounds", `INTEGER`],
    // Issue #667: a foe hurt or knocked out in one fight came into the next
    // at full hit points, because nothing tied the two rows together. The
    // Cast NPC this enemy is ('' for a bestiary creature), and the row of
    // the earlier fight it came back from ('' for one that arrived fresh)
    // (src/lib/dm/foe-return.ts).
    ["npc_id", `TEXT NOT NULL DEFAULT ''`],
    ["carried_from", `TEXT NOT NULL DEFAULT ''`],
    // Who a nameless foe is as start_encounter told it (an SRD race id and a
    // gender, '' for unspecified), so an elf bandit draws the elf bandit
    // plate (src/lib/placeholders.ts). A Cast NPC's own record wins.
    ["race", `TEXT NOT NULL DEFAULT ''`],
    ["gender", `TEXT NOT NULL DEFAULT ''`],
    // 1 once the table has seen what a disguised creature really is (The
    // Good Doctor is a werewolf): its token draws the creature it fights as
    // from then on (reveal_enemy, src/lib/dm/reveal-tools.ts).
    ["revealed", `INTEGER NOT NULL DEFAULT 0`],
    // The enemy row this one rides ('' on foot): a goblin on a wolf is two
    // rows, and the rider's names its mount (issue 1055,
    // src/lib/dm/enemy-riders.ts).
    ["rides_enemy_id", `TEXT NOT NULL DEFAULT ''`],
    // On a mount's own row: the rider steering it as a controlled mount,
    // which takes no turn of its own (issue 1055, ruling 2). '+' once that
    // rider is off it and its place in the order is still to be made.
    ["led_by_enemy_id", `TEXT NOT NULL DEFAULT ''`],
    // 1 once its nerve has broken in this fight (issue 1501,
    // src/lib/dm/morale.ts): it runs or yields from then on. A column of its
    // own, written alone, so a handler holding the fight or the creature as
    // it read them before the blow cannot write the old answer back.
    ["broken", `INTEGER NOT NULL DEFAULT 0`],
    // 1 once a rally has reached it in this fight (issue 1501, step 3,
    // src/lib/dm/rally.ts): "a creature can be rallied once in a fight",
    // whether the rally turned it back or not. Beside `broken` and written
    // alone for the same reason.
    ["rallied", `INTEGER NOT NULL DEFAULT 0`],
    // The prepared fight it came from names it the side's leader (issue 1501,
    // ruling 3: "the creature with the highest challenge rating in the group,
    // unless a prepared fight names one"; src/lib/dm/template-apply.ts).
    ["leads", `INTEGER NOT NULL DEFAULT 0`],
    // Its job in its side, from the usual company its prepared fight was
    // filled from (issue 1500, part 2; src/lib/dm/template-apply.ts): one of
    // src/lib/worldforge/company.ts COMPANY_JOBS, or '' for none.
    ["company_job", `TEXT NOT NULL DEFAULT ''`],
    // Who killed it, and with what: {"kind", "ref", "with"} as the blow that
    // did it landed (src/lib/db/encounters.ts patchEnemyHp), or ''. What a
    // summary, an act's ending or a recorded deed says of a kill is read
    // against it (src/lib/dm/recap-record.ts).
    ["felled_by", `TEXT NOT NULL DEFAULT ''`],
  ]);
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_encounter_enemies_npc ON encounter_enemies(campaign_id, npc_id);
    CREATE INDEX IF NOT EXISTS idx_encounter_enemies_carried ON encounter_enemies(carried_from);
  `);

  addColumns("pending_rolls", [
    // Damage rolls aimed at an enemy: the server applies the result to this
    // enemy the moment the roll resolves (src/lib/dm/enemy-damage.ts).
    ["target_enemy_id", `TEXT`],
    // Server summary of what the resolved roll already did (damage applied,
    // initiative locked); surfaced to the model when the parked turn resumes.
    ["combat_note", `TEXT`],
    // Parked pc_attack to-hit rolls: the adjudication context (target enemy,
    // AC, damage expressions) the server needs when the d20 is submitted
    // (src/lib/dm/pc-attack.ts).
    ["attack_json", `TEXT`],
    // Who may read the roll once it lands (rolls.visibility): a person's
    // screen survives the roll being parked for real dice or a held roll.
    ["visibility", `TEXT NOT NULL DEFAULT 'public'`],
    // What the roll this card becomes says of itself as fields (rolls.parts_json
    // below), kept while the card waits. NULL: a card dealt before the column,
    // whose roll is stored without parts and read by its words.
    ["parts_json", `TEXT`],
  ]);

  addColumns("rolls", [
    // Enemy a damage roll was server-applied to, and the applied flag; the
    // damage_enemy double-apply guard checks both.
    ["target_enemy_id", `TEXT`],
    ["applied", `INTEGER NOT NULL DEFAULT 0`],
    // Campaign seq at insert time, stamped going forward so chapter rewind
    // can delete by position; NULL rows fall back to created_at.
    ["seq", `INTEGER`],
    // Who may see the result: everyone ('public'), the DM alone ('dm'), the
    // table knowing a roll happened but not what it came up ('blind'), or
    // the roller and the DM ('self'). A human DM's answer to the screen they
    // would otherwise be hiding dice behind (src/lib/dm/viewer.ts).
    ["visibility", `TEXT NOT NULL DEFAULT 'public'`],
    // Who made an attack or damage roll, by name as they were when it was
    // rolled (src/lib/db/rolls.ts RollAttacker). character_id is the PC the
    // roll concerns, which for an enemy's attack is its target, so it cannot
    // say who rolled. A roll nobody made (a fall, a trap) names its source
    // here. NULL: a roll that is neither an attack nor damage, or one stored
    // before the column.
    ["attacker_json", `TEXT`],
    // What a rule reads back from a roll, as fields beside its sentence
    // (src/lib/roll-parts.ts, issue #1064): the weapon, the skill or ability,
    // what a save was for, whether the dice were the player's own. NULL: a
    // roll stored before the column, or landed from a card dealt before it
    // (pending_rolls.parts_json above), read by its words. Every other roll
    // has its parts, '{}' where it has none to name.
    ["parts_json", `TEXT`],
  ]);

  addColumns("campaign_notes", [
    // 'dm' marks a note the AI DM suggested via write_campaign_note; the FK
    // on author_user_id forces those rows to carry the campaign owner's id,
    // so this flag is what distinguishes them in the UI.
    ["author_kind", `TEXT NOT NULL DEFAULT 'user'`],
    // Embedding of title+body for search_lore; NULL until indexed.
    ["embedding", `BLOB`],
  ]);

  addColumns("dm_whispers", [
    // 'to_player' = DM-sent (send_whisper); 'to_dm' = player-sent private
    // message the DM consumes on its next turn.
    ["direction", `TEXT NOT NULL DEFAULT 'to_player'`],
    // For 'to_dm' rows: the dm_turns.id that consumed this whisper. NULL
    // means pending; pending rows gate the per-player send cap and keep a
    // coalesced follow-up turn from skipping as "nothing new".
    ["answered_turn_id", `TEXT`],
  ]);

  addColumns("sheet_audit", [
    // Full sheet snapshot taken before the mutation, so the party lead can
    // undo it. Rows from before undo support keep NULL and are not undoable.
    ["before_json", `TEXT`],
    // The exact top-level sheet fields the mutation wrote.
    ["patch_json", `TEXT`],
    // Set once the lead undoes this entry: id of the compensating row.
    ["reverted_by", `TEXT`],
    ["reverted_at", `TEXT`],
  ]);

  addColumns("chapters", [
    // Embedding of the chapter summary, for phase-1 chapter picking
    // in semantic recall. NULL until the chapter is indexed.
    ["embedding", `BLOB`],
    // The in-world date the chapter closed on, for the timeline.
    ["clock_label", `TEXT NOT NULL DEFAULT ''`],
    // The clock's moment it closed on, in minutes (src/lib/dm/calendar.ts
    // Instant): what places the chapter among the world's years
    // (src/lib/worldforge/chapter-dates.ts). NULL on a chapter closed
    // before it was kept, which no label can be read back into a moment.
    ["clock_instant", `INTEGER`],
  ]);

  addColumns("world_facts", [
    // Tracked NPC names present when this fact was established
    // (src/lib/dm/witness-logic.ts). known_by scopes which PLAYERS may read
    // a fact; this is the other half, scoping which NPCs have an on-screen
    // reason to know it, so a shopkeeper across town cannot cite a secret
    // struck in a cellar. Empty means "not tracked", which is deliberately
    // read as ambient rather than secret: facts recorded before this column
    // existed must not make every NPC abruptly amnesiac.
    ["witnessed_by", `TEXT NOT NULL DEFAULT '[]'`],
  ]);

  addColumns("scene_chunks", [
    // How memorable this span was, 1-5, scored from what the server actually
    // recorded over its seq range (src/lib/dm/importance-logic.ts): deaths,
    // milestones, closed beats, relationship shifts. Feeds recall as a third
    // ranking so a shopping trip stops competing with a character's death on
    // similarity alone. 3 = the neutral default, which is also what rows
    // indexed before this column existed keep.
    ["importance", `INTEGER NOT NULL DEFAULT 3`],
    // Tracked NPC names appearing in this span, so recall can say who was
    // actually there for the moment it returns.
    ["witnesses_json", `TEXT NOT NULL DEFAULT '[]'`],
  ]);

  addColumns("rule_chunks", [
    // Comma-separated words that admit this chunk outright when they appear
    // in the turn's query, instead of it competing for a retrieval slot
    // (src/lib/dm/rules-activation-logic.ts). Empty means ordinary retrieval.
    ["trigger_keywords", `TEXT NOT NULL DEFAULT ''`],
    // 'house' for the house-rules text; a lore entry id for the pages of a
    // PDF attached to an entry tagged rules (section 5.3).
    ["source", `TEXT NOT NULL DEFAULT 'house'`],
  ]);

  addColumns("battle_maps", [
    // Cosmetic art drawn under the grid (src/lib/battlemap/backdrop.ts).
    // Nothing mechanical reads it: the terrain string is still the only
    // thing pathfinding, sight and cover consult, and the studio says so.
    // Empty means the map is drawn from its terrain alone, which is what
    // every map made before this column does.
    ["backdrop_path", `TEXT NOT NULL DEFAULT ''`],
    // {offsetX, offsetY, scale, opacity}: how the picture sits over the
    // grid, so an imported image can be pulled into register with the walls.
    ["backdrop_transform_json", `TEXT NOT NULL DEFAULT '{}'`],
  ]);

  addColumns("overworld_maps", [
    // Where the party is standing on the region map, as {"x":n,"y":n}. Empty
    // until a DM places them: locations.is_current has always been the proxy,
    // and it still is, because a party between two places has no location.
    ["party_xy_json", `TEXT NOT NULL DEFAULT ''`],
    // The five dials the terrain was generated under
    // (src/lib/overworld/logic.ts). Empty means the defaults, which is why
    // every map made before this column keeps rerolling the way it did.
    ["params_json", `TEXT NOT NULL DEFAULT ''`],
    // The DM's own notes on the region: what lies beyond the edge, which
    // roads are watched. Never sent to a player.
    ["notes", `TEXT NOT NULL DEFAULT ''`],
    // Roads, rivers and borders as point lists, and the words written over
    // the map (src/lib/overworld/features.ts). World facts, not secrets:
    // every member sees them.
    ["paths_json", `TEXT NOT NULL DEFAULT '[]'`],
    ["labels_json", `TEXT NOT NULL DEFAULT '[]'`],
    // Whose land is whose: the kingdoms and one character per tile
    // (src/lib/overworld/kingdoms.ts, issue 1590). Empty for a map with none.
    ["kingdoms_json", `TEXT NOT NULL DEFAULT ''`],
    // A picture the DM drew or imported, shown in place of the tiles. The
    // tiles stay underneath it and still decide where a place may land.
    ["backdrop_path", `TEXT NOT NULL DEFAULT ''`],
  ]);

  // What belongs to one realm of a campaign that spans several (issue 1352,
  // src/lib/realms/realm-logic.ts). '' is world-wide, which every row made
  // before realms is: a fact, a lore entry, a quest or a calendar event
  // tagged with a realm reaches the GM only while the party is there.
  // A faction's territory is the realms it holds ('[]' for none named).
  // A realm's own world pack, when it is not the campaign's.
  addColumns("lore_entries", [["realm_id", `TEXT NOT NULL DEFAULT ''`]]);
  // What goes first when the storyteller's lore block runs out of room:
  // 1 keep, 0 normal, -1 spare (src/lib/dm/lore-keys-logic.ts).
  addColumns("lore_entries", [["priority", `INTEGER NOT NULL DEFAULT 0`]]);
  addColumns("world_facts", [["realm_id", `TEXT NOT NULL DEFAULT ''`]]);
  addColumns("quests", [["realm_id", `TEXT NOT NULL DEFAULT ''`]]);
  // What a quest pays and what of it is paid (src/lib/dm/quest-reward-logic.ts
  // QuestReward), '' for one that promised nothing.
  addColumns("quests", [["reward_json", `TEXT NOT NULL DEFAULT ''`]]);
  addColumns("calendar_events", [["realm_id", `TEXT NOT NULL DEFAULT ''`]]);
  addColumns("factions", [["realm_ids_json", `TEXT NOT NULL DEFAULT '[]'`]]);
  // Ranks and gods (src/lib/dm/faction-ranks-logic.ts): a faction's kind
  // ('faction', or 'deity' for a god whose standing is each worshipper's
  // own), the ranks its standing earns, and the deeds it holds dear and
  // abhors.
  addColumns("factions", [
    ["kind", `TEXT NOT NULL DEFAULT 'faction'`],
    ["ranks_json", `TEXT NOT NULL DEFAULT '[]'`],
    ["values_json", `TEXT NOT NULL DEFAULT '{}'`],
    // The party has not heard of it yet (src/lib/dm/factions-heard.ts).
    ["hidden", `INTEGER NOT NULL DEFAULT 0`],
    // How far it reaches (src/lib/dm/faction-logic.ts FACTION_REACHES); ''
    // while nobody has said.
    ["reach", `TEXT NOT NULL DEFAULT ''`],
  ]);
  addColumns("realms", [["pack_id", `TEXT NOT NULL DEFAULT ''`]]);
  // Every realm's own map mirrors overworld_maps above.
  addColumns("realms", [["kingdoms_json", `TEXT NOT NULL DEFAULT ''`]]);

  // The living world (src/lib/world/place-state-logic.ts): what has happened
  // to a place (held by a faction, besieged, razed, ruined, plagued,
  // abandoned) and the states it had before, each marked heard when the
  // party knows it. '' is a place at peace. On the place's own row, so a
  // turn revert, a chapter rewind and a copy of the campaign carry it.
  addColumns("locations", [
    ["state_json", `TEXT NOT NULL DEFAULT ''`],
    ["state_history_json", `TEXT NOT NULL DEFAULT '[]'`],
  ]);
  // Word around town (src/lib/world/news-logic.ts): a fact the world wrote as
  // news (an arc's rung, an NPC's deed, a faction's move, a place changing
  // hands), which the party hears on arriving somewhere word has reached,
  // and when it heard it. The world's off-screen lines written before this
  // column were news too, and are marked so once.
  const factsHadNews = (db.prepare(`PRAGMA table_info(world_facts)`).all() as Array<{ name: string }>).some((column) => column.name === "news");
  addColumns("world_facts", [
    ["news", `INTEGER NOT NULL DEFAULT 0`],
    ["heard_at", `TEXT NOT NULL DEFAULT ''`],
  ]);
  if (!factsHadNews) {
    db.prepare(
      `UPDATE world_facts SET news = 1
       WHERE source = 'simulation' AND known_by IN ('dm', 'party')
         AND (fact LIKE 'Off-screen, "%' OR fact LIKE 'Off-screen, % achieved what they were working toward:%'
              OR fact LIKE 'Off-screen, % outmaneuvered %' OR fact LIKE '% gained ground toward: %'
              OR fact LIKE '% suffered a setback in: %' OR fact LIKE '% grew stronger as "%')`,
    ).run();
  }
  // What a progress clock does to a place when it fills
  // (src/lib/story/clocks-logic.ts ClockPlaceEffect): '' for nothing.
  addColumns("story_clocks", [["place_effect_json", `TEXT NOT NULL DEFAULT ''`]]);

  addColumns("npcs", [
    // Their own voice for read-aloud (docs/vtt-parity-implementation-plan.md
    // 8.2): { voiceId, speed }. NULL reads in the narrator's voice.
    ["voice_json", `TEXT`],
    // The faction they belong to (docs/vtt-parity-implementation-plan.md
    // section 6); '' for none.
    ["faction_id", `TEXT NOT NULL DEFAULT ''`],
    // The stat block they fight with: a monster reference start_encounter
    // resolves ("veteran", "homebrew:<id>"); '' for none.
    ["stat_block", `TEXT NOT NULL DEFAULT ''`],
    // Other spellings this NPC has been called, e.g. ["Marla", "Captain
    // Marla"] on the row named "Marla Venn" (src/lib/dm/entity-logic.ts).
    // Merging records the variant here instead of rewriting campaign_messages:
    // past narration keeps the words it was written with, and the lexical
    // retriever still matches them because aliases ride along in the
    // searchable text.
    ["aliases_json", `TEXT NOT NULL DEFAULT '[]'`],
    // NPC agency (src/lib/dm/npc-logic.ts): six -3..+3 personality axes
    // (drive/diligence/boldness/warmth/empathy/composure), empty = untracked.
    ["personality_json", `TEXT NOT NULL DEFAULT ''`],
    // {scene?, session?: {text, progress, target}, ambition?}; the session
    // goal advances via background dice at chapter close.
    ["goals_json", `TEXT NOT NULL DEFAULT ''`],
    // Directed NPC-to-NPC edges: [{npcName, score -3..3, note?}].
    ["relations_json", `TEXT NOT NULL DEFAULT '[]'`],
    // SUPERSEDED by the relationships table: the old per-character meter,
    // [{characterId, score -3..3}]. The backfill below folds every row into
    // an approval score; nothing reads or writes this column afterward. The
    // column stays so an older build could still open the database.
    ["bonds_json", `TEXT NOT NULL DEFAULT '[]'`],
    // {ignored, engaged} chapter counters; being ignored cools an NPC.
    ["pressure_json", `TEXT NOT NULL DEFAULT ''`],
    // Link to the story arc's cast entry (ArcNpc id) when name-matched.
    ["arc_cast_id", `TEXT NOT NULL DEFAULT ''`],
    // Rostered out of the prompt after enough quiet chapters
    // (src/lib/dm/npc-archive-logic.ts). Never deleted: naming the NPC
    // restores them, so this is a visibility flag rather than a lifecycle.
    ["archived", `INTEGER NOT NULL DEFAULT 0`],
    // A face, as a /uploads/ path written by /api/upload or rendered by the
    // media queue (src/lib/portrait.ts). A bare path rather than the
    // attachment JSON character sheets use, because an NPC portrait has no
    // filename or type worth keeping: it is only ever shown.
    ["portrait_url", `TEXT NOT NULL DEFAULT ''`],
    // What they do: a role id from the cast editor's picker ("merchant",
    // "cyberpunk-fixer") or free text. Picks the placeholder face before a
    // portrait exists (src/lib/placeholders.ts) and is shown on the cast
    // list; no rule reads it.
    ["role", `TEXT NOT NULL DEFAULT ''`],
    // One of the builder's genders or '' (src/lib/gender.ts): what the voice
    // cast and the speech reader's pronouns read, never their prose.
    ["gender", `TEXT NOT NULL DEFAULT ''`],
    // An SRD race id or '' (src/lib/npc-race.ts): which race's face they
    // draw before a portrait exists. No rule reads it.
    ["race", `TEXT NOT NULL DEFAULT ''`],
    // Who they are drawn to (src/lib/attraction.ts, issue 501): {genders,
    // note}, '' = undecided. The DM's set_npc writes it once.
    ["attraction_json", `TEXT NOT NULL DEFAULT ''`],
    // The lasting AI companion this row is the person behind (#503 Phase
    // 0.1): their personality axes, kept when the sheet is dismissed so a
    // deed still weighs by who they are. '' for every ordinary NPC.
    ["companion_sheet_id", `TEXT NOT NULL DEFAULT ''`],
    // The name their stand-in face was picked from (src/lib/placeholders.ts
    // npcFaceSeed), written when they are first renamed: '' while it is
    // still their name. Kept so a rename never swaps the face the table
    // knows, and so an existing campaign keeps every face it shows today.
    ["face_seed", `TEXT NOT NULL DEFAULT ''`],
  ]);

  addColumns("relationships", [
    // NPC advances (src/lib/dm/advance-logic.ts, issue 501), counted in the
    // campaign's AI turns (campaigns.ai_turns): the turn an open window
    // closes, and the turn before which this pair does not roll again.
    // 0 = none.
    ["advance_ready_until", `INTEGER NOT NULL DEFAULT 0`],
    ["advance_cooldown_until", `INTEGER NOT NULL DEFAULT 0`],
  ]);

  addColumns("relationships", [
    // An NPC's act toward this character (src/lib/dm/scheme-logic.ts, issue
    // 501): {motive, shown, started, exposedTo, revealed}, '' = none. A
    // storyteller secret: only the AI and a person running the table read
    // the motive and the true meter (src/lib/dm/viewer.ts).
    ["pretense_json", `TEXT NOT NULL DEFAULT ''`],
  ]);

  // A romantic step asked mid-fight, held for its answer after it (issue
  // 640, src/lib/db/romance-held.ts): {to, note, source, heldAt,
  // releasedAt}, '' = none. On the bond's row, so a rewind restores it with
  // the bond.
  addColumns("relationships", [["held_step_json", `TEXT NOT NULL DEFAULT ''`]]);

  // What wrongs cost a bond and no amends has repaired yet (issue 642,
  // src/lib/dm/amends-logic.ts): an amends gives back at most this. A bond
  // from before it starts owing what its meter sits below neutral, the least
  // its history must have cost it.
  const relationshipsOwed = (db.prepare(`PRAGMA table_info(relationships)`).all() as Array<{ name: string }>).some((column) => column.name === "owed");
  addColumns("relationships", [["owed", `INTEGER NOT NULL DEFAULT 0`]]);
  if (!relationshipsOwed) {
    db.exec(`UPDATE relationships SET owed = MAX(0, -approval)`);
  }

  addColumns("relationships", [
    // A romance's pace (issue 643, src/lib/db/romance-pacing.ts): when its
    // last step was taken, the scenes the other side started, and the one
    // due now. '' = nothing recorded yet.
    ["pacing_json", `TEXT NOT NULL DEFAULT ''`],
  ]);

  addColumns("campaigns", [
    // AI turns finished at this table, the clock NPC advances count in
    // (issue 501). Bumped after every successful AI turn, whatever the
    // world-simulation setting says.
    ["ai_turns", `INTEGER NOT NULL DEFAULT 0`],
  ]);

  addColumns("campaigns", [
    // Where the narration of the place the party is in starts (move_party,
    // markSceneStart): what an improvised action may use is what the GM told
    // of this place (src/lib/dm/improvise.ts). 0 reads the whole story.
    ["scene_since_seq", `INTEGER NOT NULL DEFAULT 0`],
  ]);

  addColumns("campaigns", [
    // The campaign's Discord channel (src/lib/db/discord.ts): its webhook
    // address and how the last post went. The address is a password to the
    // channel, so it lives apart from settings_json and game_settings_json,
    // which reach the table, and CAMPAIGN_SELECT never reads it.
    ["discord_json", `TEXT NOT NULL DEFAULT ''`],
  ]);

  addColumns("library_characters", [
    // The workshop this sheet is a pregen for, or empty for a character of
    // the library's own. A pregen is an ordinary library character that a
    // workshop lists and a bundle carries (src/lib/workshop/bundle.ts).
    ["workshop_id", `TEXT NOT NULL DEFAULT ''`],
    // What this library entry is FOR: a character somebody plays, or an ally
    // the DM plays. Both are the same sheet and the same adaptation on the
    // way into a campaign (src/lib/characters/adapt.ts); what differs is
    // which door they come through, so this is a column rather than a table.
    //
    // No CHECK constraint: SQLite cannot add one by ALTER, and every reader
    // goes through normalizeCharacterRole, which treats anything that is not
    // literally 'companion' as a player character. That is also what makes
    // the upgrade safe, since every row written before this column existed
    // is one.
    ["role", `TEXT NOT NULL DEFAULT 'pc'`],
    // Whether the DM offers this pregen to the players of a table made from
    // its workshop (src/lib/db/pregen-offers.ts). 0 keeps it the owner's
    // alone, which is every pregen filed before the toggle existed.
    ["offered_to_table", `INTEGER NOT NULL DEFAULT 0`],
    // The DM's pregen this character is a player's copy of (taken from the
    // hero chooser's offered pregens, or a duplicate of such a copy), or ''
    // for every other character. It keeps one player per pregen per table
    // however the copy is seated again (src/lib/db/pregen-offers.ts).
    ["pregen_origin_id", `TEXT NOT NULL DEFAULT ''`],
    // A pregen the AI DM drafted for its workshop
    // (src/app/api/workshops/[workshopId]/pregens/draft), until the DM
    // edits it: the roster marks it "Drafted by the AI DM". 0 for every
    // other character, and for a draft once edited.
    ["ai_drafted", `INTEGER NOT NULL DEFAULT 0`],
  ]);
}
