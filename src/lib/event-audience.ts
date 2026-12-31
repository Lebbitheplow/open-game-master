// Who may be sent each kind of campaign event.
//
// The stream used to deliver by default and hold back a short list; a new
// event type reached every seat until someone noticed what it carried
// (0.24.5's record of the DM's hidden token was found that way). This table
// is the other way round: an event type is delivered to nobody until it is
// written down here with its audience, and scripts/test-event-audience.mjs
// fails the build when a publish call names a type the table does not,
// so the question "who sees this?" is asked when the event is born.
//
// A spoiler is the one mistake a table cannot undo. Once a secret reaches a
// seat's device it is read, whatever the screen hides, by a curious player
// or by the agent they connected; so what a seat may not read is never sent
// to it, rather than sent and hidden.
//
//   table   every member is sent the stored payload as it is.
//   dm      only seats holding the named right are sent it; others nothing.
//   seat    each seat is sent its own projection (src/lib/table-delivery.ts):
//           a sheet with or without its notes, a roll with or without its
//           number, an effect with or without the real damage, the DM's
//           cover with or without the brief.
//
// Ephemeral events (no seq, never replayed) are in the same table: the
// fan-out is the same door.

// "steersStory" is for what a seat must be told to keep the table running
// and gives nothing away: a lead who plays unspoiled (issue 1688) holds it
// without secretStory.
export type SeatRight = "fullMap" | "secretStory" | "enemyNumbers" | "steersStory";

export type Audience =
  | { kind: "table" }
  | { kind: "dm"; right: SeatRight }
  | { kind: "seat" };

const TABLE: Audience = { kind: "table" };
const SEAT: Audience = { kind: "seat" };

export const EVENT_AUDIENCE: Readonly<Record<string, Audience>> = {
  // ---- per seat: the payload differs by who reads it ----
  // The owner and the DM seats are sent the notes; everyone else the sheet without them.
  sheet_updated: SEAT,
  // A public roll to all; a blind roll to all without its number; a roll for the DM
  // or for one player to those seats alone, with the number, and to nobody else.
  roll_result: SEAT,
  // An effect on an enemy carries the real damage only to seats allowed real numbers.
  fx: SEAT,
  // Every seat learns the DM stepped out; the brief handed to the AI stays with
  // the seats that hold the story's secrets.
  dm_cover_changed: SEAT,
  // An effect the party cannot tell is there (set_effect's visible: false)
  // is left out of every seat's list but the DM seats', as GET /dm/effects
  // already left it out; the event used to carry every effect to everyone.
  effects_updated: SEAT,
  // A sheet's audit row: the change to a character's notes or opt-ins is
  // blanked for every seat that may not read the sheet's own (sheet-view.ts).
  sheet_audit: SEAT,
  // The cast: every seat is sent the people the table knows, met or heard;
  // the seats holding the story's secrets the whole cast (issue 650). A
  // module's prepared cast used to reach every player's device by name.
  cast_updated: SEAT,

  // ---- the DM seats alone ----
  // The record of the DM's hands on the board names hidden pieces.
  dm_board_action: { kind: "dm", right: "fullMap" },
  // The DM's own bookkeeping on the world (/dm/attributes): read only
  // through a DM route (requireDm), hidden by default, and listened for by no
  // player screen, so it goes to the DM seats alone, the seats holding the
  // whole map (an AI table's lead holds the story's secrets, not this
  // route). It used to reach every seat with each hidden value in full.
  attributes_updated: { kind: "dm", right: "fullMap" },
  // A session recap's Discord post moved (posted, waiting, refused): only
  // the number rides it, for the post box in the recap of whoever runs the
  // story, the seats that may post (src/lib/discord/recap-post.ts).
  session_recap_discord: { kind: "dm", right: "steersStory" },
  // Which other languages the table's players read, for the host's switch
  // (Table settings, Language): their menus' language is nobody else's news.
  story_languages: { kind: "dm", right: "steersStory" },
  // The story has reached its end and its lead is asked whether it stops
  // here or goes on (src/lib/dm/story-ending.ts): the question is the
  // lead's, the seat that holds the story's secrets at a table the AI runs.
  story_ending: { kind: "dm", right: "steersStory" },

  // ---- the whole table ----
  // Narration and the transcript.
  message_added: TABLE,
  message_updated: TABLE,
  // A table message in one of the languages its players read, made from the
  // words the whole table is sent (src/lib/dm/story-translation.ts), and
  // whether one is on its way. Whispers and side chat are never translated.
  message_translated: TABLE,
  message_translating: TABLE,
  dm_delta: TABLE,
  dm_draft_reset: TABLE,
  dm_draft_seq: TABLE,
  dm_status: TABLE,
  // What the DM's job is doing and since when (src/lib/dm/queue.ts).
  dm_job: TABLE,
  dm_intent_queued: TABLE,
  dm_seat_changed: TABLE,
  utility_calls: TABLE,
  beat_recorded: TABLE,
  // Chapters and the arc: pings and player-safe chapter records; the arc's
  // secrets are read back through routes that answer per seat.
  arc_updated: TABLE,
  chapter_updated: TABLE,
  chapter_closed: TABLE,
  campaign_rewound: TABLE,
  campaign_updated: TABLE,
  // Prep brought in from a workshop: a contentless ping; each seat reloads
  // its own snapshot.
  prep_imported: TABLE,
  // The fight: the public encounter projection, the floor, the board ping
  // (the board itself is fetched per seat), rolls that wait on someone.
  encounter_updated: TABLE,
  encounter_summary: TABLE,
  floor_changed: TABLE,
  battle_map_updated: TABLE,
  roll_pending: TABLE,
  map_ping: TABLE,
  camera: TABLE,
  mounts_updated: TABLE,
  // Characters: deletions, undo marks (the pre-image stays server-side),
  // level-ups, the party roster, coins moving, a relationship's record.
  sheet_deleted: TABLE,
  audit_reverted: TABLE,
  level_up_available: TABLE,
  party_updated: TABLE,
  roster_updated: TABLE,
  coins: TABLE,
  character_event: TABLE,
  relationships_updated: TABLE,
  // Offers and trades are party knowledge, except an owner-only offer (a
  // pact's approach, issue 503), sent only to its own player and whoever
  // runs the story.
  item_proposal_added: SEAT,
  item_proposal_resolved: SEAT,
  // A coordinated plan is drafted in the open, for the party to fit its
  // moves together (issue 254); nothing in it is the DM's secret.
  coordination_updated: TABLE,
  // Wait for the table (src/lib/dm/table-wait.ts): who the DM waits on and
  // who passed. Both are what every seat already sees across the table.
  table_wait: TABLE,
  table_pass: TABLE,
  // A disputed ruling and its outcome: who objected and to what is the
  // table's business, and the vote is the table's.
  ruling_disputed: TABLE,
  ruling_resolved: TABLE,
  shops_updated: TABLE,
  // Notes: public active notes travel; private ones never do (notes route).
  note_updated: TABLE,
  note_suggested: TABLE,
  note_deleted: TABLE,
  // Pings that make a seat refetch what it may read.
  facts_updated: TABLE,
  quests_updated: TABLE,
  lore_updated: TABLE,
  // The GM pinned or hid a codex entry (src/lib/codex): carries nothing, so
  // each seat asks for its own view.
  codex_updated: TABLE,
  // A rename everywhere rewrote the record (src/lib/codex/rename.ts): carries
  // nothing, and every seat reads its snapshot again.
  names_rewritten: TABLE,
  // The party's Atlas changed (src/lib/db/party-atlas.ts): sent only when
  // what players see did, and carrying nothing, so each seat asks for its
  // own view.
  party_atlas_updated: TABLE,
  // The web of what the party knows changed (src/lib/db/player-world.ts):
  // sent only when what players see did, and carrying nothing, so each seat
  // asks for its own answer.
  party_web_updated: TABLE,
  // Contentless pings (issue 1352): a realm's region map changed
  // ({ realmId }), or the list of realms and crossings did. Each seat
  // refetches through its own route, which shows a player only the realms
  // the table has discovered.
  region_updated: TABLE,
  realms_updated: TABLE,
  factions_updated: TABLE,
  // The table's WorldForge changed (src/lib/worldforge/model.ts). The ping
  // carries nothing, but the document is the DM's, so only DM seats refetch.
  world_updated: { kind: "dm", right: "secretStory" },
  // Which kinds of record changed (src/lib/workshop/record-events.ts), for
  // the workshop's tools to refetch. Only the kinds travel, and only to DM
  // seats, like world_updated.
  records_changed: { kind: "dm", right: "secretStory" },
  // The GM's clues and progress clocks (src/lib/dm/story-progress.ts):
  // contentless pings for the panels that show them, and the notice that a
  // clock filled, whose sentence is a spoiler until it happens. A clue the
  // party is given reaches them as a chronicle line, not through these.
  story_clues_updated: { kind: "dm", right: "secretStory" },
  story_clocks_updated: { kind: "dm", right: "secretStory" },
  story_clock_filled: { kind: "dm", right: "secretStory" },
  // Who holds which entry of a shared workshop open in an editor
  // (src/lib/workshop/editing-claims.ts): a name and a record id, for the
  // workshop's editors alone, like records_changed.
  editing_changed: { kind: "dm", right: "secretStory" },
  // A campaign's proposals from a session that ended are ready to review
  // (src/lib/dm/session-proposals.ts). Only the count travels, to the seats
  // that curate the world, as world_updated does.
  world_proposals_ready: { kind: "dm", right: "secretStory" },
  pins_updated: TABLE,
  npc_updated: TABLE,
  // A place's row. Every seat is sent the places the players' map shows; one
  // the GM keeps hidden until the party gets there, and its parts, go to the
  // seats holding the story's secrets alone (table-delivery.ts keptPlaceOf).
  // A dozen sites publish a place, and the lair used to reach every player's
  // device by name from any of them that did not ask.
  location_updated: SEAT,
  // The living world (src/lib/world/place-changes.ts, news.ts): contentless
  // pings. Each seat refetches its own scoped view, so a place razed in
  // secret or news the party has not heard never rides the stream.
  places_updated: TABLE,
  news_updated: TABLE,
  location_removed: TABLE,
  // The map painted for a place: kept with the place while it is hidden.
  location_map_ready: SEAT,
  calendar_updated: TABLE,
  schedule_updated: TABLE,
  clock_changed: TABLE,
  // What a turn kept for its revert beyond the sheets (issue 685): the line
  // a prepared event already told the table, a test table's spent die, a
  // card resolved as played.
  turn_changed: TABLE,
  whisper_activity: TABLE,
  side_activity: TABLE,
  ask_activity: TABLE,
  transcript_updated: TABLE,
  // A session being brought in moved on (src/lib/session-upload/job.ts):
  // its id, status and stage, no words of it; the GM's list reads the rest.
  session_upload: TABLE,
  // The director's arm is published already redacted.
  director_armed: TABLE,
  // Members and seats.
  member_joined: TABLE,
  // A player left the table or was removed (issue 997): every seat's list
  // of members and its Gone list follow. It names the account and nothing else.
  member_left: TABLE,
  member_ready: TABLE,
  member_updated: TABLE,
  // Scene furniture: what the DM chose to show everyone.
  scene_state: TABLE,
  scene_tracker: TABLE,
  title_card: TABLE,
  handout_shown: TABLE,
  handout_dismissed: TABLE,
  // Safety: the X-card is for everyone by definition.
  x_card: TABLE,
  safety_resumed: TABLE,
  // A table break names who paused: everyone is told, as at a real table.
  table_paused: TABLE,
  table_resumed: TABLE,
  // The GM's table timer and standby screen: shown to everyone at the table
  // by design (src/lib/dm/table-timer.ts, table-curtain.ts).
  table_timer: TABLE,
  table_curtain: TABLE,
  // A session ended and the next one started (issue 586): every seat leaves
  // play together and comes back together.
  session_ended: TABLE,
  // A session recap's state and its progress in words: no recap text rides
  // the stream (each seat reads its own through the route).
  session_recap_updated: TABLE,
  session_recap_progress: TABLE,
  session_started: TABLE,
  // Media and sound.
  image_ready: TABLE,
  // A pop scare's picture arriving: every seat at once, or it is no scare.
  scare: TABLE,
  media_status: TABLE,
  tts_stream: TABLE,
  tts_ready: TABLE,
  ambience_changed: TABLE,
  ambience_sting: TABLE,
  ambience_song: TABLE,
  // Voice: who is on the call and who is speaking; signals carry no story.
  voice_roster: TABLE,
  voice_speaking: TABLE,
  voice_audibility_changed: TABLE,
  voice_mesh_signal: TABLE,
  // Presence and the heartbeat are not game events, but they pass the same door.
  presence: TABLE,
  ping: TABLE,
  // The stream's own word to a page too far behind to replay: reload the
  // snapshot (planReplay, src/lib/events.ts). Carries only a seq.
  resync: TABLE,
};

// The audience of a type, or null for one the table never declared: such an
// event is delivered to nobody and logged, which is the point.
export function audienceOf(type: string): Audience | null {
  return Object.prototype.hasOwnProperty.call(EVENT_AUDIENCE, type) ? EVENT_AUDIENCE[type] : null;
}

export function isDeclaredEvent(type: string): boolean {
  return audienceOf(type) !== null;
}
