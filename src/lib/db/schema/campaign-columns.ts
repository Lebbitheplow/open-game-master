// Schema step 3 (src/lib/db/schema/index.ts): the columns campaigns, their
// members, users, sheets, messages, turns and maps gained after their tables
// were first made, and the sheet backfills that go with them.
import { fileAnsweredRollCards } from "@/lib/db/answered-cards-backfill";
import type { SqliteDatabase } from "@/lib/db/driver";
import { backfillCompanionCommanders, backfillSheetFeatures } from "@/lib/db/schema/backfills";
import { columnAdder } from "@/lib/db/schema/columns";
import { backfillSheetResources } from "@/lib/db/sheet-resync";

export function addCampaignColumns(db: SqliteDatabase) {
  const addColumns = columnAdder(db);

  // A database that made the table before the seat was kept with it.
  addColumns("table_departures", [["seat_json", `TEXT`]]);

  // Where a bell row leads when it is pressed (a session's recap), a path on
  // this server; empty for the rows that lead nowhere.
  addColumns("notifications", [["href", `TEXT NOT NULL DEFAULT ''`]]);

  addColumns("campaign_members", [
    // Party-lead mute: the member stays at the table and can read, but the
    // server refuses their actions, asks and side chats until it is lifted.
    ["muted", `INTEGER NOT NULL DEFAULT 0`],
    // With several characters per player (docs/vtt-parity-implementation-plan.md
    // 11.3), the one they are playing right now. Empty means the first.
    ["active_character_id", `TEXT NOT NULL DEFAULT ''`],
  ]);

  addColumns("item_proposals", [
    // A trade between two players (11.2): who the offer is made to. Empty
    // for the DM's own offers.
    ["to_character_id", `TEXT NOT NULL DEFAULT ''`],
    // How settling it went, for the DM's next turn (issue 239): what
    // applying it left on the sheet, or "failed: <why>" when approval could
    // not apply and the row was closed as declined.
    ["outcome", `TEXT NOT NULL DEFAULT ''`],
  ]);

  addColumns("item_proposals", [
    // 1 = an offer only its own player may read and answer (issue 503 Phase
    // 7, a pact's approach): sent to that player's seat and a person running
    // the table, never to the rest, and never told to the table when it
    // settles (src/lib/table-delivery.ts).
    ["owner_only", `INTEGER NOT NULL DEFAULT 0`],
  ]);

  addColumns("npcs", [
    // The round a lasting companion last tried to recruit another into a
    // pact in (issue 503 Phase 5, src/lib/dm/pact-logic.ts recruitRound):
    // once per long rest. NULL = never.
    ["pact_tried_at", `INTEGER`],
  ]);

  addColumns("campaign_members", [
    // The language this member's menus are in and their browser asks for
    // (src/lib/story-language-logic.ts StoryReader), as their last page load
    // said: what tells which languages the story is translated into.
    ["reader_json", `TEXT`],
    // This member's own order for the Party panel's cards (issue 240): a
    // JSON list of sheet ids, first card first. Empty means the campaign's
    // own order. Display only; initiative and formation never read it.
    ["party_order_json", `TEXT NOT NULL DEFAULT ''`],
  ]);

  addColumns("campaigns", [
    // Game-facing settings (genre, dice policy, TTS, maps); settings_json
    // keeps holding the model/image StorySettings so the two never fight.
    ["game_settings_json", `TEXT NOT NULL DEFAULT '{}'`],
    // Secret story outline written by the AI story setup pass.
    ["dm_outline", `TEXT NOT NULL DEFAULT ''`],
    // Structured secret story arc (main beats + quest sub-arcs); supersedes
    // dm_outline in the prompt when present.
    ["story_arc_json", `TEXT NOT NULL DEFAULT ''`],
    // Turn/floor control: who may act right now.
    ["floor_json", `TEXT NOT NULL DEFAULT '{"mode":"open"}'`],
    // Guard so the resume recap is inserted at most once per idle gap.
    ["last_recap_seq", `INTEGER NOT NULL DEFAULT 0`],
    // Party lead: the player who can steer the story and fix stats when the
    // AI DM errs. Null means the campaign owner leads.
    ["party_lead_user_id", `TEXT`],
    // World-simulation counters and pending sparks (world-tick-logic.ts).
    ["world_tick_json", `TEXT NOT NULL DEFAULT ''`],
    // Lead-authored house rules; chunked into rule_chunks on save for
    // per-turn retrieval (src/lib/dm/rules-logic.ts).
    ["house_rules_text", `TEXT NOT NULL DEFAULT ''`],
    // Human-DM mode: the member running the game, and an optional co-DM with
    // the same in-game powers. NULL on both means the AI runs it, which is
    // why every existing campaign keeps behaving exactly as before. The seat
    // lives on the row rather than in game_settings_json because auth checks
    // and party-slot counting read it on nearly every request.
    // Powers and visibility derive from these in src/lib/dm/viewer.ts.
    ["human_dm_user_id", `TEXT`],
    ["assistant_dm_user_id", `TEXT`],
    // Assisted mode: the stretch of answers the DM handed to the AI when they
    // stepped away (src/lib/dm/delegation.ts). '' means nobody has ever
    // handed it over; a record with turnsLeft 0 is a spent one, kept so the
    // console can say the DM has the table back rather than going blank.
    ["dm_cover_json", `TEXT NOT NULL DEFAULT ''`],
    // The in-world calendar and clock (src/lib/dm/calendar.ts). '' means the
    // campaign has never set one and reads as the default: the turning year,
    // first day of Greening, eight in the morning. Every existing campaign
    // therefore acquires a clock without anything being backfilled.
    ["clock_json", `TEXT NOT NULL DEFAULT ''`],
    // The party as one record: the common purse, the shared pack, banked XP,
    // where they are and the marching order (src/lib/dm/party-logic.ts). ''
    // reads as an empty party, which is exactly what every existing campaign
    // has: those facts were smeared across character sheets and stay there.
    ["party_json", `TEXT NOT NULL DEFAULT ''`],
    // The running structured non-combat scene, or the last one that finished
    // (src/lib/dm/scene-tracker-logic.ts). One at a time, like the active
    // encounter, so a column rather than a table.
    ["scene_tracker_json", `TEXT NOT NULL DEFAULT ''`],
    // The last checks the table asked for, each with its task, DC and
    // outcome (src/lib/dm/check-memory-logic.ts): what lets a repeated try
    // keep its DC. '' reads as nothing remembered.
    ["check_memory_json", `TEXT NOT NULL DEFAULT ''`],
    // The Game Master's own notes on places and people, made between turns
    // (src/lib/dm/scene-notes-logic.ts). '' reads as none made yet.
    ["scene_notes_json", `TEXT NOT NULL DEFAULT ''`],
    // How the table clock's years read in one of the world's calendars
    // (src/lib/worldforge/chapter-dates.ts ClockYears). '' is no setting,
    // and chapters keep their band on the Timeline. Not the clock's own
    // (clock_json is rewound with a turn and a chapter): a rewind does not
    // unsay what the game master said about the calendars.
    ["clock_years_json", `TEXT NOT NULL DEFAULT ''`],
    // What is playing: the ambience bed and music cue the table last set
    // (src/lib/ambience/logic.ts). '' reads as silence, which is what every
    // campaign that predates the sound library has.
    ["ambience_json", `TEXT NOT NULL DEFAULT ''`],
    // The rider's mount, keyed by character id (src/lib/srd/mounts.ts). A
    // campaign-level map rather than a sheet column because a mount is a fact
    // about a scene, not about a character: it is left at the stable, and a
    // sheet carried between campaigns should not bring a horse.
    ["mounts_json", `TEXT NOT NULL DEFAULT '{}'`],
    // What this row is for. 'campaign' is a table that plays; 'workshop' is
    // a DM's prep space (docs/workshop-plan.md). A workshop reuses every
    // campaign-scoped table, route and projection unchanged, which is the
    // whole reason it is a campaign row rather than a parallel schema; what
    // separates it is that it never plays. The guards live in
    // src/lib/workshop/kind.ts and are asserted by
    // scripts/test-workshop-isolation.mjs.
    //
    // No CHECK constraint: SQLite cannot add one by ALTER, and every reader
    // goes through normalizeCampaignKind, which is the enforcement that
    // actually runs.
    ["kind", `TEXT NOT NULL DEFAULT 'campaign'`],
    // When the idle-nudge job last told this table it has gone quiet
    // (src/lib/jobs.ts). NULL until the first nudge. A nudge older than
    // updated_at no longer counts, which is what lets a table that came back
    // and went quiet again be nudged once more.
    ["idle_nudged_at", `TEXT`],
    // Cover art for the campaign tile and hero: {id, url} pointing at a file
    // /api/upload wrote, or NULL for the themed placeholder. JSON rather than
    // a bare url column so it can grow (crop, credit) without another ALTER.
    // Readers validate the url through isUploadedImagePath, same as portraits.
    ["cover_json", `TEXT`],
  ]);

  const userColumns = db.prepare(`PRAGMA table_info(users)`).all() as Array<{ name: string }>;
  if (!userColumns.some((column) => column.name === "avatar_json")) {
    db.exec(`ALTER TABLE users ADD COLUMN avatar_json TEXT`);
  }

  addColumns("chapters", [
    // The act (and the saga it counts from) a chapter belongs to, stamped
    // at close from the story arc so the story tab, timeline and exports
    // can group chapters under acts (issue #31). NULL on chapters closed
    // before acts were tracked and on campaigns with no arc.
    ["act", `INTEGER`],
    ["saga", `INTEGER`],
    // What a closed chapter still owes of the work written behind play
    // (src/lib/dm/chapter-upkeep.ts): its summary and then the arc's
    // refresh ('summary'), the refresh alone ('arc'), nothing with a rewind
    // point taken before it landed ('kept'), or nothing ('').
    ["upkeep", `TEXT NOT NULL DEFAULT ''`],
  ]);

  addColumns("users", [
    // Global admin: may manage users and app-wide settings at /admin.
    ["is_admin", `INTEGER NOT NULL DEFAULT 0`],
    // Set by an admin password reset; the user is forced through the
    // change-password flow before doing anything else.
    ["must_change_password", `INTEGER NOT NULL DEFAULT 0`],
    // Discord account id for "Sign in with Discord"; NULL when unlinked.
    ["discord_id", `TEXT`],
    // Per-account preferences (audio volumes and mutes) that should follow
    // the person between browsers. One JSON blob rather than columns because
    // every reader wants all of it at once and absent keys mean "use the
    // default", exactly like the client's localStorage cache of the same
    // values (src/lib/audio-prefs.ts).
    ["settings_json", `TEXT NOT NULL DEFAULT '{}'`],
  ]);
  db.exec(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_discord
       ON users(discord_id) WHERE discord_id IS NOT NULL`,
  );

  addColumns("campaign_members", [
    // Player opted in to rolling physical dice (when the campaign allows it).
    ["use_real_dice", `INTEGER NOT NULL DEFAULT 0`],
    // Player asked for every roll to wait for them (shake to roll on a
    // phone, or a tap); the server still draws the numbers, so no policy
    // gates it. See src/lib/dice/held-rolls.ts.
    ["hold_rolls", `INTEGER NOT NULL DEFAULT 0`],
    // Who throws each kind of the player's rolls (server, digital or
    // physical dice), once they have chosen with the dice picker; empty until
    // then, and the two flags above say it for every kind alike. Written
    // together with them (campaigns.ts setMemberDiceRolls).
    ["dice_rolls_json", `TEXT`],
  ]);

  // How far the reminder job has walked this session's ladder: 0 = nothing
  // sent, 1 = the hour-before note, 2 = the "starting now" note. A column
  // rather than a sent-log table because the ladder only moves forward, and
  // rescheduling resets it (src/lib/db/scheduling.ts).
  addColumns("scheduled_sessions", [
    ["reminded_stage", `INTEGER NOT NULL DEFAULT 0`],
  ]);

  // Self-service account deletion runs on a timer: the request stamps both
  // columns, sign-ins during the grace period can clear them again, and the
  // purge job (src/lib/account-deletion.ts) removes every row of any user
  // whose due date has passed. NULL = nothing pending.
  addColumns("users", [
    ["deletion_requested_at", `TEXT`],
    ["deletion_due_at", `TEXT`],
  ]);
  db.exec(
    `CREATE INDEX IF NOT EXISTS idx_users_deletion_due
       ON users(deletion_due_at) WHERE deletion_due_at IS NOT NULL`,
  );

  // NULL features_json marks a sheet from before features existed; the
  // backfill below fills it exactly once, so check before the column lands.
  const sheetColumns = db.prepare(`PRAGMA table_info(character_sheets)`).all() as Array<{
    name: string;
  }>;
  const sheetsNeedFeatureBackfill = !sheetColumns.some(
    (column) => column.name === "features_json",
  );
  // Same one-shot trick for the AC engine: every sheet that exists before
  // ac_override lands keeps its hand-typed armor class, so nobody logs in to
  // find their character suddenly wearing different numbers.
  const sheetsNeedAcOverride = !sheetColumns.some((column) => column.name === "ac_override");
  // And for companion command: the party companions already at a one-player
  // table the AI runs start under that player's orders in fights, as new ones
  // do (src/lib/dm/companion-command.ts defaultCommander).
  const sheetsNeedCommanders = !sheetColumns.some((column) => column.name === "commanded_by");
  // And for the appearance (issue 1238): a sheet seated before the column
  // takes the look its library entry was built with.
  const sheetsNeedAppearance = !sheetColumns.some((column) => column.name === "appearance");

  addColumns("homebrew_entries", [
    // Set when the author forgets an entry (src/lib/db/homebrew.ts
    // archiveHomebrew): it leaves the shelf and every picker, and the sheets
    // and tables that already carry it keep its rules.
    ["archived_at", "TEXT"],
  ]);

  addColumns("character_sheets", [
    // Lives with the campaign sheet across maps and chapter restores. Never
    // part of a sheet response, library character or the storyteller prompt.
    ["board_styles_json", `TEXT NOT NULL DEFAULT '{}'`],
    // Death-save track for a character at 0 HP; NULL = not dying. Managed
    // by the server death engine (src/lib/dm/death.ts).
    ["death_saves_json", `TEXT`],
    // Spell currently concentrated on; NULL = none. Managed by the server
    // concentration engine (src/lib/dm/concentration.ts).
    ["concentrating_on", `TEXT`],
    // Rounds the concentration has left (the spell's duration); NULL = no
    // clock (src/lib/dm/concentration-clock.ts).
    ["concentration_rounds", `INTEGER`],
    ["library_character_id", `TEXT`],
    ["subclass", `TEXT NOT NULL DEFAULT ''`],
    // Free text off the builder's identity step. Only ever read by the
    // portrait prompt and the placeholder resolver (src/lib/placeholders.ts);
    // no rule depends on it. Sheets from before the column read as "".
    ["gender", `TEXT NOT NULL DEFAULT ''`],
    // Player-authored backstory, visible to the whole party and the DM.
    ["backstory", `TEXT NOT NULL DEFAULT ''`],
    // The picks a feat or a subclass grant left to the player (Linguist's
    // languages, a Lore bard's skills), keyed by its name, as the library
    // copy keeps them. A level-up records the ones it applies, so the
    // character goes home, to a file and to the builder with them (issue
    // #430). NULL on sheets stored before the column: nothing recorded.
    ["feat_choices_json", `TEXT`],
    // The feats beyond what the level earned, with who gave each and what it
    // added (issue 1542, extraFeatSchema). NULL: none.
    ["extra_feats_json", `TEXT`],
    // Class features, racial traits, and story-granted abilities; the DM
    // prompt treats this as the complete list of what a character can do.
    ["features_json", `TEXT`],
    // Duration/save-ends metadata keyed by condition name; ticked at round
    // wrap (src/lib/dm/condition-tick.ts).
    ["condition_meta_json", `TEXT NOT NULL DEFAULT '{}'`],
    // Limited-use class-resource counters (Rage, Ki...); NULL = pre-engine
    // sentinel, backfilled from features on boot.
    ["resources_json", `TEXT`],
    // Exhaustion level 0-6; mechanical effects in src/lib/dm/condition-logic.ts.
    ["exhaustion", `INTEGER NOT NULL DEFAULT 0`],
    // Active Wild Shape beast form and its own HP pool; NULL = own body.
    // Damage routes here first (src/lib/dm/mutations.ts, apply_damage).
    ["wild_shape_json", `TEXT`],
    // Bound creatures (familiars, animal companions, drakes); managed by
    // the pet engine (src/lib/dm/pet-tools.ts). NULL = none.
    ["pets_json", `TEXT`],
    // A creature a spell or feature made (src/lib/schemas/summon.ts); NULL = not one.
    ["summon_json", `TEXT`],
    // The numbers Portent foretold at the last long rest (src/lib/dm/foretold-logic.ts).
    ["foretold_json", `TEXT`],
    // Cosmic Omen's Weal or Woe from the last long rest (src/lib/dm/before-roll-logic.ts).
    ["omen", `TEXT`],
    // The fight this wizard is watching for Portent (src/lib/dm/foresight.ts).
    ["watching_encounter_id", `TEXT`],
    // AI companion party member: owned by an unloginable bot user row so
    // UNIQUE(campaign_id, user_id) and the users FK stay satisfied. The DM
    // drives these sheets (src/lib/dm/companion-tools.ts).
    ["is_companion", `INTEGER NOT NULL DEFAULT 0`],
    // 'party' = travels with the party until dismissed; 'guest' = scene-
    // scoped ally the DM writes out when the scene ends.
    ["companion_kind", `TEXT`],
    // Short personality/voice brief the DM roleplays from.
    ["personality", `TEXT NOT NULL DEFAULT ''`],
    // Which battle cards its player keeps in the visible Hand, and in what
    // order (src/lib/battlemap/hand-layout.ts, issue 231); NULL = the
    // automatic split. A preference of the player's, never a rule.
    ["hand_layout_json", `TEXT`],
    // 1 = the `ac` column is a hand-set number the AC engine must not
    // recompute (src/lib/srd/armor.ts). Sheets created before the engine are
    // backfilled to 1 so no existing character's armor class changes under
    // them; new sheets derive their AC from what they wear.
    ["ac_override", `INTEGER NOT NULL DEFAULT 0`],
    // Multiclass class list [{id, subclass, level}]; NULL/empty = the
    // scalar class/subclass/level columns are the truth. When present, the
    // scalars are mirrors (src/lib/db/sheets.ts keeps them in sync).
    ["classes_json", `TEXT`],
    // Per-class hit-die pools [{classId, die, total, spent}]; NULL until
    // the first multiclass level-up. hit_dice_json stays the summed mirror.
    ["hit_dice_pools_json", `TEXT`],
    // Coin under a whole gold piece, 0 to 99. `gold` keeps meaning whole gold
    // pieces so every module that reads it is untouched; the true purse is
    // gold * 100 + copper (src/lib/srd/currency.ts). Defaulting to 0 is
    // exactly right for every existing character: they had no small change
    // because there was nowhere to put it.
    ["copper", `INTEGER NOT NULL DEFAULT 0`],
    // The player who takes this AI companion's turns in a fight; NULL = the
    // DM plays them. Out of fights the DM always does
    // (src/lib/dm/companion-command.ts).
    ["commanded_by", `TEXT`],
    // The player standing in for this character's own player for a while
    // (issue 997, src/lib/lent-character-logic.ts); NULL = its own player plays it.
    // The sheet stays the owner's: this moves the play, never user_id.
    ["played_by", `TEXT`],
    // Who the character is drawn to (src/lib/attraction.ts, issue 501):
    // {genders, note}, '' = unspecified. Identity, set in the builder.
    ["attraction_json", `TEXT NOT NULL DEFAULT ''`],
    // 1 = the owner opened this character to romantic advances from NPCs
    // at this table (issue 501). Consent is per table, so it never syncs to
    // the library, and only the owner and a DM seat ever read it.
    ["open_to_advances", `INTEGER NOT NULL DEFAULT 0`],
    // 1 = the owner said a pact may approach this character at this table
    // (issue 503 Phase 7, "Pacts may approach me"). Consent per table, like
    // the advances opt-in: never synced, and only the owner and a DM seat
    // read it.
    ["open_to_pacts", `INTEGER NOT NULL DEFAULT 0`],
    // The sheets a lasting companion had in this party before they left and
    // came back (src/lib/dm/companion-return.ts): a return builds a new
    // sheet, and the chronicle's lines name the old one. A JSON list of ids,
    // '' = none. Written by the server on a return only; no edit writes it.
    ["former_sheet_ids_json", `TEXT NOT NULL DEFAULT ''`],
    // The player's hopes for this story at this table (src/lib/schemas/
    // sheet.ts): out of character, read by the GM every turn, and like the
    // notes only by the owner and a DM seat at the table. Per table: an edit
    // here never syncs to the library.
    ["hopes", `TEXT NOT NULL DEFAULT ''`],
    // The character's trait, ideal, bond and flaw (src/lib/schemas/sheet.ts
    // personaSchema) as JSON; '' = none given. Party-visible like the
    // backstory, and synced back to the library with it.
    ["persona_json", `TEXT NOT NULL DEFAULT ''`],
    // What the character looks like, the builder's Appearance field (issue
    // 1238): it fed only the portrait and was dropped at the seat, so the GM
    // described heroes against the face the players were looking at. Party-
    // visible like the backstory, read by the GM in the sheet block. Copied
    // from the library at the seat; no in-play edit writes it.
    ["appearance", `TEXT NOT NULL DEFAULT ''`],
  ]);

  if (sheetsNeedAppearance) {
    db.prepare(
      `UPDATE character_sheets SET appearance = COALESCE((
         SELECT substr(trim(CAST(json_extract(l.sheet_json, '$.appearance') AS TEXT)), 1, 500)
         FROM library_characters l
         WHERE l.id = character_sheets.library_character_id AND json_valid(l.sheet_json)
       ), '')
       WHERE library_character_id IS NOT NULL`,
    ).run();
  }

  if (sheetsNeedAcOverride) {
    db.prepare(`UPDATE character_sheets SET ac_override = 1`).run();
  }

  // One-time: size resource counters for sheets created before the engine.
  backfillSheetResources(db);

  if (sheetsNeedFeatureBackfill) {
    backfillSheetFeatures(db);
  }

  if (sheetsNeedCommanders) {
    backfillCompanionCommanders(db);
  }

  addColumns("campaign_messages", [
    // A player's own words and their language, when they wrote in another
    // than the table's (src/lib/dm/story-translation.ts). content then holds
    // them in the table's, which is what the engine, the GM and every reader
    // of the transcript go by. Null when they wrote in the table's.
    ["original_content", `TEXT`],
    ["original_locale", `TEXT`],
    // Who a DM message is spoken as (docs/vtt-parity-implementation-plan.md
    // 8.1). NULL is the narrator.
    ["speaker_json", `TEXT`],
    // Set on the DM message that moved the party somewhere new so the chat
    // can render that location's map inline. The map itself stays on the
    // locations row; this is only a reference.
    ["location_id", `TEXT`],
    // Narration rerolls (src/lib/dm/renarrate.ts): every prose variant the
    // lead has generated for this message, and which one currently stands.
    // content always mirrors variants_json[variant_index].
    ["variants_json", `TEXT`],
    ["variant_index", `INTEGER`],
    // The dm_turns row this message came from, shared by two features. On a
    // DM narration a reroll uses it to find the stored conversation to re-run
    // the final narration call against. On the "DM ran into a problem" system
    // notice the lead uses it to retry that exact turn, and it is set back to
    // NULL once the retry is claimed. A turn writes one or the other, never
    // both, so the two uses never collide on a single row. Null on messages
    // written before this column existed.
    ["dm_turn_id", `TEXT`],
    // The card a player's action came from (src/lib/dm/intent-logic.ts), so
    // the prompt shows it to the model and the turn can check it was
    // resolved. Null on typed actions and on messages written before it.
    ["intent_json", `TEXT`],
    // Why the card on this player message did not happen, when no call of
    // the turn that answered it carried it out (issue 570): the card went
    // back to its player, and the line says so. Null when it happened, on
    // typed lines, and on messages written before it.
    ["card_returned", `TEXT`],
    // When the GM resolved this player message's card as played from the
    // console's "Waiting on you" list (issue 685, src/lib/dm/resolve-card.ts):
    // set once, which is what answers the card, so a second press or an AI
    // turn under cover does not cast it again. Null on every other message.
    ["card_resolved_at", `TEXT`],
    // A system line's icon, stored by the code that writes the line
    // (src/lib/system-glyphs.ts) rather than read from its words, which only
    // worked in English. Null on other messages and on lines written before
    // it, which draw the neutral bell.
    ["glyph", `TEXT`],
    // Who speaks each quoted line of a DM message ([{ line, speaker }],
    // src/lib/dm/speech.ts SpokenLine), decided when the message is written.
    // Null on messages written before it, whose lines stay the narrator's.
    ["speech_json", `TEXT`],
    // The shop a "<shop> is open" line announces (src/lib/dm/shop-tools.ts
    // announceShop), so the chat's Browse wares opens the Market on it.
    // Null on every other message.
    ["shop_id", `TEXT`],
    // The rolls a table note carries (a JSON list of roll ids), drawn as
    // cards above its line: a person's adjudication at a table they run
    // (src/lib/dm/persons-record.ts, issue 713). Its words stand alone for an
    // older screen. Null on every other message.
    ["roll_ids_json", `TEXT`],
    // Confirmed public ritual receipts attached to the DM passage.
    ["ritual_outcomes_json", `TEXT`],
    // What is said in a language of the world in a GM passage (issue #1609,
    // src/lib/language/spoken-logic.ts): the words, which content and
    // variants_json never hold, and the heroes who followed them. Null where
    // nobody speaks one.
    ["spoken_json", `TEXT`],
    // Which take in variants_json a person wrote by editing the narration
    // (src/app/api/campaigns/[campaignId]/messages/[messageId]/edit): the
    // narrator's takes stay beside it, so an edit never loses the original
    // (issue #460). Null when nobody has edited the message.
    ["edited_take", `INTEGER`],
    // Where the party stood when a GM's passage was told (locations.id), on
    // every passage. location_id links a passage to the place it moved the
    // party to only where that place has a map to show under it, and the
    // Codex read where people were seen from that link alone: at a table
    // without map pictures, and wherever a person runs the story, nobody
    // was ever seen anywhere (arc run 2026-12-26). NULL on older rows.
    ["told_at_location_id", `TEXT`],
  ]);

  addColumns("dm_turns", [
    // What this turn's prompt cost, block by block, and what the budget cut
    // (src/lib/dm/context-budget.ts). Recorded so the lead can inspect a bad
    // turn after the fact and see whether the relevant lore was even sent.
    ["context_trace_json", `TEXT`],
    // Pending location reference for the message finalize() will write;
    // persisted so it survives a turn parked on physical dice.
    ["location_id", `TEXT`],
    // Per-turn cap counter for encounter tool calls, like mutation_count.
    ["encounter_count", `INTEGER NOT NULL DEFAULT 0`],
    // Player whispers this turn consumed; persisted so a turn parked on
    // physical dice still marks them answered when it finishes.
    ["player_whisper_ids_json", `TEXT NOT NULL DEFAULT '[]'`],
    // PCs whose combat turn was adjudicated this DM turn (pc_attack,
    // cast_at_enemy, or end_turn); advanceAfterTurn only moves the pointer
    // past a PC on this list or with a landed non-initiative roll.
    ["resolved_character_ids_json", `TEXT NOT NULL DEFAULT '[]'`],
    // Character ids that actually received a send_whisper this turn; finalize()
    // marks a player's pending whisper answered only if its sender is here, so
    // a turn that never replied cannot silently consume the message.
    ["answered_whisper_character_ids_json", `TEXT NOT NULL DEFAULT '[]'`],
    // Who is driving this turn: the model, or a person running the table
    // through the DM console (src/lib/dm/invoke.ts). A human turn carries no
    // conversation and is never handed back to the model, which is what the
    // pending-roll resume path branches on.
    ["actor", `TEXT NOT NULL DEFAULT 'ai'`],
    // When the lead reverted this turn ("Revert this turn"), so the test
    // fight's turn trace reads its calls as taken back, as the event log
    // strikes its rows (issue 685). Null on a turn that stands.
    ["reverted_at", `TEXT`],
    // The turn a stand-in turn was opened inside (dm-turns.ts
    // openStandInTurn): its rolls are that turn's, and that turn's revert
    // marks it too. Null on every other turn.
    ["owner_turn_id", `TEXT`],
    // The rolls an AI GM asked for with request_roll on this turn, and the
    // ones among them that have paid for something it sent (JSON lists of
    // roll ids; dm-turns.ts askedRollIds, paidRollIds). The gate that holds
    // the model's numbers reads these two and nothing else
    // (src/lib/dm/ai-gate.ts). Nothing is filed for the turns already open:
    // a turn with no marks is refused a bare number, and the model sends
    // dice or rolls again.
    ["asked_roll_ids_json", `TEXT NOT NULL DEFAULT '[]'`],
    ["paid_roll_ids_json", `TEXT NOT NULL DEFAULT '[]'`],
  ]);
  // The roll cards whose roll the turn's conversation has been handed (a
  // JSON list of pending_rolls ids; dm-turns.ts answeredPendingIds), so a
  // turn that waits on dice twice answers each card once. The turns already
  // open are filed as the column is added, together or not at all: until
  // now a card's roll joined its turn as the turn answered it, so "on the
  // turn" was that mark, and the filing reads it that way one last time.
  // Whether the column is there is asked inside the transaction that adds
  // it: filed a second time, a card that has landed and not yet been
  // answered would be marked answered, and the model never told its roll.
  db.transaction(() => {
    const kept = (db.prepare(`PRAGMA table_info(dm_turns)`).all() as Array<{ name: string }>).some(
      (column) => column.name === "answered_pending_ids_json",
    );
    if (!kept) {
      addColumns("dm_turns", [["answered_pending_ids_json", `TEXT NOT NULL DEFAULT '[]'`]]);
      fileAnsweredRollCards(db);
    }
  })();

  addColumns("battle_maps", [
    // Under the sky (1) or a roof (0); null means "decide from the theme"
    // (src/lib/battlemap/daylight.ts). An outdoor board takes its light
    // from the campaign clock and the weather.
    ["outdoors", `INTEGER`],
    ["drawings_json", `TEXT NOT NULL DEFAULT '[]'`],
  ]);

  addColumns("prepared_maps", [
    ["outdoors", `INTEGER`],
    // Freehand marks on the map (src/lib/battlemap/scene.ts drawings).
    ["drawings_json", `TEXT NOT NULL DEFAULT '[]'`],
  ]);

  // The skin a map is painted with: a named skin and per-character material
  // overrides (src/lib/battlemap/skins.ts normalizeMapSkin). '{}' is "the
  // default for the setting and theme". On battle_maps too, because a deployed
  // map keeps the look it was drawn with.
  addColumns("prepared_maps", [["skin_json", `TEXT NOT NULL DEFAULT '{}'`]]);
  addColumns("battle_maps", [["skin_json", `TEXT NOT NULL DEFAULT '{}'`]]);
  // Spell areas laid on a live board (src/lib/battlemap/zones.ts).
  addColumns("battle_maps", [["spell_zones_json", `TEXT NOT NULL DEFAULT '[]'`]]);
  // What a map addon left for its board view: data and files such as a .glb
  // model (src/lib/addons/map-view.ts). '' is none. Cosmetic like the skin,
  // and on both tables for the same reason.
  addColumns("prepared_maps", [["addon_view_json", `TEXT NOT NULL DEFAULT ''`]]);
  addColumns("battle_maps", [["addon_view_json", `TEXT NOT NULL DEFAULT ''`]]);
  // How deep a map's chasm is, in feet: what a creature that falls into it
  // takes (src/lib/dm/drops.ts). NULL is the default depth. On both tables,
  // as a prepared map's drop is the deployed board's.
  addColumns("prepared_maps", [["drop_feet", `INTEGER`]]);
  addColumns("battle_maps", [["drop_feet", `INTEGER`]]);
  // The unseen platforms and walls the party has found on a live board
  // (src/lib/battlemap/unseen.ts): square indexes, shared by the party.
  addColumns("battle_maps", [["found_json", `TEXT NOT NULL DEFAULT '[]'`]]);
  // The squares that change while the map is played, and what sets each off
  // (src/lib/battlemap/moving-parts.ts). On both tables; a live board's also
  // carry what they have done.
  addColumns("prepared_maps", [["moving_parts_json", `TEXT NOT NULL DEFAULT '[]'`]]);
  addColumns("battle_maps", [["moving_parts_json", `TEXT NOT NULL DEFAULT '[]'`]]);
}
